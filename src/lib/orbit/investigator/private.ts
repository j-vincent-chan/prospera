/**
 * Reads and writes of `investigator_private_answers` (plan PR 8). Server
 * only, with the service-role client: the table has no policy.
 *
 * This is the only file that names the table, and a test keeps it so
 * (`private-boundary.test.ts`). It offers exactly these:
 *
 *   - `readOwnAnswers`: the investigator's own answers, for their own page.
 *   - `writeOwnAnswer`: one answer, written from their own page.
 *   - `takeBackAnswer`: removes an answer nobody was told of, from their own page.
 *   - `clearOutside`: takes back "outside my work", from their own page.
 *   - `readSharedAnswers`: for the office that gave them a link, the answers
 *     they chose to tell it ("Tell <office>", on unless turned off). It asks
 *     the database for those rows only, and for no reason column. An answer
 *     given with the switch off, and any reason, never leave through this
 *     file to a strategist. One given before the switch existed keeps the
 *     rule of its day: only "Interested" was shared (`wasTold`).
 *
 * Nothing here logs an answer or a reason.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { teamHasLinked } from "@/lib/orbit/links/store";
import { isAnswer, REASON_MAX, wasTold, type Answer, type PrivateFact } from "@/lib/orbit/investigator/model";

const TABLE = "investigator_private_answers";

/** The investigator's own answers, by notice. Empty where the table is not there yet. */
export async function readOwnAnswers(admin: SupabaseClient, investigatorId: string): Promise<Map<string, PrivateFact>> {
  type Row = { opportunity_id: string; answer: string; reason: string | null; answered_at: string; outside_work?: boolean | null; told_office?: boolean | null };
  const read = (columns: string) => admin.from(TABLE).select(columns).eq("investigator_id", investigatorId).limit(500);
  let res = await read("opportunity_id, answer, reason, answered_at, outside_work, told_office");
  if (res.error) res = await read("opportunity_id, answer, reason, answered_at, outside_work");
  // A database without the PR 10 column still has the answers.
  if (res.error) res = await read("opportunity_id, answer, reason, answered_at");
  if (res.error) return new Map();
  const out = new Map<string, PrivateFact>();
  for (const r of (res.data ?? []) as unknown as Row[]) {
    if (isAnswer(r.answer)) out.set(r.opportunity_id, { answer: r.answer, reason: r.reason, answeredAt: r.answered_at, outside: r.answer === "not_for_me" && r.outside_work === true, told: r.told_office ?? null });
  }
  return out;
}

/** One answer, written over any earlier one for the same notice. A reason is kept only with "Not now" and "Not for me". */
export async function writeOwnAnswer(admin: SupabaseClient, input: { investigatorId: string; opportunityId: string; answer: Answer; reason: string | null; /** Only kept with "Not for me". */ outside?: boolean; /** Whether the office is told of it. */ told: boolean; now?: Date }): Promise<boolean> {
  const reason = input.answer === "interested" ? null : input.reason?.trim().slice(0, REASON_MAX) || null;
  const row = { investigator_id: input.investigatorId, opportunity_id: input.opportunityId, answer: input.answer, reason, answered_at: (input.now ?? new Date()).toISOString() };
  const outside = input.answer === "not_for_me" && input.outside === true;
  const first = await admin.from(TABLE).upsert({ ...row, outside_work: outside, told_office: input.told }, { onConflict: "investigator_id,opportunity_id" });
  if (!first.error) return true;
  // Only a database without these columns is tried again, and only where the older rule says the same of who is told: a choice that cannot be kept is refused, not dropped.
  if (!/told_office|outside_work/.test(first.error.message ?? "") || input.told !== wasTold({ answer: input.answer })) return false;
  const second = await admin.from(TABLE).upsert({ ...row, outside_work: outside }, { onConflict: "investigator_id,opportunity_id" });
  if (!second.error) return true;
  // A database without the PR 10 column: the answer is still kept, without the mark.
  const { error } = await admin.from(TABLE).upsert(row, { onConflict: "investigator_id,opportunity_id" });
  return !error;
}

/** Takes back an answer nobody was told of, as if it was never given. One the office was told of is changed instead. False where there was none. */
export async function takeBackAnswer(admin: SupabaseClient, investigatorId: string, opportunityId: string): Promise<boolean> {
  const own = (await readOwnAnswers(admin, investigatorId)).get(opportunityId);
  if (!own || wasTold(own)) return false;
  // The same answer that was read: one given since, from another tab, is left.
  const { data, error } = await admin.from(TABLE).delete().eq("investigator_id", investigatorId).eq("opportunity_id", opportunityId).eq("answer", own.answer).eq("answered_at", own.answeredAt).select("opportunity_id");
  return !error && (data ?? []).length > 0;
}

/** Takes back "outside my work" on one notice, or on all of them. The answers themselves stay. */
export async function clearOutside(admin: SupabaseClient, investigatorId: string, opportunityId: string | null): Promise<boolean> {
  let q = admin.from(TABLE).update({ outside_work: false }).eq("investigator_id", investigatorId);
  if (opportunityId) q = q.eq("opportunity_id", opportunityId);
  const { error } = await q;
  return !error;
}

/** The notices this person marked outside their work, for their own page. */
export async function readOutside(admin: SupabaseClient, investigatorId: string): Promise<string[]> {
  const { data, error } = await admin.from(TABLE).select("opportunity_id").eq("investigator_id", investigatorId).eq("answer", "not_for_me").eq("outside_work", true).limit(100);
  if (error) return [];
  return ((data ?? []) as Array<{ opportunity_id: string }>).map((r) => r.opportunity_id);
}

export type SharedAnswer = { opportunityId: string; answer: Answer; on: string };

/**
 * For a strategist: what this person answered on notices nobody had written
 * to them about, where they chose to tell the office. Only for a team that
 * gave the person their pages. Only those rows are asked for, and only the
 * notice, the answer and the day.
 */
export async function readSharedAnswers(admin: SupabaseClient, teamId: string, investigatorId: string): Promise<SharedAnswer[]> {
  if (!(await teamHasLinked(admin, teamId, investigatorId))) return [];
  const rows = () => admin.from(TABLE).select("opportunity_id, answer, answered_at").eq("investigator_id", investigatorId);
  const [told, before] = await Promise.all([
    rows().eq("told_office", true).order("answered_at", { ascending: false }).limit(50),
    // Given before the switch existed: "Interested" was shared then, and nothing else was.
    rows().is("told_office", null).eq("answer", "interested").order("answered_at", { ascending: false }).limit(50),
  ]);
  // A database without the column knows only the older rule.
  const found = told.error || before.error ? [await rows().eq("answer", "interested").order("answered_at", { ascending: false }).limit(50)] : [told, before];
  return found
    .flatMap((r) => (r.error ? [] : ((r.data ?? []) as Array<{ opportunity_id: string; answer: string; answered_at: string }>)))
    .flatMap((r) => (isAnswer(r.answer) ? [{ opportunityId: r.opportunity_id, answer: r.answer, on: r.answered_at }] : []))
    .sort((a, b) => b.on.localeCompare(a.on))
    .slice(0, 50);
}
