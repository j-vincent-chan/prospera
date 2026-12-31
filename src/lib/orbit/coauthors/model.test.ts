/** Everyone here is invented. */
import { describe, expect, it } from "vitest";
import { agreedFullName, alignFullNames, authorsFromSummary, BIG_PAPER, buildCoAuthors, isSelf, KEEP, MAX_ROWS, nameParts, selfOf, type OwnPaper, type PaperAuthors } from "@/lib/orbit/coauthors/model";

const paper = (pmid: string, year: number | null, led = false): OwnPaper => ({ pmid, year, led });
const lists = (o: Record<string, string[] | PaperAuthors>) => new Map(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? { authors: v, count: v.length } : v]));
const build = (papers: OwnPaper[], authors: Map<string, PaperAuthors> | null, name = "Maya Chen") => buildCoAuthors({ name, today: "2026-12-30", papers, authors });

describe("names as PubMed prints them", () => {
  it("splits a family name from initials, and leaves a name without initials whole", () => {
    expect(nameParts("Duarte I")).toEqual({ family: "duarte", initials: "i" });
    expect(nameParts("van der Berg JT")).toEqual({ family: "van der berg", initials: "jt" });
    expect(nameParts("Ríos P")).toEqual({ family: "rios", initials: "p" });
    expect(nameParts("Ruiz-Ávila JÁ")).toEqual({ family: "ruiz-avila", initials: "ja" });
    expect(nameParts("Example Study Group")).toEqual({ family: "example study group", initials: "" });
  });

  it("knows the person on their own paper, written either way round, and not a namesake with another initial", () => {
    for (const name of ["Maya Chen", "Chen, Maya", "Maya K. Chen"]) {
      expect(isSelf("Chen M", selfOf(name)), name).toBe(true);
      expect(isSelf("Chen MK", selfOf(name)), name).toBe(true);
      expect(isSelf("Chen L", selfOf(name)), name).toBe(false);
      expect(isSelf("Cheng M", selfOf(name)), name).toBe(false);
    }
    expect(isSelf("van der Berg J", selfOf("Jo Berg"))).toBe(true);
  });
});

describe("the map made with the list", () => {
  it("places each co-author by the theme of the person's own papers they are on, and joins the ones on the same papers", () => {
    const themed = (pmid: string, theme: number | null): OwnPaper => ({ pmid, year: 2025, led: false, theme });
    const view = build([themed("1", 0), themed("2", 0), themed("3", 1), themed("4", -1), themed("5", null)], lists({ "1": ["Chen M", "Duarte I", "Okafor C"], "2": ["Duarte I", "Chen M", "Okafor C"], "3": ["Brandt L", "Duarte I", "Chen M"], "4": ["Chen M", "Brandt L"], "5": ["Chen M", "Tamura K"] }));
    expect(view.map!.nodes.map((n) => [n.name, n.papers, n.theme])).toEqual([["Duarte I", 3, 0], ["Okafor C", 2, 0], ["Brandt L", 2, 1], ["Tamura K", 1, null]]);
    expect(view.map!.links).toEqual([{ a: "duarte i", b: "okafor c", papers: 2 }]);
    // The person is on no line and is no dot.
    expect(JSON.stringify(view.map)).not.toMatch(/chen m/i);
  });

  it("is left out where there are too few people, or nothing could be read", () => {
    expect(build([paper("1", 2020)], lists({ "1": ["Chen M", "Duarte I"] })).map).toBeNull();
    expect(build([paper("1", 2020)], null).map).toBeNull();
    expect(build([], lists({})).map).toBeNull();
  });
});

describe("everyone a person has written with", () => {
  const papers = [paper("1", 2026, true), paper("2", 2024), paper("3", 2019, true), paper("4", null)];
  const view = build(papers, lists({ "1": ["Chen M", "Duarte I", "Okafor C"], "2": ["Duarte I", "Chen M", "Brandt L"], "3": ["Okafor C", "Duarte I", "Chen M"], "4": ["Chen M", "Duarte I"] }));

  it("counts each name once a paper, most papers together first, and never the person", () => {
    expect(view.state).toBe("ready");
    expect(view.rows.map((r) => [r.name, r.papers])).toEqual([["Duarte I", 4], ["Okafor C", 2], ["Brandt L", 1]]);
    expect(view.line).toBe("3 people have written with you, across your 4 papers.");
    expect(view.notes).toEqual([]);
    expect(build([paper("1", 2020)], lists({ "1": ["Chen M", "Duarte I", "Duarte I"] })).rows).toMatchObject([{ name: "Duarte I", papers: 1 }]);
  });

  it("says the years, what is recent, who led, and which papers, newest first", () => {
    expect(view.since).toBe(2024);
    expect(view.rows[0]).toMatchObject({ years: "2019 to 2026", recent: 2, theyLed: 2, youLed: 2, pmids: ["1", "2", "3", "4"], pmidsMore: 0 });
    expect(view.rows[1]).toMatchObject({ years: "2019 to 2026", recent: 1, theyLed: 2, youLed: 2 });
    expect(view.rows[2]).toMatchObject({ years: "2024", recent: 1, theyLed: 1, youLed: 0 });
  });

  it("holds one row for a name whatever its case or accents, and two for two printings of it", () => {
    const v = build([paper("1", 2020), paper("2", 2021), paper("3", 2022)], lists({ "1": ["Ríos P", "Chen M"], "2": ["Rios P", "Chen M"], "3": ["Rios PA", "Chen M"] }));
    expect(v.rows.map((r) => [r.name, r.papers])).toEqual([["Ríos P", 2], ["Rios PA", 1]]);
  });

  it("leaves out a paper whose list has not been read, and says so", () => {
    const v = build(papers, lists({ "1": ["Chen M", "Duarte I"] }));
    expect(v.line).toBe("1 person has written with you, across 1 of your 4 papers.");
    expect(v.notes).toEqual(["3 papers are not counted: their author lists have not been read yet."]);
  });

  it("leaves out a study group's paper, so that hundreds of names do not fill the list", () => {
    const crowd = Array.from({ length: BIG_PAPER + 1 }, (_, i) => `Person${i} A`);
    const v = build([paper("1", 2020), paper("2", 2021), paper("3", 2022)], lists({ "1": ["Chen M", "Duarte I"], "2": crowd, "3": { authors: [], count: 412 } }));
    expect(v.rows.map((r) => r.name)).toEqual(["Duarte I"]);
    expect(v.notes).toEqual([`2 papers with more than ${BIG_PAPER} authors are left out, so that a large study group does not fill the list.`]);
  });

  it("does not say who led a paper whose list was not kept whole", () => {
    const v = build([paper("1", 2020)], lists({ "1": { authors: ["Duarte I", "Chen M"], count: 9 } }));
    expect(v.rows[0]).toMatchObject({ papers: 1, theyLed: 0 });
  });

  it("takes the person off where most of their papers print them another way", () => {
    const own = Array.from({ length: 6 }, (_, i) => paper(String(i), 2020));
    const v = build(own, lists(Object.fromEntries(own.map((p, i) => [p.pmid, ["Chen KM", "Duarte I", ...(i === 0 ? ["Chen L"] : [])]]))), "Maya Chen");
    expect(v.rows.map((r) => r.name)).toEqual(["Duarte I", "Chen L"]);
  });

  it.each([["Ana Ruiz-Lindqvist", "Ruiz A"], ["Ana Ruiz Lindqvist", "Ruiz AB"], ["Ana Ruiz Lindqvist", "Ruiz-Lindqvist A"]])("takes %s off where most of their papers print them as %s, and keeps a mentor who is on as many", (name, printed) => {
    const own = Array.from({ length: 6 }, (_, i) => paper(String(i), 2020));
    const v = build(own, lists(Object.fromEntries(own.map((p) => [p.pmid, [printed, "Duarte I", "Ruiz C", "Okafor A"]]))), name);
    expect(v.rows.map((r) => r.name).sort()).toEqual(["Duarte I", "Okafor A", "Ruiz C"]);
  });

  it("is plain about nothing to count", () => {
    expect(build([], lists({}))).toMatchObject({ state: "none", rows: [] });
    expect(build(papers, null)).toMatchObject({ state: "unread", rows: [] });
    expect(build(papers, lists({}))).toMatchObject({ state: "unread", line: "The author lists of your papers have not been read yet, so your co-authors cannot be counted." });
    expect(build([paper("1", 2020)], lists({ "1": ["Chen M"] }))).toMatchObject({ state: "ready", rows: [], line: "No co-author is listed on the one paper that could be read." });
  });

  it("lists at most a set number, and says how many more there are", () => {
    const many = Array.from({ length: BIG_PAPER - 1 }, (_, i) => `Person${i} A`);
    const own = Array.from({ length: 8 }, (_, i) => paper(String(i), 2020));
    const v = build(own, lists(Object.fromEntries(own.map((p, i) => [p.pmid, ["Chen M", ...many.map((m) => `${m}${i}`.replace(/ A(\d)$/, "$1 A"))]]))));
    expect(v.rows).toHaveLength(MAX_ROWS);
    expect(v.more).toBe(8 * (BIG_PAPER - 1) - MAX_ROWS);
  });

  it("says nothing of fit, and names no one's page", () => {
    expect(JSON.stringify(view)).not.toMatch(/fit|tier|score|href|investigatorId/i);
  });
});

describe("what is kept of PubMed's summary of a paper", () => {
  it("keeps people in order, study groups apart, and nothing of a very large paper but its size", () => {
    expect(authorsFromSummary({ authors: [{ name: "Duarte I", authtype: "Author" }, { name: " Chen  M ", authtype: "Author" }, { name: "Example Study Group", authtype: "CollectiveName" }, { name: 7 }, null] })).toEqual({ authors: ["Duarte I", "Chen M"], collectives: ["Example Study Group"], count: 2 });
    expect(authorsFromSummary({ authors: Array.from({ length: KEEP + 1 }, (_, i) => ({ name: `P${i} A`, authtype: "Author" })) })).toEqual({ authors: [], collectives: [], count: KEEP + 1 });
    for (const bad of [null, {}, { authors: "x" }, "x"]) expect(authorsFromSummary(bad)).toEqual({ authors: [], collectives: [], count: 0 });
  });
});

describe("a co-author's full name", () => {
  const who = (lastName: string, foreName: string) => ({ lastName, foreName });

  it("puts the full record's first name beside the name that was kept, and nothing where the record gives initials only", () => {
    expect(alignFullNames(["Duarte I", "Chen M", "Ríos P", "van der Berg JT", "Okafor C"], [who("Duarte", "Inês"), who("Chen", "Maya K."), who("Ríos", "P"), who("van der Berg", "J Thomas"), who("Okafor", "CN")])).toEqual(["Inês Duarte", "Maya K Chen", "", "J Thomas van der Berg", ""]);
    expect(alignFullNames(["Ahn SY"], [who("Ahn", "Seo-Yeon")])).toEqual(["Seo-Yeon Ahn"]);
    expect(alignFullNames(["Duarte I"], [])).toEqual([""]);
    expect(alignFullNames([], [who("Duarte", "Inês")])).toEqual([]);
  });

  it("never moves a name onto someone else: the family name and the first initial must be the same", () => {
    // The record leaves one person out, and names another the summary does not have.
    expect(alignFullNames(["Duarte I", "Chen M", "Okafor C"], [who("Duarte", "Inês"), who("Okafor", "Chidi")])).toEqual(["Inês Duarte", "", "Chidi Okafor"]);
    expect(alignFullNames(["Duarte I", "Okafor C"], [who("Duarte", "Inês"), who("Example", "Extra"), who("Okafor", "Chidi")])).toEqual(["Inês Duarte", "Chidi Okafor"]);
    expect(alignFullNames(["Duarte I"], [who("Duarte", "Rui")])).toEqual([""]);
    expect(alignFullNames(["Duarte I"], [who("Duart", "Inês")])).toEqual([""]);
  });

  it("is the one given most often, and none where the papers give two first names", () => {
    const forms = (o: Record<string, number>) => new Map(Object.entries(o));
    expect(agreedFullName(forms({}))).toBeNull();
    expect(agreedFullName(forms({ "Inês Duarte": 1 }))).toBe("Inês Duarte");
    expect(agreedFullName(forms({ "Ines Duarte": 1, "Inês M Duarte": 3, "Inês Duarte": 3 }))).toBe("Inês M Duarte");
    expect(agreedFullName(forms({ "J Thomas Mercer": 2, "John Thomas Mercer": 1 }))).toBe("J Thomas Mercer");
    expect(agreedFullName(forms({ "Ming Chen": 5, "Mei Chen": 1 }))).toBeNull();
  });

  it("is what a row is written by, while the row is still counted by what PubMed prints", () => {
    const own = [paper("1", 2024), paper("2", 2023), paper("3", 2001), paper("4", 2022)];
    const full = (authors: string[], names: string[] | null): PaperAuthors => ({ authors, count: authors.length, full: names });
    const v = build(own, lists({
      "1": full(["Chen M", "Duarte I", "Vance N", "Lund H"], ["Maya Chen", "Inês Duarte", "Nora Vance", ""]),
      "2": full(["Duarte I", "Vance N", "Chen M"], ["Inês Duarte", "Neil Vance", "Maya Chen"]),
      // An older paper gives initials only, and one whose full record has not been read gives nothing.
      "3": full(["Duarte I", "Chen M"], ["", ""]),
      "4": full(["Duarte I", "Lund H", "Chen M"], null),
    }));
    expect(v.rows.map((r) => [r.name, r.printed, r.key, r.papers])).toEqual([["Inês Duarte", "Duarte I", "duarte i", 4], ["Lund H", "Lund H", "lund h", 2], ["Vance N", "Vance N", "vance n", 2]]);
    // The map writes the family name, and the list beside it the name the row has.
    expect(v.map!.nodes.map((n) => [n.name, n.short]).sort()).toEqual([["Inês Duarte", "Duarte"], ["Lund H", "Lund"], ["Vance N", "Vance"]]);
  });

  it("is not used where the two lists of a paper are not the same length", () => {
    const v = build([paper("1", 2024)], lists({ "1": { authors: ["Chen M", "Duarte I"], count: 2, full: ["Inês Duarte"] } }));
    expect(v.rows.map((r) => r.name)).toEqual(["Duarte I"]);
  });
});
