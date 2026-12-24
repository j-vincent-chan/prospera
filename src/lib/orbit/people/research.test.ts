/**
 * The Atlas-style People pages: the funding runway, a person's research
 * pages, the list, and the stand-in record for someone who is not in Atlas.
 * Everyone here is invented.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({}) }));

import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { readAtlasRecord } from "@/lib/orbit/people/atlas-source";
import { coreProject } from "@/lib/orbit/people/model";
import { buildResearch, fundingRunway, grantRowsFrom, grantStatusWord, listResearch, NO_RESEARCH, orderPeople, ownRecord, PERSON_TABS, personTabOf, runwayRank, withResearch, type ResearchView } from "@/lib/orbit/people/research";
import { loadPeopleResearch, loadResearch, ownPaperOf, peopleAtlasOn, trialRowOf } from "@/lib/orbit/people/research-load";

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
    expect(fundingRunway([g(null, "ended")], TODAY)).toMatchObject({ value: "Unknown", subtext: "No end date on record", tone: "unknown" });
  });

  it("puts nothing running first, then the shortest, and the unknown last", () => {
    const ranks = [fundingRunway([], TODAY), fundingRunway([g("2027-01-31")], TODAY), fundingRunway([g("2030-01-31")], TODAY), fundingRunway(null, TODAY)].map(runwayRank);
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
  });
});

describe("NIH award rows as award families", () => {
  const rows = [
    { project_num: "5R01DK000001-03", project_title: "Islet repair, year three", org_name: "Example University", fiscal_year: 2025, end: "2027-06-30T00:00:00Z", role: "Contact PI" },
    { project_num: "1R01DK000001-01", project_title: "Islet repair", org_name: "Example University", fiscal_year: 2023, end: "2026-06-30" },
    { project_num: "1R21AI000002-01", project_title: "A finished pilot", fiscal_year: 2019, end: "2021-03-31" },
    { project_num: "1K08AI000003-01", project_title: "An award with no end date", fiscal_year: 2026, end: null },
    { project_num: "1U01AI000004-01", project_title: "An old award with no end date", fiscal_year: 2015, end: "not a date" },
    { project_num: null, project_title: "No number", fiscal_year: 2020 },
  ];
  const out = grantRowsFrom(rows, TODAY, coreProject);

  it("joins the years of one project, keeps its latest end date and its latest title", () => {
    expect(out).toHaveLength(4);
    expect(out[0]).toMatchObject({ key: "R01DK000001", title: "Islet repair, year three", years: "2023–2025", end: "2027-06-30", status: "active", lastYear: 2025, roles: ["Contact PI"], organization: "Example University" });
  });

  it("goes by the end date, and by the last funded year only when there is none", () => {
    const by = new Map(out.map((r) => [r.key, r]));
    expect(by.get("R21AI000002")).toMatchObject({ status: "ended", years: "2019" });
    expect(by.get("K08AI000003")).toMatchObject({ status: "active", end: null });
    expect(by.get("U01AI000004")).toMatchObject({ status: "ended", end: null });
    expect(grantStatusWord(by.get("R01DK000001")!)).toBe("Active to Jun 2027");
    expect(grantStatusWord(by.get("R21AI000002")!)).toBe("Ended Mar 2021");
    expect(grantStatusWord(by.get("K08AI000003")!)).toBe("Active");
    expect(grantStatusWord({ status: "unknown", end: null })).toBe("Unknown");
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
    expect(maya.source).toBe("atlas");
    expect(maya.sourceLine).toBe("Research record from Atlas, results of Dec 18, 2026. Atlas confirms the identity and accepts each paper.");
    expect(maya.notInAtlas).toBeNull();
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
  const theo = view("theo");

  it("is shown from Prospera's own records, and says so", () => {
    expect(theo.source).toBe("prospera");
    expect(theo.notInAtlas).toBe("Theo Shah is not in Atlas yet, so this comes from Prospera’s own records.");
    expect(theo.summary.glance[0]).toMatchObject({ label: "Verified papers", value: "24" });
  });

  it("has themes from subject headings, and nothing that only Atlas holds", () => {
    expect(theo.research.rows.length).toBeGreaterThan(0);
    expect(theo.research.rows.every((r) => r.name !== "Humans" && !r.name.startsWith("Mice"))).toBe(true);
    expect(theo.summary.education).toBeNull();
    expect(theo.summary.methods).toEqual([]);
    expect(theo.summary.overview).toBeNull();
    expect(theo.connections.net).toBeNull();
    expect(theo.connections.sentence).toBe("Connections come from Atlas, and Theo Shah is not in Atlas yet.");
    expect(theo.summary.runway.value).toBe("~6 mo");
  });

  it("groups papers under the commonest main headings and the rest under other topics", () => {
    const paper = (pmid: string, majors: string[], position = "middle") => ({ pmid, title: null, journal: null, year: 2020, position, majors });
    const r = ownRecord({ papers: [paper("1", ["A", "B"], "first"), paper("2", ["A"]), paper("3", ["B"], "last"), paper("4", ["B"]), paper("5", ["C"]), paper("6", [])], title: null, department: null, degrees: null, profileUrl: null, grants: null, trials: null });
    expect(r.themes.map((t) => t.name)).toEqual(["B", "A", "Other topics"]);
    expect(r.papers.map((p) => p.k)).toEqual([0, 1, 0, 0, 2, 2]);
    expect(r.papers.map((p) => p.led)).toEqual([true, false, true, false, false, false]);
    expect(r.papers[5]!.title).toBe("PubMed 6");
    expect(r.education).toBeNull();
    // With every paper in a theme there is no other-topics bucket.
    const tidy = ownRecord({ papers: [paper("1", ["A"]), paper("2", ["A"])], title: null, department: null, degrees: null, profileUrl: null, grants: [], trials: [] });
    expect(tidy.themes.map((t) => t.name)).toEqual(["A"]);
  });

  it("reads stored rows defensively", () => {
    expect(ownPaperOf({ pmid: "9", title: " A title ", journal: null, publication_date: "2021-04-01", author_position: "last", mesh: [{ name: "Islets", major: true }, { name: "Humans", major: false }, "junk", null] })).toEqual({ pmid: "9", title: "A title", journal: null, year: 2021, position: "last", majors: ["Islets"] });
    expect(ownPaperOf({ pmid: null, mesh: "not a list" })).toMatchObject({ pmid: "", year: null, majors: [] });
    expect(trialRowOf({ nct_id: "NCT00000001", title: "", overall_status: "RECRUITING", conditions: ["One", 2, "Two"], start_date: "2025-03-01" })).toMatchObject({ nct: "NCT00000001", title: "NCT00000001", status: "RECRUITING", conditions: ["One", "Two"], start: "2025-03-01" });
  });
});

describe("the People list", () => {
  it("shows each person's ring, themes, counts and runway", () => {
    const r = listResearch(id("maya"), fixtureResearch(id("maya"))!, ["ImmunoX", "Diabetes Center"], FIXTURE_TODAY);
    expect(r).toMatchObject({ source: "atlas", title: "Associate Professor", department: "Immunology", communities: ["ImmunoX", "Diabetes Center"], papers: 86, years: "2010–2026", grants: 1, trials: 1 });
    expect(r.themes.map((t) => t.name)).toEqual(["T cell regulation", "Type 1 diabetes", "Islet biology"]);
    expect(r.themes.every((t) => /^#[0-9A-F]{6}$/.test(t.hex))).toBe(true);
    expect(r.glyph.startsWith("conic-gradient(")).toBe(true);
    expect(r.runway.value).toBe("~8 mo");
  });

  it("joins the research to the rows, widens the search to themes, and claims nothing for someone with no record", () => {
    const rows = [{ id: "a", name: "Maya Chen", hay: "maya chen" }, { id: "b", name: "No Record", hay: "no record" }];
    const out = withResearch(rows, new Map([["a", listResearch(id("maya"), fixtureResearch(id("maya"))!, ["ImmunoX"], FIXTURE_TODAY)]]));
    expect(out[0]!.hay).toContain("islet biology");
    expect(out[0]!.hay).toContain("immunox");
    expect(out[1]!.research).toBe(NO_RESEARCH);
    expect(NO_RESEARCH).toMatchObject({ papers: null, grants: null, trials: null });
    expect(NO_RESEARCH.runway.value).toBe("Unknown");
  });

  it("can be put by last name or by the shortest runway, and is otherwise left as it came", async () => {
    const research = await loadPeopleResearch({ fixtures: true, today: FIXTURE_TODAY } as never);
    const rows = FIXTURE_PEOPLE.map((p) => ({ id: p.id, name: p.name, research: research.get(p.id)! }));
    expect(orderPeople(rows, "office").map((r) => r.name)).toEqual(rows.map((r) => r.name));
    expect(orderPeople(rows, "name").map((r) => r.name)).toEqual(["Omar Bell", "Maya Chen", "Inés Duarte", "Sana Ellis", "Eli Navarro", "Theo Shah"]);
    const byRunway = orderPeople(rows, "runway");
    expect(byRunway[0]!.name).toBe("Omar Bell");
    expect(byRunway[0]!.research.runway.value).toBe("None active");
    expect(byRunway.map((r) => runwayRank(r.research.runway))).toEqual([...byRunway.map((r) => runwayRank(r.research.runway))].sort((a, b) => a - b));
    // Every kind of runway is on the invented list, so each can be looked at.
    expect(new Set(rows.map((r) => r.research.runway.tone))).toEqual(new Set(["critical", "warning", "neutral"]));
  });
});

describe("the switch and the plug-in point", () => {
  it("is off on a live site unless the setting is there, and on in fixtures mode", () => {
    expect(peopleAtlasOn({ fixtures: false }, {})).toBe(false);
    expect(peopleAtlasOn({ fixtures: false }, { ORBIT_PEOPLE_ATLAS: "true" })).toBe(false);
    expect(peopleAtlasOn({ fixtures: false }, { ORBIT_PEOPLE_ATLAS: "1" })).toBe(true);
    expect(peopleAtlasOn({ fixtures: true }, {})).toBe(true);
    expect(peopleAtlasOn({ fixtures: true }, { ORBIT_PEOPLE_ATLAS: "0" })).toBe(false);
  });

  it("does not read Atlas yet: it answers not connected, and touches nothing", async () => {
    const db = new Proxy({}, { get: () => () => { throw new Error("the database was touched"); } });
    expect(await readAtlasRecord(db as never, id("maya"))).toEqual({ state: "not_connected" });
  });

  it("loads a person's pages in fixtures mode with links to the others' Connections tab", async () => {
    const context = { fixtures: true, today: FIXTURE_TODAY } as never;
    const v = (await loadResearch(context, id("maya"), "immunox"))!;
    expect(v.connections.core[0]!.href).toBe(`/orbit/people/${id("ines")}?community=immunox&tab=connections`);
    expect(v.connections.core.find((c) => c.name === "Ada Lindqvist")!.href).toBeNull();
    expect((await loadResearch(context, id("maya"), null))!.connections.core[0]!.href).toBe(`/orbit/people/${id("ines")}?tab=connections`);
    expect(await loadResearch(context, "00000000-0000-4000-8000-00000000ffff", null)).toBeNull();
  });
});
