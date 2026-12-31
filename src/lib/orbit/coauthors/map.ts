/**
 * The map of a person's co-authors (owner's request, 2026-12-30): the people
 * they have written with most, set round them on the rings of the
 * Connections map ("Within Prospera"), so the two views read the same way.
 * Pure, and worked out on the server, so the same papers always draw the
 * same picture.
 *
 *   - **Who is on it**: the `MAP_NODES` co-authors with the most papers
 *     together (the owner's number, 2026-12-30: more names than that cannot
 *     be read on the rings). The rest are in the list under it.
 *   - **Which ring**: Closest, Regular or Occasional, by papers together.
 *     About a quarter are Closest and about a third Occasional. People with
 *     the same count are always on the same ring, so a ring can be empty.
 *   - **Where round the circle**: beside the others who share the same
 *     theme of the person's own work, the theme most of their papers
 *     together are in. Nothing is known of a co-author's own field: the
 *     theme is the person's.
 *     Within a theme each ring's people are spread out, so that names on
 *     one ring do not sit on top of each other.
 *   - **Lines**: two co-authors are joined where they are together on two
 *     or more of *the person's* papers. What the two have written apart from
 *     the person is not known here, and the page says so. The lines are
 *     shown for one co-author at a time.
 *
 * A name is what the list writes (`model.ts`). On the map it is the family
 * name alone, as the Connections map writes a last name (owner's request,
 * 2026-12-30), and the whole name where two people there share it.
 */

export const MAP_NODES = 16;
/** Fewer co-authors than this are a list, not a map. */
export const MAP_MIN = 3;
/** How many of a co-author's companions are named when they are selected. */
export const MOST_WITH = 6;
/** Two co-authors are joined where they are together on this many of the person's papers. */
export const LINK_AT = 2;
/** The inner ring holds about this part of the people, and the two inner rings together about this part. */
const CLOSEST = 0.25;
const REGULAR = 0.6;

export type MapRing = 0 | 1 | 2;
export type MapNode = {
  key: string;
  name: string;
  /** The name written on the map, as the Connections map writes one: the family name, and the whole name only where two people on the map share it. */
  short: string;
  papers: number;
  /** The theme of the person's own work most of the papers together are in. Null where those papers have none. */
  theme: number | null;
  /** 0 Closest, 1 Regular, 2 Occasional. */
  ring: MapRing;
  /** Who else on the map is on the same papers of the person's, the most first. */
  with: Array<{ key: string; name: string; papers: number }>;
};
export type MapLink = { a: string; b: string; papers: number };
export type CoAuthorMap = {
  /** In order round the circle: a theme's people side by side. */
  nodes: MapNode[];
  /** Every two on the map who are together on `LINK_AT` or more of the person's papers, the most first. */
  links: MapLink[];
  /** The rings that hold someone, from the centre out, with the most and the fewest papers together on each. */
  rings: Array<{ ring: MapRing; count: number; most: number; fewest: number }>;
  /** The themes on the map, in order round the circle. */
  groups: Array<{ theme: number | null; count: number }>;
  /** "The 16 people you have written with most, of 412." */
  line: string;
  /** What a line means, or why there is none. */
  lines: string;
};

/** What the map needs of one co-author beyond the list's row. */
export type MapSource = { key: string; /** The name the page writes. */ name: string; /** As PubMed prints it ("Duarte I"), where `name` is fuller. */ printed?: string; papers: number; /** Papers together by theme of the person's work. */ themes: ReadonlyMap<number, number> };

/** "Duarte I" → "Duarte": the name without the initials PubMed prints after it. A name with no initials is left as it is. */
export function familyOf(printed: string): string {
  const words = printed.trim().split(/\s+/);
  const last = (words[words.length - 1] ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return words.length > 1 && /^[A-Z]{1,4}$/.test(last) ? words.slice(0, -1).join(" ") : words.join(" ");
}

const n = (v: number): string => v.toLocaleString("en-US");
const pairKey = (a: string, b: string): string => (a < b ? `${a}\n${b}` : `${b}\n${a}`);

/**
 * Pure. Which ring each of these sits on, given their papers together, the
 * most first. People with the same count share a ring: the inner ring takes
 * whole counts until it holds about a quarter, the middle one until the two
 * hold about three in five, and each takes at least one count.
 */
export function ringsOf(papers: readonly number[]): MapRing[] {
  const out: MapRing[] = [];
  const full = [Math.floor(papers.length * CLOSEST) + 1, Math.floor(papers.length * REGULAR) + 1];
  let ring: MapRing = 0;
  let began = 0;
  for (let i = 0; i < papers.length; ) {
    let j = i;
    while (j < papers.length && papers[j] === papers[i]) j += 1;
    if (ring < 2 && i > began && j > full[ring]!) {
      ring = (ring + 1) as MapRing;
      began = i;
    }
    for (let k = i; k < j; k += 1) out.push(ring);
    i = j;
  }
  return out;
}

/**
 * Pure. `people` is everyone, the most papers together first. `papers` is,
 * for each of the person's papers that was read, the co-authors on it.
 * Null where there are too few to draw.
 */
export function buildCoAuthorMap(input: { people: readonly MapSource[]; papers: ReadonlyArray<readonly string[]> }): CoAuthorMap | null {
  const picked = input.people.slice(0, MAP_NODES);
  if (picked.length < MAP_MIN) return null;
  const on = new Set(picked.map((p) => p.key));
  const nameOf = new Map(picked.map((p) => [p.key, p.name]));
  const families = new Map<string, number>();
  const familyFor = (p: MapSource): string => familyOf(p.printed ?? p.name);
  for (const p of picked) families.set(familyFor(p).toLowerCase(), (families.get(familyFor(p).toLowerCase()) ?? 0) + 1);
  const shortOf = (p: MapSource): string => (families.get(familyFor(p).toLowerCase()) === 1 ? familyFor(p) : p.name);

  // How many of the person's papers each two are on together.
  const pairs = new Map<string, number>();
  for (const paper of input.papers) {
    const here = paper.filter((k) => on.has(k));
    for (let i = 0; i < here.length; i += 1) for (let j = i + 1; j < here.length; j += 1) pairs.set(pairKey(here[i]!, here[j]!), (pairs.get(pairKey(here[i]!, here[j]!)) ?? 0) + 1);
  }
  const shared = (a: string, b: string): number => pairs.get(pairKey(a, b)) ?? 0;

  const themeOf = (p: MapSource): number | null => {
    let best: number | null = null;
    let most = 0;
    for (const [k, count] of Array.from(p.themes).sort((x, y) => x[0] - y[0])) if (k >= 0 && count > most) [best, most] = [k, count];
    return best;
  };
  const ringAt = ringsOf(picked.map((p) => p.papers));
  const ringOf = new Map(picked.map((p, i) => [p.key, ringAt[i]!]));

  const byTheme = new Map<number | null, MapSource[]>();
  for (const p of picked) {
    const k = themeOf(p);
    byTheme.set(k, [...(byTheme.get(k) ?? []), p]);
  }
  // The theme with the most papers together comes first round the circle, and the papers in no theme last.
  const weight = (k: number | null): number => byTheme.get(k)!.reduce((sum, p) => sum + p.papers, 0);
  const themes = Array.from(byTheme.keys()).sort((a, b) => (a == null ? 1 : 0) - (b == null ? 1 : 0) || weight(b) - weight(a) || (a ?? 0) - (b ?? 0));

  const nodes: MapNode[] = [];
  const groups: CoAuthorMap["groups"] = [];
  for (const theme of themes) {
    // Within a theme each ring's people are spread evenly along the theme's part of the circle, so that the closest are not all side by side with their names on top of each other.
    const along = new Map<string, number>();
    for (const ring of [0, 1, 2]) {
      const here = byTheme.get(theme)!.filter((p) => ringOf.get(p.key) === ring);
      here.forEach((p, j) => along.set(p.key, (j + 0.5) / here.length));
    }
    const group = [...byTheme.get(theme)!].sort((a, b) => along.get(a.key)! - along.get(b.key)! || ringOf.get(a.key)! - ringOf.get(b.key)!);
    groups.push({ theme, count: group.length });
    for (const p of group) {
      const others = picked.flatMap((o) => (o.key !== p.key && shared(p.key, o.key) >= LINK_AT ? [{ key: o.key, name: nameOf.get(o.key)!, papers: shared(p.key, o.key) }] : []));
      nodes.push({ key: p.key, name: p.name, short: shortOf(p), papers: p.papers, theme, ring: ringOf.get(p.key)!, with: others.sort((x, y) => y.papers - x.papers || x.name.localeCompare(y.name)).slice(0, MOST_WITH) });
    }
  }

  const links: MapLink[] = Array.from(pairs, ([key, papers]): MapLink => ({ a: key.split("\n")[0]!, b: key.split("\n")[1]!, papers }))
    .filter((l) => l.papers >= LINK_AT)
    .sort((x, y) => y.papers - x.papers || x.a.localeCompare(y.a) || x.b.localeCompare(y.b));

  const rings = ([0, 1, 2] as const).flatMap((ring) => {
    const here = picked.filter((p) => ringOf.get(p.key) === ring).map((p) => p.papers);
    return here.length ? [{ ring, count: here.length, most: Math.max(...here), fewest: Math.min(...here) }] : [];
  });

  const total = input.people.length;
  return {
    nodes,
    links,
    rings,
    groups,
    line: total > picked.length ? `The ${n(picked.length)} people you have written with most, of ${n(total)}. Everyone is in the list below.` : `The ${n(picked.length)} people you have written with.`,
    lines: links.length ? `Point at or select someone to see who else is on those papers: a line joins two who are together on ${n(LINK_AT)} or more of your papers. What they have written without you is not known here.` : "No two of them are together on more than one of your papers, so no lines are drawn between them.",
  };
}
