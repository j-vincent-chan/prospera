/**
 * "Where the work is heading" (profile spec, section 9): a theme's share of
 * the recent papers against its share of the earlier ones, in counts. Every
 * paper and theme here is invented.
 */
import { describe, expect, it } from "vitest";
import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildDirection, directionWord } from "@/lib/orbit/people/direction";
import { HEADING_MIN_PAPERS, HEADING_RECENT_YEARS, HEADING_SHARE_POINTS, HEADING_THEME_PAPERS, HEADING_THEMES } from "@/lib/orbit/people/profile-rules";
import { buildResearch, type ResearchView } from "@/lib/orbit/people/research";

const TODAY = FIXTURE_TODAY; // 2026-12-21, so "recent" is 2021 onward

type Paper = ResearchView["papers"]["rows"][number];
const THEMES = ["Theme one", "Theme two", "Theme three", "Theme four"];
let made = 0;
/** `n` papers of one theme in one year. */
const some = (n: number, year: number | null, themeK: number, over: Partial<Paper> = {}): Paper[] =>
  Array.from({ length: n }, () => ({ pmid: String(7000 + made++), year, title: "An invented paper", journal: null, theme: THEMES[themeK] ?? "Other topics", themeK, role: "Co-author", led: false, note: null, ...over }));
const research = (papers: Paper[]) =>
  ({
    papers: { rows: papers, line: "" },
    research: { sentence: "", years: [], rows: [...THEMES.map((name, k) => ({ k, name, rgb: [k, k, k] as const, other: false, papers: 0, led: 0, line: "", strip: [] })), { k: 9, name: "Other topics", rgb: [90, 90, 90] as const, other: true, papers: 0, led: 0, line: "", strip: [] }], who: { all: 0, led: 0, other: 0 }, alt: "" },
  }) as unknown as Pick<ResearchView, "papers" | "research">;
const direction = (papers: Paper[], today = TODAY) => buildDirection({ research: research(papers), firstName: "Maya", today });

describe("the word for a theme", () => {
  const total = { recent: 40, earlier: 60 };

  it("is Growing with enough recent papers and a share up by ten points or more", () => {
    // 12 of 40 is 30%, and 12 of 60 is 20%: up by exactly ten points.
    expect(directionWord({ recent: 12, earlier: 12 }, total)).toBe("Growing");
    expect(directionWord({ recent: 12, earlier: 13 }, total)).toBe("Steady");
  });

  it("is not Growing on a handful of recent papers, however far the share moved", () => {
    expect(directionWord({ recent: HEADING_THEME_PAPERS - 1, earlier: 0 }, { recent: 5, earlier: 60 })).toBe("Steady");
    expect(directionWord({ recent: HEADING_THEME_PAPERS, earlier: 0 }, { recent: 5, earlier: 60 })).toBe("Growing");
  });

  it("is Quieter with enough earlier papers and a share down by ten points or more", () => {
    // 4 of 40 is 10%, and 12 of 60 is 20%.
    expect(directionWord({ recent: 4, earlier: 12 }, total)).toBe("Quieter");
    expect(directionWord({ recent: 4, earlier: 11 }, total)).toBe("Steady");
    expect(directionWord({ recent: 0, earlier: HEADING_THEME_PAPERS - 1 }, { recent: 40, earlier: 8 })).toBe("Steady");
  });

  it("is Steady for anything else, and where a period holds nothing", () => {
    expect(directionWord({ recent: 10, earlier: 15 }, total)).toBe("Steady");
    expect(directionWord({ recent: 10, earlier: 0 }, { recent: 10, earlier: 0 })).toBe("Steady");
    expect(HEADING_SHARE_POINTS).toBe(10);
  });
});

describe("where the work is heading", () => {
  // Since 2021: 20 papers, 12 in theme two. Before: 30 papers, 3 in theme two.
  const papers = [...some(12, 2023, 1), ...some(4, 2022, 0), ...some(4, 2021, 2), ...some(3, 2015, 1), ...some(20, 2016, 0), ...some(5, 2012, 2), ...some(2, 2018, 9)];

  it("sets the last five full years and this year so far against everything before", () => {
    const view = direction(papers)!;
    expect(view.since).toBe(2026 - HEADING_RECENT_YEARS);
    expect([view.from, view.to]).toEqual([2012, 2023]);
    expect(view.heading).toBe("Where Maya’s work is heading");
    expect(view.line).toBe("Counted from the themes Atlas groups Maya’s papers into. Papers since 2021 are set against the papers before that. The counts say what moved, and nothing about why.");
  });

  it("shows the themes that moved most, each with its word and its counts and nothing more", () => {
    const view = direction(papers)!;
    expect(view.themes.map((c) => [c.head, c.text])).toEqual([
      ["Growing: Theme two", "12 of 20 papers since 2021 are in this theme, and 3 of 30 before that."],
      ["Quieter: Theme one", "4 of 20 papers since 2021 are in this theme, and 20 of 30 before that."],
      ["Steady: Theme three", "4 of 20 papers since 2021 are in this theme, and 5 of 30 before that."],
    ]);
    expect(view.themes.map((c) => c.word)).toEqual(["Growing", "Quieter", "Steady"]);
  });

  it("never names the catch-all group as a theme, and counts its papers in the totals", () => {
    const view = direction(papers)!;
    expect(view.themes.some((c) => /Other topics/.test(c.head))).toBe(false);
    // 30 before 2021 includes the two papers outside every theme.
    expect(view.themes[0]!.text).toMatch(/of 30 before that\.$/);
  });

  it("shows at most three themes, and leaves out one with no dated paper", () => {
    const four = [...papers, ...some(6, 2024, 3)];
    expect(direction(four)!.themes).toHaveLength(HEADING_THEMES);
    expect(direction(some(30, 2015, 0).concat(some(10, 2024, 0)))!.themes.map((c) => c.head)).toEqual(["Steady: Theme one"]);
  });

  it("draws one bar for each year, for each theme and for the papers they led", () => {
    const led = [...some(3, 2023, 0, { led: true }), ...some(9, 2023, 1), ...some(8, 2014, 0, { led: true }), ...some(10, 2013, 1)];
    const view = direction(led)!;
    expect(view.led.head).toBe("Papers Maya led");
    expect(view.led.text).toBe("Maya led 3 of 12 papers since 2021, and 8 of 18 before that. The bars are papers led each year.");
    expect(view.led.bars).toEqual([0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 3]);
    expect(view.led.word).toBeNull();
    const two = view.themes.find((c) => c.head.endsWith("Theme two"))!;
    expect(two.bars).toEqual([10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 9]);
    expect(two.rgb).toEqual([1, 1, 1]);
  });

  it("leaves out a paper that is not counted or has no year", () => {
    const view = direction([...papers, ...some(40, 2024, 3, { note: "Not counted" }), ...some(40, null, 3)])!;
    expect(view.themes[0]!.text).toMatch(/of 20 papers since 2021/);
  });

  it("is left out below twenty dated papers", () => {
    expect(direction([...some(9, 2023, 0), ...some(10, 2015, 1)])).toBeNull();
    expect(direction([...some(10, 2023, 0), ...some(10, 2015, 1)])).not.toBeNull();
    expect(HEADING_MIN_PAPERS).toBe(20);
  });

  it("is left out where either period holds too few papers to compare", () => {
    expect(direction(some(40, 2024, 0))).toBeNull();
    expect(direction(some(40, 2010, 0))).toBeNull();
    expect(direction([...some(36, 2024, 0), ...some(4, 2010, 1)])).toBeNull();
    expect(direction([...some(36, 2024, 0), ...some(5, 2010, 1)])).not.toBeNull();
  });

  it("moves with the day it is read on", () => {
    // In 2030, "recent" starts in 2025, and none of these papers is that new.
    expect(direction(papers, "2030-01-15")).toBeNull();
    expect(direction([...papers, ...some(5, 2026, 0)], "2030-01-15")!.since).toBe(2025);
  });

  it("works for each invented person, and says nothing but counts", () => {
    for (const who of FIXTURE_PEOPLE) {
      const record = fixtureResearch(who.id);
      if (!record) continue;
      const view = buildDirection({ research: buildResearch({ id: who.id, name: who.name, today: TODAY, record }), firstName: "They", today: TODAY });
      if (!view) continue;
      for (const card of [...view.themes, view.led]) {
        expect(card.bars).toHaveLength(view.to - view.from + 1);
        expect(card.text, who.key).toMatch(/^(They led )?\d+ of \d+ papers since 2021( are in this theme)?, and \d+ of \d+ before that\.( The bars are papers led each year\.)?$/);
      }
    }
  });
});
