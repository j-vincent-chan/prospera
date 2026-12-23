/**
 * Reads and writes of `investigator_private_answers` (plan PR 8). Server
 * only, with the service-role client: the table has no policy.
 *
 * This is the only file that names the table, and a test keeps it so
 * (`private-boundary.test.ts`). It offers exactly three things:
 *
 *   - `readOwnAnswers`: the investigator's own answers, for their own page.
 *   - `writeOwnAnswer`: one answer, written from their own page.
 *   - `readSharedInterest`: for the office that gave them a link, the
 *     notices they said "Interested" on. It asks the database for those
 *     rows only, and for no reason column. "Not now", "Not for me" and any
 *     reason never leave through this file to a strategist.
 *
 * Nothing here logs an answer or a reason.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { teamHasLinked } from "@/lib/orbit/links/store";
import { isAnswer, REASON_MAX, type Answer, type PrivateFact } from "@/lib/orbit/investigator/model";

const TABLE = "investigator_private_answers";

/** The investigator's own answers, by notice. Empty where the table is not there yet. */
export async function readOwnAnswers(admin: SupabaseClient, investigatorId: string): Promise<Map<string, PrivateFact>> {
  const { data, error } = await admin.from(TABLE).select("opportunity_id, answer, reason, answered_at").eq("investigator_id", investigatorId).limit(500);
  if (error) return new Map();
  const out = new Map<string, PrivateFact>();
  for (const r of (data ?? []) as Array<{ opportunity_id: string; answer: string; reason: string | null; answered_at: string }>) {
    if (isAnswer(r.answer)) out.set(r.opportunity_id, { answer: r.answer, reason: r.reason, answeredAt: r.answered_at });
  }
  return out;
}

/** One answer, written over any earlier one for the same notice. A reason is kept only with "Not now" and "Not for me". */
export async function writeOwnAnswer(admin: SupabaseClient, input: { investigatorId: string; opportunityId: string; answer: Answer; reason: string | null; now?: Date }): Promise<boolean> {
  const reason = input.answer === "interested" ? null : input.reason?.trim().slice(0, REASON_MAX) || null;
  const { error } = await admin.from(TABLE).upsert({ investigator_id: input.investigatorId, opportunity_id: input.opportunityId, answer: input.answer, reason, answered_at: (input.now ?? new Date()).toISOString() }, { onConflict: "investigator_id,opportunity_id" });
  return !error;
}

export type SharedInterest = { opportunityId: string; on: string };

/**
 * For a strategist: the notices this person said "Interested" on through
 * their link, when nobody had written to them. Only for a team that gave the
 * person a link. Only "Interested" rows are asked for, and only the notice
 * and the day.
 */
export async function readSharedInterest(admin: SupabaseClient, teamId: string, investigatorId: string): Promise<SharedInterest[]> {
  if (!(await teamHasLinked(admin, teamId, investigatorId))) return [];
  const { data, error } = await admin.from(TABLE).select("opportunity_id, answered_at").eq("investigator_id", investigatorId).eq("answer", "interested").order("answered_at", { ascending: false }).limit(50);
  if (error) return [];
  return ((data ?? []) as Array<{ opportunity_id: string; answered_at: string }>).map((r) => ({ opportunityId: r.opportunity_id, on: r.answered_at }));
}
