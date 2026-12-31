/**
 * Overview's own drawing of the career line (owner's design, 2026-12-30):
 * one mark for each paper, stacked by year and shaped by its theme, thin
 * bars for grants and studies under them, and how the themes have shifted
 * between the early, middle and recent years. Pure: the career line that
 * `buildCareer` made goes in, and where each thing is drawn comes out. No
 * database, no network, no model.
 *
 * What is a paper, a grant or a study, which theme a paper is in, and which
 * records an opportunity cites are all decided before this. Nothing here
 * judges a record.
 */
import { packRows, type CareerBar, type CareerView } from "@/lib/orbit/people/career";
import { numberWord } from "@/lib/orbit/today-words";

// ---------------------------------------------------------------------------
// The papers: one mark each
// ---------------------------------------------------------------------------

/** How many shapes there are. A theme past the fourth takes the first shape again, in its own colour. */
export const MARK_SHAPES = 4;

/** Pure. How many marks stand side by side in a year. A year with more papers than one column holds at a readable size is drawn two or three across. */
export const markColumns = (max: number): number => (max <= 30 ? 1 : max <= 70 ? 2 : 3);

/**
 * Pure. How tall the papers lane is and how big each mark, in pixels, on a
 * wide screen and on a narrow one. `max` is the most marks stacked in one
 * column. A busy year shrinks every mark, so the lane never grows past a
 * set height.
 */
export function markSize(max: number): { wide: { pitch: number; mark: number; lane: number }; narrow: { pitch: number; mark: number; lane: number } } {
  const size = (pitchMost: number, markMost: number, laneLeast: number, laneMost: number) => {
    const n = Math.max(1, max);
    const pitch = Math.min(pitchMost, laneMost / n);
    const mark = Math.max(2, Math.min(markMost, pitch - (pitch >= 6 ? 2.5 : 1)));
    return { pitch: Number(pitch.toFixed(2)), mark: Number(mark.toFixed(2)), lane: Math.round(Math.max(laneLeast, pitch * n + 6)) };
  };
  return { wide: size(11, 8.5, 118, 250), narrow: size(8.4, 5.5, 88, 190) };
}

// ---------------------------------------------------------------------------
// Grants and studies: thin bars
// ---------------------------------------------------------------------------

export type TimelineBar = {
  /** "g:{award key}" or "t:{registry number}". */
  key: string;
  kind: "own" | "shared" | "study";
  x0: number;
  x1: number;
  row: number;
  title: string;
  meta: string;
  /** Written beside the bar: "Your R01 ends Aug 2027". On the side with room for it. */
  label: { text: string; side: "left" | "right" } | null;
};
export type TimelineLane = { bars: TimelineBar[]; rows: number; /** Bars with a date that are not drawn, for want of room. They are in their own section. */ more: number };

/** The most rows of each kind. A bar past them is drawn only while a chosen opportunity cites it. */
export const BAR_ROWS = { own: 5, shared: 2, study: 3 } as const;
/** A label's width as a share of the axis, for the narrowest plot it is shown on. */
const labelSpan = (text: string): number => (text.length * 6.6 + 16) / 540;

function place(bars: readonly CareerBar[], kind: TimelineBar["kind"], labels: Readonly<Record<string, string>>, lit: ReadonlySet<string> | null, from: number): { bars: TimelineBar[]; rows: number; more: number } {
  const dated = bars.filter((b): b is CareerBar & { x0: number; x1: number } => b.x0 != null && b.x1 != null);
  const labelled = dated.map((b) => {
    const text = labels[b.key];
    if (!text) return { b, label: null, span: { x0: b.x0, x1: b.x1 } };
    const w = labelSpan(text);
    if (b.x1 + w <= 1) return { b, label: { text, side: "right" as const }, span: { x0: b.x0, x1: b.x1 + w } };
    if (b.x0 - w >= 0) return { b, label: { text, side: "left" as const }, span: { x0: b.x0 - w, x1: b.x1 } };
    return { b, label: null, span: { x0: b.x0, x1: b.x1 } };
  });
  const rows = packRows(labelled.map((l) => l.span));
  const most = BAR_ROWS[kind];
  const shown = labelled.flatMap((l, i) => (rows[i]! < most ? [{ ...l, row: rows[i]! }] : []));
  // What a chosen opportunity cites is drawn even where there was no room for it, in rows of its own under the rest.
  const extra = labelled.filter((l, i) => rows[i]! >= most && lit?.has(l.b.key));
  const extraRows = packRows(extra.map((l) => l.span));
  const base = shown.length ? Math.max(...shown.map((s) => s.row)) + 1 : 0;
  const all = [...shown, ...extra.map((l, i) => ({ ...l, row: base + extraRows[i]! }))];
  return {
    bars: all.map(({ b, label, row }) => ({ key: b.key, kind, x0: b.x0, x1: b.x1, row: from + row, title: b.title, meta: b.meta, label })),
    rows: all.length ? Math.max(...all.map((a) => a.row)) + 1 : 0,
    more: dated.length - all.length,
  };
}

/**
 * Pure. The grants lane (the person's own first, shared programs under
 * them) and the studies lane. `labels` names the bars that are written
 * beside, by key.
 */
export function timelineLanes(career: Pick<CareerView, "lanes">, labels: Readonly<Record<string, string>>, lit: ReadonlySet<string> | null): { grants: TimelineLane; studies: TimelineLane } {
  const of = (id: "own" | "programs" | "studies") => career.lanes.find((l) => l.id === id)?.bars ?? [];
  const own = place(of("own"), "own", labels, lit, 0);
  const shared = place(of("programs"), "shared", labels, lit, own.rows);
  const studies = place(of("studies"), "study", {}, lit, 0);
  return { grants: { bars: [...own.bars, ...shared.bars], rows: own.rows + shared.rows, more: own.more + shared.more }, studies: { bars: studies.bars, rows: studies.rows, more: studies.more } };
}

// ---------------------------------------------------------------------------
// How the work has changed
// ---------------------------------------------------------------------------

/** Fewer dated papers than this, or fewer years, and nothing is said about change. */
export const CHANGE_MIN_PAPERS = 8;
export const CHANGE_MIN_YEARS = 4;
/** A theme absent from the first years "joined" when it holds this share of the last years' papers. */
const JOINED_SHARE = 0.15;

export type ChangePeriod = {
  /** "2010–15". */
  label: string;
  total: number;
  /** One part for each theme with a paper in these years, in the legend's order. */
  segs: Array<{ k: number; n: number }>;
  /** "Leading theme: Tissue immunity (8 of 17 papers)". */
  note: string;
};
export type ChangeView = { head: string; periods: ChangePeriod[] };

const span = (a: number, b: number): string => (a === b ? String(a) : Math.floor(a / 100) === Math.floor(b / 100) ? `${a}–${String(b).slice(2)}` : `${a}–${b}`);
const and = (names: readonly string[]): string => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/**
 * Pure. The dated papers split into early, middle and recent years (two
 * spans where the record is short), each with its themes in proportion and
 * the theme that led. The sentence over them says only what the counts say:
 * which theme led first and which leads now. Papers Atlas has put in no
 * theme are counted in each total and never named as leading.
 */
export function buildChange(career: Pick<CareerView, "papers" | "legend">): ChangeView {
  const dashes = career.papers.dashes;
  const named = new Map(career.legend.filter((l) => l.rgb != null).map((l) => [l.k, l.name] as const));
  const order = career.legend.map((l) => l.k);
  if (!dashes.length) return { head: "No dated paper is on your record yet, so there is no change to describe. This fills in as your record grows.", periods: [] };
  const first = Math.min(...dashes.map((d) => d.year));
  const last = Math.max(...dashes.map((d) => d.year));
  const years = last - first + 1;
  if (dashes.length < CHANGE_MIN_PAPERS || years < CHANGE_MIN_YEARS) {
    const n = dashes.length;
    return { head: `${numberWord(n)} dated ${n === 1 ? "paper is" : "papers are"} too few to describe a change. This fills in as your record grows.`, periods: [] };
  }

  const parts = years >= 9 ? 3 : 2;
  const cuts = Array.from({ length: parts + 1 }, (_, i) => first + Math.round((years * i) / parts));
  const stats = Array.from({ length: parts }, (_, i) => {
    const from = cuts[i]!;
    const to = cuts[i + 1]! - 1;
    const counts = new Map<number, number>();
    let total = 0;
    for (const d of dashes) {
      if (d.year < from || d.year > to) continue;
      total += 1;
      counts.set(d.themeK, (counts.get(d.themeK) ?? 0) + 1);
    }
    const ranked = [...counts].filter(([k]) => named.has(k)).sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]));
    const top = ranked.length ? ranked.filter(([, n]) => n === ranked[0]![1]).slice(0, 2) : [];
    return { from, to, total, counts, top };
  });

  const periods: ChangePeriod[] = stats.map((s) => {
    const names = s.top.map(([k]) => named.get(k)!);
    const of = `of ${s.total} ${s.total === 1 ? "paper" : "papers"}`;
    const note = !s.total ? "No dated paper in these years" : !s.top.length ? `No paper in a named theme (${s.total} ${s.total === 1 ? "paper" : "papers"})` : s.top.length === 1 ? `Leading theme: ${names[0]} (${s.top[0]![1]} ${of})` : `Leading themes: ${and(names)} (${s.top[0]![1]} each ${of})`;
    return { label: span(s.from, s.to), total: s.total, segs: order.flatMap((k) => (s.counts.get(k) ? [{ k, n: s.counts.get(k)! }] : [])), note };
  });

  const held = stats.filter((s) => s.top.length);
  const early = held[0];
  const late = held[held.length - 1];
  let head: string;
  if (!early || !late) head = "Your papers are not grouped into themes yet, so the bars show how many there are and not what they are about.";
  else {
    const was = new Set(early.top.map(([k]) => k));
    const now = new Set(late.top.map(([k]) => k));
    // A theme that led first and still leads has led throughout, whatever leads beside it now.
    const kept = [...was].filter((k) => now.has(k));
    if (early === late || kept.length) {
      const names = and(kept.length ? kept.map((k) => named.get(k)!) : early.top.map(([k]) => named.get(k)!));
      const many = (kept.length || early.top.length) > 1;
      const beside = [...now].filter((k) => !was.has(k)).map((k) => named.get(k)!);
      const joined = early === late || beside.length ? [] : [...late.counts].filter(([k, n]) => named.has(k) && !now.has(k) && !early.counts.get(k) && n / late.total >= JOINED_SHARE).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([k]) => named.get(k)!);
      head = `${names} ${many ? "have" : "has"} led throughout.${beside.length ? ` ${and(beside)} now ${beside.length > 1 ? "lead" : "leads"} beside ${many ? "them" : "it"}.` : joined.length ? ` ${and(joined)} joined ${many ? "them" : "it"} after ${early.to}.` : ""}`;
    } else head = `Your papers have moved from ${and(early.top.map(([k]) => named.get(k)!))} toward ${and(late.top.map(([k]) => named.get(k)!))}.`;
  }
  return { head, periods };
}
