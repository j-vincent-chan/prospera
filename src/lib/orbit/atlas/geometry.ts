/**
 * The fingerprint's geometry, as Atlas draws it (ported from Atlas v2,
 * `assets/core.js`: `geo`, `glyph`, `probe`, and the palette file). Pure:
 * a person's themes and accepted papers in, angles and counts out. Nothing
 * here touches the page or a database.
 *
 * The picture: the angle is the theme, the ring is the year (the oldest at
 * the centre), a dash is a paper, and the brightest dashes are papers the
 * person led. It says what the record shows. It does not measure fit.
 */

/** Atlas's dark palette: seven hues in four shades (0 to 27), then 28 the dust, 29 the light that flows along a line, 30 the accent. */
export const ATLAS_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [100, 215, 170], [46, 170, 127], [179, 242, 213], [13, 137, 99],
  [145, 193, 254], [91, 148, 221], [207, 227, 254], [67, 118, 182],
  [223, 185, 86], [178, 141, 33], [246, 223, 168], [144, 112, 12],
  [254, 165, 114], [206, 121, 71], [254, 216, 196], [169, 94, 48],
  [201, 172, 254], [158, 127, 211], [230, 218, 255], [127, 99, 174],
  [66, 210, 240], [22, 163, 189], [171, 238, 255], [0, 131, 153],
  [250, 155, 201], [202, 112, 157], [255, 211, 230], [166, 86, 126],
  [169, 180, 204], [172, 202, 242], [138, 162, 255],
];
/** The grey of "Other topics", and of the dust around a picture. */
export const DUST = 28;
/** The light that flows along a line on the map. */
export const FLOW = 29;
/** The hues a named theme can take: the first shade of each of the seven. */
export const THEME_HUES = [0, 4, 8, 12, 16, 20, 24] as const;

/** The curl of the rings, the gap between slices, and the empty wedge the year axis sits in. */
export const TW = 0.5;
export const GAP = 0.09;
export const AXIS = 0.3;

export type Rgb = readonly [number, number, number];

export type AtlasTheme = {
  name: string;
  /** The theme's colour. Atlas chooses it (themes in one field share a hue); it was chosen for a dark background. */
  rgb: Rgb;
  /** The catch-all slice ("Other topics"). It is drawn, and never named as a theme. */
  other?: boolean;
};

export type AtlasPaper = {
  pmid: string;
  title: string;
  journal: string | null;
  year: number | null;
  /** Index into the person's themes; -1 when the paper has no theme. */
  k: number;
  /** The person led it: first, last or corresponding author. */
  led: boolean;
  /** Only accepted papers are drawn: ones confirmed as this person's. */
  decision: "accept" | "uncertain" | "reject";
};

export type FingerprintPerson = { id: string; /** What the drawing is seeded with. Atlas uses the digits of its own id for the person, so the same number draws the same picture. Without one the id is hashed. */ seed?: number; themes: readonly AtlasTheme[]; papers: readonly AtlasPaper[] };

export type LivePaper = AtlasPaper & { year: number };

export type Geo = {
  th: readonly AtlasTheme[];
  /** The papers that are drawn: accepted, dated, and in a theme. */
  live: LivePaper[];
  /** Per theme: papers, papers led, first and last year. */
  n: number[];
  led: number[];
  ys: number[];
  ye: number[];
  first: number;
  last: number;
  /** Per theme: where its slice starts and ends, in radians from the top, before the curl. */
  arcs: Array<[number, number]>;
  years: number[];
  /** Themes by size, largest first; `named` leaves out "Other topics" and empty themes. */
  order: number[];
  named: number[];
  /** Accepted papers in one theme in one year. */
  cnt: (k: number, year: number) => number;
};

/** Pure. The geometry of one person's fingerprint. */
export function geo(P: FingerprintPerson): Geo {
  const th = P.themes;
  const live = P.papers.filter((p): p is LivePaper => p.decision === "accept" && !!p.year && p.k >= 0 && p.k < th.length);
  const n = th.map(() => 0);
  const led = th.map(() => 0);
  const ys = th.map(() => 9999);
  const ye = th.map(() => 0);
  const cm = new Map<number, number>();
  let first = 9999;
  let last = 0;
  for (const p of live) {
    n[p.k]!++;
    if (p.led) led[p.k]!++;
    if (p.year < ys[p.k]!) ys[p.k] = p.year;
    if (p.year > ye[p.k]!) ye[p.k] = p.year;
    if (p.year < first) first = p.year;
    if (p.year > last) last = p.year;
    const id = p.k * 10000 + p.year;
    cm.set(id, (cm.get(id) ?? 0) + 1);
  }
  if (!live.length) first = last = 0;
  const free = Math.PI * 2 - GAP * th.length - AXIS;
  let a = 0;
  const arcs = th.map((_, k): [number, number] => {
    const a0 = a;
    const a1 = a + (free * n[k]!) / (live.length || 1);
    a = a1 + GAP;
    return [a0, a1];
  });
  const years: number[] = [];
  for (let y = first; y <= last && first; y++) years.push(y);
  const bySize = (x: number, y: number) => n[y]! - n[x]!;
  return {
    th, live, n, led, ys, ye, first, last, arcs, years,
    order: th.map((_, k) => k).sort(bySize),
    named: th.map((_, k) => k).filter((k) => !th[k]!.other && n[k]! > 0).sort(bySize),
    cnt: (k, year) => cm.get(k * 10000 + year) ?? 0,
  };
}

/** Pure. How far out a year's ring sits: 0.14 at the first year, 1 at the last. */
export function ringOf(G: Pick<Geo, "first" | "last">, year: number): number {
  return 0.14 + (0.86 * (year - G.first)) / Math.max(1, G.last - G.first);
}

export const hexOf = (c: Rgb): string => `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
/** Pure. "#64D7AA" to its three numbers. Anything else is the dust grey, so a missing colour never breaks a picture. */
export function rgbFromHex(hex: string | null | undefined): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex ?? "").trim());
  if (!m) return ATLAS_PALETTE[DUST]!;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** Pure. A colour for the k-th named theme of a person whose themes came without colours: the seven hues in turn, then their second shades. */
export const themeRgb = (k: number): Rgb => ATLAS_PALETTE[(THEME_HUES[k % THEME_HUES.length]! + (Math.floor(k / THEME_HUES.length) % 4)) as number]!;
const rgbOf = (ci: number): string => ATLAS_PALETTE[ci]!.join(",");

/** A plain grey ring, for someone with no accepted paper to group. */
export const PLAIN_GLYPH = `conic-gradient(from 28.6deg,rgba(${rgbOf(DUST)},.45) 0deg 360deg)`;

/**
 * Pure. The small identity mark: the same slices and colours as the full
 * fingerprint, as a CSS conic gradient. A ring is cut out of it by the
 * element's mask.
 */
export function glyph(P: FingerprintPerson): string {
  const G = geo(P);
  if (!G.live.length) return PLAIN_GLYPH;
  const deg = (r: number) => `${((r * 180) / Math.PI).toFixed(1)}deg`;
  const seg: string[] = [];
  let at = 0;
  G.th.forEach((t, k) => {
    const [a0, a1] = G.arcs[k]!;
    if (a1 <= a0) return;
    if (a0 > at) seg.push(`transparent ${deg(at)} ${deg(a0)}`);
    seg.push(`${hexOf(t.rgb)} ${deg(a0)} ${deg(a1)}`);
    at = a1;
  });
  seg.push(`transparent ${deg(at)} 360deg`);
  return `conic-gradient(from 28.6deg,${seg.join(",")})`;
}

/** Pure. Which theme and year the pointer is on: dx, dy from the centre, R the radius in pixels. Null off the picture. */
export function probe(G: Geo, dx: number, dy: number, R: number): { k: number; y: number } | null {
  const r = Math.hypot(dx, dy) / (R || 1);
  if (!G.live.length || r <= 0.1 || r >= 1.06) return null;
  let d = Math.atan2(dy, dx) + Math.PI / 2 - TW * r;
  d = ((d % 6.2832) + 6.2832) % 6.2832;
  const k = G.arcs.findIndex((q) => d >= q[0] && d <= q[1]);
  if (k < 0) return null;
  return { k, y: Math.max(G.first, Math.min(G.last, Math.round(G.first + ((r - 0.14) / 0.86) * (G.last - G.first)))) };
}

/** Pure. What the line under the picture says for the theme and year under the pointer. */
export type FingerprintLabel = { k: number; name: string; rgb: Rgb; /** Percent of the figure's box. */ x: number; y: number; /** 1 right of the ring, -1 left, 0 above or below. */ side: -1 | 0 | 1; /** 1 below the centre, -1 above. */ vs: -1 | 1 };

/** Pure. Where each theme's name sits around the ring, in percent of the figure's box, with names on one side kept from overlapping. */
export function fingerprintLabels(G: Geo): FingerprintLabel[] {
  const labs: FingerprintLabel[] = G.th
    .map((t, k) => ({ t, k }))
    .filter((l) => G.n[l.k]! > 0)
    .map((l) => {
      const am = (G.arcs[l.k]![0] + G.arcs[l.k]![1]) / 2 - Math.PI / 2 + TW;
      const cx = Math.cos(am);
      const sy = Math.sin(am);
      const side: -1 | 0 | 1 = cx > 0.35 ? 1 : cx < -0.35 ? -1 : 0;
      const rr = side ? 47 : 51;
      return { k: l.k, name: l.t.name, rgb: l.t.rgb, x: 50 + cx * rr, y: 50 + sy * rr, side, vs: sy >= 0 ? 1 : -1 };
    });
  for (const sd of [1, -1] as const) {
    const g = labs.filter((l) => l.side === sd).sort((a, c) => a.y - c.y);
    for (let i = 1; i < g.length; i++) if (g[i]!.y < g[i - 1]!.y + 14) g[i]!.y = g[i - 1]!.y + 14;
  }
  return labs;
}

export function fingerprintReadout(G: Geo, at: { k: number; y: number } | null): string | null {
  if (!at || !G.th[at.k]) return null;
  const c = G.cnt(at.k, at.y);
  return `${G.th[at.k]!.name} · ${at.y} · ${c} accepted ${c === 1 ? "paper" : "papers"}`;
}
