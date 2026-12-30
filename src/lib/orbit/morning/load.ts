/**
 * Reads the morning brief and Activity. Server only. Everything about the day comes from
 * Today's own loader, so the two agree; what is added is the signed-in
 * person's notes, reminders and actions, and nobody else's.
 *
 * A database without the two tables has none of these, and the brief is then
 * Today's own order with nothing kept.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OrbitContext } from "@/lib/orbit/context";
import { fixtureActivity, fixtureDayOf, fixtureMorning } from "@/lib/orbit/fixtures/morning";
import type { MorningAction, MorningFacts, MorningRecord } from "@/lib/orbit/morning/model";
import { getCatalogIndex } from "@/lib/orbit/opportunities/cached-catalog";
import type { TodayFacts } from "@/lib/orbit/today";
import { CATALOG_COLUMNS, CATALOG_SOURCE, toCatalogNotice, type CatalogNotice, type CatalogRow } from "@/lib/orbit/opportunities/catalog";
import { loadChecks, loadOverlays, loadSettled, loadTodayFacts } from "@/lib/orbit/today-load";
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
  const { data, error } = await db.from("orbit_morning_records").select("opportunity_id, note, note_at, remind_on, remind_set_on, updated_at").eq("team_id", teamId).eq("user_id", userId).order("updated_at", { ascending: false }).limit(LIMIT);
  if (error) {
    warn("orbit_morning_records", error.message);
    return [];
  }
  return ((data ?? []) as Array<{ opportunity_id: string; note: string | null; note_at?: string | null; remind_on: string | null; remind_set_on: string | null; updated_at: string }>).map((r) => ({ opportunityId: r.opportunity_id, note: r.note, noteAt: r.note_at ?? null, remindOn: r.remind_on?.slice(0, 10) ?? null, remindSetOn: r.remind_set_on?.slice(0, 10) ?? null, updatedAt: r.updated_at }));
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

/** How many of the person's own actions are unfinished, for the tabs. Null where they could not be counted. */
export async function countOpenActions(context: OrbitContext, opts: { /** Fixtures mode only. */ day?: string | null } = {}): Promise<number | null> {
  if (context.fixtures) return fixtureMorning(await loadTodayFacts(context, null), fixtureDayOf(opts.day ?? undefined)).actions.filter((a) => !a.doneAt).length;
  const { data, error } = await createClient().from("orbit_morning_actions").select("id").eq("team_id", context.team.id).eq("user_id", context.viewer.id).is("removed_at", null).is("done_at", null).limit(LIMIT);
  if (!error) return data?.length ?? 0;
  warn("orbit_morning_actions", error.message);
  return null;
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

/** What the brief is built from, and Today's facts as the full list reads them, for its total. */
export type LoadedMorning = MorningFacts & { full: TodayFacts };

/** The records the brief is built from. The caller has already passed the gate (`getOrbitContext`). */
export async function loadMorningFacts(context: OrbitContext, communitySlug: string | null, opts: { /** Fixtures mode only: which invented morning to show. */ day?: string } = {}): Promise<LoadedMorning> {
  if (context.fixtures) {
    const full = await loadTodayFacts(context, communitySlug);
    return { ...fixtureMorning(full, fixtureDayOf(opts.day)), routing: context.routing, full };
  }
  const db = createClient();
  const mine = { teamId: context.team.id, userId: context.viewer.id };
  const [today, records, actions] = await Promise.all([loadTodayFacts(context, communitySlug), loadMorningRecords(db, mine), loadMorningActions(db, mine)]);
  return { today: await withKept(db, today, mine.teamId, records.map((r) => r.opportunityId)), routing: context.routing, records, actions, full: today };
}

/** Notices asked for by id at once. */
const CHUNK = 100;

/** Notices the current catalog no longer holds: archived by the source, or withdrawn. Activity still names them. */
async function readNotices(db: SupabaseClient, ids: readonly string[], today: string): Promise<CatalogNotice[]> {
  const chunks = Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => ids.slice(i * CHUNK, (i + 1) * CHUNK));
  const read = await Promise.all(chunks.map((some) => db.from(CATALOG_SOURCE).select(CATALOG_COLUMNS).in("id", some)));
  return read.flatMap(({ data, error }) => {
    if (error) warn(CATALOG_SOURCE, error.message);
    return ((data ?? []) as unknown as CatalogRow[]).map((r) => toCatalogNotice(r, today));
  });
}

/**
 * The signed-in person's own record, for Activity. It is about them and not
 * about the day, so it reads neither the matches nor the outreach board, and
 * the community chosen elsewhere does not narrow it.
 */
export async function loadActivityFacts(context: OrbitContext, opts: { /** Fixtures mode only: whose invented morning it follows. */ day?: string } = {}): Promise<MorningFacts> {
  if (context.fixtures) return { ...fixtureActivity(await loadTodayFacts(context, null), fixtureDayOf(opts.day)), routing: context.routing };
  const db = createClient();
  const { today } = context;
  const mine = { teamId: context.team.id, userId: context.viewer.id };
  const [records, actions, settled, checks, overlays, index] = await Promise.all([loadMorningRecords(db, mine), loadMorningActions(db, mine), loadSettled(db, { ...mine, today }), loadChecks(db, mine.teamId), loadOverlays(db), getCatalogIndex("current", today)]);
  const replied = Array.from(checks).filter(([, c]) => c.updatedBy === mine.userId).map(([id]) => id);
  const ids = Array.from(new Set([...records.map((r) => r.opportunityId), ...actions.map((a) => a.opportunityId), ...settled.flatMap((s) => s.opportunityId ?? []), ...replied]));
  const found = ids.flatMap((id) => index.byId.get(id)?.notice ?? []);
  const have = new Set(found.map((n) => n.id));
  const missing = ids.filter((id) => !have.has(id));
  const all = missing.length ? [...found, ...(await readNotices(db, missing, today))] : found;
  return {
    today: {
      today,
      calendar: context.calendar,
      replyWindowDays: 7,
      since: null,
      notices: new Map(all.map((notice) => [notice.id, { notice, overlay: overlays.get(notice.id) ?? null, check: checks.get(notice.id) ?? null, finding: null, fresh: false }])),
      matches: [],
      pairs: [],
      matching: "ready",
      board: true,
      viewer: { id: mine.userId, name: null },
      office: context.team.name,
      community: null,
      classic: false,
      parents: [],
      settled,
    },
    routing: context.routing,
    records,
    actions,
  };
}
