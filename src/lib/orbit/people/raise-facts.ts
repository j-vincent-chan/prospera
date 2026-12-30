/**
 * The records behind "What to raise", turned into rows (profile spec
 * sections 5 and 6). Pure: no database, no network, no model.
 *
 *   - `generalRows`: the NIH notices that set no topic, as rows of the list.
 *   - `leftOutRows`: the notices in range that were held back, each with the
 *     one line that says why.
 *   - `raiseDetailOf`: what an opened row shows, from the notice's own page
 *     as Orbit builds it, so the two can never disagree.
 *
 * Every sentence is a stored one, or fixed words around a stored name, date
 * or count. Nothing here says that one person fills another's gap: it names
 * who else is in range and whether the two have papers together.
 */
import { shortDate, type HolidayCalendar } from "@/lib/orbit/dates";
import type { Reading } from "@/lib/fit/v3/reader";
import type { FitAccount } from "@/lib/orbit/opportunity/account";
import { citedKind, dateFact, timingOf, type CitedInput, type OpportunityPage, type PageFacts, type PersonFacts, type PersonRow, type SetAsideReason } from "@/lib/orbit/opportunity/model";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { opportunityHref, personHref } from "@/lib/orbit/paths";
import { LEFT_OUT_LISTED, RAISE_HELPERS, RAISE_INSISTS } from "@/lib/orbit/people/profile-rules";
import { leftOutLine, listMade, type LeftOut, type MadePart, type MadeView, type RaiseRecord, type RaiseRow, type ReadResult } from "@/lib/orbit/people/raise";
import type { StoredTier } from "@/lib/orbit/state";
import { orbitTier, type OrbitTier } from "@/lib/orbit/tiers";

const sentence = (s: string): string => {
  const t = s.trim();
  return /[.!?…”"]$/.test(t) ? t : `${t}.`;
};

const KIND_WORD = { paper: "Paper", award: "Award", trial: "Trial", record: "Record" } as const;

/** Pure. One cited record as the list shows it. A link is kept only when it is a full https address. */
export function raiseRecord(c: CitedInput): RaiseRecord {
  return { title: c.title.trim(), meta: c.meta?.trim() || null, kindWord: KIND_WORD[citedKind(c)], href: c.href && /^https:\/\//i.test(c.href) ? c.href : null };
}

/**
 * Pure. The records a stored answer cites, from the answer's own list of
 * ids and the titles stored beside it. A record is matched to its source by
 * the number in its stored title (a PubMed id or a trial number), never by
 * comparing titles. An id with no title on file is dropped.
 */
export function citedOf(recordIds: unknown, citations: unknown): RaiseRecord[] {
  if (!Array.isArray(recordIds) || !citations || typeof citations !== "object") return [];
  const out: RaiseRecord[] = [];
  for (const id of recordIds) {
    const title = typeof id === "string" ? (citations as Record<string, unknown>)[id] : null;
    if (typeof id !== "string" || typeof title !== "string" || !title.trim()) continue;
    const pmid = title.match(/PMID (\d+)/)?.[1];
    const trial = title.match(/NCT\d+/)?.[0];
    out.push(raiseRecord({ id, title, source: pmid ? "PubMed" : trial ? "ClinicalTrials.gov" : "NIH RePORTER", href: pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : trial ? `https://clinicaltrials.gov/study/${trial}` : null }));
  }
  return out;
}

/**
 * Pure. The PubMed numbers of the papers a stored answer cites, each once.
 * The number is read from the title stored beside the answer, which ends in
 * "PMID n" (`lib/atlas-share/fit-records.ts`). A cited award or trial has
 * none and is left out.
 */
export function citedPmids(recordIds: unknown, citations: unknown): string[] {
  if (!Array.isArray(recordIds) || !citations || typeof citations !== "object") return [];
  const out = new Set<string>();
  for (const id of recordIds) {
    const title = typeof id === "string" ? (citations as Record<string, unknown>)[id] : null;
    const pmid = typeof title === "string" ? title.match(/PMID (\d+)/)?.[1] : undefined;
    if (pmid) out.add(pmid);
  }
  return Array.from(out);
}

/** An award number as a stored title holds it: letters, digits and hyphens with no space, such as "R01DK133645". */
const AWARD_NUMBER = /^(?=.*\d)[A-Z0-9-]{6,}$/;

/**
 * Pure. The awards and trials a stored answer cites, each once: awards by
 * their NIH numbers, trials by their registry numbers. Both are read from
 * the title stored beside the answer (`lib/atlas-share/fit-records.ts`): a
 * trial's holds its NCT number, and an award's holds its numbers between
 * bars, joined by an arrow where a family has more than one. A cited paper
 * is left out. Nothing is matched by title.
 */
export function citedAwardsAndTrials(recordIds: unknown, citations: unknown): { awards: string[]; trials: string[] } {
  const awards = new Set<string>();
  const trials = new Set<string>();
  if (!Array.isArray(recordIds) || !citations || typeof citations !== "object") return { awards: [], trials: [] };
  for (const id of recordIds) {
    const title = typeof id === "string" ? (citations as Record<string, unknown>)[id] : null;
    if (typeof title !== "string" || /PMID \d+/.test(title)) continue;
    const trial = title.match(/NCT\d+/)?.[0];
    if (trial) {
      trials.add(trial);
      continue;
    }
    for (const part of title.split("|").flatMap((segment) => segment.split("→"))) {
      const number = part.trim().toUpperCase();
      if (AWARD_NUMBER.test(number)) awards.add(number);
    }
  }
  return { awards: Array.from(awards), trials: Array.from(trials) };
}

/** What is stored beside one result, read only for the rows that are listed. `pmids`, `awards` and `trials` are the records its answer cites, by PubMed number, NIH award number and trial number. */
export type StoredDetail = { why: string | null; gap: string | null; screeningGaps: string[]; records: RaiseRecord[]; pmids: string[]; awards: string[]; trials: string[] };

/** Pure. The general NIH notices as rows of the list. A notice the catalog no longer holds is left out: it is not open. */
export function generalRows(input: { results: ReadonlyArray<{ opportunityId: string; tier: StoredTier | null }>; noticeOf: (id: string) => CatalogNotice | null | undefined; details: ReadonlyMap<string, StoredDetail>; today: string; calendar: HolidayCalendar; slug: string | null }): RaiseRow[] {
  const rows: RaiseRow[] = [];
  for (const r of input.results) {
    const notice = input.noticeOf(r.opportunityId);
    if (!notice || notice.bucket === "closed") continue;
    const detail = input.details.get(r.opportunityId);
    const timing = timingOf(notice, null, input.today, input.calendar);
    const href = opportunityHref(r.opportunityId, input.slug);
    rows.push({
      opportunityId: r.opportunityId,
      title: notice.title,
      href,
      why: detail?.why?.trim() ? sentence(detail.why) : null,
      tier: orbitTier(r.tier),
      date: dateFact(notice, timing, input.today),
      short: timing.slack != null && timing.slack < 0,
      state: "new",
      stateWord: "",
      // A general notice's own page lists nobody, so the evidence is what is stored here.
      evidenceHref: href,
      write: null,
      recipientId: null,
      due: timing.control,
      working: timing.working,
      repliedOn: null,
      canWrite: false,
      code: notice.code,
      ceiling: notice.ceiling,
      label: null,
      undecided: false,
      general: true,
      gap: detail?.gap?.trim() ? sentence(detail.gap) : null,
      records: detail?.records ?? [],
    });
  }
  return rows;
}

/** Pure. The notices in range that were held back, by title, with the line that says why. At most `LEFT_OUT_LISTED`; `more` counts the rest. */
export function leftOutRows(input: { listed: ReadonlyArray<{ opportunityId: string; part: MadePart }>; noticeOf: (id: string) => CatalogNotice | null | undefined; details: ReadonlyMap<string, StoredDetail>; slug: string | null }): { rows: LeftOut[]; more: number } {
  const all: LeftOut[] = [];
  for (const l of input.listed) {
    const notice = input.noticeOf(l.opportunityId);
    if (!notice) continue;
    all.push({ opportunityId: l.opportunityId, part: l.part, title: notice.title, href: opportunityHref(l.opportunityId, input.slug), line: leftOutLine(l.part, input.details.get(l.opportunityId)?.screeningGaps ?? []) });
  }
  all.sort((a, b) => a.title.localeCompare(b.title));
  return { rows: all.slice(0, LEFT_OUT_LISTED), more: Math.max(0, input.listed.length - Math.min(all.length, LEFT_OUT_LISTED)) };
}

/** Which of the listed ids need their stored detail read: the general notices and the left-out notices that will be named. */
export function detailIds(general: readonly string[], listed: ReadonlyArray<{ opportunityId: string }>): string[] {
  return Array.from(new Set([...general, ...listed.map((l) => l.opportunityId)]));
}

export type RaiseFacts = {
  /** The general NIH notices read for the person: stored results whose route is "Parent only". */
  general: RaiseRow[];
  /** How the list was made. Null where there are no stored results to count: the section is then left out. */
  made: MadeView | null;
  /** The notices in range that were held back, by title. */
  leftOut: LeftOut[];
  /** How many more of them there are than are named. */
  leftOutMore: number;
  /** The papers each stored answer that was read cites, by notice, as PubMed numbers. The Research section's "Supports" lines are made from these. */
  cites: Map<string, string[]>;
  /** The awards and trials each of those answers cites, by notice, as NIH award numbers and trial numbers. The Funding section's "Supports" lines are made from these. */
  citedRecords: Map<string, { awards: string[]; trials: string[] }>;
};

/** Pure. The general NIH notices worth listing: in range, open, routed "Parent only", and not set aside. */
export const generalOf = (results: readonly ReadResult[]): ReadResult[] => results.filter((r) => r.route === "Parent only" && (r.tier === "strong" || r.tier === "moderate") && r.open && !r.setAside);

/** Pure. Everything "What to raise" adds to a person's page, from their stored results and what is stored beside the ones that are named. */
export function raiseFactsOf(input: { results: readonly ReadResult[]; noticeOf: (id: string) => CatalogNotice | null | undefined; details: ReadonlyMap<string, StoredDetail>; today: string; calendar: HolidayCalendar; slug: string | null }): RaiseFacts {
  const made = listMade(input.results);
  const left = leftOutRows({ listed: made.listed, noticeOf: input.noticeOf, details: input.details, slug: input.slug });
  return { general: generalRows({ results: generalOf(input.results), noticeOf: input.noticeOf, details: input.details, today: input.today, calendar: input.calendar, slug: input.slug }), made, leftOut: left.rows, leftOutMore: left.more, cites: new Map(Array.from(input.details, ([id, d]) => [id, d.pmids] as const)), citedRecords: new Map(Array.from(input.details, ([id, d]) => [id, { awards: d.awards, trials: d.trials }] as const)) };
}

// ---------------------------------------------------------------------------
// The opened row
// ---------------------------------------------------------------------------

export type RaiseHelper = { id: string; name: string; href: string; tier: OrbitTier; /** "3 papers with Maya in Atlas." Null where Atlas cannot say. */ papers: string | null };

export type RaiseDetail = {
  /** What is missing: the reading's first two caveats, else the account's, else the stored gap. */
  missing: Array<{ head: string; text: string | null }>;
  helpers: RaiseHelper[];
  /** Said when nobody else is in range. */
  noHelpers: string | null;
  /** What the notice insists on, in its own words. Empty: the part is left out. */
  insists: string[];
  insistsMore: boolean;
  records: RaiseRecord[];
  /** The date after the one the row works to, where the notice has one. */
  nextDate: string | null;
};

/** What the evidence panel shows for one person and one notice, taken from the notice's own page as Orbit builds it. */
export type MatchEvidence = { row: PersonRow; title: string; noticeUrl: string | null; reasons: SetAsideReason[] };

/** Pure. One person's evidence from a notice's page: in range, set aside or snoozed. Null when the page lists them in neither. */
export function matchEvidenceOf(page: OpportunityPage, investigatorId: string): MatchEvidence | null {
  const row = [...page.people.rows, ...page.put].find((r) => r.id === investigatorId);
  return row ? { row, title: page.title, noticeUrl: page.links.notice, reasons: page.reasons } : null;
}

/** One person's stored answer on a general NIH notice, as it was read. `listed` is their row on the notice's page, where the office put them on it in Outreach. */
export type GeneralAnswer = { id: string; name: string; doNotContact: boolean; tier: StoredTier; account: FitAccount | null; reading: Reading | null; eligibility: { text: string; settled: boolean } | null; listed: PersonFacts | null };

/**
 * Pure. A stored answer on a general NIH notice as the facts the evidence
 * panel is built from. The notice's own page recommends nobody, so its
 * facts do not hold this person's assessment, and it is put in here.
 */
export function generalPerson(a: GeneralAnswer): PersonFacts {
  const base: PersonFacts = a.listed ?? { id: a.id, name: a.name, role: null, tier: null, cannotAssess: false, label: null, why: null, gap: null, gaps: [], eligibility: null, cited: [], decision: null, recipient: null, doNotContact: a.doNotContact, flag: null, lastFundedYear: null, awardsRead: false, thread: [] };
  return { ...base, tier: a.tier, label: a.tier, why: a.account?.reason ?? null, gap: a.account?.gap ?? null, eligibility: a.eligibility, cited: (a.account?.records ?? []).map((r) => ({ id: r.id, title: r.title, source: r.source, href: r.href })), account: a.account, reading: a.reading };
}

export const NO_HELPERS = "No one else in Atlas is in range for this notice.";

const IN_RANGE: ReadonlySet<OrbitTier> = new Set<OrbitTier>(["close_fit", "worth_checking"]);

/**
 * Pure. The other people a notice's own page lists in range, in its order.
 * It is the one reading of "also in range": an opened row's "Who could help"
 * and the list under the Connections map both take it from here, so neither
 * can name someone the notice's page does not.
 */
export function othersInRange(page: Pick<OpportunityPage, "people">, personId: string): Array<{ id: string; name: string; tier: OrbitTier }> {
  return page.people.rows.filter((r) => r.id !== personId && IN_RANGE.has(r.tier)).map((r) => ({ id: r.id, name: r.name, tier: r.tier }));
}

/** Pure. Papers two people share, as it is said beside a name. Null where Atlas cannot say. */
export function papersTogetherLine(n: number | null | undefined, firstName: string): string | null {
  return n == null ? null : n === 0 ? `No papers with ${firstName} in Atlas.` : `${n} ${n === 1 ? "paper" : "papers"} with ${firstName} in Atlas.`;
}

/**
 * Pure. What an opened row shows, from the notice's page. `together` is how
 * many papers the person has with each other person Atlas holds, by
 * Prospera's ids; null where Atlas cannot say for this person at all.
 */
export function raiseDetailOf(input: { page: OpportunityPage; facts: Pick<PageFacts, "reading" | "cycles" | "notice">; personId: string; firstName: string; slug: string | null; together: ReadonlyMap<string, number> | null; today: string }): RaiseDetail {
  const { page, facts, personId, firstName } = input;
  const me = [...page.people.rows, ...page.put].find((r) => r.id === personId) ?? null;

  const reading = me?.evidence.reading?.caveats ?? [];
  const account = me?.evidence.account?.caveats ?? [];
  const missing = reading.length
    ? reading.slice(0, 2).map((c) => ({ head: sentence(c.head), text: c.text.trim() || null }))
    : account.length
      ? account.slice(0, 2).map((c) => ({ head: sentence(c), text: null }))
      : me?.gap?.trim()
        ? [{ head: sentence(me.gap), text: null }]
        : [];

  const others = othersInRange(page, personId).slice(0, RAISE_HELPERS);
  const helpers: RaiseHelper[] = others.map((r) => ({ id: r.id, name: r.name, href: personHref(r.id, input.slug), tier: r.tier, papers: papersTogetherLine(input.together?.get(r.id), firstName) }));

  const turned = facts.reading?.turnedAway ?? [];
  const insists = [...(page.rule ? [sentence(page.rule)] : []), ...turned.slice(0, RAISE_INSISTS).map(sentence)];

  const due = facts.notice.due;
  const next = due ? [...(facts.cycles ?? [])].map((c) => c.due).filter((d) => d > due).sort()[0] : undefined;

  return {
    missing,
    helpers,
    noHelpers: helpers.length ? null : NO_HELPERS,
    insists,
    insistsMore: Boolean(facts.reading?.turnedAwayMore) || turned.length > RAISE_INSISTS,
    records: (me?.evidence.cited ?? []).map((c) => ({ title: c.title, meta: c.meta, kindWord: c.kindWord, href: c.href })),
    nextDate: next ? `The date after that is ${shortDate(next, input.today)}.` : null,
  };
}
