/**
 * Reads the Briefing (Insights plan, step 2). Server only.
 *
 * Insights owns no facts. Each comes from the loader another screen already
 * uses, so two screens cannot disagree about a pair, a date or a message:
 *
 *   - who is in range, and where each stands: the review queue
 *     (`loadMatching`), the recipient rows and `rangeFrom`, as Funding;
 *   - names, and how many opportunities are open for a person: the directory
 *     and `pairsByPerson`, as Investigators and Gaps;
 *   - dates: the catalog, and the internal deadlines Today works to;
 *   - where outreach on each notice stands: the Outreach board and the
 *     people in range, by Today's own rule (`standingReader`);
 *   - who has a message on record: `loadSentTo` and `writtenTo`, as Gaps;
 *   - when each person's own NIH awards end: Prospera's copy of Atlas, by the
 *     read the Investigators list makes (`loadRunningAwards`);
 *   - which field of science each person and notice stands in: their Atlas
 *     themes and the subjects stored on the notice (`field-load.ts`);
 *   - watched notices with nobody in range: `watchedGaps`, as Gaps.
 *
 * What the team set aside here is Insights' own (`settle-load.ts`).
 *
 * New here are three narrow reads: messages by person and day
 * (`loadSentSince`), the people marked do not contact, and the coverage view.
 *
 * Each source is read on its own and a failure is kept as null, "not known".
 * It is never an empty list. Nothing here writes, sends, or calls a model.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import { readAtlasAsOf } from "@/lib/atlas-share/people";
import { loadFitEvidenceSource } from "@/lib/fit/evidence-source";
import { coverageRows, type Coverage } from "@/lib/fit/v3/coverage";
import { getMatchBoard } from "@/lib/home/cached";
import type { OrbitContext } from "@/lib/orbit/context";
import { addDays } from "@/lib/orbit/dates";
import { fixtureBriefingFacts } from "@/lib/orbit/fixtures/insights";
import { motionsOf } from "@/lib/orbit/insights/ahead";
import { campusDates } from "@/lib/orbit/insights/briefing";
import type { BriefingFacts, BriefingPair } from "@/lib/orbit/insights/briefing";
import { loadFieldFacts } from "@/lib/orbit/insights/field-load";
import { ASK_DAYS } from "@/lib/orbit/insights/rules";
import { scopeKeyOf } from "@/lib/orbit/insights/settle";
import { loadSettle } from "@/lib/orbit/insights/settle-load";
import { loadSentSince, loadSentTo, readDirectory, watchedGaps, writtenTo } from "@/lib/orbit/landscape/load";
import { getCatalogIndex } from "@/lib/orbit/opportunities/cached-catalog";
import { loadIdSet, loadMatching, loadOpportunities, rangeFrom, readMembers, readRecipients } from "@/lib/orbit/opportunities/load";
import { DEFAULT_REQUEST, MAX_SHOWN } from "@/lib/orbit/opportunities/model";
import { loadTogether } from "@/lib/orbit/connections/load";
import { peopleAtlasOn } from "@/lib/orbit/people/atlas-on";
import { loadRunningAwards } from "@/lib/orbit/people/research-load";
import { pairsByPerson } from "@/lib/orbit/people/load";
import { isOpenPair } from "@/lib/orbit/people/model";
import { isOwnCommunities, scopeCommunity } from "@/lib/orbit/served";
import { OPEN_STATES, type OrbitState } from "@/lib/orbit/state";
import { readChecks, readOverlays, todayMatchOf, todayPairs } from "@/lib/orbit/today-load";
import { loadMatchBoard } from "@/lib/outreach/match-queries";
import { matchKey } from "@/lib/review/decisions";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { createClient } from "@/lib/supabase/server";

/** A read whose failure is "not known". */
async function orNull<T>(what: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (e) {
    console.warn(`[orbit:insights] ${what}: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

/** Everyone marked do not contact: ids only. The review queue knows this only for the people in it. */
async function readDoNotContact(db: SupabaseClient): Promise<Set<string>> {
  const { data, error } = await fetchAllRows<{ id: string }>(async (from, to) => await db.from("investigators").select("id").not("do_not_contact_at", "is", null).order("id", { ascending: true }).range(from, to));
  if (error) throw new Error(error);
  return new Set(data.map((r) => r.id));
}

/** Coverage words for a notice still waiting for a first assessment. A duplicate is not waiting: its latest copy is the one that is read. */
export const WAITING: ReadonlySet<Coverage["coverage"]> = new Set<Coverage["coverage"]>(["Pending", "Browser review", "Missing evidence", "Check dates"]);

/** Pure. How many assessments are stored for the notices the view calls open, and which notices have none yet. */
export function coverageOf(rows: ReadonlyArray<Pick<Coverage, "id" | "coverage" | "availability" | "assessed">>): { assessments: number; waiting: string[] } {
  return {
    assessments: rows.filter((r) => r.availability === "open").reduce((n, r) => n + Number(r.assessed), 0),
    waiting: rows.filter((r) => WAITING.has(r.coverage) && !Number(r.assessed)).map((r) => r.id),
  };
}

/** The coverage view is large and changes when a run ends, so what is kept of it is kept for five minutes. It is readable by the service role only. */
const cachedCoverage = unstable_cache(
  async () => {
    const db = createServiceRoleClient();
    if (!db) throw new Error("no service client");
    return coverageOf(await coverageRows(db));
  },
  ["orbit-insights-coverage"],
  { revalidate: 5 * 60 },
);

/**
 * The people matching can read at all. The matching job drops anyone whose
 * public records are empty (`fit/v3/candidates.ts`), and it takes those
 * records from the dated copy in `fit_atlas_records`. This asks that table
 * the same question, for ids only. When grading is set to read Prospera's own
 * tables there is no cheap read with the same answer, so it is not known.
 */
async function readWithRecord(): Promise<Set<string>> {
  const db = createServiceRoleClient();
  if (!db) throw new Error("no service client");
  if ((await loadFitEvidenceSource(db)) !== "atlas") throw new Error("grading does not read the Atlas copy");
  const { data, error } = await fetchAllRows<{ investigator_id: string }>(async (from, to) => await db.from("fit_atlas_records").select("investigator_id").neq("records", "{}").order("investigator_id", { ascending: true }).range(from, to));
  if (error) throw new Error(error);
  return new Set(data.map((r) => r.investigator_id));
}

async function loadLive(context: OrbitContext, communitySlug: string | null): Promise<BriefingFacts> {
  const db = createClient();
  const teamId = context.team.id;
  const boardOpts = { teamId, viewerId: context.viewer.id, routing: context.routing, today: context.today };
  const community = scopeCommunity(context, communitySlug);
  const chosen = community && !isOwnCommunities(community) ? community : null;
  const listed = chosen ? [chosen] : context.communities;

  // The three largest reads every Orbit page shares go first. The large reads only Insights makes wait for them, because all of them at once
  // on a cold start is more than the database answers in time. Once kept, none of them waits for anything.
  const large = [readDirectory(db), orNull("catalog", () => getCatalogIndex("current", context.today)), loadMatching(db, context)] as const;
  const after = Promise.allSettled(large);
  const counted = after.then(() => orNull("coverage", () => cachedCoverage()));
  const then = counted.then(() => undefined);

  const [directory, doNotContact, index, matching, standing, campus, board, dismissed, sentTo, sends, members, watching, coverage, withRecord, awards, together, atlas, settle, fields] = await Promise.all([
    large[0],
    orNull("do not contact", () => readDoNotContact(db)),
    large[1],
    large[2],
    readRecipients(db, teamId),
    Promise.all([readOverlays(db), readChecks(db, teamId)]),
    orNull("outreach board", () => getMatchBoard(boardOpts, () => loadMatchBoard(db, boardOpts))),
    loadIdSet(db, "dismissed_funding_opportunities", teamId),
    loadSentTo(db, teamId),
    loadSentSince(db, teamId, addDays(context.today, -ASK_DAYS)),
    Promise.all(listed.map((c) => readMembers(db, c.id))),
    orNull("watched opportunities", () => loadOpportunities(context, { ...DEFAULT_REQUEST, view: "watching", sort: "date", shown: MAX_SHOWN }, communitySlug)),
    counted,
    orNull("records", () => readWithRecord()),
    peopleAtlasOn(context) ? orNull("running awards", () => loadRunningAwards(context)) : ("off" as const),
    then.then(() => orNull("papers together", () => loadTogether(context))),
    peopleAtlasOn(context) ? orNull("Atlas", () => readAtlasAsOf(db)) : null,
    loadSettle(db, { teamId, userId: context.viewer.id, scope: scopeKeyOf(community, listed), today: context.today }),
    then.then(() => loadFieldFacts(context, db)),
  ]);

  // The scope: the chosen community, this viewer's own communities together, or everyone. Unknown members are an unknown scope.
  const scoped = community ? (members.every((m) => m) ? new Set(members.flatMap((m) => Array.from(m!.ids))) : null) : undefined;
  const range = { today: context.today, includeLeads: matching.showLeads };
  const byPerson = pairsByPerson(matching.queue, standing.recipients, range);
  const openFor = (id: string) => (matching.matching === "ready" && standing.complete && index ? (byPerson.get(id) ?? []).filter((x) => isOpenPair(x, index.byId.get(x.opportunityId)?.notice)).length : null);
  const people =
    directory && doNotContact && scoped !== null
      ? directory.people.filter((p) => (!scoped || scoped.has(p.id)) && !doNotContact.has(p.id)).map((p) => ({ id: p.id, name: p.fullName, role: p.departmentLine, open: openFor(p.id) }))
      : null;

  const pairs: BriefingPair[] = [];
  const leads = matching.showLeads ? new Set<string>() : null;
  for (const [opportunityId, inRange] of Array.from(rangeFrom(matching.queue, standing.recipients, { ...range, members: scoped ?? null }).pairs)) {
    for (const p of inRange) {
      if (p.tier !== "exploratory") pairs.push({ opportunityId, personId: p.personId, tier: p.tier, state: p.state });
      else if (OPEN_STATES.has(p.state)) leads?.add(opportunityId);
    }
  }
  const stands = new Map<string, OrbitState>();
  for (const [personId, held] of Array.from(byPerson)) for (const x of held) stands.set(matchKey(x.opportunityId, personId), x.state);

  const notices = index ? new Map(index.entries.filter((e) => !dismissed.has(e.notice.id)).map((e) => [e.notice.id, e.notice] as const)) : null;
  const [overlays, checks] = campus;
  // Read as Today reads it: the same board, the same people in range, the same scope.
  const motion =
    board && directory && standing.complete && scoped !== null
      ? motionsOf({
          today: context.today,
          matches: board.rows.filter((r) => !scoped || scoped.has(r.investigatorId)).map((r) => todayMatchOf(r, null)),
          pairs: todayPairs({ queue: matching.queue, recipients: standing.recipients, ...range, members: scoped ?? null, names: new Map(directory.people.map((p) => [p.id, p.fullName])), eligibility: new Map() }),
        })
      : null;

  return {
    today: context.today,
    calendar: context.calendar,
    community: community ? { label: community.label, slug: community.slug } : null,
    people,
    communities: listed.map((c, i) => ({ slug: c.slug, label: c.label, members: members[i]?.ids ?? null, since: members[i]?.since ?? null })),
    matching: matching.matching,
    pairs,
    cutShort: matching.queue?.pairs.cutShort ?? false,
    standingRead: standing.complete,
    motion,
    notices,
    internal: overlays && checks ? campusDates({ overlays, checks, noticeOf: (id) => index?.byId.get(id)?.notice, today: context.today, calendar: context.calendar }) : null,
    // Who was written to needs the logged answers too, so it is not known without the recipient rows.
    messages: sentTo && sends && standing.complete ? { written: writtenTo(sentTo, standing.recipients), sends: sends.map((s) => ({ ...s, noticeId: standing.noticeOf.get(s.itemId) ?? null })) } : null,
    stands,
    coverage: matching.engine === "fit-v3" && coverage ? { assessments: coverage.assessments, waiting: new Set(coverage.waiting) } : null,
    withRecord: matching.engine === "fit-v3" ? withRecord : null,
    watched: watching ? watchedGaps(watching.result.rows, watching.result.rows.length) : null,
    watching: watching ? new Set(watching.result.forecasts.filter((f) => f.watched).map((f) => f.id)) : null,
    awards,
    together,
    fields,
    leads,
    settle,
    atlasAsOf: atlas?.copiedAt?.slice(0, 10) ?? null,
    classic: context.classicAvailable,
  };
}

/** The records the Briefing is built from. The caller has already passed the gate (`getOrbitContext`). `show` picks one of the invented cases, and is read in fixtures mode only. */
export async function loadBriefingFacts(context: OrbitContext, communitySlug: string | null, show: string | null = null): Promise<BriefingFacts> {
  if (!context.fixtures) return loadLive(context, communitySlug);
  const watching = await loadOpportunities(context, { ...DEFAULT_REQUEST, view: "watching", sort: "date", shown: MAX_SHOWN }, communitySlug);
  return fixtureBriefingFacts({ community: communitySlug, show, watched: watchedGaps(watching.result.rows, watching.result.rows.length), classic: context.classicAvailable });
}
