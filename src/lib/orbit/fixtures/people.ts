/**
 * People and one person in fixtures mode (Orbit plan, PR 6). Everything here
 * is invented and comes from the prototype's six people. No real
 * investigator, paper or award belongs in this file: the repository is
 * public.
 *
 * The facts are in the shape the live loader returns, so a fixtures screen
 * runs the same pure code a live one does. Where each person stands on each
 * notice is read from the invented opportunity pages, so People, an
 * opportunity's page and Today tell one story.
 *
 * The publication records are made up from the prototype's numbers: a first
 * year, and how many papers each person has on each of four subjects. Each
 * also holds a few rows that are not verified, which the ring must never
 * draw, and one person holds two papers PubMed has not indexed.
 */
import { FIXTURE_COMMUNITIES, FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TODAY, FIXTURE_VIEWER, type FixturePerson, type FixturePersonKey } from "@/lib/orbit/fixtures/data";
import { fixtureCatalogIndex } from "@/lib/orbit/fixtures/opportunities";
import { FIXTURE_RECORDS, fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import type { PageFacts } from "@/lib/orbit/opportunity/model";
import type { AwardFacts, HistoryFacts, ListPerson, NoteFacts, PeopleFacts, PersonFacts, PersonPair, PersonPairFacts } from "@/lib/orbit/people/model";
import { hash01, type RingSource } from "@/lib/orbit/ring";
import { matchState } from "@/lib/orbit/state";
import type { HolidayCalendar } from "@/lib/orbit/dates";

/** The year the invented records run to. */
const LAST_YEAR = 2026;

/** Each person's first year of publishing, and how many papers they have on each of four subjects. */
const WORK: Record<FixturePersonKey, { first: number; subjects: ReadonlyArray<readonly [string, number]> }> = {
  maya: { first: 2010, subjects: [["T cell regulation", 35], ["Type 1 diabetes", 26], ["Islet biology", 15], ["Tissue immunity", 10]] },
  eli: { first: 2013, subjects: [["Islet repair", 20], ["Beta cell stress", 15], ["Immune tolerance", 9], ["Autoimmunity", 5]] },
  sana: { first: 2016, subjects: [["Tissue immunity", 15], ["T cell memory", 12], ["Spatial biology", 7], ["Immune tolerance", 4]] },
  omar: { first: 2006, subjects: [["Pediatric diabetes", 36], ["Risk prediction", 29], ["Longitudinal cohorts", 19], ["Prevention", 12]] },
  ines: { first: 2009, subjects: [["Cell therapy", 28], ["Autoimmune disease", 19], ["Clinical trials", 15], ["Diabetes onset", 10]] },
  theo: { first: 2018, subjects: [["Beta cell stress", 10], ["Spatial imaging", 7], ["Type 1 diabetes", 4], ["Tissue injury", 3]] },
};

/** The same numbers, for the invented research records (`fixtures/research.ts`). */
export const FIXTURE_WORK = WORK;

/** Papers PubMed has not indexed yet. They are verified, and are counted but not drawn. */
const UNINDEXED: Partial<Record<FixturePersonKey, number>> = { sana: 2 };

const PERSON = new Map(FIXTURE_PEOPLE.map((p) => [p.id, p]));

/**
 * The invented publication rows for one person. Years lean toward the
 * recent, and about half the papers are ones the person led. Nothing here is
 * random: every value comes from the paper's own made-up id.
 */
export function fixturePublications(key: FixturePersonKey): RingSource[] {
  const { first, subjects } = WORK[key];
  const years = LAST_YEAR - first + 1;
  const out: RingSource[] = [];
  subjects.forEach(([name, count], k) => {
    for (let i = 0; i < count; i++) {
      const pmid = `fixture-${key}-${k}-${String(i).padStart(2, "0")}`;
      // The first paper of each subject is recent, so every subject reaches the edge of the ring.
      const year = i === 0 ? LAST_YEAR - k : first + Math.min(years - 1, Math.floor(Math.pow(hash01(`year:${pmid}`), 0.78) * years));
      const lead = hash01(`lead:${pmid}`);
      out.push({
        pmid,
        year,
        position: lead > 0.78 ? "last" : lead > 0.55 ? "first" : "middle",
        // A general heading rides along, starred as PubMed sometimes stars it. It must never become a theme.
        headings: [{ name, major: true }, { name: "Humans", major: false }, ...(i % 5 === 0 ? [{ name: "Mice, Inbred C57BL", major: true }] : [])],
        verified: true,
      });
    }
  });
  for (let i = 0; i < (UNINDEXED[key] ?? 0); i++) out.push({ pmid: `fixture-${key}-new-${i}`, year: LAST_YEAR, position: "last", headings: [], verified: true });
  // Rows matched by name alone. They are on file, and they are not this person's until someone checks.
  for (let i = 0; i < 3; i++) out.push({ pmid: `fixture-${key}-unverified-${i}`, year: LAST_YEAR - i, position: "first", headings: [{ name: "A subject from somebody else’s paper", major: true }], verified: false });
  return out;
}

/** The invented opportunity pages, once each: where everyone stands on every notice. */
function pages(): PageFacts[] {
  return FIXTURE_NOTICES.map((n) => fixturePageFacts(n.id, { community: null, includeLeads: false })).filter((p): p is PageFacts => p != null);
}

/** Where one person stands on each notice, read from the invented opportunity pages. */
function pairsFor(personId: string, all: readonly PageFacts[]): PersonPairFacts[] {
  const out: PersonPairFacts[] = [];
  for (const page of all) {
    const row = page.people.find((p) => p.id === personId);
    if (!row) continue;
    const recipient = row.recipient && !row.recipient.removedAt ? row.recipient : null;
    const state = matchState({ tier: row.tier, decision: row.decision, recipient }, { today: FIXTURE_TODAY, includeLeads: true })?.state;
    if (!state) continue;
    out.push({ opportunityId: page.notice.id, tier: row.tier, state, why: row.why, cannotAssess: row.cannotAssess, recipient: recipient ? { status: recipient.status, pursuitStage: recipient.pursuitStage } : null, recipientId: recipient?.id ?? null, title: page.notice.title, repliedOn: recipient?.repliedAt ?? null });
  }
  return out;
}

const inCommunity = (p: FixturePerson, slug: string | null): boolean => !slug || p.communities.includes(slug);

const listPerson = (p: FixturePerson): ListPerson => ({ id: p.id, name: p.name, role: p.role, works: WORK[p.key].subjects.map(([name]) => name), lastFundedYear: FIXTURE_RECORDS[p.key].lastFunded });

/** The invented People list. */
export function fixturePeopleFacts(opts: { community: string | null }): PeopleFacts {
  const community = FIXTURE_COMMUNITIES.find((c) => c.slug === opts.community) ?? null;
  const all = pages();
  const people = FIXTURE_PEOPLE.filter((p) => inCommunity(p, community?.slug ?? null));
  const pairs = new Map<string, PersonPair[]>(people.map((p) => [p.id, pairsFor(p.id, all).map(({ opportunityId, tier, state }) => ({ opportunityId, tier, state }))]));
  const index = fixtureCatalogIndex();
  return {
    community: community ? { label: community.label, slug: community.slug } : null,
    people: people.map(listPerson),
    matching: "ready",
    pairs,
    noticeOf: (id) => index.byId.get(id)?.notice,
    titleOf: (id) => all.find((p) => p.notice.id === id)?.notice.title ?? null,
    awardsRead: true,
    officeRead: true,
  };
}

/** One note, so the page shows what a note looks like. It is the office's own, and says nothing that is not in the invented story. */
const NOTES: Partial<Record<FixturePersonKey, NoteFacts[]>> = {
  maya: [{ id: "00000000-0000-4000-8000-000000000601", body: "Prefers a short call to a long email. Mornings are best.", authorId: FIXTURE_VIEWER.id, authorName: FIXTURE_VIEWER.name, createdAt: "2026-12-16T18:00:00Z" }],
};

/**
 * One invented person's page, or null for an id the invented directory does
 * not hold. `papers` trims the publication record to its first few rows, so
 * the page for someone with too few papers to draw can be looked at.
 */
export function fixturePersonFacts(id: string, opts: { community: string | null; calendar: HolidayCalendar; papers?: number | null }): PersonFacts | null {
  const who = PERSON.get(id);
  if (!who) return null;
  const community = FIXTURE_COMMUNITIES.find((c) => c.slug === opts.community) ?? null;
  const all = pages();
  const index = fixtureCatalogIndex();
  const record = FIXTURE_RECORDS[who.key];

  const publications = fixturePublications(who.key);
  const trimmed = opts.papers != null && opts.papers >= 0 ? [...publications.filter((p) => p.verified).slice(0, opts.papers), ...publications.filter((p) => !p.verified)] : publications;

  const history: HistoryFacts[] = [];
  const internalDue = new Map<string, string | null>();
  const ruledOut: PersonFacts["ruledOut"][number][] = [];
  for (const page of all) {
    const row = page.people.find((p) => p.id === id);
    for (const line of row?.thread ?? []) history.push({ when: line.when, head: line.head, body: line.body, title: page.notice.title });
    internalDue.set(page.notice.id, page.overlay?.internalDue ?? (page.check?.state === "known" ? page.check.reportedDue : null));
    const out = page.ruledOut.find((r) => r.id === id);
    if (out) ruledOut.push({ opportunityId: page.notice.id, title: page.notice.title, reason: out.reason });
  }

  const awards: AwardFacts[] = [{ project: `fixture-award-${who.key}`, title: record.award[0], funder: null, lastYear: record.lastFunded }];
  return {
    today: FIXTURE_TODAY,
    calendar: opts.calendar,
    community: community ? { label: community.label, slug: community.slug } : null,
    person: {
      id: who.id,
      name: who.name,
      degrees: [who.degree],
      role: who.role,
      works: WORK[who.key].subjects.map(([name]) => name),
      communities: FIXTURE_COMMUNITIES.filter((c) => who.communities.includes(c.slug)).map((c) => c.label),
      doNotContact: false,
    },
    publications: trimmed,
    awards,
    trials: record.trial ? 1 : 0,
    matching: "ready",
    pairs: pairsFor(id, all),
    ruledOut,
    noticeOf: (noticeId) => index.byId.get(noticeId)?.notice,
    internalDue,
    history,
    notes: NOTES[who.key] ?? [],
    viewerId: FIXTURE_VIEWER.id,
    canDecide: true,
    classicHref: null,
  };
}
