/**
 * The two reads the redesigned profile adds to a person's page (profile
 * plan, step 1). Server only, and read only: nothing here writes, sends or
 * calls a model.
 *
 *   - the stored plain-English reading behind "What they bring" and "Ask
 *     first". A reading is shown only where it was written from exactly the
 *     answer on file and still passes every check (`currentReading`), which
 *     is the rule the Evidence panel keeps. The check needs the stored
 *     answer, which is large, so the listed notices are tried in order and
 *     the reading stops at the first one that may be shown;
 *   - how many notices were read against the person's record: a count, with
 *     no rows.
 *
 * Both degrade to "nothing": the page then falls back to the record itself
 * for "What they bring", leaves "Ask first" out, and names no count.
 */
import "server-only";
import { loadTeamFitEngine } from "@/lib/fit/flag";
import { loadFitVerdictsForNoticeInvestigators } from "@/lib/fit/results";
import { directEvidence } from "@/lib/fit/v3/display";
import type { Reading } from "@/lib/fit/v3/reader";
import { currentReading } from "@/lib/fit/v3/readings";
import type { OrbitContext } from "@/lib/orbit/context";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import type { PersonPage } from "@/lib/orbit/people/model";
import type { AlsoFacts } from "@/lib/orbit/people/also";
import { ALSO_NOTICES, MOST_READINGS } from "@/lib/orbit/people/profile-rules";
import { createClient } from "@/lib/supabase/server";
import { loadPapersTogether } from "@/lib/orbit/connections/load";
import { fixtureGeneralAnswer, fixtureRaiseNotice, fixtureReadResults, fixtureStoredDetails } from "@/lib/orbit/fixtures/raise";
import { loadOpportunityFacts } from "@/lib/orbit/opportunity/load";
import { fitAccount } from "@/lib/orbit/opportunity/account";
import { buildOpportunityPage, type PersonFacts } from "@/lib/orbit/opportunity/model";
import { GENERAL_READ_ONLY, readOnlyRow } from "@/lib/orbit/opportunity/read-only";
import { isParentAnnouncement } from "@/lib/orbit/opportunities/parent";
import { getCatalogIndex } from "@/lib/orbit/opportunities/cached-catalog";
import { listMade, type ReadResult } from "@/lib/orbit/people/raise";
import { citedAwardsAndTrials, citedOf, citedPmids, detailIds, generalOf, generalPerson, leftOutRows, matchEvidenceOf, othersInRange, raiseDetailOf, raiseFactsOf, type GeneralAnswer, type MatchEvidence, type RaiseDetail, type RaiseFacts, type StoredDetail } from "@/lib/orbit/people/raise-facts";
import type { StoredTier } from "@/lib/orbit/state";

export { profileV2On } from "@/lib/orbit/people/profile-on";

export type ProfileExtras = {
  /** Readings that may be shown, by notice. At most the first one in the list's order. */
  readings: Map<string, Reading>;
  /** How many notices were read against the person's record. Null where that could not be counted. */
  read: number | null;
};

const warn = (what: string, message: string) => console.warn(`[orbit:profile] ${what}: ${message}`);

export async function loadProfileExtras(context: OrbitContext, page: Pick<PersonPage, "id" | "open" | "matching">): Promise<ProfileExtras> {
  const readings = new Map<string, Reading>();
  const listed = page.open.rows.map((r) => r.opportunityId);

  if (context.fixtures) {
    for (const id of listed) {
      const reading = fixturePageFacts(id, { community: null, includeLeads: true })?.people.find((p) => p.id === page.id)?.reading;
      if (reading) {
        readings.set(id, reading);
        break;
      }
    }
    return { readings, read: fixtureReadResults(page.id).length };
  }

  if (page.matching !== "ready") return { readings, read: null };
  let read: number | null = null;
  try {
    const db = createClient();
    const engine = await loadTeamFitEngine(db, context.team.id);
    // Readings and this count exist only for the current engine.
    if (engine !== "fit-v3") return { readings, read };

    const [stored, counted] = await Promise.all([
      listed.length ? db.from("fit_v3_readings").select("opportunity_id, of, text").eq("investigator_id", page.id).in("opportunity_id", listed).limit(listed.length) : Promise.resolve({ data: [], error: null }),
      db.from("fit_v3_ranked").select("opportunity_id", { count: "exact", head: true }).eq("investigator_id", page.id),
    ]);
    if (counted.error) warn("notices read", counted.error.message);
    else read = counted.count ?? null;
    if (stored.error) warn("readings", stored.error.message);

    const byNotice = new Map(((stored.data ?? []) as Array<{ opportunity_id: string; of: string; text: unknown }>).map((r) => [r.opportunity_id, r] as const));
    let tried = 0;
    for (const id of listed) {
      const row = byNotice.get(id);
      if (!row) continue;
      if (tried++ >= MOST_READINGS) break;
      const answers = await loadFitVerdictsForNoticeInvestigators(db, id, [page.id], { engine });
      if (!answers.available || answers.error) break;
      const answer = answers.rows[0];
      const reading = answer ? currentReading(row, directEvidence(answer), answer.tier) : null;
      if (reading) {
        readings.set(id, reading);
        break;
      }
    }
  } catch (e) {
    warn("extras", e instanceof Error ? e.message : String(e));
  }
  return { readings, read };
}

// ---------------------------------------------------------------------------
// What to raise (profile plan, step 2)
// ---------------------------------------------------------------------------

export type { RaiseFacts };

const NO_RAISE: RaiseFacts = { general: [], made: null, leftOut: [], leftOutMore: 0, cites: new Map(), citedRecords: new Map() };

/** How many stored results one read asks for. A person can have several hundred. */
const RESULTS_PAGE = 1000;
/** The most stored results counted for one person. Past this the section is left out, so no count is shown that is not the whole. */
const MOST_RESULTS = 10_000;
/** How many notices one read of the stored detail names. */
const DETAIL_CHUNK = 60;

const TIERS: ReadonlySet<string> = new Set(["strong", "moderate", "exploratory", "poor"]);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * The general NIH notices and how the list was made, for one person. Read
 * only. Under any engine but the current one there are no stored results of
 * this kind, and both come back empty: the list of open notices still works
 * without them.
 *
 * The results are read a page at a time with only the columns the count
 * needs. The stored answer itself is read only for the notices that are
 * named: the person's open notices and the general ones (the Research and
 * Funding sections say which papers, awards and trials each of those answers
 * cites), and the ones left out that are listed.
 */
export async function loadRaiseFacts(context: OrbitContext, page: Pick<PersonPage, "id" | "matching" | "aside" | "open">, communitySlug: string | null): Promise<RaiseFacts> {
  if (context.fixtures) {
    return raiseFactsOf({ results: fixtureReadResults(page.id), noticeOf: fixtureRaiseNotice, details: fixtureStoredDetails(page.id), today: context.today, calendar: context.calendar, slug: communitySlug });
  }
  if (page.matching !== "ready") return NO_RAISE;
  try {
    const db = createClient();
    const engine = await loadTeamFitEngine(db, context.team.id);
    if (engine !== "fit-v3") return NO_RAISE;

    const index = await getCatalogIndex("current", context.today);
    const noticeOf = (id: string) => index.byId.get(id)?.notice;
    const aside = new Set(page.aside);

    const results: ReadResult[] = [];
    for (let from = 0; from < MOST_RESULTS; from += RESULTS_PAGE) {
      const { data, error } = await db
        .from("fit_v3_ranked")
        .select("opportunity_id, tier, outreach_status, eligibility_status, review_state")
        .eq("investigator_id", page.id)
        .order("opportunity_id")
        .range(from, from + RESULTS_PAGE - 1);
      if (error) {
        warn("stored results", error.message);
        return NO_RAISE;
      }
      const rows = (data ?? []) as Array<{ opportunity_id: string; tier: string | null; outreach_status: string | null; eligibility_status: string | null; review_state: string | null }>;
      for (const r of rows) {
        const notice = noticeOf(r.opportunity_id);
        results.push({ opportunityId: r.opportunity_id, tier: r.tier && TIERS.has(r.tier) ? (r.tier as StoredTier) : null, route: r.outreach_status, eligibility: r.eligibility_status, reviewState: r.review_state, open: notice != null && notice.bucket !== "closed", setAside: aside.has(r.opportunity_id) });
      }
      if (rows.length < RESULTS_PAGE) break;
      // More than the most that is counted: say nothing, so no count is shown that is not the whole.
      if (from + RESULTS_PAGE >= MOST_RESULTS) return NO_RAISE;
    }

    const made = listMade(results);
    const named = leftOutRows({ listed: made.listed, noticeOf, details: new Map(), slug: communitySlug }).rows;
    const wanted = detailIds([...page.open.rows.map((r) => r.opportunityId), ...generalOf(results).map((r) => r.opportunityId)], named);
    const details = new Map<string, StoredDetail>();
    for (let i = 0; i < wanted.length; i += DETAIL_CHUNK) {
      const { data, error } = await db.from("fit_v3_ranked").select("opportunity_id, rationale, gap, components").eq("investigator_id", page.id).in("opportunity_id", wanted.slice(i, i + DETAIL_CHUNK));
      if (error) {
        // The rows are still listed, each with the plain reason for its part.
        warn("stored detail", error.message);
        break;
      }
      for (const row of (data ?? []) as Array<{ opportunity_id: string; rationale: unknown; gap: unknown; components: unknown }>) {
        const v = directEvidence(row) as { answer?: { record_ids?: unknown }; citations?: unknown; screening?: { checks?: unknown } | null } | undefined;
        const checks = Array.isArray(v?.screening?.checks) ? (v!.screening!.checks as Array<{ gap?: unknown }>) : [];
        details.set(row.opportunity_id, { why: text(row.rationale), gap: text(row.gap), screeningGaps: checks.map((c) => text(c?.gap)).filter((g): g is string => g != null), records: citedOf(v?.answer?.record_ids, v?.citations), pmids: citedPmids(v?.answer?.record_ids, v?.citations), ...citedAwardsAndTrials(v?.answer?.record_ids, v?.citations) });
      }
    }
    return raiseFactsOf({ results, noticeOf, details, today: context.today, calendar: context.calendar, slug: communitySlug });
  } catch (e) {
    warn("what to raise", e instanceof Error ? e.message : String(e));
    return NO_RAISE;
  }
}

/**
 * What an opened row shows, read when the row is opened. It is built from
 * the notice's own page as Orbit builds it, so what is said here is what
 * the Evidence panel there says. Null where there is no such notice.
 */
export async function loadRaiseDetail(context: OrbitContext, input: { investigatorId: string; opportunityId: string; firstName: string; communitySlug: string | null }): Promise<RaiseDetail | null> {
  // Everyone in range, not only the chosen community: the question is who else could be asked.
  const facts = await loadOpportunityFacts(context, input.opportunityId, null);
  if (!facts) return null;
  const page = buildOpportunityPage(facts);
  const others = page.people.rows.filter((r) => r.id !== input.investigatorId).map((r) => r.id);
  const together = others.length ? await loadPapersTogether(context, input.investigatorId, others).catch(() => null) : null;
  return raiseDetailOf({ page, facts, personId: input.investigatorId, firstName: input.firstName, slug: input.communitySlug, together, today: context.today });
}

/**
 * One person's stored answer on a general NIH notice, with its plain-English
 * reading where one is on file. The recommended pairs leave these out, so
 * the notice's own page has no assessment to show for anyone; the list on
 * the person's page reads them from here too. Null where there is none.
 */
async function loadGeneralAnswer(context: OrbitContext, input: { investigatorId: string; opportunityId: string }, listed: PersonFacts | null): Promise<GeneralAnswer | null> {
  if (context.fixtures) return fixtureGeneralAnswer(input.investigatorId, input.opportunityId, listed);
  const db = createClient();
  if ((await loadTeamFitEngine(db, context.team.id)) !== "fit-v3") return null;
  const [stored, who, written] = await Promise.all([
    db.from("fit_v3_ranked").select("tier, eligibility_status, components").eq("investigator_id", input.investigatorId).eq("opportunity_id", input.opportunityId).eq("outreach_status", "Parent only").maybeSingle(),
    db.from("investigators").select("full_name, do_not_contact_at").eq("id", input.investigatorId).is("archived_at", null).maybeSingle(),
    // A reading that cannot be read is left out, and the panel shows the assessment itself.
    db.from("fit_v3_readings").select("of, text").eq("investigator_id", input.investigatorId).eq("opportunity_id", input.opportunityId).maybeSingle(),
  ]);
  if (stored.error) throw new Error(stored.error.message);
  if (who.error) throw new Error(who.error.message);
  if (written.error) warn("general reading", written.error.message);
  const row = stored.data as { tier: string | null; eligibility_status: string | null; components: unknown } | null;
  const person = who.data as { full_name: string; do_not_contact_at: string | null } | null;
  if (!row || !person || !row.tier || !TIERS.has(row.tier)) return null;
  const answer = directEvidence(row);
  const eligibility = text(row.eligibility_status);
  return { id: input.investigatorId, name: person.full_name, doNotContact: Boolean(person.do_not_contact_at), tier: row.tier as StoredTier, account: fitAccount(answer), reading: currentReading(written.data, answer, row.tier), eligibility: eligibility ? { text: eligibility, settled: eligibility === "Likely eligible" } : null, listed };
}

/**
 * The evidence panel for one person and one notice, opened over the person's
 * page. It is the row the notice's own page would open the panel with, so
 * the two say the same thing and offer the same decisions. Read for everyone
 * and not only the chosen community, because the person is already chosen.
 * "gone": no such notice. "unlisted": the notice's page does not list them.
 *
 * A general NIH notice's page recommends nobody, so there the person's own
 * stored answer is read and shown in the same panel, to be read and nothing
 * more. Someone the office put on such a notice in Outreach keeps what its
 * page offers for them.
 */
export async function loadMatchEvidence(context: OrbitContext, input: { investigatorId: string; opportunityId: string }): Promise<MatchEvidence | "gone" | "unlisted"> {
  const facts = await loadOpportunityFacts(context, input.opportunityId, null);
  if (!facts) return "gone";
  const match = matchEvidenceOf(buildOpportunityPage(facts), input.investigatorId);
  if (!isParentAnnouncement(facts.notice.title, facts.notice.scope)) return match ?? "unlisted";

  const answer = await loadGeneralAnswer(context, input, facts.people.find((p) => p.id === input.investigatorId) ?? null);
  if (!answer) return match ?? "unlisted";
  const people = [...facts.people.filter((p) => p.id !== input.investigatorId), generalPerson(answer)];
  const general = matchEvidenceOf(buildOpportunityPage({ ...facts, people }), input.investigatorId);
  if (!general) return "unlisted";
  return match ? general : { ...general, row: readOnlyRow(general.row, GENERAL_READ_ONLY) };
}

/** How many notices are read at once for the list under the Connections map. Each is a notice's whole page, so they go a few at a time. */
const ALSO_AT_ONCE = 2;

/**
 * Who else is in range for some of a person's listed notices, for the list
 * under their Connections map. Each notice is read the way its own page
 * reads it, everyone on the team and not only the chosen community, so the
 * people named here are exactly the people that page lists in range, with
 * the same fit word. Read only. Null where it could not be read.
 *
 * A notice whose assessments could not be read is left out of the answer
 * rather than answered as "nobody": if none could be read, the answer is
 * null.
 */
export async function loadAlsoInRange(context: OrbitContext, input: { investigatorId: string; notices: readonly string[] }): Promise<AlsoFacts | null> {
  const ids = Array.from(new Set(input.notices)).slice(0, ALSO_NOTICES);
  if (!ids.length) return { notices: [], together: null };
  const notices: AlsoFacts["notices"] = [];
  let unread = 0;
  try {
    for (let i = 0; i < ids.length; i += ALSO_AT_ONCE) {
      const read = await Promise.all(
        ids.slice(i, i + ALSO_AT_ONCE).map(async (id) => {
          const facts = await loadOpportunityFacts(context, id, null);
          if (!facts) return null;
          if (facts.matching === "unavailable") return "unread" as const;
          return { opportunityId: id, people: othersInRange(buildOpportunityPage(facts), input.investigatorId) };
        }),
      );
      for (const n of read) {
        if (n === "unread") unread += 1;
        else if (n) notices.push(n);
      }
    }
  } catch (e) {
    warn("also in range", e instanceof Error ? e.message : String(e));
    return null;
  }
  if (unread && !notices.length) return null;
  const others = Array.from(new Set(notices.flatMap((n) => n.people.map((p) => p.id))));
  const together = others.length ? await loadPapersTogether(context, input.investigatorId, others).catch(() => null) : null;
  return { notices, together: together ? Object.fromEntries(together) : null };
}
