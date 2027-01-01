/**
 * One opportunity's page in fixtures mode (Orbit plan, PR 3). Every person,
 * record, reason, date and sentence here is invented, most of it taken from
 * the Orbit prototype. No real investigator or notice belongs in this file:
 * the repository is public.
 *
 * The facts are built in the shape the live loader builds them
 * (`PageFacts`), so a fixtures page runs the same pure model a live one does.
 */
import type { Reading } from "@/lib/fit/v3/reader";
import type { FitAccount } from "@/lib/orbit/opportunity/account";
import type { AboutFacts } from "@/lib/orbit/opportunity/about";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { yearOf, type BeatEvidence } from "@/lib/outreach/beats";
import { fixtureCatalog, fixtureExtra, FIXTURE_EXTRAS, FIXTURE_FORECAST } from "@/lib/orbit/fixtures/catalog";
import { FIXTURE_COMMUNITIES, FIXTURE_MATCHES, FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TEAM, FIXTURE_TODAY, FIXTURE_VIEWER, type FixtureNoticeKey, type FixturePersonKey } from "@/lib/orbit/fixtures/data";
import { fixtureAssessed, fixtureCatalogIndex, FIXTURE_WATCHED } from "@/lib/orbit/fixtures/opportunities";
import type { CampusCheck, PublishedOverlay } from "@/lib/orbit/opportunity/campus";
import { detectInstitutionLimit } from "@/lib/orbit/opportunity/limited-detect";
import type { CitedInput, PageFacts, PersonFacts, ThreadLine } from "@/lib/orbit/opportunity/model";
import { internalRoutingDate } from "@/lib/funding-opportunities/receipt-cycles";
import { readNotice } from "@/lib/orbit/opportunity/notice-reading";
import type { ReceiptCycle } from "@/lib/funding-opportunities/receipt-cycles";
import type { MatchDecision } from "@/lib/review/decisions";

type Records = { papers: ReadonlyArray<readonly [title: string, meta: string]>; award: readonly [title: string, years: string]; lastFunded: number; trial?: readonly [title: string, role: string] };

/** What is on record for each invented person. */
const RECORDS: Record<FixturePersonKey, Records> = {
  maya: {
    papers: [["Regulatory T cells preserve tolerance in pancreatic islets", "Last author · 2026"], ["Single-cell profiles of autoreactive T cells in type 1 diabetes", "First author · 2025"], ["Immune signals that protect beta cells from stress", "Last author · 2024"], ["Resident memory T cells at the islet boundary", "Co-author · 2023"]],
    award: ["Regulatory T cells and beta cell survival", "2023 to 2027"],
    lastFunded: 2027,
    trial: ["Immune monitoring after islet transplantation", "Sub-investigator"],
  },
  eli: {
    papers: [["Cellular routes to repair in the injured islet", "First author · 2026"], ["Stress responses in surviving beta cells", "Last author · 2025"], ["A tolerance checkpoint in islet repair", "Last author · 2024"], ["Autoimmune injury and tissue memory", "Co-author · 2023"]],
    award: ["Beta cell repair after immune injury", "2021 to 2026"],
    lastFunded: 2026,
  },
  sana: {
    papers: [["Tissue niches that sustain resident T cells", "First author · 2026"], ["Memory T cell states after injury", "Last author · 2025"], ["Imaging the geography of inflammation", "First author · 2024"], ["Local repair and immune tolerance", "Co-author · 2023"]],
    award: ["Cellular memory in inflamed tissue", "2024 to 2028"],
    lastFunded: 2028,
  },
  omar: {
    papers: [["Autoantibodies before childhood diabetes onset", "Last author · 2026"], ["Risk scores across pediatric cohorts", "Last author · 2025"], ["Ten years of follow-up in childhood diabetes", "First author · 2024"], ["Preventing metabolic decline in youth", "Co-author · 2023"]],
    award: ["Tracking metabolic risk in children", "2022 to 2026"],
    lastFunded: 2026,
    trial: ["Follow-up care for children at risk of diabetes", "Sub-investigator"],
  },
  ines: {
    papers: [["Safety of engineered cells in refractory autoimmunity", "Last author · 2026"], ["Restoring tolerance in relapsing disease", "Last author · 2025"], ["Dose selection in early-phase immune therapy", "First author · 2024"], ["Biomarkers in pediatric diabetes follow-up", "Co-author · 2023"]],
    award: ["Engineered cells for immune tolerance", "2023 to 2028"],
    lastFunded: 2028,
    trial: ["Dose escalation of regulatory T cells", "Principal investigator"],
  },
  theo: {
    papers: [["Beta cell stress during autoimmune attack", "First author · 2026"], ["A spatial atlas of the inflamed islet", "Last author · 2025"], ["Single-cell perturbations in type 1 diabetes", "First author · 2024"], ["Repair after local tissue injury", "Co-author · 2023"]],
    award: ["Spatial signals of beta cell stress", "2025 to 2027"],
    lastFunded: 2027,
  },
};

/** The same records, for the person's own page. */
export const FIXTURE_RECORDS: Readonly<Record<FixturePersonKey, Records>> = RECORDS;

/** The assessment's reason for each pair in range, and the records it cites: 0 to 3 are the person's papers, g the award, t the trial. */
const WHY: Partial<Record<FixtureNoticeKey, Partial<Record<FixturePersonKey, readonly [reason: string, cites: string]>>>> = {
  tolerance: {
    maya: ["Her single-cell studies show how regulatory T cells protect pancreatic islets, the central question here.", "01g"],
    theo: ["His single-cell experiments track beta cell survival during autoimmune attack.", "02"],
    eli: ["His experiments connect immune checkpoints to the recovery of injured islets.", "2g"],
    sana: ["Her studies explain local immune tolerance, although they focus on tissues outside the pancreas.", "3"],
  },
  repair: {
    maya: ["Her work on stress signals in beta cells suggests a mechanism for repair after immune injury.", "2g"],
    eli: ["His perturbation experiments test how damaged islets recover after an immune attack.", "0g"],
    theo: ["His studies of beta cell stress provide a way to test which cells survive injury.", "03"],
  },
  memory: {
    maya: ["Her study of resident memory T cells in islets provides a starting point for the single-cell comparison.", "3"],
    sana: ["Her single-cell work tracks the persistence of memory T cells after injury.", "10"],
    theo: ["His imaging and cell assays could reveal how tissue injury shapes local immunity.", "3"],
    eli: ["His models address immune injury, with less work on single-cell assays.", "3"],
  },
  cohort: {
    omar: ["His pediatric cohorts track the biomarkers this study would test.", "012"],
    ines: ["Her follow-up studies include children with diabetes, but most of her experience is in intervention trials.", "3"],
  },
  early: {
    sana: ["Her lab maps early immune changes in inflamed tissues using single-cell assays.", "02"],
    theo: ["His tissue injury studies show how early stress changes the local cell population.", "3"],
  },
  spatial: {
    theo: ["His spatial imaging maps inflamed islets and shows where beta cells are under stress.", "1"],
    sana: ["Her spatial methods map inflammation. Her current models focus on tissue immunity rather than beta cell damage.", "2"],
    maya: ["Her islet studies identify the immune cells this project would map.", "3"],
    eli: ["His beta cell experiments identify the stress signals this project would map.", "1"],
  },
  therapy: {
    ines: ["Her early-phase trial establishes experience with dose escalation and safety monitoring.", "t"],
    omar: ["His cohorts provide follow-up expertise, but the lead role calls for trial experience.", "2"],
  },
};

/** The main gap each assessment names. One sentence for the notice, unless a person has their own. */
const GAP: Partial<Record<FixtureNoticeKey, string>> = {
  tolerance: "Clinical trials are excluded, so the proposal has to stay on mechanisms.",
  repair: "The record shows the methods, and less work on repair itself.",
  memory: "The lead applicant must be a current society member, and membership is not on file.",
  cohort: "The study must be observational, and a clinician must lead.",
  early: "Only early-stage investigators may lead.",
  spatial: "The concept note has to name the imaging platform.",
  therapy: "The lead role calls for early-phase trial experience.",
};

const OWN_GAP: Record<string, string> = {
  "tolerance~sana": "Her work is on tissues outside the pancreas.",
  "spatial~maya": "Spatial imaging is required, and nothing in the record shows it.",
  "spatial~eli": "Spatial imaging is required, and nothing in the record shows it.",
  "therapy~omar": "No early-phase trial is on record.",
};

/** Pairs whose eligibility the assessment could not settle. */
const UNSETTLED: Record<string, string> = {
  "tolerance~eli": "an independent appointment is required, and none is on file",
  "memory~maya": "society membership is not on file",
  "memory~theo": "society membership is not on file",
};

/**
 * Invented Fit-v3 answers, so the evidence panel's four-part account can be
 * looked at without a database: one fuller answer with separate findings, and
 * one first pass. The other pairs have none and show the reason and its
 * records. The records named are the same invented ones `RECORDS` holds.
 */
function accountFor(pair: string, person: FixturePersonKey, why: readonly [string, string] | undefined, gap: string | null): FitAccount | null {
  if (!why) return null;
  const cite = (keys: string) => citedFor(person, keys).map((c) => ({ id: c.id, title: c.title, source: (c.source === "Award" ? "NIH RePORTER" : c.source === "Trial" ? "ClinicalTrials.gov" : "PubMed") as "NIH RePORTER" | "ClinicalTrials.gov" | "PubMed", href: null }));
  const base = { reason: why[0], capability: "", requirement: "", noticeQuote: "", bridge: "", gap: gap ?? "", records: cite(why[1]), findings: [], uncertainty: null, boundary: null, eligibilityReason: null, wouldChange: null, nextStep: null, counterargument: null, conclusion: null };
  if (pair === "tolerance~maya")
    return {
      ...base,
      full: true,
      capability: "Single-cell studies of regulatory T cells in pancreatic islets.",
      requirement: "Mechanistic studies of how immune tolerance protects islets.",
      noticeQuote: "explain how immune tolerance protects pancreatic islets",
      bridge: "Her single-cell methods are the ones the notice names, applied to the tissue it names.",
      findings: [
        { finding: "Her lab already profiles regulatory T cells inside islets one cell at a time, which is the method and the tissue the notice asks for", noticeQuote: "Use cell experiments or single-cell assays", records: cite("0") },
        { finding: "A current award funds her work on how those cells hold back autoimmune attack, so the question is one she is already paid to study", noticeQuote: "explain how immune tolerance protects pancreatic islets", records: cite("1g") },
      ],
      uncertainty: "Her published work is in mouse models. The record does not show human islet tissue.",
      boundary: "The fit holds for a mechanistic proposal. It would not hold for one built around a trial.",
      wouldChange: "A proposal that adds human islet samples through a clinical collaborator would make this stronger still.",
      nextStep: "Ask whether she has access to human tissue, and who she would name as a clinical partner.",
    };
  if (pair === "tolerance~theo")
    return {
      ...base,
      full: false,
      capability: "Single-cell experiments that track beta cell survival during autoimmune attack.",
      requirement: "The notice asks for cell experiments or single-cell assays on islet protection.",
      noticeQuote: "Use cell experiments or single-cell assays",
      bridge: "His assays measure the outcome the notice cares about, which is whether islet cells survive.",
    };
  return null;
}

/**
 * Invented readings of the two invented answers above, so the panel's
 * plain-English layout can be looked at without a database: one from the
 * fuller answer, with what the fit depends on and what to ask, and one from
 * a first pass, which has neither. The person is `{first}` in a reading, as
 * in a stored one.
 */
function readingFor(pair: string, person: FixturePersonKey): Reading | null {
  const id = (key: string) => citedFor(person, key).map((c) => c.id);
  if (pair === "tolerance~maya")
    return {
      answer: "{first} is a strong candidate and worth contacting. {first}’s lab already studies how regulatory T cells protect pancreatic islets, with the single-cell methods the notice names.",
      summary: "The notice asks for studies that explain how immune tolerance protects islets. {first} profiles regulatory T cells inside islets one cell at a time, and a current award funds work on how those cells hold back autoimmune attack. The one open point is that the published work is in mice.",
      reasons: [
        { head: "Uses the method and the tissue the notice names", text: "The notice asks for cell experiments or single-cell assays. {first}’s lab already profiles regulatory T cells inside islets one cell at a time.", record_ids: id("0"), notice_quote: "Use cell experiments or single-cell assays" },
        { head: "Already funded to study this question", text: "A current award funds {first}’s work on how regulatory T cells hold back autoimmune attack. The notice’s question is one {first} is already paid to study.", record_ids: id("1g"), notice_quote: "explain how immune tolerance protects pancreatic islets" },
      ],
      caveats: [
        { head: "The published work is in mice", text: "{first}’s published work is in mouse models. The record does not show human islet tissue.", record_ids: [], notice_quote: "" },
        { head: "The fit is for a mechanistic proposal", text: "The fit holds for a proposal about mechanisms. It would not hold for one built around a trial.", record_ids: [], notice_quote: "" },
      ],
      stronger_if: "The proposal adds human islet samples through a clinical collaborator",
      stronger_grade: null,
      weaker_if: "",
      weaker_grade: null,
      ask_first: "Does {first} have access to human tissue? Who would {first} name as a clinical partner?",
      next_steps: "",
    };
  if (pair === "tolerance~theo")
    return {
      answer: "{first} is a strong fit for this notice on the science. {first}’s single-cell experiments measure whether islet cells survive an autoimmune attack, which is the outcome the notice cares about.",
      summary: "The notice asks for cell experiments or single-cell assays on how islets are protected. {first} runs single-cell experiments that track beta cell survival during autoimmune attack.",
      reasons: [{ head: "Measures what the notice cares about", text: "The notice asks for cell experiments or single-cell assays. {first}’s assays track whether beta cells survive an autoimmune attack.", record_ids: id("0"), notice_quote: "Use cell experiments or single-cell assays" }],
      caveats: [{ head: "Trials are excluded", text: "The notice does not take clinical trials, so the proposal has to stay on mechanisms.", record_ids: [], notice_quote: "" }],
      stronger_if: "",
      stronger_grade: null,
      weaker_if: "",
      weaker_grade: null,
      ask_first: "",
      next_steps: "",
    };
  return null;
}

/** What in the record brought a person up for a notice they were then ruled out for. */
const CONSIDERED: Partial<Record<FixtureNoticeKey, string>> = {
  tolerance: "Published work on autoimmune disease, which is the notice’s subject.",
  repair: "Published work on pancreatic islets.",
  early: "Recent papers on early immune changes in tissue.",
};

/** The notice's further stored fields, for "About this opportunity". */
const ABOUT: Partial<Record<FixtureNoticeKey, AboutFacts>> = {
  tolerance: { postedDate: "2026-10-06", openDate: "2026-11-16", earliestStart: "2027-12-01", expirationDate: "2029-01-08", applicantTypes: "Public and private institutions of higher education, nonprofits, hospitals", awardFloor: null, expectedAwards: 6, clinicalTrialNote: "Mechanistic studies only" },
  cohort: { postedDate: "2026-09-14", expirationDate: "2028-05-08", applicantTypes: "public_and_state_institutions_of_higher_education, private_institutions_of_higher_education, nonprofits_non_higher_education_with_501c3, small_businesses, other" },
  early: { postedDate: "2026-11-02", applicantTypes: "Institutions of higher education, nonprofits", expectedAwards: 10 },
};

/** Why a stored Poor grade was given. */
const POOR: Partial<Record<FixtureNoticeKey, string>> = {
  tolerance: "The research approach differs from what the notice asks for.",
  repair: "The record has too little overlap with the topic.",
  memory: "The record has too little overlap with the topic.",
  cohort: "The study design the notice requires is not in the record.",
  early: "Early-stage investigators only, and an earlier R01-equivalent award is on record.",
  spatial: "The study design the notice requires is not in the record.",
  therapy: "The lead role calls for a clinician with trial experience, which the record does not show.",
  pilot: "The record has too little overlap with the topic.",
};

/** What was said so far, by pair. Subjects only, as the Outreach board lists them. */
const THREADS: Record<string, ThreadLine[]> = {
  "tolerance~maya": [{ when: "2026-12-17T17:00:00Z", kind: "sent", head: "Dec 17 · you sent", body: "An R01 on immune tolerance in type 1 diabetes" }],
  "cohort~omar": [{ when: "2026-12-10T17:00:00Z", kind: "sent", head: "Dec 10 · you sent", body: "An R01 on predicting diabetes onset in children" }],
  "early~sana": [
    { when: "2026-12-15T17:00:00Z", kind: "sent", head: "Dec 15 · you sent", body: "An R21 for new investigators in autoimmunity" },
    { when: "2026-12-19T17:00:00Z", kind: "reply", head: "Dec 19 · Sana replied interested", body: "Yes, this is close to what the lab is doing. Can we talk in January?" },
  ],
  "spatial~theo": [
    { when: "2026-12-14T17:00:00Z", kind: "sent", head: "Dec 14 · you sent", body: "A pilot on spatial maps of inflamed tissue" },
    { when: "2026-12-20T17:00:00Z", kind: "reply", head: "Dec 20 · Theo replied maybe", body: "Does the concept note need preliminary imaging data, or is naming the platform enough?" },
  ],
};

/** Notice text that exists only to give the limited-submission detector something to read. */
const SECTIONS: Partial<Record<FixtureNoticeKey, unknown>> = {
  spatial: [
    { part: 1, section: "overview", heading: "Purpose", text: "The fund supports pilot projects that map cell neighborhoods in damaged tissue." },
    { part: 2, section: "III", heading: "Who may apply", text: "Academic research groups may apply.\nEach institution may submit one concept note." },
  ],
  tolerance: [
    { part: 2, section: "I", heading: "Tolerance inside the islet", text: "Studies should explain how immune cells are held back inside the islet, and what lets that control fail." },
    { part: 2, section: "I", heading: "Tools that read single cells", text: "Applications may adapt a single-cell method to small tissue samples when the method answers the question above." },
    { part: 2, section: "I", heading: "Applications Not Responsive to This Notice", text: "The following types of applications are not responsive to this notice and will not be reviewed:\n- Studies that propose a clinical trial\n- Studies of type 2 diabetes with no autoimmune question\n- Descriptive surveys with no test of mechanism" },
    { part: 2, section: "II", heading: "Award Budget", text: "Budgets are limited to $500,000 in direct costs per year." },
    { part: 2, section: "II", heading: "Award Project Period", text: "The maximum project period is 5 years." },
    { part: 2, section: "III.1", heading: "Eligible Individuals (Program Director/Principal Investigator)", text: "Any individual(s) with the skills, knowledge, and resources necessary to carry out the proposed research is invited to work with their organization to develop an application." },
    { part: 2, section: "III.3", heading: "Number of Applications", text: "Applicant organizations may submit more than one application, provided that each application is scientifically distinct." },
  ],
  cohort: [
    { part: 2, section: "II", heading: "Award Budget", text: "Budgets are limited to $400,000 in direct costs per year." },
    { part: 2, section: "II", heading: "Award Project Period", text: "The maximum project period is 4 years." },
    { part: 2, section: "III.1", heading: "Eligible Individuals (Program Director/Principal Investigator)", text: "Any individual(s) with the skills, knowledge, and resources necessary to carry out the proposed research is invited to work with their organization to develop an application. Foreign components are not allowed." },
  ],
};

/** The rounds the invented NIH notices are received in. */
const CYCLES: Partial<Record<FixtureNoticeKey, ReceiptCycle[]>> = {
  tolerance: [
    { due: "2027-02-16", kind: "new", review: "July 2027", council: "October 2027", start: "December 2027" },
    { due: "2027-03-16", kind: "renewal", review: "July 2027", council: "October 2027", start: "December 2027" },
    { due: "2027-06-16", kind: "new", review: "November 2027", council: "January 2028", start: "April 2028" },
  ],
  cohort: [
    { due: "2027-01-27", kind: "new", review: "June 2027", council: "September 2027", start: "November 2027" },
    { due: "2027-02-26", kind: "renewal", review: "June 2027", council: "September 2027", start: "November 2027" },
    { due: "2027-05-27", kind: "new", review: "October 2027", council: "January 2028", start: "March 2028" },
    { due: "2027-06-28", kind: "renewal", review: "October 2027", council: "January 2028", start: "March 2028" },
    { due: "2027-09-27", kind: "new", review: "February 2028", council: "May 2028", start: "July 2028" },
  ],
};

const SUMMARY: Partial<Record<FixtureNoticeKey, string>> = {
  tolerance: "Use cell experiments or single-cell assays to explain how immune tolerance protects pancreatic islets.",
  repair: "Use perturbation experiments to identify a repair mechanism in pancreatic beta cells.",
  memory: "Use single-cell assays to compare tissue-resident immune populations over time.",
  cohort: "Follow children prospectively and evaluate predictors of diabetes onset.",
  early: "Use laboratory or single-cell work to investigate early immune changes in a tissue.",
  spatial: "Map cell neighborhoods in damaged tissue by spatial imaging.",
  therapy: "Propose a dose-escalation trial with prespecified safety endpoints.",
  pilot: "Test one mechanism of beta cell survival using laboratory experiments.",
  rural: "Test a care delivery model in rural clinics.",
};

const PERSON = new Map(FIXTURE_PEOPLE.map((p) => [p.key, p]));

/** Who is in range for the notices only Today's invented day lists (`FIXTURE_EXTRAS`). */
const EXTRA_PEOPLE: Record<string, ReadonlyArray<readonly [FixturePersonKey, "strong" | "moderate", string]>> = {
  [FIXTURE_EXTRAS.short.id]: [["theo", "strong", "His single-cell experiments on beta cell survival are the kind of small, fast study this pilot funds."]],
  [FIXTURE_EXTRAS.forecast.id]: [
    ["sana", "strong", "Her tissue studies of local immune tolerance would supply the atlas with samples it asks for."],
    ["eli", "moderate", "His islet injury experiments fit the resource, although he has not run a shared resource before."],
  ],
};
/** Early looks at the story's forecast, which nobody has been assessed against: two people flagged, of five looked at. */
const EARLY_LOOKS: ReadonlyArray<readonly [FixturePersonKey, "Strong" | "Moderate", string]> = [
  ["sana", "Strong", "Images local immune tolerance in human tissue; imaging inside living islets is not on record."],
  ["maya", "Moderate", "Studies immune tolerance in type 1 diabetes with cell assays; has not published an imaging method."],
];
const NOTICE_KEY = new Map(FIXTURE_NOTICES.map((n) => [n.id, n.key]));
const recipientId = (notice: FixtureNoticeKey, person: FixturePersonKey) => `00000000-0000-4000-8000-0000006${String(FIXTURE_NOTICES.findIndex((n) => n.key === notice)).padStart(2, "0")}${String(FIXTURE_PEOPLE.findIndex((p) => p.key === person)).padStart(3, "0")}`;

function citedFor(person: FixturePersonKey, keys: string): CitedInput[] {
  const r = RECORDS[person];
  return Array.from(keys).flatMap((k, i): CitedInput[] => {
    if (k === "g") return [{ id: `fixture:${person}:award`, title: r.award[0], meta: r.award[1], source: "Award", href: null }];
    if (k === "t") return r.trial ? [{ id: `fixture:${person}:trial`, title: r.trial[0], meta: r.trial[1], source: "Trial", href: null }] : [];
    const paper = r.papers[Number(k)];
    return paper ? [{ id: `fixture:${person}:paper:${k}:${i}`, title: paper[0], meta: paper[1], source: "Publication", href: null }] : [];
  });
}

/** The first cited record, in the shape the classic draft writes its "why you" line from. */
function leadFor(person: FixturePersonKey, keys: string): BeatEvidence | null {
  const r = RECORDS[person];
  const k = Array.from(keys)[0];
  if (k == null) return null;
  if (k === "g") return { kind: "grant", title: r.award[0], meta: r.award[1], year: yearOf(r.award[1]) };
  if (k === "t") return r.trial ? { kind: "trial", title: r.trial[0], meta: r.trial[1], year: null } : null;
  const paper = r.papers[Number(k)];
  return paper ? { kind: "publication", title: paper[0], meta: paper[1], year: yearOf(paper[1]) } : null;
}

/** The campus process for the invented notices that have one. */
function campusFor(key: FixtureNoticeKey | null, id: string): { overlay: PublishedOverlay | null; check: CampusCheck | null } {
  // The discovery award: campus lists it as one per institution, and the program has given its deadline.
  if (key === "repair") return { overlay: { internalDue: null, cap: 1, listUrl: null }, check: { state: "known", reportedDue: "2026-12-29", note: null, updatedBy: FIXTURE_VIEWER.id, updatedByName: FIXTURE_VIEWER.name, updatedAt: "2026-12-16T18:00:00Z" } };
  // The other limited notices in the invented catalog: listed by campus, and nobody has asked yet.
  if (fixtureCatalog().limited.has(id)) return { overlay: { internalDue: fixtureCatalog().limited.get(id) ?? null, cap: 1, listUrl: null }, check: null };
  return { overlay: null, check: null };
}

/** The facts for one invented opportunity, or null for an id the invented catalog does not hold. */
export function fixturePageFacts(id: string, opts: { community: string | null; includeLeads: boolean }): PageFacts | null {
  const notice: CatalogNotice | undefined = fixtureCatalogIndex().byId.get(id)?.notice ?? fixtureExtra(id);
  if (!notice) return null;
  const key = NOTICE_KEY.get(id) ?? null;
  const today = FIXTURE_TODAY;
  const community = FIXTURE_COMMUNITIES.find((c) => c.slug === opts.community) ?? null;

  const people: PersonFacts[] = [];
  const ruledOut: Array<{ id: string; name: string; reason: string; considered: string | null }> = [];
  for (const m of key ? FIXTURE_MATCHES.filter((x) => x.noticeKey === key) : []) {
    const who = PERSON.get(m.personKey)!;
    const tier = m.records.tier;
    if (tier === "poor") {
      ruledOut.push({ id: who.id, name: who.name, reason: POOR[m.noticeKey] ?? "The record does not support it.", considered: CONSIDERED[m.noticeKey] ?? null });
      continue;
    }
    if (!tier || (tier === "exploratory" && !opts.includeLeads)) continue;
    const pair = `${m.noticeKey}~${m.personKey}`;
    const why = WHY[m.noticeKey]?.[m.personKey];
    const unsettled = UNSETTLED[pair];
    const d = m.records.decision;
    const decision: MatchDecision | null = d ? { opportunityId: id, investigatorId: who.id, status: d.status, reason: d.reason, scope: "pair", auto: false, resurfaceOn: d.resurfaceOn ?? null, verdictLabel: tier, decidedBy: FIXTURE_VIEWER.id, decidedAt: "2026-12-15T17:00:00Z" } : null;
    people.push({
      id: who.id,
      name: who.name,
      role: who.role,
      tier,
      cannotAssess: false,
      label: tier,
      why: why?.[0] ?? null,
      gap: OWN_GAP[pair] ?? GAP[m.noticeKey] ?? null,
      gaps: [],
      eligibility: unsettled ? { text: unsettled, settled: false } : { text: "Eligible", settled: true },
      cited: why ? citedFor(m.personKey, why[1]) : [],
      account: accountFor(pair, m.personKey, why, OWN_GAP[pair] ?? GAP[m.noticeKey] ?? null),
      reading: readingFor(pair, m.personKey),
      lead: why ? leadFor(m.personKey, why[1]) : null,
      decision,
      recipient: m.records.recipient ? { ...m.records.recipient, id: recipientId(m.noticeKey, m.personKey), contactedAt: m.contactedAt, repliedAt: m.repliedAt } : null,
      doNotContact: false,
      flag: null,
      lastFundedYear: RECORDS[m.personKey].lastFunded,
      awardsRead: true,
      thread: THREADS[pair] ?? [],
    });
  }
  // The notices only Today's invented day lists: people in range whom nobody has written to.
  for (const [personKey, tier, why] of EXTRA_PEOPLE[id] ?? []) {
    const who = PERSON.get(personKey)!;
    people.push({ id: who.id, name: who.name, role: who.role, tier, cannotAssess: false, label: tier, why, gap: null, gaps: [], eligibility: { text: "Eligible", settled: true }, cited: [], account: null, lead: null, decision: null, recipient: null, doNotContact: false, flag: null, lastFundedYear: RECORDS[personKey].lastFunded, awardsRead: true, thread: [] });
  }

  // Best first, as the live loader returns them.
  const rank = { strong: 0, moderate: 1, exploratory: 2, poor: 3 } as const;
  people.sort((a, b) => rank[a.tier ?? "poor"] - rank[b.tier ?? "poor"]);

  // Someone the office wrote to by hand, whom Prospera never read against the notice.
  if (key === "rural") {
    const omar = PERSON.get("omar")!;
    people.push({ id: omar.id, name: omar.name, role: omar.role, tier: null, cannotAssess: false, label: null, why: null, gap: null, gaps: [], eligibility: null, cited: [], decision: null, recipient: { id: recipientId("rural", "omar"), status: "contacted", removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null, contactedAt: "2026-12-18", repliedAt: null }, doNotContact: false, flag: null, lastFundedYear: RECORDS.omar.lastFunded, awardsRead: true, thread: [{ when: "2026-12-18T17:00:00Z", kind: "sent", head: "Dec 18 · you sent", body: "A program grant on rural diabetes care" }] });
  }

  const assessed = Boolean(key) ? key !== "rural" : id in EXTRA_PEOPLE || fixtureAssessed([id]).has(id);
  const matching: PageFacts["matching"] = notice.bucket === "closed" ? "closed" : notice.bucket === "forecasted" && !(id in EXTRA_PEOPLE) ? "unassessed" : assessed ? "ready" : "unassessed";
  const campus = campusFor(key, id);
  const ines = PERSON.get("ines")!;

  return {
    today,
    calendar: "ucsf",
    notice,
    summary: (key && SUMMARY[key]) || null,
    about: (key && ABOUT[key]) || null,
    reading: readNotice(key ? SECTIONS[key] : null),
    cycles: (key && CYCLES[key]) || [],
    standing: false,
    teamAward: /^(P|U)\d/.test(notice.code ?? "") && /center/i.test(notice.title),
    targeted: Boolean(key) && notice.funder === "NIH",
    routing: notice.due && notice.bucket === "open" ? internalRoutingDate(notice.due, { days: 5, dayType: "business", holidayCalendar: "ucsf" }) : null,
    links: { notice: null, classic: null },
    watched: FIXTURE_WATCHED.has(id),
    matching,
    canDecide: matching === "ready",
    people,
    ruledOut,
    ruledOutMore: false,
    askedThemselves: key === "memory" ? [{ id: ines.id, name: ines.name, on: "2026-12-18", note: "Could the trial cohort count toward this?" }] : [],
    overlay: campus.overlay,
    check: campus.check,
    finding: detectInstitutionLimit({ sections: key ? (SECTIONS[key] ?? null) : null, summary: (key && SUMMARY[key]) || null }),
    viewer: { id: FIXTURE_VIEWER.id, name: FIXTURE_VIEWER.name },
    office: FIXTURE_TEAM.name,
    outreachLinks: false,
    itemId: null,
    community: community ? { label: community.label, members: new Set(FIXTURE_PEOPLE.filter((p) => p.communities.includes(community.slug)).map((p) => p.id)) } : null,
    early:
      id === FIXTURE_FORECAST.id
        ? { looks: EARLY_LOOKS.map(([personKey, grade, why]) => ({ id: PERSON.get(personKey)!.id, name: PERSON.get(personKey)!.name, role: PERSON.get(personKey)!.role, grade, why })), looked: 5, on: "2026-12-18", revised: false }
        : null,
  };
}
