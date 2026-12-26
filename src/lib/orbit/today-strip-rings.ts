/**
 * The approach as rings (spec section 2): the next ten weeks as distance
 * from today. Pure: a reading in, positions out. The component only draws
 * what this returns.
 *
 * This is the second picture of the same dates (owner's choice, 2026-12-25).
 * The line asks "what falls when". The rings ask "what have we not started
 * on, and how near is it":
 *
 *   - Today is the centre. Each day with a date is an arc, further out the
 *     further off it is, and each date is a dot on its day's arc.
 *   - The upright through the centre divides the picture. Dates nobody has
 *     been asked about are on the left, and dates with someone asked,
 *     answering or developing are on the right, so the balance of the two
 *     sides is the state of the office's outreach.
 *   - The left side is shaded by the owner's rule about asking: inside
 *     thirty days, the two weeks whose last day to ask is near, and the rest.
 *   - A day that an NIH parent announcement falls on is a gold arc with its
 *     award types written on it, so the dates that share the day are seen to
 *     sit on it.
 *   - The dates past the ten weeks are beads on the rim, one for each stretch.
 *
 * A day with a date takes more of the way out than a day with none, so the
 * busy weeks get the room and the quiet ones close up. The scale is worked
 * out from the days themselves and is the same for both sides.
 *
 * Nothing is left off: where a side of an arc cannot hold all its dots, the
 * last place says how many more there are, and the day's list has them all.
 * When many days in a row have dates the arcs sit closer than a dot is wide,
 * and the dots are drawn smaller so that none overlaps another.
 */
import { addDays, shortDate } from "@/lib/orbit/dates";
import { isInHand, STRIP, type StripItem, type StripMark, type StripReading } from "@/lib/orbit/today-strip";

export const RINGS = {
  /** The picture's box. Its height is the centre's distance from the top, and the week labels under it. */
  width: 776,
  foot: 54,
  /** Today: the centre of every arc. */
  cx: 388,
  cy: 398,
  /** The arcs of today and of the last day, the dashed arc where the ten weeks end, where the beads sit, and the outer rule. */
  first: 36,
  last: 340,
  horizon: 350,
  bead: 365,
  outer: 380,
  /** How much of the way out a day with a date takes, and a day with none. */
  busy: 8.5,
  quiet: 2,
  /** The room one dot takes along its arc, and how far a side's first dot stands from the upright. */
  pitch: 8.3,
  channel: 17,
  /** How far round from the upright a side's dots may run, in degrees. */
  sweep: 84,
  /** A dot's width, and the least it is drawn at when the arcs sit close. */
  dot: 6.4,
  dotMin: 3.4,
  /** A gold label's height. */
  label: 22,
} as const;

export const RINGS_HEIGHT = RINGS.cy + RINGS.foot;

export type RingDot = {
  id: string;
  day: number;
  x: number;
  y: number;
  mark: StripMark;
  /** An internal deadline, drawn as a diamond. */
  internal: boolean;
};

/** Where a side of an arc ran out of room: how many dates are not drawn as dots there. */
export type RingMore = { day: number; side: "left" | "right"; x: number; y: number; count: number };

export type RingArc = {
  day: number;
  date: string;
  r: number;
  /** An NIH parent announcement falls on this day. */
  gold: boolean;
};

export type RingLabel = {
  day: number;
  /** The corner of the label's box, and its width. */
  x: number;
  y: number;
  width: number;
  /** "P01 · T32 · T35 +4". */
  family: string;
  /** "Jan 25". */
  when: string;
};

export type RingCap = { stretch: "tight" | "lost" | "closing" | "open"; x: number; y: number; width: number };

export type RingsLayout = {
  /** A day's distance from the centre, for any day on the line. */
  radius: (day: number) => number;
  /** The point at a distance and an angle from the upright, in degrees: negative to the left. */
  point: (r: number, degrees: number) => { x: number; y: number };
  arcs: RingArc[];
  dots: RingDot[];
  more: RingMore[];
  labels: RingLabel[];
  /** The faint arc at each week. */
  weeks: Array<{ day: number; r: number }>;
  /** The words under the base line: the first of each month, and the last day. */
  feet: Array<{ day: number; r: number; label: string }>;
  /** Where each stretch's words sit on the left side. */
  caps: RingCap[];
  /** The edges of the left side's stretches: thirty days, the last day to ask as looked ahead to, and two weeks past that. */
  rFloor: number;
  rAhead: number;
  rClosing: number;
  /** A dot's width in this picture. */
  dot: number;
};

/** The order of a side's dots out from the upright. */
const LEFT_ORDER: Record<StripMark, number> = { decide: 0, closing: 1, lost: 1, open: 1, tight: 2, asked: 3, answered: 3, developing: 3 };
const RIGHT_ORDER: Record<StripMark, number> = { asked: 0, answered: 1, developing: 2, decide: 3, closing: 3, lost: 3, open: 3, tight: 3 };

/** How wide a stretch's words are, near enough to keep two from touching. */
const CAP_WIDTH: Record<RingCap["stretch"], number> = { tight: 118, lost: 124, closing: 96, open: 122 };

/** Pure. Positions for the rings. The reading's own `ahead` sets where the last day to ask falls. */
export function layoutRings(reading: StripReading): RingsLayout {
  const { cx, cy } = RINGS;
  const busy = new Set(reading.days.map((d) => d.day));
  const along: number[] = [0];
  for (let day = 1; day <= STRIP.days; day++) along.push(along[day - 1]! + (busy.has(day) ? RINGS.busy : RINGS.quiet));
  const unit = (RINGS.last - RINGS.first) / along[STRIP.days]!;
  const radius = (day: number): number => {
    const at = Math.max(0, Math.min(STRIP.days, day));
    const lo = Math.floor(at);
    const hi = Math.min(STRIP.days, lo + 1);
    return RINGS.first + unit * (along[lo]! + (along[hi]! - along[lo]!) * (at - lo));
  };
  const point = (r: number, degrees: number) => {
    const t = (degrees * Math.PI) / 180;
    return { x: cx + r * Math.sin(t), y: cy - r * Math.cos(t) };
  };

  // The nearest two arcs with dates set how large a dot can be.
  const dated = reading.days.filter((d) => d.dates.length).map((d) => radius(d.day));
  let nearest = Infinity;
  for (let i = 1; i < dated.length; i++) nearest = Math.min(nearest, dated[i]! - dated[i - 1]!);
  const dot = Math.max(RINGS.dotMin, Math.min(RINGS.dot, nearest * 0.82));

  const arcs: RingArc[] = [];
  const dots: RingDot[] = [];
  const more: RingMore[] = [];
  /** How far round each day's right side is taken, for the gold labels to start past. */
  const taken = new Map<number, number>();
  for (const entry of reading.days) {
    const r = radius(entry.day);
    arcs.push({ day: entry.day, date: entry.date, r, gold: entry.parents.length > 0 });
    const start = (Math.asin(Math.min(0.9, RINGS.channel / r)) * 180) / Math.PI;
    const step = ((RINGS.pitch / r) * 180) / Math.PI;
    const room = Math.max(1, Math.floor((RINGS.sweep - start) / step));
    const side = (items: StripItem[], sign: -1 | 1): number => {
      // With more dates than places, the last place says how many are left.
      const shown = items.length > room ? room - 1 : items.length;
      items.slice(0, shown).forEach((d, i) => {
        const p = point(r, sign * (start + i * step));
        dots.push({ id: d.id, day: entry.day, x: p.x, y: p.y, mark: d.mark, internal: d.kind === "internal" });
      });
      if (shown < items.length) {
        const p = point(r, sign * (start + shown * step));
        more.push({ day: entry.day, side: sign < 0 ? "left" : "right", x: p.x, y: p.y, count: items.length - shown });
      }
      return start + Math.min(items.length, room) * step;
    };
    side(entry.dates.filter((d) => !isInHand(d.mark)).sort((a, b) => LEFT_ORDER[a.mark] - LEFT_ORDER[b.mark]), -1);
    taken.set(entry.day, side(entry.dates.filter((d) => isInHand(d.mark)).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "internal" ? -1 : 1) || RIGHT_ORDER[a.mark] - RIGHT_ORDER[b.mark]), 1));
  }

  // Gold labels stand on their own arcs on the right side, clear of the dots and of each other.
  const marks = [...dots, ...more];
  const angles: number[] = [];
  for (let a = 16; a <= 78; a += 3) angles.push(a);
  angles.sort((a, b) => Math.abs(a - 44) - Math.abs(b - 44));
  /** Every place a day's label could stand, the best first: near the middle of the side, and out from the arc before in toward the upright. */
  const wanted = reading.days
    .filter((d) => d.parents.length)
    .map((entry) => {
      const r = radius(entry.day);
      const when = shortDate(entry.date);
      const width = Math.ceil(34 + entry.family.length * 7.1 + 8 + when.length * 6.4);
      const places: RingLabel[] = [];
      for (const angle of angles) {
        // Past the day's own dots.
        if (angle < (taken.get(entry.day) ?? 0) + 7) continue;
        const p = point(r, angle);
        for (const x of [p.x - 3, p.x - width + 6]) {
          const y = p.y - RINGS.label / 2;
          if (x < cx + 40 || y + RINGS.label > cy - 6) continue;
          if (Math.hypot(x + width - cx, cy - y) > RINGS.horizon - 3) continue;
          if (marks.some((m) => m.x > x - 5 && m.x < x + width + 5 && m.y > y - 5 && m.y < y + RINGS.label + 5)) continue;
          places.push({ day: entry.day, x, y, width, family: entry.family, when });
        }
      }
      return places;
    })
    .filter((places) => places.length)
    // The day with the fewest places chooses first.
    .sort((a, b) => a.length - b.length || b[0]!.day - a[0]!.day);
  const touch = (a: RingLabel, b: RingLabel): boolean => a.x < b.x + b.width + 8 && b.x < a.x + a.width + 8 && a.y < b.y + RINGS.label + 4 && b.y < a.y + RINGS.label + 4;
  // Every way of placing them is tried in turn, best places first, until all stand or the search has run long enough. The most labels wins.
  let labels: RingLabel[] = [];
  let tries = 0;
  const search = (at: number, placed: RingLabel[]): boolean => {
    if (placed.length > labels.length) labels = placed.slice();
    if (at === wanted.length) return placed.length === wanted.length;
    for (const place of wanted[at]!) {
      if ((tries += 1) > 20_000) return true;
      if (placed.some((o) => touch(place, o))) continue;
      placed.push(place);
      if (search(at + 1, placed)) return true;
      placed.pop();
    }
    // This day goes without a label, and the rest are still tried.
    return search(at + 1, placed);
  };
  search(0, []);
  labels.sort((a, b) => a.day - b.day);

  const weeks: RingsLayout["weeks"] = [];
  for (let day = 7; day <= STRIP.days; day += 7) weeks.push({ day, r: radius(day) });

  // Under the base line: the first of each month, and the last day, where they have room to be read.
  const feet: RingsLayout["feet"] = [];
  for (let day = 1; day <= STRIP.days; day++) {
    const date = addDays(reading.today, day);
    if (date.slice(8, 10) !== "01" && day !== STRIP.days) continue;
    const r = radius(day);
    const before = feet.length ? feet[feet.length - 1]!.r : 0;
    // The last day gives way to a month that starts beside it.
    if (r - before < 46) continue;
    feet.push({ day, r, label: shortDate(date) });
  }

  const rFloor = radius(STRIP.floor - 0.5);
  const rAhead = radius(STRIP.floor + reading.ahead - 0.5);
  const rClosing = radius(Math.min(STRIP.days, STRIP.floor + reading.ahead + STRIP.closing + 0.5));

  // Each stretch's words sit on the left side, near the base line. One that would touch another steps up round its arc.
  const caps: RingCap[] = [];
  const stretches: Array<[RingCap["stretch"], number]> = [
    ["tight", (RINGS.first + rFloor) / 2 + 6],
    ...(reading.ahead ? [["lost", (rFloor + rAhead) / 2] as [RingCap["stretch"], number]] : []),
    ["closing", (rAhead + rClosing) / 2],
    ["open", (rClosing + RINGS.last) / 2],
  ];
  for (const [stretch, r] of stretches) {
    const width = CAP_WIDTH[stretch];
    for (const angle of [-79, -67, -55, -43]) {
      const p = point(r, angle);
      const x = p.x - width / 2;
      const y = p.y - 15;
      if (x < 2 || caps.some((o) => x < o.x + o.width + 6 && o.x < x + width + 6 && y < o.y + 20 && o.y < y + 20)) continue;
      caps.push({ stretch, x, y, width });
      break;
    }
  }

  return { radius, point, arcs, dots, more, labels, weeks, feet, caps, rFloor, rAhead, rClosing, dot };
}

/**
 * Pure. What a broken picture looks like: a dot outside the half-disc or over
 * another, a gold label outside the dashed arc, over a dot or over another
 * label. Empty when the layout holds.
 */
export function ringFaults(layout: RingsLayout): string[] {
  const faults: string[] = [];
  const { cx, cy } = RINGS;
  for (const d of layout.dots) {
    if (d.y > cy + 0.001 || Math.hypot(d.x - cx, d.y - cy) > RINGS.last + 0.5) faults.push(`${d.id} is outside the half-disc`);
  }
  for (let i = 0; i < layout.dots.length; i++) {
    for (let j = i + 1; j < layout.dots.length; j++) {
      const a = layout.dots[i]!;
      const b = layout.dots[j]!;
      if (Math.hypot(a.x - b.x, a.y - b.y) < layout.dot - 0.05) faults.push(`${a.id} is over ${b.id}`);
    }
  }
  for (const l of layout.labels) {
    if (Math.hypot(l.x + l.width - cx, cy - l.y) > RINGS.horizon || l.y + RINGS.label > cy || l.x < cx) faults.push(`the label of day ${l.day} is outside its side`);
    if ([...layout.dots, ...layout.more].some((m) => m.x > l.x && m.x < l.x + l.width && m.y > l.y && m.y < l.y + RINGS.label)) faults.push(`the label of day ${l.day} is over a dot`);
    for (const o of layout.labels) {
      if (o.day > l.day && l.x < o.x + o.width && o.x < l.x + l.width && l.y < o.y + RINGS.label && o.y < l.y + RINGS.label) faults.push(`the labels of days ${l.day} and ${o.day} touch`);
    }
  }
  for (const c of layout.caps) {
    for (const o of layout.caps) if (o.stretch > c.stretch && c.x < o.x + o.width && o.x < c.x + c.width && c.y < o.y + 18 && o.y < c.y + 18) faults.push(`the words for ${c.stretch} and ${o.stretch} touch`);
  }
  return faults;
}
