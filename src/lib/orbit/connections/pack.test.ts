/**
 * The pack: what the server works out, packed small, and unpacked again in
 * the browser. Every person, paper, award, trial and subject here is
 * invented.
 */
import { describe, expect, it } from "vitest";
import type { Evidence, Groups, InputAward, InputPerson, NetInput, Tie, TieSet } from "@/lib/orbit/connections/model";
import { evidence, groups, key, wholeAt } from "@/lib/orbit/connections/netcalc";
import { buildPack, hydrate, packOf, sharedSubjects, type Pack } from "@/lib/orbit/connections/pack";

const NAMES = ["Maya Chen", "Eli Navarro", "Sana Ellis", "Omar Bell", "Inés Duarte", "Theo Shah", "Ada Lindqvist", "Jonah Reyes", "Priya Anand", "Tomas Okoro", "Marcus Chen", "Rosa Navarro", "Lena Brandt", "Wei Zhao"];
const META = { generation: 7, resultsDate: "2026-12-25" };

const award = (core: string, years: number[], lead = true): InputAward => ({ cores: [core], fiscalYears: years, yearsText: null, lastYear: Math.max(...years), lead, title: `Invented award ${core}` });
const subject = (name: string, a: number, b: number) => ({ subject: name, a, b });

/**
 * Fourteen invented people.
 *   0, 1, 2 publish together; so do 3, 4, 5; so do 6, 7, 8, 11.
 *   0 also has a paper with 3 and one with 6, and 4 has an old one with 7.
 *   9 is joined to 0 only by an NIH project both lead, and 10 to 3 only by a trial.
 *   12 has a connection to nobody and publishes on what 0 and 1 publish on. 13 has nothing in common with anyone.
 */
function world(): NetInput {
  let pmid = 88000001;
  const people: InputPerson[] = NAMES.map((name, i) => ({ id: `atlas-${i}`, name, investigatorId: i % 3 ? `inv-${i}` : null, role: i % 2 ? `Professor, Invented Department ${i}` : null, papers: [], nihProfile: null, awards: [], trials: [], subjects: [], methods: [] }));
  const paper = (year: number, authors: number, who: Array<[number, boolean]>) => {
    const id = String(pmid++);
    for (const [i, led] of who) people[i].papers.push({ pmid: id, year, authors, led, title: `Invented paper ${id}`, with: who.filter(([j]) => j !== i).map(([j]) => people[j].id) });
  };
  for (const group of [[0, 1, 2], [3, 4, 5], [6, 7, 8, 11]])
    for (const a of group)
      for (const b of group)
        if (a < b) {
          paper(2026, 2, [[a, true], [b, true]]);
          paper(2025, 3, [[a, true], [b, false]]);
        }
  paper(2019, 9, [[0, true], [1, false]]);
  paper(2023, 14, [[1, false], [2, false]]);
  paper(2021, 5, [[3, true], [4, false], [5, false]]);
  paper(2024, 6, [[0, true], [3, false]]);
  paper(2022, 4, [[0, false], [6, true]]);
  paper(2016, 8, [[4, false], [7, false]]);

  for (const i of [0, 1, 2, 3, 5, 6]) people[i].nihProfile = "confirmed";
  people[9].nihProfile = "derived";
  people[0].awards = [award("R01ZZ100001", [2024, 2025]), award("U01ZZ100002", [2023]), award("T32ZZ100004", [2024])];
  people[9].awards = [award("R01ZZ100001", [2024, 2025])];
  people[1].awards = [award("U01ZZ100002", [2023]), award("T32ZZ100004", [2024])];
  people[2].awards = [award("P30ZZ100003", [2022])];
  people[5].awards = [award("P30ZZ100003", [2022])];
  people[3].awards = [award("R01ZZ100005", [2025])];
  people[6].awards = [award("R01ZZ100005", [2025], false)];

  people[3].trials = [{ nct: "NCT91000001", title: "An invented trial", start: "2023-05-01" }, { nct: "NCT91000002", title: "Another invented trial", start: "2020-01-15" }];
  people[10].trials = [{ nct: "NCT91000001", title: "An invented trial", start: "2023-05-01" }];
  people[4].trials = [{ nct: "NCT91000002", title: "Another invented trial", start: "2020-01-15" }];

  people[0].subjects = ["Islet biology", "Immune tolerance"];
  people[1].subjects = ["Islet biology", "Immune tolerance"];
  people[2].subjects = ["Islet biology"];
  people[6].subjects = ["Tissue repair", "Fibrosis"];
  people[7].subjects = ["Tissue repair"];
  people[8].subjects = ["Fibrosis", "Tissue repair"];

  const id = (i: number) => people[i].id;
  return {
    resultsYear: 2026,
    people,
    pairs: [
      // Named the other way round from the order of people: the two counts of papers must follow the people.
      { a: id(12), b: id(0), co: 0, sim: 55, shared: [subject("Islet biology", 3, 7), subject("Immune tolerance", 2, 5)] },
      { a: id(1), b: id(12), co: 0, sim: 20, shared: [] },
      { a: id(2), b: id(7), co: 0, sim: 61, shared: [subject("Islet biology", 9, 1), subject("Tissue repair", 1, 8), subject("Fibrosis", 2, 2), subject("Cell survival", 4, 3)] },
      { a: id(5), b: id(8), co: 0, sim: 30, shared: [subject("Fibrosis", 1, 6), subject("Cell survival", 2, 2), subject("Tissue repair", 3, 5)] },
      // Joined by an NIH project, by papers, and by a trial: none of these is "shared subjects with no connection".
      { a: id(0), b: id(9), co: 0, sim: 40, shared: [subject("Islet biology", 7, 2)] },
      { a: id(0), b: id(1), co: 6, sim: 70, shared: [subject("Islet biology", 7, 6)] },
      { a: id(3), b: id(10), co: 0, sim: 10, shared: [subject("Cell survival", 1, 1)] },
      // Two pairs that weigh the same: the order is then the order of people.
      { a: id(5), b: id(2), co: 0, sim: 12, shared: [subject("Islet biology", 1, 9), subject("Cell survival", 2, 4)] },
      { a: id(1), b: id(5), co: 0, sim: 12, shared: [subject("Immune tolerance", 5, 1), subject("Cell survival", 1, 2)] },
    ],
  };
}

const pair = (t: Tie) => key(t.a, t.b);
/** A tie without the papers themselves, which a pack never carries. */
const bare = (t: Tie) => ({ ...t, papers: undefined });
const ties = (T: TieSet) => ({ n: T.n, list: T.list.map(bare), pairs: Array.from(T.ties.keys()).sort(), adj: T.adj.map((a) => a.map(pair)) });
const facts = (E: Evidence) => ({ ...ties(E), now: E.now, half: E.half, typical: E.typical, context: Array.from(E.context.entries()).sort((x, y) => (x[0] < y[0] ? -1 : 1)) });
const shape = (S: Groups) => ({
  of: S.of,
  loose: S.loose,
  G: S.G,
  links: S.links.map((l) => ({ ...l, ties: l.ties.map(pair) })),
  between: Array.from(S.between.entries()).map(([k, l]) => [k, l.a, l.b, l.w]),
  bridge: S.bridge.map((b) => ({ ...b, reach: Array.from(b.reach) })),
  bridges: S.bridges,
  gaps: S.gaps,
  fresh: S.fresh.map(pair),
  deg: S.deg,
  strength: S.strength,
});

describe("the pack", () => {
  const input = world();
  const E = evidence(input);
  const S = groups(input, E);
  const P = sharedSubjects(input, E);
  const pack = buildPack(world(), META);
  const net = hydrate(pack);

  it("is what the arithmetic worked out: the world the tests below lean on", () => {
    expect(E.list).toHaveLength(17);
    expect(E.list.filter((t) => t.kind === "award").map(pair)).toEqual(["0|9"]);
    expect(E.list.filter((t) => t.kind === "trial").map(pair)).toEqual(["3|10"]);
    expect(S.of).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2, 0, 1, 2, 0, -1]);
    expect(S.loose.map((l, i) => (l ? i : -1)).filter((i) => i >= 0)).toEqual([12, 13]);
    expect(S.bridges).toEqual([0]);
    expect(S.gaps.map((g) => [g.a, g.b, g.st])).toHaveLength(3);
  });

  it("carries the version, which copy of Atlas it came from, and the yardsticks", () => {
    expect(pack.v).toBe(1);
    expect([pack.generation, pack.resultsDate]).toEqual([7, "2026-12-25"]);
    expect([pack.now, pack.half, pack.typical]).toEqual([E.now, E.half, E.typical]);
    expect(pack.k0).toBe(wholeAt(E));
    expect(pack.people[1]).toEqual(["atlas-1", "Eli Navarro", "inv-1", "Professor, Invented Department 1"]);
    expect(pack.people[0]).toEqual(["atlas-0", "Maya Chen", null, null]);
  });

  it("is plain JSON, with no paper title and no PubMed id in it", () => {
    const json = JSON.stringify(pack);
    expect(JSON.parse(json)).toStrictEqual(pack);
    expect(json).not.toContain("Invented paper");
    for (const p of input.people) for (const x of p.papers) expect(json).not.toContain(`"${x.pmid}"`);
    expect(json).not.toContain("pmid");
    for (const t of net.E.list) expect("papers" in t).toBe(false);
  });

  it("names each subject once, and refers to it by number", () => {
    expect(new Set(pack.terms).size).toBe(pack.terms.length);
    expect([...pack.terms].sort()).toEqual(["Cell survival", "Fibrosis", "Immune tolerance", "Islet biology", "Tissue repair"]);
    for (const [, , , flat] of pack.shared) for (let k = 0; k < flat.length; k += 3) expect(pack.terms[flat[k]]).toBeTypeOf("string");
    for (const [, subjects] of pack.groups.G) for (const k of subjects) expect(pack.terms[k]).toBeTypeOf("string");
  });

  it("lists NIH projects, trials and context awards only for the pairs that have them", () => {
    const at = (a: number, b: number) => E.list.findIndex((t) => pair(t) === key(a, b));
    expect(pack.ties).toHaveLength(17);
    expect(pack.awards.map(([tie, list]) => [tie, list.map((a) => a.core)])).toEqual([[at(0, 1), ["U01ZZ100002"]], [at(0, 9), ["R01ZZ100001"]]].sort((x, y) => (x[0] as number) - (y[0] as number)));
    expect(pack.trials.map(([tie, list]) => [tie, list.map((t) => t.nct)])).toEqual([[at(3, 4), ["NCT91000002"]], [at(3, 10), ["NCT91000001"]]].sort((x, y) => (x[0] as number) - (y[0] as number)));
    expect(pack.context.map(([a, b, list]) => [a, b, list.map((x) => [x.core, x.kind])]).sort()).toEqual([
      [0, 1, [["T32ZZ100004", "centre"]]],
      [2, 5, [["P30ZZ100003", "centre"]]],
      [3, 6, [["R01ZZ100005", "programme"]]],
    ]);
  });

  it("unpacks to exactly what the arithmetic returned, weights to the last bit", () => {
    expect(facts(net.E)).toEqual(facts(E));
    expect(shape(net.S)).toEqual(shape(S));
    expect(ties(net.P)).toEqual(ties(P));
    expect(net.k0).toBe(wholeAt(E));
    net.E.list.forEach((t, i) => expect(t.w).toBe(E.list[i].w));
    net.S.links.forEach((l, i) => expect(l.w).toBe(S.links[i].w));
    net.S.strength.forEach((s, i) => expect(s).toBe(S.strength[i]));
    expect([net.generation, net.resultsDate]).toEqual([7, "2026-12-25"]);
  });

  it("unpacks the same after a trip through JSON, as it makes to the browser", () => {
    const back = hydrate(JSON.parse(JSON.stringify(pack)) as Pack);
    expect(facts(back.E)).toEqual(facts(E));
    expect(shape(back.S)).toEqual(shape(S));
    expect(ties(back.P)).toEqual(ties(P));
    expect(back.k0).toBe(net.k0);
    expect(back.people).toEqual(net.people);
    expect([0, 1, 2].map((g) => back.title(g))).toEqual([0, 1, 2].map((g) => net.title(g)));
  });

  it("is the same pack every time, and the same whether or not the evidence was already in hand", () => {
    expect(JSON.stringify(buildPack(world(), META))).toBe(JSON.stringify(pack));
    expect(JSON.stringify(packOf(input, E, S, META))).toBe(JSON.stringify(pack));
  });

  it("keeps one object for each connection, however it is reached", () => {
    for (const t of net.E.list) {
      expect(net.E.ties.get(pair(t))).toBe(t);
      expect(net.E.adj[t.a]).toContain(t);
      expect(net.E.adj[t.b]).toContain(t);
    }
    for (const l of net.S.links) for (const t of l.ties) expect(net.E.ties.get(pair(t))).toBe(t);
    for (const t of net.S.fresh) expect(net.E.ties.get(pair(t))).toBe(t);
    expect(net.S.between.get("0|1")).toBe(net.S.links.find((l) => l.a === 0 && l.b === 1));
    expect(net.E.other(net.E.list[0], net.E.list[0].a)).toBe(net.E.list[0].b);
  });

  it("keeps a pair's context awards whether or not the two are connected", () => {
    expect(net.E.ties.has("2|5")).toBe(false);
    expect(net.E.context.get("2|5")).toEqual([{ core: "P30ZZ100003", title: "Invented award P30ZZ100003", first: 2022, last: 2022, kind: "centre", open: false }]);
    expect(net.E.ties.has("3|6")).toBe(false);
    expect(net.E.context.get("3|6")?.[0]).toMatchObject({ core: "R01ZZ100005", kind: "programme" });
    const both = net.E.ties.get("0|1") as Tie;
    expect(both.awards.map((a) => a.core)).toEqual(["U01ZZ100002"]);
    expect(both.context.map((a) => a.core)).toEqual(["T32ZZ100004"]);
    expect(both.co).toBe(6);
    expect(both.years).toEqual([[2019, 1], [2025, 1], [2026, 1]]);
    // An award from a profile Atlas worked out by itself is marked, for the screen to say so.
    expect((net.E.ties.get("0|9") as Tie).awards[0]).toMatchObject({ first: 2024, last: 2025, kind: "pi", open: true });
    expect((net.E.ties.get("3|10") as Tie).trials).toEqual([{ nct: "NCT91000001", title: "An invented trial", year: 2023 }]);
  });
});

describe("shared subjects with no paper together", () => {
  const input = world();
  const E = evidence(input);
  const P = sharedSubjects(input, E);

  it("lists only pairs with no paper together and nothing else that joins them", () => {
    expect(P.list.map(pair)).toEqual(["2|7", "5|8", "0|12", "1|5", "2|5"]);
    for (const t of P.list) expect([t.kind, t.co, E.ties.has(pair(t))]).toEqual(["subjects", 0, false]);
  });

  it("orders them by how many subjects they share, then how alike they are, then by the order of people", () => {
    expect(P.list.map((t) => t.w)).toEqual([4 + 61 / 1000, 3 + 30 / 1000, 2 + 55 / 1000, 2 + 12 / 1000, 2 + 12 / 1000]);
    expect(P.list.map((t) => t.level)).toEqual([3, 2, 1, 1, 1]);
    expect(P.list.map((t) => t.sim)).toEqual([61, 30, 55, 12, 12]);
  });

  it("gives each side's count of papers to the right person, however the pair was named", () => {
    expect(P.ties.get("0|12")?.shared).toEqual([["Islet biology", 7, 3], ["Immune tolerance", 5, 2]]);
    expect(P.ties.get("2|5")?.shared).toEqual([["Islet biology", 9, 1], ["Cell survival", 4, 2]]);
    expect(P.ties.get("1|5")?.shared).toEqual([["Immune tolerance", 5, 1], ["Cell survival", 1, 2]]);
  });

  it("is reachable by person, like connections, and kept apart from them", () => {
    expect(P.n).toBe(14);
    expect(P.adj[5].map(pair)).toEqual(["5|8", "1|5", "2|5"]);
    expect(P.adj[12].map((t) => P.other(t, 12))).toEqual([0]);
    expect(P.adj[13]).toEqual([]);
    expect(E.list.some((t) => t.kind === "subjects")).toBe(false);
  });

  it("comes back from a pack the same", () => {
    const back = hydrate(JSON.parse(JSON.stringify(buildPack(input, META))) as Pack).P;
    expect(back.list).toEqual(P.list);
    expect(back.adj[5].map(pair)).toEqual(["5|8", "1|5", "2|5"]);
    expect(back.ties.get("0|12")).toBe(back.list[2]);
  });

  it("ignores a pair that names someone who is not loaded", () => {
    const more = world();
    more.pairs.push({ a: "atlas-2", b: "atlas-99", co: 0, sim: 80, shared: [subject("Islet biology", 1, 1)] }, { a: "atlas-4", b: "atlas-4", co: 0, sim: 80, shared: [subject("Islet biology", 1, 1)] });
    expect(sharedSubjects(more, evidence(more)).list.map(pair)).toEqual(P.list.map(pair));
  });
});

describe("names and titles", () => {
  const net = hydrate(buildPack(world(), META));

  it("shortens a name to the last name, with an initial or the first name where two people share it", () => {
    const short = Object.fromEntries(net.people.map((p) => [p.name, p.short]));
    expect(short["Sana Ellis"]).toBe("Ellis");
    expect(short["Inés Duarte"]).toBe("Duarte");
    // Two people called Navarro, with different initials.
    expect([short["Eli Navarro"], short["Rosa Navarro"]]).toEqual(["E. Navarro", "R. Navarro"]);
    // Two people called Chen whose first names start with the same letter.
    expect([short["Maya Chen"], short["Marcus Chen"]]).toEqual(["Maya Chen", "Marcus Chen"]);
    expect(net.people.map((p) => p.last).slice(0, 4)).toEqual(["Chen", "Navarro", "Ellis", "Bell"]);
    expect(net.people[1]).toEqual({ id: "atlas-1", name: "Eli Navarro", last: "Navarro", short: "E. Navarro", investigatorId: "inv-1", role: "Professor, Invented Department 1" });
  });

  it("titles a group by its subjects, or by the people at its centre when it has none", () => {
    expect(net.S.G[0].subjects).toEqual(["Islet biology", "Immune tolerance"]);
    expect(net.title(0)).toBe("Islet biology · Immune tolerance");
    expect(net.title(0, 1)).toBe("Islet biology");
    expect(net.title(0, 4)).toBe("Islet biology · Immune tolerance");
    expect(net.title(2)).toBe("Tissue repair · Fibrosis");
    expect(net.S.G[1].subjects).toEqual([]);
    expect(net.S.G[1].hubs).toEqual([3, 4, 5]);
    expect(net.title(1)).toBe("Around Bell and Duarte");
    expect(net.title(9)).toBe("");
    expect(net.title(-1)).toBe("");
  });
});

describe("small worlds", () => {
  it("packs and unpacks nobody at all", () => {
    const pack = buildPack({ resultsYear: 2026, people: [], pairs: [] }, { generation: null, resultsDate: null });
    const net = hydrate(JSON.parse(JSON.stringify(pack)) as Pack);
    expect([pack.ties, pack.shared, pack.people, pack.terms]).toEqual([[], [], [], []]);
    expect([net.people, net.E.list, net.P.list, net.S.G, net.S.of]).toEqual([[], [], [], [], []]);
    expect([net.generation, net.resultsDate, net.title(0)]).toEqual([null, null, ""]);
  });

  it("packs and unpacks one person with no connection", () => {
    const one: NetInput = { resultsYear: 2026, people: [{ id: "atlas-1", name: "Wei Zhao", investigatorId: null, role: null, papers: [], nihProfile: null, awards: [], trials: [], subjects: ["Islet biology"], methods: [] }], pairs: [] };
    const net = hydrate(buildPack(one, META));
    expect(net.people.map((p) => p.short)).toEqual(["Zhao"]);
    expect([net.E.list, net.S.G, net.S.of, net.S.loose, net.S.deg]).toEqual([[], [], [-1], [true], [0]]);
  });

  it("names two connected people with no subjects after both", () => {
    const people: InputPerson[] = ["Ada Lindqvist", "Jonah Reyes", "Priya Anand"].map((name, i) => ({ id: `atlas-${i}`, name, investigatorId: null, role: null, papers: [], nihProfile: null, awards: [], trials: [], subjects: [], methods: [] }));
    for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) {
      const pmid = `8810000${a}${b}`;
      people[a].papers.push({ pmid, year: 2026, authors: 2, led: true, title: null, with: [people[b].id] });
      people[b].papers.push({ pmid, year: 2026, authors: 2, led: true, title: null, with: [people[a].id] });
    }
    const net = hydrate(buildPack({ resultsYear: 2026, people, pairs: [] }, META));
    expect(net.S.G).toHaveLength(1);
    expect(net.title(0)).toBe("Around Lindqvist and Reyes");
  });
});
