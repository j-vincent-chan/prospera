/**
 * Research records in fixtures mode, for the Atlas-style People pages.
 * Everything here is invented: no real investigator, paper, award, trial,
 * journal or school belongs in this file. The repository is public.
 *
 * Five of the six people stand as Atlas would describe them (themes with
 * colours, methods, education). The sixth, Theo Shah, stands as
 * a person who is not in Atlas, so the screens for that case can be looked
 * at too. The papers are the same invented rows the old ring reads
 * (`fixturePublications`), so both pictures tell one story.
 */
import { ATLAS_PALETTE, themeRgb, type Rgb } from "@/lib/orbit/atlas/geometry";
import { FIXTURE_PEOPLE, type FixturePersonKey } from "@/lib/orbit/fixtures/data";
import { FIXTURE_RECORDS } from "@/lib/orbit/fixtures/opportunity";
import { FIXTURE_WORK, fixturePublications } from "@/lib/orbit/fixtures/people";
import { hash01 } from "@/lib/orbit/ring";
import { ledRole, roleWord, type EducationRow, type GrantRow, type ResearchPaper, type ResearchRecord, type ResearchTheme, type TrialRow } from "@/lib/orbit/people/research";
import type { ThemePlace } from "@/lib/orbit/people/places";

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

/** A plain line on some of the invented subjects, as Atlas writes one for some of the real ones. */
const SUBJECT_NOTE: Record<string, string> = {
  "Regulatory T cells": "T cells that calm an immune attack.",
  "Barrier tissues": "The skin, the gut and the lungs: where the body meets the outside.",
  "Risk scores": "A number that says how likely a child is to develop the disease.",
  Regeneration: "Cells growing back after an injury.",
  "Engineered cells": "Immune cells changed in the laboratory before they are given back.",
};

/** Where one invented person's papers are about, by theme. He follows cohorts of children in several countries; the others work at the bench. */
const PLACES: Partial<Record<FixturePersonKey, Record<string, readonly ThemePlace[]>>> = {
  omar: {
    "Longitudinal cohorts": [{ name: "Finland", papers: 4 }, { name: "Sweden", papers: 3 }, { name: "Colorado", papers: 2 }],
    "Risk prediction": [{ name: "Finland", papers: 3 }, { name: "Germany", papers: 2 }],
  },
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

/**
 * More awards for some, so the pages show every kind of funding: a second
 * research grant, a research grant beside a center the person leads a part
 * of (Maya), and nothing but shared programs (Omar). Each is a title, the
 * award type, the first funded year, the end date and the person's part.
 */
const MORE_AWARDS: Partial<Record<FixturePersonKey, ReadonlyArray<readonly [title: string, type: string, from: number, end: string, role: string]>>> = {
  maya: [["A center for single-cell immune profiling", "P30", 2022, "2030-05-31", "Component Contact PI"]],
  eli: [["Checkpoints in islet recovery", "U01", 2024, "2028-10-31", "PI (not contact)"]],
  sana: [["Mapping memory cells in barrier tissue", "U01", 2025, "2030-03-31", "PI (not contact)"]],
  omar: [
    ["Training in childhood diabetes research", "T32", 2024, "2029-06-30", "Contact PI"],
    ["A center for diabetes cohort studies", "P30", 2021, "2031-03-31", "Component Contact PI"],
  ],
  ines: [["A manufacturing core for regulatory cells", "U01", 2021, "2025-08-31", "PI (not contact)"]],
};

/** The type of each person's first award. Omar's is a shared data resource, so everything he holds is a shared program. */
const FIRST_TYPE: Partial<Record<FixturePersonKey, string>> = { omar: "U24" };

function grantsOf(key: FixturePersonKey): GrantRow[] {
  const [title, span] = FIXTURE_RECORDS[key].award;
  const m = /(\d{4}) to (\d{4})/.exec(span);
  const from = m ? Number(m[1]) : 2024;
  const to = m ? Number(m[2]) : 2027;
  // Omar's first award has ended: the list needs someone with nothing of their own running.
  const end = key === "omar" ? "2026-06-30" : key === "maya" ? `${to}-08-31` : `${to}-06-30`;
  const today = "2026-12-21";
  // An invented number: no NIH institute has the letters XX.
  const n = Object.keys(FIXTURE_RECORDS).indexOf(key) + 1;
  const rows: GrantRow[] = [{ key: `fixture-award-${key}`, title, number: `${FIRST_TYPE[key] ?? "R01"}XX9${String(from).slice(2)}00${n}`, years: `${from}–${Math.min(to, 2026)}`, status: end >= today ? "active" : "ended", end, lastYear: Math.min(to, 2026), roles: ["Contact PI"], organization: "Example University", href: null }];
  for (const [t, type, f, e, role] of MORE_AWARDS[key] ?? []) rows.push({ key: `fixture-award-${key}-${f}`, title: t, number: `${type}XX9${String(f).slice(2)}10${n}`, years: `${f}–${Math.min(Number(e.slice(0, 4)), 2026)}`, status: e >= today ? "active" : "ended", end: e, lastYear: Math.min(Number(e.slice(0, 4)), 2026), roles: [role], organization: "Example University", href: null });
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
  const themes: ResearchTheme[] = subjects.map((name, k) => ({ name, rgb: colourOf(name, k), subjects: SUBJECT[name]?.[1] ?? [name], methods: SUBJECT[name]?.[2] ?? [], summary: SUBJECT[name]?.[3] ?? null, ...(PLACES[key]?.[name] ? { places: PLACES[key]![name]! } : {}) }));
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

/**
 * The invented papers cut down or made up to a given number, to look at the
 * page of someone with three papers and of someone with six hundred. Cut
 * down, the papers kept are spread across the whole list. Made up, each
 * added paper takes its year, theme and authorship from its own made-up id.
 */
function sized(key: FixturePersonKey, papers: ResearchPaper[], themes: ResearchTheme[], want: number): ResearchPaper[] {
  if (want <= papers.length) return Array.from({ length: want }, (_, i) => papers[Math.floor((i * papers.length) / Math.max(1, want))]!);
  const first = FIXTURE_WORK[key].first;
  const last = Number(FIXTURE_ATLAS_AS_OF.slice(0, 4));
  const out = [...papers];
  for (let i = 0; out.length < want; i++) {
    const pmid = `fixture-${key}-more-${String(i).padStart(3, "0")}`;
    const k = themes.length ? Math.floor(hash01(`theme:${pmid}`) * themes.length) : -1;
    const theme = k >= 0 ? themes[k]! : null;
    const lead = hash01(`lead:${pmid}`);
    out.push({
      pmid,
      title: theme ? `${TITLE[i % TITLE.length]} ${inSentence(theme.name)}` : "A paper PubMed has not indexed yet",
      journal: JOURNAL[i % JOURNAL.length]!,
      year: first + Math.min(last - first, Math.floor(Math.pow(hash01(`year:${pmid}`), 0.6) * (last - first + 1))),
      k,
      led: lead > 0.55,
      decision: "accept",
      role: roleWord(lead > 0.78 ? "last" : lead > 0.55 ? "first" : "middle"),
      tags: theme ? [theme.subjects[i % theme.subjects.length]!] : [],
    });
  }
  return out;
}

const IN_ATLAS: readonly FixturePersonKey[] = ["maya", "eli", "sana", "omar", "ines"];

/**
 * One invented person's research record, or null for an id the invented
 * directory does not hold and for the one person who is not in Atlas. The
 * invented Connections maps are apart (`fixtures/connections.ts`): the same
 * five people stand on them.
 */
export function fixtureResearch(id: string, opts: { papers?: number | null } = {}): ResearchRecord | null {
  const who = FIXTURE_PEOPLE.find((p) => p.id === id);
  if (!who) return null;
  const n = FIXTURE_PEOPLE.indexOf(who) + 1;
  const [title, department] = FIELD[who.key];
  const grants = grantsOf(who.key);
  const trials = trialsOf(who.key, n);
  // Not in Atlas: no research record at all. The page says so.
  if (!IN_ATLAS.includes(who.key)) return null;
  const made = papersOf(who.key);
  const themes = made.themes;
  const papers = opts.papers == null ? made.papers : sized(who.key, made.papers, themes, opts.papers);
  // What a theme's chapter reads: the papers Atlas would mark as typical of it, a plain line on some of its subjects, and headings that now and then cross into the person's next theme.
  const chapters = themes.map((t, k) => {
    const notes = Object.fromEntries(t.subjects.flatMap((s) => (SUBJECT_NOTE[s] ? [[s, SUBJECT_NOTE[s]!] as const] : [])));
    return { ...t, typical: papers.filter((p) => p.k === k && p.led).slice(0, 2).map((p) => p.pmid), ...(Object.keys(notes).length ? { notes } : {}) };
  });
  // What was written for a theme: invented sentences, each naming invented papers. The third theme has none, and a theme the person led nothing in has questions only, so both can be looked at.
  const writeups = Object.fromEntries(themes.flatMap((t, k) => {
    const mine = papers.filter((p) => p.k === k);
    const led = mine.filter((p) => p.led);
    if (t.other || k === 2 || mine.length < 2) return [];
    const topic = t.name.toLowerCase();
    return [[topic, {
      model: "Example model",
      at: `${FIXTURE_ATLAS_AS_OF}T12:00:00Z`,
      questions: [
        { text: `What decides whether ${topic} holds up or breaks down in an invented example?`, pmids: [mine[0]!.pmid] },
        { text: `Which early changes in ${topic} can be measured before anything else goes wrong?`, pmids: [mine[0]!.pmid, mine[1]!.pmid] },
        { text: `Does what is seen in ${topic} at the bench also show up in people?`, pmids: [mine[mine.length - 1]!.pmid] },
      ],
      findings: led.slice(0, 2).map((p, i) => ({ text: i === 0 ? `In this invented study, ${topic} changed before any other measured sign did.` : `A second invented study found the same change in ${topic} in a separate group.`, matters: i === 0 ? "An earlier sign would leave more time to act, the example abstract says." : null, pmid: p.pmid })),
    }] as const];
  }));
  // The paragraph over the themes: invented, and written from every named theme, as a real one is. One person has none, so the page's own fallback can be looked at.
  const namedThemes = themes.filter((t, k) => !t.other && papers.some((p) => p.k === k && !p.uncounted && p.decision === "accept"));
  const overview =
    namedThemes.length && who.key !== IN_ATLAS[1]
      ? {
          model: "Example model",
          at: `${FIXTURE_ATLAS_AS_OF}T12:00:00Z`,
          themes: namedThemes.map((t) => t.name.toLowerCase()),
          text: `This invented body of work asks what drives change in ${namedThemes[0]!.name} and how early it can be measured. The studies look for signs that appear before anything else goes wrong.${namedThemes.length > 1 ? ` The themes meet where ${namedThemes[1]!.name} is studied with the same methods.` : ""}`,
        }
      : undefined;
  const headings = Object.fromEntries(papers.map((p, i) => [p.pmid, [...p.tags, ...(p.k >= 0 && themes.length > 1 && i % 3 === 0 ? [themes[(p.k + 1) % themes.length]!.subjects[0]!] : [])]] as const));
  return {
    asOf: FIXTURE_ATLAS_AS_OF,
    profile: { degrees: who.degree, title, department, brief: BRIEF[who.key][0], briefSource: BRIEF[who.key][1], profileUrl: null },
    education: educationOf(who.key, who.degree),
    themes: chapters,
    papers,
    headings,
    writeups,
    overview,
    grants,
    trials,
  };
}
