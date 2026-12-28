/**
 * Reads People and one person (live map, "What each screen uses"). Server
 * only.
 *
 * Orbit keeps no facts about a person. Every read here is one a classic
 * screen already makes, so the two interfaces agree:
 *
 *   - who is in the directory, what they work on and their award years: the
 *     Investigators directory (`loadDirectory`, through its cache);
 *   - who is in range for what, and what the team decided: the review queue
 *     (`loadMatching`), with the team's engine and the viewer's own switch
 *     for possible leads, exactly as Discover asks for it;
 *   - where each conversation stands and what was said: the Outreach board
 *     (`getMatchBoard`) and the recipient rows beside it;
 *   - one person's reasons and ruled-out notices: the profile's own reader
 *     (`loadInvestigatorFitSurface`);
 *   - one person's papers, awards and trials: the tables the classic profile
 *     reads, narrowed to that person.
 *
 * No result table is queried directly (trap 6). Under the legacy engine the
 * page says matching is not set up.
 *
 * Publications are asked for as verified only, and the ring drops anything
 * else again. A paper that is not verified never reaches the page.
 *
 * The list reads no publications at all. Drawing a small ring beside every
 * name would mean reading every person's papers on each visit, which is the
 * kind of read that has stalled the database before.
 *
 * The one new table is `investigator_notes`. Until its migration is applied
 * the read finds no table, and the page says notes are not set up.
 *
 * Nothing here writes, sends, or calls a model. In fixtures mode there is no
 * database at all, and the invented people are built instead.
 */
import { classicOnce } from "@/lib/orbit/cut-over";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadInvestigatorFitSurface, type InvestigatorFitRow } from "@/lib/fit/investigator-fits";
import { getMatchBoard } from "@/lib/home/cached";
import { getDirectory } from "@/lib/investigators/cached-directory";
import { loadDirectory, type DirectoryPerson } from "@/lib/investigators/directory";
import type { OrbitContext } from "@/lib/orbit/context";
import { fixturePeopleFacts, fixturePersonFacts } from "@/lib/orbit/fixtures/people";
import { getCatalogIndex } from "@/lib/orbit/opportunities/cached-catalog";
import { loadMatching, loadScopeMembers, loadRecipients, rangeFrom } from "@/lib/orbit/opportunities/load";
import type { CampusCheck, PublishedOverlay } from "@/lib/orbit/opportunity/campus";
import { loadPagePhotos } from "@/lib/orbit/photos-load";
import { scopeCommunity } from "@/lib/orbit/served";
import { awardsFrom, buildPeople, buildPerson, type HistoryFacts, type ListPerson, type NoteFacts, type PeopleFacts, type PeoplePage, type PersonFacts, type PersonPair, type PersonPage, type PersonPairFacts } from "@/lib/orbit/people/model";
import type { RingHeading, RingSource } from "@/lib/orbit/ring";
import { matchState, type RecipientRecord } from "@/lib/orbit/state";
import { loadChecks, loadOverlays } from "@/lib/orbit/today-load";
import { loadMatchBoard, type MatchBoard } from "@/lib/outreach/match-queries";
import { matchKey } from "@/lib/review/decisions";
import type { ReviewQueue } from "@/lib/review/queries";
import { academicRank } from "@/lib/review/queue";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { createClient } from "@/lib/supabase/server";

const MISSING = /could not find the .*column|column .* does not exist|could not find the table|schema cache|relation .* does not exist/i;
const warn = (what: string, message: string) => {
  if (!MISSING.test(message)) console.warn(`[orbit:people] ${what}: ${message}`);
};

/**
 * How many reasons are read for one person: as many as the page lists, and
 * never fewer than FIT_ROWS. Reasons are read close fits first, so a fixed 50
 * left the last "worth checking" rows of a busy person with no reason.
 */
const FIT_ROWS = 50;
const MOST_FIT_ROWS = 200;
const RULED_OUT_ROWS = 12;
/** The most publication rows read for one person. */
const PUBLICATION_ROWS = 3000;
const NOTE_ROWS = 200;

// ---------------------------------------------------------------------------
// From records to the model's facts (pure)
// ---------------------------------------------------------------------------

/**
 * Pure. Where each person stands on each notice, from the review queue's
 * listed pairs and the recipient rows: everyone in range, and everyone the
 * office put on a notice without their being in range. The list and the
 * person's page both read this, so they count the same notices.
 */
export function pairsByPerson(queue: Pick<ReviewQueue, "pairs" | "decisions"> | null, recipients: ReadonlyMap<string, RecipientRecord>, opts: { today: string; includeLeads: boolean }): Map<string, PersonPair[]> {
  const out = new Map<string, PersonPair[]>();
  const push = (personId: string, pair: PersonPair) => out.set(personId, [...(out.get(personId) ?? []), pair]);
  const listed = new Set<string>();
  const range = rangeFrom(queue, recipients, { today: opts.today, includeLeads: opts.includeLeads, members: null });
  for (const [opportunityId, people] of Array.from(range.pairs)) {
    for (const p of people) {
      listed.add(matchKey(opportunityId, p.personId));
      push(p.personId, { opportunityId, tier: p.tier, state: p.state });
    }
  }
  for (const [key, recipient] of Array.from(recipients)) {
    if (listed.has(key)) continue;
    const [opportunityId, personId] = key.split(":") as [string, string];
    const state = matchState({ tier: null, decision: null, recipient }, opts)?.state;
    if (state && opportunityId && personId) push(personId, { opportunityId, tier: null, state });
  }
  return out;
}

/** Pure. The latest year in a person's award record, leaving out awards they said are not theirs. */
export function lastFundedYear(grants: ReadonlyArray<{ fiscal_year: number | null; identity_status?: string | null }>): number | null {
  let best: number | null = null;
  for (const g of grants) {
    const year = Number(g.fiscal_year);
    if (g.identity_status === "rejected" || g.fiscal_year == null || !Number.isFinite(year)) continue;
    if (best == null || year > best) best = year;
  }
  return best;
}

/** Pure. One person of the directory as the list reads them. */
export function listPersonOf(p: Pick<DirectoryPerson, "id" | "fullName" | "departmentLine" | "tags" | "grants">): ListPerson {
  return { id: p.id, name: p.fullName, role: p.departmentLine, works: p.tags, lastFundedYear: lastFundedYear(p.grants) };
}

/** Pure. A publication row as the ring reads it. Headings that are not in the stored shape are dropped. */
export function ringSourceOf(row: { pmid: string | null; publication_date: string | null; author_position?: string | null; mesh?: unknown; identity_status?: string | null }): RingSource {
  const year = row.publication_date ? Number(row.publication_date.slice(0, 4)) : NaN;
  const headings: RingHeading[] = [];
  if (Array.isArray(row.mesh)) {
    for (const h of row.mesh as unknown[]) {
      if (h && typeof h === "object" && typeof (h as { name?: unknown }).name === "string") headings.push({ name: (h as { name: string }).name, major: (h as { major?: unknown }).major === true });
    }
  }
  return { pmid: String(row.pmid ?? ""), year: Number.isFinite(year) && year > 1800 ? year : null, position: row.author_position ?? null, headings, verified: row.identity_status === "verified" };
}

/** Pure. The line under a person's name: rank, department, division. A department with no rank says the appointment is not on file. */
export function roleOf(p: { rank?: string | null; home_department?: string | null; division?: string | null }): string | null {
  const rank = academicRank(p.rank);
  const where = [p.home_department?.trim(), p.division?.trim()].filter(Boolean).join(" · ");
  if (rank) return [rank, where].filter(Boolean).join(" · ");
  return where ? `${where} · Appointment not on file` : null;
}

/** Pure. The internal deadline on file for a notice: the published one, else the one the team recorded. */
export function internalDueOf(overlay: PublishedOverlay | null | undefined, check: CampusCheck | null | undefined): string | null {
  return overlay?.internalDue ?? (check?.state === "known" ? check.reportedDue : null);
}

/** Pure. The reason and the standing of each assessed notice, from the profile's own rows. */
export function fitFacts(rows: readonly Pick<InvestigatorFitRow, "opportunityId" | "why" | "verdicts">[]): Map<string, { why: string | null; cannotAssess: boolean; label: string | null }> {
  return new Map(rows.map((r) => [r.opportunityId, { why: r.verdicts?.reason?.trim() || r.why?.trim() || null, cannotAssess: r.verdicts?.label === "cannot_assess", label: r.verdicts?.label ?? null }]));
}

/** Pure. Every line the office and one person exchanged, with the notice each belongs to. */
export function historyOf(rows: ReadonlyArray<Pick<MatchBoard["rows"][number], "investigatorId" | "noticeTitle" | "thread">>, personId: string): HistoryFacts[] {
  return rows.filter((r) => r.investigatorId === personId).flatMap((r) => r.thread.map((t) => ({ when: t.when, head: t.head, body: t.body, title: r.noticeTitle })));
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

async function readBoard(db: SupabaseClient, context: OrbitContext): Promise<MatchBoard | null> {
  const opts = { teamId: context.team.id, viewerId: context.viewer.id, routing: context.routing, today: context.today };
  return getMatchBoard(opts, () => loadMatchBoard(db, opts)).catch((e: unknown) => {
    console.warn(`[orbit:people] outreach board: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  });
}

async function loadLiveList(context: OrbitContext, communitySlug: string | null): Promise<PeopleFacts> {
  const db = createClient();
  const community = scopeCommunity(context, communitySlug);
  const [directory, index, matching, recipients, board, members] = await Promise.all([
    getDirectory(() => loadDirectory(db)).catch((e: unknown) => {
      console.warn(`[orbit:people] directory: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }),
    getCatalogIndex("current", context.today),
    loadMatching(db, context),
    loadRecipients(db, context.team.id),
    readBoard(db, context),
    loadScopeMembers(db, context, community),
  ]);
  const titles = new Map((board?.rows ?? []).map((r) => [r.opportunityId, r.noticeTitle]));
  return {
    community: community ? { label: community.label, slug: community.slug } : null,
    people: (directory?.people ?? []).filter((p) => !members || members.has(p.id)).map(listPersonOf),
    matching: matching.matching,
    pairs: pairsByPerson(matching.queue, recipients, { today: context.today, includeLeads: matching.showLeads }),
    noticeOf: (id) => index.byId.get(id)?.notice,
    titleOf: (id) => titles.get(id) ?? null,
    awardsRead: directory != null,
    officeRead: board != null,
    directoryRead: directory != null,
  };
}

/** The People list. The caller has already passed the gate (`getOrbitContext`). */
export async function loadPeople(context: OrbitContext, communitySlug: string | null): Promise<PeoplePage> {
  return buildPeople(context.fixtures ? fixturePeopleFacts({ community: communitySlug }) : await loadLiveList(context, communitySlug));
}

// ---------------------------------------------------------------------------
// One person. Each read is narrowed to the person, and each degrades to "could not be read".
// ---------------------------------------------------------------------------

type InvestigatorRow = { id: string; full_name: string; home_department: string | null; division: string | null; rank: string | null; degrees?: string[] | null; do_not_contact_at: string | null };

async function readInvestigator(db: SupabaseClient, id: string): Promise<InvestigatorRow | null> {
  const read = (columns: string) => db.from("investigators").select(columns).eq("id", id).is("archived_at", null).maybeSingle();
  let res = await read("id, full_name, home_department, division, rank, degrees, do_not_contact_at");
  if (res.error && MISSING.test(res.error.message)) res = await read("id, full_name, home_department, division, rank, do_not_contact_at");
  if (res.error) {
    warn("investigators", res.error.message);
    return null;
  }
  return (res.data as InvestigatorRow | null) ?? null;
}

async function readTags(db: SupabaseClient, id: string): Promise<string[]> {
  const { data, error } = await db.from("investigator_profile_features").select("science_tags, disease_tags, method_tags").eq("investigator_id", id).maybeSingle();
  if (error) warn("investigator_profile_features", error.message);
  const f = data as { science_tags?: string[] | null; disease_tags?: string[] | null; method_tags?: string[] | null } | null;
  // The same tags, in the same order, as the directory shows.
  return Array.from(new Set([...(f?.science_tags ?? []), ...(f?.disease_tags ?? []), ...(f?.method_tags ?? [])])).map((t) => t.replaceAll("_", " "));
}

/** The person's verified publications. Null when they could not be read. */
export async function readPublications(db: SupabaseClient, id: string): Promise<RingSource[] | null> {
  const res = await fetchAllRows<{ pmid: string | null; publication_date: string | null; author_position: string | null; mesh: unknown; identity_status: string | null }>(
    async (from, to) => await db.from("investigator_publications").select("pmid, publication_date, author_position, mesh, identity_status").eq("investigator_id", id).eq("identity_status", "verified").order("pmid", { ascending: true }).range(from, to),
    { maxRows: PUBLICATION_ROWS },
  );
  if (res.error) {
    warn("investigator_publications", res.error);
    return null;
  }
  return res.data.map(ringSourceOf);
}

export async function readAwards(db: SupabaseClient, id: string): Promise<PersonFacts["awards"]> {
  const { data, error } = await db.from("investigator_nih_grants").select("project_num, project_title, ic_name, fiscal_year").eq("investigator_id", id).neq("identity_status", "rejected").order("fiscal_year", { ascending: false }).limit(400);
  if (error) {
    warn("investigator_nih_grants", error.message);
    return null;
  }
  return awardsFrom((data ?? []) as Parameters<typeof awardsFrom>[0]);
}

export async function readTrials(db: SupabaseClient, id: string): Promise<number | null> {
  const { count, error } = await db.from("investigator_clinical_trials").select("nct_id", { count: "exact", head: true }).eq("investigator_id", id);
  if (error) {
    warn("investigator_clinical_trials", error.message);
    return null;
  }
  return count ?? null;
}

async function readCommunities(db: SupabaseClient, context: OrbitContext, id: string): Promise<string[]> {
  const { data, error } = await db.from("community_members").select("community_id").eq("investigator_id", id);
  if (error) warn("community_members", error.message);
  const mine = new Set(((data ?? []) as Array<{ community_id: string }>).map((r) => r.community_id));
  return context.communities.filter((c) => mine.has(c.id)).map((c) => c.label);
}

/** The office's notes about the person. Null on a database without the table. */
async function readNotes(db: SupabaseClient, teamId: string, id: string): Promise<NoteFacts[] | null> {
  const { data, error } = await db.from("investigator_notes").select("id, body, author_id, created_at").eq("team_id", teamId).eq("investigator_id", id).is("deleted_at", null).order("created_at", { ascending: false }).limit(NOTE_ROWS);
  if (error) {
    warn("investigator_notes", error.message);
    return null;
  }
  const rows = (data ?? []) as Array<{ id: string; body: string; author_id: string | null; created_at: string }>;
  const authors = Array.from(new Set(rows.map((r) => r.author_id).filter((x): x is string => Boolean(x))));
  const names = new Map<string, string>();
  if (authors.length) {
    const res = await db.from("profiles").select("id, full_name").in("id", authors);
    if (res.error) warn("profiles", res.error.message);
    for (const p of (res.data ?? []) as Array<{ id: string; full_name: string | null }>) if (p.full_name?.trim()) names.set(p.id, p.full_name.trim());
  }
  return rows.map((r) => ({ id: r.id, body: r.body, authorId: r.author_id, authorName: r.author_id ? (names.get(r.author_id) ?? null) : null, createdAt: r.created_at }));
}

async function loadLivePerson(context: OrbitContext, id: string, communitySlug: string | null): Promise<PersonFacts | null> {
  const db = createClient();
  const inv = await readInvestigator(db, id);
  if (!inv) return null;
  const community = scopeCommunity(context, communitySlug);
  const teamId = context.team.id;

  const [index, matching, recipients, board, overlays, checks, publications, awards, trials, communities, notes, works] = await Promise.all([
    getCatalogIndex("current", context.today),
    loadMatching(db, context),
    loadRecipients(db, teamId),
    readBoard(db, context),
    loadOverlays(db),
    loadChecks(db, teamId),
    readPublications(db, id),
    readAwards(db, id),
    readTrials(db, id),
    readCommunities(db, context, id),
    readNotes(db, teamId, id),
    readTags(db, id),
  ]);

  const mine = pairsByPerson(matching.queue, recipients, { today: context.today, includeLeads: matching.showLeads }).get(id) ?? [];
  const fitRows = Math.min(MOST_FIT_ROWS, Math.max(FIT_ROWS, mine.length));

  // The person's reasons and ruled-out notices, through the profile's own reader. Nothing is read under the legacy engine.
  const engine = matching.engine;
  const surface =
    engine === "fit-v1" || engine === "fit-v3"
      ? await loadInvestigatorFitSurface(db, id, { engine, audience: "strategist", recommended: fitRows, exploratory: matching.showLeads ? fitRows : 0, ruledOut: RULED_OUT_ROWS }).catch((e: unknown) => {
          console.warn(`[orbit:people] fit surface: ${e instanceof Error ? e.message : String(e)}`);
          return null;
        })
      : null;
  const fit = fitFacts([...(surface?.recommended ?? []), ...(surface?.exploratory ?? [])]);

  const onBoard = (board?.rows ?? []).filter((r) => r.investigatorId === id);
  const titles = new Map(onBoard.map((r) => [r.opportunityId, r.noticeTitle]));
  const places = new Map(onBoard.map((r) => [r.opportunityId, r.recipientId]));
  const replied = new Map(onBoard.map((r) => [r.opportunityId, r.stamps?.repliedAt ?? null]));
  const pairs: PersonPairFacts[] = mine.map((p) => {
    const recipient = recipients.get(matchKey(p.opportunityId, id)) ?? null;
    const read = fit.get(p.opportunityId);
    return { ...p, why: read?.why ?? null, cannotAssess: read?.cannotAssess ?? false, recipient: recipient && !recipient.removedAt ? { status: recipient.status, pursuitStage: recipient.pursuitStage } : null, recipientId: places.get(p.opportunityId) ?? null, title: titles.get(p.opportunityId) ?? null, repliedOn: replied.get(p.opportunityId) ?? null, label: read?.label ?? null };
  });

  const internalDue = new Map<string, string | null>(mine.map((p) => [p.opportunityId, internalDueOf(overlays.get(p.opportunityId), checks.get(p.opportunityId))]));
  return {
    today: context.today,
    calendar: context.calendar,
    community: community ? { label: community.label, slug: community.slug } : null,
    person: { id: inv.id, name: inv.full_name, degrees: Array.isArray(inv.degrees) ? inv.degrees : [], role: roleOf(inv), works, communities, doNotContact: Boolean(inv.do_not_contact_at) },
    publications,
    awards,
    trials,
    matching: matching.matching,
    pairs,
    ruledOut: (surface?.ruledOut ?? []).map((r) => ({ opportunityId: r.opportunityId, title: r.title, reason: r.verdicts?.reason?.trim() || r.why?.trim() || null })),
    noticeOf: (noticeId) => index.byId.get(noticeId)?.notice,
    internalDue,
    history: board ? historyOf(board.rows, id) : null,
    notes,
    viewerId: context.viewer.id,
    canDecide: matching.matching === "ready" && Boolean(matching.queue?.decisionsAvailable),
    classicHref: context.classicAvailable ? classicOnce(`/investigators/${id}`) : null,
  };
}

/**
 * One person's page, or null for someone the directory does not hold. The
 * caller has already passed the gate (`getOrbitContext`). `papers` is a
 * looking aid for fixtures mode only: it trims the invented record, so the
 * page for someone with too few papers to draw can be seen.
 */
export async function loadPerson(context: OrbitContext, id: string, communitySlug: string | null, opts: { papers?: number | null } = {}): Promise<PersonPage | null> {
  const facts = context.fixtures ? fixturePersonFacts(id, { community: communitySlug, calendar: context.calendar, papers: opts.papers ?? null }) : await loadLivePerson(context, id, communitySlug);
  if (!facts) return null;
  const photo = (await loadPagePhotos(context, [facts.person.id])).get(facts.person.id) ?? null;
  return buildPerson({ ...facts, photo });
}
