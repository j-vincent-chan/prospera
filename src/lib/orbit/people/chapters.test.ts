/**
 * A theme opened as a chapter: its sub-themes, the themes that share
 * subjects with it, the papers it shows first, and its picture. Every
 * theme, paper and subject here is invented.
 */
import { describe, expect, it } from "vitest";
import { buildChapters, chapterPapers, STRIP_W, yearStrip } from "@/lib/orbit/people/chapters";
import type { PaperRow } from "@/lib/orbit/people/papers";
import { CHAPTER_PAPERS, RELATED_MIN_PAPERS, RELATED_SHOWN } from "@/lib/orbit/people/profile-rules";
import type { ResearchPaper, ResearchRecord, ResearchTheme } from "@/lib/orbit/people/research";

const theme = (name: string, subjects: string[], over: Partial<ResearchTheme> = {}): ResearchTheme => ({ name, rgb: [100, 100, 100], subjects, methods: [], summary: null, ...over });
const paper = (pmid: string, k: number, tags: string[], over: Partial<ResearchPaper> = {}): ResearchPaper => ({ pmid, title: `An invented paper ${pmid}`, journal: "Journal of Invented Immunology", year: 2020, k, led: false, decision: "accept", role: "Co-author", tags, ...over });
const record = (themes: ResearchTheme[], papers: ResearchPaper[], headings?: Record<string, string[]>): Pick<ResearchRecord, "themes" | "papers" | "headings"> => ({ themes, papers, headings });

describe("a theme's chapter", () => {
  it("takes its paragraph, methods and years from the record", () => {
    const [c] = buildChapters(record([theme("Islets", ["Repair"], { summary: " How islets recover. ", methods: ["Mouse models"] })], [paper("1", 0, ["Repair"], { year: 2012 }), paper("2", 0, [], { year: 2024 }), paper("3", 0, [], { year: null })]), [0]);
    expect(c).toMatchObject({ k: 0, span: "2012 to 2024", overview: "How islets recover.", methods: ["Mouse models"] });
    expect(buildChapters(record([theme("Islets", [])], [paper("1", 0, [], { year: 2019 })]), [0])[0]!.span).toBe("2019");
    expect(buildChapters(record([theme("Islets", [])], [paper("1", 0, [], { year: null })]), [0])[0]).toMatchObject({ span: null, overview: null });
  });

  it("lists as sub-themes the theme's subjects its papers carry, counted, and never the theme's own name", () => {
    const themes = [theme("Islets", ["Islets", "Repair", "Stress", "Nobody wrote on this"], { notes: { Repair: "Cells growing back." } })];
    const papers = [paper("1", 0, ["Islets", "Repair"]), paper("2", 0, ["repair", "Stress"]), paper("3", 0, ["Islets"]), paper("4", 0, ["Repair"], { uncounted: true })];
    const [c] = buildChapters(record(themes, papers), [0]);
    expect(c!.subjects).toEqual([
      { name: "Repair", papers: 2, note: "Cells growing back." },
      { name: "Stress", papers: 1, note: null },
    ]);
    // Each paper says which sub-themes it carries, by their place in the list. A paper with none, or one that is not counted, has no entry.
    expect(c!.tags).toEqual({ "1": [0], "2": [0, 1] });
  });

  it("keeps only the typical papers that are counted papers of the theme", () => {
    const themes = [theme("Islets", [], { typical: ["2", "9", "1", "3"] }), theme("Memory", [])];
    const [c] = buildChapters(record(themes, [paper("1", 0, []), paper("2", 0, []), paper("3", 1, [])]), [0, 1]);
    expect(c!.typical).toEqual(["2", "1"]);
  });

  it("calls two themes related where enough papers of one carry a subject of the other, and says which", () => {
    const themes = [theme("Airways", ["Asthma", "Lung"]), theme("Gut", ["Stool", "Probiotics"]), theme("Bench", ["Biofilms"])];
    const papers = [paper("a1", 0, ["Asthma"]), paper("a2", 0, ["Lung"]), paper("a3", 0, []), paper("g1", 1, ["Stool"]), paper("g2", 1, []), paper("b1", 2, ["Biofilms"])];
    // Two airway papers are also about probiotics, one gut paper is also about the lung, and one about asthma and the lung at once.
    const headings = { a1: ["Asthma", "Probiotics"], a2: ["Lung", "probiotics"], g1: ["Stool", "Lung"], g2: ["Asthma", "Lung"], b1: ["Biofilms", "Lung"] };
    const [airways, gut, bench] = buildChapters(record(themes, papers, headings), [0, 1, 2]);
    expect(RELATED_MIN_PAPERS).toBe(3);
    // Four papers cross between the two. The sentence names the two subjects most of them cross on, and counts the papers carrying either.
    expect(airways!.related).toEqual([{ k: 1, shared: "In common: Lung and Probiotics (4 papers)." }]);
    // The same pair reads the same from the other side.
    expect(gut!.related).toEqual([{ k: 0, shared: "In common: Lung and Probiotics (4 papers)." }]);
    // One paper is not enough.
    expect(bench!.related).toEqual([]);
  });

  it("names the most shared themes first and no more than the rule allows, and never Other topics", () => {
    const names = ["One", "Two", "Three", "Four"];
    const themes = [...names.map((n) => theme(n, [`${n} subject`])), theme("Other topics", ["Mixed"], { other: true })];
    const cross = (from: number, to: number, n: number) => Array.from({ length: n }, (_, i) => [`p${from}${to}${i}`, from, [`${names[to]} subject`]] as const);
    const made = [...cross(0, 1, 3), ...cross(0, 2, 5), ...cross(0, 3, 4), ...cross(4, 0, 3)];
    const papers = made.map(([id, k]) => paper(id, k, []));
    const headings = Object.fromEntries(made.map(([id, , h]) => [id, [...h, "Mixed"]]));
    const chapters = buildChapters(record(themes, papers, headings), [0, 1, 2, 3, 4]);
    expect(RELATED_SHOWN).toBe(2);
    expect(chapters[0]!.related.map((r) => r.k)).toEqual([2, 3]);
    // From Other topics only its own papers count, and it is named by no theme, though every paper above carries its subject.
    expect(chapters[4]!.related).toEqual([{ k: 0, shared: "In common: One subject (3 papers)." }]);
    expect(chapters.flatMap((c) => c.related.map((r) => r.k))).not.toContain(4);
  });

  it("reads a paper's own tags where its headings are not on file", () => {
    const themes = [theme("Airways", ["Asthma"]), theme("Gut", ["Stool"])];
    const papers = ["1", "2", "3"].map((id) => paper(id, 0, ["Stool"]));
    expect(buildChapters(record(themes, papers), [0, 1])[0]!.related).toEqual([{ k: 1, shared: "In common: Stool (3 papers)." }]);
  });
});

describe("the papers a chapter shows", () => {
  const row = (pmid: string, over: Partial<PaperRow> = {}): PaperRow => ({ pmid, year: 2020, title: `An invented paper ${pmid}`, journal: null, theme: "Islets", themeK: 0, part: "Co-author", led: false, note: null, supports: [], supportsMore: 0, recent: false, ...over });
  const support = (n: number) => ({ opportunityId: `notice-${n}`, title: `An invented notice ${n}`, short: `An invented notice ${n}`, href: `/orbit/opportunities/notice-${n}` });
  const chapter = { k: 0, typical: ["t1", "t2"], tags: { s1: [0], s2: [0, 1], s3: [1] } };

  it("starts with the papers behind listed notices, then Atlas's typical ones, then the newest the person led", () => {
    const rows = [row("old-led", { led: true, year: 2011 }), row("t2"), row("new-led", { led: true, year: 2025 }), row("cited-once", { supports: [support(1)] }), row("t1"), row("cited-twice", { supports: [support(1)], supportsMore: 1 }), row("co-author"), row("elsewhere", { themeK: 1, led: true }), row("notice", { led: true, year: 2026, note: "Not counted" })];
    const got = chapterPapers(chapter, rows, null);
    expect(got.first.map((r) => r.pmid)).toEqual(["cited-twice", "cited-once", "t1", "t2", "new-led", "old-led"]);
    expect(got.why).toEqual(["behind", "typical", "led"]);
    // Every counted paper of the theme, the ones the person led first, then the newest.
    expect(got.all.map((r) => r.pmid)).toEqual(["new-led", "old-led", "cited-once", "cited-twice", "co-author", "t1", "t2"]);
  });

  it("shows no more than the rule allows, names a paper once, and says only what it used", () => {
    const led = Array.from({ length: 9 }, (_, i) => row(`led-${i}`, { led: true, year: 2010 + i }));
    const got = chapterPapers({ ...chapter, typical: ["led-8"] }, led, null);
    expect(got.first).toHaveLength(CHAPTER_PAPERS);
    expect(got.first.map((r) => r.pmid)).toEqual(["led-8", "led-7", "led-6", "led-5", "led-4", "led-3"]);
    expect(got.why).toEqual(["typical", "led"]);
    expect(chapterPapers({ ...chapter, typical: [] }, [row("a")], null)).toMatchObject({ first: [], why: [] });
  });

  it("shows a sub-theme's papers, the ones the person led first and then the newest", () => {
    const rows = [row("s1", { year: 2012 }), row("s2", { year: 2024 }), row("s3", { led: true, year: 2001 }), row("other")];
    expect(chapterPapers(chapter, rows, 0).all.map((r) => r.pmid)).toEqual(["s2", "s1"]);
    expect(chapterPapers(chapter, rows, 1)).toMatchObject({ why: [] });
    expect(chapterPapers(chapter, rows, 1).first.map((r) => r.pmid)).toEqual(["s3", "s2"]);
  });
});

describe("a chapter's picture", () => {
  const dated = (n: number, from = 2001) => Array.from({ length: n }, (_, i) => ({ pmid: `p${String(i).padStart(3, "0")}`, year: from + Math.floor((i * 25) / n), led: i % 3 === 0, group: i % 3 === 1 }));

  it("stands every paper over its year, the oldest year on the left, inside the box", () => {
    const papers = dated(120);
    const strip = yearStrip([...papers].reverse());
    expect(strip.dots.map((d) => d.pmid).sort()).toEqual(papers.map((p) => p.pmid));
    expect(strip).toMatchObject({ from: 2001, to: 2025 });
    // One column for each year, further right the later the year.
    const xOf = new Map(papers.map((p) => [p.pmid, p.year] as const));
    const columns = new Map<number, Set<number>>();
    for (const d of strip.dots) (columns.get(xOf.get(d.pmid)!) ?? columns.set(xOf.get(d.pmid)!, new Set()).get(xOf.get(d.pmid)!)!).add(d.x);
    const xs = Array.from(columns.entries()).sort((a, b) => a[0] - b[0]).map(([, set]) => (expect(set.size).toBe(1), Array.from(set)[0]!));
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(new Set(xs).size).toBe(xs.length);
    for (const d of strip.dots) {
      expect(d.x - d.r).toBeGreaterThanOrEqual(0);
      expect(d.x + d.r).toBeLessThanOrEqual(STRIP_W);
      expect(d.y - d.r).toBeGreaterThanOrEqual(0);
      expect(d.y + d.r).toBeLessThanOrEqual(strip.base);
    }
    expect(strip.h).toBeGreaterThan(strip.base);
  });

  it("stacks a year's papers without overlap, the ones the person led lowest and the study-group ones highest", () => {
    const year = [
      { pmid: "c", year: 2020, led: false, group: true },
      { pmid: "b", year: 2020, led: false, group: false },
      { pmid: "a", year: 2020, led: true, group: false },
      { pmid: "d", year: 2021, led: true, group: false },
    ];
    const strip = yearStrip(year);
    const stack = strip.dots.filter((d) => d.x === strip.dots.find((x) => x.pmid === "a")!.x);
    expect(stack.map((d) => [d.pmid, d.kind])).toEqual([["a", "led"], ["b", "other"], ["c", "group"]]);
    // Lowest on the page is the largest y.
    expect(stack.map((d) => d.y)).toEqual([...stack.map((d) => d.y)].sort((a, b) => b - a));
    for (let i = 1; i < stack.length; i++) expect(stack[i - 1]!.y - stack[i]!.y).toBeGreaterThanOrEqual(stack[i]!.r * 2);
  });

  it("packs a full year closer rather than growing past its height, and draws fewer papers larger", () => {
    const full = yearStrip(Array.from({ length: 90 }, (_, i) => ({ pmid: `f${String(i).padStart(2, "0")}`, year: i < 80 ? 2020 : 2010, led: false, group: false })));
    expect(full.base).toBeLessThanOrEqual(130);
    expect(Math.min(...full.dots.map((d) => d.y - d.r))).toBeGreaterThanOrEqual(0);
    expect(yearStrip(dated(12)).dots[0]!.r).toBeGreaterThan(full.dots[0]!.r);
  });

  it("marks fifth years, the first and last where there are fewer than two, and nothing where there are no dated papers", () => {
    const strip = yearStrip(dated(120));
    expect(strip.ticks.map((t) => t.year)).toEqual([2005, 2010, 2015, 2020, 2025]);
    expect(strip.ticks.map((t) => t.x)).toEqual([...strip.ticks.map((t) => t.x)].sort((a, b) => a - b));
    const short = yearStrip([
      { pmid: "1", year: 2021, led: true, group: false },
      { pmid: "2", year: 2023, led: false, group: false },
    ]);
    expect(short.ticks.map((t) => t.year)).toEqual([2021, 2023]);
    const one = yearStrip([{ pmid: "1", year: 2022, led: true, group: false }]);
    expect(one.ticks).toEqual([{ x: STRIP_W / 2, year: 2022 }]);
    expect(one.dots[0]!.x).toBe(STRIP_W / 2);
    expect(yearStrip([])).toEqual({ dots: [], ticks: [], base: 0, h: 0, from: null, to: null });
  });
});
