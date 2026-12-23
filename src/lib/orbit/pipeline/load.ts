/**
 * Reads the Pipeline (live map, "What each screen uses"). Server only.
 *
 * Orbit keeps no stage of its own. The moving columns are the Outreach
 * board's rows, read through the board's own loader and its cache
 * (`getMatchBoard`), so a count here is a count there.
 *
 * The board lists nothing that is finished, and it does not hand out a
 * match's own next step. One more read covers both: the team's person
 * recipients with the stage columns, the same rows the board reads, narrowed
 * to the same team. It is read in pages, and before the stage columns exist
 * it is read without them.
 *
 * By date, the notice dates come from the classic Calendar's loader
 * (`loadCalendarEvents`), so the two show the same days. Orbit names them in
 * its own words: the day the classic screens call internal is OSR routing
 * here, and "Internal deadline" is only ever the campus program's (trap 5).
 * That one comes from the campus records Today already reads.
 *
 * Nothing here writes, sends, or calls a model. In fixtures mode there is no
 * database at all, and the invented pipeline is built instead.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCalendarEvents, type CalendarEvent } from "@/lib/calendar/queries";
import { getMatchBoard } from "@/lib/home/cached";
import type { OrbitContext } from "@/lib/orbit/context";
import { addDays } from "@/lib/orbit/dates";
import { fixturePipelineFacts } from "@/lib/orbit/fixtures/pipeline";
import { loadMembers } from "@/lib/orbit/opportunities/load";
import { chosenCommunity } from "@/lib/orbit/paths";
import { internalDueOf } from "@/lib/orbit/people/load";
import { BOARD_STAGE, buildPipeline, endOf, type DateFacts, type DateKind, type EndedFacts, type LiveFacts, type OwnStep, type PipelineFacts, type PipelinePage, type PipelineView } from "@/lib/orbit/pipeline/model";
import { loadChecks, loadOverlays } from "@/lib/orbit/today-load";
import { loadMatchBoard, type MatchBoard } from "@/lib/outreach/match-queries";
import type { MatchRow, PursuitStage } from "@/lib/outreach/matches";
import type { Outcome, OutreachStage, RecipientStatus } from "@/lib/outreach/types";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { createClient } from "@/lib/supabase/server";

const MISSING = /could not find the .*column|column .* does not exist|could not find the table|schema cache|relation .* does not exist/i;
const ID_CHUNK = 100;
/** How far ahead the dates are read. */
const DAYS_AHEAD = 366;

type ItemRow = { id: string; opportunity_id: string; stage: OutreachStage; funding_opportunities: { id: string; title: string } | Array<{ id: string; title: string }> | null };

export type PlaceRow = {
  id: string;
  item_id: string;
  investigator_id: string | null;
  status: RecipientStatus;
  replied_at: string | null;
  pursuit_stage?: PursuitStage | null;
  pursuit_outcome?: Outcome | null;
  pursuit_note?: string | null;
  pursuit_changed_at?: string | null;
  next_step?: string | null;
  next_step_date?: string | null;
  investigators: { full_name: string } | Array<{ full_name: string }> | null;
};

export type Places = {
  /** The team's notices in Outreach, by item. */
  items: Map<string, { opportunityId: string; title: string; stage: OutreachStage }>;
  rows: PlaceRow[];
};

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

const BASE_COLUMNS = "id, item_id, investigator_id, status, replied_at, investigators(full_name)";
const STAGE_COLUMNS = `${BASE_COLUMNS}, pursuit_stage, pursuit_outcome, pursuit_note, pursuit_changed_at, next_step, next_step_date`;

/** The team's person recipients, with the stage columns where the database has them. Null when they could not be read. */
export async function readPlaces(db: SupabaseClient, teamId: string): Promise<Places | null> {
  const items = await fetchAllRows<ItemRow>(async (from, to) => (await db.from("outreach_items").select("id, opportunity_id, stage, funding_opportunities(id, title)").eq("team_id", teamId).order("id", { ascending: true }).range(from, to)) as unknown as { data: ItemRow[] | null; error: { message: string } | null });
  if (items.error) {
    console.warn(`[orbit:pipeline] outreach_items: ${items.error}`);
    return null;
  }
  const byItem: Places["items"] = new Map();
  for (const i of items.data) {
    const notice = one(i.funding_opportunities);
    if (notice) byItem.set(i.id, { opportunityId: i.opportunity_id, title: notice.title, stage: i.stage });
  }
  const rows: PlaceRow[] = [];
  const ids = Array.from(byItem.keys());
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const chunk = ids.slice(i, i + ID_CHUNK);
    const read = (columns: string) =>
      fetchAllRows<PlaceRow>(async (from, to) => (await db.from("outreach_recipients").select(columns).in("item_id", chunk).eq("kind", "person").is("removed_at", null).order("id", { ascending: true }).range(from, to)) as unknown as { data: PlaceRow[] | null; error: { message: string } | null });
    let res = await read(STAGE_COLUMNS);
    // Before the stage columns exist: the rows without them, as the Outreach board reads them.
    if (res.error && MISSING.test(res.error)) res = await read(BASE_COLUMNS);
    if (res.error) {
      console.warn(`[orbit:pipeline] outreach_recipients: ${res.error}`);
      return null;
    }
    rows.push(...res.data);
  }
  return { items: byItem, rows };
}

// ---------------------------------------------------------------------------
// From records to the model's facts (pure)
// ---------------------------------------------------------------------------

/** Pure. One row of the Outreach board as the Pipeline reads it. The state is the board's own. */
export function liveFactsOf(row: Pick<MatchRow, "recipientId" | "opportunityId" | "investigatorId" | "name" | "noticeTitle" | "view" | "thread" | "stamps" | "dueDate">, step: OwnStep | null): LiveFacts {
  return {
    recipientId: row.recipientId,
    opportunityId: row.opportunityId,
    investigatorId: row.investigatorId,
    name: row.name,
    title: row.noticeTitle,
    state: row.view.state,
    contactedAt: row.stamps?.contactedAt ?? null,
    repliedAt: row.stamps?.repliedAt ?? null,
    stageChangedAt: row.stamps?.pursuitChangedAt ?? null,
    due: row.dueDate,
    step,
    thread: row.thread.map((t) => ({ head: t.head, body: t.body })),
  };
}

/** Pure. Each match's own next step, by recipient. */
export function stepsOf(rows: readonly PlaceRow[]): Map<string, OwnStep> {
  const out = new Map<string, OwnStep>();
  for (const r of rows) {
    const text = r.next_step?.trim();
    if (text) out.set(r.id, { text, date: r.next_step_date ? r.next_step_date.slice(0, 10) : null });
  }
  return out;
}

/** Pure. The matches the Outreach board leaves out, with how each ended. Someone the directory no longer names is left out, since a row could not say who they are. */
export function endedFactsOf(places: Places): EndedFacts[] {
  const out: EndedFacts[] = [];
  for (const r of places.rows) {
    const item = places.items.get(r.item_id);
    const name = one(r.investigators)?.full_name?.trim();
    if (!item || !r.investigator_id || !name) continue;
    const end = endOf({ status: r.status, pursuitStage: r.pursuit_stage ?? null, itemStage: item.stage });
    if (!end) continue;
    out.push({
      recipientId: r.id,
      opportunityId: item.opportunityId,
      investigatorId: r.investigator_id,
      name,
      title: item.title,
      end,
      outcome: end === "outcome" ? (r.pursuit_outcome ?? null) : null,
      note: r.pursuit_note ?? null,
      // A stage carries the day it moved. A person who declined carries the day they answered.
      changedAt: end === "not_for_me" ? (r.replied_at ?? r.pursuit_changed_at ?? null) : (r.pursuit_changed_at ?? null),
    });
  }
  return out;
}

/** What the classic Calendar's loader calls each kind of date, by the first part of the event's id. */
const CALENDAR_KIND: Readonly<Record<string, DateKind>> = { sponsor: "sponsor", osr: "routing", expires: "expires", loi: "letter", next: "step", manual: "entry" };

/**
 * Pure. The classic Calendar's events as dates on notices. Only an event
 * tied to one of the team's Outreach notices is kept: the campus-wide
 * deadlines are not pursuits. The words are Orbit's, so only the day, the
 * kind and, for a step or an entry, what the team wrote are taken.
 */
export function calendarDates(events: readonly CalendarEvent[], noticeOfItem: ReadonlyMap<string, string>): DateFacts[] {
  const out: DateFacts[] = [];
  for (const e of events) {
    const opportunityId = e.itemId ? noticeOfItem.get(e.itemId) : undefined;
    const kind = CALENDAR_KIND[e.id.split("-")[0] ?? ""];
    if (!opportunityId || !kind) continue;
    // "Call the program officer — Notice title": the step is the part before the dash.
    const text = kind === "step" ? e.title.split(" — ")[0]!.trim() : kind === "entry" ? e.title.trim() : null;
    out.push({ date: e.date, kind, opportunityId, text: text || null });
  }
  return out;
}

/** Pure. The dates the board itself holds, for a team with no routing rule or a calendar that could not be read. */
export function boardDates(rows: ReadonlyArray<Pick<MatchRow, "opportunityId" | "dueDate" | "routingDate">>): DateFacts[] {
  const out: DateFacts[] = [];
  for (const r of rows) {
    if (r.dueDate) out.push({ date: r.dueDate, kind: "sponsor", opportunityId: r.opportunityId });
    if (r.routingDate) out.push({ date: r.routingDate, kind: "routing", opportunityId: r.opportunityId });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

async function readBoard(db: SupabaseClient, context: OrbitContext): Promise<MatchBoard | null> {
  const opts = { teamId: context.team.id, viewerId: context.viewer.id, routing: context.routing, today: context.today };
  return getMatchBoard(opts, () => loadMatchBoard(db, opts)).catch((e: unknown) => {
    console.warn(`[orbit:pipeline] outreach board: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  });
}

async function readDates(db: SupabaseClient, context: OrbitContext, board: MatchBoard, places: Places | null, live: readonly LiveFacts[]): Promise<DateFacts[]> {
  const teamId = context.team.id;
  const range = { from: context.today, to: addDays(context.today, DAYS_AHEAD) };
  const [events, overlays, checks] = await Promise.all([
    context.routing && places
      ? loadCalendarEvents(db, teamId, context.routing, range).catch((e: unknown) => {
          console.warn(`[orbit:pipeline] calendar: ${e instanceof Error ? e.message : String(e)}`);
          return null;
        })
      : Promise.resolve(null),
    loadOverlays(db),
    loadChecks(db, teamId),
  ]);
  const noticeOfItem = new Map(Array.from(places?.items ?? []).map(([id, item]) => [id, item.opportunityId]));
  const dates: DateFacts[] = events ? calendarDates(events, noticeOfItem) : boardDates(board.rows);
  // The campus program's own deadline, where one is on file.
  for (const id of new Set(live.map((m) => m.opportunityId))) {
    const internal = internalDueOf(overlays.get(id), checks.get(id));
    if (internal) dates.push({ date: internal, kind: "internal", opportunityId: id });
  }
  // A match's own step with a day: a follow-up.
  for (const m of live) if (m.step?.date) dates.push({ date: m.step.date, kind: "follow", opportunityId: m.opportunityId, recipientId: m.recipientId, text: m.step.text });
  return dates;
}

async function loadLive(context: OrbitContext, communitySlug: string | null, view: PipelineView): Promise<PipelineFacts> {
  const db = createClient();
  const community = chosenCommunity(context.communities, communitySlug);
  const [board, places, members] = await Promise.all([readBoard(db, context), readPlaces(db, context.team.id), community ? loadMembers(db, community.id) : Promise.resolve(null)]);
  const steps = places ? stepsOf(places.rows) : new Map<string, OwnStep>();
  const live = board ? board.rows.map((r) => liveFactsOf(r, steps.get(r.recipientId) ?? null)) : null;
  const moving = (live ?? []).filter((m) => BOARD_STAGE[m.state] != null);
  return {
    today: context.today,
    view,
    community: community ? { label: community.label, slug: community.slug } : null,
    members,
    live,
    ended: places ? endedFactsOf(places) : null,
    replyWindowDays: board?.replyWindowDays ?? 7,
    canMove: Boolean(board?.available),
    dates: view === "dates" && board ? await readDates(db, context, board, places, moving) : null,
  };
}

/** The records the Pipeline is built from. The caller has already passed the gate (`getOrbitContext`). */
export async function loadPipelineFacts(context: OrbitContext, communitySlug: string | null, view: PipelineView, opts: { later?: boolean } = {}): Promise<PipelineFacts> {
  return context.fixtures ? fixturePipelineFacts({ community: communitySlug, view, later: Boolean(opts.later) }) : loadLive(context, communitySlug, view);
}

/**
 * The Pipeline. `later` is a looking aid for fixtures mode only: the
 * invented story opens with nobody past Answered, and this adds invented
 * later stages so those columns can be seen.
 */
export async function loadPipeline(context: OrbitContext, communitySlug: string | null, view: PipelineView, opts: { later?: boolean } = {}): Promise<PipelinePage> {
  return buildPipeline(await loadPipelineFacts(context, communitySlug, view, opts));
}
