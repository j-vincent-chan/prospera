/**
 * Reads and writes of `investigator_links` (plan PR 8). Server only, with
 * the service-role client: the table has no policy, so no signed-in user and
 * no visitor can read it through the API.
 *
 * What holds here:
 *   - `resolveLink` only reads. Opening a link records nothing.
 *   - A link that is missing, expired, withdrawn or malformed gives the
 *     same answer, null, and the caller shows the same page for all four.
 *   - The token is never stored, logged or put in an error. Only its hash
 *     is compared.
 *   - A strategist's reads and writes are held to their own team.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { expiryFrom, hashToken, mintToken, TOKEN_SHAPE } from "@/lib/orbit/links/token";

export const LINKS_TABLE = "investigator_links";
export const LINKS_NOT_SET_UP = "Personal links are not set up on this database yet. The migration 20261226100000_investigator_links.sql needs applying.";

const MISSING = /investigator_links|schema cache|does not exist|PGRST205|42P01/i;
/** A team keeps at most this many working links for one person. Making another withdraws the oldest. */
export const MAX_ACTIVE_LINKS = 3;

export type ResolvedLink = { linkId: string; investigatorId: string; teamId: string };

type LinkRow = { id: string; investigator_id: string; team_id: string; expires_at: string; revoked_at: string | null; created_at?: string; created_by?: string | null };

const live = (row: Pick<LinkRow, "expires_at" | "revoked_at">, now: Date): boolean => !row.revoked_at && new Date(row.expires_at).getTime() > now.getTime();

/** Whose page a token opens, or null. Reads one row and writes nothing. */
export async function resolveLink(admin: SupabaseClient, token: string, now: Date = new Date()): Promise<ResolvedLink | null> {
  if (typeof token !== "string" || !TOKEN_SHAPE.test(token)) return null;
  const { data, error } = await admin.from(LINKS_TABLE).select("id, investigator_id, team_id, expires_at, revoked_at").eq("token_hash", hashToken(token)).maybeSingle();
  if (error || !data) return null;
  const row = data as LinkRow;
  return live(row, now) ? { linkId: row.id, investigatorId: row.investigator_id, teamId: row.team_id } : null;
}

export type TeamLink = { id: string; createdAt: string; expiresAt: string; createdBy: string | null };

/** One team's working links for one person, newest first. Null where the table is not there yet. */
export async function listLinks(admin: SupabaseClient, teamId: string, investigatorId: string, now: Date = new Date()): Promise<TeamLink[] | null> {
  const { data, error } = await admin.from(LINKS_TABLE).select("id, investigator_id, team_id, expires_at, revoked_at, created_at, created_by").eq("team_id", teamId).eq("investigator_id", investigatorId).order("created_at", { ascending: false }).limit(20);
  if (error) return MISSING.test(error.message) ? null : [];
  return ((data ?? []) as LinkRow[]).filter((r) => live(r, now)).map((r) => ({ id: r.id, createdAt: r.created_at ?? "", expiresAt: r.expires_at, createdBy: r.created_by ?? null }));
}

/** The people one team has a working link for. */
export async function linkedPeople(admin: SupabaseClient, teamId: string, now: Date = new Date()): Promise<string[]> {
  const { data, error } = await admin.from(LINKS_TABLE).select("investigator_id, expires_at, revoked_at").eq("team_id", teamId).is("revoked_at", null).order("expires_at", { ascending: false }).limit(1000);
  return error ? [] : ((data ?? []) as LinkRow[]).filter((r) => live(r, now)).map((r) => r.investigator_id);
}

/** Whether this person answers to this team: it has made them a link, or they are one of its own accounts. What a person shares is shown only to such a team. */
export async function teamHasLinked(admin: SupabaseClient, teamId: string, investigatorId: string): Promise<boolean> {
  const { data, error } = await admin.from(LINKS_TABLE).select("id").eq("team_id", teamId).eq("investigator_id", investigatorId).limit(1);
  if (!error && (data ?? []).length > 0) return true;
  const account = await admin.from("investigator_accounts").select("user_id").eq("team_id", teamId).eq("investigator_id", investigatorId).limit(1);
  return !account.error && (account.data ?? []).length > 0;
}

export type CreateLinkResult = { ok: true; token: string; linkId: string; expiresAt: string } | { ok: false; error: string };

/**
 * Make a link. The token is in the answer and nowhere else: the caller shows
 * it once. Past the limit of working links, the oldest are withdrawn.
 */
export async function createLink(admin: SupabaseClient, input: { teamId: string; investigatorId: string; createdBy: string; now?: Date }): Promise<CreateLinkResult> {
  const now = input.now ?? new Date();
  const existing = await listLinks(admin, input.teamId, input.investigatorId, now);
  if (existing === null) return { ok: false, error: LINKS_NOT_SET_UP };
  const token = mintToken();
  const expiresAt = expiryFrom(now).toISOString();
  const { data, error } = await admin.from(LINKS_TABLE).insert({ investigator_id: input.investigatorId, team_id: input.teamId, token_hash: hashToken(token), created_by: input.createdBy, created_at: now.toISOString(), expires_at: expiresAt }).select("id").single();
  if (error || !data) return { ok: false, error: error && MISSING.test(error.message) ? LINKS_NOT_SET_UP : "The link could not be made." };
  const extra = existing.slice(MAX_ACTIVE_LINKS - 1).map((l) => l.id);
  if (extra.length) await admin.from(LINKS_TABLE).update({ revoked_at: now.toISOString() }).in("id", extra).eq("team_id", input.teamId);
  return { ok: true, token, linkId: (data as { id: string }).id, expiresAt };
}

/** A strategist withdraws one of their team's links. */
export async function revokeLink(admin: SupabaseClient, input: { teamId: string; linkId: string; now?: Date }): Promise<{ ok: true; investigatorId: string } | { ok: false; error: string }> {
  const { data, error } = await admin.from(LINKS_TABLE).update({ revoked_at: (input.now ?? new Date()).toISOString() }).eq("id", input.linkId).eq("team_id", input.teamId).is("revoked_at", null).select("investigator_id");
  if (error) return { ok: false, error: MISSING.test(error.message) ? LINKS_NOT_SET_UP : "The link could not be withdrawn." };
  const row = ((data ?? []) as Array<{ investigator_id: string }>)[0];
  return row ? { ok: true, investigatorId: row.investigator_id } : { ok: false, error: "That link is already withdrawn." };
}

/** The person who opened a link says it is not theirs. Only that one link is withdrawn. */
export async function revokeOwnLink(admin: SupabaseClient, linkId: string, now: Date = new Date()): Promise<boolean> {
  const { error } = await admin.from(LINKS_TABLE).update({ revoked_at: now.toISOString() }).eq("id", linkId).is("revoked_at", null);
  return !error;
}
