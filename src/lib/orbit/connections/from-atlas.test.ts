/**
 * Prospera's copy of Atlas, as the facts the Connections arithmetic reads.
 * Every person, paper, award, trial and subject here is invented.
 */
import { describe, expect, it } from "vitest";
import type { AtlasPersonSummary } from "@/lib/atlas-share/people";
import { LEAD_ROLES, netInputFromAtlas, type AtlasNetRows } from "@/lib/orbit/connections/from-atlas";
import type { InputPerson } from "@/lib/orbit/connections/model";
import { evidence, key } from "@/lib/orbit/connections/netcalc";

const MAYA = "fixture:A-001";
const ELI = "fixture:A-002";
const SANA = "fixture:A-003";
const OMAR = "fixture:A-004";
const NAMELESS = "fixture:A-005";
const STRANGER = "fixture:A-099";

const summary = (person_id: string, name: string | null, over: Partial<AtlasPersonSummary> = {}): AtlasPersonSummary => ({
  person_id,
  case_id: person_id,
  name,
  orcid: null,
  profile_url: null,
  investigator_id: null,
  degrees: null,
  title: null,
  department: null,
  position_line: null,
  research_brief: null,
  nih_profile: null,
  grants_checked_on: null,
  trials_checked_on: null,
  accepted_papers: 0,
  led_papers: 0,
  first_year: null,
  last_year: null,
  award_families: 0,
  active_awards: 0,
  latest_active_project_end: null,
  last_funded_year: null,
  trials: 0,
  ...over,
});

type Paper = AtlasNetRows["papers"][number];
const paper = (person_id: string, pmid: string, over: Partial<Paper> = {}): Paper => ({ person_id, pmid, title: `Invented paper ${pmid}`, year: 2024, author_count: 6, author_role: "middle", is_correction_notice: false, retracted: false, ...over });
const shared = (person_id: string, pmid: string, other_person_id: string, through_group = false): AtlasNetRows["sharedPapers"][number] => ({ person_id, pmid, other_person_id, through_group });
/** Both directions, as Atlas writes them. */
const both = (pmid: string, a: string, b: string, through_group = false) => [shared(a, pmid, b, through_group), shared(b, pmid, a, through_group)];
type Grant = AtlasNetRows["grants"][number];
const grant = (person_id: string, award_key: string, core: string, roles: string[], over: Partial<Grant> = {}): Grant => ({ person_id, award_key, title: `Invented award ${core}`, core_projects: [core], years: "2022–2025", last_funded_year: 2025, roles, ...over });
type Connection = AtlasNetRows["connections"][number];
const connection = (person_id_a: string, person_id_b: string, over: Partial<Connection> = {}): Connection => ({ person_id_a, person_id_b, papers_together: 0, similarity: 0, suggested: false, suggested_subjects: [], ...over });

function rows(): AtlasNetRows {
  return {
    resultsDate: "2026-12-25",
    // In no particular order: Atlas's order is by last name.
    people: [
      summary(SANA, "Sana Ellis", { nih_profile: "none" }),
      summary(MAYA, "Maya Chen", { investigator_id: "inv-maya", title: "Professor", position_line: "Professor of Medicine, Invented Division", nih_profile: "confirmed" }),
      summary(NAMELESS, null),
      summary(ELI, "Eli Navarro", { title: "Associate Professor", nih_profile: "derived" }),
      summary(OMAR, "Omar Bell"),
    ],
    sharedPapers: [
      ...both("90000001", MAYA, ELI),
      // One paper, three of them on it.
      ...both("90000002", MAYA, ELI),
      ...both("90000002", MAYA, SANA),
      ...both("90000002", ELI, SANA),
      // Named only as members of a study group.
      ...both("90000003", MAYA, ELI, true),
      // Since retracted; and a correction notice.
      ...both("90000004", MAYA, SANA),
      ...both("90000005", MAYA, SANA),
      // With someone Atlas does not hold, and with oneself.
      shared(MAYA, "90000006", STRANGER),
      shared(MAYA, "90000001", MAYA),
      // The same row twice.
      shared(MAYA, "90000001", ELI),
      // Atlas lists the paper for Eli only.
      ...both("90000007", ELI, SANA),
    ],
    papers: [
      paper(MAYA, "90000001", { author_role: "first", author_count: 4 }),
      paper(ELI, "90000001", { author_role: "last", author_count: 4 }),
      paper(MAYA, "90000002", { year: 2019, author_role: "sole" }),
      paper(ELI, "90000002", { year: 2019, author_role: "consortium" }),
      paper(SANA, "90000002", { year: 2019, author_role: "unknown" }),
      paper(MAYA, "90000003"),
      paper(ELI, "90000003"),
      paper(MAYA, "90000004", { retracted: true }),
      paper(SANA, "90000004", { retracted: true }),
      paper(MAYA, "90000005", { is_correction_notice: true }),
      paper(SANA, "90000005", { is_correction_notice: true }),
      paper(MAYA, "90000006"),
      paper(ELI, "90000007", { year: null, author_count: null, title: null }),
      // A paper of Maya's own that nobody else here is on.
      paper(MAYA, "90000008"),
    ],
    grants: [
      grant(MAYA, "fam-2", "U01ZZ000002", ["Component Contact PI"], { years: "2019–2021", last_funded_year: 2021 }),
      grant(MAYA, "fam-1", "R01ZZ000001", ["Contact PI"]),
      grant(ELI, "fam-1", "R01ZZ000001", ["Component Contact PI", "PI (not contact)"], { years: null, last_funded_year: null, title: null }),
      grant(SANA, "fam-3", "R01ZZ000001", []),
      grant(STRANGER, "fam-9", "R01ZZ000001", ["Contact PI"]),
    ],
    grantYears: [
      { person_id: MAYA, award_key: "fam-1", fiscal_year: 2023 },
      { person_id: MAYA, award_key: "fam-1", fiscal_year: 2022 },
      { person_id: MAYA, award_key: "fam-1", fiscal_year: 2023 },
      { person_id: MAYA, award_key: "fam-1", fiscal_year: null },
      { person_id: MAYA, award_key: null, fiscal_year: 2020 },
      { person_id: ELI, award_key: "fam-1", fiscal_year: 2023 },
      { person_id: ELI, award_key: "fam-1", fiscal_year: 2024 },
    ],
    trials: [
      { person_id: MAYA, nct: "NCT90000002", title: null, start_date: null },
      { person_id: MAYA, nct: "NCT90000001", title: "An invented trial", start_date: "2023-04-01" },
      { person_id: OMAR, nct: "NCT90000001", title: "An invented trial", start_date: "2023-04-01" },
    ],
    subjects: [
      { person_id: MAYA, is_primary: true, subject: "Islet biology" },
      { person_id: MAYA, is_primary: true, subject: "Immune tolerance" },
      { person_id: MAYA, is_primary: true, subject: "Islet biology" },
      { person_id: MAYA, is_primary: false, subject: "Kidney transplant" },
      { person_id: ELI, is_primary: false, subject: "Islet biology" },
    ],
    themes: [
      { person_id: MAYA, is_primary: true, methods: ["Mouse models", "Flow cytometry"] },
      { person_id: MAYA, is_primary: true, methods: ["Imaging", "Mouse models"] },
      { person_id: MAYA, is_primary: false, methods: ["Sequencing"] },
    ],
    connections: [
      connection(MAYA, ELI, { papers_together: 2, similarity: 62, suggested_subjects: [{ subject: "Islet biology", a_papers: 5, b_papers: 3 }] }),
      connection(SANA, OMAR, { similarity: 31, suggested: true, suggested_subjects: [{ subject: "Islet biology", a_papers: 4, b_papers: null }, { subject: "Immune tolerance", a_papers: 2, b_papers: 6 }] }),
      connection(MAYA, SANA, { papers_together: null, similarity: null }),
      connection(MAYA, STRANGER, { papers_together: 3, similarity: 80 }),
    ],
  };
}

const input = netInputFromAtlas(rows());
const who = (id: string): InputPerson => input.people.find((p) => p.id === id) as InputPerson;

describe("people", () => {
  it("puts everyone in Atlas's order, whatever order the rows came in", () => {
    expect(input.people.map((p) => p.id)).toEqual([NAMELESS, OMAR, MAYA, SANA, ELI]);
  });

  it("names someone Atlas has no name for by their id", () => {
    expect(who(NAMELESS).name).toBe(NAMELESS);
    expect(who(MAYA).name).toBe("Maya Chen");
    const blank = netInputFromAtlas({ ...rows(), people: [summary(OMAR, "  "), summary(MAYA, "Maya Chen")] });
    expect(blank.people.map((p) => p.name)).toEqual([OMAR, "Maya Chen"]);
  });

  it("lists a person once, even if the copy hands them over twice", () => {
    const r = rows();
    const twice = netInputFromAtlas({ ...r, people: [...r.people, ...r.people] });
    expect(twice).toEqual(input);
  });

  it("takes the line on their position, or their title where Atlas has no such line", () => {
    expect(who(MAYA).role).toBe("Professor of Medicine, Invented Division");
    expect(who(ELI).role).toBe("Associate Professor");
    expect(who(SANA).role).toBeNull();
  });

  it("carries Prospera's id for them and what Atlas found for an NIH profile", () => {
    expect(who(MAYA).investigatorId).toBe("inv-maya");
    expect(who(ELI).investigatorId).toBeNull();
    expect([MAYA, ELI, SANA, OMAR].map((id) => who(id).nihProfile)).toEqual(["confirmed", "derived", "none", null]);
  });

  it("reads the results year from the day of the results", () => {
    expect(input.resultsYear).toBe(2026);
    expect(netInputFromAtlas({ ...rows(), resultsDate: null }).resultsYear).toBeNull();
    expect(netInputFromAtlas({ ...rows(), resultsDate: "" }).resultsYear).toBeNull();
  });
});

describe("joint papers", () => {
  it("is a paper two loaded people are both named authors on", () => {
    expect(who(MAYA).papers.map((p) => p.pmid)).toEqual(["90000001", "90000002"]);
    expect(who(MAYA).papers[0]).toEqual({ pmid: "90000001", year: 2024, authors: 4, led: true, title: "Invented paper 90000001", with: [ELI] });
    expect(who(MAYA).papers[1].with).toEqual([ELI, SANA]);
    expect(who(SANA).papers.map((p) => [p.pmid, p.with])).toEqual([["90000002", [MAYA, ELI]]]);
  });

  it("never counts a paper that names them only as members of a study group", () => {
    for (const p of input.people) expect(p.papers.some((x) => x.pmid === "90000003")).toBe(false);
  });

  it("never counts a retracted paper or a correction notice", () => {
    for (const p of input.people) expect(p.papers.some((x) => x.pmid === "90000004" || x.pmid === "90000005")).toBe(false);
  });

  it("leaves out people Atlas does not hold, and a paper nobody else here is on", () => {
    expect(who(MAYA).papers.some((x) => x.pmid === "90000006" || x.pmid === "90000008")).toBe(false);
    for (const p of input.people) for (const x of p.papers) expect(x.with).not.toContain(STRANGER);
    for (const p of input.people) for (const x of p.papers) expect(x.with).not.toContain(p.id);
  });

  it("gives a paper only to the people Atlas lists it for", () => {
    expect(who(ELI).papers.map((p) => p.pmid)).toEqual(["90000001", "90000002", "90000007"]);
    expect(who(ELI).papers[2]).toEqual({ pmid: "90000007", year: null, authors: null, led: false, title: null, with: [SANA] });
    expect(who(SANA).papers.some((x) => x.pmid === "90000007")).toBe(false);
  });

  it("calls a paper led by its first, last or sole author", () => {
    const led = (id: string, pmid: string) => who(id).papers.find((x) => x.pmid === pmid)?.led;
    expect([led(MAYA, "90000001"), led(ELI, "90000001"), led(MAYA, "90000002"), led(ELI, "90000002"), led(SANA, "90000002")]).toEqual([true, true, true, false, false]);
  });
});

describe("awards, trials, subjects and methods", () => {
  it("lists each person's awards with the fiscal years Atlas has them named in", () => {
    expect(who(MAYA).awards).toEqual([
      { cores: ["R01ZZ000001"], fiscalYears: [2022, 2023], yearsText: "2022–2025", lastYear: 2025, lead: true, title: "Invented award R01ZZ000001" },
      { cores: ["U01ZZ000002"], fiscalYears: [], yearsText: "2019–2021", lastYear: 2021, lead: false, title: "Invented award U01ZZ000002" },
    ]);
    expect(who(ELI).awards).toEqual([{ cores: ["R01ZZ000001"], fiscalYears: [2023, 2024], yearsText: null, lastYear: null, lead: true, title: null }]);
  });

  it("calls an award someone's to lead when they are its contact PI or a PI, not when they lead a part of it", () => {
    expect(Array.from(LEAD_ROLES)).toEqual(["Contact PI", "PI (not contact)"]);
    expect(who(MAYA).awards.map((a) => a.lead)).toEqual([true, false]);
    expect(who(ELI).awards[0].lead).toBe(true);
    expect(who(SANA).awards[0].lead).toBe(false);
  });

  it("lists trials newest first", () => {
    expect(who(MAYA).trials).toEqual([{ nct: "NCT90000001", title: "An invented trial", start: "2023-04-01" }, { nct: "NCT90000002", title: null, start: null }]);
  });

  it("takes subjects and methods from the set Atlas shows first for a person, each once", () => {
    expect(who(MAYA).subjects).toEqual(["Immune tolerance", "Islet biology"]);
    expect(who(MAYA).methods).toEqual(["Flow cytometry", "Imaging", "Mouse models"]);
    expect(who(ELI).subjects).toEqual([]);
    expect(who(ELI).methods).toEqual([]);
  });
});

describe("pairs", () => {
  it("carries Atlas's count of papers together and how alike the two are, for loaded people only, in a fixed order", () => {
    expect(input.pairs.map((q) => [q.a, q.b, q.co, q.sim])).toEqual([
      [SANA, OMAR, 0, 31],
      [MAYA, SANA, 0, 0],
      [MAYA, ELI, 2, 62],
    ]);
  });

  it("lists shared subjects only for the pairs Atlas marked", () => {
    expect(input.pairs[0].shared).toEqual([{ subject: "Islet biology", a: 4, b: 0 }, { subject: "Immune tolerance", a: 2, b: 6 }]);
    expect(input.pairs[2].shared).toEqual([]);
  });
});

describe("the whole of it", () => {
  it("gives the same facts whatever order the rows arrive in", () => {
    const r = rows();
    const turned: AtlasNetRows = { ...r, people: [...r.people].reverse(), sharedPapers: [...r.sharedPapers].reverse(), papers: [...r.papers].reverse(), grants: [...r.grants].reverse(), grantYears: [...r.grantYears].reverse(), trials: [...r.trials].reverse(), subjects: [...r.subjects].reverse(), themes: [...r.themes].reverse(), connections: [...r.connections].reverse() };
    expect(netInputFromAtlas(turned)).toEqual(input);
  });

  it("does not change the rows it was given", () => {
    const r = rows();
    netInputFromAtlas(r);
    expect(r).toEqual(rows());
  });

  it("answers for an empty copy", () => {
    expect(netInputFromAtlas({ resultsDate: null, people: [], sharedPapers: [], papers: [], grants: [], grantYears: [], trials: [], subjects: [], themes: [], connections: [] })).toEqual({ resultsYear: null, people: [], pairs: [] });
  });

  it("feeds the arithmetic: papers, a project both lead, and a trial each join a pair; a study group does not", () => {
    const E = evidence(input);
    const at = (id: string) => input.people.findIndex((p) => p.id === id);
    const tie = (a: string, b: string) => E.ties.get(key(at(a), at(b)));
    // Two joint papers, and Atlas's own count of two.
    expect(tie(MAYA, ELI)).toMatchObject({ kind: "papers", co: 2, first: 2019, last: 2024, led2: 1, led1: 1 });
    // The one fiscal year both are named in, on an award both lead. Eli's NIH profile is one Atlas worked out by itself.
    expect(tie(MAYA, ELI)?.awards).toEqual([{ core: "R01ZZ000001", title: "Invented award R01ZZ000001", first: 2023, last: 2023, kind: "pi", open: true }]);
    expect(tie(MAYA, SANA)).toMatchObject({ kind: "papers", co: 1 });
    expect(tie(MAYA, OMAR)).toMatchObject({ kind: "trial", co: 0 });
    // Sana has no NIH profile on record, so the award she is listed on joins her to nobody.
    expect(tie(MAYA, SANA)?.awards).toEqual([]);
    expect(E.context.size).toBe(0);
    expect(E.list).toHaveLength(4);
  });
});
