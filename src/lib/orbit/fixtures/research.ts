/**
 * Research records in fixtures mode, for the Atlas-style People pages.
 * Everything here is invented: no real investigator, paper, award, trial,
 * journal or school belongs in this file. The repository is public.
 *
 * Five of the six people stand as Atlas would describe them (themes with
 * colours, methods, education, connections). The sixth, Theo Shah, stands as
 * a person who is not in Atlas, so the screens for that case can be looked
 * at too. The papers are the same invented rows the old ring reads
 * (`fixturePublications`), so both pictures tell one story.
 */
import { ATLAS_PALETTE, themeRgb, type Rgb } from "@/lib/orbit/atlas/geometry";
import { layoutNet, type NetPair, type NetPerson } from "@/lib/orbit/atlas/network";
import { FIXTURE_PEOPLE, type FixturePersonKey } from "@/lib/orbit/fixtures/data";
import { FIXTURE_RECORDS } from "@/lib/orbit/fixtures/opportunity";
import { FIXTURE_WORK, fixturePublications } from "@/lib/orbit/fixtures/people";
import { ledRole, ownRecord, roleWord, type EducationRow, type GrantRow, type ResearchPaper, type ResearchRecord, type ResearchTheme, type TrialRow } from "@/lib/orbit/people/research";

export const FIXTURE_ATLAS_AS_OF = "2026-12-18";

/** Each invented subject: its colour in the Atlas palette, the subjects under it, its methods, and a sentence on it. */
const SUBJECT: Record<string, readonly [ci: number, subjects: readonly string[], methods: readonly string[], summary: string]> = {
  "T cell regulation": [0, ["Regulatory T cells", "Immune checkpoints"], ["Single-cell sequencing", "Mouse models"], "How regulatory T cells hold back an immune attack, and what makes them fail."],
  "Tissue immunity": [1, ["Resident memory cells", "Barrier tissues"], ["Spatial transcriptomics"], "Immune cells that live in a tissue, and how they decide between defence and damage."],
  "Immune tolerance": [2, ["Tolerance induction", "Antigen presentation"], ["Flow cytometry"], "How the immune system learns to leave the body’s own cells alone."],
  "T cell memory": [3, ["Memory formation", "Recall responses"], ["Lineage tracing"], "How T cells remember, and how long that memory lasts in inflamed tissue."],
  Autoimmunity: [3, ["Autoantibodies", "Loss of tolerance"], ["Flow cytometry"], "Where tolerance breaks down and the immune system turns on the body."],
  "Autoimmune disease": [1, ["Refractory disease", "Relapse"], ["Early-phase trials"], "Disease that does not answer to standard treatment, and what might."],
  "Type 1 diabetes": [8, ["Disease onset", "Insulin dependence"], ["Human cohorts"], "The autoimmune loss of insulin-producing cells, from first signs to diagnosis."],
  "Pediatric diabetes": [8, ["Childhood onset", "Family studies"], ["Longitudinal follow-up"], "Diabetes in children: who gets it, when, and how it progresses."],
  "Risk prediction": [9, ["Risk scores", "Screening"], ["Statistical modelling"], "Scores that say which children are likely to develop diabetes."],
  "Longitudinal cohorts": [10, ["Follow-up studies", "Birth cohorts"], ["Cohort design"], "Groups of children followed for years, and what the long view shows."],
  Prevention: [11, ["Early intervention", "Delay of onset"], ["Randomized trials"], "Whether early treatment can delay or prevent diabetes."],
  "Clinical trials": [9, ["Dose selection", "Safety"], ["Early-phase trials"], "First studies of new immune treatments in people."],
  "Diabetes onset": [10, ["New-onset disease", "Residual insulin"], ["Human cohorts"], "The first year after diagnosis, when some insulin production remains."],
  "Islet biology": [4, ["Islet architecture", "Hormone secretion"], ["Islet isolation"], "How the pancreas’s islets are built and how they work."],
  "Islet repair": [4, ["Regeneration", "Recovery after injury"], ["Mouse models", "Islet isolation"], "Whether injured islets can recover, and what helps them."],
  "Beta cell stress": [5, ["Stress responses", "Cell survival"], ["Live imaging", "Single-cell perturbation"], "What beta cells do under attack, and which of them survive."],
  "Spatial biology": [16, ["Tissue maps", "Cell neighbourhoods"], ["Spatial transcriptomics"], "Where cells sit in a tissue, and who their neighbours are."],
  "Spatial imaging": [16, ["Tissue maps", "Multiplexed imaging"], ["Multiplexed imaging"], "Pictures of whole tissues that keep every cell in its place."],
  "Cell therapy": [17, ["Engineered cells", "Regulatory T cell therapy"], ["Cell manufacturing", "Early-phase trials"], "Engineered immune cells given as a treatment."],
  "Tissue injury": [18, ["Inflammation", "Wound responses"], ["Mouse models"], "How tissues respond to damage, and what goes wrong in chronic inflammation."],
};

const TITLE = ["Mechanisms of", "A single-cell view of", "New models for", "Markers of", "Long-term outcomes in", "A closer look at", "Signals that shape", "Rethinking"] as const;
const JOURNAL = ["Journal of Invented Immunology", "Annals of Sample Medicine", "Fixture Cell Reports", "Example Diabetes Letters"] as const;

/** "Islet repair" inside a sentence is "islet repair"; "T cell memory" stays as it is. */
const inSentence = (name: string): string => (/^[A-Z][a-z]/.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name);
const colourOf = (name: string, k: number): Rgb => (SUBJECT[name] ? ATLAS_PALETTE[SUBJECT[name]![0]]! : themeRgb(k));

const BRIEF: Record<FixturePersonKey, readonly [text: string, source: "profile" | "publications"]> = {
  maya: ["Studies how regulatory T cells protect the insulin-producing cells of the pancreas, using single-cell methods in mouse models and human tissue.", "profile"],
  eli: ["Works on how injured islets recover, and on the immune signals that decide whether they do.", "publications"],
  sana: ["Maps immune memory inside inflamed tissue, cell by cell, to learn why some inflammation never resolves.", "profile"],
  omar: ["Follows children at risk of diabetes for years, and builds the scores that predict who will develop it.", "profile"],
  ines: ["Runs early trials of engineered immune cells for autoimmune disease that standard treatment does not control.", "publications"],
  theo: ["", "publications"],
};

const FIELD: Record<FixturePersonKey, readonly [title: string, department: string, degreeField: string]> = {
  maya: ["Associate Professor", "Immunology", "Immunology"],
  eli: ["Assistant Professor", "Islet Biology", "Cell Biology"],
  sana: ["Assistant Professor", "Pathology", "Immunology"],
  omar: ["Professor", "Epidemiology", "Medicine"],
  ines: ["Professor", "Medicine", "Medicine"],
  theo: ["Assistant Professor", "Cell Biology", "Cell Biology"],
};

/** A second award for some, so the list shows every kind of runway. */
const MORE_AWARDS: Partial<Record<FixturePersonKey, ReadonlyArray<readonly [title: string, from: number, end: string]>>> = {
  eli: [["Checkpoints in islet recovery", 2024, "2028-10-31"]],
  sana: [["Mapping memory cells in barrier tissue", 2025, "2030-03-31"]],
  ines: [["A manufacturing core for regulatory cells", 2021, "2025-08-31"]],
};

function grantsOf(key: FixturePersonKey): GrantRow[] {
  const [title, span] = FIXTURE_RECORDS[key].award;
  const m = /(\d{4}) to (\d{4})/.exec(span);
  const from = m ? Number(m[1]) : 2024;
  const to = m ? Number(m[2]) : 2027;
  // Omar's one award has ended: the list needs someone with nothing running.
  const end = key === "omar" ? "2026-06-30" : key === "maya" ? `${to}-08-31` : `${to}-06-30`;
  const today = "2026-12-21";
  const rows: GrantRow[] = [{ key: `fixture-award-${key}`, title, years: `${from}–${Math.min(to, 2026)}`, status: end >= today ? "active" : "ended", end, lastYear: Math.min(to, 2026), roles: ["Contact PI"], organization: "Example University", href: null }];
  for (const [t, f, e] of MORE_AWARDS[key] ?? []) rows.push({ key: `fixture-award-${key}-${f}`, title: t, years: `${f}–${Math.min(Number(e.slice(0, 4)), 2026)}`, status: e >= today ? "active" : "ended", end: e, lastYear: Math.min(Number(e.slice(0, 4)), 2026), roles: ["PI (not contact)"], organization: "Example University", href: null });
  return rows.sort((a, b) => (b.end ?? "").localeCompare(a.end ?? ""));
}

function trialsOf(key: FixturePersonKey, n: number): TrialRow[] {
  const trial = FIXTURE_RECORDS[key].trial;
  if (!trial) return [];
  return [{ nct: `NCT0000000${n}`, title: trial[0], status: "RECRUITING", phases: ["Phase 1"], start: "2025-03-01", end: "2028-09-30", role: trial[1], sponsor: "Example University", conditions: ["Type 1 diabetes"] }];
}

function educationOf(key: FixturePersonKey, degree: string): EducationRow[] {
  const first = FIXTURE_WORK[key].first;
  return [
    { label: degree, detail: FIELD[key][2], organization: "Example University", years: `${first - 7}–${first - 2}`, source: "UCSF Profiles" },
    { label: degree === "MD" ? "Residency" : "Postdoctoral fellowship", detail: FIELD[key][1], organization: "Sample Institute of Medicine", years: `${first - 2}–${first + 2}`, source: "NIH biosketch" },
    { label: "Faculty appointment", detail: null, organization: null, years: null, source: "UCSF Profiles" },
  ];
}

function papersOf(key: FixturePersonKey): { themes: ResearchTheme[]; papers: ResearchPaper[] } {
  const subjects = FIXTURE_WORK[key].subjects.map(([name]) => name);
  const themes: ResearchTheme[] = subjects.map((name, k) => ({ name, rgb: colourOf(name, k), subjects: SUBJECT[name]?.[1] ?? [name], methods: SUBJECT[name]?.[2] ?? [], summary: SUBJECT[name]?.[3] ?? null }));
  const rows = fixturePublications(key).filter((p) => p.verified);
  const papers: ResearchPaper[] = rows.map((p, i) => {
    const k = subjects.findIndex((name) => p.headings.some((h) => h.name === name));
    const theme = k >= 0 ? themes[k]! : null;
    return {
      pmid: p.pmid,
      title: theme ? `${TITLE[i % TITLE.length]} ${inSentence(theme.name)}` : "A paper PubMed has not indexed yet",
      journal: JOURNAL[i % JOURNAL.length]!,
      year: p.year,
      k,
      led: ledRole(p.position),
      decision: "accept",
      role: roleWord(p.position),
      tags: theme ? [theme.subjects[i % theme.subjects.length]!] : [],
    };
  });
  return { themes, papers };
}

/** People Atlas holds who are not in this office's directory. They appear on the map and nowhere else. */
const OUTSIDE: ReadonlyArray<readonly [name: string, accepted: number]> = [
  ["Ada Lindqvist", 64],
  ["Jonah Reyes", 41],
  ["Priya Anand", 118],
  ["Tomas Okoro", 27],
  ["Lena Brandt", 73],
  ["Wei Zhao", 52],
];
const IN_ATLAS: readonly FixturePersonKey[] = ["maya", "eli", "sana", "omar", "ines"];

/** [i, j, papers together, shared subjects]. 0 to 4 are the five people above, 5 to 10 the six outside the directory. */
const PAIRS: ReadonlyArray<readonly [number, number, number, readonly string[]]> = [
  [0, 1, 6, ["Immune tolerance", "Islet biology"]],
  [0, 2, 4, ["Tissue immunity"]],
  [0, 4, 9, ["Type 1 diabetes", "Regulatory T cells"]],
  [0, 3, 0, ["Type 1 diabetes"]],
  [0, 5, 3, ["Regulatory T cells"]],
  [0, 7, 0, ["Immune checkpoints", "Single-cell sequencing"]],
  [1, 2, 0, ["Immune tolerance"]],
  [1, 6, 5, ["Beta cell stress"]],
  [1, 4, 2, []],
  [2, 8, 7, ["Spatial biology", "T cell memory"]],
  [2, 9, 0, ["Tissue maps"]],
  [3, 4, 3, ["Clinical trials"]],
  [3, 10, 11, ["Risk prediction", "Longitudinal cohorts"]],
  [3, 7, 2, []],
  [4, 5, 5, ["Cell therapy"]],
  [4, 9, 0, ["Early-phase trials"]],
  [5, 7, 4, []],
  [6, 8, 2, []],
  [8, 9, 3, []],
  [7, 10, 1, []],
];

function netOf(key: FixturePersonKey, hrefOf: (id: string) => string | null): ResearchRecord["net"] {
  const me = IN_ATLAS.indexOf(key);
  if (me < 0) return null;
  const inside = IN_ATLAS.map((k) => FIXTURE_PEOPLE.find((p) => p.key === k)!);
  const people: NetPerson[] = [...inside.map((p) => ({ id: p.id, name: p.name, accepted: fixturePublications(p.key).filter((r) => r.verified).length })), ...OUTSIDE.map(([name, accepted], i) => ({ id: `fixture-outside-${i}`, name, accepted }))];
  const pairs: NetPair[] = PAIRS.map(([i, j, co, shared]) => ({ i, j, co, shared: [...shared] }));
  return { net: { people, pos: layoutNet(people.length, pairs), pairs }, me, hrefs: people.map((p, i) => (i < inside.length && i !== me ? hrefOf(p.id) : null)) };
}

/**
 * One invented person's research record, or null for an id the invented
 * directory does not hold. `hrefOf` gives the address of another person's
 * page, for the map.
 */
export function fixtureResearch(id: string, hrefOf: (id: string) => string | null = () => null): ResearchRecord | null {
  const who = FIXTURE_PEOPLE.find((p) => p.id === id);
  if (!who) return null;
  const n = FIXTURE_PEOPLE.indexOf(who) + 1;
  const [title, department] = FIELD[who.key];
  const grants = grantsOf(who.key);
  const trials = trialsOf(who.key, n);
  if (!IN_ATLAS.includes(who.key)) {
    // Not in Atlas: Prospera's own records, grouped by subject heading, and nothing only Atlas holds.
    const own = fixturePublications(who.key).filter((p) => p.verified);
    return ownRecord({
      papers: own.map((p, i) => ({ pmid: p.pmid, title: p.headings[0] ? `${TITLE[i % TITLE.length]} ${inSentence(p.headings[0].name)}` : null, journal: JOURNAL[i % JOURNAL.length]!, year: p.year, position: p.position, majors: p.headings.filter((h) => h.major && !/^Mice|^Humans$/.test(h.name)).map((h) => h.name) })),
      title,
      department,
      degrees: who.degree,
      profileUrl: null,
      grants,
      trials,
    });
  }
  const { themes, papers } = papersOf(who.key);
  return {
    source: "atlas",
    asOf: FIXTURE_ATLAS_AS_OF,
    profile: { degrees: who.degree, title, department, brief: BRIEF[who.key][0], briefSource: BRIEF[who.key][1], profileUrl: null },
    education: educationOf(who.key, who.degree),
    themes,
    papers,
    grants,
    trials,
    net: netOf(who.key, hrefOf),
  };
}
