/**
 * An investigator's own search (spec section 11, plan PR 10). Pure.
 *
 * Everything open, matched to them or not. It is PR 2's parser and search,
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
import { passesFilter, type CatalogEntry, type CatalogIndex } from "@/lib/orbit/opportunities/catalog";
import { factsLine, money } from "@/lib/orbit/opportunities/model";
import { parseSearch } from "@/lib/orbit/search/parse";
import { QUERY_MAX } from "@/lib/orbit/search/query";
import { runSearch, titleHoldsAll } from "@/lib/orbit/search/run";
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
  /** It has a card on their For you page. */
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
    return { relation: "sent", relationLine: `${who} sent you this on ${shortDate(inv.sentAt, today)}. It is on your For you page.`, canAsk: false, onPage: true };
  }
  if (card.asked) {
    const yes = card.asked.answer === "interested";
    return { relation: yes ? "said_yes" : "none", relationLine: yes ? `You said you are interested on ${shortDate(card.asked.on, today)}. ${office} was told.` : "You asked about this, then changed your answer. It is on your For you page.", canAsk: false, onPage: true };
  }
  if (card.own?.answer === "interested") return { relation: "said_yes", relationLine: `You said you are interested on ${shortDate(card.own.answeredAt, today)}. ${office} was told.`, canAsk: false, onPage: true };
  return { relation: "found", relationLine: "Close to your record. It is on your For you page.", canAsk: false, onPage: true };
}

/** Pure. */
export function searchOpen(
  rawQuery: string,
  input: { index: CatalogIndex; today: string; /** Notices the campus lists as one per institution. */ limited: ReadonlySet<string>; cards: readonly CardFacts[]; office: string },
): SearchResult {
  const query = rawQuery.replace(/\s+/g, " ").trim().slice(0, QUERY_MAX);
  if (!query) return { query, ...EMPTY };
  const { index, today } = input;

  // No directory: nobody can be named from this page.
  const parsed = parseSearch(query, { today, facets: index.facets, people: [], isCatalogWord: index.hasWord });
  const filters = parsed.filters.filter((f) => f.kind !== "person");
  const open = index.entries.filter((e) => e.notice.bucket === "open");
  const run = runSearch<CatalogEntry>(
    { ...parsed, filters },
    { items: open, text: (e) => e.text, passes: (e, f) => passesFilter(e, f, { limited: input.limited, inRangeFor: () => new Set() }), vocabulary: index.vocabulary },
  );

  const byId = new Map(input.cards.map((c) => [c.opportunityId, c]));
  const ordered = [...run.list].sort((a, b) => {
    const t = Number(titleHoldsAll(b.notice.title, run.matchers)) - Number(titleHoldsAll(a.notice.title, run.matchers));
    if (t) return t;
    return (a.notice.due ?? "9999").localeCompare(b.notice.due ?? "9999") || a.notice.title.localeCompare(b.notice.title);
  });

  const rows: SearchRow[] = ordered.slice(0, SEARCH_SHOWN).map((e) => {
    const n = e.notice;
    const facts = [factsLine(n, { limited: input.limited.has(n.id), today }), n.ceiling != null ? `Up to ${money(n.ceiling)}` : null, n.due ? `Due ${shortDate(n.due, today)}` : n.dueNote].filter(Boolean).join(" · ");
    return { id: n.id, title: n.title, marks: markSpans(n.title, run.matchers), facts, noticeUrl: null, ...relationOf(byId.get(n.id), today, input.office) };
  });

  const total = ordered.length;
  const close = ordered.filter((e) => { const c = byId.get(e.notice.id); return c && (c.invitation || !c.asked); }).length;
  const count = `${total.toLocaleString("en-US")} ${total === 1 ? "opportunity" : "opportunities"}`;
  const headline = total === 0 ? "Nothing open matches that." : `${count}, ${close === 0 ? "none matched to your record" : `${close.toLocaleString("en-US")} close to your record`}.`;

  const notes: string[] = [];
  if (filters.length) notes.push(`Understood: ${filters.map((f) => f.label).join(", ")}.`);
  for (const c of run.corrected) notes.push(`Nothing open uses “${c.from}”. Searched for “${c.to}” instead.`);
  if (run.partial) notes.push("Nothing open holds every word. These come closest.");

  return { query, headline, notes, rows, more: Math.max(0, total - rows.length), keep: parsed.words.length ? parsed.words.join(" ") : null };
}
