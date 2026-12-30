/**
 * Reads the morning brief. Server only. Everything about the day comes from
 * Today's own loader, so the two agree; what is added is the signed-in
 * person's notes, reminders and actions, and nobody else's.
 *
 * A database without the two tables has none of these, and the brief is then
 * Today's own order with nothing kept.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OrbitContext } from "@/lib/orbit/context";
import { fixtureDayOf, fixtureMorning } from "@/lib/orbit/fixtures/morning";
import type { MorningAction, MorningFacts, MorningRecord } from "@/lib/orbit/morning/model";
import { getCatalogIndex } from "@/lib/orbit/opportunities/cached-catalog";
import type { TodayFacts } from "@/lib/orbit/today";
import { loadChecks, loadOverlays, loadTodayFacts } from "@/lib/orbit/today-load";
import { createClient } from "@/lib/supabase/server";

const MISSING = /could not find the .*column|column .* does not exist|could not find the table|schema cache|relation .* does not exist/i;
const warn = (what: string, message: string) => {
  if (!MISSING.test(message)) console.warn(`[orbit:morning] ${what}: ${message}`);
};

/** The most rows read for one person. */
const LIMIT = 1000;

type Mine = { teamId: string; userId: string };

/** The person's own notes and reminders. */
export async function loadMorningRecords(db: SupabaseClient, { teamId, userId }: Mine): Promise<MorningRecord[]> {
  const { data, error } = await db.from("orbit_morning_records").select("opportunity_id, note, remind_on, remind_set_on, updated_at").eq("team_id", teamId).eq("user_id", userId).order("updated_at", { ascending: false }).limit(LIMIT);
  if (error) {
    warn("orbit_morning_records", error.message);
    return [];
  }
  return ((data ?? []) as Array<{ opportunity_id: string; note: string | null; remind_on: string | null; remind_set_on: string | null; updated_at: string }>).map((r) => ({ opportunityId: r.opportunity_id, note: r.note, remindOn: r.remind_on?.slice(0, 10) ?? null, remindSetOn: r.remind_set_on?.slice(0, 10) ?? null, updatedAt: r.updated_at }));
}

/** The person's own actions and private questions, without the removed ones. */
export async function loadMorningActions(db: SupabaseClient, { teamId, userId }: Mine): Promise<MorningAction[]> {
  const { data, error } = await db
    .from("orbit_morning_actions")
    .select("id, opportunity_id, label, done_at, investigator_id, question, question_internal_due, created_at, updated_at")
    .eq("team_id", teamId)
    .eq("user_id", userId)
    .is("removed_at", null)
    .order("created_at", { ascending: false })
    .limit(LIMIT);
  if (error) {
    warn("orbit_morning_actions", error.message);
    return [];
  }
  type Row = { id: string; opportunity_id: string; label: string; done_at: string | null; investigator_id: string | null; question: string | null; question_internal_due: string | null; created_at: string; updated_at: string };
  return ((data ?? []) as Row[]).map((r) => ({
    id: r.id,
    opportunityId: r.opportunity_id,
    label: r.label,
    doneAt: r.done_at,
    question: r.investigator_id && r.question ? { investigatorId: r.investigator_id, text: r.question, internalDue: r.question_internal_due?.slice(0, 10) ?? null } : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

/** Today's facts, with the notices the person has a record on and Today does not already hold. */
async function withKept(db: SupabaseClient, facts: TodayFacts, teamId: string, ids: readonly string[]): Promise<TodayFacts> {
  const missing = Array.from(new Set(ids)).filter((id) => !facts.notices.has(id));
  if (!missing.length) return facts;
  const [index, overlays, checks] = await Promise.all([getCatalogIndex("current", facts.today), loadOverlays(db), loadChecks(db, teamId)]);
  const notices = new Map(facts.notices);
  for (const id of missing) {
    const notice = index.byId.get(id)?.notice;
    // A notice that has left the catalog has nothing to come back to.
    if (notice) notices.set(id, { notice, overlay: overlays.get(id) ?? null, check: checks.get(id) ?? null, finding: null, fresh: false });
  }
  return { ...facts, notices };
}

/** The records the brief is built from. The caller has already passed the gate (`getOrbitContext`). */
export async function loadMorningFacts(context: OrbitContext, communitySlug: string | null, opts: { /** Fixtures mode only: which invented morning to show. */ day?: string } = {}): Promise<MorningFacts> {
  if (context.fixtures) return { ...fixtureMorning(await loadTodayFacts(context, communitySlug), fixtureDayOf(opts.day)), routing: context.routing };
  const db = createClient();
  const mine = { teamId: context.team.id, userId: context.viewer.id };
  const [today, records, actions] = await Promise.all([loadTodayFacts(context, communitySlug), loadMorningRecords(db, mine), loadMorningActions(db, mine)]);
  return { today: await withKept(db, today, mine.teamId, records.map((r) => r.opportunityId)), routing: context.routing, records, actions };
}
