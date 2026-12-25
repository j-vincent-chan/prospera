/**
 * Atlas's rows into what the People pages draw, and the one place that
 * reads them. The rows are the invented share the Atlas reader's own tests
 * use; nobody here is real.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const reads = vi.hoisted(() => ({ person: vi.fn(), list: vi.fn(), network: vi.fn() }));
vi.mock("@/lib/atlas-share/people", async (original) => ({ ...(await original<typeof import("@/lib/atlas-share/people")>()), readAtlasPerson: reads.person, readAtlasPeopleList: reads.list, readAtlasNetwork: reads.network }));

import { ANA, BO, CY, rawShare } from "@/lib/atlas-share/__fixtures__/share";
import { parseViewRows, type AtlasViewName } from "@/lib/atlas-share/contract";
import { sortGrants, sortPapers, sortPeople, sortTrials, type AtlasAsOf, type AtlasListPerson, type AtlasNetwork, type AtlasPersonCopy, type AtlasPersonSummary } from "@/lib/atlas-share/people";
import { atlasSeed, listFromAtlas, netFromAtlas, recordFromAtlas, type MapInput } from "@/lib/orbit/people/atlas-map";
import { readAtlasList, readAtlasRecord } from "@/lib/orbit/people/atlas-source";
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
    papers: sortPapers(of(rows("papers"), id)),
    grants: sortGrants(of(rows("grants"), id)),
    grantYears: of(rows("grant_years"), id),
    trials: sortTrials(of(rows("trials"), id)),
    connections,
    sharedPapers: of(rows("shared_papers"), id),
    partners: new Map(),
  };
}

const everyone = sortPeople([ANA, BO, CY].map(summaryOf));
const network: AtlasNetwork = { asOf: AS_OF, people: everyone, positions: rows("map_positions"), connections: rows("connections") };
const links = { mayOpen: () => true, hrefOf: (id: string) => `/orbit/people/${id}?tab=connections` };
const map: MapInput = { people: network.people, positions: network.positions, connections: network.connections, ...links };

describe("one person's record from Atlas", () => {
  const record = recordFromAtlas(copyOf(ANA), AS_OF, map);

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

  it("counts papers by Atlas's rules: a correction notice is left out, and led is first, last or sole", () => {
    expect(record.papers.map((p) => p.pmid)).toEqual(["1003", "1001", "1002"]);
    expect(record.papers.every((p) => p.decision === "accept")).toBe(true);
    expect(record.papers.find((p) => p.pmid === "1002")).toMatchObject({ k: 0, led: true, role: "First author", tags: ["Insulin"] });
    // Accepted after Atlas grouped her papers: on the record, in no theme yet.
    expect(record.papers.find((p) => p.pmid === "1003")).toMatchObject({ k: -1, tags: [] });
    const bo = recordFromAtlas(copyOf(BO), AS_OF, null);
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
    const bo = recordFromAtlas(copyOf(BO), AS_OF, null);
    expect(bo.grants).toBeNull();
    expect(bo.trials).toBeNull();
    const cy = recordFromAtlas(copyOf(CY), AS_OF, null);
    expect(cy.grants).toEqual([]);
    expect(cy.trials).toBeNull();
    expect(cy.themes).toEqual([]);
    expect(cy.net).toBeNull();
  });

  it("builds a whole page from it", () => {
    const view = buildResearch({ id: "inv-ana", name: "Ana Ruiz", today: TODAY, record });
    expect(view.sourceLine).toBe("Research record from Atlas, results of Dec 21, 2026. Atlas confirms the identity and accepts each paper.");
    expect(view.summary.glance[0]).toMatchObject({ label: "Accepted papers", value: "3" });
    expect(view.summary.runway).toMatchObject({ value: "~6 mo", outreach: true });
    expect(view.connections.core.map((c) => [c.name, c.href])).toEqual([["Bo Chen", "/orbit/people/inv-bo?tab=connections"]]);
    expect(view.connections.fresh.map((c) => c.name)).toEqual(["Cy Okafor"]);
  });
});

describe("the map around a person", () => {
  it("places everyone where Atlas does, in Atlas's order, with a thread for papers together and a dotted line for a suggested pair", () => {
    const net = netFromAtlas(ANA, map)!;
    expect(net.net.people.map((p) => p.name)).toEqual(["Bo Chen", "Cy Okafor", "Ana Ruiz"]);
    expect(net.me).toBe(2);
    expect(net.net.pos[2]).toEqual([-0.42, 0.1]);
    expect(net.net.pairs).toEqual([
      { i: 0, j: 2, co: 1, shared: ["Islets"] },
      { i: 1, j: 2, co: 0, shared: ["Islets"] },
    ]);
    expect(net.hrefs).toEqual(["/orbit/people/inv-bo?tab=connections", "/orbit/people/inv-cy?tab=connections", null]);
  });

  it("carries only this person's suggested pairs, and links only the pages the viewer may open", () => {
    const net = netFromAtlas(BO, { ...map, mayOpen: (id) => id !== "inv-ana" })!;
    // The suggested pair is between the other two: it is not his to draw.
    expect(net.net.pairs).toEqual([{ i: 0, j: 2, co: 1, shared: ["Islets"] }]);
    expect(net.hrefs).toEqual([null, "/orbit/people/inv-cy?tab=connections", null]);
    expect(net.net.people.map((p) => p.name)).toContain("Ana Ruiz");
  });

  it("is not drawn for a person Atlas has not placed", () => {
    expect(netFromAtlas(ANA, { ...map, positions: map.positions.filter((p) => p.person_id !== ANA) })).toBeNull();
    expect(netFromAtlas("nobody", map)).toBeNull();
  });
});

describe("the list from Atlas", () => {
  const person = (id: string): AtlasListPerson => ({ summary: summaryOf(id), communities: of(rows("community_members"), id).filter((m) => !m.left_community).map((m) => ({ community: m.community, name: m.community_name, membership: m.membership })), themes: of(rows("themes"), id) });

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
    expect(listFromAtlas(ended, TODAY).runway).toMatchObject({ value: "None active", subtext: "Every NIH award on record has ended · Outreach recommended" });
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
    reads.network.mockResolvedValue(network);
    const answer = await readAtlasRecord(db, "inv-ana", links);
    expect(answer.state).toBe("ready");
    if (answer.state !== "ready") return;
    expect(answer.name).toBe("Ana Ruiz");
    expect(answer.record.papers).toHaveLength(3);
    expect(answer.record.net!.me).toBe(2);
    expect(reads.person).toHaveBeenCalledWith(db, "inv-ana");
  });

  it("keeps a person Atlas does not hold apart from a copy that could not be read", async () => {
    reads.network.mockResolvedValue(network);
    reads.person.mockResolvedValue({ state: "not_in_atlas", asOf: AS_OF });
    expect(await readAtlasRecord(db, "inv-x", links)).toEqual({ state: "not_in_atlas" });
    reads.person.mockResolvedValue({ state: "not_copied" });
    expect(await readAtlasRecord(db, "inv-x", links)).toEqual({ state: "unavailable" });
    reads.person.mockRejectedValue(new Error("canceling statement due to statement timeout"));
    expect(await readAtlasRecord(db, "inv-x", links)).toEqual({ state: "unavailable" });
  });

  it("still shows the person when only the map could not be read", async () => {
    reads.person.mockResolvedValue({ state: "ready", asOf: AS_OF, person: copyOf(ANA) });
    reads.network.mockRejectedValue(new Error("timeout"));
    const answer = await readAtlasRecord(db, "inv-ana", links);
    expect(answer).toMatchObject({ state: "ready", record: { net: null } });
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
});
