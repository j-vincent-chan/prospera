import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/orbit/dates";
import { FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureStripDates, fixtureStripParents, fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { ASK_FLOOR_DAYS, buildToday, type ParentDate, type StripDate } from "@/lib/orbit/today";
import { readStrip, STRIP, STRIP_LAYOUTS } from "@/lib/orbit/today-strip";
import { layoutLine, LINE, LINE_AXIS, lineFaults, lineLayouts, plotWidth } from "@/lib/orbit/today-strip-line";

const today = FIXTURE_TODAY;
const date = (day: number, over: Partial<StripDate> = {}): StripDate => {
  const kind = over.kind ?? "sponsor";
  return { id: `d${day}-${kind}-${over.stage ?? "none"}-${over.title ?? ""}`, day, date: addDays(today, day), kind, title: `Notice ${day}`, sub: "x", href: "/orbit/opportunities", stage: "none", standing: "2 in range · nobody asked", askBy: kind === "internal" ? null : day - ASK_FLOOR_DAYS, working: day, facts: [], tier: null, ...over };
};
const parent = (day: number, code: string = "R01", n = 0): ParentDate => ({ id: `p${day}-${code}-${n}`, title: `Parent ${code}`, code, date: addDays(today, day), day, when: `day ${day}`, forecast: false, href: "/orbit/opportunities" });
/** Many dates on one day. */
const pile = (day: number, count: number, over: Partial<StripDate> = {}): StripDate[] => Array.from({ length: count }, (_, i) => date(day, { ...over, id: `pile${day}-${over.stage ?? "none"}-${i}` }));

/** Each layout, checked at every width from the one it was worked out for up to a very wide screen. */
const holdsEverywhere = (dates: readonly StripDate[], parents: readonly ParentDate[] = []) => {
  const reading = readStrip(dates, parents, today);
  for (const { width } of STRIP_LAYOUTS) {
    const layout = layoutLine(reading, width);
    for (let w = width; w <= 2200; w += 20) expect(lineFaults(layout, w), `the ${width}px layout at ${w}px`).toEqual([]);
  }
  return layoutLine(reading);
};

/** A repeatable scatter, so a failure can be run again. */
function scatter(seed: number, count: number): { dates: StripDate[]; parents: ParentDate[] } {
  let s = seed;
  const next = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const dates = Array.from({ length: count }, (_, i) => date(Math.floor(next() * 85), { id: `s${seed}-${i}`, kind: next() < 0.2 ? "internal" : "sponsor", stage: (["none", "none", "asked", "developing"] as const)[Math.floor(next() * 4)]! }));
  const parents = Array.from({ length: 1 + (seed % 7) }, (_, i) => parent(Math.floor(next() * 71), ["R01", "R21", "P01", "T32", "K99"][i % 5]!, i));
  return { dates, parents };
}

describe("no dates", () => {
  it("is an empty line", () => {
    const layout = holdsEverywhere([]);
    expect(layout).toMatchObject({ columns: [], flags: [], parents: [], parentRows: 0, guides: [] });
    expect(layout.height).toBe(LINE_AXIS + LINE.ticks);
  });
});

describe("every date, stacked on its day", () => {
  it("gives each day one column at its share of the line, with a brick for each sponsor date and a diamond for each internal deadline", () => {
    const layout = holdsEverywhere([date(0), date(35), date(35, { title: "b" }), date(35, { kind: "internal" }), date(70)]);
    expect(layout.columns.map((c) => [c.day, c.x, c.bricks.length, c.diamonds.length, c.count])).toEqual([[0, 0, 1, 0, 1], [35, 0.5, 2, 1, 3], [70, 1, 1, 0, 1]]);
  });

  it("stands what someone is already on at the foot of the stack, and what nobody has been asked about on top", () => {
    const layout = layoutLine(readStrip([date(40), date(40, { stage: "developing" }), date(40, { stage: "asked" }), date(40, { stage: "answered" }), date(40, { title: "z" })], [], today));
    expect(layout.columns[0]!.bricks).toEqual(["developing", "answered", "asked", "closing", "closing"]);
  });

  it("draws a day's height by how many dates it holds", () => {
    const layout = layoutLine(readStrip([...pile(46, 29), ...pile(50, 4), date(12)], [], today));
    const [one, heavy, few] = layout.columns;
    expect(heavy!.top - 3).toBeCloseTo(29 * layout.step, 6);
    expect(few!.top - 3).toBeCloseTo(4 * layout.step, 6);
    expect(one!.top - 3).toBeCloseTo(layout.step, 6);
  });

  it("always fits the tallest day, by drawing thinner bricks", () => {
    for (const count of [1, 8, 20, 29, 60, 150]) {
      const layout = holdsEverywhere(pile(46, count));
      expect(layout.columns[0]!.head).toBeLessThanOrEqual(LINE.col + LINE.flag);
      expect(layout.step).toBeLessThanOrEqual(LINE.brick);
      expect(layout.brickHeight).toBeGreaterThan(0);
      expect(layout.brickHeight).toBeLessThanOrEqual(layout.step);
    }
    expect(layoutLine(readStrip(pile(46, 3), [], today)).step).toBe(LINE.brick);
  });

  it("says how many a day holds from two up, and how many are still to ask on the heaviest days", () => {
    const dates = [date(10, { stage: "asked" }), ...pile(20, 3), ...pile(46, 6), ...pile(46, 3, { stage: "asked" }), ...pile(60, 8, { stage: "developing" })];
    const layout = layoutLine(readStrip(dates, [], today));
    expect(layout.columns.map((c) => [c.day, c.count, c.says, c.toAsk])).toEqual([[10, 1, "none", null], [20, 3, "count", null], [46, 9, "heavy", "6 to ask"], [60, 8, "heavy", "all asked"]]);
    expect(layout.columns.map((c) => c.head - c.top)).toEqual([0, LINE.count, LINE.countBig, LINE.countBig]);
    // The asks for day 46 are open for more than two weeks, so nothing there is closing.
    expect(layout.columns[2]!.closing).toBe(false);
    expect(layoutLine(readStrip(pile(40, 8), [], today)).columns[0]).toMatchObject({ toAsk: "8 to ask", closing: true });
  });
});

describe("the labels of internal deadlines, on a busy strip", () => {
  const busy = [...pile(46, 20), ...pile(57, 12), ...pile(35, 6)];

  it("gives each a label over its own mark, with what the label says", () => {
    const layout = holdsEverywhere([...busy, date(10, { kind: "internal", title: "Campus selection", sub: "Dec 31 · Internal deadline", standing: "3 in range · nobody asked" })]);
    expect(layout.flags).toHaveLength(1);
    expect(layout.flags[0]).toMatchObject({ kind: "internal", day: 10, side: "right", title: "Campus selection", sub: "Dec 31 · Internal deadline", standing: "3 in range · nobody asked", warn: true, mark: "decide", more: 0, height: LINE.flagH });
    expect(layout.flags[0]!.y).toBeGreaterThanOrEqual(layout.flags[0]!.from + 4);
  });

  it("labels no other date, which its day's count and list give", () => {
    const layout = layoutLine(readStrip([...busy, date(3), date(12)], [], today));
    expect(layout.flags).toEqual([]);
  });

  it("says plainly where a deadline is in hand, and how many more share its day", () => {
    const layout = layoutLine(readStrip([...busy, date(10, { kind: "internal", stage: "asked", title: "a" }), date(10, { kind: "internal", title: "b" })], [], today));
    // The one nobody has been asked about is the one named.
    expect(layout.flags[0]).toMatchObject({ title: "b", warn: true, more: 1 });
    expect(layoutLine(readStrip([...busy, date(10, { kind: "internal", stage: "asked" })], [], today)).flags[0]).toMatchObject({ warn: false, mark: "asked" });
  });

  it("lifts a label over the stacks it spans, and runs it left where the plot ends", () => {
    const layout = holdsEverywhere([...busy, date(28, { kind: "internal" }), date(69, { kind: "internal" })]);
    expect(layout.flags.map((f) => [f.day, f.side])).toEqual([[28, "left"], [69, "left"]]);
    // To the right, day 28's label would have to stand over the tall stack on day 46. To the left nothing is under it, so it sits just over its own mark.
    expect(layout.flags[0]!.y).toBe(layout.flags[0]!.from + 4);
    // A label near the start of the line can only run right. There it sits over the count of the stack it spans.
    const low = layoutLine(readStrip([...pile(10, 6), ...pile(60, 20), date(5, { kind: "internal" })], [], today));
    expect(low.flags[0]).toMatchObject({ day: 5, side: "right" });
    expect(low.flags[0]!.y).toBe(low.columns.find((c) => c.day === 10)!.head + 6);
  });

  it("gives up a label that has nowhere to stand, and keeps the mark", () => {
    // Day 44 is two days from the tallest stack: a label on either side would have to stand over it, above the plot.
    const layout = holdsEverywhere([...busy, date(44, { kind: "internal" })]);
    expect(layout.flags).toEqual([]);
    expect(layout.columns.find((c) => c.day === 44)!.diamonds).toEqual(["decide"]);
  });

  it("keeps the nearest deadlines' labels where not every one fits", () => {
    const crowded = Array.from({ length: 12 }, (_, i) => date(2 + i * 3, { kind: "internal", title: `Deadline ${i}` }));
    const layout = holdsEverywhere([...busy, ...crowded]);
    expect(layout.flags.length).toBeGreaterThan(1);
    expect(layout.flags.length).toBeLessThanOrEqual(LINE.flags);
    expect(layout.flags[0]!.day).toBe(2);
  });
});

describe("the labels on a quiet strip", () => {
  it("names each day that holds one date as well, stepping down toward the line", () => {
    const layout = holdsEverywhere([date(5, { title: "First" }), date(12, { title: "Second" }), date(19, { title: "Third" }), date(60, { title: "Far" })]);
    expect(layout.flags.map((f) => [f.title, f.kind, f.height])).toEqual([["First", "sponsor", LINE.flagShort], ["Second", "sponsor", LINE.flagShort], ["Third", "sponsor", LINE.flagShort], ["Far", "sponsor", LINE.flagShort]]);
    // The three close days step down, nearest highest, so each stem falls clear of the labels under it.
    const [a, b, c, far] = layout.flags;
    expect(a!.y).toBeGreaterThan(b!.y);
    expect(b!.y).toBeGreaterThan(c!.y);
    // The one far off breaks no rule on the highest lane, so it takes it, as a lone label always has.
    expect(far!.y).toBe(a!.y);
    expect(c!.y).toBe(LINE.laneBase);
    // With no close days, every label shares the lane nearest the line.
    expect(layoutLine(readStrip([date(5), date(40)], [], today)).flags.map((f) => f.y)).toEqual([LINE.laneBase, LINE.laneBase]);
  });

  it("gives an internal deadline its taller label among them", () => {
    const layout = holdsEverywhere([date(8, { kind: "internal", title: "Campus" }), date(21), date(29), date(50)]);
    expect(layout.flags.find((f) => f.title === "Campus")).toMatchObject({ kind: "internal", height: LINE.flagH });
    expect(layout.flags.filter((f) => f.kind === "sponsor").every((f) => f.height === LINE.flagShort)).toBe(true);
  });

  it("names no day that holds several dates, and stops naming days once the strip is busy", () => {
    const layout = layoutLine(readStrip([date(10), date(10, { title: "b" }), date(40)], [], today));
    expect(layout.flags.map((f) => f.day)).toEqual([40]);
    const busy = Array.from({ length: LINE.quiet + 1 }, (_, i) => date(2 + i * 4));
    expect(layoutLine(readStrip(busy, [], today)).flags).toEqual([]);
    expect(layoutLine(readStrip(busy.slice(1), [], today)).flags.length).toBeGreaterThan(3);
  });

  it("lays out the invented day without a fault, with the internal deadline named", () => {
    const page = buildToday(fixtureTodayFacts({ community: null, includeLeads: false, extras: true }));
    const layout = holdsEverywhere(page.dates, page.parents);
    expect(layout.flags[0]).toMatchObject({ kind: "internal", title: "Islet repair after autoimmune injury", sub: "Dec 29 · Internal deadline", standing: "3 in range · nobody asked" });
    expect(layout.flags.length).toBeGreaterThanOrEqual(4);
  });
});

describe("the parent lane", () => {
  it("has a square for each day one is due, named by its award types", () => {
    const layout = holdsEverywhere([date(20)], [parent(10), parent(30, "P01"), parent(30, "T32", 1), parent(66, "R21")]);
    expect(layout.parents.map((p) => [p.day, p.family, p.when, p.count, p.lane, p.side, p.compact])).toEqual([
      [10, "R01", "Dec 31 · 1 parent", 1, 0, "right", false],
      [30, "P01 · T32", "Jan 20 · 2 parents", 2, 0, "right", false],
      [66, "R21", "Feb 25 · 1 parent", 1, 0, "left", false],
    ]);
    expect(layout.parentRows).toBe(1);
    expect(layout.height).toBe(LINE_AXIS + LINE.ticks + LINE.laneHead + LINE.laneRow + 6);
  });

  it("steps the NIH standard dates, which fall close together, onto rows under the squares", () => {
    // Feb 5, Feb 12 and Feb 16 from Dec 21.
    const layout = holdsEverywhere([], [parent(46), parent(53, "P01"), parent(57, "R21")]);
    expect(layout.parents.every((p) => p.lane != null)).toBe(true);
    expect(layout.parentRows).toBeGreaterThan(1);
    expect(layout.parentRows).toBeLessThanOrEqual(LINE.lanes);
  });

  it("cuts a label that does not fit to its award types, and keeps the square where even that does not fit", () => {
    const crowded = layoutLine(readStrip([], Array.from({ length: 71 }, (_, day) => parent(day)), today));
    expect(crowded.parents).toHaveLength(71);
    expect(crowded.parents.some((p) => p.compact && p.lane != null)).toBe(true);
    expect(crowded.parents.some((p) => p.lane == null)).toBe(true);
    expect(crowded.parentRows).toBeLessThanOrEqual(LINE.lanes);
    holdsEverywhere([], Array.from({ length: 71 }, (_, day) => parent(day)));
  });

  it("leaves out one with no date, a date that has passed, and one past the end of the line", () => {
    const undated: ParentDate = { ...parent(1), date: null, day: null };
    expect(layoutLine(readStrip([], [undated, parent(-1), parent(71), parent(70)], today)).parents.map((p) => p.day)).toEqual([70]);
  });

  it("runs a fine rule up from each parent day, broken where its own stack and a label stand", () => {
    const layout = layoutLine(readStrip([...pile(46, 10), ...pile(20, 20), date(44, { kind: "internal" })], [parent(46), parent(68, "P01")], today));
    const top = LINE.col + LINE.flag;
    const own = layout.columns.find((c) => c.day === 46)!;
    const on46 = layout.guides.filter((g) => g.day === 46);
    // Nothing of the rule is drawn through the day's own stack and count.
    expect(Math.min(...on46.map((g) => g.from))).toBeGreaterThanOrEqual(own.head + 5);
    for (const g of layout.guides) {
      expect(g.to).toBeGreaterThan(g.from);
      expect(g.to).toBeLessThanOrEqual(top);
      for (const f of layout.flags) {
        const a = f.side === "right" ? f.x : f.x - LINE.flagW / plotWidth(layout, layout.width);
        const spans = a < g.x && g.x < a + LINE.flagW / plotWidth(layout, layout.width);
        if (spans) expect(g.to <= f.y || g.from >= f.y + f.height).toBe(true);
      }
    }
    // A day with nothing on it has the rule whole.
    expect(layout.guides.filter((g) => g.day === 68)).toEqual([{ day: 68, x: 68 / STRIP.days, from: 0, to: top }]);
  });
});

describe("crowded and scattered dates", () => {
  it("holds for any scatter of dates and parent announcements, at every width", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = scatter(seed, 6 + (seed % 60));
      holdsEverywhere(s.dates, s.parents);
    }
  });

  it("holds for a date on every day, and for an internal deadline on every day", () => {
    holdsEverywhere(Array.from({ length: 71 }, (_, day) => date(day)));
    holdsEverywhere(Array.from({ length: 71 }, (_, day) => date(day, { kind: "internal" })));
  });

  it("holds for every invented strip the fixtures page can ask for", () => {
    const page = buildToday({ ...fixtureTodayFacts({ community: null, includeLeads: false, extras: true }), parents: fixtureStripParents() });
    for (const count of [0, 1, 2, 25, 60, 160, 240]) holdsEverywhere(fixtureStripDates(count), page.parents);
  });

  it("marks every date on the line, in every layout", () => {
    const dates = fixtureStripDates(160);
    const onLine = dates.filter((d) => d.day <= STRIP.days).length;
    for (const { layout } of lineLayouts(readStrip(dates, [], today))) expect(layout.columns.reduce((sum, c) => sum + c.bricks.length + c.diamonds.length, 0)).toBe(onLine);
  });
});

describe("the layouts", () => {
  it("are worked out one for each range of screen widths", () => {
    expect(lineLayouts(readStrip(fixtureStripDates(25), [], today)).map((l) => [l.from, l.layout.width])).toEqual(STRIP_LAYOUTS.map((l) => [l.from, l.width]));
  });

  it("stand the dates past the ten weeks beside the plot only where the strip is wide enough", () => {
    const reading = readStrip(fixtureStripDates(25), [], today);
    expect(lineLayouts(reading).map((l) => l.layout.after)).toEqual([false, true, true]);
    expect(plotWidth({ after: false }, 780)).toBe(780);
    expect(plotWidth({ after: true }, 960)).toBe(960 - LINE.after - LINE.afterGap);
  });

  it("draw a brick narrower than its day, so two days in a row stand apart", () => {
    for (const { layout } of lineLayouts(readStrip(fixtureStripDates(25), [], today))) {
      expect(layout.brick).toBeGreaterThan(0.4);
      expect(layout.brick).toBeLessThan(0.75);
    }
  });
});
