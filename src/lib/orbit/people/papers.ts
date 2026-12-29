/**
 * The papers on a person's Research section (profile spec, section 7). Pure:
 * records in, rows out. No database, no network, no model.
 *
 *   - "Supports": a paper says it supports a notice only where the stored
 *     answer for a notice in the person's list cites that paper, and the two
 *     are matched by PubMed number. Never by title.
 *   - "Read these first": the papers those answers cite, the most cited
 *     first, then the newest paper the person led in each theme.
 *
 * Nothing here judges a paper. Which papers an answer cites was decided when
 * the notice was read against the record, and is stored.
 */
import { READ_FIRST_MOST, SUPPORTS_SHOWN, SUPPORT_TITLE_CHARS } from "@/lib/orbit/people/profile-rules";
import type { RaiseView } from "@/lib/orbit/people/raise";
import type { ResearchView } from "@/lib/orbit/people/research";

/** A notice in the person's list, and what its stored answer cites: papers by PubMed number, awards by NIH number, trials by registry number. */
export type ListedNotice = { opportunityId: string; title: string; href: string; pmids: readonly string[]; awards?: readonly string[]; trials?: readonly string[] };

/** One notice a paper supports. `short` is the notice's own title, cut to fit a line. */
export type Support = { opportunityId: string; title: string; short: string; href: string };

export type PaperRow = {
  pmid: string;
  year: number | null;
  title: string;
  journal: string | null;
  theme: string;
  themeK: number;
  /** The person's part in the paper, in plain words: "Senior author". */
  part: string;
  led: boolean;
  /** "Not counted" on a correction notice or a retracted paper. */
  note: string | null;
  /** "Corrected by Maya, Dec 28", where the person changed it on their own record page. */
  corrected?: string;
  /** The listed notices whose stored answer cites this paper, at most `SUPPORTS_SHOWN`. */
  supports: Support[];
  /** How many more there are than are named. */
  supportsMore: number;
  /** In "Read these first" as the newest paper the person led in its theme, and not because an answer cites it. */
  recent: boolean;
};

export type PapersView = {
  /** Every paper on record, the newest first. */
  rows: PaperRow[];
  /** "Read these first": at most `READ_FIRST_MOST`. Empty where nothing is cited and nothing was led. */
  first: PaperRow[];
  counts: { first: number; led: number; all: number };
  /** "120 accepted papers, 2010 to 2026. Maya led 48 as first, senior or only author." */
  line: string;
  /** Why the papers under "Read these first" are there. */
  firstLine: string;
  /** The parts that occur, for the filter, in a fixed order. */
  parts: string[];
  /** The themes that occur, for the filter, in the order of the theme list. */
  themes: Array<{ k: number; name: string }>;
};

const PART_WORD: Record<string, string> = {
  "First author": "First author",
  "Last author": "Senior author",
  "Sole author": "Only author",
  "Co-author": "Co-author",
  "Group member": "Named in the study group",
};
/** Said where Atlas has not confirmed the person's place among the authors. */
export const PART_UNKNOWN = "Not confirmed";
const PART_ORDER = [...Object.values(PART_WORD), PART_UNKNOWN];

/** Pure. Atlas's word for a person's place on a paper, in the profile's plain words. */
export const partWord = (role: string | null | undefined): string => PART_WORD[role ?? ""] ?? PART_UNKNOWN;

/**
 * Pure. A notice's own title, cut to fit a line: whole words up to `max`
 * characters, then an ellipsis. The words are the notice's. Nothing is
 * rewritten.
 */
export function shortTitle(title: string, max: number = SUPPORT_TITLE_CHARS): string {
  const t = title.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(" ");
  // The cut may fall exactly at the end of a word: that word is whole, and is kept.
  const kept = (t[max] !== " " && space >= max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.(\-–—]+$/, "");
  return `${kept}…`;
}

/**
 * Pure. The notices in the person's list, in the list's order, each with the
 * PubMed numbers its stored answer cites. A notice with no stored answer
 * read for it cites nothing.
 */
export function listedNotices(raise: Pick<RaiseView, "groups">, cites: ReadonlyMap<string, readonly string[]>, records?: ReadonlyMap<string, { awards: readonly string[]; trials: readonly string[] }>): ListedNotice[] {
  const seen = new Set<string>();
  const out: ListedNotice[] = [];
  for (const g of raise.groups)
    for (const r of g.rows) {
      if (seen.has(r.opportunityId)) continue;
      seen.add(r.opportunityId);
      out.push({ opportunityId: r.opportunityId, title: r.title, href: r.evidenceHref, pmids: cites.get(r.opportunityId) ?? [], awards: records?.get(r.opportunityId)?.awards ?? [], trials: records?.get(r.opportunityId)?.trials ?? [] });
    }
  return out;
}

/** Pure. For each cited PubMed number, the listed notices that cite it, in the list's order. A notice is named once for a paper. */
export const supportsByPaper = (listed: readonly ListedNotice[]): Map<string, Support[]> => supportsBy(listed, (n) => n.pmids);

/** Pure. For each cited number of one kind, the listed notices that cite it, in the list's order. A notice is named once for a record. */
export function supportsBy(listed: readonly ListedNotice[], numbers: (n: ListedNotice) => readonly string[]): Map<string, Support[]> {
  const by = new Map<string, Support[]>();
  for (const n of listed) {
    for (const number of new Set(numbers(n))) {
      const key = number.trim();
      if (!key) continue;
      const support: Support = { opportunityId: n.opportunityId, title: n.title, short: shortTitle(n.title), href: n.href };
      const had = by.get(key);
      if (had) had.push(support);
      else by.set(key, [support]);
    }
  }
  return by;
}

const count = (n: number, one: string, many: string): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/**
 * Pure. The papers of the Research section: every paper with the notices it
 * supports, and the few to read first.
 *
 * "Read these first" holds the papers a listed notice's stored answer cites,
 * the most cited first (then the newest, then the ones the person led), and
 * after them the newest dated paper the person led in each named theme,
 * where it is not already there. A paper that is not counted is never among
 * them.
 */
export function buildPapers(input: { research: Pick<ResearchView, "papers" | "research">; listed: readonly ListedNotice[]; firstName: string }): PapersView {
  const by = supportsByPaper(input.listed);
  // How many listed notices cite each paper: the order of "Read these first" needs the whole number, not the few that are named.
  const cited = new Map<string, number>();

  const rows: PaperRow[] = input.research.papers.rows.map((p) => {
    const all = by.get(p.pmid) ?? [];
    if (all.length) cited.set(p.pmid, all.length);
    return { pmid: p.pmid, year: p.year, title: p.title, journal: p.journal, theme: p.theme, themeK: p.themeK, part: partWord(p.role), led: p.led, note: p.note, ...(p.corrected ? { corrected: p.corrected } : {}), supports: all.slice(0, SUPPORTS_SHOWN), supportsMore: Math.max(0, all.length - SUPPORTS_SHOWN), recent: false };
  });

  const counted = rows.filter((r) => !r.note);
  const behind = counted
    .filter((r) => cited.has(r.pmid))
    .sort((a, b) => cited.get(b.pmid)! - cited.get(a.pmid)! || (b.year ?? 0) - (a.year ?? 0) || Number(b.led) - Number(a.led) || a.pmid.localeCompare(b.pmid));
  const first: PaperRow[] = behind.slice(0, READ_FIRST_MOST);
  const taken = new Set(behind.map((r) => r.pmid));
  let recent = 0;
  for (const theme of input.research.research.rows) {
    if (first.length >= READ_FIRST_MOST) break;
    if (theme.other) continue;
    // The rows are newest first, so the first one found is the newest.
    const newest = counted.find((r) => r.themeK === theme.k && r.led && r.year != null);
    if (!newest || taken.has(newest.pmid)) continue;
    taken.add(newest.pmid);
    first.push({ ...newest, recent: true });
    recent++;
  }

  const years = counted.map((r) => r.year).filter((y): y is number => y != null);
  const from = years.length ? Math.min(...years) : null;
  const to = years.length ? Math.max(...years) : null;
  const led = counted.filter((r) => r.led).length;
  const line = counted.length
    ? `${count(counted.length, "accepted paper", "accepted papers")}${from != null ? `, ${from === to ? from : `${from} to ${to}`}` : ""}. ${input.firstName} led ${led.toLocaleString("en-US")} as first, senior or only author.`
    : "No accepted paper on record in Atlas.";

  const behindShown = first.length - recent;
  const firstLine = !first.length
    ? ""
    : behindShown && recent
      ? `The papers behind the notices in ${input.firstName}’s list, then the newest paper ${input.firstName} led in each theme.`
      : behindShown
        ? `The papers behind the notices in ${input.firstName}’s list.`
        : `No notice in ${input.firstName}’s list cites a paper yet. These are the newest papers ${input.firstName} led in each theme.`;

  const partsHeld = new Set(rows.map((r) => r.part));
  const themeNames = new Map(rows.map((r) => [r.themeK, r.theme] as const));
  const themes: PapersView["themes"] = [];
  for (const t of input.research.research.rows)
    if (themeNames.has(t.k)) {
      themes.push({ k: t.k, name: themeNames.get(t.k)! });
      themeNames.delete(t.k);
    }
  // A paper in no theme of the list (not grouped yet) still has a place in the filter, after the themes.
  for (const [k, name] of themeNames) themes.push({ k, name });

  return { rows, first, counts: { first: first.length, led: rows.filter((r) => r.led).length, all: rows.length }, line, firstLine, parts: PART_ORDER.filter((p) => partsHeld.has(p)), themes };
}
