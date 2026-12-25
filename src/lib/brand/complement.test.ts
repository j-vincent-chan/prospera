import { describe, expect, it } from "vitest";
import { arcSpan, BRAND_RING, markSvg, MIN_SHARE, ringArcs, sharesFromWeights, symbolCutFor, symbolGeometry, wordmarkGeometry } from "@/lib/brand/complement";

describe("the ring", () => {
  it("starts each theme's arc in its own quarter, clockwise from the stem", () => {
    expect(arcSpan(0, 1, 12)).toEqual([192, 258]);
    expect(arcSpan(1, 1, 12)).toEqual([282, 348]);
    expect(arcSpan(3, 1, 12)).toEqual([462, 528]);
  });

  it("makes an arc as long as the theme's share, between a shortest arc and the whole quarter", () => {
    const length = (share: number) => {
      const [a0, a1] = arcSpan(0, share, 12);
      return a1 - a0;
    };
    expect(length(0.5)).toBeCloseTo(33);
    expect(length(3)).toBeCloseTo(66);
    expect(length(0.001)).toBeCloseTo(66 * MIN_SHARE);
  });

  it("draws nothing for a theme with no share, and keeps the others in their places", () => {
    const arcs = ringArcs(60, 46.5, 29.5, [1, 0, 0.5], 12);
    expect(arcs).toHaveLength(3);
    expect(arcs[1]).toBeNull();
    expect(arcs[0]).toMatch(/^M31\.14 40\.37A29\.5 29\.5 0 0 1 /);
    expect(arcs[2]).toMatch(/^M88\.86 52\.63A/);
  });

  it("never draws more than four themes", () => {
    expect(ringArcs(0, 0, 10, [1, 1, 1, 1, 1, 1], 12)).toHaveLength(4);
  });
});

describe("sharesFromWeights", () => {
  it("orders themes largest first and measures each against the largest", () => {
    expect(sharesFromWeights([15, 35, 10, 26])).toEqual([1, 26 / 35, 15 / 35, 10 / 35]);
  });

  it("keeps four, and drops what is not a positive number", () => {
    expect(sharesFromWeights([4, 0, -2, Number.NaN, 8, 2, 1, 6])).toEqual([1, 0.75, 0.5, 0.25]);
  });

  it("falls back to Prospera's own ring when there is nothing to draw", () => {
    expect(sharesFromWeights([])).toBe(BRAND_RING);
    expect(sharesFromWeights([0, 0])).toBe(BRAND_RING);
  });
});

describe("the symbol", () => {
  it("is the mark as designed: four arcs and a stem that starts level with the top of the ring", () => {
    const g = symbolGeometry("full");
    expect(g.arcs).toEqual([
      "M31.14 40.37A29.5 29.5 0 0 1 53.87 17.64",
      "M66.13 17.64A29.5 29.5 0 0 1 88.86 40.37",
      "M88.86 52.63A29.5 29.5 0 0 1 74.96 71.92",
      "M53.87 75.36A29.5 29.5 0 0 1 43.32 70.83",
    ]);
    expect(g.ink).toBe("M30.5 17V103");
    expect(g.viewBox).toBe("26.75 13.25 66.5 93.5");
  });

  it("gets heavier as it gets smaller", () => {
    expect(symbolCutFor(16)).toBe("small");
    expect(symbolCutFor(24)).toBe("small");
    expect(symbolCutFor(32)).toBe("mid");
    expect(symbolCutFor(96)).toBe("full");
    expect(symbolGeometry("small").strokeWidth).toBeGreaterThan(symbolGeometry("mid").strokeWidth);
    expect(symbolGeometry("mid").strokeWidth).toBeGreaterThan(symbolGeometry("full").strokeWidth);
  });

  it("redraws only the ring for a person", () => {
    const brand = symbolGeometry("full");
    const person = symbolGeometry("full", sharesFromWeights([35, 26, 15, 10]));
    expect(person.ink).toBe(brand.ink);
    expect(person.viewBox).toBe(brand.viewBox);
    expect(person.arcs[0]).toBe(brand.arcs[0]);
    expect(person.arcs[1]).not.toBe(brand.arcs[1]);
  });
});

describe("the wordmark", () => {
  it("opens with the symbol: the same ring, and a stem the same length below the ring", () => {
    const word = wordmarkGeometry("full");
    const symbol = symbolGeometry("full");
    // The first letter sits at (4.75, 4.75) in the wordmark and at (30.5, 17) in the symbol's own box.
    expect(word.arcs[0]).toBe("M5.39 28.12A29.5 29.5 0 0 1 28.12 5.39");
    expect(word.arcs).toHaveLength(symbol.arcs.length);
    expect(word.ink.startsWith("M4.75 4.75V90.74")).toBe(true);
  });

  it("is about 5.8 times as wide as it is tall, with the letters' middle above the box's middle", () => {
    const g = wordmarkGeometry("full");
    expect(g.width / g.height).toBeCloseTo(5.84, 1);
    expect(g.xHeightCenter).toBeGreaterThan(0.3);
    expect(g.xHeightCenter).toBeLessThan(0.4);
  });

  it("has a heavier cut the same shape", () => {
    const full = wordmarkGeometry("full");
    const mid = wordmarkGeometry("mid");
    expect(mid.strokeWidth).toBeGreaterThan(full.strokeWidth);
    expect(mid.width / mid.height).toBeCloseTo(full.width / full.height, 1);
  });
});

describe("markSvg", () => {
  it("writes a standalone drawing in the tone's colors", () => {
    const svg = markSvg(symbolGeometry("full"), "night");
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="26.75 13.25 66.5 93.5" fill="none"')).toBe(true);
    expect(svg).toContain('stroke="#61edc5"');
    expect(svg).toContain('<path d="M30.5 17V103" stroke="#f1f4fa"/>');
  });

  it("draws every stroke in one color when asked for one", () => {
    const svg = markSvg(symbolGeometry("full"), "mono", { ink: "#101826", height: 93.5 });
    expect(svg.match(/stroke="#101826"/g)).toHaveLength(5);
    expect(svg).toContain('width="66.5" height="93.5"');
  });
});
