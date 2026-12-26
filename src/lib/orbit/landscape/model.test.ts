/**
 * Landscape's rules: where each ring is placed, what each view's table says,
 * and that what the live data does not hold is said as it is and not made
 * up. Every person and notice here is invented.
 */
import { describe, expect, it } from "vitest";
import type { MapScope } from "@/lib/orbit/connections/model";
import { buildPack } from "@/lib/orbit/connections/pack";
import { fixtureNetInput } from "@/lib/orbit/fixtures/connections";
import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureLandscapeFacts } from "@/lib/orbit/fixtures/landscape";
import { fixturePublications } from "@/lib/orbit/fixtures/people";
import {
  AWARD_YEARS,
  buildAwards,
  buildCommunity,
  buildConnections,
  buildGaps,
  buildLandscape,
  buildThemes,
  CONNECTIONS_EMPTY,
  landscapeHref,
  landscapeViewOf,
  LANDSCAPE_VIEWS,
  MAX_RINGS,
  monthsFrom,
  packLanes,
  THEME_MONTHS,
  yearTicks,
  type AwardsFacts,
  type CommunityFacts,
  type ConnectionsFacts,
  type GapsFacts,
  type ThemesFacts,
} from "@/lib/orbit/landscape/model";
import { buildRing, compactRing, expandRing, namedThemes, RING_MIN_PAPERS, SMALL_RING_DASHES, type RingSource, type SmallRing } from "@/lib/orbit/ring";

const TODAY = FIXTURE_TODAY;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
const ringOf = (key: string): SmallRing => compactRing(buildRing(fixturePublications(key as never), person(key).id));

/** Verified papers from `first`, a few on each theme. */
function papers(first: number, themes: Array<[string, number]>): RingSource[] {
  return themes.flatMap(([name, n], k) => Array.from({ length: n }, (_, i) => ({ pmid: `${name}-${first}-${i}`, year: first + ((i + k) % 6), position: "first" as const, headings: [{ name, major: true }], verified: true })));
}
const ring = (first: number, themes: Array<[string, number]>, id = "seed"): SmallRing => compactRing(buildRing(papers(first, themes), id));

const community = (over: Partial<CommunityFacts> = {}): CommunityFacts => ({ ...(fixtureLandscapeFacts({ community: null, view: "community", watched: null }) as CommunityFacts), ...over });
const themes = (over: Partial<ThemesFacts> = {}): ThemesFacts => ({ ...(fixtureLandscapeFacts({ community: null, view: "themes", watched: null }) as ThemesFacts), ...over });
const awards = (over: Partial<AwardsFacts> = {}): AwardsFacts => ({ ...(fixtureLandscapeFacts({ community: null, view: "awards", watched: null }) as AwardsFacts), ...over });
const WATCHED: NonNullable<GapsFacts["watched"]> = { total: 3, nobody: [{ id: "n-1", title: "Beta cell stress and resilience", date: "Sponsor date Apr 26" }], unassessed: 1, unknown: 0 };
const gaps = (over: Partial<GapsFacts> = {}): GapsFacts => ({ ...(fixtureLandscapeFacts({ community: null, view: "gaps", watched: WATCHED }) as GapsFacts), ...over });
const PACK = buildPack(fixtureNetInput(), { generation: 7, resultsDate: "2026-12-18" });
const MAP: MapScope = { communities: [], chosen: null, ownOnly: false, hrefs: PACK.people.map(() => null) };
const connections = (over: Partial<ConnectionsFacts> = {}): ConnectionsFacts => ({ today: TODAY, community: null, view: "connections", state: "ready", pack: PACK, map: MAP, ...over });

describe("the address", () => {
  it("names one of five views, and falls back to the community", () => {
    expect(LANDSCAPE_VIEWS).toEqual(["community", "themes", "awards", "gaps", "connections"]);
    for (const view of LANDSCAPE_VIEWS) expect(landscapeViewOf(view)).toBe(view);
    for (const other of [undefined, null, "", "rings", ["gaps"]]) expect(landscapeViewOf(other)).toBe("community");
    expect(landscapeHref("community", null)).toBe("/orbit/landscape");
    expect(landscapeHref("gaps", null)).toBe("/orbit/landscape?view=gaps");
    expect(landscapeHref("themes", "immunox")).toBe("/orbit/landscape?view=themes&community=immunox");
    expect(landscapeHref("community", "immunox")).toBe("/orbit/landscape?community=immunox");
    expect(landscapeHref("connections", "immunox")).toBe("/orbit/landscape?view=connections&community=immunox");
  });

  it("offers every view as a tab, and marks the one that is open", () => {
    const page = buildLandscape(awards({ community: { label: "ImmunoX", slug: "immunox" } }));
    expect(page.overline).toBe("Landscape · ImmunoX");
    expect(page.headline).toBe("Where the gaps are.");
    expect(page.tabs.map((t) => [t.word, t.current, t.href])).toEqual([
      ["The community", false, "/orbit/landscape?community=immunox"],
      ["Themes in sight", false, "/orbit/landscape?view=themes&community=immunox"],
      ["Award years", true, "/orbit/landscape?view=awards&community=immunox"],
      ["Gaps", false, "/orbit/landscape?view=gaps&community=immunox"],
      ["Connections", false, "/orbit/landscape?view=connections&community=immunox"],
    ]);
    expect(buildLandscape(awards()).overline).toBe("Landscape · All communities");
    for (const facts of [community(), themes(), awards(), gaps(), connections()]) expect(buildLandscape(facts).body.view).toBe(facts.view);
  });
});

describe("the map of everyone", () => {
  it("hands the screen what the map is drawn from, under a headline of its own", () => {
    const page = buildLandscape(connections({ community: { label: "ImmunoX", slug: "immunox" } }));
    expect(page.overline).toBe("Landscape · ImmunoX");
    expect(page.headline).toBe("Who works with whom.");
    expect(page.tabs.find((t) => t.current)).toMatchObject({ view: "connections", word: "Connections" });
    // The same objects, untouched: the rules that read them are Atlas's, and run in the browser.
    expect(page.body).toEqual({ view: "connections", pack: PACK, map: MAP, empty: null });
  });

  it("says in one sentence why there is no map, where there is none", () => {
    const empty = (over: Partial<ConnectionsFacts>) => buildConnections(connections(over));
    expect(empty({ state: "off", pack: null, map: null })).toEqual({ view: "connections", pack: null, map: null, empty: CONNECTIONS_EMPTY.off });
    expect(empty({ state: "unavailable", pack: null, map: null }).empty).toBe(CONNECTIONS_EMPTY.unavailable);
    // Read, and holding nobody: there is nothing to draw, which is not the same as not being able to read it.
    expect(empty({ pack: { ...PACK, people: [] } }).empty).toBe(CONNECTIONS_EMPTY.nobody);
    // "Ready" with nothing to draw from is treated as not read.
    expect(empty({ pack: null }).empty).toBe(CONNECTIONS_EMPTY.unavailable);
    expect(CONNECTIONS_EMPTY.unavailable).toContain("could not be read");
    expect(CONNECTIONS_EMPTY.off).toContain("not switched on");
  });
});

describe("a ring that is carried", () => {
  it("draws the same picture as the one it was made from, without the paper ids", () => {
    const full = buildRing(fixturePublications("maya"), person("maya").id);
    const small = compactRing(full);
    const back = expandRing(small);
    expect(small.dashes.length).toBe(full.dashes.length * 6);
    expect(JSON.stringify(small)).not.toContain("fixture-maya");
    expect(back.dashes.length).toBe(full.dashes.length);
    back.dashes.forEach((d, i) => {
      const was = full.dashes[i]!;
      expect([d.sector, d.year, d.led]).toEqual([was.sector, was.year, was.led]);
      expect(Math.abs(d.angle - was.angle)).toBeLessThan(0.0001);
      expect(Math.abs(d.radius - was.radius)).toBeLessThan(0.0001);
      expect(Math.abs(d.half - was.half)).toBeLessThan(0.0001);
    });
    expect([back.counts, back.sectors, back.seed, back.firstYear, back.lastYear, back.drawable]).toEqual([full.counts, full.sectors, full.seed, full.firstYear, full.lastYear, full.drawable]);
  });

  it("carries a sample of the dashes of a ring with very many papers, and keeps the counts", () => {
    const full = buildRing(fixturePublications("omar"), person("omar").id);
    const small = compactRing(full, { maxDashes: 40 });
    expect(full.dashes.length).toBeGreaterThan(40);
    expect(small.dashes.length).toBe(40 * 6);
    expect([small.counts, small.sectors]).toEqual([full.counts, full.sectors]);
    // Every part of the ring still has dashes in it.
    expect(new Set(expandRing(small).dashes.map((d) => d.sector))).toEqual(new Set(full.dashes.map((d) => d.sector)));
    // A ring under the limit is carried whole.
    expect(compactRing(full, { maxDashes: SMALL_RING_DASHES }).dashes.length).toBe(full.dashes.length * 6);
  });

  it("names its themes without the catch-all part", () => {
    expect(namedThemes(ringOf("omar")).map((s) => [s.name, s.papers])).toEqual([["Pediatric diabetes", 36], ["Risk prediction", 29], ["Longitudinal cohorts", 19], ["Prevention", 12]]);
    expect(namedThemes(ringOf("omar")).some((s) => s.other)).toBe(false);
  });
});

describe("placing things on a line", () => {
  it("gives each item the first row where it does not overlap", () => {
    expect(packLanes([0, 0.5, 1], 0.3)).toEqual([0, 0, 0]);
    expect(packLanes([0, 0, 0], 0.3)).toEqual([0, 1, 2]);
    // The second overlaps the first; the third fits back on the first row.
    expect(packLanes([0, 0.2, 0.6], 0.3)).toEqual([0, 1, 0]);
    expect(packLanes([], 0.3)).toEqual([]);
  });

  it("marks round years, a handful of them", () => {
    expect(yearTicks(2006, 2019)).toEqual([2010, 2015]);
    expect(yearTicks(2015, 2024)).toEqual([2016, 2018, 2020, 2022, 2024]);
    expect(yearTicks(1975, 2025)).toEqual([1980, 1990, 2000, 2010, 2020]);
    expect(yearTicks(2020, 2020)).toEqual([2020]);
  });
});

describe("the community", () => {
  it("places each person by the year of their first verified paper, earliest first", () => {
    const view = buildCommunity(community());
    expect(view.empty).toBeNull();
    expect(view.placed.map((p) => [p.name, p.firstYear, p.line])).toEqual([
      ["Omar Bell", 2006, "since 2006 · Pediatric diabetes"],
      ["Inés Duarte", 2010, "since 2010 · Cell therapy"],
      ["Maya Chen", 2010, "since 2010 · T cell regulation"],
      ["Eli Navarro", 2013, "since 2013 · Islet repair"],
      ["Sana Ellis", 2016, "since 2016 · Tissue immunity"],
      ["Theo Shah", 2019, "since 2019 · Beta cell stress"],
    ]);
    expect(view.placed[0]!.x).toBe(0);
    expect(view.placed[view.placed.length - 1]!.x).toBe(1);
    for (let i = 1; i < view.placed.length; i++) expect(view.placed[i]!.x).toBeGreaterThanOrEqual(view.placed[i - 1]!.x);
    expect(view.ticks.map((t) => t.year)).toEqual([2010, 2015]);
    expect(view.placed.every((p) => p.ring != null && p.href === `/orbit/people/${p.id}`)).toBe(true);
  });

  it("puts no two rings in the same place, on a wide screen or a narrower one", () => {
    const view = buildCommunity(community());
    for (const [lane, share] of [["lane", 0.34], ["laneWide", 0.23]] as const) {
      const byLane = new Map<number, number[]>();
      for (const p of view.placed) byLane.set(p[lane], [...(byLane.get(p[lane]) ?? []), p.x * (1 - share)]);
      for (const starts of Array.from(byLane.values())) for (let i = 1; i < starts.length; i++) expect(starts[i]! - starts[i - 1]!).toBeGreaterThanOrEqual(share);
    }
    expect(view.lanes).toBe(Math.max(...view.placed.map((p) => p.lane)) + 1);
    expect(view.lanesWide).toBe(Math.max(...view.placed.map((p) => p.laneWide)) + 1);
    expect(view.lanesWide).toBeLessThanOrEqual(view.lanes);
  });

  it("says each picture in a sentence", () => {
    const theo = buildCommunity(community()).placed.find((p) => p.name === "Theo Shah")!;
    expect(theo.label).toBe("Theo Shah, first paper on record 2019. Beta cell stress, 10 papers; Spatial imaging, 7 papers; Type 1 diabetes, 4 papers; Tissue injury, 3 papers.");
  });

  it("has a table with the same facts: first year, papers and themes for everyone", () => {
    const view = buildCommunity(community());
    expect(view.table.map((r) => r.name)).toEqual(view.placed.map((p) => p.name));
    expect(view.table[0]).toEqual({ id: person("omar").id, name: "Omar Bell", href: `/orbit/people/${person("omar").id}`, firstYear: "2006", papers: "96 verified papers", themes: "Pediatric diabetes (36), Risk prediction (29), Longitudinal cohorts (19), Prevention (12)" });
    for (const p of view.placed) {
      const row = view.table.find((r) => r.id === p.id)!;
      expect(row.firstYear).toBe(String(p.firstYear));
      for (const s of namedThemes(p.ring!)) expect(row.themes).toContain(`${s.name} (${s.papers})`);
    }
  });

  it("keeps someone with too few papers on the line without a ring, and says why", () => {
    const few = ring(2021, [["Tissue injury", RING_MIN_PAPERS - 3]]);
    expect(few.drawable).toBe(false);
    const view = buildCommunity(community({ people: [{ id: "a", name: "Theo Shah" }], rings: new Map([["a", few]]) }));
    expect(view.placed.map((p) => [p.firstYear, p.ring, p.line, p.x])).toEqual([[2021, null, "since 2021", 0.5]]);
    expect(view.placed[0]!.label).toBe("Theo Shah, first paper on record 2021. Too few papers are indexed to draw a ring.");
    expect(view.table[0]).toMatchObject({ firstYear: "2021", papers: `${RING_MIN_PAPERS - 3} verified papers`, themes: `Fewer than ${RING_MIN_PAPERS} indexed papers, so no themes are drawn` });
  });

  it("lists a person it cannot place in the table, and says how many there are", () => {
    const none = compactRing(buildRing([], "b"));
    const view = buildCommunity(community({ people: [{ id: "a", name: "Maya Chen" }, { id: "b", name: "Eli Navarro" }, { id: "c", name: "Sana Ellis" }], rings: new Map<string, SmallRing | null>([["a", ringOf("maya")], ["b", none], ["c", null]]) }));
    expect(view.placed.map((p) => p.name)).toEqual(["Maya Chen"]);
    expect(view.table.map((r) => [r.name, r.firstYear, r.papers])).toEqual([["Maya Chen", "2010", "86 verified papers"], ["Eli Navarro", "No verified papers on file", "None"], ["Sana Ellis", "Could not be read", "Could not be read"]]);
    expect(view.notes).toEqual([
      "1 person’s papers could not be read. They are in the table and not in the picture.",
      "1 person has no dated, verified paper on file. They are in the table and not in the picture.",
      "Themes are from PubMed subject headings. The rings are read from the papers once a day.",
    ]);
  });

  it("says who was not read this time, apart from who could not be read", () => {
    const view = buildCommunity(community({ people: [{ id: "a", name: "Maya Chen" }, { id: "b", name: "Eli Navarro" }, { id: "c", name: "Sana Ellis" }], rings: new Map<string, SmallRing | null>([["a", ringOf("maya")], ["b", null]]) }));
    expect(view.placed.map((p) => p.name)).toEqual(["Maya Chen"]);
    expect(view.table.map((r) => [r.name, r.firstYear, r.papers])).toEqual([["Maya Chen", "2010", "86 verified papers"], ["Eli Navarro", "Could not be read", "Could not be read"], ["Sana Ellis", "Not read this time", "Not read this time"]]);
    expect(view.notes.slice(0, 2)).toEqual([
      "1 person’s papers were not read this time, to keep the page quick. Open this view again, or choose a community, to see them.",
      "1 person’s papers could not be read. They are in the table and not in the picture.",
    ]);
  });

  it("says a ring with many papers shows a sample", () => {
    expect(buildCommunity(community()).caption).toBe(`Each ring is a person, placed by the year of their first verified paper on record. It is a small copy of the ring on the person’s page, with a part for each theme. Past ${SMALL_RING_DASHES} papers it draws a sample of them, and the table has the counts.`);
  });

  it("asks for a community when there are too many people to draw", () => {
    const many = Array.from({ length: MAX_RINGS + 1 }, (_, i) => ({ id: `p-${i}`, name: `Person ${i}` }));
    const view = buildCommunity(community({ people: many, rings: null }));
    expect(view.empty).toBe(`There are ${MAX_RINGS + 1} people on file. Choose a community to see its rings. Drawing more than ${MAX_RINGS} at once would mean reading every paper on file.`);
    expect([view.placed, view.table]).toEqual([[], []]);
  });

  it("says nobody is on file, or that the directory could not be read, and not one for the other", () => {
    expect(buildCommunity(community({ people: [] })).empty).toBe("Nobody is on file yet.");
    expect(buildCommunity(community({ people: [], community: { label: "ImmunoX", slug: "immunox" } })).empty).toBe("Nobody is on file in ImmunoX.");
    expect(buildCommunity(community({ people: null })).empty).toBe("The directory could not be read, so there is nobody to place.");
  });
});

describe("themes in sight", () => {
  it("counts months from a day, across the end of a year", () => {
    expect(monthsFrom("2026-11-15", 4)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(monthsFrom("2027-01-01", THEME_MONTHS)).toEqual(["2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06"]);
  });

  it("sets the themes of everyone in range against the month of the sponsor date", () => {
    const view = buildThemes(themes());
    expect(view.empty).toBeNull();
    expect(view.months.map((m) => m.word)).toEqual(["Jan", "Feb", "Mar", "Apr", "May", "Jun"]);
    for (const row of view.rows) expect(row.cells.length).toBe(THEME_MONTHS);
    const cell = (theme: string, month: number) => view.rows.find((r) => r.theme === theme)!.cells[month]!.map((n) => [n.title, n.who]);
    expect(cell("Pediatric diabetes", 0)).toEqual([["Predicting diabetes onset in children", "Omar Bell"]]);
    expect(cell("Cell therapy", 3)).toEqual([["Cell therapy for refractory autoimmunity", "Inés Duarte"]]);
    expect(cell("Beta cell stress", 0)).toEqual([["Islet repair after autoimmune injury", "Eli Navarro and Theo Shah"]]);
    expect(cell("Cell therapy", 0)).toEqual([]);
  });

  it("says plainly that the theme a match rests on is not recorded", () => {
    expect(buildThemes(themes()).caption).toContain("Prospera does not record which theme a match rests on, so every theme of a person in range is listed.");
  });

  it("puts the themes with the most opportunities first", () => {
    const view = buildThemes(themes());
    const breadth = view.rows.map((r) => new Set(r.cells.flat().map((n) => n.id)).size);
    for (let i = 1; i < breadth.length; i++) expect(breadth[i]!).toBeLessThanOrEqual(breadth[i - 1]!);
    expect(breadth[0]).toBe(5);
  });

  it("links each opportunity, keeping the community", () => {
    const view = buildThemes(themes({ community: { label: "ImmunoX", slug: "immunox" } }));
    for (const n of view.rows.flatMap((r) => r.cells.flat())) expect(n.href).toBe(`/orbit/opportunities/${n.id}?community=immunox`);
  });

  const notice = (due: string | null, title = "A notice") => ({ title, due, bucket: "open" as const });
  const base = (over: Partial<ThemesFacts>): ThemesFacts => ({ view: "themes", today: TODAY, community: null, matching: "ready", pairs: [{ opportunityId: "n-1", personId: "a" }], noticeOf: () => notice("2027-01-20"), nameOf: () => "Maya Chen", rings: new Map([["a", ringOf("maya")]]), ...over });

  it("leaves out a notice with no sponsor date, or one past the months shown, and says how many", () => {
    const view = buildThemes(
      base({
        pairs: [{ opportunityId: "n-1", personId: "a" }, { opportunityId: "n-2", personId: "a" }, { opportunityId: "n-3", personId: "a" }],
        noticeOf: (id) => (id === "n-1" ? notice("2027-01-20", "Soon") : id === "n-2" ? notice(null, "Undated") : notice("2027-11-02", "Later")),
      }),
    );
    expect(view.rows.flatMap((r) => r.cells.flat().map((n) => n.title)).every((t) => t === "Soon")).toBe(true);
    expect(view.notes).toEqual(["1 opportunity is due after Jun 2027, and is not shown.", "1 opportunity with someone in range has no sponsor date published, and is not shown."]);
  });

  it("names the year when the months cross one", () => {
    const view = buildThemes(base({ noticeOf: () => notice("2026-12-28") }));
    expect(view.months.map((m) => m.word)).toEqual(["Dec 2026", "Jan 2027", "Feb 2027", "Mar 2027", "Apr 2027", "May 2027"]);
  });

  it("leaves out a notice that is closed or a forecast", () => {
    expect(buildThemes(base({ noticeOf: () => ({ title: "Closed", due: "2027-01-20", bucket: "closed" as never }) })).empty).toBe("Nobody is in range for an opportunity with a sponsor date ahead.");
  });

  it("says who has too few papers for themes, or could not be read", () => {
    const few = ring(2021, [["Tissue injury", 4]]);
    const view = buildThemes(base({ pairs: [{ opportunityId: "n-1", personId: "a" }, { opportunityId: "n-1", personId: "b" }, { opportunityId: "n-1", personId: "c" }], rings: new Map<string, SmallRing | null>([["a", ringOf("maya")], ["b", few], ["c", null]]) }));
    expect(view.notes).toEqual(["1 person in range has too few indexed papers for themes, so is not in this table.", "1 person’s papers could not be read."]);
    expect(buildThemes(base({ rings: new Map([["a", few]]) })).empty).toBe("Nobody in range has enough indexed papers for themes yet.");
  });

  it("says whose papers were not read this time, and does not call that too few papers", () => {
    const view = buildThemes(base({ pairs: [{ opportunityId: "n-1", personId: "a" }, { opportunityId: "n-1", personId: "b" }], rings: new Map([["a", ringOf("maya")]]) }));
    expect(view.notes).toEqual(["1 person’s papers were not read this time, to keep the page quick. Open this view again to see their themes."]);
    expect(buildThemes(base({ rings: new Map() })).empty).toBe("The papers of the people in range were not read this time. Open this view again.");
  });

  it("says matching is not set up, or could not be read, and does not call that nobody", () => {
    expect(buildThemes(base({ matching: "not_set_up" })).empty).toBe("Matching is not set up for this team, so nobody is in range for anything.");
    expect(buildThemes(base({ matching: "unavailable" })).empty).toBe("The assessments could not be read, so nothing can be shown here.");
    expect(buildThemes(base({ pairs: [] })).empty).toBe("Nobody is in range for an open opportunity.");
    expect(buildThemes(base({ pairs: [], community: { label: "ImmunoX", slug: "immunox" } })).empty).toBe("Nobody in ImmunoX is in range for an open opportunity.");
  });

  it("names two people, and counts the rest", () => {
    const view = buildThemes(base({ pairs: ["a", "b", "c"].map((personId) => ({ opportunityId: "n-1", personId })), nameOf: (id) => ({ a: "Maya Chen", b: "Eli Navarro", c: "Sana Ellis" })[id], rings: new Map(["a", "b", "c"].map((id) => [id, ring(2010, [["Islet biology", 12]], id)])) }));
    expect(view.rows.map((r) => [r.theme, r.cells[0]!.map((n) => n.who)])).toEqual([["Islet biology", ["Eli Navarro and 2 more"]]]);
  });
});

describe("award years", () => {
  it("lists everyone by the last year on record, longest ago first", () => {
    const view = buildAwards(awards());
    expect(view.years).toEqual([2024, 2025, 2026, 2027, 2028]);
    expect(view.years.length).toBe(AWARD_YEARS);
    expect(view.rows.map((r) => [r.name, r.word, r.column])).toEqual([["Eli Navarro", "2026", 2], ["Omar Bell", "2026", 2], ["Maya Chen", "2027", 3], ["Theo Shah", "2027", 3], ["Inés Duarte", "2028", 4], ["Sana Ellis", "2028", 4]]);
  });

  it("says the year is the last on record, and not when funding ends", () => {
    expect(buildAwards(awards()).caption).toBe("The last year each person’s most recent award shows on record. It does not say when funding ends.");
  });

  it("says none on record in words, and that it is not the same as no funding", () => {
    const view = buildAwards(awards({ people: [{ id: "a", name: "Maya Chen", lastFundedYear: null }, { id: "b", name: "Eli Navarro", lastFundedYear: 2019 }, { id: "c", name: "Sana Ellis", lastFundedYear: 2026 }] }));
    expect(view.years).toEqual([2022, 2023, 2024, 2025, 2026]);
    expect(view.rows.map((r) => [r.name, r.word, r.column])).toEqual([["Eli Navarro", "2019", -1], ["Sana Ellis", "2026", 4], ["Maya Chen", "None on record", null]]);
    expect(view.notes).toEqual(["1 person has no award on record. That is not the same as no funding: the record comes from NIH RePORTER, so awards from other funders are not in it."]);
  });

  it("does not call a person outside Atlas, or not loaded there, someone with no award", () => {
    const view = buildAwards(awards({ people: [{ id: "a", name: "Maya Chen", lastFundedYear: null, awardsWord: "Not in Atlas yet" }, { id: "b", name: "Eli Navarro", lastFundedYear: null, awardsWord: "None on record" }, { id: "c", name: "Sana Ellis", lastFundedYear: 2026, awardsWord: "None on record" }] }));
    expect(view.rows.map((r) => [r.name, r.word])).toEqual([["Sana Ellis", "2026"], ["Eli Navarro", "None on record"], ["Maya Chen", "Not in Atlas yet"]]);
    expect(view.notes[0]).toBe("1 person has no award record to read, so their year is not known.");
    expect(view.notes[1]).toContain("1 person has no award on record.");
  });

  it("says nobody is on file, or that the directory could not be read", () => {
    expect(buildAwards(awards({ people: [] })).empty).toBe("Nobody is on file yet.");
    expect(buildAwards(awards({ people: null })).empty).toBe("The directory could not be read, so no award years can be shown.");
  });
});

describe("gaps", () => {
  it("lists the people with no message on record, most open opportunities first", () => {
    const view = buildGaps(gaps());
    expect(view.people.heading).toBe("Nobody has written to them yet");
    expect(view.people.rows.map((r) => [r.name, r.open, r.href])).toEqual([
      ["Eli Navarro", "2 opportunities open for them", `/orbit/people/${person("eli").id}`],
      ["Inés Duarte", "1 opportunity open for them", `/orbit/people/${person("ines").id}`],
    ]);
    expect(view.people.note).toBe("On record means a message sent from Prospera, or an answer someone logged. A message sent from your own mail and never logged is not known here.");
  });

  it("does not count someone who is only on a shortlist as written to", () => {
    // Maya is shortlisted on one notice and has been asked on another: she is not a gap. Eli has been shortlisted nowhere and asked nowhere.
    const facts = gaps();
    expect(facts.written!.has(person("maya").id)).toBe(true);
    expect(facts.written!.has(person("eli").id)).toBe(false);
  });

  it("changes the heading when nobody at all has been written to", () => {
    const view = buildGaps(gaps({ written: new Set() }));
    expect(view.people.heading).toBe("Nobody has been written to yet");
    expect(view.people.rows.length).toBe(FIXTURE_PEOPLE.length);
  });

  it("says everyone has been written to, when they have", () => {
    const view = buildGaps(gaps({ written: new Set(FIXTURE_PEOPLE.map((p) => p.id)), community: { label: "ImmunoX", slug: "immunox" } }));
    expect([view.people.rows, view.people.empty, view.people.note]).toEqual([[], "Everyone in ImmunoX has a message from this office on record.", null]);
  });

  it("lists nobody when the messages could not be read, and says so", () => {
    const view = buildGaps(gaps({ written: null }));
    expect([view.people.rows, view.people.empty]).toEqual([[], "The messages on record could not be read, so nobody is listed."]);
    expect(buildGaps(gaps({ people: null })).people.empty).toBe("The directory could not be read.");
  });

  it("does not count open opportunities where matching is not ready", () => {
    expect(buildGaps(gaps({ matching: "unavailable" })).people.rows.map((r) => r.open)).toEqual(["Not counted", "Not counted"]);
    expect(buildGaps(gaps({ openFor: new Map() })).people.rows.map((r) => r.open)).toEqual(["None in range", "None in range"]);
  });

  it("lists the watched opportunities that were assessed with nobody in range, and gives no made-up reason", () => {
    const view = buildGaps(gaps());
    expect(view.notices.rows).toEqual([{ id: "n-1", title: "Beta cell stress and resilience", href: "/orbit/opportunities/n-1", why: "Assessed. Nobody came out in range.", date: "Sponsor date Apr 26" }]);
    expect(view.notices.notes).toEqual(["Drawn from the 3 opportunities this team is watching.", "1 watched opportunity has not been assessed yet. That is not the same as nobody in range."]);
    expect(view.notices.allHref).toBe("/orbit/opportunities?view=unmatched");
    expect(buildGaps(gaps({ community: { label: "ImmunoX", slug: "immunox" } })).notices.rows[0]!.why).toBe("Assessed. Nobody in ImmunoX came out in range.");
  });

  it("never lists an opportunity that has not been assessed as having nobody in range", () => {
    const view = buildGaps(gaps({ watched: { total: 2, nobody: [], unassessed: 2, unknown: 0 } }));
    expect(view.notices.rows).toEqual([]);
    expect(view.notices.empty).toBe("Every assessed opportunity this team is watching has someone in range.");
    expect(view.notices.notes).toContain("2 watched opportunities have not been assessed yet. That is not the same as nobody in range.");
  });

  it("says what it is drawn from when nothing is watched, and when it could not be read", () => {
    expect(buildGaps(gaps({ watched: { total: 0, nobody: [], unassessed: 0, unknown: 0 } })).notices.empty).toBe("This list is drawn from the opportunities this team is watching, and nothing is watched yet.");
    expect(buildGaps(gaps({ watched: null })).notices.empty).toBe("The watched opportunities could not be read.");
    expect(buildGaps(gaps({ matching: "not_set_up" })).notices.empty).toBe("Matching is not set up for this team, so nobody is in range for anything.");
    expect(buildGaps(gaps({ watched: { total: 4, nobody: [], unassessed: 0, unknown: 4 } })).notices.notes).toContain("For 4 watched opportunities, who is in range could not be read.");
  });
});

describe("what Landscape never shows", () => {
  it("is a score, a percentage or a probability", () => {
    for (const facts of [community(), themes(), awards(), gaps()]) {
      const page = buildLandscape(facts);
      const said = JSON.stringify(page, (key, value) => (key === "ring" || key === "href" || key === "id" ? undefined : value));
      expect(said, facts.view).not.toMatch(/\d\s?%|\bscore\b|probab/i);
    }
  });
});
