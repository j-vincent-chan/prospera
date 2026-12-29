/**
 * The catalog as Orbit's Opportunities reads it: one slim record for each
 * notice, small enough that the whole catalog can be cached and searched in
 * memory (plan, PR 2). Pure: a stored row in, a record out.
 *
 * The record holds only what the list shows and what the search filters on.
 * It has no announcement text, so a topic is matched against the title, the
 * sponsor, the institute, the mechanism and the notice number, and not
 * against the body of the notice.
 *
 * Dates follow the rules the classic screens already use (`dueDisplay`): an
 * NIH notice with no dates from the Guide has an expiration, not a receipt
 * date, and is shown as having no sponsor date yet.
 *
 * A notice carries three separate facts (`source-status.ts`): what the
 * sponsor's listing says (`source`), whether someone could apply now
 * (`standing`, with `reason` when not), and, apart from both, whether it has
 * been assessed. `bucket` is the older single word, kept for the screens that
 * only ask "can this be worked on now": it is "open" only for a notice that
 * is actionable.
 */
import { normalizeAgencyDisplayName } from "@/lib/funding-opportunities/agency-display";
import type { FundingListRowBucket } from "@/lib/funding-opportunities/funding-list-row-scope";
import { cycleFactsFromRow, dueDisplay, isNihNotice } from "@/lib/funding-opportunities/receipt-cycles";
import { isInactiveStatusWord, noticeStanding, standingOf, type Actionability, type SourceStatus, type Standing } from "@/lib/funding-opportunities/source-status";

export { listedOpen, noticeStanding } from "@/lib/funding-opportunities/source-status";
import { shortDate } from "@/lib/orbit/dates";
import type { SearchFacets, SearchFilter } from "@/lib/orbit/search/parse";
import type { AnnouncementScope } from "@/lib/funding-opportunities/announcement-scope";
import { searchText, vocabularyOf } from "@/lib/orbit/search/topic";

/**
 * Where notices are read from: the catalog view, which adds what the server
 * worked out about each notice's window (`availability`, `current_due`,
 * `window_reason`). The classic list reads the same view, so both
 * interfaces agree on what is open.
 */
export const CATALOG_SOURCE = "funding_catalog";

/** The columns the slim read asks for. No description, no guide sections; from the raw payload, only the day a forecast is expected to open. */
export const CATALOG_COLUMNS =
  "id, title, agency, agency_code, opportunity_number, activity_code, activity_title, funding_instrument, nih_ic_tokens, close_date, next_due, receipt_cycles, cycles_source, standard_dates_apply, expiration_date, status, forecasted, availability, current_due, window_reason, award_ceiling, loi_due, clinical_trial_mode, rd_investigator_tags, announcement_scope, opens:raw_payload_json->summary->>forecasted_post_date";

export type CatalogRow = {
  id: string;
  title: string;
  agency: string | null;
  agency_code: string | null;
  opportunity_number: string | null;
  activity_code: string | null;
  activity_title?: string | null;
  funding_instrument: string | null;
  nih_ic_tokens: string[] | null;
  close_date: string | null;
  next_due: string | null;
  receipt_cycles?: unknown;
  cycles_source?: string | null;
  standard_dates_apply?: boolean | null;
  expiration_date?: string | null;
  status: string | null;
  forecasted: boolean | null;
  /** The server's reading of the notice's window. "review" means its dates need a person to check them. Absent on a row that did not come from the catalog view. */
  availability?: "open" | "forecasted" | "review" | "closed" | null;
  /** The next date the server holds the notice open for. Null for a rolling notice. */
  current_due?: string | null;
  window_reason?: string | null;
  award_ceiling: number | string | null;
  loi_due: string | null;
  /** A forecast's expected opening day, read out of the raw payload by the select itself. */
  opens?: string | null;
  clinical_trial_mode?: string | null;
  rd_investigator_tags?: string[] | null;
  /** What the notice asks for, as stored. Null on a notice not yet classified; absent on a row read before the column existed. */
  announcement_scope?: AnnouncementScope | null;
};

export type CatalogNotice = {
  id: string;
  title: string;
  /** The sponsor as Orbit names it: "NIH", "NSF", "DoD", or the agency's name where it has no short one. */
  funder: string;
  /** NIH institutes on the notice. */
  ics: string[];
  number: string | null;
  /** The activity code, as stored: "R01". */
  code: string | null;
  /** What kind of award it is in words, where the notice says: "Research Project Grant", "Cooperative agreement". */
  mechanism: string | null;
  bucket: FundingListRowBucket;
  /** What the sponsor's listing says: open, forecast, or no longer current. Absent on a hand-built record, where `bucket` stands in. */
  source?: SourceStatus;
  /** Whether someone could apply now, as Prospera reads the dates. A notice the sponsor lists as open can still need its dates checked, or have no date ahead. */
  standing?: Actionability;
  /** Why it is not actionable or needs checking, as a sentence without a full stop. */
  reason?: string | null;
  /** The next date the sponsor receives applications, when one is published and still ahead. */
  due: string | null;
  /** What stands in for a date when there is none ahead: "Due dates not yet published", "Closed Sep 3". */
  dueNote: string | null;
  /** True where the sponsor takes applications at any time, so there is no deadline. `due` is then null. */
  rolling?: boolean;
  /** A forecast's expected opening day, where the sponsor gives one. */
  opens?: string | null;
  /** The notice's award ceiling. The catalog does not say whether it is for a year or for the whole award. */
  ceiling: number | null;
  /** A letter-of-intent date on the notice. */
  loi: string | null;
  /** Tagged for early-stage or new investigators. */
  early: boolean;
  trial: "required" | "allowed" | "not_allowed" | "unknown";
  /** A foundation or society. The federal feed has none, so this is true only for curated records and for fixtures. */
  foundation?: boolean;
  /** What the notice asks for, as stored: a parent announcement, targeted, and so on. Null when not yet classified; absent on a record that carries no stored answer. */
  scope?: AnnouncementScope | null;
};

/** Agency-code parts that are not the name people use. */
const CODE_NAMES: Record<string, string> = { DOD: "DoD", USDOJ: "DOJ", SAMHS: "SAMHSA", PAMS: "DOE", OPHS: "HHS", DOS: "State" };

/**
 * Pure. The sponsor's short name. NIH by the rule the classic screens use;
 * otherwise from the agency code, whose first part is the department and,
 * under HHS, whose second part is the agency ("HHS-CDC-NCCDPHP" is CDC).
 * Where there is no code, the agency's own name.
 */
export function sponsorName(row: { agency: string | null; agency_code: string | null; opportunity_number?: string | null }): string {
  if (isNihNotice(row)) return "NIH";
  const parts = (row.agency_code ?? "").toUpperCase().split(/[^A-Z0-9]+/).map((p) => p.replace(/\d+$/, "")).filter(Boolean);
  const part = parts[0] === "HHS" && parts[1] ? parts[1] : parts[0];
  if (part && /^[A-Z]{2,8}$/.test(part)) return CODE_NAMES[part] ?? part;
  return normalizeAgencyDisplayName(row.agency) ?? row.agency_code?.trim() ?? "Sponsor not named";
}

const INSTRUMENT_WORDS: Record<string, string> = { grant: "Grant", cooperative_agreement: "Cooperative agreement", procurement_contract: "Contract" };

const TRIAL_MODES = new Set(["required", "allowed", "not_allowed"]);
const EARLY_TAGS = new Set(["early_stage_investigator", "new_investigator"]);

/**
 * Pure. Open, forecast or closed, as the classic list has it
 * (`fundingListRowBucket`): the server's reading of the window decides, and
 * a notice whose dates need checking is not offered as open. A row without
 * that reading falls back to the stored dates: a forecast stays a forecast;
 * otherwise the next date decides, then the close date; a notice with
 * neither is open.
 */
export function bucketOf(row: Pick<CatalogRow, "status" | "forecasted" | "next_due" | "close_date" | "availability">, today: string): FundingListRowBucket {
  if (row.availability) return row.availability === "review" ? "closed" : row.availability;
  if (isInactiveStatusWord(row.status)) return "closed";
  if (row.forecasted === true || row.status === "forecasted") return "forecasted";
  const last = row.next_due ?? row.close_date;
  return last == null || last.slice(0, 10) >= today ? "open" : "closed";
}

/** The server's word for a notice that takes applications at any time. */
const ROLLING_REASON = "Rolling applications";
/** What Orbit says where a date would be. */
export const ROLLING_NOTE = "Rolling submissions, no deadline";

/** Pure. One stored notice as the list reads it, seen from `today`. */
export function toCatalogNotice(row: CatalogRow, today: string): CatalogNotice {
  const bucket = bucketOf(row, today);
  const read = standingOf(row);
  // A row that did not come from the catalog view has no reading of its window: the stored dates decide, as they do for the bucket.
  const standing: Standing = !row.availability && read.actionability === "actionable" && bucket === "closed" ? { ...read, actionability: "not_actionable", reason: "Its application deadline has passed" } : read;
  // With the server's reading on the row, its date is the next date, as on the classic list.
  const rolling = row.availability === "open" && row.window_reason === ROLLING_REASON;
  // A rolling notice's stored close date is not a deadline, whatever it says.
  const shown = dueDisplay(cycleFactsFromRow(rolling ? { ...row, close_date: null, receipt_cycles: null } : row.availability ? { ...row, next_due: row.current_due ?? null } : row), today);
  const ahead = shown.tone === "urgent" || shown.tone === "normal";
  const ceiling = row.award_ceiling == null ? null : Number(row.award_ceiling);
  const instrument = row.funding_instrument?.trim().toLowerCase().replace(/[\s-]+/g, "_") ?? "";
  const opens = /^\d{4}-\d{2}-\d{2}/.test(row.opens ?? "") ? row.opens!.slice(0, 10) : null;
  const dueNote = rolling
    ? ROLLING_NOTE
    : ahead
    ? null
    : shown.tone === "forecast"
      ? shown.date
        ? null
        : "Dates to be announced"
      : shown.tone === "closed"
        ? shown.date
          ? `Closed ${shortDate(shown.date, today)}`
          : "Closed"
        : shown.secondary === "standard NIH due dates"
          ? "Standard NIH due dates"
          : shown.secondary === "due dates not yet published"
            ? "Due dates not yet published"
            : "No sponsor date listed";
  return {
    id: row.id,
    title: row.title,
    funder: sponsorName(row),
    ics: (row.nih_ic_tokens ?? []).map((t) => t.trim().toUpperCase()).filter(Boolean),
    number: row.opportunity_number?.trim() || null,
    code: row.activity_code?.trim() || null,
    mechanism: row.activity_title?.trim() || INSTRUMENT_WORDS[instrument] || null,
    bucket,
    source: standing.source,
    standing: standing.actionability,
    reason: standing.reason,
    due: ahead || shown.tone === "forecast" ? shown.date : null,
    dueNote,
    ...(rolling ? { rolling } : {}),
    ...(bucket === "forecasted" ? { opens } : {}),
    ceiling: ceiling != null && Number.isFinite(ceiling) && ceiling > 0 ? ceiling : null,
    loi: row.loi_due ?? null,
    early: (row.rd_investigator_tags ?? []).some((t) => EARLY_TAGS.has(t)),
    trial: TRIAL_MODES.has(row.clinical_trial_mode ?? "") ? (row.clinical_trial_mode as CatalogNotice["trial"]) : "unknown",
    ...(row.announcement_scope !== undefined ? { scope: row.announcement_scope } : {}),
  };
}

/** Pure. The activity codes a notice carries, upper case: "R61/R33" is two. */
export function codesOf(code: string | null): string[] {
  return (code ?? "").toUpperCase().split(/[^A-Z0-9]+/).filter((c) => /^[A-Z]{1,3}\d{2}$/.test(c));
}

export type CatalogEntry = { notice: CatalogNotice; /** What a topic word is matched against. */ text: string; codes: string[] };

/** The catalog, ready to search: each notice with its search text, and what the catalog holds overall. */
export type CatalogIndex = {
  entries: CatalogEntry[];
  byId: Map<string, CatalogEntry>;
  facets: SearchFacets;
  /** The catalog's words, for the closest-word lookup. Built the first time a search needs it. */
  vocabulary: () => readonly string[];
  /** Whether any notice uses this word. */
  hasWord: (word: string) => boolean;
};

/** Pure. */
export function buildCatalogIndex(notices: readonly CatalogNotice[]): CatalogIndex {
  const mechanisms = new Set<string>();
  const sponsors = new Set<string>();
  const institutes = new Set<string>();
  const entries: CatalogEntry[] = notices.map((notice) => {
    const codes = codesOf(notice.code);
    for (const c of codes) mechanisms.add(c);
    sponsors.add(notice.funder);
    for (const ic of notice.ics) institutes.add(ic);
    return { notice, codes, text: searchText([notice.title, notice.funder, notice.ics.join(" "), notice.code, notice.mechanism, notice.number]) };
  });
  let words: readonly string[] | null = null;
  let every: Set<string> | null = null;
  return {
    entries,
    byId: new Map(entries.map((e) => [e.notice.id, e])),
    facets: { mechanisms, sponsors, institutes },
    vocabulary: () => (words ??= vocabularyOf(entries.map((e) => e.text))),
    hasWord: (word) => (every ??= new Set(entries.flatMap((e) => e.text.split(/[^a-z0-9']+/)))).has(word),
  };
}

/** What a filter needs to know that the catalog does not hold. */
export type FilterFacts = {
  /** Notices the campus program lists as one per institution. */
  limited: ReadonlySet<string>;
  /** For each person, the notices they are in range for. */
  inRangeFor: (personId: string) => ReadonlySet<string>;
};

/** Pure. Whether a notice answers one filter. */
export function passesFilter(entry: CatalogEntry, filter: SearchFilter, facts: FilterFacts): boolean {
  const n = entry.notice;
  switch (filter.kind) {
    case "due":
      return n.due != null && (filter.from == null || n.due >= filter.from) && (filter.before == null || n.due < filter.before);
    case "amount":
      return n.ceiling != null && (filter.min == null || n.ceiling >= filter.min) && (filter.max == null || n.ceiling <= filter.max);
    case "limited":
      return facts.limited.has(n.id);
    case "letter":
      return n.loi != null;
    case "early":
      return n.early;
    case "no_trial":
      return n.trial === "not_allowed";
    case "standing":
      return noticeStanding(n).actionability === filter.standing;
    case "mechanism":
      return entry.codes.includes(filter.code);
    case "sponsor":
      return n.funder === filter.sponsor;
    case "institute":
      return n.ics.includes(filter.institute);
    case "foundations":
      return n.foundation === true;
    case "person":
      return facts.inRangeFor(filter.personId).has(n.id);
  }
}
