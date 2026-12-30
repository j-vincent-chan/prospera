/** Everyone here is invented. */
import { describe, expect, it } from "vitest";
import { buildCoAuthorMap, type MapSource } from "@/lib/orbit/coauthors/map";
import { coAuthorScene, NO_THEME, placeOf, RING_WORDS, toneOfTheme, YOU } from "@/lib/orbit/coauthors/scene";
import { RINGS } from "@/lib/orbit/connections/netcalc";

const who = (key: string, papers: number, themes: Record<number, number> = {}): MapSource => ({ key, name: key.toUpperCase(), papers, themes: new Map(Object.entries(themes).map(([k, v]) => [Number(k), v])) });
const on = (count: number, ...keys: string[]): string[][] => Array.from({ length: count }, () => keys);
const themes = [{ rgb: [10, 20, 30] as const }, { rgb: [40, 50, 60] as const }];

describe("the co-author map as the Connections engine draws it", () => {
  const people = [who("a", 12, { 0: 9, 1: 3 }), who("b", 8, { 1: 8 }), who("c", 8, { 0: 8 }), who("d", 3, { 0: 3 }), who("e", 1)];
  const map = buildCoAuthorMap({ people, papers: [...on(6, "a", "c"), ...on(3, "a", "b"), ...on(2, "c", "d"), ...on(1, "b", "e")] })!;
  const open = coAuthorScene(map, themes, null);
  const at = (key: string) => placeOf(map, key);
  const far = (s: typeof open, key: string) => Math.hypot(s.nodes[at(key)]!.x, s.nodes[at(key)]!.y);

  it("is a person's own map: the person at the centre as their fingerprint, the rings named as the Connections map names them", () => {
    expect(open.kind).toBe("ego");
    expect(open.ego).toBe(YOU);
    expect(open.nodes[YOU]).toMatchObject({ k: YOU, x: 0, y: 0, ego: true, label: "You", tone: themes[0]!.rgb });
    expect(open.rings.map((r) => [r.label, r.n])).toEqual([["Closest", 1], ["Regular", 3], ["Occasional", 1]]);
    expect(open.rings.map((r) => r.r)).toEqual([...RINGS]);
    expect(RING_WORDS).toEqual(["Closest", "Regular", "Occasional"]);
    expect(open.focus).toBeNull();
  });

  it("sets each co-author on their ring, named, counted and in the colour of the theme of the person's own work", () => {
    expect(open.nodes.slice(1).map((n) => n.label)).toEqual(map.nodes.map((n) => n.short));
    // On the map a name is written without its initials.
    const printed = buildCoAuthorMap({ people: [{ ...who("duarte i", 5), name: "Duarte I" }, { ...who("okafor cn", 4), name: "Okafor CN" }, { ...who("brandt l", 3), name: "Brandt L" }], papers: [] })!;
    expect(coAuthorScene(printed, themes, null).nodes.slice(1).map((n) => n.label).sort()).toEqual(["Brandt", "Duarte", "Okafor"]);
    expect(far(open, "a")).toBeCloseTo(RINGS[0]!);
    expect(far(open, "b")).toBeCloseTo(RINGS[1]!);
    expect(far(open, "e")).toBeCloseTo(RINGS[2]!);
    expect(open.nodes[at("a")]).toMatchObject({ sub: "12 papers", tone: themes[0]!.rgb, lit: true });
    expect(open.nodes[at("e")]).toMatchObject({ sub: "1 paper", tone: NO_THEME });
    expect(open.nodes[at("a")]!.r).toBeGreaterThan(open.nodes[at("d")]!.r);
    expect(toneOfTheme(themes, 7)).toEqual(NO_THEME);
    // With no themes at all the picture is still drawn.
    expect(coAuthorScene(map, [], null).nodes[YOU]!.tone).toEqual(NO_THEME);
  });

  it("joins the person to everyone, and keeps the lines between co-authors back until one of them is pointed at or selected", () => {
    const mine = open.edges.filter((e) => e.a === YOU);
    expect(mine).toHaveLength(map.nodes.length);
    expect(mine.every((e) => e.on && e.lit && !e.among)).toBe(true);
    expect(mine.find((e) => e.b === at("a"))).toMatchObject({ co: 12, level: 3 });
    expect(mine.find((e) => e.b === at("e"))).toMatchObject({ co: 1, level: 1 });
    const among = open.edges.filter((e) => e.among);
    expect(among.map((e) => e.co)).toEqual([6, 3, 2]);
    expect(among.some((e) => e.on)).toBe(false);
    expect(among.some((e) => e.a === YOU || e.b === YOU)).toBe(false);
  });

  it("with someone selected, lights them and the ones on the same papers, and draws their lines", () => {
    const picked = coAuthorScene(map, themes, "c");
    expect(picked.focus).toEqual({ a: YOU, b: at("c"), miss: false });
    expect(picked.nodes[at("c")]!.chosen).toBe(true);
    expect(["a", "b", "c", "d", "e"].map((k) => picked.nodes[at(k)]!.lit)).toEqual([true, false, true, true, false]);
    expect(picked.edges.filter((e) => e.among && e.on).map((e) => e.co)).toEqual([6, 2]);
    expect(picked.edges.filter((e) => e.a === YOU && e.lit).map((e) => e.b)).toEqual([at("c")]);
    // A step from the open picture, not another picture: the engine moves to it instead of starting again.
    expect(picked.key).toBe(open.key);
    expect(picked.nodes.map((n) => [n.x, n.y])).toEqual(open.nodes.map((n) => [n.x, n.y]));
    // A name that is not on the map selects nothing.
    expect(coAuthorScene(map, themes, "nobody").focus).toBeNull();
  });
});
