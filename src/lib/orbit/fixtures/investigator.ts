/**
 * The invented investigator's own page, for looking at `/i/<token>` with no
 * database (plan PR 8). Built from the same invented story the strategist
 * screens show, so the two sides agree: what the fixtures strategist sent
 * Maya Chen is an invitation here, and what was only found for her is
 * "Prospera found this".
 *
 * One token opens it. Any other token shows the page for a link that is not
 * valid, so both can be looked at.
 */
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TEAM, FIXTURE_TODAY, FIXTURE_VIEWER, type FixturePersonKey } from "@/lib/orbit/fixtures/data";
import { FIXTURE_EXTRAS, FIXTURE_FORECAST, fixtureCatalog } from "@/lib/orbit/fixtures/catalog";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import { fixtureStoredDetails } from "@/lib/orbit/fixtures/raise";
import { fixtureCorrections } from "@/lib/orbit/fixtures/record";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import type { GrantsAnswer } from "@/lib/orbit/people/atlas-source";
import type { ResearchRecord } from "@/lib/orbit/people/research";
import { applyCorrections } from "@/lib/orbit/record/rules";
import type { RecordAnswer } from "@/lib/orbit/investigator/me-research";
import type { ResearchFacts } from "@/lib/orbit/investigator/research";
import { buildWaysIn, type WaysIn } from "@/lib/orbit/investigator/ways-in";
import { fixtureSavedSearches } from "@/lib/orbit/fixtures/saved-searches";
import type { HolidayCalendar } from "@/lib/orbit/dates";
import type { ComingNotice } from "@/lib/orbit/investigator/coming";
import { generalDates, generalNotices, type GeneralDates } from "@/lib/orbit/investigator/general";
import { buildGeneralTime } from "@/lib/orbit/investigator/general-time";
import type { TimeItem } from "@/lib/orbit/investigator/time-layout";
import type { Order, Quick } from "@/lib/orbit/investigator/opp-order";
import { NO_PLAN, savedIds, type MePlan, type NoticeNote } from "@/lib/orbit/investigator/plan";
import { searchMyOpportunities, type OppSearch, type SavedNotice } from "@/lib/orbit/investigator/opportunities";
import { NO_DETAIL, type NoticeDetail } from "@/lib/orbit/investigator/opportunity";
import { officeWord } from "@/lib/orbit/investigator/opportunity-load";
import { buildCatalogIndex, type CatalogIndex } from "@/lib/orbit/opportunities/catalog";
import type { Answer, CardFacts, InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { citedKind } from "@/lib/orbit/opportunity/model";

/** 43 characters, the shape of a real token, and plainly not one. */
export const FIXTURE_LINK_TOKEN = "fixtures-only-link-for-maya".padEnd(43, "0");

const KIND_WORD = { paper: "Paper", award: "Award", trial: "Trial", record: "Record" } as const;
const SENT = new Set(["contacted", "replied_interested", "replied_not_now", "replied_maybe", "declined"]);

/**
 * `answered` is a looking aid: fixtures mode refuses every write, so an
 * answered card cannot be produced by pressing. With it, the first card that
 * was sent carries that answer.
 */
export function fixtureInvestigatorFacts(opts: { answered?: Answer | null; person?: FixturePersonKey; /** A looking aid: the first found card is marked outside the person's work. */ learned?: boolean; /** A looking aid: nothing was sent to them or found for them, the day Opportunities has nothing to list. */ none?: boolean } = {}): InvestigatorFacts {
  const maya = FIXTURE_PEOPLE.find((p) => p.key === (opts.person ?? "maya"))!;
  const cards: CardFacts[] = [];
  const stored = fixtureStoredDetails(maya.id);
  for (const n of FIXTURE_NOTICES) {
    const facts = fixturePageFacts(n.id, { community: null, includeLeads: false });
    const me = facts?.people.find((p) => p.id === maya.id);
    if (!facts || !me || facts.notice.bucket === "closed") continue;
    const sent = me.recipient && !me.recipient.removedAt && SENT.has(me.recipient.status);
    const inRange = me.tier === "strong" || me.tier === "moderate";
    if (!sent && (!inRange || (me.decision && me.decision.status !== "confirmed"))) continue;
    const first = sent && !cards.some((c) => c.invitation);
    cards.push({
      opportunityId: n.id,
      notice: facts.notice,
      noticeUrl: facts.links.notice,
      invitation: sent
        ? { messageRecipientId: `fixture-message-${n.key}`, recipientId: me.recipient!.id, itemId: `fixture-item-${n.key}`, senderName: FIXTURE_VIEWER.name, sentAt: me.recipient!.contactedAt ?? `${FIXTURE_TODAY}T17:00:00Z`, line: first ? "Your single-cell work on regulatory T cells is close to what this asks for." : null, answer: first ? (opts.answered ?? null) : null, answeredAt: first && opts.answered ? `${FIXTURE_TODAY}T18:00:00Z` : null, note: null }
        : null,
      cited: me.cited.map((c) => ({ title: c.title, meta: c.meta?.trim() || null, kindWord: KIND_WORD[citedKind(c)] })),
      ...(stored.has(n.id) ? { numbers: { pmids: stored.get(n.id)!.pmids, awards: stored.get(n.id)!.awards, trials: stored.get(n.id)!.trials } } : {}),
      limited: facts.overlay ? { cap: facts.overlay.cap, internalDue: facts.overlay.internalDue } : null,
      own: null,
    });
  }
  if (opts.learned) {
    const found = cards.find((c) => !c.invitation);
    if (found) {
      found.own = { answer: "not_for_me", reason: null, answeredAt: `${FIXTURE_TODAY}T16:00:00Z`, outside: true };
      // So there is something to see: the other found cards rest on one of the same invented records.
      const record = found.cited[0];
      if (record) for (const c of cards) if (c !== found && !c.invitation) c.cited = [record, ...c.cited.filter((x) => x.title !== record.title)];
    }
  }
  return { today: FIXTURE_TODAY, person: { name: maya.name }, office: FIXTURE_TEAM.name, cards: opts.none ? [] : cards };
}

/**
 * The invented Pursuits: one at each stage, two of them on notices that have
 * closed, and two put off. None of it shows on the person's other pages in
 * fixtures mode, since nothing is ever answered there.
 */
export function fixturePursuitFacts(): InvestigatorFacts {
  const facts = fixtureInvestigatorFacts({ answered: "interested" });
  const base = facts.cards[0]!;
  const card = (key: string, title: string, notice: Partial<CardFacts["notice"]>, over: Partial<CardFacts>): CardFacts => ({ opportunityId: `fixture-pursuit-${key}`, notice: { ...base.notice, id: `fixture-pursuit-${key}`, title, code: null, loi: null, standing: undefined, source: undefined, reason: undefined, ...notice }, noticeUrl: base.noticeUrl, invitation: null, cited: [], limited: null, own: null, ...over });
  const wrote = (key: string, sentAt: string, line: string, answeredAt: string | null, note: string | null): CardFacts["invitation"] => ({ messageRecipientId: `fixture-message-${key}`, recipientId: `fixture-recipient-${key}`, itemId: `fixture-item-${key}`, senderName: FIXTURE_VIEWER.name, sentAt, line, answer: answeredAt ? "interested" : null, answeredAt, note });
  const closed = { bucket: "closed", due: null } as const;
  return {
    ...facts,
    cards: [
      ...facts.cards,
      card("pilot", "Rapid pilots in islet autoimmunity", { funder: "Juniper Foundation", ics: [], mechanism: "Pilot award", ceiling: 50_000, due: "2027-01-08" }, { invitation: wrote("pilot", "2026-12-02T17:00:00Z", "A short one that could seed the R01.", "2026-12-04T17:00:00Z", "Yes. The second aim is ready to write."), stage: "pursuing", stageOn: "2026-12-11T17:00:00Z" }),
      card("later", "Predicting diabetes onset in children", { funder: "NIH", ics: ["NIDDK"], code: "R21", ceiling: 275_000, due: "2027-02-16" }, { own: { answer: "not_now", reason: "After my renewal goes in", answeredAt: "2026-12-09T17:00:00Z" } }),
    ],
    kept: [
      card("sent", "Beta cell survival under immune attack", { funder: "Alder Research Foundation", ics: [], mechanism: "Discovery award", ceiling: 250_000, dueNote: "Closed Dec 1", ...closed }, { invitation: wrote("sent", "2026-10-06T17:00:00Z", "Your islet stress paper is what they ask for.", "2026-10-08T17:00:00Z", null), stage: "submitted", stageOn: "2026-11-30T17:00:00Z" }),
      card("outcome", "Early career bridge in immunology", { funder: "Society for Immune Discovery", ics: [], mechanism: "Bridge award", ceiling: 100_000, dueNote: "Closed Jun 15", ...closed }, { invitation: wrote("outcome", "2026-04-20T17:00:00Z", "Worth a look before the R01.", null, null), stage: "outcome", stageOn: "2026-10-20T17:00:00Z" }),
      card("aside", "Tissue maps of the inflamed pancreas", { funder: "NIH", ics: ["NIAID"], code: "R61", ceiling: 500_000, dueNote: "Closed Nov 5", ...closed }, { asked: { recipientId: "fixture-recipient-aside", itemId: "fixture-item-aside", on: "2026-08-12T17:00:00Z", answer: "interested", note: null }, stage: "parked", stageOn: "2026-09-15T17:00:00Z" }),
      card("gone", "Family studies of immune tolerance", { funder: "Juniper Foundation", ics: [], mechanism: "Project award", ceiling: 150_000, dueNote: "Closed Nov 20", ...closed }, { invitation: { ...wrote("gone", "2026-09-10T17:00:00Z", "This may suit the cohort.", "2026-09-12T17:00:00Z", null)!, answer: "not_now" } }),
    ],
  };
}

/**
 * The invented person's own plans. `look` is a looking aid (`?plan=`), since
 * fixtures mode refuses every write: "1" is a plan with something in every
 * part, "off" a database without the tables, "unread" one that did not answer.
 */
export function fixturePlan(look?: string | string[]): MePlan {
  if (look === "off") return NO_PLAN;
  if (look === "unread") return { ...NO_PLAN, state: "unread" };
  if (look !== "1") return { state: "ready", away: [], notes: new Map() };
  const cards = fixtureInvestigatorFacts().cards;
  const sent = cards.find((c) => c.invitation)!.opportunityId;
  const found = cards.filter((c) => !c.invitation).map((c) => c.opportunityId);
  const other = fixtureCatalog().notices.find((n) => n.bucket === "open" && !cards.some((c) => c.opportunityId === n.id))!.id;
  const note = (over: Partial<NoticeNote>): NoticeNote => ({ savedAt: null, checks: {}, back: null, ...over });
  return {
    state: "ready",
    away: ["2027-01-04", "2027-01-11"],
    notes: new Map([
      [sent, note({ savedAt: "2026-12-19T17:00:00Z", checks: { room: "yes", "lead:text": "yes", "trial:not_allowed": "no" } })],
      [other, note({ savedAt: "2026-12-18T17:00:00Z" })],
      ...(found[0] ? [[found[0], note({ back: FIXTURE_TODAY })] as const] : []),
      ["fixture-pursuit-later", note({ back: "2027-01-20" })],
    ]),
  };
}

/** The found card the invented plan brings back was put off first. */
export function fixturePlanned(facts: InvestigatorFacts, plan: MePlan): InvestigatorFacts {
  return { ...facts, cards: facts.cards.map((c) => (plan.notes.get(c.opportunityId)?.back && !c.invitation ? { ...c, own: { answer: "not_now", reason: "After the holidays", answeredAt: "2026-12-02T17:00:00Z" } } : c)) };
}

/** What the invented person saved, as the catalog has it. */
export function fixtureSaved(plan: MePlan): SavedNotice[] {
  const { notices, limited } = fixtureCatalog();
  return savedIds(plan).flatMap((id) => { const notice = notices.find((n) => n.id === id); return notice ? [{ notice, noticeUrl: null, limited: limited.has(id) }] : []; });
}

/** NIH's general announcements on the invented day, as `loadGeneralNotices` gives the real ones. */
export function fixtureGeneral(today: string): SavedNotice[] {
  return generalNotices(FIXTURE_EXTRAS.parents, today).map((notice) => ({ notice, noticeUrl: null, limited: false }));
}

/** The forecasts an early look flags for the invented person, as `loadComing` gives the real ones. */
export function fixtureComing(): ComingNotice[] {
  const story = fixtureCatalog().notices.find((n) => n.id === FIXTURE_FORECAST.id);
  return [FIXTURE_EXTRAS.forecast, ...(story ? [story] : [])].map((notice) => ({ notice, noticeUrl: null }));
}

/** Their next dates on the invented day, as `loadGeneralDates` gives the real ones. */
export const fixtureGeneralDates = (today: string): GeneralDates | null => generalDates(FIXTURE_EXTRAS.parents, today);

/** Their dates as marks on the chart, as `loadGeneralTime` gives the real ones. */
export const fixtureGeneralTime = (today: string, token: string): TimeItem[] => buildGeneralTime(FIXTURE_EXTRAS.parents, today, token);

/** The invented notice's own text, as `loadNoticeDetail` gives a real one. */
export function fixtureNoticeDetail(id: string): NoticeDetail {
  const facts = fixturePageFacts(id, { community: null, includeLeads: false });
  if (!facts) return NO_DETAIL;
  return { read: true, summary: facts.summary ?? null, about: facts.about ?? null, reading: facts.reading ?? null, cycles: facts.cycles ?? [], finding: facts.finding, office: officeWord(facts.check?.state ?? null) };
}

let index: CatalogIndex | null = null;
const fixtureIndex = (): CatalogIndex => (index ??= buildCatalogIndex(fixtureCatalog().notices));

/** The invented catalog, searched as the Opportunities page searches. */
export const fixtureListSearch = (query: string, how: { quick: readonly Quick[]; order: Order; calendar: HolidayCalendar; browse?: boolean; peek?: boolean; narrow?: boolean }): OppSearch => searchMyOpportunities(query, { index: fixtureIndex(), limited: new Set(Array.from(fixtureCatalog().limited.keys())), facts: fixtureInvestigatorFacts(), saved: new Set<string>(), ...how });

/** The invented person's ways into everything open. Someone looking at their pages is given no saved searches. */
export function fixtureWaysIn(how: { calendar: HolidayCalendar; looking?: boolean }): WaysIn {
  const record = fixtureMeRecord();
  return buildWaysIn({ index: fixtureIndex(), limited: new Set(Array.from(fixtureCatalog().limited.keys())), facts: fixtureInvestigatorFacts(), calendar: how.calendar, record: record.state === "ready" ? record.record : null, saved: how.looking ? null : fixtureSavedSearches() });
}

/**
 * The invented "My research". `learned` is a looking aid: fixtures mode
 * refuses every write, so "outside my work" cannot be produced by pressing.
 * With it, the first found card carries that answer.
 */
export function fixtureResearchFacts(opts: { learned?: boolean } = {}): ResearchFacts {
  const facts = fixtureInvestigatorFacts({ learned: opts.learned });
  return {
    facts,
    directions: [{ id: "00000000-0000-4000-8000-000000000951", body: "Spatial methods for mapping islets", shared: true, createdAt: "2026-12-19T18:00:00Z" }],
    learnedElsewhere: [],
    waiting: [
      { id: "00000000-0000-4000-8000-000000000961", pmid: "90000961", title: "Regulatory T cells in the draining lymph nodes of islet grafts", journal: "Journal of Invented Immunology", publishedOn: "2025-04-01", authors: ["Ruiz A", "Osei B", "Lind C", "Haddad D", "Chen M", "Moreau F", "Park J"] },
      { id: "00000000-0000-4000-8000-000000000962", pmid: "90000962", title: "Wear of ceramic bearings under repeated load", journal: "Invented Materials Letters", publishedOn: "2019-09-01", authors: ["Chen M", "Novak P"] },
    ],
    cadence: "four_weeks",
    index: fixtureIndex(),
    limited: new Set(Array.from(fixtureCatalog().limited.keys())),
  };
}

/** The invented record with the invented person's own corrections over it, as the live loaders lay them. */
const corrected = (id: string, record: ResearchRecord): ResearchRecord => applyCorrections(record, fixtureCorrections(id), { who: null, today: FIXTURE_TODAY }).record;

/**
 * The invented grants for the chart on Today. `look` is a looking aid
 * (`?grants=`): someone Atlas does not hold, a copy that cannot be read,
 * grants not loaded, and a second of waiting for them.
 */
export async function fixtureGrants(look?: string | string[], changes = false): Promise<GrantsAnswer> {
  if (look === "none") return { state: "not_in_atlas" };
  if (look === "unread") return { state: "unavailable" };
  if (look === "unloaded") return { state: "ready", grants: null };
  if (look === "slow") await new Promise((done) => setTimeout(done, 3000));
  const maya = FIXTURE_PEOPLE.find((p) => p.key === "maya")!;
  const record = fixtureResearch(maya.id)!;
  return { state: "ready", grants: (changes ? corrected(maya.id, record) : record).grants };
}

/**
 * The invented record for My research. `look` is a looking aid (`?record=`):
 * someone Atlas does not hold, a copy that cannot be read, and someone with
 * too few records to draw. `papers` makes the record hold that many papers.
 */
export function fixtureMeRecord(look?: string | string[], papers?: string | string[], changes = false): RecordAnswer {
  if (look === "none") return { state: "not_in_atlas" };
  if (look === "unread") return { state: "unavailable" };
  const want = look === "few" ? 2 : typeof papers === "string" && /^\d{1,3}$/.test(papers) ? Number(papers) : null;
  const maya = FIXTURE_PEOPLE.find((p) => p.key === "maya")!.id;
  const held = fixtureResearch(maya, { papers: want })!;
  const record = changes ? corrected(maya, held) : held;
  return { state: "ready", record: look === "few" ? { ...record, grants: null, trials: [] } : record };
}
