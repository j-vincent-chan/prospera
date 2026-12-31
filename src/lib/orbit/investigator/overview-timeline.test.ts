/**
 * Overview's drawing: how big a paper's mark is, where the grants and
 * studies are placed, and what is said about how the work has changed.
 * Everyone here is invented.
 */
import { describe, expect, it } from "vitest";
import { BAR_ROWS, buildChange, markColumns, markSize, timelineLanes } from "@/lib/orbit/investigator/overview-timeline";
import type { CareerBar, CareerDash, CareerView } from "@/lib/orbit/people/career";

const bar = (key: string, x0: number, x1: number): CareerBar => ({ key, label: key, title: key, meta: "", href: null, x0, x1, row: 0, gold: false });
const lanes = (own: CareerBar[], programs: CareerBar[] = [], studies: CareerBar[] = []): Pick<CareerView, "lanes"> => ({ lanes: [{ id: "own", label: "", sub: "", bars: own, more: 0 }, { id: "programs", label: "", sub: "", bars: programs, more: 0 }, { id: "studies", label: "", sub: "", bars: studies, more: 0 }] });
const LEGEND: CareerView["legend"] = [
  { k: 0, name: "Tolerance", rgb: [97, 237, 197], count: 0 },
  { k: 1, name: "Diabetes", rgb: [118, 171, 255], count: 0 },
  { k: 2, name: "Imaging", rgb: [183, 153, 255], count: 0 },
  { k: 9, name: "Other topics", rgb: null, count: 0 },
];
/** `years` maps a year to the themes of its papers, one digit each. */
const papers = (years: Record<number, string>): Pick<CareerView, "papers" | "legend"> => {
  const dashes: CareerDash[] = Object.entries(years).flatMap(([y, themes]) => [...themes].map((t, i) => ({ key: `p:${y}-${i}`, pmid: `${y}-${i}`, year: Number(y), i, themeK: Number(t), led: false })));
  return { papers: { label: "Papers", sub: "", dashes, max: Math.max(0, ...Object.values(years).map((t) => t.length)) }, legend: LEGEND };
};

describe("a paper's mark", () => {
  it("keeps its full size until a year is too busy for the lane, then shrinks to fit", () => {
    expect(markSize(8)).toEqual({ wide: { pitch: 11, mark: 8.5, lane: 118 }, narrow: { pitch: 8.4, mark: 5.5, lane: 88 } });
    const busy = markSize(40);
    expect(busy.wide.pitch).toBeLessThan(11);
    expect(busy.wide.lane).toBeLessThanOrEqual(256);
    expect(busy.wide.mark).toBeLessThan(busy.wide.pitch);
    expect(markSize(200).narrow.mark).toBeGreaterThanOrEqual(2);
  });

  it("stands two or three across in a year with too many papers for one column", () => {
    expect([1, 30, 31, 70, 71, 300].map(markColumns)).toEqual([1, 1, 2, 2, 3, 3]);
  });
});

describe("grants and studies", () => {
  it("puts their own grants over shared programs, and bars that overlap in rows of their own", () => {
    const { grants, studies } = timelineLanes(lanes([bar("g:a", 0.1, 0.4), bar("g:b", 0.3, 0.6), bar("g:c", 0.7, 0.9)], [bar("g:p", 0.2, 0.95)], [bar("t:s", 0.5, 0.8)]), {}, null);
    const row = Object.fromEntries(grants.bars.map((b) => [b.key, b.row]));
    expect(row).toEqual({ "g:a": 0, "g:b": 1, "g:c": 0, "g:p": 2 });
    expect(grants.bars.map((b) => b.kind)).toEqual(["own", "own", "own", "shared"]);
    expect(grants.rows).toBe(3);
    expect(studies.bars.map((b) => [b.key, b.kind, b.row])).toEqual([["t:s", "study", 0]]);
  });

  it("writes a label on the side with room for it, and keeps the next bar clear of it", () => {
    const { grants } = timelineLanes(lanes([bar("g:a", 0.1, 0.3), bar("g:b", 0.35, 0.5), bar("g:end", 0.7, 0.98)]), { "g:a": "Your R01 ends Aug 2027", "g:end": "Your R21 ends Mar 2031" }, null);
    const by = Object.fromEntries(grants.bars.map((b) => [b.key, b]));
    expect(by["g:a"]!.label).toEqual({ text: "Your R01 ends Aug 2027", side: "right" });
    // The bar that starts where the label is written goes to the next row.
    expect(by["g:b"]!.row).not.toBe(by["g:a"]!.row);
    // No room after a bar that runs to the edge, so it is written before it.
    expect(by["g:end"]!.label?.side).toBe("left");
  });

  it("leaves out what there is no room for, says how many, and still draws one a chosen opportunity cites", () => {
    const many = Array.from({ length: BAR_ROWS.own + 2 }, (_, i) => bar(`g:${i}`, 0.1, 0.9));
    const plain = timelineLanes(lanes(many), {}, null);
    expect(plain.grants.bars).toHaveLength(BAR_ROWS.own);
    expect(plain.grants.more).toBe(2);
    const lit = timelineLanes(lanes(many), {}, new Set([`g:${BAR_ROWS.own + 1}`]));
    expect(lit.grants.bars.map((b) => b.key)).toContain(`g:${BAR_ROWS.own + 1}`);
    expect(lit.grants.more).toBe(1);
    // A bar with no date is never drawn.
    expect(timelineLanes(lanes([{ ...bar("g:x", 0, 0), x0: null, x1: null }]), {}, null).grants.bars).toEqual([]);
  });
});

describe("how the work has changed", () => {
  it("splits the years in three, names the theme that led each, and says what moved", () => {
    const c = buildChange(papers({ 2010: "22", 2011: "229", 2012: "2", 2013: "02", 2014: "0", 2015: "01", 2016: "011", 2017: "0", 2018: "00", 2019: "001", 2020: "000", 2021: "00" }));
    expect(c.periods.map((p) => p.label)).toEqual(["2010–13", "2014–17", "2018–21"]);
    expect(c.periods[0]!.note).toBe("Leading theme: Imaging (6 of 8 papers)");
    expect(c.periods[2]!.note).toBe("Leading theme: Tolerance (9 of 10 papers)");
    expect(c.head).toBe("Your papers have moved from Imaging toward Tolerance.");
    // Each span's parts are in the legend's order, and add up to its papers.
    expect(c.periods[0]!.segs).toEqual([{ k: 0, n: 1 }, { k: 2, n: 6 }, { k: 9, n: 1 }]);
    for (const p of c.periods) expect(p.segs.reduce((n, s) => n + s.n, 0)).toBe(p.total);
  });

  it("says a theme led throughout, names one that joined, and names a tie as a tie", () => {
    const steady = buildChange(papers({ 2012: "00", 2013: "00", 2014: "0", 2015: "00", 2016: "0", 2017: "00", 2018: "01", 2019: "011", 2020: "000" }));
    expect(steady.head).toBe("Tolerance has led throughout. Diabetes joined it after 2014.");
    // A theme that has caught up with the one that led first leads beside it, and nothing is said to have moved.
    const beside = buildChange(papers({ 2012: "00", 2013: "00", 2014: "0", 2015: "00", 2016: "0", 2017: "00", 2018: "01", 2019: "011", 2020: "001" }));
    expect(beside.head).toBe("Tolerance has led throughout. Diabetes now leads beside it.");
    const tie = buildChange(papers({ 2015: "0011", 2016: "01", 2017: "0", 2018: "0011" }));
    expect(tie.periods.map((p) => p.label)).toEqual(["2015–16", "2017–18"]);
    expect(tie.periods[0]!.note).toBe("Leading themes: Tolerance and Diabetes (3 each of 6 papers)");
  });

  it("never names papers Atlas has put in no theme as leading, and says nothing of change on too little", () => {
    const other = buildChange(papers({ 2015: "9999", 2016: "99", 2017: "9", 2018: "9990" }));
    expect(other.periods[0]!.note).toBe("No paper in a named theme (6 papers)");
    expect(other.periods[1]!.note).toBe("Leading theme: Tolerance (1 of 5 papers)");
    expect(buildChange(papers({ 2024: "0", 2025: "01", 2026: "0" }))).toEqual({ head: "Four dated papers are too few to describe a change. This fills in as your record grows.", periods: [] });
    expect(buildChange(papers({})).periods).toEqual([]);
    // Many papers in too few years are not split either.
    expect(buildChange(papers({ 2025: "00000", 2026: "00000" })).periods).toEqual([]);
  });
});
