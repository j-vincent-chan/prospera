/**
 * Invented stored results for looking at "What to raise" on a person's
 * profile. They add to the assessed pairs in `data.ts`: general NIH notices
 * read for a person, and notices in range that were held back.
 *
 * Nobody here is real, and no sentence is about a real person's record.
 */
import { FIXTURE_EXTRAS, fixtureExtra } from "@/lib/orbit/fixtures/catalog";
import { FIXTURE_MATCHES, FIXTURE_NOTICES, FIXTURE_PEOPLE, type FixtureNoticeKey, type FixturePersonKey } from "@/lib/orbit/fixtures/data";
import { fixtureCatalogIndex } from "@/lib/orbit/fixtures/opportunities";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import type { ReadResult } from "@/lib/orbit/people/raise";
import { raiseRecord, type GeneralAnswer, type StoredDetail } from "@/lib/orbit/people/raise-facts";
import type { StoredTier } from "@/lib/orbit/state";
import type { PersonFacts } from "@/lib/orbit/opportunity/model";
import type { Reading } from "@/lib/fit/v3/reader";

const [PARENT_R01, , PARENT_P01, PARENT_R21] = FIXTURE_EXTRAS.parents;
const noticeId = (key: FixtureNoticeKey): string => FIXTURE_NOTICES.find((n) => n.key === key)!.id;

type Extra = { person: FixturePersonKey; notice: string; tier: StoredTier; route: string; eligibility: string | null; reviewState: string; why: string | null; gap: string | null; screeningGaps: string[]; records: Array<{ id: string; title: string; meta: string; source: string }>; /** The invented papers the answer cites, by their made-up numbers (`fixturePublications`). */ pmids?: string[]; /** The answer cites the person's first invented award, or their invented trial. */ award?: true; trial?: true };

const EXTRAS: readonly Extra[] = [
  {
    person: "maya",
    notice: PARENT_R01.id,
    tier: "moderate",
    route: "Parent only",
    eligibility: "Likely eligible",
    reviewState: "Reviewed",
    why: "The record holds a run of investigator-led work on immune tolerance, which suits a research project grant on a subject of the applicant’s choosing",
    gap: "The answer cites no work from the last two years on a new question, so a new aim would need its own preliminary data",
    screeningGaps: [],
    records: [
      { id: "pub-fixture-1", title: "Regulatory T cell stability in early autoimmunity", meta: "Senior author · 2025", source: "PubMed" },
      { id: "grant-fixture-1", title: "Immune tolerance mechanisms in islet autoimmunity", meta: "Contact PI · 2022–2027", source: "NIH RePORTER" },
    ],
    pmids: ["fixture-maya-0-00", "fixture-maya-1-00"],
    award: true,
  },
  { person: "maya", notice: PARENT_R21.id, tier: "moderate", route: "Parent only", eligibility: "Likely eligible", reviewState: "Reviewed", why: "An exploratory award suits the single-cell methods the record has begun to use", gap: "No pilot result is on record for the newer methods", screeningGaps: [], records: [], pmids: ["fixture-maya-0-00", "fixture-maya-0-03"] },
  { person: "maya", notice: noticeId("pilot"), tier: "moderate", route: "Review", eligibility: "Verification needed", reviewState: "Reviewed", why: null, gap: null, screeningGaps: ["None", "The notice asks for an applicant within ten years of a first faculty appointment, and the record does not give that date"], records: [] },
  { person: "maya", notice: noticeId("rural"), tier: "moderate", route: "Hold", eligibility: "Likely ineligible", reviewState: "Reviewed", why: null, gap: null, screeningGaps: ["The notice is for organizations that deliver care in rural counties, and the record shows a laboratory program"], records: [] },
  { person: "maya", notice: FIXTURE_EXTRAS.short.id, tier: "strong", route: "Review", eligibility: "Likely eligible", reviewState: "Pending", why: null, gap: null, screeningGaps: [], records: [] },
  { person: "sana", notice: PARENT_R21.id, tier: "strong", route: "Parent only", eligibility: "Likely eligible", reviewState: "Reviewed", why: "The record’s recent methods papers suit an exploratory award on a subject of the applicant’s choosing", gap: "No award as principal investigator is on record yet", screeningGaps: [], records: [] },
  { person: "omar", notice: PARENT_R01.id, tier: "moderate", route: "Parent only", eligibility: "Likely eligible", reviewState: "Reviewed", why: "The cohort work on record suits a research project grant on a subject of the applicant’s choosing", gap: "The record shows shared programs and no research grant led alone", screeningGaps: [], records: [], pmids: ["fixture-omar-0-00"] },
  { person: "omar", notice: PARENT_P01.id, tier: "moderate", route: "Parent only", eligibility: "Likely eligible", reviewState: "Reviewed", why: "The record shows a history of leading programs with several projects", gap: null, screeningGaps: [], records: [] },
];

const personKey = (id: string): FixturePersonKey | null => FIXTURE_PEOPLE.find((p) => p.id === id)?.key ?? null;

/** A notice by id: the searchable catalog first, then the extras Today shows. */
export function fixtureRaiseNotice(id: string): CatalogNotice | undefined {
  return fixtureCatalogIndex().byId.get(id)?.notice ?? fixtureExtra(id);
}

/** Every invented stored result for one person: the assessed pairs, then the extras above. */
export function fixtureReadResults(personId: string): ReadResult[] {
  const key = personKey(personId);
  if (!key) return [];
  const open = (id: string): boolean => {
    const notice = fixtureRaiseNotice(id);
    return notice != null && notice.bucket !== "closed";
  };
  const assessed: ReadResult[] = FIXTURE_MATCHES.filter((m) => m.personId === personId).map((m) => ({ opportunityId: m.noticeId, tier: m.records.tier ?? null, route: "Pass", eligibility: "Likely eligible", reviewState: "Reviewed", open: open(m.noticeId), setAside: m.records.decision?.status === "rejected" }));
  const extras: ReadResult[] = EXTRAS.filter((e) => e.person === key).map((e) => ({ opportunityId: e.notice, tier: e.tier, route: e.route, eligibility: e.eligibility, reviewState: e.reviewState, open: open(e.notice), setAside: false }));
  return [...assessed, ...extras];
}

/** The number of a person's first invented award, and of their invented trial, as the Funding section lists them. */
function firstNumbers(key: FixturePersonKey, personId: string): { award: string[]; trial: string[] } {
  const record = fixtureResearch(personId);
  const award = record?.grants?.find((g) => g.key === `fixture-award-${key}`)?.number;
  const trial = record?.trials?.[0]?.nct;
  return { award: award ? [award] : [], trial: trial ? [trial] : [] };
}

/**
 * The invented records an assessed pair's answer cites. The invented notice
 * pages cite a person's papers by place (the first to the fourth); here each
 * place stands for the newest invented paper of the person's theme in that
 * place, so the Research section has papers that support a notice. A cited
 * award is the person's first invented award, and a cited trial their
 * invented trial, so the Funding section has the same.
 */
function assessedCites(key: FixturePersonKey, personId: string, noticeId: string): Pick<StoredDetail, "pmids" | "awards" | "trials"> {
  const cited = fixturePageFacts(noticeId, { community: null, includeLeads: true })?.people.find((p) => p.id === personId)?.cited ?? [];
  const numbers = firstNumbers(key, personId);
  const out = new Set<string>();
  for (const c of cited) {
    const place = /^fixture:\w+:paper:(\d)/.exec(c.id)?.[1];
    if (place) out.add(`fixture-${key}-${place}-00`);
  }
  return { pmids: Array.from(out), awards: cited.some((c) => /^fixture:\w+:award$/.test(c.id)) ? numbers.award : [], trials: cited.some((c) => /^fixture:\w+:trial$/.test(c.id)) ? numbers.trial : [] };
}

/** What is stored beside a person's results: the papers, awards and trials each assessed pair's answer cites, and everything beside each of the extra results. */
export function fixtureStoredDetails(personId: string): Map<string, StoredDetail> {
  const key = personKey(personId);
  if (!key) return new Map();
  const numbers = firstNumbers(key, personId);
  const assessed = FIXTURE_MATCHES.filter((m) => m.personId === personId).map((m): [string, StoredDetail] => [m.noticeId, { why: null, gap: null, screeningGaps: [], records: [], ...assessedCites(key, personId, m.noticeId) }]);
  const extras = EXTRAS.filter((e) => e.person === key).map((e): [string, StoredDetail] => [e.notice, { why: e.why, gap: e.gap, screeningGaps: e.screeningGaps, records: e.records.map(raiseRecord), pmids: e.pmids ?? [], awards: e.award ? numbers.award : [], trials: e.trial ? numbers.trial : [] }]);
  return new Map([...assessed, ...extras]);
}

/** The invented plain-English reading of Maya's answer on the general R01 notice. The other general answers have none, so both forms of the panel can be looked at. */
const GENERAL_READING: Reading = {
  answer: "{first} could apply to this notice, and it is worth a conversation. {first} has led a run of work on immune tolerance, which is what an investigator-led project grant is for.",
  summary: "The notice takes a research project on any subject the applicant chooses. {first}’s record holds the kind of continuing, independent work it is meant to pay for. What is missing is recent work on a new question.",
  reasons: [{ head: "Leads a continuing line of research", text: "{first}’s papers and a current award follow one question over several years.", record_ids: ["pub-fixture-1", "grant-fixture-1"], notice_quote: "" }],
  caveats: [{ head: "No recent work on a new question", text: "The record shows no paper from the last two years on a new question, so a new aim would need its own first results.", record_ids: [], notice_quote: "" }],
  stronger_if: "",
  stronger_grade: null,
  weaker_if: "",
  weaker_grade: null,
  ask_first: "What question would {first} want the next five years to answer?",
  next_steps: "",
};

/** One person's invented answer on a general NIH notice, as the live read gives it. */
export function fixtureGeneralAnswer(personId: string, opportunityId: string, listed: PersonFacts | null): GeneralAnswer | null {
  const who = FIXTURE_PEOPLE.find((p) => p.id === personId);
  const e = EXTRAS.find((x) => x.person === who?.key && x.notice === opportunityId && x.route === "Parent only");
  if (!who || !e) return null;
  const records = e.records.map((r) => ({ id: r.id, title: r.title, source: r.source as "PubMed" | "NIH RePORTER", href: null }));
  const account = { full: false, reason: e.why ?? "", capability: e.why ?? "", requirement: "", noticeQuote: "", bridge: "", gap: e.gap ?? "", records, findings: [], uncertainty: null, boundary: null, eligibilityReason: null, wouldChange: null, nextStep: null, counterargument: null, conclusion: null };
  return { id: who.id, name: who.name, doNotContact: false, tier: e.tier, account, reading: who.key === "maya" && e.notice === PARENT_R01.id ? GENERAL_READING : null, eligibility: { text: e.eligibility ?? "Verification needed", settled: e.eligibility === "Likely eligible" }, listed };
}
