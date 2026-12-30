import { describe, expect, it } from "vitest";
import { fixtureBriefingFacts, fixtureInsightsScope } from "@/lib/orbit/fixtures/insights";
import { DEFAULT_AHEAD, type AheadRequest } from "@/lib/orbit/insights/ahead";
import { DEFAULT_BRIEFING } from "@/lib/orbit/insights/briefing";
import { buildInsights, insightsHref, insightsViewOf, movedTo } from "@/lib/orbit/insights/model";
import { LEAN_MIN_SHARE, SHARE_WORDS, START_NEXT_MONTH, START_THIS_WEEK, START_THREE_MONTHS } from "@/lib/orbit/insights/rules";
import { LANDSCAPE_VIEWS } from "@/lib/orbit/landscape/model";

describe("the addresses", () => {
  it("opens on the Briefing, and reads anything unknown as the Briefing", () => {
    for (const param of [undefined, null, "", "briefing", "nonsense", "toString", ["ahead", "connections"]]) expect(insightsViewOf(param)).toBe("briefing");
    expect(insightsViewOf("ahead")).toBe("ahead");
    expect(insightsViewOf("field")).toBe("field");
    expect(insightsViewOf("connections")).toBe("connections");
  });

  it("keeps the community in each view's address", () => {
    expect(insightsHref("briefing", null)).toBe("/orbit/landscape");
    expect(insightsHref("briefing", "immunox")).toBe("/orbit/landscape?community=immunox");
    expect(insightsHref("ahead", "immunox")).toBe("/orbit/landscape?view=ahead&community=immunox");
  });

  it("leads each earlier view's address to the view that took its place, with the community", () => {
    expect(movedTo("gaps", "immunox")).toBe("/orbit/landscape?community=immunox");
    expect(movedTo("awards", "immunox")).toBe("/orbit/landscape?view=ahead&community=immunox");
    expect(movedTo("themes", "immunox")).toBe("/orbit/landscape?view=field&community=immunox");
    expect(movedTo("community", "immunox")).toBe("/orbit/landscape?community=immunox");
    expect(movedTo("awards", null)).toBe("/orbit/landscape?view=ahead");
  });

  it("leaves no earlier address without an answer", () => {
    for (const view of LANDSCAPE_VIEWS) expect(movedTo(view, null) ?? insightsViewOf(view)).toBe(view === "connections" ? "connections" : movedTo(view, null));
  });

  it("does not move a view of its own, or a name every object has", () => {
    for (const param of [undefined, "briefing", "ahead", "field", "connections", "nonsense", "toString", ["gaps"]]) expect(movedTo(param, null)).toBeNull();
  });

  it("never leads to an address that moves again", () => {
    for (const param of ["gaps", "awards", "themes", "community"]) {
      const view = new URLSearchParams(movedTo(param, null)!.split("?")[1]).get("view");
      expect(movedTo(view, null)).toBeNull();
    }
  });
});

describe("the frame", () => {
  const briefing = (show: string | null) => ({ ...fixtureInsightsScope(null), view: "briefing" as const, briefing: fixtureBriefingFacts({ community: null, show, watched: null }), request: DEFAULT_BRIEFING });

  const ahead = (slug: string | null, request: AheadRequest = DEFAULT_AHEAD) => ({ ...fixtureInsightsScope(slug), view: "ahead" as const, ahead: fixtureBriefingFacts({ community: slug, watched: null }), request });

  it("says the section, the day or the window, and the scope", () => {
    expect(buildInsights(briefing(null)).overline).toBe("Insights · Monday, December 21 · All communities");
    expect(buildInsights(ahead("immunox")).overline).toBe("Insights · The next 6 months · ImmunoX");
    expect(buildInsights(ahead(null, { ...DEFAULT_AHEAD, months: 12 })).overline).toBe("Insights · The next 12 months · All communities");
  });

  it("lists the four views, with the open one marked", () => {
    const page = buildInsights(ahead("immunox"));
    expect(page.tabs.map((t) => [t.word, t.current])).toEqual([["Briefing", false], ["Ahead", true], ["Field", false], ["Connections", false]]);
    expect(page.tabs.every((t) => t.href.includes("community=immunox"))).toBe(true);
  });

  it("says Ahead's sentence under the Briefing's lead: the same string, for the same period, leading there", () => {
    for (const months of [3, 6, 12] as const) {
      const above = buildInsights({ ...briefing(null), request: { ...DEFAULT_BRIEFING, months } }).body;
      const there = buildInsights(ahead(null, { ...DEFAULT_AHEAD, months })).body;
      if (above.view !== "briefing" || there.view !== "ahead") throw new Error("the wrong view");
      expect(above.ahead!.text).toBe(there.sentence);
      expect(above.ahead!.href).toBe(there.windows.find((w) => w.current)!.href);
    }
  });

  it("leaves that sentence out with a funder chosen, since Ahead has no such filter", () => {
    const body = buildInsights({ ...briefing(null), request: { ...DEFAULT_BRIEFING, funder: "NIH" } }).body;
    expect(body).toMatchObject({ view: "briefing", ahead: null });
  });

  it("has its own headline for a view with nothing to list", () => {
    expect(buildInsights(briefing(null)).headline).toBe("Ten things you may be missing.");
    expect(buildInsights(briefing("quiet")).headline).toBe("Nothing stands out in this view.");
  });
});

describe("the rules", () => {
  it("reads a share from the largest down, and stops where the finding does", () => {
    const floors = SHARE_WORDS.map((s) => s.from);
    expect(floors).toEqual([...floors].sort((a, b) => b - a));
    expect(floors[floors.length - 1]).toBe(LEAN_MIN_SHARE);
  });

  it("groups start days in order", () => {
    expect(START_THIS_WEEK).toBeLessThan(START_NEXT_MONTH);
    expect(START_NEXT_MONTH).toBeLessThan(START_THREE_MONTHS);
  });
});
