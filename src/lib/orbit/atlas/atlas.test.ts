/**
 * The geometry of the fingerprint, ported from Atlas. Everyone here is
 * invented. The Connections maps' arithmetic is tested beside it, in
 * `src/lib/orbit/connections/`.
 */
import { describe, expect, it } from "vitest";
import { AXIS, fingerprintLabels, fingerprintReadout, GAP, geo, glyph, hexOf, PLAIN_GLYPH, probe, rgbFromHex, ringOf, themeRgb, TW, type FingerprintPerson } from "@/lib/orbit/atlas/geometry";

const paper = (k: number, year: number | null, led = false, decision: "accept" | "uncertain" | "reject" = "accept") => ({ pmid: `p-${k}-${year}-${led}`, title: "An invented paper", journal: null, year, k, led, decision });
const PERSON: FingerprintPerson = {
  id: "person-1",
  themes: [
    { name: "Islet repair", rgb: [100, 215, 170] },
    { name: "Immune tolerance", rgb: [145, 193, 254] },
    { name: "Other topics", rgb: [169, 180, 204], other: true },
  ],
  papers: [paper(0, 2010, true), paper(0, 2012), paper(0, 2020, true), paper(1, 2015), paper(2, 2018), paper(1, 2019, false, "uncertain"), paper(0, null), paper(-1, 2016)],
};

describe("the fingerprint's geometry", () => {
  const G = geo(PERSON);

  it("draws only accepted papers that have a year and a theme", () => {
    expect(G.live).toHaveLength(5);
    expect(G.n).toEqual([3, 1, 1]);
    expect(G.led).toEqual([2, 0, 0]);
    expect([G.first, G.last]).toEqual([2010, 2020]);
    expect(G.years).toHaveLength(11);
    expect(G.cnt(0, 2010)).toBe(1);
    expect(G.cnt(1, 2010)).toBe(0);
  });

  it("gives each theme a slice as wide as its share of the papers, with gaps and an empty wedge for the year axis", () => {
    const free = Math.PI * 2 - GAP * 3 - AXIS;
    expect(G.arcs[0]![1] - G.arcs[0]![0]).toBeCloseTo((free * 3) / 5, 6);
    expect(G.arcs[1]![0]).toBeCloseTo(G.arcs[0]![1] + GAP, 6);
    expect(G.arcs[2]![1]).toBeCloseTo(Math.PI * 2 - AXIS - GAP, 6);
  });

  it("names the largest themes first and never the other-topics bucket", () => {
    expect(G.order[0]).toBe(0);
    expect(G.named).toEqual([0, 1]);
  });

  it("puts the oldest year at the centre and the newest at the edge", () => {
    expect(ringOf(G, 2010)).toBeCloseTo(0.14, 6);
    expect(ringOf(G, 2020)).toBeCloseTo(1, 6);
    expect(ringOf({ first: 2015, last: 2015 }, 2015)).toBeGreaterThan(0);
  });

  it("reads the theme and year under the pointer, and nothing in the gaps, the centre or outside", () => {
    const R = 100;
    const at = (k: number, year: number) => {
      const r = ringOf(G, year);
      const a = (G.arcs[k]![0] + G.arcs[k]![1]) / 2 - Math.PI / 2 + TW * r;
      return probe(G, Math.cos(a) * r * R, Math.sin(a) * r * R, R);
    };
    expect(at(0, 2012)).toEqual({ k: 0, y: 2012 });
    expect(at(1, 2015)).toEqual({ k: 1, y: 2015 });
    expect(probe(G, 2, 2, R)).toBeNull();
    expect(probe(G, 400, 0, R)).toBeNull();
    expect(fingerprintReadout(G, { k: 0, y: 2010 })).toBe("Islet repair · 2010 · 1 accepted paper");
    expect(fingerprintReadout(G, null)).toBeNull();
  });

  it("draws the still ring as slices in each theme's colour, and a plain ring for someone with nothing to draw", () => {
    const g = glyph(PERSON);
    expect(g.startsWith("conic-gradient(from 28.6deg,")).toBe(true);
    expect(g).toContain("#64D7AA 0.0deg");
    expect(g).toContain("#91C1FE");
    expect(g.endsWith("360deg)")).toBe(true);
    expect(glyph({ id: "nobody", themes: [], papers: [] })).toBe(PLAIN_GLYPH);
  });

  it("places a name beside each drawn theme, inside the figure's reach", () => {
    const labels = fingerprintLabels(G);
    expect(labels.map((l) => l.name)).toEqual(["Islet repair", "Immune tolerance", "Other topics"]);
    for (const l of labels) {
      expect(l.x).toBeGreaterThan(-5);
      expect(l.x).toBeLessThan(105);
    }
  });

  it("reads Atlas's colours, and falls back to grey for anything that is not one", () => {
    expect(rgbFromHex("#64D7AA")).toEqual([100, 215, 170]);
    expect(rgbFromHex("64d7aa")).toEqual([100, 215, 170]);
    expect(hexOf(rgbFromHex("not a colour"))).toBe("#A9B4CC");
    expect(hexOf(rgbFromHex(null))).toBe("#A9B4CC");
    expect(hexOf(themeRgb(0))).not.toBe(hexOf(themeRgb(1)));
    expect(hexOf(themeRgb(7))).not.toBe(hexOf(themeRgb(0)));
  });
});
