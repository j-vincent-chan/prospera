/**
 * Where the particles of the sign-in page's drawing sit: the logo's first
 * letter, laid out the way an investigator's ring is (`orbit/people/
 * atlas-engine.ts`). Pure: a seed in, positions out. The engine beside this
 * file moves the particles to these places and draws them.
 *
 * The shape is the logo's own (`lib/brand/complement.ts`): a ring of four
 * arcs, one per theme, each starting where the one before ended and running
 * clockwise from the stem, each as long as that theme's share; and the stem
 * down the ring's left side. Around the logo's line run fainter ridges with
 * brighter dashes on them, as a person's years and papers do, and a ring of
 * dust beyond.
 *
 * Positions are in ring radii from the ring's centre, y downward.
 */
import { BRAND_RING, arcSpan } from "@/lib/brand/complement";
import { rng } from "@/components/orbit/people/atlas-engine";

/** Degrees left clear at each end of an arc's quarter. The logo leaves more; its line is far thicker for its size. */
export const MARK_GAP = 7;
/** The stem runs from the top of the ring to this far below the centre, fading as it goes. */
export const STEM_END = 1.2;
/** The furthest any particle rests from the centre: the outer edge of the dust. */
export const MARK_REACH = 1.38;

/** The ridges, inside to outside. The logo's line is the one at radius 1. `level` is the brightness step (0 to 3) and `share` the part of the ring's particles a ridge gets. */
export const RIDGES = [
  { r: 0.94, level: 1, share: 0.14, line: false },
  { r: 1, level: 2, share: 0.48, line: true },
  { r: 1.06, level: 1, share: 0.16, line: false },
  { r: 1.12, level: 1, share: 0.12, line: false },
  { r: 1.18, level: 0, share: 0.1, line: false },
] as const;

/** Colour slots: the four themes, then the stem's ink, then the dust. */
export const INK_SLOT = 4;
export const DUST_SLOT = 5;

/** How a particle moves with the others: it holds still, turns with the dust, or sways with its ridge. */
export const GROUP_STILL = 0;
export const GROUP_DUST = 1;
export const GROUP_RIDGE = 2;

export const MARK_COUNTS = { ring: 3000, dashes: 30, perDash: 14, stem: 420, dust: 660 } as const;
export const MARK_PARTICLES = MARK_COUNTS.ring + MARK_COUNTS.dashes * MARK_COUNTS.perDash + MARK_COUNTS.stem + MARK_COUNTS.dust;

export type MarkLayout = {
  n: number;
  /** Resting place, in ring radii from the centre. */
  x: Float32Array;
  y: Float32Array;
  /** Brightness step, 0 to 3. */
  level: Uint8Array;
  /** Colour slot. */
  slot: Uint8Array;
  /** `GROUP_STILL`, `GROUP_DUST`, or `GROUP_RIDGE` plus the ridge's index. */
  group: Uint8Array;
  /** How far round the ring from the stem, clockwise, as a part of a whole turn. -1 for a particle the passing light does not touch. */
  turn: Float32Array;
  /** The four arcs of the logo's line, in radians, for the glow under it. */
  arcs: Array<readonly [number, number]>;
};

const RAD = Math.PI / 180;

export function layoutLoginMark(seed = 1): MarkLayout {
  const n = MARK_PARTICLES;
  const x = new Float32Array(n), y = new Float32Array(n), turn = new Float32Array(n).fill(-1);
  const level = new Uint8Array(n), slot = new Uint8Array(n), group = new Uint8Array(n);
  const R = rng(seed);
  const spans = BRAND_RING.map((share, k) => arcSpan(k, share, MARK_GAP));
  const arcs = spans.map(([a0, a1]) => [a0 * RAD, a1 * RAD] as const);
  const length = spans.map(([a0, a1]) => a1 - a0);
  const whole = length.reduce((a, b) => a + b, 0);
  let i = 0;

  const put = (k: number, j: number, deg: number, lv: number, jitter: number) => {
    const ridge = RIDGES[j]!;
    const a = deg * RAD;
    // A ridge is not quite a circle: it wavers a little, as a person's rings do.
    const r = ridge.r + (ridge.line ? 0 : 0.006 * Math.sin(a * 6 + j * 1.7)) + (R() - 0.5) * jitter;
    x[i] = Math.cos(a) * r;
    y[i] = Math.sin(a) * r;
    level[i] = lv;
    slot[i] = k;
    group[i] = GROUP_RIDGE + j;
    turn[i] = (deg - 180) / 360;
    i++;
  };

  // Each ridge's stretch within each theme's arc. The logo's line takes the whole arc; the others start near the arc's
  // start and stop short of its end by a different amount each, so the picture is a record and not a set of hoops.
  const stretch: Array<Array<readonly [number, number]>> = RIDGES.map((ridge) =>
    spans.map(([a0, a1]) => (ridge.line ? ([a0, a1] as const) : ([a0 + (a1 - a0) * R() * 0.1, a0 + (a1 - a0) * (0.58 + 0.42 * R())] as const))),
  );

  RIDGES.forEach((ridge, j) => {
    const count = Math.round(MARK_COUNTS.ring * ridge.share);
    for (let m = 0; m < count; m++) {
      // Arcs get particles in proportion to their length, so the line is as dense on a short arc as on a long one.
      let w = R() * whole, k = 0;
      while (k < length.length - 1 && w > length[k]!) w -= length[k++]!;
      const [s0, s1] = stretch[j]![k]!;
      put(k, j, s0 + R() * (s1 - s0), ridge.level, ridge.line ? 0.007 : 0.012);
    }
  });
  // Rounding can leave the ring a particle or two short of its budget; the dashes start where the ring's share ends.
  i = MARK_COUNTS.ring;

  // The dashes: short bright runs on the fainter ridges, a paper each on a person's ring.
  const faint = RIDGES.map((ridge, j) => (ridge.line ? -1 : j)).filter((j) => j >= 0);
  for (let d = 0; d < MARK_COUNTS.dashes; d++) {
    let w = R() * whole, k = 0;
    while (k < length.length - 1 && w > length[k]!) w -= length[k++]!;
    const j = faint[Math.floor(R() * faint.length)]!;
    const [s0, s1] = stretch[j]![k]!;
    const half = Math.min((s1 - s0) / 2, 2.4 / RIDGES[j]!.r);
    const mid = s0 + half + R() * (s1 - s0 - 2 * half);
    for (let m = 0; m < MARK_COUNTS.perDash; m++) put(k, j, mid + (R() * 2 - 1) * half, 2, 0.008);
  }

  // The stem: densest and brightest at the top, thinning to nothing below the ring.
  for (let m = 0; m < MARK_COUNTS.stem; m++, i++) {
    const f = R() ** 1.25;
    x[i] = -1 + (R() - 0.5) * 0.007;
    y[i] = -1 + f * (STEM_END + 1);
    level[i] = f < 0.72 ? 1 : 0;
    slot[i] = INK_SLOT;
    group[i] = GROUP_STILL;
  }

  // The dust beyond the ridges.
  for (; i < n; i++) {
    const a = R() * Math.PI * 2, r = 1.25 + Math.sqrt(R()) * (MARK_REACH - 1.25);
    x[i] = Math.cos(a) * r;
    y[i] = Math.sin(a) * r;
    level[i] = 0;
    slot[i] = DUST_SLOT;
    group[i] = GROUP_DUST;
  }

  return { n, x, y, level, slot, group, turn, arcs };
}
