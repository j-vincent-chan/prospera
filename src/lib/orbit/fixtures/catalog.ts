/**
 * The invented catalog fixtures mode searches (Orbit plan, PR 2): the nine
 * notices of the prototype's story, one forecast, and 1,295 more that give
 * the list the size and rough mix of a real one. Every notice here is made
 * up. The sponsors' names are real agencies, and none of these notices is
 * theirs.
 *
 * The filler is generated the way the prototype generates its own, from the
 * same seed, so a search here finds what the prototype's search finds. It is
 * also what the speed test searches.
 */
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { FIXTURE_NOTICES, type FixtureNoticeKey } from "@/lib/orbit/fixtures/data";

type Extra = Pick<CatalogNotice, "funder" | "ics" | "code" | "mechanism" | "ceiling" | "loi" | "early" | "trial" | "foundation">;

/** What the story's nine notices add to the fields PR 1 gave them. A letter or a concept note is the first thing due, so it is the sponsor date. */
const NAMED: Record<FixtureNoticeKey, Extra> = {
  tolerance: { funder: "NIH", ics: ["NIDDK"], code: "R01", mechanism: null, ceiling: 500_000, loi: null, early: false, trial: "not_allowed" },
  repair: { funder: "Alder Research Foundation", ics: [], code: null, mechanism: "Discovery award", ceiling: 250_000, loi: "2027-01-19", early: false, trial: "unknown", foundation: true },
  memory: { funder: "Society for Immune Discovery", ics: [], code: null, mechanism: "Investigator award", ceiling: 180_000, loi: null, early: false, trial: "unknown", foundation: true },
  cohort: { funder: "NIH", ics: ["NIDDK"], code: "R01", mechanism: null, ceiling: 400_000, loi: null, early: false, trial: "not_allowed" },
  early: { funder: "NIH", ics: ["NIAID"], code: "R21", mechanism: null, ceiling: 275_000, loi: null, early: true, trial: "not_allowed" },
  spatial: { funder: "Cypress Science Fund", ics: [], code: null, mechanism: "Pilot project", ceiling: 150_000, loi: "2027-03-30", early: false, trial: "unknown", foundation: true },
  therapy: { funder: "NIH", ics: ["NIAID"], code: "U01", mechanism: null, ceiling: 750_000, loi: null, early: false, trial: "required" },
  pilot: { funder: "Alder Research Foundation", ics: [], code: null, mechanism: "Seed award", ceiling: 90_000, loi: null, early: false, trial: "unknown", foundation: true },
  rural: { funder: "Larkin Health Fund", ics: [], code: null, mechanism: "Program grant", ceiling: 300_000, loi: null, early: false, trial: "unknown", foundation: true },
};

const NIH_TOPICS: ReadonlyArray<readonly [string, ...string[]]> = [
  ["NHLBI", "heart failure", "stroke recovery", "high blood pressure", "asthma in adults", "sickle cell disease", "sleep apnea", "pulmonary fibrosis"],
  ["NCI", "breast cancer", "pancreatic cancer", "childhood leukemia", "cancer survivorship", "lung cancer screening", "tumor metabolism", "colorectal cancer"],
  ["NIA", "Alzheimer’s disease", "healthy aging", "caregiver burden", "frailty", "dementia care"],
  ["NINDS", "Parkinson’s disease", "epilepsy", "chronic pain", "traumatic brain injury", "ALS", "migraine"],
  ["NIMH", "depression in adolescents", "schizophrenia", "suicide prevention", "anxiety disorders", "autism services"],
  ["NIDA", "opioid use disorder", "nicotine dependence", "stimulant use"],
  ["NIAID", "HIV prevention", "tuberculosis", "malaria vaccines", "antibiotic resistance", "influenza", "emerging viruses"],
  ["NICHD", "preterm birth", "maternal mortality", "learning disabilities", "infertility"],
  ["NIDCR", "oral cancer", "tooth decay in children"],
  ["NEI", "macular degeneration", "glaucoma"],
  ["NIAMS", "osteoporosis", "muscle wasting"],
  ["NIEHS", "air pollution", "wildfire smoke"],
];

/** [title, activity code, award ceiling]. */
const NIH_PATTERNS: ReadonlyArray<readonly [string, string, number]> = [
  ["Mechanisms of {t}", "R01", 500_000],
  ["New approaches to {t}", "R21", 137_500],
  ["Clinical trials in {t}", "U01", 700_000],
  ["Early-career award in {t}", "K01", 180_000],
  ["Clinician scientists in {t}", "K08", 190_000],
  ["Pathway to independence in {t}", "K99", 125_000],
  ["Research centers for {t}", "P50", 1_500_000],
  ["Training program in {t}", "T32", 400_000],
  ["Health equity and {t}", "R01", 500_000],
  ["Digital tools for {t}", "R21", 137_500],
  ["Small business innovation in {t}", "R43", 300_000],
  ["Biomarkers of {t}", "R01", 450_000],
  ["Data science for {t}", "U24", 600_000],
];

/** [how many, sponsor, topics]. */
const OTHER_SPONSORS: ReadonlyArray<readonly [number, string, readonly string[]]> = [
  [91, "NSF", ["quantum materials", "machine learning theory", "ocean chemistry", "plant genomics", "robotics", "earthquake hazards", "STEM education", "synthetic biology", "polar science", "mathematics of networks", "cybersecurity", "human language", "semiconductors"]],
  [81, "DoD", ["prostate cancer", "ovarian cancer", "spinal cord injury", "hearing loss", "combat wound care", "Gulf War illness", "kidney cancer", "epilepsy after injury", "burn care", "limb loss", "vision after trauma"]],
  [40, "USDA", ["crop resilience", "food safety", "rural nutrition", "animal health", "soil carbon"]],
  [40, "CDC", ["injury prevention", "school health", "vaccine confidence", "workplace safety", "birth defects tracking"]],
  [40, "HRSA", ["rural health workforce", "nurse training", "telehealth access", "maternal health services", "oral health clinics"]],
  [40, "DOE", ["battery storage", "fusion energy", "grid reliability", "carbon capture", "nuclear safety"]],
  [30, "EPA", ["drinking water safety", "lead exposure", "environmental justice", "pesticide safety"]],
  [30, "NASA", ["space weather", "earth observation", "astronaut health", "planetary geology"]],
  [30, "NOAA", ["fisheries management", "coastal flooding", "marine mammals", "coral reefs"]],
  [40, "DOT", ["road traffic injury", "pedestrian safety", "transit access", "aviation safety", "freight and air quality"]],
  [30, "DOJ", ["violence prevention", "forensic science", "victim services", "reentry programs"]],
  [30, "IHS", ["tribal health programs", "community health aides", "tribal language and health", "clean water on tribal lands"]],
  [30, "AHRQ", ["patient safety", "hospital readmissions", "diagnostic errors", "primary care access"]],
  [40, "NEH", ["digital archives", "oral history", "museum collections", "endangered languages", "documentary film"]],
  [40, "DOI", ["river restoration", "wildfire recovery", "bird migration", "groundwater", "invasive species"]],
];

/** [title, kind of award, award ceiling]. */
const OTHER_PATTERNS: ReadonlyArray<readonly [string, string, number]> = [
  ["Research in {t}", "Research grant", 300_000],
  ["Early-career awards in {t}", "Career award", 120_000],
  ["Partnerships for {t}", "Cooperative agreement", 450_000],
  ["Pilot studies in {t}", "Pilot", 100_000],
  ["Centers for {t}", "Center grant", 1_200_000],
  ["Training in {t}", "Training grant", 250_000],
  ["Community programs in {t}", "Program grant", 200_000],
  ["Instruments and data for {t}", "Resource grant", 350_000],
];

const MS_DAY = 86_400_000;
const FIRST_DAY = Date.parse("2027-01-06T00:00:00Z");

/** The prototype's generator, so the same seed gives the same list. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const fillerId = (n: number) => `00000000-0000-4000-8000-0000001${String(n).padStart(5, "0")}`;

export type FixtureCatalog = {
  notices: CatalogNotice[];
  /** Notices the campus program lists as one per institution, with the internal deadline where one is known. */
  limited: Map<string, string | null>;
};

/** The forecast of the prototype's story. */
export const FIXTURE_FORECAST = { id: "00000000-0000-4000-8000-000000000190", title: "Imaging methods for islet immunity", opens: "2027-03-15" } as const;

function build(): FixtureCatalog {
  const notices: CatalogNotice[] = FIXTURE_NOTICES.map((n) => ({ id: n.id, title: n.title, number: null, bucket: "open", due: n.sponsorDate, dueNote: null, ...NAMED[n.key] }));
  const limited = new Map<string, string | null>([[FIXTURE_NOTICES.find((n) => n.key === "repair")!.id, "2026-12-29"]]);

  const random = seeded(1304);
  let count = 0;
  const add = (title: string, fields: Pick<CatalogNotice, "funder" | "ics" | "code" | "mechanism" | "ceiling" | "trial">) => {
    count += 1;
    const id = fillerId(count);
    const due = new Date(FIRST_DAY + Math.floor(random() * 345) * MS_DAY).toISOString().slice(0, 10);
    if (/Center|Research centers|Training program/.test(title) && random() < 0.25) limited.set(id, null);
    const early = /^K/.test(fields.code ?? "") || /arly-career/.test(title);
    notices.push({ id, title, number: null, bucket: "open", due, dueNote: null, loi: null, early, ...fields });
  };
  for (const [pattern, code, ceiling] of NIH_PATTERNS) {
    for (const [institute, ...topics] of NIH_TOPICS) {
      for (const topic of topics) add(pattern.replace("{t}", topic), { funder: "NIH", ics: [institute], code, mechanism: null, ceiling, trial: code === "U01" ? "required" : "unknown" });
    }
  }
  for (const [howMany, sponsor, topics] of OTHER_SPONSORS) {
    for (let i = 0; i < howMany; i++) {
      const [pattern, mechanism, ceiling] = OTHER_PATTERNS[Math.floor(i / topics.length) % OTHER_PATTERNS.length]!;
      add(pattern.replace("{t}", topics[i % topics.length]!), { funder: sponsor, ics: [], code: null, mechanism, ceiling, trial: "unknown" });
    }
  }

  notices.push({ id: FIXTURE_FORECAST.id, title: FIXTURE_FORECAST.title, funder: "NIH", ics: ["NIDDK"], number: null, code: null, mechanism: null, bucket: "forecasted", due: null, dueNote: "Dates to be announced", opens: FIXTURE_FORECAST.opens, ceiling: null, loi: null, early: false, trial: "unknown" });
  return { notices, limited };
}

const extraId = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const parent = (n: number, title: string, code: string, due: string | null): CatalogNotice => ({ id: extraId(n), title, funder: "NIH", ics: [], number: null, code, mechanism: null, bucket: "open", due, dueNote: due ? null : "Standard NIH due dates", ceiling: null, loi: null, early: false, trial: "unknown" });

/**
 * Notices the invented day shows on Today that the searchable catalog does
 * not list, so the catalog's counts stay as the other screens' tests read
 * them. Each has its own page.
 *
 *   - `short`: a sponsor date inside thirty days with nobody asked, which
 *     Today marks on the strip and raises no row for;
 *   - `forecast`: a forecast with an estimated date, listed under Dates in
 *     the Forecasted part;
 *   - `parents`: NIH parent announcements, on their standard dates. These
 *     are award types, not subjects, and their titles are the usual ones.
 *     Career development, fellowship and training awards are not among
 *     them: those are matched on eligibility.
 */
export const FIXTURE_EXTRAS = {
  short: { id: extraId(91), title: "Rapid pilots in islet autoimmunity", funder: "NIH", ics: ["NIDDK"], number: null, code: "R03", mechanism: null, bucket: "open", due: "2027-01-11", dueNote: null, ceiling: 100_000, loi: null, early: false, trial: "not_allowed" },
  forecast: { id: extraId(92), title: "A shared atlas of human islet tissue", funder: "NIH", ics: ["NIDDK"], number: null, code: "U24", mechanism: null, bucket: "forecasted", due: "2027-02-22", dueNote: null, opens: "2027-01-15", ceiling: 600_000, loi: null, early: false, trial: "not_allowed" },
  parents: [
    parent(93, "NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)", "R01", "2027-02-05"),
    parent(94, "NIH Research Project Grant (Parent R01 Clinical Trial Required)", "R01", "2027-02-05"),
    parent(95, "NIH Research Program Projects (Parent P01 Clinical Trial Optional)", "P01", "2027-02-12"),
    parent(96, "NIH Exploratory/Developmental Research Grant Program (Parent R21 Clinical Trial Not Allowed)", "R21", "2027-02-16"),
    parent(97, "NIH Small Research Grant Program (Parent R03 Clinical Trial Not Allowed)", "R03", "2027-02-16"),
    parent(98, "NIH Small Business Innovation Research Grant (Parent SBIR [R43/R44] Clinical Trial Optional)", "R43", "2027-04-08"),
    parent(99, "NIH Support for Conferences and Scientific Meetings (Parent R13 Clinical Trial Not Allowed)", "R13", null),
  ],
} as const satisfies { short: CatalogNotice; forecast: CatalogNotice; parents: readonly CatalogNotice[] };

/** Every extra notice, by id. */
export function fixtureExtra(id: string): CatalogNotice | undefined {
  return [FIXTURE_EXTRAS.short, FIXTURE_EXTRAS.forecast, ...FIXTURE_EXTRAS.parents].find((n) => n.id === id);
}

let built: FixtureCatalog | null = null;

/** The invented catalog. Built once. */
export function fixtureCatalog(): FixtureCatalog {
  return (built ??= build());
}
