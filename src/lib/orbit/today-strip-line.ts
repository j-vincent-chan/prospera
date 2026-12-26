/**
 * The approach as a line (spec section 2): the next ten weeks from left to
 * right, with every date stacked on its day. Pure: a reading in, positions
 * out. The component only draws what this returns.
 *
 * This is the picture the page opens on (owner's choice, 2026-12-25). It
 * keeps the line the strip always was and changes what stands on it:
 *
 *   - Every date is a brick on its day, so a day that holds twenty-nine dates
 *     stands twenty-nine high. The dates someone is already on are at the
 *     foot of the stack and the ones nobody has been asked about on top. A
 *     day with two or more says how many, and the heaviest days say how many
 *     are still to ask.
 *   - A label with a title is kept for internal deadlines, the dates the
 *     office works to whatever the day. Every other date is in the list its
 *     day opens. On a quiet strip, with a dozen dates or so, there is room
 *     to name them, so each day that holds one date gets its title too, the
 *     way the strip has always labelled its days: nearest first, stepping
 *     down toward the line.
 *   - NIH parent announcements have a lane of their own under the line, in
 *     gold, each day named by its award types, with a fine rule up through
 *     the plot so the dates that share the day are seen to.
 *
 * Three rules hold at every width a layout is drawn at:
 *
 *   - labels never touch each other, and none covers a stack or its count;
 *   - no stem (the line between a label and its mark) crosses a label;
 *   - no parent label covers another day's square.
 *
 * A label is a box of a fixed width and a mark sits at its share of the
 * plot, so a layout worked out for one width holds at every wider one: a
 * wider plot only moves the marks further apart. The page draws one layout
 * for each range of screen widths (`STRIP_LAYOUTS`), and the tests check
 * each at every width it is shown at (`lineFaults`).
 */
import { shortDate, countOf } from "@/lib/orbit/dates";
import { isUnasked, STRIP, STRIP_LAYOUTS, type StripDay, type StripMark, type StripReading } from "@/lib/orbit/today-strip";

export const LINE = {
  /** The row of words over the plot, one for each stretch of the ten weeks. */
  cap: 20,
  /** Room over the tallest stack, for the labels of internal deadlines. */
  flag: 44,
  /** The tallest stack. */
  col: 178,
  /** The week labels under the line. */
  ticks: 30,
  /** The parent lane: its heading, each row of its labels, and how many rows it may use. */
  laneHead: 24,
  laneRow: 34,
  lanes: 3,
  /** The box of an internal deadline's label, and how many get one. The nearest keep theirs. */
  flagW: 184,
  flagH: 66,
  flags: 8,
  /** With no more dates than this on the line, a day that holds one date is labelled with its title as well. */
  quiet: 16,
  /** On a quiet strip: the shorter label of a day's one date, how far apart the lanes of labels sit, how many there are, and where the lowest starts. */
  flagShort: 34,
  lanePitch: 41,
  flagLanes: 5,
  laneBase: 24,
  /** The box of a parent label, and the room between a square and its label. */
  parentW: 132,
  parentGap: 11,
  /** The dates past the ten weeks stand in a panel beside the plot from this width of the strip. */
  afterFrom: 960,
  after: 196,
  afterGap: 30,
  /** A brick is never taller than this, and a diamond takes this much of the stack. */
  brick: 8,
  diamond: 13,
  /** A count over a stack: its height for a day of two or more, and for one of the heaviest. */
  count: 14,
  countBig: 30,
  /** A day with this many dates says how many are still to ask. */
  heavy: 8,
} as const;

/** The line's height above the top of the plot's own box: the stretch words, the room for labels, the tallest stack. */
export const LINE_AXIS = LINE.cap + LINE.flag + LINE.col;

export type LineSide = "right" | "left";

export type LineColumn = {
  day: number;
  date: string;
  /** Where the day sits on the plot, from 0 (today) to 1. */
  x: number;
  /** The stack of sponsor dates, from the line up: the ones in hand first, so what nobody has been asked about stands on top. */
  bricks: StripMark[];
  /** Internal deadlines, over the stack. */
  diamonds: StripMark[];
  /** Where the column's own marks end, in pixels above the line. */
  top: number;
  /** Where its count ends, which is `top` for a day with one date. */
  head: number;
  count: number;
  /** How the count is said: not at all for one date, small for a few, large with a second line for the heaviest days. */
  says: "none" | "count" | "heavy";
  /** The second line of a heavy day: "18 to ask", "all asked". */
  toAsk: string | null;
  /** Some of this day's asks close within two weeks. */
  closing: boolean;
};

export type LineFlag = {
  id: string;
  /** An internal deadline's label is in the date color. Any other, drawn only on a quiet strip, is plain. */
  kind: "internal" | "sponsor";
  day: number;
  x: number;
  side: LineSide;
  /** The foot of the label's box, in pixels above the line, and the box's height. The shorter box holds a title on one line. */
  y: number;
  height: number;
  /** Where its stem starts: the head of its own column. */
  from: number;
  title: string;
  /** "Jan 15 · Internal deadline". */
  sub: string;
  /** "3 people in range · nobody asked". */
  standing: string;
  /** The standing is one the office has to act on: nobody asked, or an answer or a silence to deal with. */
  warn: boolean;
  /** The mark of the date it names, so the legend fades the label with it. */
  mark: StripMark;
  /** More internal deadlines that day, which the day's list gives. */
  more: number;
};

export type LineParent = {
  day: number;
  date: string;
  x: number;
  count: number;
  /** "P01 · T32 · T35 +4". */
  family: string;
  /** "Jan 25 · 7 parents". */
  when: string;
  /** The row its label sits on, 0 beside its own square. Null: a square with no label. */
  lane: number | null;
  side: LineSide;
  /** The label's box, in pixels. A label that does not fit whole is cut to its award types. */
  width: number;
  compact: boolean;
};

/** A piece of the fine rule that runs up from a parent day, between two heights above the line. */
export type LineGuide = { day: number; x: number; from: number; to: number };

export type LineLayout = {
  /** The width of the strip this was worked out for. */
  width: number;
  /** The dates past the ten weeks stand in a panel beside the plot. */
  after: boolean;
  /** A brick's width, as a share of one day's width on the plot. */
  brick: number;
  /** How far apart bricks sit up a stack, and a brick's own height, in pixels. */
  step: number;
  brickHeight: number;
  columns: LineColumn[];
  flags: LineFlag[];
  parents: LineParent[];
  /** Rows of parent labels in use. Zero with no parent announcement on the line. */
  parentRows: number;
  guides: LineGuide[];
  /** The whole picture's height. */
  height: number;
};

/** Pure. The plot's width for a strip of a given width, under a layout. */
export const plotWidth = (layout: Pick<LineLayout, "after">, width: number): number => width - (layout.after ? LINE.after + LINE.afterGap : 0);

/** The order of a stack from the line up. */
const STACK_ORDER: Record<StripMark, number> = { developing: 0, answered: 1, asked: 2, open: 3, closing: 3, lost: 3, tight: 3, decide: 3 };

/** Half the room a column's marks and count take across, in pixels. */
const reach = (c: Pick<LineColumn, "says">): number => (c.says === "heavy" ? 30 : c.says === "count" ? 10 : 6);

function columnOf(entry: StripDay, step: number): LineColumn {
  const bricks = entry.dates.filter((d) => d.kind === "sponsor").map((d) => d.mark);
  bricks.sort((a, b) => STACK_ORDER[a] - STACK_ORDER[b]);
  const diamonds = entry.dates.filter((d) => d.kind === "internal").map((d) => d.mark);
  const count = entry.dates.length;
  const top = 3 + bricks.length * step + (diamonds.length ? diamonds.length * LINE.diamond + 2 : 0);
  const says = count >= LINE.heavy ? "heavy" : count >= 2 ? "count" : "none";
  return {
    day: entry.day,
    date: entry.date,
    x: entry.day / STRIP.days,
    bricks,
    diamonds,
    top,
    head: top + (says === "heavy" ? LINE.countBig : says === "count" ? LINE.count : 0),
    count,
    says,
    toAsk: says === "heavy" ? (entry.unasked ? `${entry.unasked} to ask` : entry.tight === count ? null : "all asked") : null,
    closing: entry.closing > 0,
  };
}

type Placed = { a: number; b: number; y: number; h: number; px: number; from: number; side: LineSide; at: number };

/** Pure. The lowest a label's box may sit on a side of its day: over its own marks and over every stack it spans. Null where it would run off the plot. */
function spanOf(columns: readonly LineColumn[], at: number, side: LineSide, plot: number): { a: number; b: number; px: number; floor: number; under: number } | null {
  const own = columns[at]!;
  const px = own.x * plot;
  const a = side === "right" ? px : px - LINE.flagW;
  const b = a + LINE.flagW;
  if (a < 0 || b > plot) return null;
  let floor = own.head + 4;
  let under = 0;
  for (const other of columns) {
    if (other === own) continue;
    const ox = other.x * plot;
    if (ox + reach(other) > a - 4 && ox - reach(other) < b + 4) {
      floor = Math.max(floor, other.head + 6);
      under += other.count;
    }
  }
  return { a, b, px, floor, under };
}

/** Pure. Whether a label's stem would run through a label already placed, or that label's stem through it. */
const stemsCross = (c: Placed, placed: readonly Placed[]): boolean => placed.some((p) => (p.a - 4 < c.px && c.px < p.b + 4 && p.y < c.y && p.y + p.h > c.from) || (c.a - 4 < p.px && p.px < c.b + 4 && c.y < p.y && c.y + c.h > p.from));

/**
 * Pure. Where the labels of internal deadlines go on a busy strip. Each can
 * run right or left of its day, so every way of siding them is tried, and
 * the one that labels the most is kept: the nearer days first where two ways
 * label as many, and then the one that lifts the labels least. A label sits
 * as low as it can, over every stack it spans and over any label already
 * under it, and is dropped where that would take it out of the plot or put a
 * stem through a label.
 */
function placeFlags(columns: readonly LineColumn[], plot: number): Placed[] {
  const wanted = columns.flatMap((c, at) => (c.diamonds.length ? [at] : [])).slice(0, LINE.flags);
  const limit = LINE.col + LINE.flag;
  const h = LINE.flagH;
  let best: { worth: number; lift: number; placed: Placed[] } | null = null;
  for (let sides = 0; sides < 1 << wanted.length; sides++) {
    const placed: Placed[] = [];
    let lift = 0;
    let worth = 0;
    for (let i = 0; i < wanted.length; i++) {
      const at = wanted[i]!;
      const side: LineSide = (sides >> i) & 1 ? "left" : "right";
      const span = spanOf(columns, at, side, plot);
      if (!span) continue;
      let y = span.floor;
      // Over any label already standing where this one would.
      for (let moved = true, guard = 0; moved && guard < 20; guard++) {
        moved = false;
        for (const p of placed) {
          if (span.a < p.b + 10 && p.a < span.b + 10 && y < p.y + p.h + 7 && p.y < y + h + 7) {
            y = p.y + p.h + 7;
            moved = true;
          }
        }
      }
      const flag: Placed = { a: span.a, b: span.b, y, h, px: span.px, from: columns[at]!.head, side, at };
      if (y + h > limit || stemsCross(flag, placed)) continue;
      placed.push(flag);
      // Every label counts, and a nearer deadline's counts for a little more, so of two ways to label as many the nearer days keep theirs.
      worth += 10 + (wanted.length - i);
      // A label over a busy stretch hides more of it, so it counts against the choice.
      lift += y - flag.from + (side === "left" ? 1 : 0) + span.under * 6;
    }
    if (!best || worth > best.worth || (worth === best.worth && lift < best.lift)) best = { worth, lift, placed };
  }
  return best?.placed ?? [];
}

/**
 * Pure. Where the labels go on a quiet strip, where a day that holds one
 * date is named as well as every internal deadline. This is how the strip
 * has always placed its labels: days are taken nearest first, and each takes
 * the highest lane where it breaks no rule, running right if it can and left
 * if not, so a run of close days steps down toward the line and every stem
 * falls clear of the labels under it. An internal deadline's label is taller
 * and takes two lanes. Lanes nobody used are closed up, where that leaves
 * every label over the stacks it spans.
 */
function placeQuiet(columns: readonly LineColumn[], plot: number): Placed[] {
  type Seat = { at: number; side: LineSide; lane: number; lanes: number; a: number; b: number; px: number; floor: number };
  const seats: Seat[] = [];
  const yOf = (lane: number) => LINE.laneBase + lane * LINE.lanePitch;
  columns.forEach((c, at) => {
    if (c.count !== 1 && !c.diamonds.length) return;
    const lanes = c.diamonds.length ? 2 : 1;
    for (let lane = LINE.flagLanes - lanes; lane >= 0; lane--) {
      for (const side of ["right", "left"] as const) {
        const span = spanOf(columns, at, side, plot);
        if (!span || yOf(lane) < span.floor) continue;
        const clear = seats.every((q) => {
          // Two labels that share a lane keep the gap between them.
          if (lane <= q.lane + q.lanes - 1 && q.lane <= lane + lanes - 1) return !(span.a < q.b + 10 && q.a < span.b + 10);
          // A label's stem runs down through every lane under it, so no label under it may span the stem.
          return q.lane < lane ? !(q.a - 4 < span.px && span.px < q.b + 4) : !(span.a - 4 < q.px && q.px < span.b + 4);
        });
        if (!clear) continue;
        seats.push({ at, side, lane, lanes, ...span });
        return;
      }
    }
  });
  // Close up the lanes nobody used. The order of the lanes is kept, which is all the rules ask about.
  const used = Array.from(new Set(seats.flatMap((q) => (q.lanes === 2 ? [q.lane, q.lane + 1] : [q.lane])))).sort((m, n) => m - n);
  const closed = seats.every((q) => yOf(used.indexOf(q.lane)) >= q.floor);
  return seats.map((q) => ({ a: q.a, b: q.b, y: yOf(closed ? used.indexOf(q.lane) : q.lane), h: q.lanes === 2 ? LINE.flagH : LINE.flagShort, px: q.px, from: columns[q.at]!.head, side: q.side, at: q.at }));
}

type Laid = { px: number; a: number; b: number; lane: number };

/**
 * Pure. The parent lane. Every day's square sits on one row under the line.
 * A label sits beside its own square where it fits and a row down where it
 * does not, at the foot of a stem, by the same rules as every label here. A
 * label that fits nowhere whole is cut to its award types; one that still
 * does not fit is left out, and the square keeps the day.
 */
function placeParents(days: readonly StripDay[], plot: number): { parents: LineParent[]; rows: number } {
  const marks = days.map((d) => (d.day / STRIP.days) * plot);
  const laid: Laid[] = [];
  let rows = days.length ? 1 : 0;
  const place = (px: number, own: number, width: number): { lane: number; side: LineSide } | null => {
    for (let lane = 0; lane < LINE.lanes; lane++) {
      for (const side of ["right", "left"] as const) {
        const a = side === "right" ? px + LINE.parentGap : px - LINE.parentGap - width;
        const b = a + width;
        if (a < 0 || b > plot) continue;
        // Beside the squares, a label may not cover another day's square.
        if (lane === 0 && marks.some((m, i) => i !== own && a - 9 < m && m < b + 9)) continue;
        const clear = laid.every((p) => !(p.lane === lane && a < p.b + 12 && p.a < b + 12) && !(p.lane < lane && p.a - 6 < px && px < p.b + 6) && !(lane < p.lane && a - 6 < p.px && p.px < b + 6));
        if (!clear) continue;
        laid.push({ px, a, b, lane });
        rows = Math.max(rows, lane + 1);
        return { lane, side };
      }
    }
    return null;
  };
  const parents = days.map((d, i): LineParent => {
    const short = Math.ceil(d.family.length * 7.6 + 10);
    const whole = place(marks[i]!, i, LINE.parentW);
    const cut = whole ? null : place(marks[i]!, i, short);
    const got = whole ?? cut;
    return { day: d.day, date: d.date, x: d.day / STRIP.days, count: d.parents.length, family: d.family, when: `${shortDate(d.date)} · ${countOf(d.parents.length, "parent")}`, lane: got?.lane ?? null, side: got?.side ?? "right", width: whole ? LINE.parentW : short, compact: !whole };
  });
  return { parents, rows };
}

/** Pure. The fine rule up from each parent day, broken wherever a stack, its count or a label stands in the way. */
function guidesOf(parents: readonly LineParent[], columns: readonly LineColumn[], flags: readonly LineFlag[], plot: number): LineGuide[] {
  const top = LINE.col + LINE.flag;
  const out: LineGuide[] = [];
  for (const p of parents) {
    const px = p.x * plot;
    const blocks: Array<[number, number]> = [];
    for (const c of columns) if (c.day === p.day) blocks.push([0, c.head + 5]);
    for (const f of flags) {
      const fx = f.x * plot;
      const a = f.side === "right" ? fx : fx - LINE.flagW;
      if (a - 5 < px && px < a + LINE.flagW + 5) blocks.push([f.y - 4, f.y + f.height + 4]);
      if (f.day === p.day) blocks.push([0, f.y]);
    }
    blocks.sort((m, n) => m[0] - n[0]);
    let from = 0;
    for (const [lo, hi] of [...blocks, [top, top] as [number, number]]) {
      const to = Math.min(lo, top);
      if (to > from + 2) out.push({ day: p.day, x: p.x, from, to });
      from = Math.max(from, hi);
    }
  }
  return out;
}

/** Pure. Positions for the line, for one width of the strip. */
export function layoutLine(reading: StripReading, width: number = STRIP.width): LineLayout {
  const after = width >= LINE.afterFrom;
  const plot = plotWidth({ after }, width);
  const pitch = plot / STRIP.days;
  const tallest = Math.max(1, ...reading.days.map((d) => d.dates.filter((x) => x.kind === "sponsor").length));
  // A brick is as tall as the room allows, so the tallest day always fits. A very tall stack closes up into a bar.
  const step = Math.min(LINE.brick, (LINE.col - 12) / tallest);
  const gap = step >= 4 ? 1.3 : step >= 2.2 ? 0.6 : 0;

  const columns = reading.days.filter((d) => d.dates.length).map((d) => columnOf(d, step));
  const entryOf = new Map(reading.days.map((d) => [d.day, d]));
  const flags = (reading.totals.dates <= LINE.quiet ? placeQuiet(columns, plot) : placeFlags(columns, plot))
    .map((p): LineFlag => {
      const own = columns[p.at]!;
      const dates = entryOf.get(own.day)!.dates;
      const internal = dates.filter((d) => d.kind === "internal");
      const first = internal[0] ?? dates[0]!;
      return { id: first.id, kind: first.kind, day: own.day, x: own.x, side: p.side, y: p.y, height: p.h, from: p.from, title: first.title, sub: first.sub, standing: first.standing, warn: isUnasked(first.mark) || first.waiting === true, mark: first.mark, more: Math.max(0, internal.length - 1) };
    })
    .sort((a, b) => a.day - b.day);
  const lane = placeParents(reading.days.filter((d) => d.parents.length), plot);

  return {
    width,
    after,
    brick: Math.max(6, Math.min(11, pitch - 4.4)) / pitch,
    step,
    brickHeight: Math.max(1, step - gap),
    columns,
    flags,
    parents: lane.parents,
    parentRows: lane.rows,
    guides: guidesOf(lane.parents, columns, flags, plot),
    height: LINE_AXIS + LINE.ticks + (lane.rows ? LINE.laneHead + lane.rows * LINE.laneRow + 6 : 0),
  };
}

/** Pure. The layouts the page draws, one for each range of screen widths. */
export function lineLayouts(reading: StripReading): Array<{ from: number; layout: LineLayout }> {
  return STRIP_LAYOUTS.map((l) => ({ from: l.from, layout: layoutLine(reading, l.width) }));
}

/**
 * Pure. What the three rules look like when broken, at a given width of the
 * strip: labels that run off the plot or touch, a label over a stack, a stem
 * through a label, a parent label over another day's square. Empty when the
 * layout holds.
 */
export function lineFaults(layout: LineLayout, width: number): string[] {
  const faults: string[] = [];
  const plot = plotWidth(layout, width);
  const limit = LINE.col + LINE.flag;

  const flags = layout.flags.map((f) => {
    const px = f.x * plot;
    const a = f.side === "right" ? px : px - LINE.flagW;
    return { id: f.id, day: f.day, px, a, b: a + LINE.flagW, y: f.y, top: f.y + f.height, from: f.from };
  });
  for (const f of flags) {
    if (f.a < -0.001 || f.b > plot + 0.001 || f.top > limit + 0.001) faults.push(`${f.id} runs off the plot`);
    for (const c of layout.columns) {
      const cx = c.x * plot;
      const half = c.says === "none" ? 3 : reach(c);
      if (c.day !== f.day && cx + half > f.a && cx - half < f.b && c.head > f.y) faults.push(`${f.id} covers the stack on day ${c.day}`);
      if (c.day === f.day && c.head > f.y) faults.push(`${f.id} covers its own stack`);
    }
  }
  for (let i = 0; i < flags.length; i++) {
    for (let j = 0; j < flags.length; j++) {
      if (i === j) continue;
      const f = flags[i]!;
      const g = flags[j]!;
      if (i < j && f.a < g.b && g.a < f.b && f.y < g.top && g.y < f.top) faults.push(`${f.id} touches ${g.id}`);
      if (g.a < f.px && f.px < g.b && g.y < f.y && g.top > f.from) faults.push(`the stem of ${f.id} crosses ${g.id}`);
    }
  }

  const squares = layout.parents.map((p) => p.x * plot);
  const labels = layout.parents.flatMap((p, i) => {
    if (p.lane == null) return [];
    const px = squares[i]!;
    const a = p.side === "right" ? px + LINE.parentGap : px - LINE.parentGap - p.width;
    return [{ id: p.date, at: i, px, a, b: a + p.width, lane: p.lane }];
  });
  if (layout.parents.some((p) => p.lane != null && p.lane >= layout.parentRows)) faults.push("a parent label sits below the lane");
  for (const f of labels) {
    if (f.a < -0.001 || f.b > plot + 0.001) faults.push(`${f.id} runs off the plot`);
    if (f.lane === 0 && squares.some((m, i) => i !== f.at && f.a < m + 4.5 && m - 4.5 < f.b)) faults.push(`${f.id} covers another day's square`);
    for (const g of labels) {
      if (f === g) continue;
      if (f.at < g.at && f.lane === g.lane && f.a < g.b && g.a < f.b) faults.push(`${f.id} touches ${g.id}`);
      if (g.lane < f.lane && g.a < f.px && f.px < g.b) faults.push(`the stem of ${f.id} crosses ${g.id}`);
    }
  }
  return faults;
}
