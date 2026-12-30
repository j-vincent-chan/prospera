/**
 * The co-author map as a picture for the engine that draws the Connections
 * maps (`components/orbit/connections/map-engine.ts`), so "All co-authors"
 * and "Within Prospera" are one drawing: the person at the centre as their
 * own fingerprint, the people around them on the same three rings, and the
 * same lines.
 *
 * What differs is what is known. A co-author is a name PubMed prints, not a
 * person Prospera holds: there is no group to colour them by, so the colour
 * is the theme of the person's *own* work most of their papers together are
 * in; and a line between two co-authors counts only the person's papers the
 * two are both on.
 *
 * Pure. The rings and the places on them are the Connections map's own
 * (`egoLayout`).
 */
import type { Rgb } from "@/lib/orbit/atlas/geometry";
import type { CoAuthorMap } from "@/lib/orbit/coauthors/map";
import type { Scene, SceneEdge, SceneNode } from "@/lib/orbit/connections/model";
import { egoLayout } from "@/lib/orbit/connections/netcalc";

/** The rings, from the centre out: the Connections map's own words. */
export const RING_WORDS = ["Closest", "Regular", "Occasional"] as const;
/** The colour of a co-author whose papers with the person are in no theme. */
export const NO_THEME: Rgb = [138, 147, 166];
/** The person's own place in the picture. A co-author's is their place in `map.nodes`, plus one. */
export const YOU = 0;

const papersN = (c: number): string => `${c.toLocaleString("en-US")} ${c === 1 ? "paper" : "papers"}`;

/** The colour of one of the person's themes, or the grey for none. */
export const toneOfTheme = (themes: ReadonlyArray<{ rgb: Rgb }>, theme: number | null): Rgb => (theme != null && themes[theme] ? themes[theme]!.rgb : NO_THEME);

/** A co-author's place in the picture, or 0 where they are not on the map. */
export const placeOf = (map: CoAuthorMap, key: string | null): number => (key == null ? 0 : map.nodes.findIndex((n) => n.key === key) + 1);

/**
 * Pure. `picked` is the co-author whose papers are open: they, and the ones
 * on the same papers, stay lit, and their lines to those people are drawn.
 */
export function coAuthorScene(map: CoAuthorMap, themes: ReadonlyArray<{ rgb: Rgb }>, picked: string | null): Scene {
  const rows = map.nodes.map((n, i) => ({ k: i + 1, ring: n.ring as number, sector: n.theme ?? -1 }));
  const lay = egoLayout(rows, []);
  const at = placeOf(map, picked);
  const near = new Set<number>();
  if (at) for (const l of map.links) if (l.a === picked || l.b === picked) near.add(placeOf(map, l.a === picked ? l.b : l.a));
  const lit = (k: number): boolean => !at || k === at || near.has(k);

  const nodes: SceneNode[] = [{ k: YOU, g: -1, x: 0, y: 0, r: 30, tone: themes[0]?.rgb ?? NO_THEME, tone2: null, hollow: false, ring: false, label: "You", sub: "", lit: true, pri: 10, ego: true }];
  const edges: SceneEdge[] = [];
  map.nodes.forEach((n, i) => {
    const k = i + 1;
    const p = lay.pos.get(k) ?? [0, 0];
    nodes.push({ k, g: -1, x: p[0], y: p[1], r: 4.5 + 6.5 * Math.sqrt(Math.min(n.papers, 40) / 40), tone: toneOfTheme(themes, n.theme), tone2: null, hollow: false, ring: false, chosen: k === at, label: n.short, sub: papersN(n.papers), lit: lit(k), pri: k === at ? 10 : 6 - n.ring + Math.min(0.99, n.papers / 60) });
    edges.push({ a: YOU, b: k, kind: "papers", level: 3 - n.ring, co: n.papers, on: true, lit: !at || k === at, focus: !!at && k === at, tone: null });
  });
  // The papers of the person's that two of them are both on: drawn for the one whose papers are open, or while one of the two is pointed at.
  for (const l of map.links) {
    const [a, b] = [placeOf(map, l.a), placeOf(map, l.b)];
    const mine = !!at && (a === at || b === at);
    edges.push({ a, b, kind: "papers", level: 1, co: l.papers, on: mine, lit: !at || mine, among: true, tone: null });
  }
  const reach = lay.rings[lay.last]! + 0.7;
  return {
    kind: "ego",
    key: "coauthors",
    nodes,
    edges,
    discs: [],
    bands: [],
    rings: lay.rings.slice(0, lay.last + 1).map((r, k) => ({ r, label: RING_WORDS[k]!, n: rows.filter((x) => x.ring === k).length })),
    ego: YOU,
    fit: [-reach, -reach, reach, reach],
    home: [-reach, -reach, reach, reach],
    pad: 0,
    focus: at ? { a: YOU, b: at, miss: false } : null,
    say: "",
  };
}
