/**
 * A theme opened as a chapter on the Research section (owner's request,
 * 2026-12-30): what the record says about one theme, its sub-themes, a
 * picture of its papers, a few papers to start with, and the themes next to
 * it. Pure: records in, a chapter out. No database, no network, no model.
 *
 * Nothing here is written for the page. The paragraph is Atlas's own, the
 * sub-themes are the subjects Atlas gave the theme, and two themes are
 * "related" only where their papers carry each other's subjects.
 *
 * The one exception is `written`: the record holds no research questions and
 * no findings, so those are written apart, each sentence naming its papers
 * (`theme-writeups.ts`), and a chapter carries only what of them still
 * stands on this theme's counted papers.
 */
import { CHAPTER_PAPERS, RELATED_MIN_PAPERS, RELATED_NAMED, RELATED_SHOWN } from "@/lib/orbit/people/profile-rules";
import type { PaperRow } from "@/lib/orbit/people/papers";
import type { ResearchRecord } from "@/lib/orbit/people/research";
import { shownWriteup, writeupKey, type ShownWriteup } from "@/lib/orbit/people/theme-writeups";

export type ChapterSubject = {
  name: string;
  /** How many counted papers of the theme carry it. */
  papers: number;
  /** Atlas's plain description of the subject, where it wrote one. */
  note: string | null;
};

export type ThemeChapter = {
  /** The theme's place among the person's themes, as on the theme list. */
  k: number;
  /** "2007 to 2026", or one year. Null where no paper of the theme is dated. */
  span: string | null;
  /** Atlas's paragraph on the theme. */
  overview: string | null;
  methods: string[];
  /** The theme's subjects that at least one of its papers carries, in Atlas's order. The theme's own name is not among them. */
  subjects: ChapterSubject[];
  /** For each paper of the theme that carries any: which of `subjects`, by position. */
  tags: Record<string, number[]>;
  /** The papers Atlas marks as typical of the theme, in its order. */
  typical: string[];
  /** The named themes whose papers share subjects with this one, the most shared first. */
  related: Array<{ k: number; /** "In common: Asthma and Lung (12 papers)." */ shared: string }>;
  /** Research questions and findings written for the theme, each naming its papers. Null where none was written, or none still stands. Never for "Other topics". */
  written: ShownWriteup | null;
};

const listOf = (a: readonly string[]): string => (a.length > 2 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a.join(" and "));
const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Pure. One chapter for each theme in `order` (the theme list's order).
 *
 * Related themes: a paper "crosses" from one theme to another when its
 * subject headings include one of the other theme's subjects. Two themes are
 * related when at least `RELATED_MIN_PAPERS` papers cross between them, in
 * either direction, and the sentence names the subjects most of them cross
 * on. "Other topics" is never named as a related theme, and from it only its
 * own papers are counted: its subjects are a mixture, not a theme.
 */
export function buildChapters(record: Pick<ResearchRecord, "themes" | "papers" | "headings" | "writeups">, order: readonly number[]): ThemeChapter[] {
  const counted = record.papers.filter((p) => !p.uncounted && p.decision === "accept");
  const of = (k: number) => counted.filter((p) => p.k === k);
  const headings = (pmid: string, own: readonly string[]): readonly string[] => record.headings?.[pmid] ?? own;
  const marks = (k: number): string[] => {
    const t = record.themes[k]!;
    return t.other ? [...t.subjects] : [t.name, ...t.subjects.filter((s) => !same(s, t.name))];
  };

  return order.map((k) => {
    const theme = record.themes[k]!;
    const mine = of(k);
    const years = mine.map((p) => p.year).filter((y): y is number => !!y);
    const from = years.length ? Math.min(...years) : null;
    const to = years.length ? Math.max(...years) : null;

    const held = theme.subjects.filter((s) => !same(s, theme.name)).map((name) => ({ name, papers: mine.filter((p) => p.tags.some((t) => same(t, name))).length, note: theme.notes?.[name]?.trim() || null }));
    const subjects = held.filter((s) => s.papers > 0);
    const tags: Record<string, number[]> = {};
    for (const p of mine) {
      const at = subjects.flatMap((s, i) => (p.tags.some((t) => same(t, s.name)) ? [i] : []));
      if (at.length) tags[p.pmid] = at;
    }

    const related: Array<{ k: number; n: number; shared: string }> = [];
    for (const other of order) {
      const that = record.themes[other]!;
      if (other === k || that.other) continue;
      // A paper is counted once, under each subject it crosses on.
      const tally = new Map<string, Set<string>>();
      const cross = (papers: typeof mine, subjectsOfOther: readonly string[]) => {
        for (const p of papers) for (const h of headings(p.pmid, p.tags)) for (const s of subjectsOfOther) if (same(h, s)) (tally.get(s) ?? tally.set(s, new Set()).get(s)!).add(p.pmid);
      };
      cross(mine, marks(other));
      if (!theme.other) cross(of(other), marks(k));
      const all = new Set(Array.from(tally.values()).flatMap((s) => Array.from(s)));
      if (all.size < RELATED_MIN_PAPERS) continue;
      const top = Array.from(tally.entries()).sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0])).slice(0, RELATED_NAMED);
      const named = new Set(top.flatMap(([, s]) => Array.from(s)));
      related.push({ k: other, n: all.size, shared: `In common: ${listOf(top.map(([s]) => s))} (${named.size} ${named.size === 1 ? "paper" : "papers"}).` });
    }
    related.sort((a, b) => b.n - a.n || a.k - b.k);

    return {
      k,
      span: from == null ? null : from === to ? String(from) : `${from} to ${to}`,
      overview: theme.summary?.trim() || null,
      methods: [...theme.methods],
      subjects,
      tags,
      typical: (theme.typical ?? []).filter((id) => mine.some((p) => p.pmid === id)),
      related: related.slice(0, RELATED_SHOWN).map(({ k: to, shared }) => ({ k: to, shared })),
      written: theme.other ? null : shownWriteup(record.writeups?.[writeupKey(theme.name)], mine),
    };
  });
}

export type ChapterPapers = {
  /** Every counted paper of the theme (or of one sub-theme): the ones the person led first, then the newest. */
  all: PaperRow[];
  /** The few shown before anything is asked for: at most `CHAPTER_PAPERS`. */
  first: PaperRow[];
  /** Why `first` holds what it does, as the parts of one sentence. Empty for a sub-theme, where the order says it. */
  why: Array<"behind" | "typical" | "led">;
};

/**
 * Pure. The papers a chapter shows.
 *
 * With no sub-theme chosen, the few to start with are the papers a listed
 * notice's stored answer cites (the most cited first), then the papers Atlas
 * marks as typical of the theme, then the newest the person led. With a
 * sub-theme chosen they are that sub-theme's papers: the ones the person led
 * first, then the newest. A paper that is not counted is never among them.
 */
export function chapterPapers(chapter: Pick<ThemeChapter, "k" | "tags" | "typical">, rows: readonly PaperRow[], subject: number | null): ChapterPapers {
  const newest = (a: PaperRow, b: PaperRow) => (b.year ?? 0) - (a.year ?? 0) || a.pmid.localeCompare(b.pmid);
  const pool = rows.filter((r) => r.themeK === chapter.k && !r.note && (subject == null || (chapter.tags[r.pmid] ?? []).includes(subject)));
  const all = [...pool].sort((a, b) => Number(b.led) - Number(a.led) || newest(a, b));
  if (subject != null) return { all, first: all.slice(0, CHAPTER_PAPERS), why: [] };

  const cites = (r: PaperRow) => r.supports.length + r.supportsMore;
  const behind = pool.filter((r) => cites(r) > 0).sort((a, b) => cites(b) - cites(a) || newest(a, b));
  const typical = chapter.typical.flatMap((id) => pool.filter((r) => r.pmid === id));
  const led = pool.filter((r) => r.led && r.year != null).sort(newest);
  const first: PaperRow[] = [];
  const why: ChapterPapers["why"] = [];
  for (const [part, from] of [["behind", behind], ["typical", typical], ["led", led]] as const)
    for (const r of from) {
      if (first.length >= CHAPTER_PAPERS) break;
      if (first.some((x) => x.pmid === r.pmid)) continue;
      first.push(r);
      if (!why.includes(part)) why.push(part);
    }
  return { all, first, why };
}

export type DishDot = { pmid: string; x: number; y: number; r: number; kind: "led" | "other" | "group" };
export type Dish = {
  /** One dot for each dated paper, the oldest at the centre. Coordinates are in a square `DISH_SIZE` wide. */
  dots: DishDot[];
  /** A dashed ring where a fifth year begins, where there is room to write the year. */
  rings: Array<{ r: number; year: number }>;
  from: number | null;
  to: number | null;
};

export const DISH_SIZE = 400;
const DISH_REACH = 172;
/** The golden angle: each dot turns this far from the one before, so the dots pack evenly however many there are. */
const TURN = Math.PI * (3 - Math.sqrt(5));

/**
 * Pure. The chapter's picture: the theme's dated papers laid out from the
 * centre in order of year, so the distance from the centre is time. The
 * dots are larger where there are fewer of them.
 */
export function dishOf(papers: ReadonlyArray<{ pmid: string; year: number; led: boolean; group: boolean }>): Dish {
  const sorted = [...papers].sort((a, b) => a.year - b.year || a.pmid.localeCompare(b.pmid));
  if (!sorted.length) return { dots: [], rings: [], from: null, to: null };
  const step = DISH_REACH / Math.sqrt(sorted.length);
  const big = Math.max(4.4, Math.min(9, step * 0.34));
  const round = (n: number) => Math.round(n * 10) / 10;
  const centre = DISH_SIZE / 2;
  const dots: DishDot[] = sorted.map((p, i) => {
    const reach = step * Math.sqrt(i + 0.5);
    return { pmid: p.pmid, x: round(centre + reach * Math.cos(i * TURN)), y: round(centre + reach * Math.sin(i * TURN)), r: round(p.led ? big : big * 0.7), kind: p.led ? "led" : p.group ? "group" : "other" };
  });
  const from = sorted[0]!.year;
  const to = sorted[sorted.length - 1]!.year;
  const rings: Dish["rings"] = [];
  let last = 0;
  for (let year = Math.ceil((from + 1) / 5) * 5; year < to; year += 5) {
    const i = sorted.findIndex((p) => p.year >= year);
    const r = step * Math.sqrt(i);
    if (i > 0 && r > 36 && r - last > 30 && r < DISH_REACH - 16) {
      rings.push({ r: round(r), year });
      last = r;
    }
  }
  return { dots, rings, from, to };
}
