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

  const spots = placeLabels(days.map((day) => (day / opts.days) * (opts.width - opts.label)), opts);
  const flags: StripFlag[] = days.map((day, i) => ({ ...flagOf(day, byDay.get(day)!, today), x: day / opts.days, lane: spots.at[i]!.lane, side: spots.at[i]!.side }));

  return {
    flags,
    lanes: spots.lanes,
    unlabelled: flags.filter((f) => f.lane == null).length,
    later: far.length ? { count: far.length, last: far[far.length - 1]!.date } : null,
  };
}

/**
 * Pure. A lane and a side for each mark, given where each sits on the line
 * in pixels, nearest first. A mark that fits nowhere gets no lane. Lanes
 * nobody used are closed up: the order of the lanes is kept, and the rules
 * only ask which lane is nearer the line.
 */
function placeLabels(marks: readonly number[], opts: { width: number; label: number; gap: number; margin: number; lanes: number }): { at: Array<{ lane: number | null; side: StripSide }>; lanes: number } {
  const placed: Box[] = [];
  const at = marks.map((px) => {
    for (let lane = opts.lanes - 1; lane >= 0; lane--) {
      for (const side of ["right", "left"] as const) {
        const box = boxOf(px, side, opts);
        if (!box) continue;
        const candidate = { px, ...box, lane };
        if (placed.every((p) => clear(candidate, p, opts))) {
          placed.push(candidate);
          return { lane: lane as number | null, side: side as StripSide };
        }
      }
    }
    return { lane: null, side: "right" as StripSide };
  });
  const used = Array.from(new Set(at.flatMap((f) => (f.lane == null ? [] : [f.lane])))).sort((a, b) => a - b);
  const rank = new Map(used.map((lane, i) => [lane, i]));
  for (const f of at) if (f.lane != null) f.lane = rank.get(f.lane)!;
  return { at, lanes: used.length };
}

// ---------------------------------------------------------------------------
// NIH parent announcements: gold squares under the line, each with a label
// ---------------------------------------------------------------------------

/**
 * Parent announcements are marked under the line (owner's request,
 * 2026-12-25: gold, and labelled), so they read apart from the dates above
 * it, which are the ones that ask something of the office. Their labels are
 * shorter than a date's and are placed by the same two rules, in lanes that
 * count down from the line. The lane nearest the line is also where every
 * labelled square sits, so a label there starts beside its own square.
 */
export const PARENT_STRIP = {
  /** A label's box, in pixels. */
  label: 150,
  gap: 10,
  margin: 6,
  /** Lanes under the line. */
  lanes: 3,
} as const;

export type ParentFlag = {
  date: string;
  /** Days from today. */
  day: number;
  /** Where the square sits on the line, from 0 (today) to 1. */
  x: number;
  count: number;
  /** "Parent R01" for one, "3 parents" for several. */
  title: string;
  /** "Feb 5". */
  when: string;
  /** The lane its label sits on, 0 nearest the line. Null: a square with no label, drawn over the line. */
  lane: number | null;
  side: StripSide;
};

export type ParentLayout = { flags: ParentFlag[]; lanes: number };

/** What the layout reads of a parent announcement (`ParentDate`). */
type ParentDay = { date: string | null; day: number | null; code: string | null; when: string };

/** Pure. One flag for each day on the line that a parent announcement is due, placed for one width of the strip. */
export function layoutParents(parents: readonly ParentDay[], width: number, days: number = STRIP.days): ParentLayout {
  const byDay = new Map<number, ParentDay[]>();
  for (const p of parents) if (p.date != null && p.day != null && p.day >= 0 && p.day <= days) byDay.set(p.day, [...(byDay.get(p.day) ?? []), p]);
  const order = Array.from(byDay.keys()).sort((a, b) => a - b);
  // The line is as long as it is for the dates above it: the strip less one of their labels.
  const plot = width - STRIP.label;
  const spots = placeLabels(order.map((day) => (day / days) * plot), { ...PARENT_STRIP, width });
  return {
    flags: order.map((day, i) => {
      const on = byDay.get(day)!;
      const first = on[0]!;
      return { date: first.date!, day, x: day / days, count: on.length, title: on.length > 1 ? `${on.length} parents` : first.code ? `Parent ${first.code}` : "1 parent", when: first.when, lane: spots.at[i]!.lane, side: spots.at[i]!.side };
    }),
    lanes: spots.lanes,
  };
}

/** Pure. The parent layouts the page draws, one for each range of screen widths. */
export function parentLayouts(parents: readonly ParentDay[]): Array<{ from: number; layout: ParentLayout }> {
  return STRIP_LAYOUTS.map((l) => ({ from: l.from, layout: layoutParents(parents, l.width) }));
}

/**
 * Pure. The two rules, checked for the parent labels at a given width of the
 * strip, and one more: no label in the lane nearest the line covers another
 * day's square, which sits in that lane. Empty when the layout holds.
 */
export function parentFaults(layout: ParentLayout, width: number): string[] {
  const faults: string[] = [];
  const plot = width - STRIP.label;
  const labelled = layout.flags.flatMap((f) => {
    if (f.lane == null) return [];
    const px = f.x * plot;
    const a = f.side === "right" ? px : px - PARENT_STRIP.label;
    return [{ id: f.date, px, a, b: a + PARENT_STRIP.label, lane: f.lane }];
  });
  for (const f of labelled) if (f.a < -0.001 || f.b > width + 0.001) faults.push(`${f.id} runs off the strip`);
  for (let i = 0; i < labelled.length; i++) {
    for (let j = 0; j < labelled.length; j++) {
      if (i === j) continue;
      const f = labelled[i]!;
      const g = labelled[j]!;
      if (i < j && f.lane === g.lane && f.a < g.b && g.a < f.b) faults.push(`${f.id} touches ${g.id}`);
      if (g.lane < f.lane && g.a < f.px && f.px < g.b) faults.push(`the stem of ${f.id} crosses ${g.id}`);
      if (g.lane === 0 && g.a < f.px && f.px < g.b) faults.push(`the square of ${f.id} is under ${g.id}`);
    }
  }
  return faults;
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
