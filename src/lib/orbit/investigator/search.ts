/**
 * An investigator's own search (spec section 11, plan PR 10). Pure.
 *
 * Everything the sponsor lists as open or forecast, matched to them or not.
 * A notice that is not actionable now (its dates need checking, or no date is
 * ahead) and a forecast are listed with the reason, and without "I'm
 * interested": that is only offered for a notice someone could apply to.
 * It is PR 2's parser and search,
 * with no directory handed in: "for Maya" names nobody here, and no person
 * can be looked up from this page.
 *
 * Each result says how it relates to the person's own page, from what that
 * page already holds:
 *   - someone sent it to them;
 *   - Prospera found it for them;
 *   - they already said they are interested;
 *   - or nothing connects it with their record.
 *
 * It never says why something is not a match. An opportunity that is not on
 * their page has, almost always, simply not been assessed for them, and an
 * assessment's own reason was written for strategists.
 */
import { shortDate } from "@/lib/orbit/dates";
import type { CardFacts } from "@/lib/orbit/investigator/model";
import { wasTold } from "@/lib/orbit/investigator/model";
import { listedOpen, noticeStanding, passesFilter, type CatalogEntry, type CatalogIndex, type CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { factsLine, money } from "@/lib/orbit/opportunities/model";
import { parseSearch, type SearchFilter } from "@/lib/orbit/search/parse";
import { QUERY_MAX } from "@/lib/orbit/search/query";
import { groupTest, runSearch, titleHoldsAll } from "@/lib/orbit/search/run";
import { markSpans } from "@/lib/orbit/search/topic";

/** The most results shown for one search. */
export const SEARCH_SHOWN = 40;

export type Relation = "sent" | "found" | "said_yes" | "none";

export type SearchRow = {
  id: string;
  title: string;
  /** Where the searched words sit in the title, as [start, end) pairs. */
  marks: Array<[number, number]>;
  facts: string;
  /** The sponsor's page for the notice. Filled in by the caller, which reads the stored links for the rows shown. */
  noticeUrl: string | null;
  relation: Relation;
  relationLine: string;
  /** "I'm interested" is offered: nothing connects it with them yet. */
  canAsk: boolean;
  /** It has a card on their Today page. */
  onPage: boolean;
};

export type SearchResult = {
  query: string;
  headline: string;
  /** What was understood, corrected or could not be found, in sentences. */
  notes: string[];
  rows: SearchRow[];
  /** How many more matched than are shown. */
  more: number;
  /** The topic words, for "Keep looking for this". Null when the search had none. */
  keep: string | null;
};

const EMPTY: Omit<SearchResult, "query"> = { headline: "", notes: [], rows: [], more: 0, keep: null };

function relationOf(card: CardFacts | undefined, today: string, office: string): Pick<SearchRow, "relation" | "relationLine" | "canAsk" | "onPage"> {
  if (!card) return { relation: "none", relationLine: "Not matched to your record.", canAsk: true, onPage: false };
  const inv = card.invitation;
  if (inv) {
    const who = inv.senderName?.trim() || office;
    return { relation: "sent", relationLine: `${who} sent you this on ${shortDate(inv.sentAt, today)}. It is on your Today page.`, canAsk: false, onPage: true };
  }
  if (card.asked) {
    const yes = card.asked.answer === "interested";
    return { relation: yes ? "said_yes" : "none", relationLine: yes ? `You said you are interested on ${shortDate(card.asked.on, today)}. ${office} was told.` : `You asked about this, then changed your answer. It is on your Today page.`, canAsk: false, onPage: true };
  }
  if (card.own?.answer === "interested") return { relation: "said_yes", relationLine: `You said you are interested on ${shortDate(card.own.answeredAt, today)}. ${wasTold(card.own) ? `${office} was told.` : "No one was told."}`, canAsk: false, onPage: true };
  return { relation: "found", relationLine: `Close to your record. It is on your Today page.`, canAsk: false, onPage: true };
}

/** Pure. For a notice nobody could apply to now, the line that says so in place of "I'm interested". Null for an actionable notice. */
function notNowLine(n: CatalogNotice, today: string): string | null {
  const standing = noticeStanding(n);
  if (standing.actionability === "actionable") return null;
  if (standing.actionability === "forecast") return n.opens ? `A forecast: not open yet. ${n.opens >= today ? "Expected" : "Was expected"} to open about ${shortDate(n.opens, today)}.` : "A forecast: not open yet. The sponsor has not said when it opens.";
  const why = standing.reason ? `: ${standing.reason}` : "";
  return standing.actionability === "verify" ? `The sponsor lists this as open. Its dates are being checked${why}.` : `The sponsor lists this as open, and nothing can be sent in now${why}.`;
}

export type SearchInput = { index: CatalogIndex; today: string; /** Notices the campus lists as one per institution. */ limited: ReadonlySet<string>; cards: readonly CardFacts[]; office: string };

/** Pure. */
export const searchOpen = (rawQuery: string, input: SearchInput): SearchResult => runOpenSearch(rawQuery, input).result;

/**
 * Pure. The search itself, with what was understood as a filter beside it.
 * `narrow` takes the notices that match, in order, and gives back those to
 * show: the Opportunities page narrows and reorders all of them there, before
 * the list is cut to `SEARCH_SHOWN`. Without it the order is the search's own.
 */
export function runOpenSearch(rawQuery: string, input: SearchInput, narrow?: (notices: CatalogNotice[]) => CatalogNotice[], how: { /** With no words: everything open or forecast, to look through (owner's request, 2026-12-31). */ browse?: boolean; /** Of what answers the search, only these notices: the alert job asks for those that arrived since it last looked. */ only?: ReadonlySet<string>; /** Nothing where a word had to be corrected or not every word was found: an alert is sent for what was asked, not for what comes closest. */ strict?: boolean } = {}): { result: SearchResult; filters: SearchFilter[]; /** Every notice that answered, in order: the rows are the first of these. Read to count what narrowing would leave. */ all: CatalogNotice[] } {
  const query = rawQuery.replace(/\s+/g, " ").trim().slice(0, QUERY_MAX);
  const browsing = !query && how.browse === true;
  if (!query && !browsing) return { result: { query, ...EMPTY }, filters: [], all: [] };
  const { index, today } = input;

  // No directory: nobody can be named from this page.
  const parsed = parseSearch(query, { today, facets: index.facets, people: [], isCatalogWord: index.hasWord });
  const filters = parsed.filters.filter((f) => f.kind !== "person");
  const open = index.entries.filter((e) => listedOpen(e.notice));
  const passes = (e: CatalogEntry, f: SearchFilter) => passesFilter(e, f, { limited: input.limited, inRangeFor: () => new Set() });
  // Looking through everything asks for no word, so nothing is matched, corrected or left out.
  const run = browsing ? { list: open, matchers: [], corrected: [], partial: false } : runSearch<CatalogEntry>({ ...parsed, filters }, { items: open, text: (e) => e.text, passes, vocabulary: index.vocabulary });
  // A forecast answers the search when it passes the filters and holds every word, as on the office's list.
  const forecastTest = groupTest<CatalogEntry>(filters, passes);
  const forecasts = index.entries
    .filter((e) => e.notice.bucket === "forecasted" && forecastTest(e) && run.matchers.every((m) => m.test(e.text)))
    .sort((a, b) => (a.notice.opens ?? "9999").localeCompare(b.notice.opens ?? "9999") || a.notice.title.localeCompare(b.notice.title));

  const byId = new Map(input.cards.map((c) => [c.opportunityId, c]));
  const listed = [...run.list].sort((a, b) => {
    const t = Number(titleHoldsAll(b.notice.title, run.matchers)) - Number(titleHoldsAll(a.notice.title, run.matchers));
    if (t) return t;
    return (a.notice.due ?? "9999").localeCompare(b.notice.due ?? "9999") || a.notice.title.localeCompare(b.notice.title);
  });
  // What can be applied to comes first, then what the sponsor lists as open and cannot be applied to now, then forecasts.
  const actionable = (e: CatalogEntry) => noticeStanding(e.notice).actionability === "actionable";
  const loose = how.strict === true && (run.corrected.length > 0 || run.partial);
  const only = how.only;
  const matched = loose ? [] : [...listed.filter(actionable), ...listed.filter((e) => !actionable(e)), ...forecasts].map((e) => e.notice).filter((n) => !only || only.has(n.id));
  const ordered = narrow ? narrow(matched) : matched;

  const rows: SearchRow[] = ordered.slice(0, SEARCH_SHOWN).map((n) => {
    const facts = [factsLine(n, { limited: input.limited.has(n.id), today }), n.ceiling != null ? `Up to ${money(n.ceiling)}` : null, n.due ? `Due ${shortDate(n.due, today)}` : n.dueNote].filter(Boolean).join(" · ");
    const relation = relationOf(byId.get(n.id), today, input.office);
    const notNow = notNowLine(n, today);
    // Already on their page: that card's own line stands. Otherwise say why it cannot be asked about.
    return { id: n.id, title: n.title, marks: markSpans(n.title, run.matchers), facts, noticeUrl: null, ...(notNow && relation.relation === "none" ? { ...relation, relationLine: notNow, canAsk: false } : notNow ? { ...relation, canAsk: false } : relation) };
  });

  const total = ordered.length;
  const close = ordered.filter((n) => { const c = byId.get(n.id); return c && (c.invitation || !c.asked); }).length;
  const count = `${total.toLocaleString("en-US")} ${total === 1 ? "opportunity" : "opportunities"}`;
  const headline = total === 0 ? (browsing ? "Nothing is open or forecast just now." : "Nothing open or forecast matches that.") : `${count}${browsing ? " open or forecast" : ""}, ${close === 0 ? "none matched to your record" : `${close.toLocaleString("en-US")} close to your record`}.`;

  const notes: string[] = [];
  if (filters.length) notes.push(`Understood: ${filters.map((f) => f.label).join(", ")}.`);
  // A word only a forecast uses comes back as its own closest word: there is nothing to say about that.
  for (const c of run.corrected) if (c.to.toLowerCase() !== c.from.toLowerCase()) notes.push(`Nothing open uses “${c.from}”. Searched for “${c.to}” instead.`);
  if (run.partial) notes.push("Nothing open holds every word. These come closest.");

  return { result: { query, headline, notes, rows, more: Math.max(0, total - rows.length), keep: parsed.words.length ? parsed.words.join(" ") : null }, filters, all: ordered };
}
