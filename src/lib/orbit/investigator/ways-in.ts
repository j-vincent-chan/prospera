/**
 * The ways into everything open, for a person who has typed nothing yet
 * (search redesign, step 3): their own themes, the months ahead, who funds,
 * the kinds of award, what a notice asks of them, and their saved searches,
 * each with the number of open or forecast notices it leads to. Pure.
 *
 * Every way is a search in words, and its number is that search run: the
 * one a press then runs, with the words put in the field where the person
 * can change them. So a count and the list it opens cannot disagree. The
 * catalog is in memory, so each is a pass over it and nothing is read.
 *
 * A theme is searched for by its own name and nothing else. Measured on the
 * live catalog (2026-12-31, 207 people, 603 named themes): a theme's
 * subjects, matched as well, reached more people (137 against 76) but
 * brought in notices about something else, a "Sexual Behavior" subject
 * finding a child-protection programme. The name alone finds less and says
 * exactly what it found: notices that use those words, as a search typed by
 * hand would. A theme no open notice names is not listed. It is words
 * shared, not a reading of fit.
 */
import type { Rgb } from "@/lib/orbit/atlas/geometry";
import type { HolidayCalendar } from "@/lib/orbit/dates";
import type { InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { searchMyOpportunities } from "@/lib/orbit/investigator/opportunities";
import type { SavedSearch } from "@/lib/orbit/investigator/saved-searches";
import { listedOpen, type CatalogIndex } from "@/lib/orbit/opportunities/catalog";
import type { ResearchRecord } from "@/lib/orbit/people/research";

/** A theme whose name more than this share of everything open uses ("Health") is not a way in. */
export const TOO_COMMON = 0.05;
const THEMES_MAX = 6;
const MONTHS_AHEAD = 6;
const SPONSORS_MAX = 5;
const KINDS_MAX = 5;
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
/** What a notice asks of the person, in the words the search reads as that one filter. */
const ASKS: ReadonlyArray<[word: string, query: string]> = [
  ["For early-career investigators", "early career"],
  ["Letter of intent first", "letter of intent"],
  ["No clinical trial", "no clinical trial"],
  ["$250,000 or more", "over $250k"],
  ["One per institution", "one per institution"],
];
/** Words a subject heading carries that a notice's title does not ("Diabetes Mellitus, Type 1"). */
const HEADING_ONLY: ReadonlySet<string> = new Set(["mellitus"]);
/** A subject heading's word for what notices call something else. */
const HEADING_AS: Readonly<Record<string, string>> = { neoplasm: "cancer", neoplasms: "cancer" };

/** One press: what it is called, the words it searches for, and how many it finds. */
export type Way = { word: string; count: number; query: string };
export type ThemeWay = Way & { k: number; rgb: Rgb | null; papers: number; /** "Due Jan 29", the nearest date among them. */ soonest: string | null };

export type WaysIn = {
  /** What the sponsors list as open, and the forecasts beside them: together, everything a search covers. */
  open: number;
  forecast: number;
  /** Their themes that an open notice names, the most papers first. */
  themes: ThemeWay[];
  /** How many each saved search finds today, by its id. Null where saved searches are not kept, or for someone looking. */
  saved: Record<string, number> | null;
  /** The months ahead, from the first with something due, then what is due after them. A month with nothing due between two others is still listed, so the run reads as one. */
  months: Array<Way & { /** "Jan", or "Later". */ short: string }>;
  sponsors: Way[];
  /** Kinds of award, the most named first. */
  kinds: Way[];
  /** What a notice asks of the person. */
  asks: Way[];
};

export type WaysInput = { index: CatalogIndex; limited: ReadonlySet<string>; facts: InvestigatorFacts; calendar: HolidayCalendar; /** Their research record, where there is one. */ record: Pick<ResearchRecord, "themes" | "papers"> | null; saved: readonly SavedSearch[] | null };

/** Pure. A theme's name as words to search for: "Type 1 Diabetes Mellitus" is "type 1 diabetes", "Breast Neoplasms" is "breast cancer". */
export function themeWords(name: string): string {
  return name
    .toLowerCase()
    .split(/[^a-z0-9']+/)
    .filter((w) => w && !HEADING_ONLY.has(w))
    .map((w) => HEADING_AS[w] ?? w)
    .join(" ");
}

/** Pure. */
export function buildWaysIn(input: WaysInput): WaysIn {
  const { index, limited, facts, calendar } = input;
  const ask = (query: string, how: { soon?: boolean; browse?: boolean } = {}) => searchMyOpportunities(query, { index, limited, facts, calendar, quick: [], order: how.soon ? "soon" : "first", browse: how.browse });
  const totalOf = (r: { rows: unknown[]; more: number }) => r.rows.length + r.more;
  /** Offered only where the words are read as one filter and nothing else: then the press shows exactly what was counted. */
  const filterOnly = (query: string): number | null => {
    const r = ask(query);
    return r.filters.length === 1 && !r.keep ? totalOf(r) : null;
  };

  // Counted as a search with no words counts it, so "Browse all" opens that many.
  const all = totalOf(ask("", { browse: true }));
  const forecast = Math.min(all, index.entries.filter((e) => e.notice.bucket === "forecasted" && !listedOpen(e.notice)).length);

  // ---- Their own themes: each searched for by its name
  const papers = new Map<number, number>();
  for (const p of input.record?.papers ?? []) if (p.k >= 0 && !p.uncounted) papers.set(p.k, (papers.get(p.k) ?? 0) + 1);
  const themes: ThemeWay[] = (input.record?.themes ?? [])
    .flatMap((t, k): ThemeWay[] => {
      const query = themeWords(t.name);
      if (t.other || !(papers.get(k) ?? 0) || !query) return [];
      const r = ask(query, { soon: true });
      const count = totalOf(r);
      // A note means a word was swapped for a near one, a word was read as a filter, or not every word was found: then the number would not be of this theme.
      if (!count || r.notes.length || count > all * TOO_COMMON) return [];
      return [{ k, word: t.name, query, rgb: t.rgb ?? null, papers: papers.get(k)!, count, soonest: r.rows.find((row) => row.days != null)?.date ?? null }];
    })
    .sort((a, b) => b.papers - a.papers)
    .slice(0, THEMES_MAX);

  // ---- The months ahead, and what comes after them
  const month = Number(facts.today.slice(5, 7)) - 1;
  const ahead = Array.from({ length: MONTHS_AHEAD }, (_, i) => MONTH[(month + i) % 12]!);
  const months: WaysIn["months"] = ahead.map((name) => ({ word: `Due in ${name}`, short: name.slice(0, 3), count: filterOnly(`due in ${name}`) ?? 0, query: `due in ${name}` }));
  // At a month's end nothing is left due in it: the run starts at the first month with something.
  while (months.length > 1 && !months[0]!.count) months.shift();
  const last = ahead[ahead.length - 1]!;
  const later = filterOnly(`due after ${last}`);
  if (later) months.push({ word: `Due after ${last}`, short: "Later", count: later, query: `due after ${last}` });

  // ---- Who funds, and the kinds of award: the ones most notices name, each counted as a search counts it
  const tally = (of: (e: CatalogIndex["entries"][number]) => readonly string[]) => {
    const n = new Map<string, number>();
    for (const e of index.entries) if (listedOpen(e.notice) || e.notice.bucket === "forecasted") for (const key of of(e)) n.set(key, (n.get(key) ?? 0) + 1);
    return Array.from(n.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([key]) => [key, key] as [string, string]);
  };
  const ways = (each: ReadonlyArray<[word: string, query: string]>, most: number): Way[] => {
    const out: Way[] = [];
    for (const [word, query] of each) {
      if (out.length >= most) break;
      const count = filterOnly(query);
      if (count) out.push({ word, count, query });
    }
    return out;
  };
  const sponsors = [...ways(tally((e) => [e.notice.funder]), SPONSORS_MAX), ...ways([["Foundations and societies", "foundations"]], 1)].sort((a, b) => b.count - a.count);
  const kinds = ways(tally((e) => e.codes), KINDS_MAX);
  const asks = ways(ASKS, ASKS.length);

  const saved = input.saved ? Object.fromEntries(input.saved.map((s) => [s.id, totalOf(ask(s.query))])) : null;

  return { open: all - forecast, forecast, themes, saved, months, sponsors, kinds, asks };
}
