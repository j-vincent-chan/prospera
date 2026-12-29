import { describe, expect, it } from "vitest";
import { FIXTURE_EXTRAS } from "@/lib/orbit/fixtures/catalog";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import { fixturePersonFacts } from "@/lib/orbit/fixtures/people";
import { fixtureRaiseNotice, fixtureReadResults, fixtureStoredDetails } from "@/lib/orbit/fixtures/raise";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildOpportunityPage } from "@/lib/orbit/opportunity/model";
import { buildPerson } from "@/lib/orbit/people/model";
import { ownFunding } from "@/lib/orbit/people/profile";
import { LEFT_OUT_LISTED } from "@/lib/orbit/people/profile-rules";
import { PART_REASON, groupToRaise, type ReadResult } from "@/lib/orbit/people/raise";
import { NO_HELPERS, citedAwardsAndTrials, citedOf, detailIds, generalOf, generalRows, leftOutRows, raiseDetailOf, raiseFactsOf, type StoredDetail } from "@/lib/orbit/people/raise-facts";
import { buildResearch } from "@/lib/orbit/people/research";

const who = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
const noticeId = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const factsFor = (key: string) => raiseFactsOf({ results: fixtureReadResults(who(key).id), noticeOf: fixtureRaiseNotice, details: fixtureStoredDetails(who(key).id), today: FIXTURE_TODAY, calendar: "ucsf", slug: null });
const pageOf = (key: string) => buildPerson({ ...fixturePersonFacts(who(key).id, { community: null, calendar: "ucsf", papers: null })!, photo: null });

const result = (over: Partial<ReadResult> = {}): ReadResult => ({ opportunityId: FIXTURE_EXTRAS.parents[0].id, tier: "moderate", route: "Parent only", eligibility: "Likely eligible", reviewState: "Reviewed", open: true, setAside: false, ...over });
const detail = (over: Partial<StoredDetail> = {}): StoredDetail => ({ why: null, gap: null, screeningGaps: [], records: [], pmids: [], awards: [], trials: [], ...over });

describe("the records a stored answer cites", () => {
  it("links a paper by its PubMed id and a trial by its number, and never by title", () => {
    const cited = citedOf(["a", "b", "c"], { a: "An invented paper. PMID 10000001", b: "An invented study NCT10000001", c: "An invented award" });
    expect(cited.map((c) => [c.kindWord, c.href])).toEqual([
      ["Paper", "https://pubmed.ncbi.nlm.nih.gov/10000001/"],
      ["Trial", "https://clinicaltrials.gov/study/NCT10000001"],
      ["Award", null],
    ]);
  });

  it("drops an id with no title on file, and reads nothing from a shape it does not know", () => {
    expect(citedOf(["a", "missing", 7], { a: "An invented award" })).toHaveLength(1);
    expect(citedOf(null, {})).toEqual([]);
    expect(citedOf(["a"], null)).toEqual([]);
  });
});

describe("the general NIH notices", () => {
  it("are the results routed “Parent only” that are in range, open and not set aside", () => {
    const kept = result();
    const others = [result({ route: "Pass" }), result({ tier: "exploratory" }), result({ tier: "poor" }), result({ open: false }), result({ setAside: true }), result({ route: "Review" })];
    expect(generalOf([kept, ...others])).toEqual([kept]);
  });

  it("become rows that can be read and not decided on", () => {
    const [row] = generalRows({ results: [result()], noticeOf: fixtureRaiseNotice, details: new Map([[result().opportunityId, detail({ why: "A stored reason", gap: "A stored gap" })]]), today: FIXTURE_TODAY, calendar: "ucsf", slug: null });
    expect(row).toMatchObject({ general: true, undecided: false, write: null, canWrite: false, code: "R01", tier: "worth_checking", why: "A stored reason.", gap: "A stored gap.", records: [] });
    expect(row!.title).toBe(FIXTURE_EXTRAS.parents[0].title);
  });

  it("leave out a notice the catalog no longer holds", () => {
    expect(generalRows({ results: [result({ opportunityId: "00000000-0000-4000-8000-00000000ffff" })], noticeOf: fixtureRaiseNotice, details: new Map(), today: FIXTURE_TODAY, calendar: "ucsf", slug: null })).toEqual([]);
  });
});

describe("the notices left out", () => {
  const listed = [
    { opportunityId: noticeId("pilot"), part: "rule" as const },
    { opportunityId: noticeId("rural"), part: "cannot_lead" as const },
  ];

  it("are named by title, with the screening's gap or the plain reason", () => {
    const { rows, more } = leftOutRows({ listed, noticeOf: fixtureRaiseNotice, details: new Map([[noticeId("pilot"), detail({ screeningGaps: ["None", "A stored gap"] })]]), slug: null });
    expect(rows.map((r) => [r.title, r.line])).toEqual([
      ["Beta cell stress and resilience", "A stored gap."],
      ["Reaching rural families with diabetes care", PART_REASON.cannot_lead],
    ]);
    expect(more).toBe(0);
  });

  it("names no more than the limit and counts the rest", () => {
    const many = Array.from({ length: LEFT_OUT_LISTED + 5 }, () => listed[0]!);
    const { rows, more } = leftOutRows({ listed: many, noticeOf: fixtureRaiseNotice, details: new Map(), slug: null });
    expect(rows).toHaveLength(LEFT_OUT_LISTED);
    expect(more).toBe(5);
  });

  it("asks for stored detail only for the notices that are named", () => {
    expect(detailIds(["g1", "g2"], [{ opportunityId: "l1" }, { opportunityId: "g1" }])).toEqual(["g1", "g2", "l1"]);
  });
});

describe("what to raise, for every invented person", () => {
  for (const p of FIXTURE_PEOPLE) {
    it(`${p.key}: every open notice is reachable, the counts add up, and general notices are only in their own group`, () => {
      const page = pageOf(p.key);
      const facts = factsFor(p.key);
      const record = fixtureResearch(p.id);
      const grants = record ? buildResearch({ id: p.id, name: p.name, today: FIXTURE_TODAY, record }).grants.rows : null;
      const view = groupToRaise({ firstName: page.firstName, today: FIXTURE_TODAY, rows: page.open.rows, general: facts.general, funding: ownFunding(grants, FIXTURE_TODAY), grants });

      const grouped = view.groups.flatMap((g) => g.rows.map((r) => r.opportunityId));
      for (const row of page.open.rows) expect(grouped).toContain(row.opportunityId);
      expect(new Set(grouped).size).toBe(grouped.length);
      expect(view.total).toBe(page.open.rows.length + facts.general.length);

      const made = facts.made!;
      expect(made.parts.reduce((sum, part) => sum + part.count, 0)).toBe(made.read);
      expect(made.read).toBe(fixtureReadResults(p.id).length);

      for (const g of view.groups) expect(g.rows.every((r) => r.general === (g.key === "general"))).toBe(true);
      expect(facts.general.every((r) => !r.undecided && r.write == null)).toBe(true);
    });
  }

  it("counts a pair this office set aside once, as set aside", () => {
    expect(factsFor("sana").made!.parts.find((p) => p.key === "aside")!.count).toBe(1);
  });
});

describe("an opened row", () => {
  const facts = fixturePageFacts(noticeId("repair"), { community: null, includeLeads: false })!;
  const page = buildOpportunityPage(facts);
  const maya = who("maya");
  const open = (together: ReadonlyMap<string, number> | null, personId = maya.id) => raiseDetailOf({ page, facts, personId, firstName: "Maya", slug: null, together, today: FIXTURE_TODAY });

  it("says what is missing from the stored answer, at most two things", () => {
    const d = open(null);
    expect(d.missing.length).toBeGreaterThan(0);
    expect(d.missing.length).toBeLessThanOrEqual(2);
  });

  it("names at most two other people in range, and never the person themself", () => {
    const d = open(null);
    expect(d.helpers.length).toBeGreaterThan(0);
    expect(d.helpers.length).toBeLessThanOrEqual(2);
    expect(d.helpers.some((h) => h.id === maya.id)).toBe(false);
    expect(d.noHelpers).toBeNull();
  });

  it("says whether they have papers together only where Atlas can say", () => {
    const [first, second] = open(null).helpers;
    expect(open(null).helpers.every((h) => h.papers == null)).toBe(true);
    const d = open(new Map([[first!.id, 3]]));
    expect(d.helpers[0]!.papers).toBe("3 papers with Maya in Atlas.");
    if (second) expect(d.helpers[1]!.papers).toBeNull();
    expect(open(new Map([[first!.id, 0]])).helpers[0]!.papers).toBe("No papers with Maya in Atlas.");
    expect(open(new Map([[first!.id, 1]])).helpers[0]!.papers).toBe("1 paper with Maya in Atlas.");
  });

  it("never says that someone fills what is missing", () => {
    expect(JSON.stringify(open(new Map())).toLowerCase()).not.toMatch(/fills|complements|would cover|closes the gap/);
  });

  it("says so when nobody else is in range", () => {
    const alone = { ...page, people: { ...page.people, rows: page.people.rows.filter((r) => r.id === maya.id) } };
    const d = raiseDetailOf({ page: alone, facts, personId: maya.id, firstName: "Maya", slug: null, together: null, today: FIXTURE_TODAY });
    expect(d.helpers).toEqual([]);
    expect(d.noHelpers).toBe(NO_HELPERS);
  });

  it("gives the records the answer cites, as the notice's own page does", () => {
    const row = page.people.rows.find((r) => r.id === maya.id)!;
    expect(open(null).records.map((r) => r.title)).toEqual(row.evidence.cited.map((c) => c.title));
  });

  it("quotes what the notice insists on, and leaves the part out when the notice says nothing", () => {
    const insisting = raiseDetailOf({ page: { ...page, rule: "Clinical trials are not allowed" }, facts: { ...facts, reading: { budget: null, period: null, anyLead: false, leadWords: null, several: false, domesticOnly: false, turnedAway: ["One", "Two", "Three", "Four"], turnedAwayMore: false, topics: [] } }, personId: maya.id, firstName: "Maya", slug: null, together: null, today: FIXTURE_TODAY });
    expect(insisting.insists).toEqual(["Clinical trials are not allowed.", "One.", "Two.", "Three."]);
    expect(insisting.insistsMore).toBe(true);
    const silent = raiseDetailOf({ page: { ...page, rule: null }, facts: { ...facts, reading: null }, personId: maya.id, firstName: "Maya", slug: null, together: null, today: FIXTURE_TODAY });
    expect(silent.insists).toEqual([]);
    expect(silent.insistsMore).toBe(false);
  });

  it("names the date after the one the row works to, where the notice has one", () => {
    const due = facts.notice.due!;
    const later = raiseDetailOf({ page, facts: { ...facts, cycles: [{ due, kind: "new" as never }, { due: "2027-09-07", kind: "new" as never }] }, personId: maya.id, firstName: "Maya", slug: null, together: null, today: FIXTURE_TODAY });
    expect(later.nextDate).toMatch(/^The date after that is Sep 7/);
    expect(raiseDetailOf({ page, facts: { ...facts, cycles: [] }, personId: maya.id, firstName: "Maya", slug: null, together: null, today: FIXTURE_TODAY }).nextDate).toBeNull();
  });

  it("is empty for someone the notice's page does not list", () => {
    const d = open(null, "00000000-0000-4000-8000-00000000ffff");
    expect(d.missing).toEqual([]);
    expect(d.records).toEqual([]);
  });
});

describe("the awards and trials a stored answer cites", () => {
  it("reads an award by its NIH number and a trial by its registry number, from the stored title", () => {
    const cited = citedAwardsAndTrials(["g1", "t1", "p1"], { g1: "2021–2025 | An invented award | R01XX900001 | Contact PI", t1: "NCT10000001 | An invented study | Principal Investigator", p1: "2024 | An invented paper | first | PMID 10000001" });
    expect(cited).toEqual({ awards: ["R01XX900001"], trials: ["NCT10000001"] });
  });

  it("reads every number of a family that holds more than one", () => {
    expect(citedAwardsAndTrials(["g1"], { g1: "2019–2026 | An invented award | UG3XX900001 → UH3XX900001 | role unknown" }).awards).toEqual(["UG3XX900001", "UH3XX900001"]);
  });

  it("takes nothing from an award's title, years or role", () => {
    expect(citedAwardsAndTrials(["g1"], { g1: "2026 | Islet biology in 2026 | Contact PI" })).toEqual({ awards: [], trials: [] });
  });

  it("names each once, skips an id with no title, and reads nothing from a broken answer", () => {
    expect(citedAwardsAndTrials(["g1", "g2", "gone"], { g1: "2021 | One | R01XX900001 | Contact PI", g2: "2022 | Two | R01XX900001 | Contact PI" }).awards).toEqual(["R01XX900001"]);
    expect(citedAwardsAndTrials(null, {})).toEqual({ awards: [], trials: [] });
    expect(citedAwardsAndTrials(["g1"], null)).toEqual({ awards: [], trials: [] });
  });

  it("is kept by notice beside the cited papers", () => {
    const facts = factsFor("maya");
    expect(Array.from(facts.citedRecords.keys())).toEqual(Array.from(facts.cites.keys()));
    expect(Array.from(facts.citedRecords.values()).some((r) => r.awards.length > 0)).toBe(true);
  });
});
