/**
 * What the Opportunities screen shows, for one request (spec §3). The page's
 * first render and the search-as-you-type endpoint both call this, so they
 * cannot disagree.
 *
 * It reads through the loaders Discover and Outreach already use, and writes
 * nothing:
 *
 *   - who is in range: the review queue (`getReviewQueue`), with the team's
 *     engine and the viewer's own switch for possible leads, exactly as
 *     Discover asks for it, so the two share one cached answer;
 *   - decisions: the same queue;
 *   - where each person stands: the recipient rows Outreach keeps;
 *   - watches, dismissed notices and saved searches: the tables the classic
 *     Funding Notices screen reads.
 *
 * One question has no existing loader: was a notice assessed at all? The
 * classic notice page answers it for one notice by counting its result rows.
 * This asks the same of the same relation, for the rows on screen only.
 * Without it "nobody is in range" and "not assessed yet" would look alike,
 * which spec §3 forbids.
 *
 * In fixtures mode nothing here touches a database.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import { loadTeamFitEngine, resultTable, type FitEngine } from "@/lib/fit/flag";
import { fetchSavedFundingSearchesForTeam } from "@/lib/funding-opportunities/saved-funding-search-query";
import { DIRECTORY_TAG } from "@/lib/investigators/cached-directory";
import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_SAVED_SEARCHES, fixtureAssessed, fixtureOpportunityFacts } from "@/lib/orbit/fixtures/opportunities";
import { getCatalogIndex } from "@/lib/orbit/opportunities/cached-catalog";
import { buildOpportunities, countOpenNow, unmatchedShown, withAssessed, type OpportunityFacts, type OppRequest, type OppResult, type RangePair, type RangeTier } from "@/lib/orbit/opportunities/model";
import { orbitSavedSearches, queryKey, type SavedOrbitSearch } from "@/lib/orbit/opportunities/saved";
import { isOwnCommunities, scopeCommunity } from "@/lib/orbit/served";
import type { SearchPerson } from "@/lib/orbit/search/parse";
import { matchState, type OrbitState, type RecipientRecord } from "@/lib/orbit/state";
import type { PursuitStage } from "@/lib/outreach/matches";
import type { Outcome, RecipientStatus } from "@/lib/outreach/types";
import { getReviewQueue } from "@/lib/review/cached-queue";
import { matchKey } from "@/lib/review/decisions";
import { loadReviewQueue, loadShowExploratory, type ReviewQueue } from "@/lib/review/queries";
import { exploratoryCapFor } from "@/lib/review/queue";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { createClient } from "@/lib/supabase/server";

export type WatchedSearch = SavedOrbitSearch & { openNow: number };

export type OpportunitiesPayload = {
  result: OppResult;
  /** Searches to try, shown while the bar is empty. */
  tries: string[];
  /** The searches watched from Orbit, with what each finds now. Listed on Watching when nothing is typed. */
  searches: WatchedSearch[];
  /** How many of the team's saved searches were saved in the classic screen, which Orbit does not list. */
  classicSearches: number;
  /** The saved search that already holds what is typed, when there is one. */
  watchingSearchId: string | null;
};

const MISSING = /could not find the .*column|column .* does not exist|could not find the table|schema cache|relation .* does not exist/i;
const ID_CHUNK = 100;

// ---------------------------------------------------------------------------
// Narrow reads
// ---------------------------------------------------------------------------

/** The directory's names, for reading a person out of a search. Nothing but names and ids. */
async function readPeople(db: SupabaseClient): Promise<SearchPerson[]> {
  const { data, error } = await fetchAllRows<{ id: string; first_name: string | null; last_name: string | null; full_name: string | null }>(
    async (from, to) => await db.from("investigators").select("id, first_name, last_name, full_name").is("archived_at", null).order("id", { ascending: true }).range(from, to),
  );
  if (error) throw new Error(`investigators: ${error}`);
  return data.filter((r) => r.full_name?.trim()).map((r) => ({ id: r.id, fullName: r.full_name!.trim(), firstName: r.first_name?.trim() ?? "", lastName: r.last_name?.trim() ?? "" }));
}

/** The names from the data cache, dropped by every write that changes the directory. */
const cachedPeople = unstable_cache(
  async (): Promise<SearchPerson[]> => {
    const db = createServiceRoleClient();
    if (!db) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured");
    return readPeople(db);
  },
  ["orbit-people-names"],
  { revalidate: 5 * 60, tags: [DIRECTORY_TAG] },
);

/** The directory's names from the cache; read with the given client when there is no cache to ask. Never throws: without names, no person is read out of a search. */
export async function loadSearchPeople(db: SupabaseClient): Promise<SearchPerson[]> {
  try {
    return await cachedPeople();
  } catch {
    return readPeople(db).catch(() => []);
  }
}

/** The notices the campus program lists as one per institution, with the internal deadline where it gave one. The filter is `limitedOpportunityIds`'s own. */
async function loadLimited(db: SupabaseClient): Promise<Map<string, string | null>> {
  return (await readLimited(db)) ?? new Map();
}

/** The same, for a caller that must tell "none listed" from "could not be read", which is null. */
export async function readLimited(db: SupabaseClient): Promise<Map<string, string | null> | null> {
  const { data, error } = await db.from("limited_submission_overlays").select("opportunity_id, internal_due").eq("status", "published").is("deleted_at", null).not("opportunity_id", "is", null);
  if (error) {
    if (MISSING.test(error.message)) return new Map();
    console.warn(`[orbit] limited_submission_overlays: ${error.message}`);
    return null;
  }
  return new Map(((data ?? []) as Array<{ opportunity_id: string; internal_due: string | null }>).map((r) => [r.opportunity_id, r.internal_due ? r.internal_due.slice(0, 10) : null]));
}

export async function loadIdSet(db: SupabaseClient, table: "opportunity_watches" | "dismissed_funding_opportunities", teamId: string): Promise<Set<string>> {
  const { data, error } = await fetchAllRows<{ opportunity_id: string }>(async (from, to) => await db.from(table).select("opportunity_id").eq("team_id", teamId).order("opportunity_id", { ascending: true }).range(from, to));
  if (error && !MISSING.test(error)) console.warn(`[orbit] ${table}: ${error}`);
  return new Set(data.map((r) => r.opportunity_id));
}

/**
 * A community's members, and the day the first of them was added. Null when
 * they could not be read, which is not the same as nobody.
 */
export async function readMembers(db: SupabaseClient, communityId: string): Promise<{ ids: Set<string>; since: string | null } | null> {
  const { data, error } = await fetchAllRows<{ investigator_id: string; added_at: string | null }>(async (from, to) => await db.from("community_members").select("investigator_id, added_at").eq("community_id", communityId).order("investigator_id", { ascending: true }).range(from, to));
  if (error) {
    console.warn(`[orbit] community_members: ${error}`);
    return null;
  }
  const days = data.map((r) => r.added_at?.slice(0, 10)).filter((d): d is string => Boolean(d)).sort();
  return { ids: new Set(data.map((r) => r.investigator_id)), since: days[0] ?? null };
}

export async function loadMembers(db: SupabaseClient, communityId: string): Promise<Set<string>> {
  const { data, error } = await fetchAllRows<{ investigator_id: string }>(async (from, to) => await db.from("community_members").select("investigator_id").eq("community_id", communityId).order("investigator_id", { ascending: true }).range(from, to));
  if (error) console.warn(`[orbit] community_members: ${error}`);
  return new Set(data.map((r) => r.investigator_id));
}

/**
 * The people a view is limited to. A chosen community: its members. None
 * chosen: nobody is left out (null). For a person with a list of their own
 * and none chosen (`OWN_COMMUNITIES`): the members of all their communities.
 */
export async function loadScopeMembers(db: SupabaseClient, context: Pick<OrbitContext, "communities">, community: { id: string; slug: string } | null): Promise<Set<string> | null> {
  if (!community) return null;
  if (!isOwnCommunities(community)) return loadMembers(db, community.id);
  const sets = await Promise.all(context.communities.map((c) => loadMembers(db, c.id)));
  const all = new Set<string>();
  for (const set of sets) for (const id of Array.from(set)) all.add(id);
  return all;
}

type RecipientRow = { item_id: string; investigator_id: string | null; status: RecipientStatus; pursuit_stage?: PursuitStage | null; pursuit_outcome?: Outcome | null };

/**
 * Where each person the team has put on a notice stands: Outreach's
 * recipient rows, by match. Removed rows do not count, as on the Outreach
 * board. Both reads are paged, so a team with more than a thousand rows is
 * read whole.
 */
export async function loadRecipients(db: SupabaseClient, teamId: string): Promise<Map<string, RecipientRecord>> {
  return (await readRecipients(db, teamId)).recipients;
}

/**
 * The same rows, with what a caller needs before it may say that someone was
 * not asked: `complete` is false when any part could not be read, and
 * `noticeOf` says which notice each outreach item is about.
 */
export async function readRecipients(db: SupabaseClient, teamId: string): Promise<{ recipients: Map<string, RecipientRecord>; noticeOf: Map<string, string>; complete: boolean }> {
  const out = new Map<string, RecipientRecord>();
  let complete = true;
  const items = await fetchAllRows<{ id: string; opportunity_id: string }>(async (from, to) => await db.from("outreach_items").select("id, opportunity_id").eq("team_id", teamId).order("id", { ascending: true }).range(from, to));
  if (items.error) {
    console.warn(`[orbit] outreach_items: ${items.error}`);
    return { recipients: out, noticeOf: new Map(), complete: false };
  }
  const noticeOf = new Map(items.data.map((i) => [i.id, i.opportunity_id]));
  const itemIds = Array.from(noticeOf.keys());
  for (let i = 0; i < itemIds.length; i += ID_CHUNK) {
    const ids = itemIds.slice(i, i + ID_CHUNK);
    const read = (columns: string) =>
      fetchAllRows<RecipientRow>(async (from, to) => (await db.from("outreach_recipients").select(columns).in("item_id", ids).eq("kind", "person").is("removed_at", null).order("id", { ascending: true }).range(from, to)) as unknown as { data: RecipientRow[] | null; error: { message: string } | null });
    let res = await read("item_id, investigator_id, status, pursuit_stage, pursuit_outcome");
    // Before the match-stage migration: the rows without their stage, as the Outreach board reads them.
    if (res.error && MISSING.test(res.error)) res = await read("item_id, investigator_id, status");
    if (res.error) {
      console.warn(`[orbit] outreach_recipients: ${res.error}`);
      complete = false;
      continue;
    }
    for (const r of res.data) {
      const notice = noticeOf.get(r.item_id);
      if (!notice || !r.investigator_id) continue;
      out.set(matchKey(notice, r.investigator_id), { status: r.status, removedAt: null, pursuitStage: r.pursuit_stage ?? null, pursuitOutcome: r.pursuit_outcome ?? null, pursuitNote: null });
    }
  }
  return { recipients: out, noticeOf, complete };
}

/**
 * Of these notices, the ones with at least one assessment at any tier. Null
 * when it could not be read. The relation is the one the classic notice page
 * counts (`loadNoticeFit`): every result under Fit-v3, not only the
 * recommended ones.
 */
async function loadAssessed(db: SupabaseClient, engine: FitEngine, ids: readonly string[]): Promise<Set<string> | null> {
  if (!ids.length) return new Set();
  if (engine === "legacy") return null;
  const table = engine === "fit-v3" ? "fit_v3_results" : resultTable(engine);
  const out = new Set<string>();
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const chunk = ids.slice(i, i + ID_CHUNK);
    const { data, error } = await fetchAllRows<{ opportunity_id: string }>(async (from, to) => await db.from(table).select("opportunity_id").in("opportunity_id", chunk).order("opportunity_id", { ascending: true }).range(from, to), { maxRows: 20_000 });
    if (error) {
      if (!MISSING.test(error)) console.warn(`[orbit] ${table}: ${error}`);
      return null;
    }
    for (const r of data) out.add(r.opportunity_id);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The facts
// ---------------------------------------------------------------------------

const IN_RANGE: ReadonlySet<string> = new Set(["strong", "moderate", "exploratory"]);

export type Matching = { engine: FitEngine; showLeads: boolean; queue: ReviewQueue | null; matching: OpportunityFacts["matching"] };

/** The review queue as Discover asks for it, with the team's engine and the viewer's own switch for possible leads. Today reads it through here too, so the screens share one cached answer. */
export async function loadMatching(db: SupabaseClient, context: OrbitContext): Promise<Matching> {
  const [engine, showLeads] = await Promise.all([loadTeamFitEngine(db, context.team.id), loadShowExploratory(db, context.viewer.id)]);
  // Under the legacy engine there are no assessments to read: Orbit says matching is not set up, and guesses nothing.
  if (engine === "legacy") return { engine, showLeads, queue: null, matching: "not_set_up" };
  const opts = { teamId: context.team.id, today: context.today, fitEngine: engine, exploratoryCap: exploratoryCapFor(showLeads), viewer: context.viewer };
  try {
    const queue = await getReviewQueue(opts, () => loadReviewQueue(db, opts));
    return { engine, showLeads, queue, matching: queue.available ? "ready" : "unavailable" };
  } catch (e) {
    console.warn(`[orbit] review queue: ${e instanceof Error ? e.message : String(e)}`);
    return { engine, showLeads, queue: null, matching: "unavailable" };
  }
}

/** Pure. Who is in range for what, and where each stands, from the queue's listed pairs and the two records beside them. */
export function rangeFrom(queue: Pick<ReviewQueue, "pairs" | "decisions"> | null, recipients: ReadonlyMap<string, RecipientRecord>, opts: { today: string; includeLeads: boolean; members: ReadonlySet<string> | null }): Pick<OpportunityFacts, "pairs" | "rangeOf" | "asked"> {
  const pairs = new Map<string, RangePair[]>();
  const rangeOf = new Map<string, Set<string>>();
  const listed = new Set<string>();
  for (const p of queue?.pairs.pairs ?? []) {
    if (!IN_RANGE.has(p.tier)) continue;
    const key = matchKey(p.opportunityId, p.investigatorId);
    listed.add(key);
    rangeOf.set(p.investigatorId, (rangeOf.get(p.investigatorId) ?? new Set()).add(p.opportunityId));
    if (opts.members && !opts.members.has(p.investigatorId)) continue;
    const tier = p.tier as RangeTier;
    const state: OrbitState = matchState({ tier, decision: queue?.decisions.get(key) ?? null, recipient: recipients.get(key) ?? null }, { today: opts.today, includeLeads: opts.includeLeads })?.state ?? "new";
    pairs.set(p.opportunityId, [...(pairs.get(p.opportunityId) ?? []), { personId: p.investigatorId, tier, state }]);
  }
  // People the team put on a notice without their being in range: they are not counted as in range, and the row still says where they stand.
  const asked = new Map<string, OrbitState[]>();
  for (const [key, recipient] of Array.from(recipients)) {
    if (listed.has(key)) continue;
    const [notice, personId] = key.split(":") as [string, string];
    if (opts.members && !opts.members.has(personId)) continue;
    const state = matchState({ tier: null, decision: null, recipient }, { today: opts.today, includeLeads: opts.includeLeads })?.state;
    if (state) asked.set(notice, [...(asked.get(notice) ?? []), state]);
  }
  return { pairs, rangeOf, asked };
}

async function loadLive(context: OrbitContext, request: OppRequest, communitySlug: string | null): Promise<OpportunitiesPayload> {
  const db = createClient();
  const teamId = context.team.id;
  const community = scopeCommunity(context, communitySlug);
  const [index, matching, recipients, limited, watched, dismissed, saved, people, members] = await Promise.all([
    getCatalogIndex(request.closed ? "all" : "current", context.today),
    loadMatching(db, context),
    loadRecipients(db, teamId),
    loadLimited(db),
    loadIdSet(db, "opportunity_watches", teamId),
    loadIdSet(db, "dismissed_funding_opportunities", teamId),
    fetchSavedFundingSearchesForTeam(db, teamId, 50),
    loadSearchPeople(db),
    loadScopeMembers(db, context, community),
  ]);

  const facts: OpportunityFacts = {
    today: context.today,
    calendar: context.calendar,
    index,
    matching: matching.matching,
    ...rangeFrom(matching.queue, recipients, { today: context.today, includeLeads: matching.showLeads, members }),
    limited,
    watched,
    dismissed,
    people,
    community: community && members ? { label: community.label, members } : null,
  };

  const built = buildOpportunities(request, facts);
  const result = withAssessed(built, matching.matching === "ready" ? await loadAssessed(db, matching.engine, unmatchedShown(built)) : null);
  return withSearches(result, facts, orbitSavedSearches(saved.rows), false);
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Pure. Searches to try. The invented world has the handoff's own; a live team gets ones that name no person and no topic, since Orbit does not know its topics. */
export function triesFor(fixtures: boolean, today: string): string[] {
  if (fixtures) return ["T cell memory", "R01 due before March", "early-career over $150k", "for Theo", "heart failure", "one per institution"];
  const month = MONTH_NAMES[(Number(today.slice(5, 7)) + 2) % 12]!;
  return [`R01 due before ${month}`, "early-career over $150k", "one per institution", "no clinical trial next 60 days", "NIH letter of intent"];
}

/** Pure. Adds the watched searches: listed on Watching when nothing is typed, and counted on its chip. */
function withSearches(result: OppResult, facts: OpportunityFacts, saved: { orbit: SavedOrbitSearch[]; classic: number }, fixtures: boolean): OpportunitiesPayload {
  const q = result.request.q;
  const listed = !q && result.request.view === "watching";
  const searches = listed ? saved.orbit.map((s) => ({ ...s, openNow: countOpenNow(s.query, facts) })) : [];
  return {
    result: q ? result : { ...result, counts: { ...result.counts, watching: result.counts.watching + saved.orbit.length } },
    tries: triesFor(fixtures, facts.today),
    searches,
    classicSearches: saved.classic,
    watchingSearchId: q ? (saved.orbit.find((s) => queryKey(s.query) === queryKey(q))?.id ?? null) : null,
  };
}

/** What the Opportunities screen shows for a request. The caller has already passed the gate (`getOrbitContext`). */
export async function loadOpportunities(context: OrbitContext, request: OppRequest, communitySlug: string | null): Promise<OpportunitiesPayload> {
  if (!context.fixtures) return loadLive(context, request, communitySlug);
  // Leads are off in the invented world, as they are for a person who has not turned them on.
  const facts = fixtureOpportunityFacts({ community: communitySlug, includeLeads: false });
  const built = buildOpportunities(request, facts);
  const result = withAssessed(built, fixtureAssessed(unmatchedShown(built)));
  return withSearches(result, facts, { orbit: FIXTURE_SAVED_SEARCHES.map((s) => ({ ...s })), classic: 0 }, true);
}
