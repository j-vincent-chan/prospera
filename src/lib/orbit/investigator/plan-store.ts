/**
 * The two tables of an investigator's own plans (investigator plan, step 8).
 * Server only, with the service-role client: neither has a policy.
 *
 * This is the only file that names them, and a test keeps it so
 * (`private-boundary.test.ts`). What holds here:
 *   - Every read and write is filtered by the investigator the caller
 *     resolved from an account. No function takes a person from a request.
 *   - Nothing here is offered to a strategist, an export, an email, a
 *     scheduled job or the matching. There is no read for an office.
 *   - Nothing here logs a week, a notice or an answer.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { CHECK_ANSWERS, CHECK_CODES, mondayOf, NO_PLAN, type CheckAnswer, type CheckAnswers, type CheckCode, type MePlan, type NoticeNote } from "@/lib/orbit/investigator/plan";

const WEEKS = "investigator_away_weeks";
const NOTES = "investigator_notice_notes";
const MISSING = /investigator_away_weeks|investigator_notice_notes|schema cache|does not exist|PGRST205|42P01/i;
const KEY = "investigator_id,opportunity_id";

/** Only what is a known question and a known answer. Anything else in the row is left out. */
function checksOf(raw: unknown): CheckAnswers {
  const out: CheckAnswers = {};
  if (raw && typeof raw === "object") for (const code of CHECK_CODES) { const a = (raw as Record<string, unknown>)[code]; if ((CHECK_ANSWERS as readonly unknown[]).includes(a)) out[code] = a as CheckAnswer; }
  return out;
}

/** The person's own plan, for their own pages. A week that has gone by is not asked for. */
export async function readOwnPlan(admin: SupabaseClient, investigatorId: string, today: string): Promise<MePlan> {
  const [weeks, notes] = await Promise.all([
    admin.from(WEEKS).select("week_start").eq("investigator_id", investigatorId).gte("week_start", mondayOf(today)).limit(200),
    admin.from(NOTES).select("opportunity_id, saved_at, checks, bring_back_on").eq("investigator_id", investigatorId).limit(1000),
  ]);
  const error = weeks.error ?? notes.error;
  if (error) return MISSING.test(`${error.message} ${error.code ?? ""}`) ? NO_PLAN : { ...NO_PLAN, state: "unread" };
  type Row = { opportunity_id: string; saved_at: string | null; checks: unknown; bring_back_on: string | null };
  return {
    state: "ready",
    away: ((weeks.data ?? []) as Array<{ week_start: string }>).map((w) => w.week_start.slice(0, 10)).sort(),
    notes: new Map(((notes.data ?? []) as Row[]).map((r): [string, NoticeNote] => [r.opportunity_id, { savedAt: r.saved_at, checks: checksOf(r.checks), back: r.bring_back_on?.slice(0, 10) ?? null }])),
  };
}

export async function setAwayWeek(admin: SupabaseClient, input: { investigatorId: string; week: string; away: boolean }): Promise<boolean> {
  const { error } = input.away
    ? await admin.from(WEEKS).upsert({ investigator_id: input.investigatorId, week_start: input.week }, { onConflict: "investigator_id,week_start" })
    : await admin.from(WEEKS).delete().eq("investigator_id", input.investigatorId).eq("week_start", input.week);
  return !error;
}

/** Writes the named columns and leaves the others of the row as they are. */
async function note(admin: SupabaseClient, investigatorId: string, opportunityId: string, columns: Record<string, unknown>): Promise<boolean> {
  const { error } = await admin.from(NOTES).upsert({ investigator_id: investigatorId, opportunity_id: opportunityId, ...columns, updated_at: new Date().toISOString() }, { onConflict: KEY });
  return !error;
}

export const setSaved = (admin: SupabaseClient, input: { investigatorId: string; opportunityId: string; saved: boolean }): Promise<boolean> => note(admin, input.investigatorId, input.opportunityId, { saved_at: input.saved ? new Date().toISOString() : null });

export const setBringBack = (admin: SupabaseClient, input: { investigatorId: string; opportunityId: string; on: string | null }): Promise<boolean> => note(admin, input.investigatorId, input.opportunityId, { bring_back_on: input.on });

/** The bring-back day as it stands, so that a failed answer can put it back. Undefined where it could not be read. */
export async function readBringBack(admin: SupabaseClient, investigatorId: string, opportunityId: string): Promise<string | null | undefined> {
  const { data, error } = await admin.from(NOTES).select("bring_back_on").eq("investigator_id", investigatorId).eq("opportunity_id", opportunityId).maybeSingle();
  return error ? undefined : ((data as { bring_back_on: string | null } | null)?.bring_back_on ?? null);
}

/** One answer to one check, or none. The person's other answers on the notice stay. */
export async function setCheck(admin: SupabaseClient, input: { investigatorId: string; opportunityId: string; code: CheckCode; answer: CheckAnswer | null }): Promise<boolean> {
  const now = await admin.from(NOTES).select("checks").eq("investigator_id", input.investigatorId).eq("opportunity_id", input.opportunityId).maybeSingle();
  if (now.error) return false;
  const checks = checksOf((now.data as { checks: unknown } | null)?.checks);
  if (input.answer) checks[input.code] = input.answer;
  else delete checks[input.code];
  return note(admin, input.investigatorId, input.opportunityId, { checks });
}
