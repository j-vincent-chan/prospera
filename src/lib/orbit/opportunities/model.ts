/**
 * Opportunities as Orbit lists them (spec §3). Pure: the request and the
 * facts in, what the screen shows out. No Supabase, no clock.
 *
 * The same function answers the first render and every keystroke after it,
 * so the page and the search can never disagree.
 *
 * Words on screen follow the spec:
 *   - a date says whose it is: "Sponsor date", or "Internal deadline" for a
 *     notice the campus program lists as one per institution;
 *   - a fit is a shape and a label, never a score;
 *   - a value that is not on file is left out;
 *   - the usual run-up is a working assumption and says "usual".
 *
 * What is listed follows the sponsor, not Prospera's reading of the dates:
 * every notice the sponsor lists as open is here, and every forecast is
 * under Forecast. One whose dates need checking, or that has no date ahead,
 * says so in a tag and gives the reason under "Why here". Matched and not
 * matched are about people, and have nothing to do with either.
 */
import { isParentAnnouncement, PARENT_KIND } from "@/lib/orbit/opportunities/parent";
import { calendarDaysBetween, countOf, shortDate, workingDayCounter, type HolidayCalendar } from "@/lib/orbit/dates";
import { SOURCE_WORD, type Actionability } from "@/lib/funding-opportunities/source-status";
import { listedOpen, noticeStanding, passesFilter, type CatalogEntry, type CatalogIndex, type CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { DEFAULT_REQUEST, MAX_SHOWN, PAGE_STEP, type OppRequest, type OppSort, type OppView } from "@/lib/orbit/opportunities/request";
import { RUNUP_DAYS, runupSizeOf, slackLine, type RunupSize } from "@/lib/orbit/runup";
import { parseSearch, type ParsedSearch, type SearchPerson } from "@/lib/orbit/search/parse";
import { groupTest, runSearch, titleHoldsAll, type Correction } from "@/lib/orbit/search/run";
import { markSpans, searchText } from "@/lib/orbit/search/topic";
import { STATE_WORD, type OrbitState } from "@/lib/orbit/state";

export { DEFAULT_REQUEST, MAX_SHOWN, OPP_SORTS, OPP_VIEWS, PAGE_STEP, SORT_WORD, VIEW_WORD, type OppRequest, type OppSort, type OppView } from "@/lib/orbit/opportunities/request";

export type RangeTier = "strong" | "moderate" | "exploratory";
export type RangePair = { personId: string; tier: RangeTier; state: OrbitState };

export type OpportunityFacts = {
  today: string;
  calendar: HolidayCalendar;
  index: CatalogIndex;
  /** Whether fit results can be read: the team's engine is set up, and the read worked. */
  matching: "ready" | "not_set_up" | "unavailable";
  /** For each notice with someone in range, those people. Scoped to the chosen community. */
  pairs: ReadonlyMap<string, readonly RangePair[]>;
  /** For each person, every notice they are in range for, in any community. What "for Maya" filters on. */
  rangeOf: ReadonlyMap<string, ReadonlySet<string>>;
  /** Where people stand who were put on a notice without being in range. They are not counted as in range. */
  asked?: ReadonlyMap<string, readonly OrbitState[]>;
  /** Notices the campus program lists as one per institution, with the internal deadline where one is on file. */
  limited: ReadonlyMap<string, string | null>;
  watched: ReadonlySet<string>;
  dismissed: ReadonlySet<string>;
  /** The directory, for names in a search. */
  people: readonly SearchPerson[];
  /** The chosen community's label and members; null for all communities. */
  community: { label: string; members: ReadonlySet<string> } | null;
};

export type TierCount = { tier: RangeTier; count: number };

export type OppRow = {
  id: string;
  title: string;
  /** Where the topic words sit in the title, as [start, end). */
  marks: Array<[number, number]>;
  /** Sponsor, institute, mechanism, and what kind of notice it is. */
  facts: string;
  /** The date the office works to, with days and working days. */
  date: string;
  /** The date needs a look: short of the usual run-up, or the internal deadline is not on file. */
  dateWarn: boolean;
  amount: string | null;
  inRange: TierCount[];
  /** How many people are in range, across tiers. */
  people: number;
  /** "1 asked · 1 interested", or "Nobody asked". Empty when nobody is in range. */
  stands: string;
  /** One line: why the row sits where it does. */
  why: string;
  matched: boolean;
  /** For a row with nobody in range, which of the two reasons it is. Filled by `withAssessed`. */
  rangeNote: string | null;
  watched: boolean;
  /** Whether someone could apply now. A row can be listed as open by the sponsor and still not be actionable. */
  standing: Actionability;
  /** What sets the row apart from an ordinary open notice: "Check dates" or "Not actionable" for one the sponsor lists as open; "Closed", "Archived", "Removed" or "Dismissed" for rows that are only here because they were asked for. */
  tag: string | null;
};

/** The two reasons a notice has nobody in range, which must not be confused (spec §3), and the two cases where Orbit cannot tell. */
export const RANGE_NOTE = { nobody: "Nobody", unassessed: "Not assessed yet", verify: "Not assessed · dates need checking", closed: "Not assessed", unknown: "Not known", off: "Matching not set up" } as const;

export type ForecastCard = { id: string; title: string; facts: string; when: string; watched: boolean };

export type Understood = {
  /** The chips. `raw` is what removing the chip removes from the query. */
  filters: Array<{ label: string; raw: string }>;
  words: string[];
  corrected: Correction[];
  partial: boolean;
  /** Names that several people share. */
  unsure: Array<{ words: string; names: string[] }>;
  /** Notes the page must show: what a person filter covers, a person outside the chosen community, a filter the live catalog cannot answer. */
  notes: string[];
};

export type OppCounts = Record<OppView, number>;

export type OppResult = {
  request: OppRequest;
  /** Every notice the search covers, for the search bar's prompt: the ones the sponsor lists as open, and the forecasts. */
  catalogSize: number;
  /** Of the notices the sponsor lists as open, how many Prospera cannot call actionable. Counted before any search. */
  notActionable: { verify: number; noDate: number };
  /** Null when nothing was typed. */
  understood: Understood | null;
  /** The sentence a screen reader hears when the results change. Empty when nothing was typed. */
  status: string;
  /** How many forecasts answer the search, when the view is not Forecast. */
  forecastAlso: number;
  counts: OppCounts;
  /** The rows of the chosen view, already cut to `request.shown`. */
  rows: OppRow[];
  /** How many rows the view has in all. */
  total: number;
  /** In All: where each heading goes, as [row index, heading]. */
  groups: Array<{ before: number; heading: string }>;
  forecasts: ForecastCard[];
  matching: OpportunityFacts["matching"];
};

const TIER_ORDER: readonly RangeTier[] = ["strong", "moderate", "exploratory"];
const TIER_RANK: Record<RangeTier, number> = { strong: 0, moderate: 1, exploratory: 2 };

export const money = (n: number): string => `$${Math.round(n).toLocaleString("en-US")}`;

/** Pure. "NIH · NIDDK · R01 · One per institution". Parts that are not on file are left out. */
export function factsLine(n: CatalogNotice, opts: { limited: boolean; today: string }): string {
  const sponsor = n.ics.length && n.ics.length <= 2 ? `${n.funder} · ${n.ics.join(", ")}` : n.funder;
  const kinds = [
    opts.limited ? "One per institution" : null,
    n.loi && n.loi >= opts.today ? (n.loi === n.due ? "Letter first" : `Letter of intent ${shortDate(n.loi, opts.today)}`) : null,
    n.early ? "Early-career" : null,
    isParentAnnouncement(n.title, n.scope) ? PARENT_KIND : null,
  ];
  return [sponsor, n.code ?? n.mechanism, ...kinds].filter(Boolean).join(" · ");
}

type Timing = {
  /** The date the office works to: the internal deadline where the campus program gave one, else the sponsor's date. */
  control: string | null;
  size: RunupSize;
  /** Working days left before `control`. */
  working: number | null;
  /** Working days to spare against the usual run-up; negative when short. */
  slack: number | null;
};

/** Pure. Makes the function that reads a notice's dates against today. */
function timingReader(facts: OpportunityFacts): (n: CatalogNotice) => Timing {
  const count = workingDayCounter(facts.today, facts.calendar);
  return (n) => {
    const internal = facts.limited.get(n.id) ?? null;
    const control = internal && internal >= facts.today ? internal : n.due;
    const size: RunupSize = n.loi != null && n.loi === n.due ? "letter" : runupSizeOf(n);
    const working = control ? count(control) : null;
    return { control, size, working, slack: working == null ? null : working - RUNUP_DAYS[size] };
  };
}

/** Pure. The date cell: whose date it is, the date, the days and the working days. */
function dateCell(n: CatalogNotice, t: Timing, facts: OpportunityFacts): { text: string; warn: boolean } {
  const counted = (label: string, iso: string) => {
    const days = calendarDaysBetween(facts.today, iso);
    return `${label} ${shortDate(iso, facts.today)} · ${days === 0 ? "today" : countOf(days, "day")} · ${t.working ?? 0} working`;
  };
  const short = t.slack != null && t.slack <= 0;
  const standing = noticeStanding(n);
  if (standing.source === "open" && standing.actionability === "verify") return { text: "Dates need checking", warn: true };
  if (standing.source === "open" && standing.actionability === "not_actionable") return { text: "No application date ahead", warn: false };
  if (n.bucket === "closed") return { text: n.dueNote ?? "Closed", warn: false };
  if (facts.limited.has(n.id)) {
    const internal = facts.limited.get(n.id) ?? null;
    if (internal && internal >= facts.today) return { text: counted("Internal deadline", internal), warn: short };
    const sponsor = n.due ? ` · Sponsor date ${shortDate(n.due, facts.today)}` : "";
    return { text: `${internal ? "Internal deadline has passed" : "Internal deadline not on file"}${sponsor}`, warn: true };
  }
  if (n.due) return { text: counted("Sponsor date", n.due), warn: short };
  return { text: n.dueNote ?? "No sponsor date listed", warn: false };
}

/** Pure. "1 asked · 2 interested", in the order the states are listed; "Nobody asked" when everyone in range is still new. `others` are people put on the notice without being in range. */
export function standsLine(pairs: readonly RangePair[], others: readonly OrbitState[] = []): string {
  if (!pairs.length && !others.length) return "";
  const counts = new Map<OrbitState, number>();
  for (const state of [...pairs.map((p) => p.state), ...others]) if (state !== "new") counts.set(state, (counts.get(state) ?? 0) + 1);
  if (!counts.size) return "Nobody asked";
  return (Object.keys(STATE_WORD) as OrbitState[]).filter((s) => counts.has(s)).map((s) => `${counts.get(s)} ${STATE_WORD[s].toLowerCase()}`).join(" · ");
}

const PERSON_NOTE = (name: string) => `“For ${name}” lists assessed matches only. A notice ${name.split(" ")[0]} has not been read against is not here.`;

/** Pure. See the file comment. */
export function buildOpportunities(request: OppRequest, facts: OpportunityFacts): OppResult {
  const { index, today } = facts;
  const q = request.q.trim();
  const parsed: ParsedSearch | null = q ? parseSearch(q, { today, facets: index.facets, people: facts.people, isCatalogWord: index.hasWord }) : null;

  // Listed as open by the sponsor: that alone puts a notice in the list. Whether it is actionable is shown on the row.
  const current = (e: CatalogEntry) => listedOpen(e.notice) && !facts.dismissed.has(e.notice.id);
  const asked = (e: CatalogEntry) => e.notice.bucket !== "forecasted" && (request.closed || current(e));
  const open = index.entries.filter(asked);
  const forecasts = index.entries.filter((e) => e.notice.bucket === "forecasted" && (request.closed || !facts.dismissed.has(e.notice.id)));

  const none: ReadonlySet<string> = new Set();
  const filterFacts = { limited: new Set(facts.limited.keys()), inRangeFor: (personId: string) => facts.rangeOf.get(personId) ?? none };
  const source = { text: (e: CatalogEntry) => e.text, passes: (e: CatalogEntry, f: ParsedSearch["filters"][number]) => passesFilter(e, f, filterFacts), vocabulary: index.vocabulary };
  const run = parsed ? runSearch(parsed, { ...source, items: open, alsoKnown: forecasts.map((e) => searchText([e.notice.title])) }) : null;
  // A forecast answers a search when it passes the filters and has every word. A filter about a date, an amount or a person finds none, because a notice that is not out has no date or amount yet and nobody has been read against it.
  const forecastTest = parsed ? groupTest<CatalogEntry>(parsed.filters, source.passes) : null;
  const forecastHits = run && forecastTest ? forecasts.filter((e) => forecastTest(e) && run.matchers.every((m) => m.test(e.text))) : forecasts;

  const base = run ? run.list : open;
  const isMatched = (e: CatalogEntry) => (facts.pairs.get(e.notice.id)?.length ?? 0) > 0;
  const matched = base.filter(isMatched);
  const unmatched = base.filter((e) => !isMatched(e));
  const watching = base.filter((e) => facts.watched.has(e.notice.id));
  const watchedForecasts = forecastHits.filter((e) => facts.watched.has(e.notice.id));

  const timing = timingReader(facts);
  const timed = new Map<string, Timing>();
  const timeOf = (e: CatalogEntry): Timing => {
    let t = timed.get(e.notice.id);
    if (!t) timed.set(e.notice.id, (t = timing(e.notice)));
    return t;
  };
  const best = (e: CatalogEntry): number => Math.min(9, ...(facts.pairs.get(e.notice.id) ?? []).map((p) => TIER_RANK[p.tier]));
  const last = Number.MAX_SAFE_INTEGER;
  const byDate = (a: CatalogEntry, b: CatalogEntry) => (timeOf(a).control ?? "9999").localeCompare(timeOf(b).control ?? "9999");
  const compare: Record<OppSort, (a: CatalogEntry, b: CatalogEntry) => number> = {
    attention: (a, b) => (timeOf(a).slack ?? last) - (timeOf(b).slack ?? last),
    date: byDate,
    fit: (a, b) => best(a) - best(b),
    amount: (a, b) => (b.notice.ceiling ?? -1) - (a.notice.ceiling ?? -1),
  };
  const matchers = run?.matchers ?? [];
  const inTitle = new Map<string, boolean>();
  const titleFirst = (e: CatalogEntry): number => {
    if (!matchers.length) return 0;
    let v = inTitle.get(e.notice.id);
    if (v == null) inTitle.set(e.notice.id, (v = titleHoldsAll(e.notice.title, matchers)));
    return v ? 0 : 1;
  };
  // What can be applied to first, then what the sponsor lists and cannot be acted on yet, then what is no longer current.
  const notNow = (e: CatalogEntry): number => (e.notice.bucket === "forecasted" || noticeStanding(e.notice).actionability === "actionable" ? 0 : listedOpen(e.notice) ? 1 : 2);
  const order = (a: CatalogEntry, b: CatalogEntry) => titleFirst(a) - titleFirst(b) || notNow(a) - notNow(b) || compare[request.sort](a, b) || byDate(a, b) || a.notice.title.localeCompare(b.notice.title) || a.notice.id.localeCompare(b.notice.id);

  const view = request.view;
  const list = view === "matched" ? matched.sort(order) : view === "unmatched" ? unmatched.sort(order) : view === "watching" ? watching.sort(order) : view === "all" ? [...matched.sort(order), ...unmatched.sort(order)] : [];
  const shown = list.slice(0, Math.max(PAGE_STEP, Math.min(request.shown, MAX_SHOWN)));

  const toRow = (e: CatalogEntry): OppRow => {
    const n = e.notice;
    const t = timeOf(e);
    const pairs = facts.pairs.get(n.id) ?? [];
    const date = dateCell(n, t, facts);
    const inRange = TIER_ORDER.map((tier) => ({ tier, count: pairs.filter((p) => p.tier === tier).length })).filter((c) => c.count > 0);
    const standing = noticeStanding(n);
    const past = standing.source !== "open" && standing.source !== "forecasted";
    const why = standing.actionability !== "actionable" ? (standing.reason ?? "Closed") : t.working == null ? "No date to count from" : slackLine(t.working, t.size);
    const tag = past ? SOURCE_WORD[standing.source] : facts.dismissed.has(n.id) ? "Dismissed" : standing.actionability === "verify" ? "Check dates" : standing.actionability === "not_actionable" ? "Not actionable" : null;
    return {
      id: n.id,
      title: n.title,
      marks: markSpans(n.title, matchers),
      facts: factsLine(n, { limited: facts.limited.has(n.id), today }),
      date: date.text,
      dateWarn: date.warn,
      amount: n.ceiling != null ? `Up to ${money(n.ceiling)}` : null,
      inRange,
      people: pairs.length,
      stands: standsLine(pairs, facts.asked?.get(n.id)),
      why,
      matched: pairs.length > 0,
      rangeNote: null,
      watched: facts.watched.has(n.id),
      standing: standing.actionability,
      tag,
    };
  };
  const rows = shown.map(toRow);

  const groups: OppResult["groups"] = [];
  if (view === "all" && rows.length) {
    const firstUnmatched = rows.findIndex((r) => !r.matched);
    if (firstUnmatched !== 0) groups.push({ before: 0, heading: `Matched to people here · ${matched.length.toLocaleString("en-US")}` });
    if (firstUnmatched >= 0) groups.push({ before: firstUnmatched, heading: `Not matched · ${unmatched.length.toLocaleString("en-US")}` });
  }

  const showForecasts = view === "forecast" ? forecastHits : view === "watching" ? watchedForecasts : [];
  const forecastCards: ForecastCard[] = showForecasts
    .slice()
    .sort((a, b) => (a.notice.opens ?? "9999").localeCompare(b.notice.opens ?? "9999") || a.notice.title.localeCompare(b.notice.title))
    .slice(0, Math.max(PAGE_STEP, Math.min(request.shown, MAX_SHOWN)))
    .map((e) => ({
      id: e.notice.id,
      title: e.notice.title,
      facts: factsLine(e.notice, { limited: facts.limited.has(e.notice.id), today }),
      when: e.notice.opens ? (e.notice.opens >= today ? `Expected to open about ${shortDate(e.notice.opens, today)}` : `Was expected to open about ${shortDate(e.notice.opens, today)}`) : "Opening date not announced",
      watched: facts.watched.has(e.notice.id),
    }));

  const counts: OppCounts = { matched: matched.length, unmatched: unmatched.length, all: base.length, forecast: forecastHits.length, watching: watching.length + watchedForecasts.length };

  let understood: Understood | null = null;
  let status = "";
  if (parsed && run) {
    const notes: string[] = [];
    for (const f of parsed.filters) {
      if (f.kind === "person") {
        notes.push(PERSON_NOTE(f.name));
        if (facts.community && !facts.community.members.has(f.personId)) notes.push(`${f.name} is not in ${facts.community.label}, so their matches show under Unmatched here.`);
      }
      if (f.kind === "foundations" && !index.entries.some((e) => e.notice.foundation)) notes.push("No foundation or society notices are in the catalog yet. It holds federal notices.");
      if (f.kind === "limited") notes.push("One per institution: the notices the campus program lists. Others may be limited and not yet listed.");
      if (f.kind === "letter") notes.push("Letter first: notices with a letter-of-intent date on file. The catalog does not say whether the letter is required.");
      if (f.kind === "amount") notes.push("Amounts are the notice's award ceiling. The catalog does not say whether that is for a year or for the whole award.");
    }
    if (facts.matching === "not_set_up" && parsed.filters.some((f) => f.kind === "person")) notes.push("Matching is not set up for this team, so nobody is in range for anything yet.");
    understood = {
      filters: parsed.filters.map((f) => ({ label: f.label, raw: f.raw })),
      words: parsed.words,
      corrected: run.corrected,
      partial: run.partial,
      unsure: parsed.unsure.map((u) => ({ words: u.words, names: u.people.map((p) => p.fullName) })),
      notes: Array.from(new Set(notes)),
    };
    const n = base.length;
    status = n
      ? `${n.toLocaleString("en-US")} ${n === 1 ? "opportunity" : "opportunities"}, ${matched.length ? `${matched.length.toLocaleString("en-US")} matched to people here` : "none matched to people here"}.`
      : forecastHits.length
        ? "Nothing open yet."
        : "Nothing found.";
  }

  return {
    request: { ...request, q },
    catalogSize: index.entries.filter(current).length + index.entries.filter((e) => e.notice.bucket === "forecasted" && !facts.dismissed.has(e.notice.id)).length,
    notActionable: {
      verify: index.entries.filter((e) => current(e) && noticeStanding(e.notice).actionability === "verify").length,
      noDate: index.entries.filter((e) => current(e) && noticeStanding(e.notice).actionability === "not_actionable").length,
    },
    understood,
    status,
    forecastAlso: parsed && view !== "forecast" ? forecastHits.length : 0,
    counts,
    rows,
    total: view === "forecast" ? forecastHits.length : list.length + (view === "watching" ? watchedForecasts.length : 0),
    groups,
    forecasts: forecastCards,
    matching: facts.matching,
  };
}

/** Pure. The ids of the shown rows that have nobody in range: the ones to ask "was this assessed at all?" about. */
export function unmatchedShown(result: OppResult): string[] {
  return result.rows.filter((r) => !r.matched).map((r) => r.id);
}

/**
 * Pure. Says, for each shown row with nobody in range, which reason it is.
 * `assessed` holds the notices that have at least one assessment at any
 * tier; null when that could not be read. No assessment does not mean a poor
 * fit, so an unassessed notice never says "Nobody".
 */
export function withAssessed(result: OppResult, assessed: ReadonlySet<string> | null): OppResult {
  const note = (r: OppRow): string | null => {
    if (r.matched) return null;
    if (result.matching === "not_set_up") return RANGE_NOTE.off;
    if (result.matching === "unavailable" || !assessed) return RANGE_NOTE.unknown;
    if (assessed.has(r.id)) return RANGE_NOTE.nobody;
    // Only an actionable notice is waiting to be assessed. One whose dates need checking is assessed once they are settled; one with no date ahead is not assessed.
    return r.standing === "actionable" ? RANGE_NOTE.unassessed : r.standing === "verify" ? RANGE_NOTE.verify : RANGE_NOTE.closed;
  };
  return { ...result, rows: result.rows.map((r) => ({ ...r, rangeNote: note(r) })) };
}

/** Pure. How many open notices a saved search finds now: the "N open now" beside a watched search. */
export function countOpenNow(query: string, facts: OpportunityFacts): number {
  return buildOpportunities({ ...DEFAULT_REQUEST, q: query, view: "all" }, facts).counts.all;
}
