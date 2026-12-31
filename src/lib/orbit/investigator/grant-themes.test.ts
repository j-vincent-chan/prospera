/**
 * The theme of a grant: read from the grants its papers acknowledge, and
 * never from a title or a date. Everyone and every number here is invented.
 */
import { describe, expect, it } from "vitest";
import { buildGrantThemes, GRANT_THEME_MIN, grantSerials, grantsFromXml, grantThemeWords } from "@/lib/orbit/investigator/grant-themes";

const THEMES = [
  { k: 0, name: "Tolerance" },
  { k: 1, name: "Diabetes" },
];
/** `themes` is one digit per paper: the theme each paper is in. Every paper names `grant`. */
const papersNaming = (grant: string, themes: string, from = 0) => {
  const papers = [...themes].map((t, i) => ({ pmid: String(1000 + from + i), themeK: Number(t) }));
  return { papers, acknowledged: new Map(papers.map((p) => [p.pmid, [grant]] as const)) };
};

describe("a paper's grant numbers", () => {
  it("are read from its PubMed record as printed, once each", () => {
    const xml = `<PubmedArticle><GrantList CompleteYN="Y"><Grant><GrantID>R01 AI052116</GrantID><Acronym>AI</Acronym><Agency>NIAID NIH HHS</Agency></Grant><Grant><GrantID>P30 DK063720</GrantID></Grant><Grant><GrantID>R01 AI052116</GrantID></Grant><Grant><GrantID>Smith &amp; Jones 12/3</GrantID></Grant><Grant><Agency>Wellcome Trust</Agency></Grant></GrantList></PubmedArticle>`;
    expect(grantsFromXml(xml)).toEqual(["R01 AI052116", "P30 DK063720", "Smith & Jones 12/3"]);
    expect(grantsFromXml("<PubmedArticle><ArticleTitle>No grants</ArticleTitle></PubmedArticle>")).toEqual([]);
    // Something far too long to be a grant number is left out.
    expect(grantsFromXml(`<GrantID>${"x".repeat(200)}</GrantID>`)).toEqual([]);
  });

  it("are matched by institute and serial number, however they are written", () => {
    for (const written of ["R01 AI052116", "R01AI052116", "5R01AI052116-21A1", "AI052116", "AI52116", "R37-AI-052116", "r01 ai 052116", "1 R01 AI052116-01"]) expect(grantSerials(written), written).toEqual(["AI052116"]);
    expect(grantSerials("UG3DK142187 / UH3DK142187")).toEqual(["DK142187"]);
    expect(grantSerials("P30 DK063720")).toEqual(["DK063720"]);
    // Older papers print shorter numbers.
    expect(grantSerials("1R01 AG-8145-01")).toEqual(["AG008145"]);
    expect(grantSerials("HL47412")).toEqual(["HL047412"]);
    // A foundation's own numbering, a missing number and a longer run of digits are no NIH number.
    for (const other of ["MR/K012345/1", "BB/M011178/1", "Wellcome 098051", "", null, "AI0521167", "HHSN272201400008C"]) expect(grantSerials(other), String(other)).toEqual([]);
  });
});

describe("a grant's theme", () => {
  it("is the leading theme among the papers that acknowledge it", () => {
    const { papers, acknowledged } = papersNaming("R01 AI052116", "00001");
    const out = buildGrantThemes({ grants: [{ key: "a", number: "R01AI052116" }, { key: "b", number: "R21CA301376" }], papers, themes: THEMES, acknowledged });
    expect(out.state).toBe("ready");
    expect(out.by).toEqual({ a: { k: 0, name: "Tolerance", n: 4, of: 5 } });
    expect(out.papers).toEqual({ a: 5, b: 0 });
    expect(grantThemeWords(out, "a")).toBe("Tolerance · 4 of your 5 papers that acknowledge this grant");
    expect(grantThemeWords(out, "b")).toBe("None yet · no paper on your record acknowledges this grant");
  });

  it("is left plain on a tie, on one paper, and where its papers are in no named theme", () => {
    const tie = papersNaming("AI052116", "0011");
    const tied = buildGrantThemes({ grants: [{ key: "a", number: "R01AI052116" }], ...tie, themes: THEMES });
    expect(tied.by).toEqual({});
    expect(grantThemeWords(tied, "a")).toBe("No one theme · your 4 papers that acknowledge this grant are spread across themes");

    const one = buildGrantThemes({ grants: [{ key: "a", number: "R01AI052116" }], ...papersNaming("AI052116", "0"), themes: THEMES });
    expect(GRANT_THEME_MIN).toBe(2);
    expect(one.by).toEqual({});
    expect(grantThemeWords(one, "a")).toBe("None yet · one paper on your record acknowledges this grant");

    // Papers Atlas has put in no named theme count as the grant's papers, and never lead it.
    const loose = buildGrantThemes({ grants: [{ key: "a", number: "R01AI052116" }], ...papersNaming("AI052116", "99990"), themes: THEMES });
    expect(loose.by).toEqual({});
    expect(loose.papers).toEqual({ a: 5 });
    // A few papers in a named theme do not lead a grant whose papers are mostly in none.
    const few = buildGrantThemes({ grants: [{ key: "a", number: "R01AI052116" }], ...papersNaming("AI052116", "99900"), themes: THEMES });
    expect(few.by).toEqual({});
    const some = buildGrantThemes({ grants: [{ key: "a", number: "R01AI052116" }], ...papersNaming("AI052116", "99000"), themes: THEMES });
    expect(some.by.a).toEqual({ k: 0, name: "Tolerance", n: 3, of: 5 });
  });

  it("says all or both where every paper is in the one theme, and counts a paper once however often it names the grant", () => {
    const both = buildGrantThemes({ grants: [{ key: "a", number: "R01AI052116" }], papers: [{ pmid: "1", themeK: 1 }, { pmid: "2", themeK: 1 }], themes: THEMES, acknowledged: new Map([["1", ["R01 AI052116", "AI052116", "5R01AI052116-20"]], ["2", ["AI52116"]]]) });
    expect(both.by.a).toEqual({ k: 1, name: "Diabetes", n: 2, of: 2 });
    expect(grantThemeWords(both, "a")).toBe("Diabetes · both of your papers that acknowledge this grant");
    const all = buildGrantThemes({ grants: [{ key: "a", number: "R01AI052116" }], ...papersNaming("AI052116", "111"), themes: THEMES });
    expect(grantThemeWords(all, "a")).toBe("Diabetes · all 3 of your papers that acknowledge this grant");
  });

  it("follows the grant through its renewals and a change of award type, and takes nothing from a paper that is not theirs to count", () => {
    const { papers, acknowledged } = papersNaming("R01 AI052116", "00");
    // The same grant, later a MERIT award: one serial number.
    expect(buildGrantThemes({ grants: [{ key: "merit", number: "R37AI052116" }], papers, themes: THEMES, acknowledged }).by.merit?.n).toBe(2);
    // A paper PubMed lists grants for that is not among their counted papers is never read.
    expect(buildGrantThemes({ grants: [{ key: "a", number: "R01AI052116" }], papers: [], themes: THEMES, acknowledged }).papers).toEqual({ a: 0 });
  });

  it("says nothing either way where the papers' grants have not been read", () => {
    const out = buildGrantThemes({ grants: [{ key: "a", number: "R01AI052116" }], ...papersNaming("AI052116", "000"), acknowledged: null, themes: THEMES });
    expect(out).toEqual({ state: "unread", by: {}, papers: {} });
    expect(grantThemeWords(out, "a")).toBeNull();
    expect(buildGrantThemes({ grants: null, papers: [], themes: THEMES, acknowledged: new Map() })).toEqual({ state: "ready", by: {}, papers: {} });
  });
});
