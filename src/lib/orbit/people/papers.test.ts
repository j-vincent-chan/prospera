/**
 * The papers on a person's Research section: a test for each rule of
 * profile spec section 7. Every person, paper and notice here is invented.
 */
import { describe, expect, it } from "vitest";
import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixturePersonFacts } from "@/lib/orbit/fixtures/people";
import { fixtureRaiseNotice, fixtureReadResults, fixtureStoredDetails } from "@/lib/orbit/fixtures/raise";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildPerson } from "@/lib/orbit/people/model";
import { PART_UNKNOWN, buildPapers, listedNotices, partWord, shortTitle, supportsByPaper, type ListedNotice } from "@/lib/orbit/people/papers";
import { ownFunding } from "@/lib/orbit/people/profile";
import { READ_FIRST_MOST, SUPPORTS_SHOWN, SUPPORT_TITLE_CHARS } from "@/lib/orbit/people/profile-rules";
import { groupToRaise } from "@/lib/orbit/people/raise";
import { citedPmids, raiseFactsOf } from "@/lib/orbit/people/raise-facts";
import { buildResearch, type ResearchView } from "@/lib/orbit/people/research";

type Paper = ResearchView["papers"]["rows"][number];
const paper = (over: Partial<Paper> & { pmid: string }): Paper => ({ year: 2024, title: `An invented paper ${over.pmid}`, journal: "Journal of Invented Immunology", theme: "Theme one", themeK: 0, role: "Co-author", led: false, note: null, ...over });
const theme = (k: number, name: string, other = false): ResearchView["research"]["rows"][number] => ({ k, name, rgb: [100, 100, 100], other, papers: 1, led: 0, line: "", places: null, strip: [] });
const research = (papers: Paper[], themes = [theme(0, "Theme one"), theme(1, "Theme two")]): Pick<ResearchView, "papers" | "research"> => ({
  papers: { rows: papers, line: "" },
  research: { overview: null, sentence: "", count: "", years: [], rows: themes, chapters: [], who: { all: papers.length, led: 0, other: 0 }, alt: "" },
});
const notice = (n: number, pmids: string[]): ListedNotice => ({ opportunityId: `notice-${n}`, title: `An invented notice number ${n}`, href: `/orbit/opportunities/notice-${n}`, pmids });

describe("the PubMed numbers a stored answer cites", () => {
  it("reads the number from the stored title, once each, and leaves out awards and trials", () => {
    expect(citedPmids(["P1", "P2", "G1", "T1", "P3"], { P1: "2025 · An invented paper · last author · PMID 10000001", P2: "2024 · Another invented paper · PMID 10000002", G1: "2022–2026 · An invented award · R01XX900001", T1: "An invented study NCT10000001", P3: "2025 · The first one again · PMID 10000001" })).toEqual(["10000001", "10000002"]);
  });

  it("drops an id with no title on file, and never matches by title", () => {
    expect(citedPmids(["P1", "missing", 7], { P1: "An invented paper with no number" })).toEqual([]);
    expect(citedPmids(null, {})).toEqual([]);
    expect(citedPmids(["P1"], null)).toEqual([]);
  });
});

describe("the person’s part, in plain words", () => {
  it("says senior author for last, only author for sole, and names the study group", () => {
    expect(partWord("First author")).toBe("First author");
    expect(partWord("Last author")).toBe("Senior author");
    expect(partWord("Sole author")).toBe("Only author");
    expect(partWord("Co-author")).toBe("Co-author");
    expect(partWord("Group member")).toBe("Named in the study group");
  });

  it("says so where Atlas has not confirmed the part", () => {
    expect(partWord("Role unverified")).toBe(PART_UNKNOWN);
    expect(partWord(null)).toBe(PART_UNKNOWN);
  });
});

describe("a notice’s title on a Supports line", () => {
  it("keeps a short title as it is", () => {
    expect(shortTitle("An invented notice")).toBe("An invented notice");
  });

  it("cuts a long one at a word, in the notice’s own words", () => {
    const long = "Mechanisms of immune tolerance in the pancreatic islet and the tissues around it (R01 Clinical Trial Not Allowed)";
    const short = shortTitle(long);
    expect(short.endsWith("…")).toBe(true);
    expect(short.length).toBeLessThanOrEqual(SUPPORT_TITLE_CHARS + 1);
    expect(long.startsWith(short.slice(0, -1))).toBe(true);
    // Whole words: what follows the cut in the title is a space.
    expect(long[short.length - 1]).toBe(" ");
  });

  it("does not end on a comma or a dash", () => {
    expect(shortTitle("One two three four five six seven eight nine, ten eleven twelve", 45)).toBe("One two three four five six seven eight nine…");
  });
});

describe("which notices a paper supports", () => {
  it("names a notice only where its stored answer cites the paper’s PubMed number", () => {
    const by = supportsByPaper([notice(1, ["100", "200"]), notice(2, ["200"]), notice(3, [])]);
    expect(by.get("100")?.map((s) => s.opportunityId)).toEqual(["notice-1"]);
    expect(by.get("200")?.map((s) => s.opportunityId)).toEqual(["notice-1", "notice-2"]);
    expect(by.has("300")).toBe(false);
  });

  it("names a notice once for a paper, however often the answer cites it", () => {
    expect(supportsByPaper([notice(1, ["100", "100"])]).get("100")).toHaveLength(1);
  });

  it("does not match a paper by its title", () => {
    const view = buildPapers({ research: research([paper({ pmid: "100", title: "An invented notice number 1" })]), listed: [notice(1, ["999"])], firstName: "Maya" });
    expect(view.rows[0]!.supports).toEqual([]);
    expect(view.first).toEqual([]);
  });

  it("names at most three, and counts the rest", () => {
    const listed = [1, 2, 3, 4, 5].map((n) => notice(n, ["100"]));
    const row = buildPapers({ research: research([paper({ pmid: "100" })]), listed, firstName: "Maya" }).rows[0]!;
    expect(row.supports.map((s) => s.opportunityId)).toEqual(["notice-1", "notice-2", "notice-3"]);
    expect(row.supports).toHaveLength(SUPPORTS_SHOWN);
    expect(row.supportsMore).toBe(2);
  });

  it("leaves a cited paper that is not in the record out, without a row", () => {
    const view = buildPapers({ research: research([paper({ pmid: "100" })]), listed: [notice(1, ["555"])], firstName: "Maya" });
    expect(view.rows.map((r) => r.pmid)).toEqual(["100"]);
  });
});

describe("Read these first", () => {
  it("puts the papers behind the listed notices first, the most cited first", () => {
    const papers = [paper({ pmid: "a", year: 2026 }), paper({ pmid: "b", year: 2020 }), paper({ pmid: "c", year: 2024 })];
    const view = buildPapers({ research: research(papers), listed: [notice(1, ["b", "c"]), notice(2, ["b"])], firstName: "Maya" });
    expect(view.first.map((r) => r.pmid)).toEqual(["b", "c"]);
    expect(view.first.every((r) => !r.recent)).toBe(true);
  });

  it("breaks a tie by the newer paper, then the one they led", () => {
    const papers = [paper({ pmid: "old", year: 2019 }), paper({ pmid: "new", year: 2025 }), paper({ pmid: "led", year: 2019, led: true, role: "Last author" })];
    const view = buildPapers({ research: research(papers, [theme(0, "Theme one", true)]), listed: [notice(1, ["old", "new", "led"])], firstName: "Maya" });
    expect(view.first.map((r) => r.pmid)).toEqual(["new", "led", "old"]);
  });

  it("then adds the newest paper they led in each named theme, tagged as recent work", () => {
    const papers = [
      paper({ pmid: "t0-co", year: 2026, themeK: 0 }),
      paper({ pmid: "t0-led", year: 2025, themeK: 0, led: true, role: "First author" }),
      paper({ pmid: "t0-older", year: 2021, themeK: 0, led: true, role: "Last author" }),
      paper({ pmid: "t1-led", year: 2023, themeK: 1, led: true, role: "Last author", theme: "Theme two" }),
      paper({ pmid: "cited", year: 2018, themeK: 1, theme: "Theme two" }),
    ];
    const view = buildPapers({ research: research(papers), listed: [notice(1, ["cited"])], firstName: "Maya" });
    expect(view.first.map((r) => [r.pmid, r.recent])).toEqual([
      ["cited", false],
      ["t0-led", true],
      ["t1-led", true],
    ]);
    // The tag is on the copy under "Read these first", not on the paper wherever it is listed.
    expect(view.rows.every((r) => !r.recent)).toBe(true);
  });

  it("does not repeat a theme’s newest paper that an answer already cites", () => {
    const papers = [paper({ pmid: "both", year: 2025, led: true, role: "Last author" }), paper({ pmid: "second", year: 2024, led: true, role: "First author" })];
    const view = buildPapers({ research: research(papers), listed: [notice(1, ["both"])], firstName: "Maya" });
    expect(view.first.map((r) => r.pmid)).toEqual(["both"]);
  });

  it("takes nothing from the group of other topics, or from papers in no theme", () => {
    const papers = [paper({ pmid: "other", themeK: 1, led: true, role: "Last author", theme: "Other topics" }), paper({ pmid: "loose", themeK: -1, led: true, role: "Last author", theme: "Not grouped" })];
    const view = buildPapers({ research: research(papers, [theme(0, "Theme one"), theme(1, "Other topics", true)]), listed: [], firstName: "Maya" });
    expect(view.first).toEqual([]);
  });

  it("holds at most twelve, the cited ones first", () => {
    const cited = Array.from({ length: READ_FIRST_MOST + 3 }, (_, i) => paper({ pmid: `c${String(i).padStart(2, "0")}`, year: 2000 + i }));
    const led = paper({ pmid: "led", year: 2026, led: true, role: "Last author" });
    const view = buildPapers({ research: research([led, ...cited]), listed: [notice(1, cited.map((p) => p.pmid))], firstName: "Maya" });
    expect(view.first).toHaveLength(READ_FIRST_MOST);
    expect(view.first.some((r) => r.recent)).toBe(false);
    const few = buildPapers({ research: research([led, ...cited.slice(0, READ_FIRST_MOST - 1)]), listed: [notice(1, cited.map((p) => p.pmid))], firstName: "Maya" });
    expect(few.first).toHaveLength(READ_FIRST_MOST);
    expect(few.first[READ_FIRST_MOST - 1]).toMatchObject({ pmid: "led", recent: true });
  });

  it("never holds a paper that is not counted, though it still says what it supports", () => {
    const papers = [paper({ pmid: "gone", led: true, role: "Last author", note: "Not counted" })];
    const view = buildPapers({ research: research(papers), listed: [notice(1, ["gone"])], firstName: "Maya" });
    expect(view.first).toEqual([]);
    expect(view.rows[0]!.supports).toHaveLength(1);
  });

  it("says why the papers are there, and says so when no notice cites one", () => {
    const papers = [paper({ pmid: "cited" }), paper({ pmid: "led", led: true, role: "Last author", themeK: 1 })];
    expect(buildPapers({ research: research(papers), listed: [notice(1, ["cited"])], firstName: "Maya" }).firstLine).toBe("The papers behind the notices in Maya’s list, then the newest paper Maya led in each theme.");
    expect(buildPapers({ research: research(papers.slice(0, 1)), listed: [notice(1, ["cited"])], firstName: "Maya" }).firstLine).toBe("The papers behind the notices in Maya’s list.");
    expect(buildPapers({ research: research(papers), listed: [], firstName: "Maya" }).firstLine).toBe("No notice in Maya’s list cites a paper yet. These are the newest papers Maya led in each theme.");
    expect(buildPapers({ research: research([paper({ pmid: "co" })]), listed: [], firstName: "Maya" }).firstLine).toBe("");
  });
});

describe("the three sets and the filters", () => {
  it("counts the papers they led and all of them, and says so without a pronoun", () => {
    const papers = [paper({ pmid: "a", year: 2026, led: true, role: "Last author" }), paper({ pmid: "b", year: 2012 }), paper({ pmid: "c", year: 2020, led: true, role: "Sole author" })];
    const view = buildPapers({ research: research(papers), listed: [], firstName: "Maya" });
    expect(view.counts).toMatchObject({ led: 2, all: 3 });
    expect(view.line).toBe("3 accepted papers, 2012 to 2026. Maya led 2 as first, senior or only author.");
    expect(view.line).not.toMatch(/\b(she|he|her|his)\b/i);
  });

  it("reads well for someone with no paper", () => {
    const view = buildPapers({ research: research([], []), listed: [notice(1, ["100"])], firstName: "Maya" });
    expect(view).toMatchObject({ rows: [], first: [], counts: { first: 0, led: 0, all: 0 }, line: "No accepted paper on record in Atlas.", parts: [], themes: [] });
  });

  it("offers the parts that occur, in one order, and the themes in the order of the theme list", () => {
    const papers = [paper({ pmid: "a", role: "Group member", themeK: 1, theme: "Theme two" }), paper({ pmid: "b", role: "Last author", led: true }), paper({ pmid: "c", role: "Role unverified", themeK: -1, theme: "Not grouped" })];
    const view = buildPapers({ research: research(papers), listed: [], firstName: "Maya" });
    expect(view.parts).toEqual(["Senior author", "Named in the study group", PART_UNKNOWN]);
    expect(view.themes).toEqual([
      { k: 0, name: "Theme one" },
      { k: 1, name: "Theme two" },
      { k: -1, name: "Not grouped" },
    ]);
  });
});

describe("the notices in the person’s list", () => {
  it("are every notice in the list once, in the list’s order, each with the papers its answer cites", () => {
    const row = (id: string) => ({ opportunityId: id, title: `Notice ${id}`, evidenceHref: `/orbit/opportunities/${id}?person=x` });
    const raise = { groups: [{ rows: [row("a"), row("b")] }, { rows: [row("c"), row("a")] }] } as unknown as Parameters<typeof listedNotices>[0];
    const listed = listedNotices(raise, new Map([["a", ["100"]], ["zzz", ["900"]]]));
    expect(listed.map((n) => n.opportunityId)).toEqual(["a", "b", "c"]);
    expect(listed[0]).toEqual({ opportunityId: "a", title: "Notice a", href: "/orbit/opportunities/a?person=x", pmids: ["100"], awards: [], trials: [] });
    expect(listed[1]!.pmids).toEqual([]);
  });

  it("carry the awards and trials each answer cites, where those were read", () => {
    const row = (id: string) => ({ opportunityId: id, title: `Notice ${id}`, evidenceHref: `/orbit/opportunities/${id}?person=x` });
    const raise = { groups: [{ rows: [row("a"), row("b")] }] } as unknown as Parameters<typeof listedNotices>[0];
    const listed = listedNotices(raise, new Map(), new Map([["a", { awards: ["R01XX900001"], trials: ["NCT00000001"] }]]));
    expect(listed.map((n) => [n.awards, n.trials])).toEqual([[["R01XX900001"], ["NCT00000001"]], [[], []]]);
  });
});

describe("the invented people", () => {
  const view = (key: string) => {
    const who = FIXTURE_PEOPLE.find((p) => p.key === key)!;
    const page = buildPerson({ ...fixturePersonFacts(who.id, { community: null, calendar: "ucsf", papers: null })!, photo: null });
    const record = fixtureResearch(who.id)!;
    const research = buildResearch({ id: who.id, name: who.name, today: FIXTURE_TODAY, record });
    const facts = raiseFactsOf({ results: fixtureReadResults(who.id), noticeOf: fixtureRaiseNotice, details: fixtureStoredDetails(who.id), today: FIXTURE_TODAY, calendar: "ucsf", slug: null });
    const raise = groupToRaise({ firstName: page.firstName, today: FIXTURE_TODAY, rows: page.open.rows, general: facts.general, funding: ownFunding(research.grants.rows, FIXTURE_TODAY), grants: research.grants.rows });
    const listed = listedNotices(raise, facts.cites);
    return { listed, papers: buildPapers({ research, listed, firstName: page.firstName }), research };
  };

  it.each(["maya", "eli", "sana", "omar", "ines"])("%s: a paper says Supports only for a listed notice whose answer cites it", (key) => {
    const { listed, papers } = view(key);
    const cites = new Map(listed.map((n) => [n.opportunityId, new Set(n.pmids)]));
    for (const r of papers.rows) for (const s of r.supports) expect(cites.get(s.opportunityId)?.has(r.pmid)).toBe(true);
    // And the other way: every cited paper on record says so.
    const held = new Set(papers.rows.map((r) => r.pmid));
    for (const n of listed) for (const pmid of n.pmids) if (held.has(pmid)) expect(papers.rows.find((r) => r.pmid === pmid)!.supports.length + papers.rows.find((r) => r.pmid === pmid)!.supportsMore).toBeGreaterThan(0);
    expect(papers.first.length).toBeLessThanOrEqual(READ_FIRST_MOST);
    expect(papers.counts.all).toBe(papers.rows.length);
  });

  it("gives one invented person a paper that three notices cite, first, and recent work in each theme", () => {
    const { papers, research } = view("maya");
    expect(papers.first[0]!.supports).toHaveLength(3);
    expect(papers.first.some((r) => r.recent)).toBe(true);
    const named = research.research.rows.filter((t) => !t.other).map((t) => t.k);
    // Every named theme is under "Read these first", by a cited paper or by its newest led one.
    for (const k of named) expect(papers.first.some((r) => r.themeK === k)).toBe(true);
  });
});
