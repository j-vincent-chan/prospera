import { describe, expect, it } from "vitest";
import { ANA, BO, rawShare } from "@/lib/atlas-share/__fixtures__/share";
import { parseViewRows } from "@/lib/atlas-share/contract";
import { countWorks, papersWithThemes } from "@/lib/atlas-share/paper-themes";

const share = rawShare();
const papers = parseViewRows("papers", share.views.papers);
const paperThemes = parseViewRows("paper_themes", share.views.paper_themes);
const themes = parseViewRows("themes", share.views.themes);

describe("two clocks: a paper Atlas has not grouped yet", () => {
  it("is shown without a theme, never dropped", () => {
    const rows = papersWithThemes(ANA, papers, paperThemes, themes);
    expect(rows.map((r) => [r.paper.pmid, r.theme?.name ?? null])).toEqual([
      ["1001", "Islets"],
      ["1002", "Islets"],
      // In papers, in no row of paper_themes: accepted after the page was built.
      ["1003", null],
      // A correction notice is not grouped either.
      ["1004", null],
    ]);
    expect(rows[2]!.themeSubjects).toEqual([]);
  });

  it("uses the set of themes Atlas shows first, or the community asked for", () => {
    expect(papersWithThemes(ANA, papers, paperThemes, themes)[0]!.themeSubjects).toEqual(["Islets"]);
    const other = papersWithThemes(ANA, papers, paperThemes, themes, "bakar-immunox-initiative");
    expect(other.map((r) => r.theme?.name ?? null)).toEqual(["Autoimmunity", "Autoimmunity", null, null]);
  });

  it("keeps each person's papers and themes apart", () => {
    const rows = papersWithThemes(BO, papers, paperThemes, themes);
    expect(rows.map((r) => [r.paper.pmid, r.theme?.name ?? null])).toEqual([
      ["1001", "T cells"],
      ["2001", "T cells"],
    ]);
  });

  it("does not take a paper's theme from a theme row that is missing", () => {
    const rows = papersWithThemes(ANA, papers, paperThemes, themes.filter((t) => t.theme_index !== 0));
    expect(rows.every((r) => r.theme === null && r.themeSubjects.length === 0)).toBe(true);
  });

  it("leaves correction notices out of a count of works", () => {
    expect(countWorks(papers.filter((p) => p.person_id === ANA))).toBe(3);
  });
});
