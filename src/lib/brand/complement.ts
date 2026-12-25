/**
 * Prospera's mark, "Complement": a stem and a ring that together make a
 * lowercase p. The stem is the approach (time running toward a date). The ring
 * is one arc for each research theme, starting where it meets the stem and
 * running clockwise, each as long as that theme's share of the largest theme.
 *
 * Pure geometry: numbers in, SVG path data out. No React, no DOM. The
 * components in `components/brand/prospera-logo.tsx` and the script that
 * writes the image files (`scripts/brand-assets.ts`) both draw from here, so
 * the logo has one definition.
 */

/** Theme shares, largest first, each between 0 and 1. Up to four are drawn. */
export type RingShares = readonly number[];

/** Prospera's own ring: what the logo shows wherever it is not drawn for a person. */
export const BRAND_RING: RingShares = [1, 1, 0.72, 0.34];

/** The shortest arc a theme with any share gets, as a share. Below this a rounded stroke end is all that would show. */
export const MIN_SHARE = 0.06;

/** The ring's colors on the dark ground (Orbit's four theme colors) and deepened for a light page. */
export const RING_COLORS = {
  night: ["#61edc5", "#76abff", "#b799ff", "#ffac78"],
  paper: ["#0b9a74", "#2f6fe0", "#7a4fe0", "#d2671f"],
} as const;

/** The stem and the letters. */
export const INK = { night: "#f1f4fa", paper: "#101826" } as const;

/** The ground the app icon sits on. */
export const NIGHT = "#070b16";

const QUADRANT = 90;

const rad = (deg: number) => (deg * Math.PI) / 180;
const at = (cx: number, cy: number, r: number, deg: number): [number, number] => [cx + r * Math.cos(rad(deg)), cy + r * Math.sin(rad(deg))];
/** Two decimals, no trailing zeros: what the path data is written with. */
const n = (v: number) => (+v.toFixed(2)).toString();

/** A clockwise arc from `a0` to `a1`, in degrees, 0 at three o'clock. */
function arc(cx: number, cy: number, r: number, a0: number, a1: number): string {
  const [x0, y0] = at(cx, cy, r, a0);
  const [x1, y1] = at(cx, cy, r, a1);
  const sweep = (((a1 - a0) % 360) + 360) % 360;
  return `M${n(x0)} ${n(y0)}A${n(r)} ${n(r)} 0 ${sweep > 180 ? 1 : 0} 1 ${n(x1)} ${n(y1)}`;
}

/** A whole circle, as path data, so the letters can share one path. */
function circle(cx: number, cy: number, r: number): string {
  return `M${n(cx - r)} ${n(cy)}A${n(r)} ${n(r)} 0 1 0 ${n(cx + r)} ${n(cy)}A${n(r)} ${n(r)} 0 1 0 ${n(cx - r)} ${n(cy)}`;
}

/**
 * Pure. Theme weights (paper counts, say) as ring shares: largest first, each
 * divided by the largest, at most four, and nothing negative or not a number.
 * An empty or all-zero list gives the brand's ring, so a person with no themes
 * yet still gets a whole letter.
 */
export function sharesFromWeights(weights: readonly number[]): RingShares {
  const kept = weights.filter((w) => Number.isFinite(w) && w > 0).sort((a, b) => b - a).slice(0, 4);
  if (kept.length === 0) return BRAND_RING;
  return kept.map((w) => w / kept[0]);
}

/**
 * Pure. Where theme `k`'s arc starts and ends, in degrees. Each theme has a
 * quarter of the ring, less `gap` degrees at either end; the first quarter
 * starts at the stem (nine o'clock).
 */
export function arcSpan(k: number, share: number, gap: number): [number, number] {
  const start = 180 + k * QUADRANT + gap;
  return [start, start + (QUADRANT - 2 * gap) * Math.max(MIN_SHARE, Math.min(1, share))];
}

/** Pure. One path per theme, in order; `null` for a theme with no share, so colors keep their place. */
export function ringArcs(cx: number, cy: number, r: number, shares: RingShares, gap: number): Array<string | null> {
  return shares.slice(0, 4).map((share, k) => {
    if (!(share > 0)) return null;
    const [a0, a1] = arcSpan(k, share, gap);
    return arc(cx, cy, r, a0, a1);
  });
}

export type SymbolCut = "full" | "mid" | "small";

/** The symbol is drawn three ways: as designed, heavier for 25 to 40 px, and simplified for 24 px and below. */
const SYMBOL_CUTS: Record<SymbolCut, { r: number; stroke: number; cx: number; cy: number; drop: number; gap: number }> = {
  full: { r: 29.5, stroke: 7.5, cx: 60, cy: 46.5, drop: 103, gap: 12 },
  mid: { r: 28.5, stroke: 9.5, cx: 60, cy: 45.5, drop: 102, gap: 14 },
  small: { r: 26.5, stroke: 13, cx: 61, cy: 43, drop: 101, gap: 17 },
};

/** Pure. Which cut suits a symbol drawn this many pixels tall. */
export function symbolCutFor(px: number): SymbolCut {
  return px <= 24 ? "small" : px <= 40 ? "mid" : "full";
}

export type MarkGeometry = {
  /** The drawing's box: `minX minY width height`, tight to the strokes. */
  viewBox: string;
  width: number;
  height: number;
  strokeWidth: number;
  /** One arc per theme; `null` where a theme has no share. */
  arcs: Array<string | null>;
  /** Everything drawn in ink, as one path. Draw it after the arcs. */
  ink: string;
};

/** Pure. The standalone symbol. */
export function symbolGeometry(cut: SymbolCut = "full", shares: RingShares = BRAND_RING): MarkGeometry {
  const c = SYMBOL_CUTS[cut];
  const half = c.stroke / 2;
  const left = c.cx - c.r;
  const top = c.cy - c.r;
  const width = 2 * c.r + c.stroke;
  const height = c.drop - top + c.stroke;
  return {
    viewBox: `${n(left - half)} ${n(top - half)} ${n(width)} ${n(height)}`,
    width,
    height,
    strokeWidth: c.stroke,
    arcs: ringArcs(c.cx, c.cy, c.r, shares, c.gap),
    ink: `M${n(left)} ${n(top)}V${n(c.drop)}`,
  };
}

export type WordmarkCut = "full" | "mid";

/** The wordmark as designed, and a heavier cut for when it is drawn under about 28 px tall. */
const WORDMARK_CUTS: Record<WordmarkCut, { r: number; stroke: number }> = {
  full: { r: 29.5, stroke: 7.5 },
  mid: { r: 28.5, stroke: 9.5 },
};

/** Clear space after each letter of "prospera", edge to edge, in ring radii. */
const LETTERS: ReadonlyArray<readonly ["p" | "r" | "o" | "s" | "e" | "a", number]> = [
  ["p", 0.44],
  ["r", 0.2],
  ["o", 0.36],
  ["s", 0.46],
  ["p", 0.36],
  ["e", 0.46],
  ["r", 0.2],
  ["a", 0],
];

/**
 * Pure. The wordmark: "prospera" in lowercase, built from the symbol's two
 * parts. Every round letter is the ring; p, r and a add a stem. The first
 * letter is the symbol, so its ring is drawn from `shares`.
 *
 * `xHeightCenter` is how far down the box the middle of the letters sits, as a
 * fraction of the height. The two descenders pull the box's own middle below
 * it, so a caller centering the logo on a line of text shifts it by the
 * difference.
 */
export function wordmarkGeometry(cut: WordmarkCut = "full", shares: RingShares = BRAND_RING): MarkGeometry & { xHeightCenter: number } {
  const { r, stroke } = WORDMARK_CUTS[cut];
  const pad = stroke / 2 + 1;
  const cy = pad + r;
  const top = cy - r;
  const base = cy + r;
  const drop = base + r * 0.915;
  let x = pad;
  let arcs: Array<string | null> = [];
  const ink: string[] = [];

  LETTERS.forEach(([letter, gapAfter], i) => {
    const cx = x + r;
    if (letter === "p") {
      if (i === 0) arcs = ringArcs(cx, cy, r, shares, 12);
      else ink.push(circle(cx, cy, r));
      ink.push(`M${n(x)} ${n(top)}V${n(drop)}`);
      x = cx + r;
    } else if (letter === "r") {
      ink.push(`M${n(x)} ${n(top)}V${n(base)}`, arc(cx, cy, r, 180, 304));
      x = at(cx, cy, r, 304)[0];
    } else if (letter === "o") {
      ink.push(circle(cx, cy, r));
      x = cx + r;
    } else if (letter === "s") {
      // Two half-height ovals, the upper open to the right and the lower open to the left.
      const rx = 0.6 * r;
      const ry = r / 2;
      const sx = x + rx;
      const a0 = rad(-36);
      const a1 = rad(144);
      ink.push(
        `M${n(sx + rx * Math.cos(a0))} ${n(cy - ry + ry * Math.sin(a0))}A${n(rx)} ${n(ry)} 0 1 0 ${n(sx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 1 ${n(sx + rx * Math.cos(a1))} ${n(cy + ry + ry * Math.sin(a1))}`,
      );
      x = sx + rx;
    } else if (letter === "e") {
      const [ex, ey] = at(cx, cy, r, 40);
      ink.push(`M${n(cx - r)} ${n(cy)}H${n(cx + r)}A${n(r)} ${n(r)} 0 1 0 ${n(ex)} ${n(ey)}`);
      x = cx + r;
    } else {
      ink.push(circle(cx, cy, r), `M${n(cx + r)} ${n(top)}V${n(base)}`);
      x = cx + r;
    }
    if (gapAfter) x += gapAfter * r + stroke;
  });

  const width = x + pad;
  const height = drop + pad;
  return { viewBox: `0 0 ${n(width)} ${n(height)}`, width, height, strokeWidth: stroke, arcs, ink: ink.join(""), xHeightCenter: cy / height };
}

export type MarkTone = "night" | "paper" | "mono";

/**
 * Pure. A mark as a standalone SVG document, for the files that cannot be
 * React (the favicon, the PNG renders). `mono` draws everything in `ink`.
 */
export function markSvg(g: MarkGeometry, tone: MarkTone, opts: { ink?: string; height?: number } = {}): string {
  const ink = opts.ink ?? (tone === "mono" ? "currentColor" : INK[tone]);
  const colors: readonly string[] = tone === "mono" ? [ink, ink, ink, ink] : RING_COLORS[tone];
  const size = opts.height ? ` width="${n((opts.height * g.width) / g.height)}" height="${n(opts.height)}"` : "";
  const arcs = g.arcs.map((d, k) => (d ? `<path d="${d}" stroke="${colors[k]}"/>` : "")).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${g.viewBox}"${size} fill="none" stroke-width="${n(g.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round">${arcs}<path d="${g.ink}" stroke="${ink}"/></svg>`;
}
