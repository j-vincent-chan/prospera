import { describe, expect, it } from "vitest";
import { BRAND_RING, arcSpan } from "@/lib/brand/complement";
import { DUST_SLOT, GROUP_DUST, GROUP_RIDGE, GROUP_STILL, INK_SLOT, MARK_COUNTS, MARK_GAP, MARK_PARTICLES, MARK_REACH, RIDGES, STEM_END, layoutLoginMark } from "./login-mark-layout";
import { MARK_RADIUS } from "./login-mark-engine";

const L = layoutLoginMark();
const all = Array.from({ length: L.n }, (_, i) => i);
const ring = all.filter((i) => L.group[i]! >= GROUP_RIDGE);
const stem = all.filter((i) => L.group[i] === GROUP_STILL);
const dust = all.filter((i) => L.group[i] === GROUP_DUST);
/** Degrees clockwise from three o'clock, 0 to 360, as the logo's geometry counts them. */
const degrees = (i: number) => ((Math.atan2(L.y[i]!, L.x[i]!) * 180) / Math.PI + 360) % 360;
const radius = (i: number) => Math.hypot(L.x[i]!, L.y[i]!);
const spans = BRAND_RING.map((share, k) => arcSpan(k, share, MARK_GAP).map((d) => d % 360) as [number, number]);
const within = (deg: number, [a0, a1]: [number, number], slack = 0.01) => (a0 <= a1 ? deg >= a0 - slack && deg <= a1 + slack : deg >= a0 - slack || deg <= a1 + slack);

describe("the sign-in page's drawing", () => {
  it("is the same picture every time", () => {
    const again = layoutLoginMark();
    expect(Array.from(again.x)).toEqual(Array.from(L.x));
    expect(Array.from(again.y)).toEqual(Array.from(L.y));
    expect(Array.from(layoutLoginMark(2).x)).not.toEqual(Array.from(L.x));
  });

  it("spends every particle: the ring and its dashes, the stem, the dust", () => {
    expect(L.n).toBe(MARK_PARTICLES);
    expect(RIDGES.reduce((sum, r) => sum + r.share, 0)).toBeCloseTo(1, 9);
    expect(ring.length).toBe(MARK_COUNTS.ring + MARK_COUNTS.dashes * MARK_COUNTS.perDash);
    expect(stem.length).toBe(MARK_COUNTS.stem);
    expect(dust.length).toBe(MARK_COUNTS.dust);
  });

  it("draws the logo's own line: four arcs at the ring's radius, each in its theme's color and nowhere else", () => {
    const line = RIDGES.findIndex((r) => r.line);
    const on = ring.filter((i) => L.group[i] === GROUP_RIDGE + line);
    expect(on.length).toBeGreaterThan(1000);
    for (const i of on) {
      expect(Math.abs(radius(i) - 1)).toBeLessThan(0.005);
      expect(within(degrees(i), spans[L.slot[i]!]!)).toBe(true);
    }
    // Every theme with a share has its arc, and the line reaches both ends of it.
    spans.forEach((span, k) => {
      const mine = on.filter((i) => L.slot[i] === k).map(degrees).map((d) => (d - span[0] + 360) % 360);
      const length = (span[1] - span[0] + 360) % 360;
      expect(Math.min(...mine)).toBeLessThan(length * 0.05);
      expect(Math.max(...mine)).toBeGreaterThan(length * 0.95);
    });
  });

  it("keeps the fainter ridges and their dashes inside each theme's arc, so the gaps of the logo stay open", () => {
    for (const i of ring) {
      expect(L.slot[i]).toBeLessThan(4);
      expect(within(degrees(i), spans[L.slot[i]!]!)).toBe(true);
      const ridge = RIDGES[L.group[i]! - GROUP_RIDGE]!;
      expect(Math.abs(radius(i) - ridge.r)).toBeLessThan(0.02);
    }
  });

  it("leaves the inside of the ring empty for the words", () => {
    for (const i of [...ring, ...dust]) expect(radius(i)).toBeGreaterThan(0.9);
  });

  it("stands the stem on the ring's left side, from its top to a little below it, fading downward", () => {
    for (const i of stem) {
      expect(Math.abs(L.x[i]! + 1)).toBeLessThan(0.005);
      expect(L.y[i]).toBeGreaterThanOrEqual(-1);
      expect(L.y[i]).toBeLessThanOrEqual(STEM_END);
      expect(L.slot[i]).toBe(INK_SLOT);
    }
    const low = stem.filter((i) => L.y[i]! > 0.9);
    expect(low.every((i) => L.level[i] === 0)).toBe(true);
  });

  it("puts the dust beyond the ridges, in the dust's color, at the faintest strength", () => {
    const outer = Math.max(...RIDGES.map((r) => r.r));
    for (const i of dust) {
      expect(radius(i)).toBeGreaterThan(outer + 0.03);
      expect(radius(i)).toBeLessThanOrEqual(MARK_REACH + 1e-6);
      expect(L.slot[i]).toBe(DUST_SLOT);
      expect(L.level[i]).toBe(0);
    }
  });

  it("tells the passing light where each ring particle is, and nothing else", () => {
    for (const i of ring) {
      expect(L.turn[i]).toBeGreaterThanOrEqual(0);
      expect(L.turn[i]).toBeLessThan(1);
    }
    for (const i of [...stem, ...dust]) expect(L.turn[i]).toBe(-1);
  });

  it("fits inside the box the page gives it", () => {
    const half = 0.5 / MARK_RADIUS;
    for (const i of all) {
      expect(Math.abs(L.x[i]!)).toBeLessThan(half);
      expect(Math.abs(L.y[i]!)).toBeLessThan(half);
      expect(L.level[i]).toBeLessThanOrEqual(3);
    }
    // The page sizes the box as the ring's width divided by 0.69 (`login/page.tsx`).
    expect(2 * MARK_RADIUS).toBeCloseTo(0.69, 2);
  });
});
