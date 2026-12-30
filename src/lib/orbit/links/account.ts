/**
 * An account that is also an investigator: whose own pages it may open at
 * `/orbit/me`, with no personal link. Server only, with the service-role
 * client: the table has no policy, so no signed-in user can read it.
 *
 * What holds here:
 *   - The person comes from the stored row for the signed-in account, never
 *     from a name, an email or anything in the request.
 *   - The row counts only while its office is the account's current team.
 *   - An account with no row, and a database without the table, both give
 *     null: there is no Investigator view.
 *   - It only reads. Rows are written by hand.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OrbitContext } from "@/lib/orbit/context";
import { requireOrbit } from "@/lib/orbit/require-orbit";
import { linksV2On } from "@/lib/orbit/investigator/redesign-on";
import { linkedPeople, type ResolvedLink } from "@/lib/orbit/links/store";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

export const ACCOUNTS_TABLE = "investigator_accounts";

/** Whose pages are open, and which office their answers go to. What a personal link and an account both resolve to. */
export type PagePerson = Pick<ResolvedLink, "investigatorId" | "teamId">;
export type OpenedPerson = { admin: SupabaseClient; link: PagePerson };

/** The investigator an account is, in one team, or null. Reads one row. */
export async function resolveAccount(admin: SupabaseClient, input: { userId: string; teamId: string }): Promise<PagePerson | null> {
  const { data, error } = await admin.from(ACCOUNTS_TABLE).select("investigator_id, team_id").eq("user_id", input.userId).eq("team_id", input.teamId).maybeSingle();
  if (error || !data) return null;
  const row = data as { investigator_id: string; team_id: string };
  return { investigatorId: row.investigator_id, teamId: row.team_id };
}

/** For a page or a layout, which already holds the context. Fixtures mode has no account: null. */
export async function openAccountPages(context: OrbitContext): Promise<OpenedPerson | null> {
  if (context.fixtures) return null;
  const admin = createServiceRoleClient();
  if (!admin) return null;
  const link = await resolveAccount(admin, { userId: context.viewer.id, teamId: context.team.id });
  return link ? { admin, link } : null;
}

/** Whether the header offers the Investigator view. In fixtures mode it does, so that it can be looked at. */
export const hasInvestigatorView = async (context: OrbitContext): Promise<boolean> => context.fixtures || (await openAccountPages(context).catch(() => null)) !== null;

/** For an action, which has no context: signed in, a member of the current team, Orbit on, and a row for that account and team. */
export async function openAccountForAction(): Promise<OpenedPerson | null> {
  const guard = await requireOrbit();
  if (!guard.ok) return null;
  const link = await resolveAccount(guard.admin, { userId: guard.actor.userId, teamId: guard.actor.teamId });
  return link ? { admin: guard.admin, link } : null;
}

/** The investigators whose pages here a message reaches: an account of theirs opens them, or a personal link from this office that still works does. */
export async function peopleWithPages(admin: SupabaseClient, teamId: string): Promise<Set<string>> {
  const [{ data, error }, linked] = await Promise.all([admin.from(ACCOUNTS_TABLE).select("investigator_id").eq("team_id", teamId).limit(1000), linksV2On() ? linkedPeople(admin, teamId) : []]);
  return new Set([...(error ? [] : ((data ?? []) as Array<{ investigator_id: string }>).map((r) => r.investigator_id)), ...linked]);
}
