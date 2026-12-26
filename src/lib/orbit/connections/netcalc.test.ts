import { describe, expect, it } from "vitest";
import type { InputAward, InputPair, InputPerson, NetInput, Tie } from "@/lib/orbit/connections/model";
import { CENTRE, RECENT, RINGS, backbone, bridging, discRadius, egoLayout, evidence, groups, key, linksBetween, louvain, mapLayout, median, quantile, wholeAt } from "@/lib/orbit/connections/netcalc";

// Everything here is invented: the people, the papers, the awards and the trials. The repository is public.
const NAMES = ["Maya Chen", "Eli Navarro", "Sana Ellis", "Omar Bell", "Inés Duarte", "Theo Shah", "Ada Lindqvist", "Jonah Reyes", "Priya Anand", "Tomas Okoro", "Lena Brandt", "Wei Zhao"];

const person = (i: number, over: Partial<InputPerson> = {}): InputPerson => ({ id: `p${i}`, name: NAMES[i] ?? `Person ${i}`, investigatorId: null, role: null, papers: [], nihProfile: null, awards: [], trials: [], subjects: [], methods: [], ...over });

const crowd = (n: number): InputPerson[] => Array.from({ length: n }, (_, i) => person(i));

let nextPmid = 90000001;
/** One invented paper, added to each of its loaded authors. who: [place, led]. */
function paper(people: InputPerson[], year: number | null, authors: number | null, who: Array<[number, boolean]>, pmid = String(nextPmid++)): string {
  for (const [i, led] of who) people[i].papers.push({ pmid, year, authors, led, title: `Invented paper ${pmid}`, with: who.filter(([j]) => j !== i).map(([j]) => people[j].id) });
  return pmid;
}
/** `count` papers two people led together in the results year: a connection of weight `count`. */
const joint = (people: InputPerson[], a: number, b: number, count = 1, year = 2026) => {
  for (let k = 0; k < count; k++) paper(people, year, 2, [[a, true], [b, true]]);
};
const award = (core: string, years: number[], over: Partial<InputAward> = {}): InputAward => ({ cores: [core], fiscalYears: years, yearsText: null, lastYear: years.length ? Math.max(...years) : null, lead: true, title: `Invented award ${core}`, ...over });
const net = (people: InputPerson[], pairs: InputPair[] = [], resultsYear: number | null = 2026): NetInput => ({ resultsYear, people, pairs });
const tieOf = (E: { ties: Map<string, Tie> }, a: number, b: number) => E.ties.get(key(a, b));

describe("the small pieces", () => {
  it("takes the median and a quantile the way Atlas does", () => {
    expect(median([])).toBe(0);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(quantile([], 0.5)).toBe(0);
    expect(quantile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(quantile([1, 2, 3, 4, 5], 0.9)).toBe(5);
    expect(quantile([1, 2, 3, 4, 5], 0)).toBe(1);
  });

  it("keys a pair with the lower place first", () => {
    expect(key(3, 12)).toBe("3|12");
    expect(key(12, 3)).toBe("3|12");
  });

  it("knows a centre, training or resource grant from a research project", () => {
    expect(CENTRE.test("P30ZZ000001")).toBe(true);
    expect(CENTRE.test("T32ZZ000002")).toBe(true);
    expect(CENTRE.test("UL1ZZ000003")).toBe(true);
    expect(CENTRE.test("R01ZZ000004")).toBe(false);
    expect(CENTRE.test("U01ZZ000005")).toBe(false);
    expect(RECENT).toBe(3);
    expect(RINGS).toEqual([1.2, 2.1, 3]);
  });
});

describe("evidence: what a paper weighs", () => {
  // Seven pairs with one paper each. The ages are 0 except one of 6, so the typical age falls back to 6 years; the
  // author counts have a median of 7, so 7 authors is typical.
  const people = crowd(8);
  paper(people, 2026, 2, [[0, true], [1, true]]); // the unit: led together, this year
  paper(people, 2026, 10, [[2, true], [3, true]]); // many authors, both led
  paper(people, 2026, 10, [[4, true], [5, false]]); // many authors, one led
  paper(people, 2026, 10, [[6, false], [7, false]]); // many authors, neither led
  paper(people, 2026, 4, [[0, false], [2, false]]); // few authors, neither led
  paper(people, 2020, 2, [[1, true], [3, true]]); // led together, six years ago
  paper(people, 2026, 7, [[4, false], [6, false]]); // the typical number of authors, neither led
  const E = evidence(net(people));
  const w = (a: number, b: number) => (tieOf(E, a, b) as Tie).w;

  it("takes its two yardsticks from the joint papers", () => {
    expect(E.now).toBe(2026);
    expect(E.half).toBe(6);
    expect(E.typical).toBe(7);
  });

  it("counts a paper the two led together this year as one, however many authors it has", () => {
    expect(w(0, 1)).toBe(1);
    expect(w(2, 3)).toBe(1);
  });

  it("counts a paper of the typical age as half, and a paper with the typical number of authors that neither led as half", () => {
    expect(w(1, 3)).toBeCloseTo(0.5, 12);
    expect(w(4, 6)).toBeCloseTo(0.5, 12);
  });

  it("counts a paper for more when one of the two led it, and for more the fewer authors share it", () => {
    expect(w(4, 5)).toBeGreaterThan(w(6, 7));
    expect(w(4, 5)).toBeLessThan(w(2, 3));
    expect(w(0, 2)).toBeGreaterThan(w(6, 7));
    expect(w(6, 7)).toBeCloseTo(1 / (1 + 8 / 5), 12);
    expect(w(4, 5)).toBeCloseTo(Math.sqrt(1 / (1 + 8 / 5)), 12);
  });

  it("lists connections heaviest first, then by place, and each person's the same way", () => {
    expect(E.list.map((t) => key(t.a, t.b))).toEqual(["0|1", "2|3", "0|2", "4|5", "1|3", "4|6", "6|7"]);
    expect(E.adj[4].map((t) => key(t.a, t.b))).toEqual(["4|5", "4|6"]);
    expect(E.adj[0].map((t) => E.other(t, 0))).toEqual([1, 2]);
    expect(E.n).toBe(8);
  });

  it("sets line width from where a weight falls among all of them: the heaviest tenth, the upper half, the rest", () => {
    const ws = E.list.map((t) => t.w).sort((x, y) => x - y);
    for (const t of E.list) expect(t.level).toBe(t.w >= quantile(ws, 0.9) ? 3 : t.w >= quantile(ws, 0.5) ? 2 : 1);
    expect(new Set(E.list.map((t) => t.level))).toEqual(new Set([1, 2, 3]));
  });
});

describe("evidence: what it says about a pair", () => {
  it("counts the years, what is recent, who led, and whether the collaboration is new", () => {
    const people = crowd(4);
    paper(people, 2024, 3, [[0, true], [1, true]]);
    paper(people, 2025, 3, [[0, true], [1, false]]);
    paper(people, 2025, 40, [[0, false], [1, false]]);
    paper(people, 2010, 5, [[2, false], [3, true]]);
    paper(people, 2025, 5, [[2, true], [3, true]]);
    paper(people, null, null, [[2, false], [3, false]]);
    const E = evidence(net(people));
    const a = tieOf(E, 0, 1) as Tie;
    expect([a.co, a.first, a.last, a.recent, a.led2, a.led1, a.isNew, a.kind]).toEqual([3, 2024, 2025, 3, 1, 1, true, "papers"]);
    expect(a.years).toEqual([[2024, 1], [2025, 2]]);
    const b = tieOf(E, 2, 3) as Tie;
    // A first paper in 2010 is not new; the paper with no year is counted and is in no year.
    expect([b.co, b.first, b.last, b.recent, b.led2, b.led1, b.isNew]).toEqual([3, 2010, 2025, 1, 1, 1, false]);
    expect(b.years).toEqual([[2010, 1], [2025, 1]]);
    // The papers themselves stay on the tie, newest first, for the server to list.
    expect((a.papers ?? []).map((p) => p.year)).toEqual([2025, 2025, 2024]);
    expect((a.papers ?? [])[2]).toMatchObject({ la: true, lb: true, n: 3 });
    expect((b.papers ?? []).map((p) => p.year)).toEqual([2025, 2010, 0]);
  });

  it("keeps Atlas's own count of papers together, and weighs the ones it cannot see as typical papers", () => {
    const people = crowd(4);
    joint(people, 0, 1, 2);
    const E = evidence(net(people, [{ a: "p0", b: "p1", co: 5, sim: 0, shared: [] }, { a: "p3", b: "p2", co: 3, sim: 0, shared: [] }, { a: "p0", b: "p2", co: 0, sim: 40, shared: [] }, { a: "p0", b: "nobody", co: 9, sim: 0, shared: [] }]));
    const seen = tieOf(E, 0, 1) as Tie;
    expect(seen.co).toBe(5);
    expect(seen.w).toBeCloseTo(2 + 3 * 0.25, 12);
    // A pair Atlas counts papers for, with none of them in the lists: still a connection, with no years to give.
    const unseen = tieOf(E, 2, 3) as Tie;
    expect([unseen.a, unseen.b, unseen.co, unseen.kind, unseen.first, unseen.isNew]).toEqual([2, 3, 3, "papers", 0, false]);
    expect(unseen.w).toBeCloseTo(0.75, 12);
    // No papers together, and someone who is not loaded: no connection.
    expect(tieOf(E, 0, 2)).toBeUndefined();
    expect(E.list).toHaveLength(2);
  });

  it("falls back to the latest paper year when the results have no date", () => {
    const people = crowd(2);
    paper(people, 2019, 2, [[0, true], [1, true]]);
    expect(evidence(net(people, [], null)).now).toBe(2019);
  });
});

describe("evidence: NIH awards", () => {
  const people = [
    person(0, { nihProfile: "confirmed", awards: [award("R01ZZ000001", [2022, 2023, 2024]), award("P30ZZ000002", [2020, 2021]), award("R01ZZ000003", [2015, 2016, 2017]), award("R01ZZ000005", [2020]), award("R01ZZ000006", [2024])] }),
    person(1, { nihProfile: "derived", awards: [award("R01ZZ000001", [2023, 2024, 2025]), award("U01ZZ000004", [2021, 2022])] }),
    person(2, { nihProfile: "confirmed", awards: [award("P30ZZ000002", [2021, 2022]), award("R01ZZ000003", [2020, 2021, 2022])] }),
    person(3, { nihProfile: "confirmed", awards: [award("U01ZZ000004", [2022, 2023], { lead: false })] }),
    person(4, { nihProfile: "none", awards: [award("R01ZZ000001", [2022, 2023, 2024])] }),
    person(5, { nihProfile: "confirmed", awards: [award("R01ZZ000005", [], { yearsText: "2019–2021", lastYear: 2021 })] }),
    person(6, { nihProfile: "confirmed", awards: [award("R01ZZ000006", [], { lastYear: 2024 })] }),
    person(7, { nihProfile: null, awards: [award("R01ZZ000001", [2023])] }),
  ];
  const E = evidence(net(people));

  it("joins two people who both lead the same project in the same year", () => {
    const t = tieOf(E, 0, 1) as Tie;
    expect(t.kind).toBe("award");
    expect(t.co).toBe(0);
    expect(t.awards).toEqual([{ core: "R01ZZ000001", title: "Invented award R01ZZ000001", first: 2023, last: 2024, kind: "pi", open: true }]);
    // It counts like a paper the two led together in its last shared year: two years old, against a typical age of six.
    expect(t.w).toBeCloseTo(Math.pow(0.5, 2 / 6), 12);
  });

  it("never lets a centre grant make a connection: it is listed for context", () => {
    expect(tieOf(E, 0, 2)).toBeUndefined();
    expect(E.context.get(key(0, 2))).toEqual([{ core: "P30ZZ000002", title: "Invented award P30ZZ000002", first: 2021, last: 2021, kind: "centre", open: false }]);
  });

  it("does not join people who held the same award at different times", () => {
    // R01ZZ000003: one held it 2015 to 2017, the other 2020 to 2022. Only the centre grant is on record between them.
    expect(E.context.get(key(0, 2))).toHaveLength(1);
  });

  it("lists a project only one of them leads as context", () => {
    expect(tieOf(E, 1, 3)).toBeUndefined();
    expect(E.context.get(key(1, 3))).toEqual([{ core: "U01ZZ000004", title: "Invented award U01ZZ000004", first: 2022, last: 2022, kind: "programme", open: true }]);
  });

  it("joins nobody through the awards of someone with no NIH profile, or whose awards are not loaded", () => {
    expect(E.adj[4]).toEqual([]);
    expect(E.adj[7]).toEqual([]);
  });

  it("reads the years from Atlas's text, then the last funded year, where there is no yearly record", () => {
    expect((tieOf(E, 0, 5) as Tie).awards[0]).toMatchObject({ core: "R01ZZ000005", first: 2020, last: 2020 });
    expect((tieOf(E, 0, 6) as Tie).awards[0]).toMatchObject({ core: "R01ZZ000006", first: 2024, last: 2024 });
  });

  it("carries a pair's context awards on its connection too", () => {
    const both = [person(0, { nihProfile: "confirmed", awards: [award("R01ZZ000001", [2024]), award("T32ZZ000009", [2024])] }), person(1, { nihProfile: "confirmed", awards: [award("R01ZZ000001", [2024]), award("T32ZZ000009", [2024])] })];
    const t = tieOf(evidence(net(both)), 0, 1) as Tie;
    expect(t.awards.map((a) => a.core)).toEqual(["R01ZZ000001"]);
    expect(t.context.map((a) => [a.core, a.kind])).toEqual([["T32ZZ000009", "centre"]]);
  });
});

describe("evidence: clinical trials", () => {
  it("joins two people named on the same accepted trial", () => {
    const people = [person(0, { trials: [{ nct: "NCT90000001", title: "An invented trial", start: "2021-03-01" }] }), person(1, { trials: [{ nct: "NCT90000002", title: null, start: null }] }), person(2, { trials: [{ nct: "NCT90000001", title: "The same invented trial, as listed for another person", start: "2021-04" }] })];
    const E = evidence(net(people));
    const t = tieOf(E, 0, 2) as Tie;
    expect(t.kind).toBe("trial");
    expect(t.trials).toEqual([{ nct: "NCT90000001", title: "An invented trial", year: 2021 }]);
    expect(E.list).toHaveLength(1);
  });

  it("calls a connection by its papers first, then an NIH project, then a trial", () => {
    const people = [
      person(0, { nihProfile: "confirmed", awards: [award("R01ZZ000001", [2024])], trials: [{ nct: "NCT90000001", title: "An invented trial", start: "2022" }] }),
      person(1, { nihProfile: "confirmed", awards: [award("R01ZZ000001", [2024])], trials: [{ nct: "NCT90000001", title: "An invented trial", start: "2022" }] }),
    ];
    expect((tieOf(evidence(net(people)), 0, 1) as Tie).kind).toBe("award");
    joint(people, 0, 1);
    const t = tieOf(evidence(net(people)), 0, 1) as Tie;
    expect([t.kind, t.co, t.awards.length, t.trials.length]).toEqual(["papers", 1, 1, 1]);
  });
});

describe("louvain", () => {
  const edges: Array<[number, number, number]> = [];
  for (const group of [[0, 1, 2, 3], [4, 5, 6, 7]]) for (const a of group) for (const b of group) if (a < b) edges.push([a, b, 2]);
  edges.push([3, 4, 0.5]);

  it("finds the sets of people who work with each other more than with everyone else", () => {
    const of = louvain(8, edges);
    expect(new Set(of.slice(0, 4)).size).toBe(1);
    expect(new Set(of.slice(4)).size).toBe(1);
    expect(of[0]).not.toBe(of[4]);
  });

  it("gives the same answer on every run", () => {
    expect(louvain(8, edges)).toEqual(louvain(8, edges));
    expect(louvain(8, edges.slice())).toEqual(louvain(8, edges));
  });

  it("leaves everyone alone where nothing joins anyone", () => {
    expect(louvain(3, [])).toEqual([0, 1, 2]);
    expect(louvain(3, [[0, 0, 4], [1, 2, 0]])).toEqual([0, 1, 2]);
  });
});

/** Two groups of four who all publish with each other, joined by one lighter connection. */
function twoGroups(extra = 0): InputPerson[] {
  const people = crowd(8 + extra);
  for (const group of [[0, 1, 2, 3], [4, 5, 6, 7]]) for (const a of group) for (const b of group) if (a < b) joint(people, a, b, 2);
  joint(people, 3, 4, 1);
  return people;
}

describe("groups", () => {
  it("numbers the groups largest first, and orders each group's people by how much they work with others", () => {
    const people = twoGroups(1);
    for (const a of [0, 1, 2, 3]) joint(people, a, 8, 2);
    const input = net(people);
    const E = evidence(input);
    const S = groups(input, E);
    expect(S.G.map((g) => g.n)).toEqual([5, 4]);
    expect(S.of).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 0]);
    // The person who links to the other group works with one more person than the rest of their group.
    expect(S.G[0].members[0]).toBe(3);
    expect(S.G[1].members[0]).toBe(4);
    expect(S.G[0].hubs).toHaveLength(3);
    expect(S.deg[3]).toBe(5);
    expect(S.strength[3]).toBeCloseTo(9, 12);
    expect(S.G.map((g) => [g.inside, g.papers])).toEqual([[10, 20], [6, 12]]);
  });

  it("says what joins two groups and who carries it", () => {
    const people = twoGroups();
    joint(people, 3, 5, 1);
    const input = net(people);
    const E = evidence(input);
    const S = groups(input, E);
    expect(S.links).toHaveLength(1);
    expect(S.links[0]).toMatchObject({ a: 0, b: 1, papers: 2, recent: 2, top: 3 });
    expect(S.links[0].ties.map((t) => key(t.a, t.b))).toEqual(["3|4", "3|5"]);
    expect(S.between.get("0|1")).toBe(S.links[0]);
    expect(S.bridge[3].lead).toEqual([{ with: S.of[4], share: 1, papers: 2 }]);
    expect(Array.from(S.bridge[4].reach)).toEqual([S.of[3]]);
    // Nobody reaches two other groups here.
    expect(S.bridges).toEqual([]);
    expect(S.fresh).toHaveLength(E.list.length);
  });

  it("folds a group of two into the group its people are most connected to", () => {
    const people = twoGroups(2);
    joint(people, 8, 9, 6); // two people who mostly publish with each other
    joint(people, 8, 0, 1); // one of them also with the first group
    const input = net(people);
    const E = evidence(input);
    expect(new Set(louvain(10, E.list.map((t): [number, number, number] => [t.a, t.b, t.w]))).size).toBe(3);
    const S = groups(input, E);
    expect(S.G).toHaveLength(2);
    expect(S.of[8]).toBe(S.of[0]);
    expect(S.of[9]).toBe(S.of[0]);
    expect(S.loose[8]).toBe(false);
  });

  it("puts someone with no connection beside the group whose subjects are closest to theirs, and marks them", () => {
    const people = twoGroups(3);
    const pairs: InputPair[] = [
      { a: "p8", b: "p4", co: 0, sim: 30, shared: [] },
      { a: "p5", b: "p8", co: 0, sim: 50, shared: [] },
      { a: "p8", b: "p0", co: 0, sim: 60, shared: [] },
      // p9 is as close to one group as to the other: the lower group number wins. p10 is close to nobody.
      { a: "p9", b: "p0", co: 0, sim: 20, shared: [] },
      { a: "p9", b: "p4", co: 0, sim: 20, shared: [] },
    ];
    const input = net(people, pairs);
    const S = groups(input, evidence(input));
    expect(S.of[8]).toBe(S.of[4]); // 80 across four people, against 60 across four
    expect(S.loose[8]).toBe(true);
    expect(S.of[9]).toBe(0);
    expect(S.of[10]).toBe(-1);
    expect(S.loose[10]).toBe(true);
    // They are counted in the group, placed last, and are never one of its hubs.
    const g = S.G[S.of[8]];
    expect(g.n).toBe(5);
    expect(g.members[g.members.length - 1]).toBe(8);
    expect(g.hubs).not.toContain(8);
  });

  it("places a pair joined to no group by their subjects, or nowhere", () => {
    const people = twoGroups(4);
    joint(people, 8, 9, 3);
    joint(people, 10, 11, 3);
    const input = net(people, [{ a: "p8", b: "p1", co: 0, sim: 10, shared: [] }, { a: "p9", b: "p6", co: 0, sim: 10, shared: [] }]);
    const S = groups(input, evidence(input));
    expect(S.G).toHaveLength(2);
    expect([S.of[8], S.of[9]]).toEqual([S.of[1], S.of[6]]);
    expect([S.of[10], S.of[11]]).toEqual([-1, -1]);
  });

  it("names a group after subjects many of its people share and few others do, never after a method, and never twice after the same word", () => {
    const people = twoGroups();
    const give = (i: number, subjects: string[], methods: string[] = []) => {
      people[i].subjects = subjects;
      people[i].methods = methods;
    };
    give(0, ["Islet biology", "Islet repair", "Flow cytometry", "Immune tolerance"], ["Flow cytometry"]);
    give(1, ["Islet biology", "Islet repair", "Flow cytometry"]);
    give(2, ["Islet biology", "Flow cytometry", "Immune tolerance", "Beta cell stress"]);
    give(3, ["Flow cytometry", "Beta cell stress"]);
    give(4, ["Risk prediction", "Immune tolerance", "Flow cytometry"]);
    give(5, ["Risk prediction", "Longitudinal cohorts"]);
    give(6, ["Longitudinal cohorts", "Flow cytometry"]);
    give(7, ["Tissue injury"]);
    const input = net(people);
    const S = groups(input, evidence(input));
    // "Islet repair" repeats "islet"; "Flow cytometry" is a method; everything listed is shared by at least two of the four.
    expect(S.G[0].subjects).toEqual(["Islet biology", "Beta cell stress", "Immune tolerance"]);
    expect(S.G[1].subjects).toEqual(["Longitudinal cohorts", "Risk prediction"]);
  });

  it("finds the pairs of groups that share subjects and few papers", () => {
    const people = twoGroups();
    const pairs: InputPair[] = [
      { a: "p0", b: "p5", co: 0, sim: 40, shared: [{ subject: "Immune tolerance", a: 4, b: 6 }, { subject: "Tissue immunity", a: 3, b: 3 }] },
      { a: "p1", b: "p6", co: 0, sim: 24, shared: [] },
      { a: "p0", b: "p1", co: 2, sim: 90, shared: [] },
    ];
    const input = net(people, pairs);
    const S = groups(input, evidence(input));
    expect(S.gaps).toEqual([{ a: 0, b: 1, sim: 64 / 16, st: 1, ties: 1, pairs: 16, density: 1 / 16 }]);
  });
});

describe("linksBetween and bridging", () => {
  it("names the person who links two or more groups first", () => {
    // Three groups of three; person 0 is joined to one person in each of the other two.
    const people = crowd(9);
    for (const group of [[0, 1, 2], [3, 4, 5], [6, 7, 8]]) for (const a of group) for (const b of group) if (a < b) joint(people, a, b, 3);
    joint(people, 0, 3, 1);
    joint(people, 0, 6, 1);
    joint(people, 4, 7, 1, 2020);
    const input = net(people);
    const E = evidence(input);
    const of = [0, 0, 0, 1, 1, 1, 2, 2, 2];
    const { links, between } = linksBetween(E, of);
    expect(links.map((l) => [l.a, l.b, l.ties.length])).toEqual([[0, 1, 1], [0, 2, 1], [1, 2, 1]]);
    expect(between.size).toBe(3);
    const { bridge, bridges } = bridging(9, of, links);
    expect(bridges[0]).toBe(0);
    expect(bridge[0].lead.map((l) => l.with)).toEqual([1, 2]);
    expect(Array.from(bridge[0].reach).sort()).toEqual([1, 2]);
    expect(bridge[0].outN).toBe(2);
    expect(links[0].top).toBe(0);
    expect(links[0].share).toBe(1);
    // The same answer from `groups`, which uses both.
    const S = groups(input, E);
    expect(S.bridges[0]).toBe(0);
  });
});

describe("backbone and wholeAt", () => {
  // Two close pairs joined by a lighter connection, and one person apart.
  const people = crowd(5);
  joint(people, 0, 1, 3);
  joint(people, 2, 3, 3);
  joint(people, 1, 2, 1);
  const E = evidence(net(people));

  it("draws each person's heaviest connections first", () => {
    expect(Array.from(backbone(E, 1)).map((t) => key(t.a, t.b))).toEqual(["0|1", "2|3"]);
    expect(backbone(E, 2).size).toBe(3);
    expect(backbone(E, 8).size).toBe(3);
  });

  it("leaves out the people a view leaves out, and takes each person's next connection in their place", () => {
    expect(Array.from(backbone(E, 1, (i) => i !== 0)).map((t) => key(t.a, t.b))).toEqual(["1|2", "2|3"]);
  });

  it("finds the fewest lines a person that keep everyone with a connection in one piece", () => {
    expect(wholeAt(E)).toBe(2);
    const one = crowd(3);
    joint(one, 0, 1);
    joint(one, 1, 2);
    expect(wholeAt(evidence(net(one)))).toBe(1);
    expect(wholeAt(evidence(net(crowd(3))))).toBe(1);
    // Two separate pairs never hang together: three is the most it answers.
    const apart = crowd(4);
    joint(apart, 0, 1);
    joint(apart, 2, 3);
    expect(wholeAt(evidence(net(apart)))).toBe(3);
  });
});

describe("mapLayout", () => {
  const people = twoGroups(2);
  joint(people, 8, 0, 1);
  const input = net(people);
  const E = evidence(input);
  const S = groups(input, E);
  const everyone = people.map(() => true);

  it("gives each group a disc that follows its size, apart from the others, with its people inside it", () => {
    const L = mapLayout(E, S, everyone, 1.5);
    expect(L.discs.map((d) => [d.id, d.n])).toEqual([[0, 5], [1, 4]]);
    expect(L.discs[0].r).toBe(discRadius(5));
    const [a, b] = L.discs;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
    for (const d of L.discs) for (const i of S.G[d.id].members) {
      const p = L.pos[i] as [number, number];
      expect(Math.hypot(p[0] - d.x, p[1] - d.y)).toBeLessThanOrEqual(d.r - 0.5 + 1e-9);
    }
    // Person 9 is in no group: they wait in a row under the map.
    expect(S.of[9]).toBe(-1);
    const under = L.pos[9] as [number, number];
    expect(under[1]).toBeGreaterThan(Math.max(...L.discs.map((d) => d.y + d.r)));
  });

  it("places only the people it is asked to show", () => {
    const show = people.map((_, i) => i < 4);
    const L = mapLayout(E, S, show, 1);
    expect(L.discs).toHaveLength(1);
    // One group alone sits in the middle of the map.
    expect(L.discs[0]).toMatchObject({ id: 0, n: 4 });
    expect(L.discs[0].x).toBeCloseTo(0, 9);
    expect(L.discs[0].y).toBeCloseTo(0, 9);
    expect(L.pos.map((p) => p != null)).toEqual(show);
    expect(mapLayout(E, S, people.map(() => false), 1)).toEqual({ pos: people.map(() => null), discs: [] });
  });

  it("gives the same places every time, and a wider map on a wider page", () => {
    expect(mapLayout(E, S, everyone, 1.5)).toEqual(mapLayout(E, S, everyone, 1.5));
    const span = (wide: number) => {
      const d = mapLayout(E, S, everyone, wide).discs;
      return Math.abs(d[0].x - d[1].x) - Math.abs(d[0].y - d[1].y);
    };
    expect(span(1.5)).toBeGreaterThan(span(0.7));
  });
});

describe("egoLayout", () => {
  it("puts people on three rings, each sector's people side by side from the top", () => {
    const rows = [{ k: 5, ring: 0, sector: 0 }, { k: 6, ring: 1, sector: 0 }, { k: 7, ring: 2, sector: 1 }, { k: 8, ring: 1, sector: 1 }];
    const L = egoLayout(rows, []);
    expect(L.rings).toEqual([1.2, 2.1, 3]);
    expect(L.last).toBe(2);
    expect(L.outer).toBe(4);
    for (const r of rows) {
      const p = L.pos.get(r.k) as [number, number];
      expect(Math.hypot(p[0], p[1])).toBeCloseTo(L.rings[r.ring], 12);
    }
    const angles = rows.map((r) => L.angle.get(r.k) as number);
    expect(angles).toEqual([...angles].sort((x, y) => x - y));
    expect(angles[0]).toBeCloseTo(-Math.PI / 2 + Math.PI / 4, 12);
  });

  it("reaches only as far as the outermost ring that has someone on it", () => {
    const L = egoLayout([{ k: 1, ring: 0, sector: 0 }, { k: 2, ring: 0, sector: 0 }], []);
    expect(L.last).toBe(0);
    expect(L.outer).toBeCloseTo(2.2, 12);
    expect(egoLayout([], []).pos.size).toBe(0);
  });

  it("moves a ring out, and the rings beyond it, when it is too crowded for its names", () => {
    const rows = Array.from({ length: 20 }, (_, k) => ({ k: k + 1, ring: 0, sector: 0 }));
    const L = egoLayout(rows, []);
    expect(L.rings[0]).toBeCloseTo((20 * 0.66) / (2 * Math.PI), 12);
    expect(L.rings[1]).toBeCloseTo(L.rings[0] + 0.9, 12);
    expect(L.rings[2]).toBeCloseTo(L.rings[1] + 0.9, 12);
  });

  it("fans opened-up people out beyond their own connection, on the outer orbit", () => {
    const rows = [{ k: 1, ring: 0, sector: 0 }, { k: 2, ring: 1, sector: 0 }];
    const L = egoLayout(rows, [{ k: 10, parent: 1 }, { k: 11, parent: 1 }, { k: 12, parent: 1 }]);
    for (const k of [10, 11, 12]) {
      const p = L.pos.get(k) as [number, number];
      expect(Math.hypot(p[0], p[1])).toBeCloseTo(L.outer, 12);
    }
    expect(L.angle.get(11)).toBeCloseTo(L.angle.get(1) as number, 12);
    expect(L.angle.get(10) as number).toBeLessThan(L.angle.get(11) as number);
    expect(L.angle.get(12) as number).toBeGreaterThan(L.angle.get(11) as number);
  });
});
