/**
 * Reads Today (live map, "What each screen uses"). Server only.
 *
 * Orbit keeps no facts of its own. Every row on Today comes from a loader
 * Discover or Outreach already uses, so the counts agree and a decision made
 * in either interface shows in the other:
 *
 *   - who is waiting, who has not answered, and what is in motion: the
 *     Outreach board (`getMatchBoard`), whose own "Needs you today" is
 *     Today's "Waiting on you" plus "No answer yet";
 *   - who is in range for what, and what the team decided: the review queue
 *     (`getReviewQueue`), with the team's engine and the viewer's own switch
 *     for possible leads, exactly as Discover asks for it;
 *   - what is new since the last visit: Discover's overnight read
 *     (`loadOvernight`), over the same last-visit stamp;
 *   - campus records: the published overlays, and the team's own checks.
 *
 * No result table is queried directly (trap 6). Under the legacy engine the
 * page says matching is not set up.
 *
 * Two things are deliberately narrow:
 *
 *   - eligibility is read only for people who are shortlisted and not yet
 *     written to, through the reader the notice page uses (`loadNoticeFit`),
 *     for a few notices at most;
 *   - a limit read from a notice's own words raises no row for a live team
 *     yet (`DETECTED_LIMITS_LIVE`). The plan asks for the detector's findings
 *     to be read by the owner first.
 *
 * Nothing here writes, sends, or calls a model. In fixtures mode there is no
 * database at all, and the invented day is built instead.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSessionWorkspace } from "@/lib/auth/session";
import { loadNoticeFit } from "@/lib/funding-opportunities/notice-fit";
import { getMatchBoard } from "@/lib/home/cached";
import type { OrbitContext } from "@/lib/orbit/context";
import { fixtureStripDates, fixtureStripParents, fixtureTodayFacts, STRIP_PARENT_ID } from "@/lib/orbit/fixtures/today";
import { getCatalogIndex } from "@/lib/orbit/opportunities/cached-catalog";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { isParentAnnouncement } from "@/lib/orbit/opportunities/parent";
import { loadMatching, loadScopeMembers, loadRecipients, loadSearchPeople, rangeFrom } from "@/lib/orbit/opportunities/load";
import { isCheckState, type CampusCheck, type PublishedOverlay } from "@/lib/orbit/opportunity/campus";
import type { LimitFinding } from "@/lib/orbit/opportunity/limited-detect";
import { scopeCommunity } from "@/lib/orbit/served";
import type { RecipientRecord } from "@/lib/orbit/state";
import { buildToday, type TodayFacts, type TodayMatch, type TodayNotice, type TodayPage, type TodayPair } from "@/lib/orbit/today";
import { SETTLED_LIMIT, settledSince, settledUndoOf, type SettledRecord } from "@/lib/orbit/today-settled";
import { loadMatchBoard, type MatchBoard } from "@/lib/outreach/match-queries";
import type { MatchRow } from "@/lib/outreach/matches";
import { matchKey } from "@/lib/review/decisions";
import { loadOvernight } from "@/lib/review/overnight-queries";
import type { ReviewQueue } from "@/lib/review/queries";
import { exploratoryCapFor } from "@/lib/review/queue";
import { createClient } from "@/lib/supabase/server";

/**
 * Whether a limit found in a notice's own words raises an "Ask about campus"
 * row for a live team. Off until the detector's findings on stored notices
 * have been read by the owner (live map, trap 4). A published campus record
 * raises the row either way, and the opportunity's own page still shows the
 * sentence it found.
 */
export const DETECTED_LIMITS_LIVE = false;

/** Eligibility is read for this many notices at most, the nearest dates first. */
export const ELIGIBILITY_NOTICES = 4;

const MISSING = /could not find the .*column|column .* does not exist|could not find the table|schema cache|relation .* does not exist/i;
const warn = (what: string, message: string) => {
  if (!MISSING.test(message)) console.warn(`[orbit:today] ${what}: ${message}`);
};

// ---------------------------------------------------------------------------
// From records to the model's facts (pure)
// ---------------------------------------------------------------------------

export type AssembleInput = {
  today: string;
  calendar: TodayFacts["calendar"];
  viewer: TodayFacts["viewer"];
  office: string | null;
  classic: boolean;
  community: { label: string; slug: string } | null;
  /** The chosen community's members; null for all communities. */
  members: ReadonlySet<string> | null;
  noticeOf: (id: string) => CatalogNotice | undefined;
  matching: TodayFacts["matching"];
  queue: Pick<ReviewQueue, "pairs" | "decisions"> | null;
  includeLeads: boolean;
  recipients: ReadonlyMap<string, RecipientRecord>;
  /** Null when the Outreach board could not be read. */
  board: Pick<MatchBoard, "rows" | "replyWindowDays"> | null;
  overlays: ReadonlyMap<string, PublishedOverlay>;
  checks: ReadonlyMap<string, CampusCheck>;
  findings: ReadonlyMap<string, LimitFinding>;
  names: ReadonlyMap<string, string>;
  since: string | null;
  fresh: ReadonlySet<string>;
  /** What the assessment says about eligibility, by match, where it was read. */
  eligibility: ReadonlyMap<string, { text: string; settled: boolean }>;
  /** NIH parent announcements in the catalog. They are the same for every community. */
  parents?: readonly CatalogNotice[];
  /** The lines the viewer settled in the last thirty days. */
  settled?: readonly SettledRecord[];
};

/** Pure. The parent announcements in a catalog that are not closed. */
export function parentNotices(notices: Iterable<CatalogNotice>): CatalogNotice[] {
  const out: CatalogNotice[] = [];
  for (const n of Array.from(notices)) if (n.bucket !== "closed" && isParentAnnouncement(n.title, n.scope)) out.push(n);
  return out;
}

/** Pure. One row of the Outreach board as Today reads it. The state and the group are the board's own. */
export function todayMatchOf(row: Pick<MatchRow, "recipientId" | "opportunityId" | "investigatorId" | "name" | "noticeTitle" | "view" | "thread" | "stamps" | "origin">, tier: TodayMatch["tier"]): TodayMatch {
  const sent = row.thread.filter((t) => t.kind === "sent").map((t) => t.when).sort();
  const replies = row.thread.filter((t) => t.kind === "reply");
  return {
    recipientId: row.recipientId,
    opportunityId: row.opportunityId,
    investigatorId: row.investigatorId,
    name: row.name,
    title: row.noticeTitle,
    state: row.view.state,
    group: row.view.group,
    addedAt: row.stamps?.addedAt ?? null,
    contactedAt: row.stamps?.contactedAt ?? null,
    repliedAt: row.stamps?.repliedAt ?? null,
    replyNote: replies.length ? replies[replies.length - 1]!.body : null,
    lastSentAt: sent.length ? sent[sent.length - 1]! : null,
    tier,
    bySearch: row.origin === "investigator",
  };
}

/** Pure. The people in range, by notice, from the queue and the recipient rows. Someone whose name is not in the directory is left out, since a row could not say who they are. */
export function todayPairs(input: Pick<AssembleInput, "queue" | "recipients" | "today" | "includeLeads" | "members" | "names" | "eligibility">): TodayPair[] {
  const range = rangeFrom(input.queue, input.recipients, { today: input.today, includeLeads: input.includeLeads, members: input.members });
  const out: TodayPair[] = [];
  for (const [opportunityId, people] of Array.from(range.pairs)) {
    for (const p of people) {
      const name = input.names.get(p.personId);
      if (!name) continue;
      out.push({ opportunityId, investigatorId: p.personId, name, tier: p.tier, state: p.state, eligibility: input.eligibility.get(matchKey(opportunityId, p.personId)) ?? null });
    }
  }
  return out;
}

/** Pure. Today's facts from the records the loaders returned. */
export function assembleToday(input: AssembleInput): TodayFacts {
  const pairs = todayPairs(input);
  const tierOf = new Map(pairs.map((p) => [matchKey(p.opportunityId, p.investigatorId), p.tier]));
  const matches = (input.board?.rows ?? []).filter((r) => !input.members || input.members.has(r.investigatorId)).map((r) => todayMatchOf(r, tierOf.get(matchKey(r.opportunityId, r.investigatorId)) ?? null));

  const notices = new Map<string, TodayNotice>();
  for (const id of [...pairs.map((p) => p.opportunityId), ...matches.map((m) => m.opportunityId)]) {
    if (notices.has(id)) continue;
    const notice = input.noticeOf(id);
    if (!notice) continue;
    const overlay = input.overlays.get(id) ?? null;
    // The notice's own words are read only where no published record already says it is limited.
    notices.set(id, { notice, overlay, check: input.checks.get(id) ?? null, finding: overlay ? null : (input.findings.get(id) ?? null), fresh: input.fresh.has(id) });
  }

  return {
    today: input.today,
    calendar: input.calendar,
    replyWindowDays: input.board?.replyWindowDays ?? 7,
    since: input.since,
    notices,
    matches,
    pairs,
    matching: input.matching,
    board: input.board != null,
    viewer: input.viewer,
    office: input.office,
    community: input.community,
    classic: input.classic,
    parents: input.parents ?? [],
    settled: input.settled ?? [],
  };
}

/** Pure. The notices whose shortlisted people have not been written to, nearest date first: the ones eligibility is read for. */
export function eligibilityNotices(pairs: readonly TodayPair[], noticeOf: (id: string) => CatalogNotice | undefined, limit: number = ELIGIBILITY_NOTICES): string[] {
  const ids = Array.from(new Set(pairs.filter((p) => p.state === "shortlisted" && p.tier !== "exploratory").map((p) => p.opportunityId)));
  const due = (id: string) => noticeOf(id)?.due ?? "9999-12-31";
  return ids.filter((id) => noticeOf(id) && noticeOf(id)!.bucket !== "closed").sort((a, b) => due(a).localeCompare(due(b)) || a.localeCompare(b)).slice(0, limit);
}

// ---------------------------------------------------------------------------
// Narrow reads. Each is bounded, and each degrades to "not on file".
// ---------------------------------------------------------------------------

/** The published campus records, by notice. The filter is the Opportunities list's own. */
export async function loadOverlays(db: SupabaseClient): Promise<Map<string, PublishedOverlay>> {
  return (await readOverlays(db)) ?? new Map();
}

/** The same, for a caller that must tell "none" from "could not be read", which is null. */
export async function readOverlays(db: SupabaseClient): Promise<Map<string, PublishedOverlay> | null> {
  const { data, error } = await db.from("limited_submission_overlays").select("opportunity_id, internal_due, cap, infoready_url").eq("status", "published").is("deleted_at", null).not("opportunity_id", "is", null);
  if (error) {
    warn("limited_submission_overlays", error.message);
    return MISSING.test(error.message) ? new Map() : null;
  }
  return new Map(((data ?? []) as Array<{ opportunity_id: string; internal_due: string | null; cap: number | null; infoready_url: string | null }>).map((r) => [r.opportunity_id, { internalDue: r.internal_due ? r.internal_due.slice(0, 10) : null, cap: r.cap ?? null, listUrl: r.infoready_url ?? null }]));
}

/** The team's own records of the campus process, by notice. Empty for a database without the table. */
export async function loadChecks(db: SupabaseClient, teamId: string): Promise<Map<string, CampusCheck>> {
  return (await readChecks(db, teamId)) ?? new Map();
}

/** The same, for a caller that must tell "none" from "could not be read", which is null. */
export async function readChecks(db: SupabaseClient, teamId: string): Promise<Map<string, CampusCheck> | null> {
  const { data, error } = await db.from("limited_submission_checks").select("opportunity_id, state, reported_due, note, updated_by, updated_at").eq("team_id", teamId).limit(1000);
  if (error) {
    warn("limited_submission_checks", error.message);
    return MISSING.test(error.message) ? new Map() : null;
  }
  const out = new Map<string, CampusCheck>();
  for (const r of (data ?? []) as Array<{ opportunity_id: string; state?: unknown; reported_due?: string | null; note?: string | null; updated_by?: string | null; updated_at?: string }>) {
    if (!isCheckState(r.state) || !r.updated_at) continue;
    out.set(r.opportunity_id, { state: r.state, reportedDue: r.reported_due ? r.reported_due.slice(0, 10) : null, note: r.note ?? null, updatedBy: r.updated_by ?? null, updatedByName: null, updatedAt: r.updated_at });
  }
  return out;
}

/** The viewer's own settled lines from the last thirty days. Empty for a database without the table. */
export async function loadSettled(db: SupabaseClient, opts: { teamId: string; userId: string; today: string }): Promise<SettledRecord[]> {
  const { data, error } = await db
    .from("orbit_today_settled")
    .select("id, row_id, opportunity_id, notice_title, line, undo, settled_at")
    .eq("team_id", opts.teamId)
    .eq("user_id", opts.userId)
    .is("undone_at", null)
    .gte("settled_at", `${settledSince(opts.today)}T00:00:00Z`)
    .order("settled_at", { ascending: false })
    .limit(SETTLED_LIMIT);
  if (error) {
    warn("orbit_today_settled", error.message);
    return [];
  }
  return ((data ?? []) as Array<{ id: string; row_id: string; opportunity_id: string | null; notice_title: string | null; line: string; undo: unknown; settled_at: string }>).map((r) => ({ id: r.id, rowId: r.row_id, opportunityId: r.opportunity_id, noticeTitle: r.notice_title, line: r.line, undo: settledUndoOf(r.undo), settledAt: r.settled_at }));
}

async function loadViewer(db: SupabaseClient, userId: string): Promise<{ name: string | null; lastVisitAt: string | null }> {
  const { data, error } = await db.from("profiles").select("full_name, last_home_visit_at").eq("id", userId).maybeSingle();
  if (error) warn("profiles", error.message);
  const r = data as { full_name?: string | null; last_home_visit_at?: string | null } | null;
  return { name: r?.full_name?.trim() || null, lastVisitAt: r?.last_home_visit_at ?? null };
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

async function loadLive(context: OrbitContext, communitySlug: string | null): Promise<TodayFacts> {
  const db = createClient();
  const teamId = context.team.id;
  const { today } = context;
  const community = scopeCommunity(context, communitySlug);
  const boardOpts = { teamId, viewerId: context.viewer.id, routing: context.routing, today };

  const [index, matching, recipients, board, overlays, checks, people, members, viewer, session, settled] = await Promise.all([
    getCatalogIndex("current", today),
    loadMatching(db, context),
    loadRecipients(db, teamId),
    getMatchBoard(boardOpts, () => loadMatchBoard(db, boardOpts)).catch((e: unknown) => {
      console.warn(`[orbit:today] outreach board: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }),
    loadOverlays(db),
    loadChecks(db, teamId),
    loadSearchPeople(db),
    loadScopeMembers(db, context, community),
    loadViewer(db, context.viewer.id),
    getSessionWorkspace(),
    loadSettled(db, { teamId, userId: context.viewer.id, today }),
  ]);

  const noticeOf = (id: string) => index.byId.get(id)?.notice;
  const names = new Map(people.map((p) => [p.id, p.fullName]));
  const queue = matching.queue;

  // What is new since the last visit: Discover's own read, over the same stamp.
  const overnight = queue
    ? await loadOvernight(db, { teamId, teamName: context.team.name, userId: context.viewer.id, role: session?.current?.role ?? "member", lastVisitAt: viewer.lastVisitAt, queued: new Set(queue.notices.map((n) => n.id)), today }).catch((e: unknown) => {
        console.warn(`[orbit:today] overnight: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      })
    : null;

  const input: AssembleInput = {
    today,
    calendar: context.calendar,
    viewer: { id: context.viewer.id, name: viewer.name },
    office: context.team.name,
    classic: context.classicAvailable,
    community: community ? { label: community.label, slug: community.slug } : null,
    members,
    noticeOf,
    matching: matching.matching,
    queue,
    includeLeads: matching.showLeads,
    recipients,
    board,
    overlays,
    checks,
    // Off for a live team until the detector's findings have been read (`DETECTED_LIMITS_LIVE`), so no notice text is read here.
    findings: new Map(),
    names,
    since: overnight?.since ?? null,
    fresh: new Set(overnight?.matchedIds ?? []),
    eligibility: new Map(),
    // Read from the catalog that is already in hand: no further query.
    parents: parentNotices(Array.from(index.byId.values(), (e) => e.notice)),
    settled,
  };

  // Eligibility, for the few notices where someone is shortlisted and not yet written to.
  const wanted = matching.matching === "ready" ? eligibilityNotices(todayPairs(input), noticeOf) : [];
  if (!wanted.length) return assembleToday(input);
  const eligibility = new Map<string, { text: string; settled: boolean }>();
  const fits = await Promise.all(
    wanted.map((id) =>
      loadNoticeFit(db, { opportunityId: id, statusBucket: noticeOf(id)!.bucket, fitEngine: matching.engine, limit: 500, exploratoryCap: exploratoryCapFor(matching.showLeads), audience: "strategist", mode: "verdicts" }).catch((e: unknown) => {
        console.warn(`[orbit:today] notice fit: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      }),
    ),
  );
  fits.forEach((fit, i) => {
    for (const m of fit?.matches ?? []) {
      const text = m.verdicts?.eligibility.text?.trim();
      if (text) eligibility.set(matchKey(wanted[i]!, m.investigatorId), { text, settled: m.verdicts!.eligibility.tone === "ok" });
    }
  });
  return assembleToday({ ...input, eligibility });
}

/** The records Today is built from. The caller has already passed the gate (`getOrbitContext`). */
export async function loadTodayFacts(context: OrbitContext, communitySlug: string | null, opts: { searched?: boolean } = {}): Promise<TodayFacts> {
  // Leads are off in the invented world, as they are for a person who has not turned them on.
  if (context.fixtures) return fixtureTodayFacts({ community: communitySlug, includeLeads: false, searched: opts.searched === true, extras: true });
  return loadLive(context, communitySlug);
}

/** From this many invented dates the strip is looked at with its parent announcements crowded too. */
export const STRIP_CROWD = 100;

/**
 * Today's page. `stripDates` is for looking at the strip with none, one or
 * many dates on it, and is honored in fixtures mode only.
 */
export async function loadToday(context: OrbitContext, communitySlug: string | null, opts: { stripDates?: number | null; /** Fixtures mode only: adds one invented answer that was found by searching. */ searched?: boolean } = {}): Promise<TodayPage> {
  const facts = await loadTodayFacts(context, communitySlug, { searched: opts.searched });
  if (!context.fixtures || opts.stripDates == null) return buildToday(facts);
  const crowded = opts.stripDates >= STRIP_CROWD;
  const page = buildToday(crowded ? { ...facts, parents: fixtureStripParents(context.today) } : facts);
  // The parent announcements added for the look have no page of their own, so they lead to the list.
  return { ...page, dates: fixtureStripDates(opts.stripDates, context.today), parents: page.parents.map((p) => (p.id.startsWith(STRIP_PARENT_ID) ? { ...p, href: "/orbit/opportunities" } : p)) };
}
