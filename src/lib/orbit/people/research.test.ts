/**
 * The Atlas-style People pages: the funding runway, a person's research
 * pages, the list, and what stands for someone who is not in Atlas.
 * Everyone here is invented.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({}) }));

import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildResearch, fundingRunway, grantStatusWord, lastFundedOf, listResearch, orderPeople, PERSON_TABS, personTabOf, runwayRank, withResearch, type ResearchView } from "@/lib/orbit/people/research";
import { loadPeopleResearch, loadResearch, peopleAtlasOn } from "@/lib/orbit/people/research-load";

const id = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!.id;
const view = (key: string): ResearchView => {
  const who = FIXTURE_PEOPLE.find((p) => p.key === key)!;
  return buildResearch({ id: who.id, name: who.name, today: FIXTURE_TODAY, record: fixtureResearch(who.id)! });
};
const TODAY = "2026-12-21";

describe("the funding runway", () => {
  const g = (end: string | null, status: "active" | "ended" | "unknown" = "active") => ({ end, status });

  it("counts whole months to the latest end date among awards still running", () => {
    const r = fundingRunway([g("2027-08-31"), g("2027-02-28"), g("2024-06-30", "ended")], TODAY);
    expect(r).toMatchObject({ months: 8, value: "~8 mo", ends: "Ends Aug 2027", outreach: true, tone: "critical" });
    expect(r.subtext).toBe("Latest NIH award ends Aug 2027 · Outreach recommended");
  });

  it("recommends outreach at 18 months or less, warns to 24, and is plain beyond", () => {
    expect(fundingRunway([g("2028-06-30")], TODAY)).toMatchObject({ months: 18, tone: "critical", outreach: true });
    expect(fundingRunway([g("2028-07-31")], TODAY)).toMatchObject({ months: 19, tone: "warning", outreach: false });
    expect(fundingRunway([g("2028-12-31")], TODAY)).toMatchObject({ months: 24, tone: "warning" });
    expect(fundingRunway([g("2029-01-31")], TODAY)).toMatchObject({ months: 25, tone: "neutral", subtext: "Latest NIH award ends Jan 2029" });
    expect(fundingRunway([g("2026-12-28")], TODAY)).toMatchObject({ months: 0, value: "< 1 mo", tone: "critical" });
  });

  it("says none is active when every dated award has ended, and when there is no award at all", () => {
    expect(fundingRunway([g("2026-06-30", "ended"), g("2021-01-31", "ended")], TODAY)).toMatchObject({ months: null, value: "None active", ends: "Ended Jun 2026", outreach: true, tone: "critical" });
    expect(fundingRunway([], TODAY)).toMatchObject({ value: "None active", subtext: "No NIH award on record · Outreach recommended", tone: "critical" });
  });

  it("never mistakes awards that were not loaded, or have no date, for having none", () => {
    expect(fundingRunway(null, TODAY)).toMatchObject({ months: null, value: "Unknown", subtext: "NIH awards not loaded yet", outreach: false, tone: "unknown" });
    expect(fundingRunway([g(null, "active")], TODAY)).toMatchObject({ value: "Unknown", subtext: "An NIH award is active, with no end date on record", tone: "unknown" });
    expect(fundingRunway([g(null, "unknown")], TODAY)).toMatchObject({ value: "Unknown", subtext: "No end date on record", tone: "unknown" });
  });

  it("puts nothing running first, then the shortest, and the unknown last", () => {
    const ranks = [fundingRunway([], TODAY), fundingRunway([g("2027-01-31")], TODAY), fundingRunway([g("2030-01-31")], TODAY), fundingRunway(null, TODAY)].map(runwayRank);
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
  });
});

describe("an award's status, in words", () => {
  it("says when it ends or ended, and never guesses", () => {
    expect(grantStatusWord({ status: "active", end: "2027-06-30" })).toBe("Active to Jun 2027");
    expect(grantStatusWord({ status: "ended", end: "2021-03-31" })).toBe("Ended Mar 2021");
    expect(grantStatusWord({ status: "active", end: null })).toBe("Active");
    expect(grantStatusWord({ status: "unknown", end: null })).toBe("Unknown");
  });

  it("does not count an award the record calls ended as running, whatever its last date", () => {
    expect(fundingRunway([{ status: "ended", end: "2028-06-30" }], TODAY)).toMatchObject({ value: "None active", outreach: true });
    expect(fundingRunway([{ status: "ended", end: null }], TODAY)).toMatchObject({ value: "None active", subtext: "Every NIH award on record has ended · Outreach recommended" });
  });
});

describe("a person's research pages", () => {
  const maya = view("maya");

  it("offers the tabs in the order asked for, with Recommendations last", () => {
    expect(PERSON_TABS.map(([, word]) => word)).toEqual(["Summary", "Research", "Connections", "Papers", "Grants", "Trials", "Recommendations"]);
    expect(personTabOf("grants")).toBe("grants");
    expect(personTabOf(["research", "papers"])).toBe("research");
    expect(personTabOf("nonsense")).toBe("summary");
    expect(personTabOf(undefined)).toBe("summary");
  });

  it("says where the record comes from", () => {
    expect(maya.sourceLine).toBe("Research record from Atlas, results of Dec 18, 2026. Atlas confirms the identity and accepts each paper.");
    expect(maya.roleLine).toBe("Associate Professor · Immunology");
  });

  it("fills the Summary: title, department, education, at a glance, overview, works on, methods, recent focus", () => {
    const s = maya.summary;
    expect([s.title, s.department]).toEqual(["Associate Professor", "Immunology"]);
    expect(s.education).toHaveLength(3);
    expect(s.glance.map((g) => g.label)).toEqual(["Accepted papers", "Active years", "Papers they led", "NIH award families", "Clinical trials"]);
    expect(s.glance.map((g) => g.value)).toEqual(["86", "2010–2026", "40", "1", "1"]);
    expect(s.overview).toMatchObject({ from: "From their UCSF profile" });
    expect(s.worksOn.slice(0, 4)).toEqual(["T cell regulation", "Type 1 diabetes", "Islet biology", "Tissue immunity"]);
    expect(s.worksOn).toHaveLength(5);
    expect(s.methods.length).toBeGreaterThan(0);
    expect(s.methods.length).toBeLessThanOrEqual(5);
    expect(s.recent!.sentence).toMatch(/^In the 2020s: \d+ accepted papers, most often on /);
    expect(s.recent!.latest!.year).toBe(2026);
    expect(s.runway).toMatchObject({ value: "~8 mo", tone: "critical" });
  });

  it("lists the themes largest first, each with its papers, the ones led, and a strip of years", () => {
    const r = maya.research;
    expect(r.sentence).toBe("The work falls into four themes: T cell regulation, type 1 diabetes, islet biology and tissue immunity.");
    expect(r.rows.map((x) => [x.name, x.papers])).toEqual([["T cell regulation", 35], ["Type 1 diabetes", 26], ["Islet biology", 15], ["Tissue immunity", 10]]);
    expect(r.years).toHaveLength(17);
    for (const row of r.rows) {
      expect(row.strip).toHaveLength(17);
      expect(Math.max(...row.strip)).toBeLessThanOrEqual(1);
      expect(row.led).toBeLessThanOrEqual(row.papers);
    }
    expect(r.who.all).toBe(86);
    expect(r.who.led + r.who.other).toBe(86);
  });

  it("lists who they have published with, and who shares subjects with no joint paper", () => {
    const c = maya.connections;
    expect(c.sentence).toBe("Chen has accepted papers with 4 of the other 10 investigators in Atlas. 2 more share subjects with Chen and have no joint paper.");
    expect(c.core.map((x) => x.name)).toEqual(["Inés Duarte", "Eli Navarro", "Sana Ellis", "Ada Lindqvist"]);
    expect(c.core[0]!.line).toBe("9 papers together · both publish on type 1 diabetes and regulatory T cells");
    expect(c.fresh.map((x) => x.name).sort()).toEqual(["Omar Bell", "Priya Anand"]);
    expect(c.net!.net.people[c.net!.me]!.name).toBe("Maya Chen");
  });

  it("lists papers newest first, and the awards and trials with a line that counts them", () => {
    expect(maya.papers.rows).toHaveLength(86);
    expect(maya.papers.rows[0]!.year).toBe(2026);
    expect(maya.papers.line).toBe("86 accepted papers, 2010 to 2026. 40 led as first or last author.");
    expect(maya.grants.line).toBe("1 award family, 1 active by project end date. Last funded in 2026.");
    expect(maya.trials.line).toBe("1 study, 1 active by registry status. Latest study start: 2025.");
  });

  it("keeps not loaded apart from none", () => {
    const record = { ...fixtureResearch(id("maya"))!, grants: null, trials: null };
    const v = buildResearch({ id: id("maya"), name: "Maya Chen", today: FIXTURE_TODAY, record });
    expect(v.summary.glance.slice(3).map((g) => [g.value, g.big])).toEqual([["Not loaded yet", false], ["Not loaded yet", false]]);
    expect(v.grants.line).toContain("not the same as having none");
    expect(v.summary.runway.value).toBe("Unknown");
    const none = buildResearch({ id: id("maya"), name: "Maya Chen", today: FIXTURE_TODAY, record: { ...record, grants: [], trials: [] } });
    expect(none.summary.glance.slice(3).map((g) => g.value)).toEqual(["None found", "None found"]);
    expect(none.grants.line).toBe("No NIH award on record.");
  });

  it("leaves a correction notice or a retracted paper on the list and out of every count", () => {
    const record = fixtureResearch(id("eli"))!;
    const before = buildResearch({ id: id("eli"), name: "Eli Navarro", today: FIXTURE_TODAY, record });
    const marked = { ...record, papers: record.papers.map((p, i) => (i === 0 ? { ...p, uncounted: true } : p)) };
    const after = buildResearch({ id: id("eli"), name: "Eli Navarro", today: FIXTURE_TODAY, record: marked });
    expect(after.papers.rows).toHaveLength(before.papers.rows.length);
    expect(after.papers.rows.filter((r) => r.note === "Not counted")).toHaveLength(1);
    expect(after.research.who.all).toBe(before.research.who.all - 1);
  });
});

describe("a person who is not in Atlas", () => {
  const theo = FIXTURE_PEOPLE.find((p) => p.key === "theo")!;

  it("has no research record: Prospera keeps none of its own", async () => {
    expect(fixtureResearch(theo.id)).toBeNull();
    expect(await loadResearch({ fixtures: true, today: FIXTURE_TODAY } as never, theo.id, theo.name, null)).toEqual({ state: "not_in_atlas" });
  });

  it("is missing from the list's research, so the list can say so", async () => {
    const { research, read } = await loadPeopleResearch({ fixtures: true, today: FIXTURE_TODAY } as never);
    expect(read).toBe(true);
    expect(research.has(theo.id)).toBe(false);
    expect(research.size).toBe(FIXTURE_PEOPLE.length - 1);
  });
});

describe("the People list", () => {
  it("shows each person's ring, themes, counts and runway", () => {
    const r = listResearch(id("maya"), fixtureResearch(id("maya"))!, ["ImmunoX", "Diabetes Center"], FIXTURE_TODAY);
    expect(r).toMatchObject({ title: "Associate Professor", department: "Immunology", communities: ["ImmunoX", "Diabetes Center"], papers: 86, years: "2010–2026", grants: 1, trials: 1 });
    expect(r.themes.map((t) => t.name)).toEqual(["T cell regulation", "Type 1 diabetes", "Islet biology"]);
    expect(r.themes.every((t) => /^#[0-9A-F]{6}$/.test(t.hex))).toBe(true);
    expect(r.glyph.startsWith("conic-gradient(")).toBe(true);
    expect(r.runway.value).toBe("~8 mo");
    expect(r.lastFunded).toMatch(/^20\d\d$/);
  });

  it("says not loaded and none apart for the last funded year", () => {
    expect(lastFundedOf(null)).toEqual({ lastFunded: null, lastFundedWord: "Not loaded yet" });
    expect(lastFundedOf([])).toEqual({ lastFunded: null, lastFundedWord: "None on record" });
    expect(lastFundedOf([2019, null, 2024])).toMatchObject({ lastFunded: "2024" });
  });

  it("joins the research to the rows, widens the search to themes, and claims nothing for someone with no record", () => {
    const rows = [{ id: "a", name: "Maya Chen", hay: "maya chen" }, { id: "b", name: "No Record", hay: "no record" }];
    const out = withResearch(rows, new Map([["a", listResearch(id("maya"), fixtureResearch(id("maya"))!, ["ImmunoX"], FIXTURE_TODAY)]]));
    expect(out[0]!.hay).toContain("islet biology");
    expect(out[0]!.hay).toContain("immunox");
    expect(out[1]!.research).toBeNull();
    expect(out[1]!.hay).toBe("no record");
  });

  it("can be put by last name or by the shortest runway, and is otherwise left as it came", async () => {
    const { research } = await loadPeopleResearch({ fixtures: true, today: FIXTURE_TODAY } as never);
    const rows = FIXTURE_PEOPLE.map((p) => ({ id: p.id, name: p.name, research: research.get(p.id) ?? null }));
    expect(orderPeople(rows, "office").map((r) => r.name)).toEqual(rows.map((r) => r.name));
    expect(orderPeople(rows, "name").map((r) => r.name)).toEqual(["Omar Bell", "Maya Chen", "Inés Duarte", "Sana Ellis", "Eli Navarro", "Theo Shah"]);
    const byRunway = orderPeople(rows, "runway");
    expect(byRunway[0]!.name).toBe("Omar Bell");
    expect(byRunway[0]!.research!.runway.value).toBe("None active");
    // A person with no research record goes last: nothing is known of their funding.
    expect(byRunway[byRunway.length - 1]!.name).toBe("Theo Shah");
    const ranks = byRunway.filter((r) => r.research).map((r) => runwayRank(r.research!.runway));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    // Every kind of runway is on the invented list, so each can be looked at.
    expect(new Set(rows.flatMap((r) => (r.research ? [r.research.runway.tone] : [])))).toEqual(new Set(["critical", "warning", "neutral"]));
  });
});

describe("the switch and the loader", () => {
  it("is off on a live site unless the setting is there, and on in fixtures mode", () => {
    expect(peopleAtlasOn({ fixtures: false }, {})).toBe(false);
    expect(peopleAtlasOn({ fixtures: false }, { ORBIT_PEOPLE_ATLAS: "true" })).toBe(false);
    expect(peopleAtlasOn({ fixtures: false }, { ORBIT_PEOPLE_ATLAS: "1" })).toBe(true);
    expect(peopleAtlasOn({ fixtures: true }, {})).toBe(true);
    expect(peopleAtlasOn({ fixtures: true }, { ORBIT_PEOPLE_ATLAS: "0" })).toBe(false);
  });

  it("loads a person's pages in fixtures mode with links to the others' Connections tab", async () => {
    const context = { fixtures: true, today: FIXTURE_TODAY } as never;
    const ready = async (community: string | null) => {
      const answer = await loadResearch(context, id("maya"), "Maya Chen", community);
      if (answer.state !== "ready") throw new Error("no record");
      return answer.view;
    };
    const v = await ready("immunox");
    expect(v.connections.core[0]!.href).toBe(`/orbit/people/${id("ines")}?community=immunox&tab=connections`);
    expect(v.connections.core.find((c) => c.name === "Ada Lindqvist")!.href).toBeNull();
    expect((await ready(null)).connections.core[0]!.href).toBe(`/orbit/people/${id("ines")}?tab=connections`);
    expect(await loadResearch(context, "00000000-0000-4000-8000-00000000ffff", "Nobody", null)).toEqual({ state: "not_in_atlas" });
  });
});
