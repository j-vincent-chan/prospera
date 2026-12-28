/**
 * The career line on a person's Overview (profile spec, section 9): the one
 * axis, the papers by year, the bars in rows, the list of the same facts,
 * and which marks a notice's stored answer cites. Every person, paper, award,
 * trial and notice here is invented.
 */
import { describe, expect, it } from "vitest";
import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixturePersonFacts } from "@/lib/orbit/fixtures/people";
import { fixtureRaiseNotice, fixtureReadResults, fixtureStoredDetails } from "@/lib/orbit/fixtures/raise";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildCareer, dashSize, litSentence, offeredNotices, packRows, shownBars, type CareerBar } from "@/lib/orbit/people/career";
import { buildFunding } from "@/lib/orbit/people/funding";
import { buildPerson } from "@/lib/orbit/people/model";
import { listedNotices, type ListedNotice } from "@/lib/orbit/people/papers";
import { ownFunding } from "@/lib/orbit/people/profile";
import { CAREER_DASHES_A_YEAR, CAREER_LANE_ROWS, CAREER_MIN_RECORDS, CAREER_NOTICES } from "@/lib/orbit/people/profile-rules";
import { groupToRaise, type RaiseView } from "@/lib/orbit/people/raise";
import { raiseFactsOf } from "@/lib/orbit/people/raise-facts";
import { buildResearch, type GrantRow, type ResearchView, type TrialRow } from "@/lib/orbit/people/research";

const TODAY = FIXTURE_TODAY; // 2026-12-21

type Paper = ResearchView["papers"]["rows"][number];
const paper = (n: number, year: number | null, over: Partial<Paper> = {}): Paper => ({ pmid: String(9000 + n), year, title: `Invented paper ${n}`, journal: null, theme: "Theme one", themeK: 0, role: "Co-author", led: false, note: null, ...over });
const award = (number: string | null, end: string | null, over: Partial<GrantRow> = {}): GrantRow => ({ key: `${number}:${end}`, title: `Award ${number ?? "with no number"}`, number, years: "2021–2025", status: end != null && end < TODAY ? "ended" : "active", end, lastYear: 2025, roles: ["Contact PI"], organization: null, href: null, ...over });
const trial = (n: number, over: Partial<TrialRow> = {}): TrialRow => ({ nct: `NCT0000000${n}`, title: `Study ${n}`, status: "COMPLETED", phases: [], start: "2019-01-01", end: "2022-06-30", role: null, sponsor: null, conditions: [], ...over });
const notice = (id: string, over: Partial<ListedNotice> = {}): ListedNotice => ({ opportunityId: id, title: `An invented notice called ${id}`, href: `/orbit/opportunities/${id}?evidence=person`, pmids: [], ...over });

const THEMES = [
  { k: 0, name: "Theme one", rgb: [10, 20, 30] as const, other: false },
  { k: 1, name: "Theme two", rgb: [40, 50, 60] as const, other: false },
  { k: 2, name: "Other topics", rgb: [90, 90, 90] as const, other: true },
];
function research(papers: Paper[], grants: GrantRow[] | null = [], trials: TrialRow[] | null = []) {
  return {
    papers: { rows: papers, line: "" },
    research: { sentence: "", years: [], rows: THEMES.map((t) => ({ ...t, papers: 0, led: 0, line: "", strip: [] })), who: { all: 0, led: 0, other: 0 }, alt: "" },
    grants: { rows: grants, line: "", runway: null },
    trials: { rows: trials, line: "" },
  } as unknown as Pick<ResearchView, "papers" | "research" | "grants" | "trials">;
}
const career = (r: ReturnType<typeof research>, opts: { listed?: ListedNotice[]; offered?: string[]; chosen?: string | null; today?: string } = {}) =>
  buildCareer({ research: r, listed: opts.listed ?? [], offered: opts.offered ?? (opts.listed ?? []).map((l) => l.opportunityId), chosen: opts.chosen, firstName: "Maya", today: opts.today ?? TODAY });

/** Papers spread over the years 2015 to 2024, `each` to a year. */
const spread = (each: number): Paper[] => Array.from({ length: each * 10 }, (_, i) => paper(i, 2015 + (i % 10), { themeK: i % 2, theme: i % 2 ? "Theme two" : "Theme one", led: i % 3 === 0 }));

describe("the size of the dashes", () => {
  it("is the same for every year up to the most a lane holds at full size", () => {
    expect(dashSize(CAREER_DASHES_A_YEAR)).toEqual({ lane: CAREER_DASHES_A_YEAR * 7, pitch: 7, height: 5 });
    expect(dashSize(3).pitch).toBe(7);
  });

  it("shrinks when a year has more, so the busiest year still fits the same lane", () => {
    const busy = dashSize(120);
    expect(busy.lane).toBe(CAREER_DASHES_A_YEAR * 7);
    expect(busy.pitch * 120).toBeCloseTo(busy.lane);
    expect(busy.height).toBeGreaterThanOrEqual(1);
    expect(busy.height).toBeLessThan(busy.pitch);
  });
});

describe("rows for bars that overlap in time", () => {
  it("puts a bar in the first row where it touches nothing", () => {
    expect(packRows([{ x0: 0, x1: 0.4 }, { x0: 0.3, x1: 0.6 }, { x0: 0.5, x1: 0.9 }, { x0: 0.35, x1: 0.45 }])).toEqual([0, 1, 0, 2]);
  });

  it("gives a bar with no length the room of a short one", () => {
    expect(packRows([{ x0: 0.5, x1: 0.5 }, { x0: 0.505, x1: 0.505 }])).toEqual([0, 1]);
  });
});

describe("the career line", () => {
  it("runs one axis from the first dated record to the last end date", () => {
    const view = career(research([paper(1, 2012), paper(2, 2019), paper(3, 2021)], [award("R01XX900001", "2029-03-31", { years: "2024–2026" })], [trial(1, { start: "2008-05-01", end: "2010-01-01" })]));
    expect(view.axis).toMatchObject({ first: 2008, last: 2029 });
    expect(view.axis!.ticks).toEqual([2010, 2015, 2020, 2025, 2030]);
    expect(view.axis!.today.label).toBe("Today, Dec 21, 2026");
    // Today is 18 years and most of a 19th into 22 years.
    expect(view.axis!.today.x).toBeGreaterThan(18.9 / 22);
    expect(view.axis!.today.x).toBeLessThan(19 / 22);
  });

  it("runs to this year where nothing ends later", () => {
    expect(career(research(spread(1))).axis).toMatchObject({ first: 2015, last: 2026 });
  });

  it("draws one dash for each counted paper with a year, stacked by year in the order of the themes, the ones they led first", () => {
    const view = career(research([paper(1, 2020, { themeK: 1, theme: "Theme two" }), paper(2, 2020, { led: true }), paper(3, 2020), paper(4, 2021), paper(5, null), paper(6, 2020, { note: "Not counted" })]));
    expect(view.papers.dashes.map((d) => [d.pmid, d.year, d.i])).toEqual([
      ["9002", 2020, 0],
      ["9003", 2020, 1],
      ["9001", 2020, 2],
      ["9004", 2021, 0],
    ]);
    expect(view.papers.sub).toBe("4, by year");
    expect(view.papers.max).toBe(3);
    expect(view.notes).toContain("1 paper has no year on record and is not drawn.");
    expect(view.legend).toEqual([
      { k: 0, name: "Theme one", rgb: [10, 20, 30], count: 3 },
      { k: 1, name: "Theme two", rgb: [40, 50, 60], count: 1 },
    ]);
  });

  it("gives a paper in no theme its own line in the legend", () => {
    const view = career(research([...spread(1), paper(99, 2020, { themeK: -1, theme: "Not grouped" })]));
    expect(view.legend.at(-1)).toEqual({ k: -1, name: "Not grouped", rgb: null, count: 1 });
  });

  it("holds up for someone with six hundred papers", () => {
    const view = career(research(spread(60)));
    expect(view.mode).toBe("drawing");
    expect(view.papers.dashes).toHaveLength(600);
    expect(view.papers.max).toBe(60);
    // Every dash has its own place: no two share a year and a height.
    expect(new Set(view.papers.dashes.map((d) => `${d.year}:${d.i}`)).size).toBe(600);
    expect(view.list.years).toHaveLength(10);
    expect(view.list.years[0]).toEqual({ year: 2024, papers: 60, led: 20 });
    // The list names years and not six hundred papers.
    expect(view.list.items).toEqual([]);
  });

  it("is a list and not a drawing with fewer dated records than it takes to draw", () => {
    const view = career(research([paper(1, 2024), paper(2, 2025), paper(3, null)], [award("R01XX900001", "2028-03-31")]));
    expect(view.dated).toBe(CAREER_MIN_RECORDS - 2);
    expect(view.mode).toBe("list");
    expect(view.sentence).toBe("Maya has 3 dated records in Atlas, which is too few to draw. They are listed here.");
    expect(view.list.items.map((i) => [i.kind, i.title])).toEqual([
      ["Paper", "Invented paper 1"],
      ["Paper", "Invented paper 2"],
      ["Paper", "Invented paper 3"],
      ["Grant", "Award R01XX900001"],
    ]);
  });

  it("says so where nothing has a date", () => {
    const view = career(research([]));
    expect(view).toMatchObject({ mode: "list", axis: null, dated: 0, sentence: "No dated paper, award or study is on record for Maya in Atlas." });
  });

  it("draws their own grants, the programs they help run and their studies in three lanes", () => {
    const view = career(research(spread(1), [award("R01XX900001", "2027-03-31", { years: "2022–2026" }), award("P30XX900003", "2031-05-31"), award("R21XX900005", "2020-02-28", { years: "2018–2019", lastYear: 2019 })], [trial(1)]));
    expect(view.lanes.map((l) => [l.id, l.label, l.bars.map((b) => b.label)])).toEqual([
      ["own", "Maya’s own grants", ["R21 Award R21XX900005", "R01 Award R01XX900001"]],
      ["programs", "Programs", ["P30 Award P30XX900003"]],
      ["studies", "Studies", ["Study 1"]],
    ]);
    const [r21, r01] = view.lanes[0]!.bars;
    // From the first funded year to the end date, on an axis of 2015 to 2031.
    expect(r01!.x0).toBeCloseTo(7 / 17);
    expect(r01!.x1).toBeGreaterThan(12 / 17);
    expect(r01!.x1).toBeLessThan(12.3 / 17);
    expect(r21!.x0).toBeCloseTo(3 / 17);
    expect(r01!.meta).toBe("R01XX900001 · 2022 to March 2027 · Lead investigator");
    expect(view.lanes[2]!.bars[0]).toMatchObject({ meta: "NCT00000001 · 2019 to 2022 · Finished", href: "https://clinicaltrials.gov/study/NCT00000001" });
  });

  it("sets in gold only a grant of their own that is still running and ends within a year", () => {
    const view = career(research(spread(1), [award("R01XX900001", "2027-03-31"), award("R01XX900002", "2028-03-31"), award("P30XX900003", "2027-03-31"), award("R01XX900004", "2026-03-31")]));
    expect(view.lanes.flatMap((l) => l.bars.filter((b) => b.gold).map((b) => b.title))).toEqual(["Award R01XX900001"]);
    expect(view.gold).toBe(true);
    expect(career(research(spread(1), [award("R01XX900002", "2028-03-31")])).gold).toBe(false);
  });

  it("agrees with Funding and trials about which grants are gold", () => {
    for (const who of FIXTURE_PEOPLE) {
      const record = fixtureResearch(who.id);
      if (!record) continue;
      const r = buildResearch({ id: who.id, name: who.name, today: TODAY, record });
      const funding = buildFunding({ research: r, listed: [], firstName: "They", today: TODAY });
      const view = buildCareer({ research: r, listed: [], offered: [], firstName: "They", today: TODAY });
      const gold = view.lanes.flatMap((l) => l.bars.filter((b) => b.gold).map((b) => b.key.slice(2))).sort();
      expect(gold, who.key).toEqual((funding.chart?.own ?? []).filter((b) => b.gold).map((b) => b.key).sort());
    }
  });

  it("ends a grant with its last funded year where no end date is on record, and leaves out one with no date at all", () => {
    const view = career(research(spread(1), [award("R01XX900001", null, { years: "2019–2021", lastYear: 2021, status: "ended" }), award("R01XX900002", null, { years: null, lastYear: null, status: "unknown" })]));
    expect(view.lanes[0]!.bars.map((b) => b.title)).toEqual(["Award R01XX900001"]);
    expect(view.lanes[0]!.bars[0]!.meta).toBe("R01XX900001 · 2019 to 2021 · Lead investigator");
    expect(view.notes).toContain("1 award or study has no date on record. It is in the list below.");
    expect(view.list.items.map((i) => i.title)).toEqual(["Award R01XX900001", "Award R01XX900002"]);
    expect(view.list.items[1]!.meta).toBe("R01XX900002 · No dates on record · Lead investigator");
  });

  it("runs a study still under way to today, and reads a registry month as its first day", () => {
    const view = career(research(spread(1), [], [trial(1, { status: "RECRUITING", start: "2025-03", end: null }), trial(2, { start: null, end: null })]));
    const bar = view.lanes[0]!.bars[0]!;
    expect(view.lanes[0]!.bars).toHaveLength(1);
    expect(bar.x1).toBeCloseTo(view.axis!.today.x);
    expect(bar.meta).toBe("NCT00000001 · 2025 to 2026 · Recruiting");
  });

  it("says that awards or trials are not loaded, which is not the same as none", () => {
    const view = career(research(spread(1), null, null));
    expect(view.lanes).toEqual([]);
    expect(view.notes).toEqual(["NIH awards are not loaded yet for this person, so no grant is drawn. That is not the same as having none.", "Clinical trials are not loaded yet for this person, so no study is drawn."]);
    expect(view.sentence).toBe("Each dash is a paper, and the bright ones Maya led.");
  });

  it("shows at most three rows in a lane, and counts the rest", () => {
    const five = [1, 2, 3, 4, 5].map((n) => award(`R01XX90000${n}`, `20${27 + n}-03-31`, { years: "2020–2026" }));
    const view = career(research(spread(1), five));
    const lane = view.lanes[0]!;
    expect(lane.bars.map((b) => b.row).sort()).toEqual([0, 1, 2, 3, 4]);
    expect(lane.more).toBe(5 - CAREER_LANE_ROWS);
    expect(shownBars(lane, null).bars).toHaveLength(CAREER_LANE_ROWS);
    expect(shownBars(lane, null).rows).toBe(CAREER_LANE_ROWS);
    // What ends first is placed first, so it is among the rows drawn.
    expect(shownBars(lane, null).bars.map((b) => b.title)).toEqual(["Award R01XX900001", "Award R01XX900002", "Award R01XX900003"]);
  });

  it("draws a bar past the third row when a chosen notice cites it", () => {
    const five = [1, 2, 3, 4, 5].map((n) => award(`R01XX90000${n}`, `20${27 + n}-03-31`, { years: "2020–2026" }));
    const view = career(research(spread(1), five), { listed: [notice("a", { awards: ["R01XX900005"] })] });
    const shown = shownBars(view.lanes[0]!, new Set(view.lit.a));
    expect(shown.bars.map((b) => [b.title, b.at])).toEqual([
      ["Award R01XX900001", 0],
      ["Award R01XX900002", 1],
      ["Award R01XX900003", 2],
      ["Award R01XX900005", 3],
    ]);
    expect(shown.rows).toBe(4);
  });
});

describe("reading the record against a notice", () => {
  const papers = [paper(1, 2020), paper(2, 2021), paper(3, 2022), paper(4, null), paper(5, 2023)];
  const grants = [award("R01XX900001", "2027-03-31"), award("UG3XX900002 / UH3XX900002", "2029-03-31"), award("P30XX900003", "2031-05-31")];
  const trials = [trial(1), trial(2)];

  it("lights exactly the records the stored answer cites: papers by PubMed number, awards by NIH number, studies by registry number", () => {
    const listed = [notice("a", { pmids: ["9002", "9005"], awards: ["uh3xx900002"], trials: ["NCT00000002"] }), notice("b", { pmids: ["9001"] }), notice("c")];
    const view = career(research(papers, grants, trials), { listed });
    expect(view.lit).toEqual({
      a: ["p:9002", "p:9005", "g:UG3XX900002 / UH3XX900002:2029-03-31", "t:NCT00000002"],
      b: ["p:9001"],
      c: [],
    });
  });

  it("lights nothing for a number the record does not hold, a paper with no year, or a title that only looks alike", () => {
    const listed = [notice("a", { pmids: ["9004", "1234", "Invented paper 1"], awards: ["R01XX900009", "Award R01XX900001"], trials: ["NCT99999999"] })];
    expect(career(research(papers, grants, trials), { listed }).lit).toEqual({ a: [] });
  });

  it("says how many marks are lit", () => {
    expect(litSentence(0)).toBe("The stored answer for this notice cites no record in the drawing.");
    expect(litSentence(1)).toBe("The stored answer for this notice cites 1 record in the drawing. It is outlined above, and what the answer rests on is listed below.");
    expect(litSentence(3)).toBe("The stored answer for this notice cites 3 records in the drawing. They are outlined above, and what the answer rests on is listed below.");
  });

  it("offers the notices each group shows first, then the rest, at most seven", () => {
    const rows = (ids: string[]) => ids.map((id) => ({ opportunityId: id }));
    const raise = { shown: 3, groups: [{ rows: rows(["a1", "a2", "a3", "a4", "a5"]) }, { rows: rows(["b1", "b2"]) }, { rows: rows(["c1", "c2", "c3", "c4"]) }] } as unknown as RaiseView;
    expect(offeredNotices(raise)).toEqual(["a1", "a2", "a3", "b1", "b2", "c1", "c2"]);
    expect(offeredNotices(raise)).toHaveLength(CAREER_NOTICES);
    expect(offeredNotices({ ...raise, groups: raise.groups.slice(0, 2) })).toEqual(["a1", "a2", "a3", "b1", "b2", "a4", "a5"]);
  });

  it("offers a notice the address names even where it is not among the first, as long as it is in the person's list", () => {
    const listed = [notice("a"), notice("b"), notice("c")];
    const r = research(papers, grants, trials);
    expect(career(r, { listed, offered: ["a"] }).offered.map((o) => o.opportunityId)).toEqual(["a"]);
    expect(career(r, { listed, offered: ["a"], chosen: "c" }).offered).toEqual([
      { opportunityId: "a", title: "An invented notice called a" },
      { opportunityId: "c", title: "An invented notice called c" },
    ]);
    expect(career(r, { listed, offered: ["a", "zzz"], chosen: "not-in-the-list" }).offered.map((o) => o.opportunityId)).toEqual(["a"]);
  });

  it("says a notice can be chosen only where there is one to choose", () => {
    const r = research(spread(1), grants);
    expect(career(r).sentence).toBe("Each dash is a paper, and the bright ones Maya led. Below them are the grants and studies from the same years.");
    expect(career(r, { listed: [notice("a")] }).sentence).toMatch(/ Choose a notice to outline the records its stored answer cites\.$/);
  });
});

describe("the invented people", () => {
  function invented(key: string) {
    const who = FIXTURE_PEOPLE.find((p) => p.key === key)!;
    const page = buildPerson({ ...fixturePersonFacts(who.id, { community: null, calendar: "ucsf", papers: null })!, photo: null });
    const r = buildResearch({ id: who.id, name: who.name, today: TODAY, record: fixtureResearch(who.id)! });
    const stored = raiseFactsOf({ results: fixtureReadResults(who.id), noticeOf: fixtureRaiseNotice, details: fixtureStoredDetails(who.id), today: TODAY, calendar: "ucsf", slug: null });
    const raise = groupToRaise({ firstName: page.firstName, today: TODAY, rows: page.open.rows, general: stored.general, funding: ownFunding(r.grants.rows, TODAY), grants: r.grants.rows });
    const listed = listedNotices(raise, stored.cites, stored.citedRecords);
    return { r, listed, raise, view: buildCareer({ research: r, listed, offered: offeredNotices(raise), firstName: page.firstName, today: TODAY }) };
  }

  it("each get a drawing whose marks are the record's own papers, awards and studies", () => {
    for (const key of ["maya", "eli", "sana", "omar", "ines"]) {
      const { r, view } = invented(key);
      expect(view.mode, key).toBe("drawing");
      expect(view.papers.dashes.length, key).toBe(r.papers.rows.filter((p) => !p.note && p.year != null).length);
      expect(view.lanes.reduce((n, l) => n + l.bars.length, 0), key).toBe((r.grants.rows?.length ?? 0) + (r.trials.rows?.length ?? 0));
      const bars: CareerBar[] = view.lanes.flatMap((l) => l.bars);
      for (const b of bars) expect(b.x1!, `${key} ${b.key}`).toBeGreaterThanOrEqual(b.x0!);
    }
  });

  it("offer the notices of their list, and light only marks that are drawn", () => {
    const { view, listed, raise } = invented("maya");
    expect(view.offered.map((o) => o.opportunityId)).toEqual(offeredNotices(raise));
    expect(Object.keys(view.lit).sort()).toEqual(listed.map((l) => l.opportunityId).sort());
    const drawn = new Set([...view.papers.dashes.map((d) => d.key), ...view.lanes.flatMap((l) => l.bars.map((b) => b.key))]);
    for (const keys of Object.values(view.lit)) for (const key of keys) expect(drawn.has(key), key).toBe(true);
    // Some notice in Maya's list cites a paper and an award of Maya's own.
    expect(Object.values(view.lit).some((keys) => keys.some((k) => k.startsWith("p:")) && keys.some((k) => k.startsWith("g:")))).toBe(true);
  });

  it("puts someone with nothing of their own running in the programs lane alone, apart from what has ended", () => {
    const { view } = invented("omar");
    expect(view.lanes.find((l) => l.id === "programs")!.bars.length).toBeGreaterThan(0);
    expect(view.lanes.flatMap((l) => l.bars).some((b) => b.gold)).toBe(false);
  });
});
