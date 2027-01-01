/**
 * An investigator's Opportunities (investigator plan, step 3): what fits
 * them and what they search for, as rows of one list. Pure.
 *
 *   - **Matches** are the cards of Today, no more and no fewer, in Today's
 *     order: what waits on them, what was found, what they answered.
 *   - **Results** are `search.ts`'s own. The same words find the same
 *     notices in the same order as the older Search page, and a notice that
 *     cannot be applied to now says why in the same sentence.
 *
 * NIH's general announcements (`general.ts`) are a third list, the same
 * for everyone. Wherever one is shown without a card of the person's own,
 * the row says what it is and not that it was "not matched".
 *
 * A date, the working days to it and what one usually takes come from the
 * rules the opportunity's own page uses, so the list and the page agree.
 * As everywhere on the investigator's side: no tier, no score, no gap, and
 * no reason why something is not a match.
 */
import { shortDate, type HolidayCalendar } from "@/lib/orbit/dates";
import { GENERAL_WHY } from "@/lib/orbit/investigator/general";
import { buildInvestigatorPage, type Card, type CardFacts, type InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { narrowAndOrder, QUICK, QUICK_WORD, type OppFacts, type Order, type Quick } from "@/lib/orbit/investigator/opp-order";
import { runOpenSearch, type SearchInput, type SearchResult, type SearchRow } from "@/lib/orbit/investigator/search";
import { buildMeToday } from "@/lib/orbit/investigator/today";
import { noticeStanding, type CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { money } from "@/lib/orbit/opportunities/model";
import { isParentAnnouncement } from "@/lib/orbit/opportunities/parent";
import { timingOf } from "@/lib/orbit/opportunity/model";
import { RUNUP_DAYS } from "@/lib/orbit/runup";
import type { SearchFilter } from "@/lib/orbit/search/parse";
import { QUERY_MAX, withoutFilter } from "@/lib/orbit/search/query";

export type OppRow = {
  id: string;
  title: string;
  marks: SearchRow["marks"];
  source: string;
  /** "Due Feb 16", "Campus deadline Jan 8", or why there is no date. */
  date: string;
  /** Working days to that date, and what one like it usually takes. Null where there is nothing to count to. */
  days: number | null;
  usual: number | null;
  award: string | null;
  early: boolean;
  /** Where it came from, and what they said to it. */
  why: string;
  tone: "sent" | "found" | "none";
  /** Why it cannot be applied to now. */
  notNow: string | null;
  facts: OppFacts;
  noticeUrl: string | null;
  /** "I'm interested" is offered: nothing connects it with them yet. */
  canAsk: boolean;
  /** Their own card, where they have one: it can be opened and answered. */
  card: Card | null;
  /** How many of their records it was connected with. */
  cited: number;
  /** They saved it. Absent where saving is not kept. */
  saved?: boolean;
  /** One of NIH's general announcements, with no card of theirs: open to any field, and matched to nobody. */
  general?: true;
  /** Shown as one of the closest to a search that found nothing: the one part of the search it does not have. */
  miss?: string;
};

/** A notice they saved, as the catalog has it now. */
export type SavedNotice = { notice: CatalogNotice; noticeUrl: string | null; limited: boolean };

export type MeOpportunities = { office: string; rows: OppRow[]; empty: string | null; /** What they saved, the latest first, also where nothing connects it with them. Null where saving is not kept. */ saved: OppRow[] | null; /** NIH's general announcements, the next date first: the same for everyone. Null where they were not read. */ general: OppRow[] | null; /** Weeks away are left out of the days counted. */ away: boolean };

export type OppSearch = Pick<SearchResult, "query" | "headline" | "notes" | "more" | "keep"> & {
  /** Everything open or forecast, asked for with no words. */
  browse?: boolean;
  /** What was read as a filter. Taking one away takes its words out of the search. */
  filters: Array<{ label: string; raw: string }>;
  rows: OppRow[];
  /** Asked for as the words are typed (`peek`): what one press would change, and how many would answer then. */
  changes?: OppChange[];
  /** For a search that was run: the choices that narrow it, each with how many it would leave. */
  narrow?: NarrowGroup[];
  /** For a search that was run and found nothing: what each part taken away would find, and the closest notices. */
  none?: OppNone;
};

/**
 * A search that found nothing (search redesign, step 5). The search is read
 * as parts: each filter understood, each topic word, each of the list's own
 * filters that is on. Nothing has them all, so the page says what taking
 * any one away would find, and shows the closest notices with the one part
 * each misses. Every number is the search asked again without that part.
 */
export type OppDrop = { /** What the press is called: "Any date", "Without “islet”". */ word: string; /** How many answer without it. */ count: number; /** The words the search becomes. Empty: everything open. */ next: string; /** Where the part is one of the list's filters: the filters left on. The words stay. */ quick?: Quick[] };
export type OppNone = {
  parts: number;
  /** One for every part, filters first, those that would still find nothing among them. None where the search is one part: that is everything open. */
  drops: OppDrop[];
  /** Parts that no open notice has even on their own: taking anything else away cannot help. */
  gone: string[];
  /** The closest few: each has every part but one, named in `miss`. */
  near: OppRow[];
};

/** How many of the closest are shown. */
const NEAR_SHOWN = 3;
const ALL_PARTS = ["", "", "both", "all three", "all four", "all five", "all six", "all seven", "all eight"];

/**
 * One choice beside the results. Most are words the search reads as a
 * filter: pressing one changes the words (`next`), so the field shows what
 * is asked, and a choice typed by hand is ticked here as well. The last
 * group is the list's own filters (`quick`), which are not words.
 *
 * `count` is how many answer with this choice and every other group as it
 * stands, whatever else is ticked in its own group. So the numbers in a
 * group do not change as its boxes are ticked, and a group read down says
 * how the results divide.
 */
export type NarrowOption = { word: string; count: number; on: boolean; /** The words the search becomes when this is pressed. Empty: everything open. */ next?: string; quick?: Quick };
export type NarrowGroup = { name: string; /** One at a time: choosing another takes the first away. */ single?: boolean; options: NarrowOption[] };

/** No more choices than this in a group, so the column stays a column. */
const NARROW_MAX = 5;
const MONTHS_AHEAD = 4;
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
/** Which group of choices a filter belongs to. Filters of the other kinds are shown above the results only. */
const narrowFamily = (f: SearchFilter): "due" | "sponsor" | "kind" | null => (f.kind === "due" ? "due" : f.kind === "sponsor" || f.kind === "institute" || f.kind === "foundations" ? "sponsor" : f.kind === "mechanism" ? "kind" : null);

/**
 * One press that changes a search, with the number it would find. Either a
 * part that was understood is taken away (`query` is the words left), or one
 * of the list's own filters is put on (`quick`, over the same words).
 */
export type OppChange = { word: string; count: number; query: string; quick?: Quick };

/** As the words are typed, the first few are shown, and no more changes than fit a line or two. */
export const PEEK_SHOWN = 3;
const CHANGES_MAX = 6;

/** Pure. What taking one understood part away is called: "Any date" where it was the only date asked for. */
function withoutWord(f: SearchFilter, all: readonly SearchFilter[]): string {
  const family = (x: SearchFilter) => (x.kind === "institute" || x.kind === "foundations" ? "sponsor" : x.kind);
  const alone = all.filter((x) => family(x) === family(f)).length === 1;
  const any: Partial<Record<string, string>> = { due: "Any date", amount: "Any amount", mechanism: "Any kind of award", sponsor: "Any sponsor" };
  return (alone && any[family(f)]) || `Without “${f.label}”`;
}

type Seen = { today: string; calendar: HolidayCalendar };

/** Pure. The date worked to, and the time there is, by the opportunity page's own rule. */
function timeOf(n: CatalogNotice, internalDue: string | null, { today, calendar }: Seen) {
  const t = timingOf(n, internalDue?.slice(0, 10) ?? null, today, calendar);
  // A date behind us is not counted to.
  const on = t.control && t.control.slice(0, 10) >= today ? t.control.slice(0, 10) : null;
  return { on, internal: on != null && t.internal, letter: t.size === "letter", days: on ? t.working : null, usual: on && t.working != null ? RUNUP_DAYS[t.size] : null, spare: on ? t.slack : null };
}

const factsOf = (n: CatalogNotice, limited: boolean, time: Pick<ReturnType<typeof timeOf>, "on" | "spare">): OppFacts => ({ on: time.on, spare: time.spare, ...(n.rolling && !time.on ? { rolling: true } : {}), ceiling: n.ceiling, trial: n.trial ?? "unknown", limited });

function rowOf(n: CatalogNotice, c: CardFacts | null, card: Card | null, limited: boolean, seen: Seen): OppRow {
  const time = timeOf(n, c?.limited?.internalDue ?? null, seen);
  const cited = card ? (c?.cited.length ?? 0) : 0;
  const base = !card
    ? "Not matched to your record."
    : c?.asked
      ? "You found this by searching."
      : card.invited
        ? card.from
        : cited
          ? `Connected with ${cited === 1 ? "one record" : `${cited} records`} of yours`
          : "Found for you";
  return {
    id: n.id,
    title: n.title,
    marks: [],
    source: [n.funder, ...n.ics, n.code ?? n.mechanism].filter(Boolean).join(" · "),
    date: time.on ? `${time.internal ? "Campus deadline" : time.letter ? "Letter of intent" : "Due"} ${shortDate(time.on, seen.today)}` : n.bucket === "forecasted" && n.opens ? `Expected to open ${shortDate(n.opens, seen.today)}` : (n.dueNote ?? "No date on file"),
    days: time.days,
    usual: time.usual,
    award: n.ceiling != null ? `Up to ${money(n.ceiling)}` : null,
    early: n.early,
    why: base,
    tone: !card ? "none" : card.invited ? "sent" : "found",
    notNow: null,
    facts: factsOf(n, limited, time),
    noticeUrl: card?.noticeUrl ?? null,
    canAsk: false,
    // Where the date is the letter's, the opened row calls it that too, as the row does.
    card: card && n.loi != null && n.loi === n.due ? { ...card, takes: card.takes.map((t) => t.replace(/^Applications are due /, "A letter of intent is due ")) } : card,
    cited,
  };
}

/** Pure. What a row with no card says where the notice is one of NIH's general announcements. */
const generalWords = (n: CatalogNotice): Pick<OppRow, "why" | "general"> | null => (isParentAnnouncement(n.title, n.scope) ? { why: GENERAL_WHY, general: true } : null);

/** Pure. The person's own matches, what they saved, and NIH's general announcements. */
export function buildMeOpportunities(facts: InvestigatorFacts, calendar: HolidayCalendar, saved: readonly SavedNotice[] | null = null, general: readonly SavedNotice[] | null = null): MeOpportunities {
  const today = buildMeToday(facts, calendar);
  const byId = new Map(facts.cards.map((c) => [c.opportunityId, c]));
  const rows = [...today.rows.waiting, ...today.rows.back, ...today.rows.found, ...today.rows.answered].map((r) => {
    const c = byId.get(r.id)!;
    return { ...rowOf(c.notice, c, r.card, Boolean(c.limited), { today: facts.today, calendar }), ...(c.plan?.saved != null ? { saved: c.plan.saved } : {}) };
  });
  const mine = new Map(rows.map((r) => [r.id, r]));
  const keptRow = (s: SavedNotice): OppRow => {
    const n = s.notice;
    const closed = n.bucket === "closed";
    const standing = closed ? (noticeStanding(n).source === "open" ? "The dates on the sponsor’s listing need checking." : "It cannot be applied to now.") : null;
    return { ...rowOf(n, null, null, s.limited, { today: facts.today, calendar }), ...generalWords(n), noticeUrl: s.noticeUrl, canAsk: n.bucket === "open", notNow: standing, saved: true };
  };
  // A general announcement the office sent them, or that they asked about, keeps its own card.
  const kept = saved ? new Set(saved.map((s) => s.notice.id)) : null;
  const generalRow = (s: SavedNotice): OppRow => ({ ...rowOf(s.notice, null, null, s.limited, { today: facts.today, calendar }), why: GENERAL_WHY, general: true, noticeUrl: s.noticeUrl, canAsk: s.notice.bucket === "open", ...(kept ? { saved: kept.has(s.notice.id) } : {}) });
  return { office: facts.office, rows, empty: today.empty, saved: saved ? saved.map((s) => mine.get(s.notice.id) ?? keptRow(s)) : null, general: general ? general.map((s) => mine.get(s.notice.id) ?? generalRow(s)) : null, away: typeof calendar !== "string" };
}

/** Pure. A search, narrowed and ordered over everything that matched and not only over the rows shown. */
export function searchMyOpportunities(query: string, input: Omit<SearchInput, "cards" | "office" | "today"> & { facts: InvestigatorFacts; calendar: HolidayCalendar; quick: readonly Quick[]; order: Order; /** What they saved. Absent where saving is not kept. */ saved?: ReadonlySet<string>; /** With no words: everything open or forecast. */ browse?: boolean; /** Asked as the words are typed: the first few rows, and what one press would change. */ peek?: boolean; /** Asked for a search that is run and shown: the choices that narrow it, each counted. Left off where only a number is wanted, since it asks the search again for every choice. */ narrow?: boolean }): OppSearch {
  const { facts, index, limited } = input;
  const seen: Seen = { today: facts.today, calendar: input.calendar };
  const byId = new Map(facts.cards.map((c) => [c.opportunityId, c]));
  const cards = new Map(buildInvestigatorPage(facts).cards.map((c) => [c.id, c]));
  const isLimited = (id: string) => limited.has(id) || Boolean(byId.get(id)?.limited);
  // A notice's facts are worked out once, however many times the search is asked again to count.
  const known = new Map<string, OppFacts>();
  const factsFor = (n: CatalogNotice): OppFacts => {
    const had = known.get(n.id);
    if (had) return had;
    const f = factsOf(n, isLimited(n.id), timeOf(n, byId.get(n.id)?.limited?.internalDue ?? null, seen));
    known.set(n.id, f);
    return f;
  };
  const narrowBy = (quick: readonly Quick[], order: Order = input.order) => (notices: CatalogNotice[]) => narrowAndOrder(notices, factsFor, quick, order);
  const ask = (words: string, quick: readonly Quick[]) => runOpenSearch(words, { index, limited, today: facts.today, cards: facts.cards, office: facts.office }, narrowBy(quick), { browse: input.browse });
  const totalOf = (r: SearchResult) => r.rows.length + r.more;

  const { result, filters } = ask(query, input.quick);
  const total = totalOf(result);
  const shown = input.peek ? result.rows.slice(0, PEEK_SHOWN) : result.rows;
  const toRow = (r: SearchRow): OppRow => {
    const row = rowOf(index.byId.get(r.id)!.notice, byId.get(r.id) ?? null, cards.get(r.id) ?? null, isLimited(r.id), seen);
    // Without a card to open, the search's sentence stands: how it relates to them, or why it cannot be applied to now.
    const said = row.card ? {} : r.canAsk || r.relation !== "none" ? { why: r.relationLine } : { notNow: r.relationLine };
    // A general announcement nothing connects them with is called that, and not "not matched".
    const general = !row.card && r.relation === "none" && r.canAsk ? generalWords(index.byId.get(r.id)!.notice) : null;
    return { ...row, marks: r.marks, canAsk: r.canAsk, ...(input.saved ? { saved: input.saved.has(r.id) } : {}), ...said, ...general };
  };
  const rows = shown.map(toRow);
  // The search asked again to count. With no words left the count is of everything open, and the order does not matter to a count.
  const again = (words: string, quick: readonly Quick[] = input.quick) => runOpenSearch(words, { index, limited, today: facts.today, cards: facts.cards, office: facts.office }, narrowBy(quick, "first"), { browse: true });
  const join = (...parts: string[]) => parts.filter(Boolean).join(" ").slice(0, QUERY_MAX);

  // The same search, asked again with one thing different: the list is in memory, so each is a count and nothing is read.
  const changes: OppChange[] = [];
  if (input.peek && result.query) {
    for (const f of filters) {
      const left = withoutFilter(result.query, f.raw);
      // With nothing left there is no search to count: that is "Browse everything open".
      if (!left || left === result.query) continue;
      const count = totalOf(ask(left, input.quick).result);
      // One that would find nothing, or the same, is not worth a press.
      if (count > 0 && count !== total) changes.push({ word: withoutWord(f, filters), count, query: left });
    }
    for (const q of QUICK) {
      if (input.quick.includes(q)) continue;
      const count = totalOf(ask(result.query, [...input.quick, q]).result);
      if (count > 0 && count < total) changes.push({ word: QUICK_WORD[q], count, query: result.query, quick: q });
    }
  }

  // ---- What narrows a search that was run: each choice counted by asking again with it.
  const narrow: NarrowGroup[] = [];
  // A search that found nothing has nothing to narrow: it is told what to take away instead (below).
  if (input.narrow && !input.peek && total > 0 && (result.query || input.browse)) {
    const baseOf = (family: "due" | "sponsor" | "kind") => filters.filter((f) => narrowFamily(f) === family).reduce((q, f) => withoutFilter(q, f.raw), result.query);
    /** One choice made of words: offered only where the search reads the words as one more filter of this group. */
    const choice = (family: "due" | "sponsor" | "kind", base: string, word: string, words: string, single: boolean): NarrowOption | null => {
      const r = again(join(base, words));
      const read = r.filters.filter((f) => narrowFamily(f) === family);
      if (read.length !== 1 || r.filters.length !== filters.filter((f) => narrowFamily(f) !== family).length + 1) return null;
      const mine = filters.find((f) => narrowFamily(f) === family && f.label === read[0]!.label);
      const count = r.all.length;
      if (!mine && !count) return null;
      return { word, count, on: Boolean(mine), next: mine ? withoutFilter(result.query, mine.raw) : join(single ? base : result.query, words) };
    };
    const most = (of: (n: CatalogNotice) => readonly string[], base: string): string[] => {
      const n = new Map<string, number>();
      for (const notice of again(base).all) for (const key of of(notice)) n.set(key, (n.get(key) ?? 0) + 1);
      return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([key]) => key);
    };
    const group = (name: string, family: "due" | "sponsor" | "kind", each: ReadonlyArray<[word: string, words: string]>, single = false): void => {
      const base = baseOf(family);
      const options: NarrowOption[] = [];
      for (const [word, words] of each) {
        if (options.length >= NARROW_MAX && !filters.some((f) => narrowFamily(f) === family)) break;
        const o = choice(family, base, word, words, single);
        if (o && !options.some((x) => x.word === o.word) && (options.length < NARROW_MAX || o.on)) options.push(o);
      }
      // One choice that is not on divides nothing.
      if (options.length > 1 || options.some((o) => o.on)) narrow.push({ name, ...(single ? { single: true } : {}), options });
    };

    const month = Number(facts.today.slice(5, 7)) - 1;
    const ahead = MONTH.map((_, i) => MONTH[(month + i) % 12]!).slice(0, MONTHS_AHEAD);
    group("Due", "due", [...ahead.map((m): [string, string] => [`In ${m}`, `due in ${m}`]), ["Later", `due after ${ahead[ahead.length - 1]}`]], true);
    group("Sponsor", "sponsor", [...most((n) => [n.funder], baseOf("sponsor")).map((s): [string, string] => [s, s]), ["Foundations and societies", "foundations"]]);
    group("Kind of award", "kind", most((n) => index.byId.get(n.id)?.codes ?? [], baseOf("kind")).map((c): [string, string] => [c, c]));
    // The list's own filters: each narrows on its own, so its number is what ticking it would leave.
    const terms = QUICK.map((q): NarrowOption => ({ word: QUICK_WORD[q], on: input.quick.includes(q), quick: q, count: input.quick.includes(q) ? total : again(result.query, [...input.quick, q]).all.length }));
    if (terms.some((o) => o.on || (o.count > 0 && o.count < total))) narrow.push({ name: "Your time and terms", options: terms });
  }

  // ---- A search that found nothing: each part taken away in turn, counted, and the closest notices.
  let none: OppNone | undefined;
  if (input.narrow && !input.peek && total === 0 && result.query) {
    type Part = { part: string; without: string; miss: string; /** The words that say this part alone. */ raw: string; quick?: Quick };
    const parts: Part[] = [
      ...filters.map((f): Part => ({ part: `“${f.label}”`, without: withoutWord(f, filters), miss: `Misses “${f.label}”`, raw: f.raw })),
      ...(result.keep ? result.keep.split(" ") : []).map((w): Part => ({ part: `“${w}”`, without: `Without “${w}”`, miss: `Does not say “${w}”`, raw: w })),
      ...input.quick.map((q): Part => ({ part: `“${QUICK_WORD[q]}”`, without: `Without “${QUICK_WORD[q]}”`, miss: `Does not pass “${QUICK_WORD[q]}”`, raw: "", quick: q })),
    ];
    // One part alone: taking it away is everything open, which the page offers in its own words.
    const found = (parts.length > 1 ? parts : []).map((p) => {
      const taken = p.quick ? result.query : withoutFilter(result.query, p.raw);
      // Words that could not be lifted out as typed (a comma against them): the search is put together from the other parts.
      const next = p.quick || taken !== result.query ? taken : join(...parts.filter((x) => x !== p).map((x) => x.raw));
      const quick = p.quick ? input.quick.filter((x) => x !== p.quick) : [...input.quick];
      const r = again(next, quick);
      return { p, r, drop: { word: p.without, count: r.all.length, next, ...(p.quick ? { quick } : {}) } satisfies OppDrop };
    });
    // The closest: from the part whose leaving finds fewest first, one from each, then round again.
    const from = found.filter((f) => f.drop.count > 0).sort((a, b) => a.drop.count - b.drop.count);
    const near: OppRow[] = [];
    for (let i = 0; near.length < NEAR_SHOWN && from.some((f) => f.r.result.rows.length > i); i += 1)
      for (const f of from) {
        const row = f.r.result.rows[i];
        if (row && near.length < NEAR_SHOWN && !near.some((n) => n.id === row.id)) near.push({ ...toRow(row), miss: f.p.miss });
      }
    none = {
      parts: parts.length,
      drops: found.map((f) => f.drop),
      gone: parts.filter((p) => again(p.raw, p.quick ? [p.quick] : []).all.length === 0).map((p) => p.part),
      near,
    };
  }

  return {
    query: result.query,
    ...(input.browse && !result.query ? { browse: true } : {}),
    headline: none && none.parts > 1 ? `No open or forecast notice has ${ALL_PARTS[none.parts] ?? `all ${none.parts}`} parts.` : result.headline,
    // What was understood is shown as filters that can be taken away, so it is not said twice.
    notes: result.notes.filter((n) => !n.startsWith("Understood: ")),
    more: total - rows.length,
    keep: result.keep,
    filters: filters.map((f) => ({ label: f.label, raw: f.raw })),
    rows,
    ...(input.peek ? { changes: changes.slice(0, CHANGES_MAX) } : {}),
    ...(narrow.length ? { narrow } : {}),
    ...(none ? { none } : {}),
  };
}
