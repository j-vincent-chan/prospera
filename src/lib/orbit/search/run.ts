/**
 * Running a parsed search over a list (spec §3). Pure and generic: the caller
 * says how an item answers a filter and what text it is searched by, so the
 * strategist's Opportunities and, later, the investigator's Search share it.
 *
 *   - Filters in the same group widen the search; groups narrow it.
 *   - Every topic word must be found. A word found nowhere in the list is
 *     matched to the closest word the list holds, and reported.
 *   - If nothing has every word, the items that come closest are returned and
 *     the result says so.
 */
import type { ParsedSearch, SearchFilter } from "@/lib/orbit/search/parse";
import { closestWord, vocabularyOf, wordMatcher } from "@/lib/orbit/search/topic";

export type Correction = { from: string; to: string };

export type SearchRun<T> = {
  /** Items that passed, in the order they came. */
  list: T[];
  /** True when nothing held every word and `list` is what came closest. */
  partial: boolean;
  corrected: Correction[];
  /** One test per topic word, after corrections: for marking titles. */
  matchers: RegExp[];
};

export type SearchSource<T> = {
  /** Everything searched. A word counts as "found nowhere" against all of it, not only what passed the filters. */
  items: readonly T[];
  /** The text an item is searched by, already lower case (`searchText`). */
  text: (item: T) => string;
  passes: (item: T, filter: SearchFilter) => boolean;
  /** Text outside `items` that also counts as holding a word, so it is not "corrected" away: a forecast's title, for one. */
  alsoKnown?: readonly string[];
  /** The list's words, when a caller already has them. Built on demand otherwise. */
  vocabulary?: () => readonly string[];
};

/** Pure. The test a set of filters makes: one of each group must pass. Filters that share a group widen; groups narrow. */
export function groupTest<T>(filters: readonly SearchFilter[], passes: (item: T, filter: SearchFilter) => boolean): (item: T) => boolean {
  const groups = new Map<string, SearchFilter[]>();
  for (const f of filters) groups.set(f.group, [...(groups.get(f.group) ?? []), f]);
  const list = Array.from(groups.values());
  return (item) => list.every((g) => g.some((f) => passes(item, f)));
}

/** Pure. */
export function runSearch<T>(parsed: ParsedSearch, source: SearchSource<T>): SearchRun<T> {
  const pass = parsed.filters.length ? source.items.filter(groupTest(parsed.filters, source.passes)) : [...source.items];

  const corrected: Correction[] = [];
  let vocabulary: readonly string[] | null = null;
  const matchers = parsed.words.map((word) => {
    const matcher = wordMatcher(word);
    if (word.length <= 3) return matcher;
    if (source.items.some((item) => matcher.test(source.text(item))) || source.alsoKnown?.some((t) => matcher.test(t))) return matcher;
    vocabulary ??= source.vocabulary ? source.vocabulary() : vocabularyOf(source.items.map(source.text));
    const closest = closestWord(word, vocabulary);
    if (!closest) return matcher;
    corrected.push({ from: word, to: closest });
    return wordMatcher(closest);
  });

  if (!matchers.length) return { list: pass, partial: false, corrected, matchers };

  const score = (item: T): number => {
    const text = source.text(item);
    let n = 0;
    for (const m of matchers) if (m.test(text)) n += 1;
    return n;
  };
  const scored = pass.map((item) => [score(item), item] as const);
  const all = scored.filter(([n]) => n === matchers.length).map(([, item]) => item);
  if (all.length || matchers.length < 2) return { list: all, partial: false, corrected, matchers };

  const best = Math.max(0, ...scored.map(([n]) => n));
  const closest = best > 0 ? scored.filter(([n]) => n === best).map(([, item]) => item) : [];
  return { list: closest, partial: closest.length > 0, corrected, matchers };
}

/** Pure. Whether a title alone holds every topic word: those come first in a list. */
export function titleHoldsAll(title: string, matchers: readonly RegExp[]): boolean {
  if (!matchers.length) return false;
  const low = title.toLowerCase().replace(/’/g, "'");
  return matchers.every((m) => m.test(low));
}
