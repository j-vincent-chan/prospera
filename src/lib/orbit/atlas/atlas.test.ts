/**
 * The geometry of the fingerprint and the co-author map, ported from Atlas.
 * Everyone here is invented.
 */
import { describe, expect, it } from "vitest";
import { AXIS, fingerprintLabels, fingerprintReadout, GAP, geo, glyph, hexOf, PLAIN_GLYPH, probe, rgbFromHex, ringOf, themeRgb, TW, type FingerprintPerson } from "@/lib/orbit/atlas/geometry";
import { layoutNet, NET_DEFAULT_READOUT, netModel, netReadout, surnameOf, type Net } from "@/lib/orbit/atlas/network";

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

describe("the co-author map", () => {
  const net: Net = {
    people: [
      { id: "a", name: "Maya Chen", accepted: 80 },
      { id: "b", name: "Eli Navarro", accepted: 40 },
      { id: "c", name: "Sana Ellis", accepted: 30 },
      { id: "d", name: "Omar Bell", accepted: 90 },
      { id: "e", name: "Bell, Theo", accepted: 10 },
    ],
    pos: [[0, 0], [0.5, 0.2], [-0.4, 0.5], [0.1, -0.7], [-0.8, -0.3]],
    pairs: [
      { i: 0, j: 1, co: 6, shared: ["Islet repair"] },
      { i: 0, j: 2, co: 0, shared: ["Tissue immunity", "T cell memory"] },
      { i: 1, j: 2, co: 3, shared: [] },
      { i: 0, j: 3, co: 2, shared: [] },
      { i: 2, j: 3, co: 4, shared: [] },
      { i: 3, j: 4, co: 0, shared: [] },
    ],
  };
  const model = netModel(net, 0);

  it("sorts everyone by what they share with the chosen person", () => {
    expect(model.core).toEqual([{ j: 1, co: 6 }, { j: 3, co: 2 }]);
    expect(model.fresh).toEqual([{ j: 2, shared: ["Tissue immunity", "T cell memory"] }]);
    expect(model.tone).toEqual([3, 1, 2, 1, 0]);
  });

  it("draws a thread for papers together, a dotted line for shared subjects alone, and nothing for a pair with neither", () => {
    expect(model.lines.filter((l) => !l.miss)).toHaveLength(4);
    expect(model.lines.filter((l) => l.miss)).toEqual([{ a: 0, b: 2, co: 0, miss: true, hot: true }]);
    expect(model.lines.some((l) => (l.a === 3 && l.b === 4) || (l.a === 4 && l.b === 3))).toBe(false);
  });

  it("finds who has published with both of two people who have not published together", () => {
    // Eli (3 with Sana, 6 with Maya) is a stronger bridge than Omar (4 and 2).
    expect(model.via(0, 2)).toEqual([1, 3]);
    expect(model.via(0, 4)).toEqual([]);
  });

  it("says in words what the point under the pointer is", () => {
    expect(netReadout(net, model, null)).toBe(NET_DEFAULT_READOUT);
    expect(netReadout(net, model, 1)).toBe("Eli Navarro · 6 papers with Chen");
    expect(netReadout(net, model, 2)).toBe("Sana Ellis · no paper with Chen · shares Tissue immunity, T cell memory");
    expect(netReadout(net, model, 4)).toBe("Bell, Theo · no paper with Chen");
    expect(netReadout(net, model, 0)).toBe("Maya Chen · papers with 2 of the other 4");
  });

  it("reads a surname from either way of writing a name", () => {
    expect(surnameOf("Maya Chen")).toBe("Chen");
    expect(surnameOf("Bell, Theo")).toBe("Bell");
  });

  it("lays people out the same way every time, inside the map, when the source gives no positions", () => {
    const one = layoutNet(5, net.pairs);
    expect(one).toEqual(layoutNet(5, net.pairs));
    expect(one).toHaveLength(5);
    for (const [x, y] of one) {
      expect(Math.abs(x)).toBeLessThanOrEqual(0.93);
      expect(Math.abs(y)).toBeLessThanOrEqual(0.93);
    }
    expect(new Set(one.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`)).size).toBe(5);
    expect(layoutNet(0, [])).toEqual([]);
  });
});
