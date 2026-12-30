/** Everyone here is invented. */
import { describe, expect, it } from "vitest";
import { buildCoAuthorMap, MAP_MIN, MAP_NODES, MOST_LINES, MOST_WITH, type MapSource } from "@/lib/orbit/coauthors/map";

const who = (key: string, papers: number, themes: Record<number, number> = {}): MapSource => ({ key, name: key.toUpperCase(), papers, themes: new Map(Object.entries(themes).map(([k, v]) => [Number(k), v])) });
/** `count` papers each listing these co-authors. */
const on = (count: number, ...keys: string[]): string[][] => Array.from({ length: count }, () => keys);

describe("the map of a person's co-authors", () => {
  const people = [who("a", 12, { 0: 9, 1: 3 }), who("b", 8, { 1: 8 }), who("c", 8, { 0: 8 }), who("d", 3, { 0: 3 }), who("e", 1)];
  const papers = [...on(6, "a", "c"), ...on(3, "a", "b"), ...on(2, "c", "d"), ...on(1, "b", "e")];
  const map = buildCoAuthorMap({ people, papers })!;
  const node = (key: string) => map.nodes.find((n) => n.key === key)!;

  it("is not drawn for fewer than a few people", () => {
    expect(buildCoAuthorMap({ people: people.slice(0, MAP_MIN - 1), papers })).toBeNull();
    expect(buildCoAuthorMap({ people: people.slice(0, MAP_MIN), papers })).not.toBeNull();
  });

  it("sets more papers together nearer the person, the most at the nearest and the fewest at the rim", () => {
    expect(node("e").at).toBe(1);
    expect(node("a").at).toBeLessThan(node("b").at);
    expect(node("b").at).toBe(node("c").at);
    expect(node("c").at).toBeLessThan(node("d").at);
    expect(node("a").at).toBeGreaterThan(0.2);
    // Where everyone has the same count there is no nearer or further.
    const flat = buildCoAuthorMap({ people: [who("a", 2), who("b", 2), who("c", 2)], papers: [] })!;
    expect(new Set(flat.nodes.map((n) => n.at)).size).toBe(1);
    expect(flat.rings).toHaveLength(1);
  });

  it("groups them round the circle by the theme of the person's work most of their papers together are in", () => {
    expect(map.nodes.map((n) => [n.key, n.theme])).toEqual([["a", 0], ["c", 0], ["d", 0], ["b", 1], ["e", null]]);
    expect(map.groups.map((g) => [g.theme, g.count])).toEqual([[0, 3], [1, 1], [null, 1]]);
    // Each one inside their theme's part of the circle, in order, and nobody at the very top.
    for (const n of map.nodes) {
      const g = map.groups.find((x) => x.theme === n.theme)!;
      expect(n.angle).toBeGreaterThan(g.from);
      expect(n.angle).toBeLessThan(g.to);
    }
    const angles = map.nodes.map((n) => n.angle);
    expect([...angles].sort((x, y) => x - y)).toEqual(angles);
    expect(angles[0]).toBeGreaterThan(10);
    expect(angles[angles.length - 1]).toBeLessThan(350);
  });

  it("joins two who are together on two or more of the person's papers, and says what a line means", () => {
    expect(map.linkAt).toBe(2);
    expect(map.links).toEqual([{ a: "a", b: "c", papers: 6 }, { a: "a", b: "b", papers: 3 }, { a: "c", b: "d", papers: 2 }]);
    expect(map.lines).toBe("A line joins two of them who are together on 2 or more of your papers. What they have written without you is not known here.");
    expect(node("a").with).toEqual([{ key: "c", name: "C", papers: 6 }, { key: "b", name: "B", papers: 3 }]);
    expect(node("e").with).toEqual([]);
    const apart = buildCoAuthorMap({ people, papers: on(1, "a", "b", "c") })!;
    expect(apart.links).toEqual([]);
    expect(apart.linkAt).toBeNull();
    expect(apart.lines).toContain("no lines are drawn");
  });

  it("draws only the ones written with most, says how many of how many, and never more lines than can be read", () => {
    expect(map.line).toBe("The 5 people you have written with.");
    const many = Array.from({ length: MAP_NODES + 40 }, (_, i) => who(`p${String(i).padStart(3, "0")}`, 200 - i, { [i % 4]: 1 }));
    // Everyone on the same thirty papers: every two are joined thirty times over, and no bar tells them apart.
    const crowd = buildCoAuthorMap({ people: many, papers: on(30, ...many.map((p) => p.key)) })!;
    expect(crowd.nodes).toHaveLength(MAP_NODES);
    expect(crowd.nodes.map((n) => n.key).sort()).toEqual(many.slice(0, MAP_NODES).map((p) => p.key));
    expect(crowd.line).toBe(`The ${MAP_NODES} people you have written with most, of ${MAP_NODES + 40}. Everyone is in the list below.`);
    expect(crowd.links.length).toBeLessThanOrEqual(MOST_LINES);
    expect(crowd.lines).toMatch(/^No lines are drawn/);
    for (const n of crowd.nodes) expect(n.with.length).toBeLessThanOrEqual(MOST_WITH);
    // The bar rises with how many would pass it.
    const graded = buildCoAuthorMap({ people: many, papers: many.slice(0, MAP_NODES).flatMap((p, i) => on(2 + (i % 9), p.key, many[(i + 1) % MAP_NODES]!.key, many[(i + 2) % MAP_NODES]!.key)) })!;
    expect(graded.linkAt).toBeGreaterThan(2);
    expect(graded.links.length).toBeGreaterThan(0);
    expect(graded.links.length).toBeLessThanOrEqual(MOST_LINES);
    for (const l of graded.links) expect(l.papers).toBeGreaterThanOrEqual(graded.linkAt!);
  });

  it("marks what a distance means with a few round numbers, from the fewest at the rim to the most", () => {
    expect(map.rings[0]).toEqual({ papers: 1, at: 1 });
    expect(map.rings[map.rings.length - 1]!.papers).toBe(12);
    expect(map.rings.length).toBeLessThanOrEqual(4);
    const ats = map.rings.map((r) => r.at);
    expect([...ats].sort((x, y) => y - x)).toEqual(ats);
  });

  it("draws the same picture from the same papers", () => {
    expect(buildCoAuthorMap({ people: [...people], papers: [...papers] })).toEqual(map);
  });
});
