/**
 * The approach (spec section 2): the next ten weeks as a line, with a mark
 * for each day that has a date and a label for as many as fit. Pure: dates
 * in, positions out. The component only draws what this returns.
 *
 * Two rules hold at every width the strip is drawn at:
 *
 *   - labels never touch;
 *   - no stem (the line from a label down to its mark) crosses a label.
 *
 * A label is a box of a fixed width, so the rules are plain geometry and are
 * checked for every pair as each label is placed. A layout is worked out for
 * one width of the strip and holds at every wider one: a wider strip only
 * moves the marks further apart while the boxes stay the same width. The
 * page draws three layouts, one for each range of screen widths
 * (`STRIP_LAYOUTS`), so a wide screen keeps the labels it has room for. The
 * tests check each at every width it is shown at, with the same arithmetic
 * the component draws by.
 *
 * The line stops one label's width short of the strip's right edge, so the
 * label of the last day has room to run right like the others.
 *
 * Sponsors share dates (the NIH standard dates above all), so the dates of
 * one day make one flag: "3 dates", with the day. Every date is in the list
 * under the strip, one line each.
 *
 * Not every flag can carry a label. Two days closer together than a label is
 * wide have to sit on different lanes, so a crowded stretch runs out of
 * lanes. The nearest days are placed first, so they are the ones that keep
 * their labels. A flag without a label still has its mark on the line.
 */
import { addDays, countOf, shortDate } from "@/lib/orbit/dates";
import type { StripDate } from "@/lib/orbit/today";

export const STRIP = {
  /** Days the line covers. */
  days: 70,
  /** The narrowest strip, in pixels. The page shows a list below this. */
  width: 780,
  /** A label's box, in pixels. The component gives a label exactly this width. */
  label: 176,
  /** Clear space between two labels on one lane. */
  gap: 12,
  /** Clear space between a stem and a label it passes. */
  margin: 4,
  /** Lanes above the line. */
  lanes: 5,
} as const;

/**
 * The widths a layout is worked out for, and the screen widths each is shown
 * at. Each `width` is a little under what the page gives the strip at `from`
 * (the screen less the page's side padding, less a scrollbar), so the strip
 * is never narrower than its layout assumed.
 */
export const STRIP_LAYOUTS = [
  { from: 901, to: 1099, width: 780 },
  { from: 1100, to: 1299, width: 960 },
  { from: 1300, to: null, width: 1140 },
] as const;

export type StripOptions = { days: number; width: number; label: number; gap: number; margin: number; lanes: number };

export type StripSide = "right" | "left";

export type StripFlag = {
  id: string;
  /** Days from today. */
  day: number;
  date: string;
  /** Where the mark sits on the line, from 0 (today) to 1. */
  x: number;
  /** A diamond when any date that day is an internal deadline; otherwise a dot. */
  kind: "internal" | "sponsor";
  /** The notice's title, or "3 dates" for several on one day. */
  title: string;
  /** "Jan 5 · Internal deadline". */
  sub: string;
  /** The notice; null for several, which the list under the strip gives one by one. */
  href: string | null;
  count: number;
  /** Every date that day is a sponsor date inside thirty days with nobody asked. Drawn apart. */
  tight: boolean;
  /** The lane its label sits on, 0 nearest the line. Null: a mark with no label. */
  lane: number | null;
  /** Which way the label runs from its stem. */
  side: StripSide;
};

export type StripLayout = {
  flags: StripFlag[];
  /** Lanes in use. */
  lanes: number;
  /** Marks that carry no label. */
  unlabelled: number;
  /** Dates past the end of the line. */
  later: { count: number; last: string } | null;
};

type Box = { px: number; a: number; b: number; lane: number };

/** Pure. The label's box for a mark at `px`, or null when it would run off the strip. */
function boxOf(px: number, side: StripSide, opts: { width: number; label: number }): { a: number; b: number } | null {
  const a = side === "right" ? px : px - opts.label;
  const b = a + opts.label;
  return a < 0 || b > opts.width ? null : { a, b };
}

/** Pure. Whether a label with this box and stem can stand beside one already placed. */
function clear(candidate: Box, placed: Box, opts: { gap: number; margin: number }): boolean {
  // Two labels on one lane keep the gap between them.
  if (candidate.lane === placed.lane && candidate.a < placed.b + opts.gap && placed.a < candidate.b + opts.gap) return false;
  // The candidate's stem runs down through every lane under it, so no label under it may span the stem.
  if (placed.lane < candidate.lane && placed.a - opts.margin < candidate.px && candidate.px < placed.b + opts.margin) return false;
  // And the stem of a label above the candidate may not run down through the candidate.
  if (candidate.lane < placed.lane && candidate.a - opts.margin < placed.px && placed.px < candidate.b + opts.margin) return false;
  return true;
}

/** Pure. The dates of one day as one flag, before it is placed. */
function flagOf(day: number, dates: readonly StripDate[], today: string): Omit<StripFlag, "x" | "lane" | "side"> {
  const first = dates[0]!;
  const internal = dates.filter((d) => d.kind === "internal").length;
  if (dates.length === 1) return { id: first.id, day, date: first.date, kind: first.kind, title: first.title, sub: first.sub, href: first.href, count: 1, tight: first.tight === true };
  const parts = [internal ? countOf(internal, "internal deadline") : null, dates.length - internal ? countOf(dates.length - internal, "sponsor date") : null].filter(Boolean).join(", ");
  return { id: `day:${first.date}`, day, date: first.date, kind: internal ? "internal" : "sponsor", title: `${dates.length} dates`, sub: `${shortDate(first.date, today)} · ${parts}`, href: null, count: dates.length, tight: dates.every((d) => d.tight === true) };
}

/**
 * Pure. Positions for the strip. Days are taken nearest first, and each
 * takes the highest lane where it breaks neither rule, running right if it
 * can and left if not, so a run of close days steps down toward the line and
 * every stem falls clear of the labels under it. A day that fits nowhere
 * keeps its mark and gets no label. Lanes nobody used are closed up.
 */
export function layoutStrip(dates: readonly StripDate[], today: string, opts: StripOptions = STRIP): StripLayout {
  const byDay = new Map<number, StripDate[]>();
  for (const d of dates) if (d.day >= 0 && d.day <= opts.days) byDay.set(d.day, [...(byDay.get(d.day) ?? []), d]);
  const far = dates.filter((d) => d.day > opts.days).sort((a, b) => a.day - b.day);
  const days = Array.from(byDay.keys()).sort((a, b) => a - b);

  const placed: Box[] = [];
  const flags: StripFlag[] = [];
  for (const day of days) {
    const x = day / opts.days;
    const px = x * (opts.width - opts.label);
    let found: { lane: number; side: StripSide } | null = null;
    for (let lane = opts.lanes - 1; lane >= 0 && !found; lane--) {
      for (const side of ["right", "left"] as const) {
        const box = boxOf(px, side, opts);
        if (!box) continue;
        const candidate = { px, ...box, lane };
        if (placed.every((p) => clear(candidate, p, opts))) {
          placed.push(candidate);
          found = { lane, side };
          break;
        }
      }
    }
    flags.push({ ...flagOf(day, byDay.get(day)!, today), x, lane: found?.lane ?? null, side: found?.side ?? "right" });
  }

  // Close up the lanes nobody used. The order of the lanes is kept, and the rules only ask which lane is above which.
  const used = Array.from(new Set(flags.flatMap((f) => (f.lane == null ? [] : [f.lane])))).sort((a, b) => a - b);
  const rank = new Map(used.map((lane, i) => [lane, i]));
  for (const f of flags) if (f.lane != null) f.lane = rank.get(f.lane)!;

  return {
    flags,
    lanes: used.length,
    unlabelled: flags.filter((f) => f.lane == null).length,
    later: far.length ? { count: far.length, last: far[far.length - 1]!.date } : null,
  };
}

/**
 * Pure. What the two rules look like when broken, at a given width of the
 * strip: the labels that run off it, the pairs that touch, and the stems
 * that cross a label. Empty when the layout holds.
 */
export function stripFaults(layout: StripLayout, width: number, opts: { label: number } = STRIP): string[] {
  const faults: string[] = [];
  const labelled = layout.flags.flatMap((f) => {
    if (f.lane == null) return [];
    const px = f.x * (width - opts.label);
    const a = f.side === "right" ? px : px - opts.label;
    return [{ id: f.id, px, a, b: a + opts.label, lane: f.lane }];
  });
  for (const f of labelled) if (f.a < -0.001 || f.b > width + 0.001) faults.push(`${f.id} runs off the strip`);
  for (let i = 0; i < labelled.length; i++) {
    for (let j = 0; j < labelled.length; j++) {
      if (i === j) continue;
      const f = labelled[i]!;
      const g = labelled[j]!;
      if (i < j && f.lane === g.lane && f.a < g.b && g.a < f.b) faults.push(`${f.id} touches ${g.id}`);
      if (g.lane < f.lane && g.a < f.px && f.px < g.b) faults.push(`the stem of ${f.id} crosses ${g.id}`);
    }
  }
  return faults;
}

export type StripTick = { day: number; x: number; label: string };

/** Pure. A tick for each week on the line: "Today", then the day each week starts. */
export function stripTicks(today: string, days: number = STRIP.days): StripTick[] {
  const out: StripTick[] = [];
  for (let day = 0; day <= days; day += 7) out.push({ day, x: day / days, label: day === 0 ? "Today" : shortDate(addDays(today, day), today) });
  return out;
}

/** Pure. The three layouts the page draws, one for each range of screen widths. */
export function stripLayouts(dates: readonly StripDate[], today: string): Array<{ from: number; layout: StripLayout }> {
  return STRIP_LAYOUTS.map((l) => ({ from: l.from, layout: layoutStrip(dates, today, { ...STRIP, width: l.width }) }));
}

/** Pure. "4 more by Apr 26", for the dates past the end of the line. */
export function laterLine(later: StripLayout["later"], today: string): string | null {
  return later ? `${later.count} more by ${shortDate(later.last, today)}` : null;
}
