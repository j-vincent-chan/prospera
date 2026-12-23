/**
 * Reads and writes of the brief's two tables and its team switch (plan
 * PR 9). Server only, with the service-role client: the tables have no
 * policy. This is the only file that names them, and a test keeps it so.
 *
 * `readCovered` is for the runner alone. What an earlier brief used up can
 * differ from what a strategist was shown, by the investigator's private
 * answers, so it is never returned to a screen.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_CADENCE, isCadence, type BriefSettings, type Cadence } from "@/lib/orbit/brief/model";

const SETTINGS = "investigator_brief_settings";
const BRIEFS = "investigator_briefs";
const MISSING = /investigator_brief|orbit_brief|schema cache|does not exist|PGRST20|42P01|42703/i;
export const BRIEF_NOT_SET_UP = "The brief is not set up on this database yet. The migration 20261227100000_investigator_briefs.sql needs applying.";

/** Whether the scheduled brief may send for this team. Null where the column is not there yet. */
export async function readTeamBrief(admin: SupabaseClient, teamId: string): Promise<boolean | null> {
  const { data, error } = await admin.from("teams").select("orbit_brief").eq("id", teamId).maybeSingle();
  if (error) return MISSING.test(error.message) ? null : false;
  return (data as { orbit_brief?: string } | null)?.orbit_brief === "on";
}

/** The teams the scheduled run looks at: Orbit on, and the brief on. */
export async function teamsWithBriefOn(admin: SupabaseClient): Promise<string[]> {
  const { data, error } = await admin.from("teams").select("id").eq("orbit_brief", "on").eq("interface", "orbit_preview");
  return error ? [] : ((data ?? []) as Array<{ id: string }>).map((t) => t.id);
}

type SettingsRow = { investigator_id: string; cadence: string; approved_at: string | null; approved_by: string | null; last_sent_at: string | null };
export type StoredSettings = BriefSettings & { approvedBy: string | null };

/** Each person's settings for one team. Null where the table is not there yet. People with no row are not in the map. */
export async function readSettings(admin: SupabaseClient, teamId: string): Promise<Map<string, StoredSettings> | null> {
  const { data, error } = await admin.from(SETTINGS).select("investigator_id, cadence, approved_at, approved_by, last_sent_at").eq("team_id", teamId).limit(5000);
  if (error) return MISSING.test(error.message) ? null : new Map();
  const rows = (data ?? []) as SettingsRow[];
  const by = Array.from(new Set(rows.map((r) => r.approved_by).filter((x): x is string => Boolean(x))));
  const names = new Map<string, string>();
  if (by.length) {
    const { data: profiles } = await admin.from("profiles").select("id, full_name").in("id", by);
    for (const p of (profiles ?? []) as Array<{ id: string; full_name: string | null }>) if (p.full_name?.trim()) names.set(p.id, p.full_name.trim());
  }
  return new Map(rows.map((r) => [r.investigator_id, { cadence: isCadence(r.cadence) ? r.cadence : DEFAULT_CADENCE, approvedAt: r.approved_at, approvedBy: r.approved_by, approvedByName: r.approved_by ? (names.get(r.approved_by) ?? null) : null, lastSentAt: r.last_sent_at }]));
}

/** One person's cadence, for their own page. */
export async function readCadence(admin: SupabaseClient, teamId: string, investigatorId: string): Promise<Cadence> {
  const { data, error } = await admin.from(SETTINGS).select("cadence").eq("team_id", teamId).eq("investigator_id", investigatorId).maybeSingle();
  const cadence = error ? null : (data as { cadence?: string } | null)?.cadence;
  return isCadence(cadence) ? cadence : DEFAULT_CADENCE;
}

async function patch(admin: SupabaseClient, teamId: string, investigatorId: string, values: Record<string, unknown>): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await admin.from(SETTINGS).upsert({ team_id: teamId, investigator_id: investigatorId, ...values }, { onConflict: "team_id,investigator_id" });
  if (!error) return { ok: true };
  return { ok: false, error: MISSING.test(error.message) ? BRIEF_NOT_SET_UP : "That could not be saved." };
}

/** The investigator chooses how often, from their own page. */
export const setCadence = (admin: SupabaseClient, input: { teamId: string; investigatorId: string; cadence: Cadence; now?: Date }) =>
  patch(admin, input.teamId, input.investigatorId, { cadence: input.cadence, cadence_set_at: (input.now ?? new Date()).toISOString() });

/** A person approves this investigator's first brief. */
export const approveFirst = (admin: SupabaseClient, input: { teamId: string; investigatorId: string; by: string; now?: Date }) =>
  patch(admin, input.teamId, input.investigatorId, { approved_at: (input.now ?? new Date()).toISOString(), approved_by: input.by });

/** The approval is taken back. Nothing goes to this person until someone approves again. */
export const withdrawApproval = (admin: SupabaseClient, input: { teamId: string; investigatorId: string }) => patch(admin, input.teamId, input.investigatorId, { approved_at: null, approved_by: null });

/** For the runner only: the opportunities earlier briefs to this person used up. */
export async function readCovered(admin: SupabaseClient, teamId: string, investigatorId: string): Promise<Set<string>> {
  const { data, error } = await admin.from(BRIEFS).select("covered_ids").eq("team_id", teamId).eq("investigator_id", investigatorId).eq("status", "sent").limit(200);
  const out = new Set<string>();
  if (!error) for (const r of (data ?? []) as Array<{ covered_ids: string[] | null }>) for (const id of r.covered_ids ?? []) out.add(id);
  return out;
}

/** One brief that went, or failed to. A brief that went also moves the person's "last sent" forward. */
export async function recordBrief(admin: SupabaseClient, input: { teamId: string; investigatorId: string; linkId: string | null; coveredIds: string[]; status: "sent" | "failed"; error?: string | null; providerId?: string | null; now: Date }): Promise<void> {
  await admin.from(BRIEFS).insert({ team_id: input.teamId, investigator_id: input.investigatorId, link_id: input.linkId, covered_ids: input.status === "sent" ? input.coveredIds : [], status: input.status, error: input.error ?? null, provider_id: input.providerId ?? null, created_at: input.now.toISOString() });
  if (input.status === "sent") await patch(admin, input.teamId, input.investigatorId, { last_sent_at: input.now.toISOString() });
}
