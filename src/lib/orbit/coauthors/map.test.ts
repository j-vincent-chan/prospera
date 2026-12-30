/** Everyone here is invented. */
import { describe, expect, it } from "vitest";
import { buildCoAuthorMap, familyOf, LINK_AT, MAP_MIN, MAP_NODES, MOST_WITH, ringsOf, type MapSource } from "@/lib/orbit/coauthors/map";

const who = (key: string, papers: number, themes: Record<number, number> = {}): MapSource => ({ key, name: key.toUpperCase(), papers, themes: new Map(Object.entries(themes).map(([k, v]) => [Number(k), v])) });
/** `count` papers each listing these co-authors. */
const on = (count: number, ...keys: string[]): string[][] => Array.from({ length: count }, () => keys);
const tally = (rings: number[]): number[] => [0, 1, 2].map((r) => rings.filter((x) => x === r).length);

describe("which ring a co-author sits on", () => {
  it("puts about a quarter on the inner ring and about a third on the outer one", () => {
    expect(tally(ringsOf(Array.from({ length: 16 }, (_, i) => 40 - i)))).toEqual([5, 5, 6]);
    expect(ringsOf([9, 5, 2])).toEqual([0, 1, 2]);
  });

  it("keeps people with the same count on the same ring, so a ring can be empty", () => {
    // Nobody is closer than anybody else: one ring.
    expect(tally(ringsOf([2, 2, 2, 2, 2, 2]))).toEqual([6, 0, 0]);
    // One long collaboration and fifteen alike: two rings, never fifteen people split by nothing.
    expect(tally(ringsOf([30, ...Array.from({ length: 15 }, () => 2)]))).toEqual([1, 15, 0]);
    // A tie at the edge of a ring stays together, on the ring further out.
    const tied = ringsOf([9, 8, 7, 7, 7, 7, 7, 3, 2, 1, 1, 1]);
    expect(new Set(tied.slice(2, 7)).size).toBe(1);
    expect(tied.slice(0, 3)).toEqual([0, 0, 1]);
    // Never nearer with fewer papers.
    expect([...tied].sort((a, b) => a - b)).toEqual(tied);
  });
});

describe("the map of a person's co-authors", () => {
  const people = [who("a", 12, { 0: 9, 1: 3 }), who("b", 8, { 1: 8 }), who("c", 8, { 0: 8 }), who("d", 3, { 0: 3 }), who("e", 1)];
  const papers = [...on(6, "a", "c"), ...on(3, "a", "b"), ...on(2, "c", "d"), ...on(1, "b", "e")];
  const map = buildCoAuthorMap({ people, papers })!;
  const node = (key: string) => map.nodes.find((n) => n.key === key)!;

  it("is not drawn for fewer than a few people", () => {
    expect(buildCoAuthorMap({ people: people.slice(0, MAP_MIN - 1), papers })).toBeNull();
    expect(buildCoAuthorMap({ people: people.slice(0, MAP_MIN), papers })).not.toBeNull();
  });

  it("sets more papers together on a nearer ring, and says what each ring holds", () => {
    expect(["a", "b", "c", "d", "e"].map((k) => node(k).ring)).toEqual([0, 1, 1, 1, 2]);
    expect(map.rings).toEqual([
      { ring: 0, count: 1, most: 12, fewest: 12 },
      { ring: 1, count: 3, most: 8, fewest: 3 },
      { ring: 2, count: 1, most: 1, fewest: 1 },
    ]);
    // Where everyone has the same count there is one ring, and the others are not listed.
    const flat = buildCoAuthorMap({ people: [who("a", 2), who("b", 2), who("c", 2)], papers: [] })!;
    expect(flat.rings).toEqual([{ ring: 0, count: 3, most: 2, fewest: 2 }]);
  });

  it("groups them round the circle by the theme of the person's work most of their papers together are in", () => {
    // The theme with the most papers together first, and the papers in no theme last.
    expect(map.nodes.map((n) => [n.key, n.theme])).toEqual([["c", 0], ["a", 0], ["d", 0], ["b", 1], ["e", null]]);
    // Within a theme the people of one ring are spread out, never all side by side.
    const one = buildCoAuthorMap({ people: Array.from({ length: 16 }, (_, i) => who(`p${String(i).padStart(2, "0")}`, 40 - i, { 0: 1 })), papers: [] })!;
    const rings = one.nodes.map((n) => n.ring);
    for (let i = 1; i < rings.length; i += 1) if (rings[i] === 0) expect(rings[i - 1], `place ${i}`).not.toBe(0);
    expect(map.groups).toEqual([{ theme: 0, count: 3 }, { theme: 1, count: 1 }, { theme: null, count: 1 }]);
    const heavy = buildCoAuthorMap({ people: [who("a", 9, { 3: 9 }), who("b", 4, { 1: 4 }), who("c", 4, { 1: 4 }), who("d", 2, { 1: 2 })], papers: [] })!;
    expect(heavy.groups.map((g) => g.theme)).toEqual([1, 3]);
  });

  it("joins two who are together on two or more of the person's papers, and says what a line means", () => {
    expect(LINK_AT).toBe(2);
    expect(map.links).toEqual([{ a: "a", b: "c", papers: 6 }, { a: "a", b: "b", papers: 3 }, { a: "c", b: "d", papers: 2 }]);
    expect(map.lines).toBe("Point at or select someone to see who else is on those papers: a line joins two who are together on 2 or more of your papers. What they have written without you is not known here.");
    expect(node("a").with).toEqual([{ key: "c", name: "C", papers: 6 }, { key: "b", name: "B", papers: 3 }]);
    expect(node("e").with).toEqual([]);
    const apart = buildCoAuthorMap({ people, papers: on(1, "a", "b", "c") })!;
    expect(apart.links).toEqual([]);
    expect(apart.lines).toContain("no lines are drawn");
  });

  it("draws only the ones written with most, and says how many of how many", () => {
    expect(MAP_NODES).toBe(16);
    expect(map.line).toBe("The 5 people you have written with.");
    const many = Array.from({ length: MAP_NODES + 40 }, (_, i) => who(`p${String(i).padStart(3, "0")}`, 200 - i, { [i % 4]: 1 }));
    const crowd = buildCoAuthorMap({ people: many, papers: on(30, ...many.map((p) => p.key)) })!;
    expect(crowd.nodes).toHaveLength(MAP_NODES);
    expect(crowd.nodes.map((n) => n.key).sort()).toEqual(many.slice(0, MAP_NODES).map((p) => p.key));
    expect(crowd.line).toBe(`The ${MAP_NODES} people you have written with most, of ${MAP_NODES + 40}. Everyone is in the list below.`);
    expect(crowd.rings.reduce((sum, r) => sum + r.count, 0)).toBe(MAP_NODES);
    // Nobody off the map is on a line or named as a companion.
    const shown = new Set(crowd.nodes.map((n) => n.key));
    for (const l of crowd.links) expect(shown.has(l.a) && shown.has(l.b)).toBe(true);
    for (const n of crowd.nodes) {
      expect(n.with.length).toBeLessThanOrEqual(MOST_WITH);
      for (const w of n.with) expect(shown.has(w.key)).toBe(true);
    }
  });

  it("writes a name on the map without its initials, unless two people there share the family name", () => {
    expect(["Duarte I", "Okafor CN", "van der Berg J", "Ríos PÁ", "Duarte", "  Ahn  SY ", "Lund Consortium"].map(familyOf)).toEqual(["Duarte", "Okafor", "van der Berg", "Ríos", "Duarte", "Ahn", "Lund Consortium"]);
    const named = (name: string, papers: number): MapSource => ({ ...who(name.toLowerCase(), papers), name });
    const shared = buildCoAuthorMap({ people: [named("Chen L", 9), named("Duarte I", 8), named("Chen KM", 7), named("Okafor C", 6)], papers: [] })!;
    expect(shared.nodes.map((x) => [x.name, x.short]).sort()).toEqual([["Chen KM", "Chen KM"], ["Chen L", "Chen L"], ["Duarte I", "Duarte"], ["Okafor C", "Okafor"]]);
    // The list's name, and the companions', stay as PubMed prints them.
    expect(node("a").name).toBe("A");
    expect(node("a").short).toBe("A");
  });

  it("draws the same picture from the same papers", () => {
    expect(buildCoAuthorMap({ people: [...people], papers: [...papers] })).toEqual(map);
  });
});
