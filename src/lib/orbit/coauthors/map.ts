/**
 * The map of a person's co-authors (owner's request, 2026-12-30): the people
 * they have written with most, set round them. Pure, and worked out on the
 * server, so the same papers always draw the same picture.
 *
 *   - **Who is on it**: the `MAP_NODES` co-authors with the most papers
 *     together. The rest are in the list under it.
 *   - **How close**: more papers together sits nearer the person. The scale
 *     is by ratio, so that one long collaboration does not push everyone
 *     else to the edge.
 *   - **Where round the circle**: beside the others who share the same
 *     theme of the person's own work, the theme most of their papers
 *     together are in. Nothing is known of a co-author's own field: the
 *     theme is the person's.
 *   - **Lines**: two co-authors are joined where they are together on
 *     several of *the person's* papers. What the two have written apart from
 *     the person is not known here, and the page says so. The fewest lines
 *     that keep the picture readable are drawn: the bar is raised until no
 *     more than `MOST_LINES` pass it.
 *
 * A name is what PubMed prints, as in the list (`model.ts`).
 */

export const MAP_NODES = 48;
/** Fewer co-authors than this are a list, not a map. */
export const MAP_MIN = 3;
export const MOST_LINES = 70;
/** How many of a co-author's companions are named when they are selected. */
export const MOST_WITH = 6;
/** Degrees left open at the top, where the rings are numbered, and between two themes. */
const TOP_GAP = 30;
const GROUP_GAP = 5;
/** The nearest a co-author sits to the centre, as a part of the way to the rim. */
const NEAREST = 0.26;

export type MapNode = {
  key: string;
  name: string;
  papers: number;
  /** The theme of the person's own work most of the papers together are in. Null where those papers have none. */
  theme: number | null;
  /** Degrees clockwise from the top. */
  angle: number;
  /** 1 at the rim, toward 0 at the centre. */
  at: number;
  /** Who else on the map is on the same papers of the person's, the most first. */
  with: Array<{ key: string; name: string; papers: number }>;
};
export type MapLink = { a: string; b: string; papers: number };
export type CoAuthorMap = {
  /** In order round the circle. */
  nodes: MapNode[];
  links: MapLink[];
  /** The circles that say what a distance means. */
  rings: Array<{ papers: number; at: number }>;
  /** Each theme's part of the circle, in degrees. */
  groups: Array<{ theme: number | null; count: number; from: number; to: number }>;
  /** A line means at least this many of the person's papers. Null where no line is drawn. */
  linkAt: number | null;
  /** "The 48 people you have written with most, of 412." */
  line: string;
  /** What a line means, or why there is none. */
  lines: string;
};

/** What the map needs of one co-author beyond the list's row. */
export type MapSource = { key: string; name: string; papers: number; /** Papers together by theme of the person's work. */ themes: ReadonlyMap<number, number> };

const NICE = [1, 2, 3, 5, 10, 20, 30, 50, 100, 200, 500, 1000];
const n = (v: number): string => v.toLocaleString("en-US");
const pairKey = (a: string, b: string): string => (a < b ? `${a}\n${b}` : `${b}\n${a}`);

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
  const byTheme = new Map<number | null, MapSource[]>();
  for (const p of picked) {
    const k = themeOf(p);
    byTheme.set(k, [...(byTheme.get(k) ?? []), p]);
  }
  const themes = Array.from(byTheme.keys()).sort((a, b) => (a ?? Infinity) - (b ?? Infinity));

  // Within a theme, each is set beside the one they share most papers with.
  const chain = (group: MapSource[]): MapSource[] => {
    const left = [...group];
    const out = [left.shift()!];
    while (left.length) {
      const last = out[out.length - 1]!;
      let at = 0;
      for (let i = 1; i < left.length; i += 1) if (shared(last.key, left[i]!.key) > shared(last.key, left[at]!.key)) at = i;
      out.push(left.splice(at, 1)[0]!);
    }
    return out;
  };

  const [lo, hi] = [picked[picked.length - 1]!.papers, picked[0]!.papers];
  const atOf = (papers: number): number => (hi === lo ? 0.62 : 1 - (1 - NEAREST) * (Math.log(papers / lo) / Math.log(hi / lo)));

  const step = (360 - TOP_GAP - GROUP_GAP * (themes.length - 1)) / picked.length;
  let angle = TOP_GAP / 2;
  const nodes: MapNode[] = [];
  const groups: CoAuthorMap["groups"] = [];
  for (const theme of themes) {
    const group = chain(byTheme.get(theme)!);
    groups.push({ theme, count: group.length, from: angle, to: angle + group.length * step });
    group.forEach((p, i) => {
      const others = picked.flatMap((o) => (o.key !== p.key && shared(p.key, o.key) >= 2 ? [{ key: o.key, name: nameOf.get(o.key)!, papers: shared(p.key, o.key) }] : []));
      nodes.push({ key: p.key, name: p.name, papers: p.papers, theme, angle: angle + (i + 0.5) * step, at: atOf(p.papers), with: others.sort((x, y) => y.papers - x.papers || x.name.localeCompare(y.name)).slice(0, MOST_WITH) });
    });
    angle += group.length * step + GROUP_GAP;
  }

  // The fewest papers a line stands for: two at least, and more where two would draw too many.
  const counts = Array.from(pairs.values()).filter((c) => c >= 2).sort((a, b) => b - a);
  const linkAt = counts.length ? Math.max(2, counts.length > MOST_LINES ? counts[MOST_LINES - 1]! + (counts[MOST_LINES]! === counts[MOST_LINES - 1]! ? 1 : 0) : 2) : null;
  const links: MapLink[] = linkAt == null ? [] : Array.from(pairs, ([key, papers]): MapLink => ({ a: key.split("\n")[0]!, b: key.split("\n")[1]!, papers })).filter((l) => l.papers >= linkAt).sort((x, y) => y.papers - x.papers || x.a.localeCompare(y.a) || x.b.localeCompare(y.b));

  const between = NICE.filter((v) => v > lo && v < hi);
  const marks = hi === lo ? [lo] : [lo, ...(between.length > 2 ? [between[Math.floor((between.length - 1) / 3)]!, between[Math.floor(((between.length - 1) * 2) / 3)]!] : between), hi];
  const rings = Array.from(new Set(marks)).map((papers) => ({ papers, at: atOf(papers) }));

  const total = input.people.length;
  return {
    nodes,
    links,
    rings,
    groups,
    linkAt,
    line: total > picked.length ? `The ${n(picked.length)} people you have written with most, of ${n(total)}. Everyone is in the list below.` : `The ${n(picked.length)} people you have written with.`,
    lines: linkAt == null ? "No two of them are together on more than one of your papers, so no lines are drawn." : links.length ? `A line joins two of them who are together on ${n(linkAt)} or more of your papers. What they have written without you is not known here.` : "No lines are drawn: too many of them are on the same papers of yours to tell apart.",
  };
}
