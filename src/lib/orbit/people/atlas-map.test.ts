/**
 * Atlas's rows into what the People pages draw, and the one place that
 * reads them. The rows are the invented share the Atlas reader's own tests
 * use; nobody here is real.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const reads = vi.hoisted(() => ({ person: vi.fn(), list: vi.fn(), network: vi.fn() }));
vi.mock("@/lib/atlas-share/people", async (original) => ({ ...(await original<typeof import("@/lib/atlas-share/people")>()), readAtlasPerson: reads.person, readAtlasPeopleList: reads.list, readAtlasNetworkRows: reads.network }));

import { ANA, BO, CY, rawShare } from "@/lib/atlas-share/__fixtures__/share";
import { parseViewRows, type AtlasViewName } from "@/lib/atlas-share/contract";
import { sortGrants, sortPapers, sortTrials, type AtlasAsOf, type AtlasListPerson, type AtlasPersonCopy, type AtlasPersonSummary } from "@/lib/atlas-share/people";
import { atlasSeed, listFromAtlas, recordFromAtlas } from "@/lib/orbit/people/atlas-map";
import { readAtlasList, readAtlasRecord, readAtlasRunning } from "@/lib/orbit/people/atlas-source";
import { buildResearch } from "@/lib/orbit/people/research";

const TODAY = "2026-12-24";
const AS_OF: AtlasAsOf = { contractVersion: "1.2", generation: 93, resultsDate: "2026-12-21", resultsStoredAt: null, pageBuiltAt: null, copiedAt: null, checkedAt: null };
const INVESTIGATOR: Record<string, string> = { [ANA]: "inv-ana", [BO]: "inv-bo", [CY]: "inv-cy" };

const share = rawShare();
const rows = <V extends AtlasViewName>(view: V) => parseViewRows(view, share.views[view]);
const of = <T extends { person_id: string }>(all: readonly T[], id: string) => all.filter((r) => r.person_id === id);

/** What the view `atlas_people_summary` computes for one person. */
function summaryOf(id: string): AtlasPersonSummary {
  const who = rows("investigators").find((i) => i.person_id === id)!;
  const profile = rows("profiles").find((p) => p.person_id === id);
  const works = of(rows("papers"), id).filter((p) => !p.is_correction_notice && !p.retracted);
  const years = works.map((p) => p.year).filter((y): y is number => y != null);
  const grants = of(rows("grants"), id);
  const active = grants.filter((g) => g.status === "active");
  return {
    person_id: id,
    case_id: who.case_id,
    name: who.name,
    orcid: who.orcid,
    profile_url: who.profile_url,
    investigator_id: INVESTIGATOR[id] ?? null,
    degrees: profile?.degrees ?? null,
    title: profile?.title ?? null,
    department: profile?.department ?? null,
    position_line: profile?.position_line ?? null,
    research_brief: profile?.research_brief ?? null,
    nih_profile: profile?.nih_profile ?? null,
    grants_checked_on: profile?.grants_checked_on ?? null,
    trials_checked_on: profile?.trials_checked_on ?? null,
    accepted_papers: works.length,
    led_papers: works.filter((p) => ["first", "last", "sole"].includes(p.author_role)).length,
    first_year: years.length ? Math.min(...years) : null,
    last_year: years.length ? Math.max(...years) : null,
    award_families: grants.length,
    active_awards: active.length,
    latest_active_project_end: active.map((g) => g.project_end).filter((e): e is string => !!e).sort().pop() ?? null,
    last_funded_year: grants.map((g) => g.last_funded_year).filter((y): y is number => y != null).sort().pop() ?? null,
    trials: of(rows("trials"), id).length,
  };
}

/** Everything the copy holds about one person, as `readAtlasPerson` hands it over. */
function copyOf(id: string): AtlasPersonCopy {
  const connections = rows("connections").filter((c) => c.person_id_a === id || c.person_id_b === id);
  return {
    summary: summaryOf(id),
    profile: rows("profiles").find((p) => p.person_id === id) ?? null,
    communities: of(rows("community_members"), id),
    education: of(rows("education"), id),
    themes: of(rows("themes"), id),
    paperThemes: of(rows("paper_themes"), id),
    subjects: of(rows("subjects"), id),
    paperSubjects: rows("paper_subjects").filter((s) => of(rows("papers"), id).some((p) => p.pmid === s.pmid)),
    papers: sortPapers(of(rows("papers"), id)),
    grants: sortGrants(of(rows("grants"), id)),
    grantYears: of(rows("grant_years"), id),
    trials: sortTrials(of(rows("trials"), id)),
    connections,
    sharedPapers: of(rows("shared_papers"), id),
    partners: new Map(),
  };
}

describe("one person's record from Atlas", () => {
  const record = recordFromAtlas(copyOf(ANA), AS_OF);

  it("draws the picture Atlas draws: its seed, its themes in its order, and its colours", () => {
    expect(atlasSeed("DC-901")).toBe(901);
    expect(atlasSeed("no digits")).toBeUndefined();
    expect(record.seed).toBe(901);
    expect(record.asOf).toBe("2026-12-21");
    // The set Atlas shows first, and not the one it keeps for her other community.
    expect(record.themes.map((t) => t.name)).toEqual(["Islets", "Other topics"]);
    expect(record.themes[0]).toMatchObject({ rgb: [0x7f, 0xb8, 0xe6], subjects: ["Islets", "Insulin"], methods: ["Knockout Mice"], summary: "Invented work on islets." });
    expect(record.themes[1]!.other).toBe(true);
  });

  it("lists under each theme the places its papers are about, and none where no two papers share one", () => {
    // As the copy stands, no paper of hers is about a place.
    expect(record.themes.every((t) => t.places === undefined)).toBe(true);
    const abroad = recordFromAtlas({ ...copyOf(ANA), paperSubjects: [{ pmid: "1001", subjects: ["Islets", "Uganda", "Kenya"] }, { pmid: "1002", subjects: ["Uganda", "Insulin"] }, { pmid: "1003", subjects: ["Uganda"] }] }, AS_OF);
    // Both grouped papers are about Uganda; one is about Kenya, which is under the floor of two. Paper 1003 is in no theme yet, so it counts nowhere.
    expect(abroad.themes[0]!.places).toEqual([{ name: "Uganda", papers: 2 }]);
    expect(abroad.themes[1]!.places).toBeUndefined();
    // The themes themselves are Atlas's, unchanged.
    expect(abroad.themes.map((t) => t.name)).toEqual(record.themes.map((t) => t.name));
  });

  it("counts papers by Atlas's rules: a correction notice is left out, and led is first, last or sole", () => {
    expect(record.papers.map((p) => p.pmid)).toEqual(["1003", "1001", "1002"]);
    expect(record.papers.every((p) => p.decision === "accept")).toBe(true);
    expect(record.papers.find((p) => p.pmid === "1002")).toMatchObject({ k: 0, led: true, role: "First author", tags: ["Insulin"] });
    // Accepted after Atlas grouped her papers: on the record, in no theme yet.
    expect(record.papers.find((p) => p.pmid === "1003")).toMatchObject({ k: -1, tags: [] });
    const bo = recordFromAtlas(copyOf(BO), AS_OF);
    expect(bo.papers.map((p) => [p.pmid, p.role, p.led])).toEqual([["1001", "Co-author", false], ["2001", "Group member", false]]);
  });

  it("takes the profile, education, awards and trials as Atlas gives them", () => {
    expect(record.profile).toEqual({ degrees: "MD, PhD", title: "Professor", department: "Medicine", brief: "Studies invented islets.", briefSource: "profile", profileUrl: "https://profiles.ucsf.edu/ana.ruiz" });
    expect(record.education).toEqual([
      { label: "MD", detail: null, organization: "Invented University", years: "2001", source: "UCSF Profiles" },
      { label: "Fellowship", detail: "Endocrinology", organization: "Invented Hospital", years: "2005–2008", source: "NIH biosketch" },
    ]);
    expect(record.grants).toEqual([{ key: "R01DK900001", title: "Invented islet biology", number: "R01DK900001", years: "2019–2026", status: "active", end: "2027-06-30", lastYear: 2026, roles: ["Contact PI"], organization: "Invented University", href: "https://reporter.nih.gov/project-details/11642564" }]);
    expect(record.trials).toEqual([]);
  });

  it("keeps not loaded apart from none", () => {
    // Atlas has not fetched his awards or trials: a trial row in the copy does not make them loaded.
    const bo = recordFromAtlas(copyOf(BO), AS_OF);
    expect(bo.grants).toBeNull();
    expect(bo.trials).toBeNull();
    const cy = recordFromAtlas(copyOf(CY), AS_OF);
    expect(cy.grants).toEqual([]);
    expect(cy.trials).toBeNull();
    expect(cy.themes).toEqual([]);
  });

  it("builds a whole page from it", () => {
    const view = buildResearch({ id: "inv-ana", name: "Ana Ruiz", today: TODAY, record });
    expect(view.sourceLine).toBe("Research record from Atlas, results of Dec 21, 2026. Atlas confirms the identity and accepts each paper.");
    expect(view.summary.glance[0]).toMatchObject({ label: "Accepted papers", value: "3" });
    expect(view.summary.runway).toMatchObject({ value: "~6 mo", outreach: true });
  });

  it("holds nothing about the map: the Connections maps are worked out for everyone at once, and read apart", () => {
    expect(record).not.toHaveProperty("net");
    expect(buildResearch({ id: "inv-ana", name: "Ana Ruiz", today: TODAY, record })).not.toHaveProperty("connections");
  });
});

describe("the list from Atlas", () => {
  const person = (id: string): AtlasListPerson => ({ summary: summaryOf(id), communities: of(rows("community_members"), id).filter((m) => !m.left_community).map((m) => ({ community: m.community, name: m.community_name, membership: m.membership })), themes: of(rows("themes"), id), activeAwards: of(rows("grants"), id).filter((g) => g.status === "active") });

  it("shows Atlas's counts and themes without reading a paper", () => {
    const ana = listFromAtlas(person(ANA), TODAY);
    expect(ana).toMatchObject({ title: "Professor", department: "Medicine", communities: ["UCSF Diabetes Center", "Bakar ImmunoX Initiative"], papers: 3, years: "2024–2026", grants: 1, trials: 0, lastFunded: "2026" });
    expect(ana.themes).toEqual([{ name: "Islets", hex: "#7FB8E6" }]);
    expect(ana.glyph.startsWith("conic-gradient(")).toBe(true);
    expect(ana.glyph).toContain("#7FB8E6");
    expect(ana.runway).toMatchObject({ value: "~6 mo", ends: "Ends Jun 2027", outreach: true });
  });

  it("says not loaded yet where Atlas has not fetched awards or trials, and none where it has", () => {
    const bo = listFromAtlas(person(BO), TODAY);
    expect(bo).toMatchObject({ grants: null, trials: null, lastFunded: null, lastFundedWord: "Not loaded yet" });
    expect(bo.runway.value).toBe("Unknown");
    const cy = listFromAtlas(person(CY), TODAY);
    expect(cy).toMatchObject({ grants: 0, trials: null, lastFunded: null, lastFundedWord: "None on record", communities: [], themes: [] });
    expect(cy.runway).toMatchObject({ value: "None active", outreach: true });
  });

  it("calls a person with awards and none active out of runway", () => {
    const ended = person(ANA);
    ended.summary = { ...ended.summary, active_awards: 0, latest_active_project_end: null };
    ended.activeAwards = [];
    expect(listFromAtlas(ended, TODAY).runway).toMatchObject({ value: "None active", subtext: "Every NIH award on record has ended · Outreach recommended" });
  });
});

describe("the list's runway and shared programs", () => {
  const base = { summary: summaryOf(ANA), communities: [], themes: [] };
  const award = (core: string, project_end: string | null) => ({ person_id: ANA, core_projects: [core], project_end });

  it("ends with her own award, not with the center she helps lead", () => {
    const row = { ...base, summary: { ...base.summary, award_families: 2, active_awards: 2, latest_active_project_end: "2033-06-30" }, activeAwards: [award("R01DK900001", "2027-06-30"), award("UM1TR900002", "2033-06-30")] };
    expect(listFromAtlas(row, TODAY).runway).toMatchObject({ value: "~6 mo", outreach: true, shared: "Not counted: 1 shared program, to Jun 2033" });
    expect(listFromAtlas({ ...row, activeAwards: [award("UM1TR900002", "2033-06-30")] }, TODAY).runway).toMatchObject({ value: "None of their own", outreach: true });
  });

  it("falls back on the summary's one date when the awards could not be found", () => {
    expect(listFromAtlas({ ...base, activeAwards: null }, TODAY).runway).toMatchObject({ value: "~6 mo", ends: "Ends Jun 2027", shared: null });
  });
});

describe("the one place that reads Atlas", () => {
  const db = {} as never;
  beforeEach(() => {
    reads.person.mockReset();
    reads.list.mockReset();
    reads.network.mockReset();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("answers with the record for a person Atlas holds", async () => {
    reads.person.mockResolvedValue({ state: "ready", asOf: AS_OF, person: copyOf(ANA) });
    const answer = await readAtlasRecord(db, "inv-ana");
    expect(answer.state).toBe("ready");
    if (answer.state !== "ready") return;
    expect(answer.name).toBe("Ana Ruiz");
    expect(answer.record.papers).toHaveLength(3);
    expect(reads.person).toHaveBeenCalledWith(db, "inv-ana");
  });

  it("reads the person's own rows and nothing about everyone else", async () => {
    // Until 2026-12-25 a visit to one page read every pair Atlas holds, for the map on one tab.
    reads.person.mockResolvedValue({ state: "ready", asOf: AS_OF, person: copyOf(ANA) });
    await readAtlasRecord(db, "inv-ana");
    expect(reads.person).toHaveBeenCalledTimes(1);
    expect(reads.network).not.toHaveBeenCalled();
    expect(reads.list).not.toHaveBeenCalled();
  });

  it("keeps a person Atlas does not hold apart from a copy that could not be read", async () => {
    reads.person.mockResolvedValue({ state: "not_in_atlas", asOf: AS_OF });
    expect(await readAtlasRecord(db, "inv-x")).toEqual({ state: "not_in_atlas" });
    reads.person.mockResolvedValue({ state: "not_copied" });
    expect(await readAtlasRecord(db, "inv-x")).toEqual({ state: "unavailable" });
    reads.person.mockRejectedValue(new Error("canceling statement due to statement timeout"));
    expect(await readAtlasRecord(db, "inv-x")).toEqual({ state: "unavailable" });
  });

  it("gives the list by Prospera's id, and nothing when the copy could not be read", async () => {
    reads.list.mockResolvedValue({ asOf: AS_OF, people: [ANA, BO].map((id) => ({ summary: { ...summaryOf(id), investigator_id: id === BO ? null : "inv-ana" }, communities: [], themes: [] })) });
    const list = await readAtlasList(db, TODAY);
    // A person the sync has not linked yet has no Prospera page to hang the record on.
    expect(Array.from(list!.keys())).toEqual(["inv-ana"]);
    reads.list.mockResolvedValue(null);
    expect(await readAtlasList(db, TODAY)).toBeNull();
    reads.list.mockRejectedValue(new Error("timeout"));
    expect(await readAtlasList(db, TODAY)).toBeNull();
  });

  it("gives everyone's running awards from the same read, and tells none from not loaded", async () => {
    const row = (id: string, activeAwards: unknown, over = {}) => ({ summary: { ...summaryOf(ANA), investigator_id: id, ...over }, communities: [], themes: [], activeAwards });
    const award = { person_id: ANA, core_projects: ["R01DK900001"], project_end: "2027-06-30" };
    reads.list.mockResolvedValue({ asOf: AS_OF, people: [row("inv-a", [award]), row("inv-b", []), row("inv-c", [], { grants_checked_on: null }), row(null as never, [award])] });
    const running = await readAtlasRunning(db);
    expect(Array.from(running!)).toEqual([["inv-a", [{ key: "R01DK900001", title: "R01DK900001", number: "R01DK900001", status: "active", end: "2027-06-30" }]], ["inv-b", []], ["inv-c", null]]);
    // The copy answered, but not with its awards.
    reads.list.mockResolvedValue({ asOf: AS_OF, people: [row("inv-a", null)] });
    expect(await readAtlasRunning(db)).toBeNull();
    reads.list.mockRejectedValue(new Error("timeout"));
    expect(await readAtlasRunning(db)).toBeNull();
  });
});
