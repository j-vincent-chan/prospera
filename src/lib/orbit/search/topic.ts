/**
 * Matching a topic by its words (spec §3: "Topic matching starts with words
 * and a short synonym list"). Pure.
 *
 * A word matches where the text holds a word that starts with its stem, or,
 * for the few words on the synonym list, one of the words listed for it.
 * A word found nowhere is matched to the closest word the catalog does hold,
 * and the page says so. Nothing here reads meaning: that is a later decision
 * (Decisions, open item 6).
 */

/** Words that say nothing about the topic. */
export const STOP_WORDS: ReadonlySet<string> = new Set(
  "a an and the of in on for to with from by or any all grant grants funding opportunity opportunities award awards notice notices about that is are me my our find show open due call calls who which may can related research study studies".split(" "),
);

/** The short synonym list: [the words a person types, the word starts they stand for]. Kept in this one place. */
const SYNONYMS: ReadonlyArray<readonly [typed: string, stands: string]> = [
  ["t1d", "type 1 diabetes"],
  ["kid|kids|children|child|pediatric|paediatric", "child|pediatric|adolescent"],
  ["heart|cardiac|cardiovascular", "heart|cardi|blood pressure"],
  ["cancer|oncology|tumor|tumour", "cancer|tumor|leukemia"],
  ["brain|neuro|neurological", "brain|neuro|parkinson|epilep|stroke|migraine|als|dementia|alzheimer"],
  ["dementia|alzheimers", "dementia|alzheimer"],
  ["addiction|substance", "opioid|nicotine|stimulant|addiction"],
  ["tregs?", "regulatory t cell"],
  ["climate", "climate|wildfire|flood|carbon"],
  ["ai|ml", "machine learning|data science|digital"],
];
const SYNONYM_RES = SYNONYMS.map(([typed, stands]) => [new RegExp(`^(?:${typed})$`), stands] as const);

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Pure. A word without its common ending, when at least four letters are left: "studies" and "study" meet at "stud". */
export function stem(word: string): string {
  const s = word.replace(/(ies|ity|ing|es|al|s)$/, "");
  return s.length >= 4 ? s : word;
}

/** Pure. Text as it is searched: lower case, straight apostrophes. */
export function searchText(parts: ReadonlyArray<string | null | undefined>): string {
  return parts.filter(Boolean).join(" ").toLowerCase().replace(/’/g, "'");
}

/** Pure. The test for one topic word. */
export function wordMatcher(word: string): RegExp {
  const synonym = SYNONYM_RES.find(([typed]) => typed.test(word));
  return new RegExp(synonym ? `\\b(?:${synonym[1]})` : `\\b${escapeRe(stem(word))}`);
}

/** Pure. Edit distance with swaps of neighbors counted once ("diabetis", "daibetes"). Nine when the lengths alone rule a match out. */
export function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let before: number[] = [];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j]!, before[j - 2]! + 1);
    }
    before = prev;
    prev = row;
  }
  return prev[b.length]!;
}

/** Pure. The words of four letters or more that a set of texts holds, for the closest-word lookup. */
export function vocabularyOf(texts: Iterable<string>): string[] {
  const words = new Set<string>();
  for (const text of texts) for (const w of text.split(/[^a-z']+/)) if (w.length > 3) words.add(w);
  return Array.from(words);
}

/** Pure. The closest word in the vocabulary: within one edit, or two for a word of eight letters or more. Null when nothing is that close, and for a word of three letters or fewer. */
export function closestWord(word: string, vocabulary: readonly string[]): string | null {
  if (word.length <= 3) return null;
  let best: string | null = null;
  let bound = word.length > 7 ? 3 : 2;
  for (const candidate of vocabulary) {
    const d = editDistance(word, candidate);
    if (d < bound) {
      bound = d;
      best = candidate;
    }
  }
  return best;
}

/** Pure. Where the topic words sit in a title, as [start, end) pairs in order, for marking them. Overlaps are dropped. */
export function markSpans(title: string, matchers: readonly RegExp[]): Array<[number, number]> {
  if (!matchers.length) return [];
  const low = title.toLowerCase().replace(/’/g, "'");
  const spans: Array<[number, number]> = [];
  for (const r of matchers) {
    const m = low.match(new RegExp(`${r.source}[\\w']*`));
    if (m && m.index != null) spans.push([m.index, m.index + m[0].length]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [];
  let end = 0;
  for (const span of spans) {
    if (span[0] < end) continue;
    out.push(span);
    end = span[1];
  }
  return out;
}
