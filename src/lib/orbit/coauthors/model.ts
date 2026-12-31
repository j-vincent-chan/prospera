/**
 * Everyone a person has written with, counted from the author lists of
 * their own accepted papers (owner's request, 2026-12-30). Pure.
 *
 * The Connections map joins only the investigators Atlas holds. This counts
 * every name on the person's papers, wherever that co-author works.
 *
 *   - **A name is what PubMed prints**: a family name and initials. Nothing
 *     here knows who the person behind a name is. Two people who share a
 *     name are counted as one, and one person printed two ways is counted
 *     as two. The page says so.
 *   - **A first name only changes how a row is written.** PubMed's full
 *     record of a paper usually gives one. It is shown where the papers
 *     that give one agree on it, and never where they differ: two first
 *     names under one family name and initials are two people, and the row
 *     then keeps the initials rather than name one of them.
 *   - **Only the person's counted papers** are read: the ones Atlas accepts
 *     as theirs. A paper whose author list has not been read is left out and
 *     counted as missing, never guessed.
 *   - **A paper with more than `BIG_PAPER` authors is left out.** A
 *     consortium paper would put hundreds of names on the list who have
 *     never worked with the person.
 *   - The person is taken off their own list by family name and first
 *     initial, and so is a name on most of their papers that is theirs
 *     printed another way: other initials, or part of a longer family name.
 *
 * No fit, no score, nothing about opportunities.
 */
import { buildCoAuthorMap, type CoAuthorMap } from "@/lib/orbit/coauthors/map";

/**
 * The authors of one paper, in its order. `count` is how many the paper
 * lists, whatever was kept. `full` is the same people by their full name,
 * one for each of `authors` and "" where PubMed gives initials only. Left
 * out or null: the paper's full record has not been read.
 */
export type PaperAuthors = { authors: readonly string[]; count: number; full?: readonly string[] | null };

/** What is read of one of the person's own papers. */
export type OwnPaper = { pmid: string; year: number | null; led: boolean; /** The theme of the person's work it is in, for the map. Left out or negative: none. */ theme?: number | null };

export type CoAuthorRow = {
  /** The name without case or accents: one row for each. */
  key: string;
  /** The name the page writes: with the first name where the papers agree on one ("Inês Duarte"), and as PubMed prints it where they do not. */
  name: string;
  /** As PubMed prints it: "Duarte I". It is what tells one row from another. */
  printed: string;
  papers: number;
  /** "2014 to 2026" · "2021" · null where no paper together has a year. */
  years: string | null;
  /** Papers together since `since`. */
  recent: number;
  /** Papers together on which this co-author is the first or the last author listed. */
  theyLed: number;
  /** Papers together that the person led. */
  youLed: number;
  /** The papers together, newest first, at most `ROW_PAPERS`. */
  pmids: string[];
  pmidsMore: number;
};

export type CoAuthorsView = {
  /** "none": the person has no counted paper. "unread": no author list has been read for any of them. */
  state: "ready" | "none" | "unread";
  /** "412 people have written with you, across 81 of your 86 papers." */
  line: string;
  /** What was left out, each as a sentence. */
  notes: string[];
  /** The first year counted as recent. */
  since: number;
  /** The most frequent first, at most `MAX_ROWS`. */
  rows: CoAuthorRow[];
  /** How many more co-authors there are than rows. */
  more: number;
  /** The ones written with most, set round the person. Null where there are too few to draw. */
  map: CoAuthorMap | null;
};

export const BIG_PAPER = 50;
export const MAX_ROWS = 300;
export const ROW_PAPERS = 40;
const RECENT_YEARS = 2;

export const CO_AUTHOR_CAUTION = "People are told apart by the family name and initials PubMed prints: two people who share those are counted as one, and one person printed two ways is counted as two. A first name is shown where the papers that give one agree on it.";

/** "12 papers together, 2014 to 2026 · 3 since 2024". */
export function togetherLine(row: Pick<CoAuthorRow, "papers" | "years" | "recent">, since: number): string {
  return [`${count(row.papers, "paper")} together${row.years ? `, ${row.years}` : ""}`, row.recent ? `${n(row.recent)} since ${since}` : null].filter(Boolean).join(" · ");
}

const plain = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 '-]/g, " ").replace(/\s+/g, " ").trim();
const n = (v: number): string => v.toLocaleString("en-US");
const count = (v: number, one: string, many = `${one}s`): string => `${n(v)} ${v === 1 ? one : many}`;

/** "Duarte I" → the family name ("duarte") and the initials ("i"). The initials are the last word where it is one to four letters. */
export function nameParts(printed: string): { family: string; initials: string } {
  const words = plain(printed).split(" ").filter(Boolean);
  const last = words[words.length - 1] ?? "";
  if (words.length > 1 && /^[a-z]{1,4}$/.test(last) && /^[A-Z]{1,4}$/.test((printed.trim().split(/\s+/).pop() ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, ""))) return { family: words.slice(0, -1).join(" "), initials: last };
  return { family: words.join(" "), initials: "" };
}

/** Whose list it is: "Maya Chen" and "Chen, Maya" both give the family name "chen" and the first initial "m". */
export function selfOf(name: string): { family: string; initial: string } {
  const [before, after] = name.split(",").map((s) => s.trim());
  const given = after ? after : (before ?? "").split(/\s+/).slice(0, -1).join(" ");
  const family = after ? (before ?? "") : ((before ?? "").split(/\s+/).pop() ?? "");
  return { family: plain(family), initial: plain(given).charAt(0) };
}

/** Whether a printed name is the person themself: the same family name (or one that ends with it, "van der Berg"), and the same first initial. */
export function isSelf(printed: string, self: { family: string; initial: string }): boolean {
  if (!self.family) return false;
  const { family, initials } = nameParts(printed);
  const same = family === self.family || family.endsWith(` ${self.family}`) || family.endsWith(`-${self.family}`);
  return same && (!self.initial || !initials || initials.charAt(0) === self.initial);
}

/** Pure. */
export function buildCoAuthors(input: { /** The person's name, to take them off their own list. */ name: string; today: string; papers: readonly OwnPaper[]; /** By PubMed number. Null: the lists could not be read at all. */ authors: ReadonlyMap<string, PaperAuthors> | null }): CoAuthorsView {
  const since = Number(input.today.slice(0, 4)) - RECENT_YEARS;
  const papers = input.papers;
  const empty = (state: CoAuthorsView["state"], line: string): CoAuthorsView => ({ state, line, notes: [], since, rows: [], more: 0, map: null });
  if (!papers.length) return empty("none", "No paper of yours is on file, so there are no co-authors to count.");
  if (!input.authors) return empty("unread", "The author lists of your papers could not be read just now. Please try again in a little while.");

  const self = selfOf(input.name);
  type Tally = { name: string; rows: Array<{ pmid: string; year: number | null }>; theyLed: number; youLed: number; themes: Map<number, number>; /** Each full name the papers give, and on how many. */ full: Map<string, number> };
  const tally = new Map<string, Tally>();
  /** The co-authors on each paper that was read, for the map's lines. */
  const together: string[][] = [];
  let read = 0;
  let missing = 0;
  let big = 0;
  for (const paper of papers) {
    const listed = input.authors.get(paper.pmid);
    if (!listed) {
      missing += 1;
      continue;
    }
    if (listed.count > BIG_PAPER || listed.authors.length > BIG_PAPER) {
      big += 1;
      continue;
    }
    read += 1;
    const whole = listed.authors.length === listed.count;
    const full = listed.full && listed.full.length === listed.authors.length ? listed.full : null;
    const seen = new Set<string>();
    listed.authors.forEach((printed, at) => {
      const name = printed.replace(/\s+/g, " ").trim();
      const key = plain(name);
      if (!key || seen.has(key) || isSelf(name, self)) return;
      seen.add(key);
      const t = tally.get(key) ?? { name, rows: [], theyLed: 0, youLed: 0, themes: new Map<number, number>(), full: new Map<string, number>() };
      t.rows.push({ pmid: paper.pmid, year: paper.year });
      const given = (full?.[at] ?? "").replace(/\s+/g, " ").trim();
      if (given) t.full.set(given, (t.full.get(given) ?? 0) + 1);
      if (paper.theme != null && paper.theme >= 0) t.themes.set(paper.theme, (t.themes.get(paper.theme) ?? 0) + 1);
      if (whole && (at === 0 || at === listed.authors.length - 1)) t.theyLed += 1;
      if (paper.led) t.youLed += 1;
      tally.set(key, t);
    });
    together.push(Array.from(seen));
  }
  if (!read && !big) return empty("unread", "The author lists of your papers have not been read yet, so your co-authors cannot be counted.");

  // The person printed another way, on most of their own papers: the same family name with other initials ("Chen KM" for someone who goes by
  // a middle name), or the same first initial with part of a longer family name ("Ashouri J" for Ashouri-Sinha, "Gonzalez H" for Gonzalez Velozo).
  if (read >= 5) {
    const own = new Set(plain(input.name.replace(",", " ")).split(/[ -]/).filter((w) => w.length > 1));
    for (const [key, t] of tally) {
      if (t.rows.length <= read * 0.6) continue;
      const { family, initials } = nameParts(t.name);
      if (family === self.family || (initials.charAt(0) === self.initial && family.split(/[ -]/).some((w) => own.has(w)))) tally.delete(key);
    }
  }

  const all = Array.from(tally.entries(), ([key, t]): CoAuthorRow => {
    const rows = [...t.rows].sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || b.pmid.localeCompare(a.pmid));
    const years = rows.flatMap((r) => (r.year ? [r.year] : []));
    const [from, to] = [Math.min(...years), Math.max(...years)];
    return {
      key,
      name: agreedFullName(t.full) ?? t.name,
      printed: t.name,
      papers: rows.length,
      years: years.length ? (from === to ? String(from) : `${from} to ${to}`) : null,
      recent: rows.filter((r) => (r.year ?? 0) >= since).length,
      theyLed: t.theyLed,
      youLed: t.youLed,
      pmids: rows.slice(0, ROW_PAPERS).map((r) => r.pmid),
      pmidsMore: Math.max(0, rows.length - ROW_PAPERS),
    };
  }).sort((a, b) => b.papers - a.papers || b.recent - a.recent || a.printed.localeCompare(b.printed));

  const notes: string[] = [];
  if (missing) notes.push(`${count(missing, "paper is", "papers are")} not counted: ${missing === 1 ? "its author list has" : "their author lists have"} not been read yet.`);
  if (big) notes.push(`${count(big, "paper", "papers")} with more than ${BIG_PAPER} authors ${big === 1 ? "is" : "are"} left out, so that a large study group does not fill the list.`);
  const line = all.length
    ? `${count(all.length, "person has", "people have")} written with you, across ${read === papers.length ? `your ${count(read, "paper")}` : `${n(read)} of your ${count(papers.length, "paper")}`}.`
    : `No co-author is listed on ${read === 1 ? "the one paper" : `the ${n(read)} papers`} that could be read.`;
  const map = buildCoAuthorMap({ people: all.map((r) => ({ key: r.key, name: r.name, printed: r.printed, papers: r.papers, themes: tally.get(r.key)!.themes })), papers: together });
  return { state: "ready", line, notes, since, rows: all.slice(0, MAX_ROWS), more: Math.max(0, all.length - MAX_ROWS), map };
}

/** Pure. What PubMed's summary of a paper says of its authors, in the shape that is kept. Names past `KEEP` are not kept: such a paper is never counted. */
export const KEEP = 200;
export function authorsFromSummary(record: unknown): { authors: string[]; collectives: string[]; count: number } {
  const listed = Array.isArray((record as { authors?: unknown } | null)?.authors) ? ((record as { authors: unknown[] }).authors as Array<{ name?: unknown; authtype?: unknown } | null>) : [];
  const names = (type: string) => listed.flatMap((a) => (typeof a?.name === "string" && a.name.trim() && (a.authtype ?? "Author") === type ? [a.name.replace(/\s+/g, " ").trim().slice(0, 120)] : []));
  const people = names("Author");
  return { authors: people.length > KEEP ? [] : people, collectives: names("CollectiveName").slice(0, 20), count: people.length };
}

/** A first name written out, not initials: some word of it has two letters or more and is not all capitals ("Maya", "J Michael", "Wei-Ting"; not "M", "MK", "J-P"). */
const writtenOut = (given: string): boolean => given.split(/\s+/).some((w) => w.replace(/[^\p{L}]/gu, "").length > 1 && w !== w.toUpperCase());

/**
 * Pure. The full names of a paper's authors, one for each name that was
 * kept from PubMed's summary and in the same order, from the authors of its
 * full record. "" where the record gives initials only, or where the two do
 * not line up: a full name is put beside a kept name only where the family
 * name and the first initial are the same, so a name is never moved onto
 * someone else.
 */
export function alignFullNames(authors: readonly string[], record: ReadonlyArray<{ lastName: string; foreName: string }>): string[] {
  let at = 0;
  return authors.map((printed) => {
    const want = plain(printed);
    const { initials } = nameParts(printed);
    // The two lists are the same people in the same order. A few places of slack cover an entry one of them leaves out.
    for (let j = at; j < Math.min(record.length, at + 4); j += 1) {
      const family = plain(record[j]!.lastName);
      if (!family || !(want === family || want.startsWith(`${family} `))) continue;
      at = j + 1;
      const given = record[j]!.foreName.replace(/\b(\p{Lu})\./gu, "$1").replace(/\s+/g, " ").trim();
      if (!writtenOut(given) || (initials && plain(given).charAt(0) !== initials.charAt(0))) return "";
      return `${given} ${record[j]!.lastName.replace(/\s+/g, " ").trim()}`.slice(0, 160);
    }
    return "";
  });
}

/**
 * Pure. The full name to write for one co-author, from each full name their
 * papers give and on how many: the one given most often. Null where no
 * paper gives one, or where the papers give different first names, which is
 * two people under one family name and initials.
 */
export function agreedFullName(forms: ReadonlyMap<string, number>): string | null {
  const first = (form: string): string => plain(form).split(" ")[0] ?? "";
  const all = Array.from(forms.keys());
  if (!all.length) return null;
  // "J Michael" and "John Michael" agree; "Ming" and "Mei" do not.
  const agree = (a: string, b: string): boolean => a === b || (a.length === 1 && b.startsWith(a)) || (b.length === 1 && a.startsWith(b));
  if (!all.every((f) => agree(first(f), first(all[0]!)))) return null;
  return all.sort((a, b) => forms.get(b)! - forms.get(a)! || b.length - a.length || a.localeCompare(b))[0]!;
}
