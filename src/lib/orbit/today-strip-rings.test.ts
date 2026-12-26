import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/orbit/dates";
import { FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureStripDates, fixtureStripParents, fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { ASK_FLOOR_DAYS, buildToday, type ParentDate, type StripDate } from "@/lib/orbit/today";
import { readStrip, STRIP } from "@/lib/orbit/today-strip";
import { layoutRings, ringFaults, RINGS, RINGS_HEIGHT } from "@/lib/orbit/today-strip-rings";

const today = FIXTURE_TODAY;
const date = (day: number, over: Partial<StripDate> = {}): StripDate => {
  const kind = over.kind ?? "sponsor";
  return { id: `d${day}-${kind}-${over.stage ?? "none"}-${over.title ?? ""}`, day, date: addDays(today, day), kind, title: `Notice ${day}`, sub: "x", href: "/orbit/opportunities", stage: "none", standing: "2 in range · nobody asked", askBy: kind === "internal" ? null : day - ASK_FLOOR_DAYS, working: day, facts: [], tier: null, ...over };
};
const parent = (day: number, code: string = "R01", n = 0): ParentDate => ({ id: `p${day}-${code}-${n}`, title: `Parent ${code}`, code, date: addDays(today, day), day, when: `day ${day}`, forecast: false, href: "/orbit/opportunities" });
const pile = (day: number, count: number, over: Partial<StripDate> = {}): StripDate[] => Array.from({ length: count }, (_, i) => date(day, { ...over, id: `pile${day}-${over.stage ?? "none"}-${i}` }));
const rings = (dates: readonly StripDate[], parents: readonly ParentDate[] = [], ahead = 0) => layoutRings(readStrip(dates, parents, today, ahead));
/** The picture, checked for a fault. */
const holds = (dates: readonly StripDate[], parents: readonly ParentDate[] = [], ahead = 0) => {
  const layout = rings(dates, parents, ahead);
  expect(ringFaults(layout)).toEqual([]);
  return layout;
};
const { cx, cy } = RINGS;
const out = (p: { x: number; y: number }) => Math.hypot(p.x - cx, p.y - cy);

describe("distance is time", () => {
  it("puts today at the centre's own arc and the last day at the outermost, with every day between in order", () => {
    const layout = holds([date(10), date(40)]);
    expect(layout.radius(0)).toBe(RINGS.first);
    expect(layout.radius(STRIP.days)).toBeCloseTo(RINGS.last, 6);
    for (let day = 1; day <= STRIP.days; day++) expect(layout.radius(day)).toBeGreaterThan(layout.radius(day - 1));
  });

  it("gives a day with a date more of the way out than a day with none", () => {
    const layout = holds([date(10), date(40)]);
    const step = (day: number) => layout.radius(day) - layout.radius(day - 1);
    expect(step(10) / step(11)).toBeCloseTo(RINGS.busy / RINGS.quiet, 6);
    expect(step(40)).toBeCloseTo(step(10), 6);
    // A day that only a parent announcement falls on is given the room too.
    const gold = holds([date(10)], [parent(40)]);
    expect(gold.radius(40) - gold.radius(39)).toBeCloseTo(gold.radius(10) - gold.radius(9), 6);
  });

  it("draws an arc for every day with a date or a parent announcement, gold for the parent days", () => {
    const layout = holds([date(10), date(46)], [parent(46), parent(57, "P01")]);
    expect(layout.arcs.map((a) => [a.day, a.gold])).toEqual([[10, false], [46, true], [57, true]]);
    expect(layout.arcs[1]!.r).toBe(layout.radius(46));
    expect(layout.weeks.map((w) => w.day)).toEqual([7, 14, 21, 28, 35, 42, 49, 56, 63, 70]);
  });
});

describe("the two sides", () => {
  it("puts the dates nobody has been asked about on the left, and the ones with someone on them on the right", () => {
    const layout = holds([date(46), date(46, { title: "b" }), date(20), date(46, { stage: "asked" }), date(46, { stage: "answered" }), date(46, { stage: "developing" }), date(60, { kind: "internal" }), date(60, { kind: "internal", stage: "asked" })]);
    const left = layout.dots.filter((d) => d.x < cx);
    const right = layout.dots.filter((d) => d.x > cx);
    expect(left.map((d) => d.mark).sort()).toEqual(["decide", "open", "open", "tight"]);
    expect(right.map((d) => d.mark).sort()).toEqual(["answered", "asked", "asked", "developing"]);
    expect(left.length + right.length).toBe(layout.dots.length);
  });

  it("puts every dot on its own day's arc, above the base line and clear of the upright", () => {
    const layout = holds([...pile(46, 12), ...pile(46, 5, { stage: "asked" }), date(3), date(70)]);
    for (const d of layout.dots) {
      expect(out(d)).toBeCloseTo(layout.radius(d.day), 6);
      expect(d.y).toBeLessThanOrEqual(cy);
      expect(Math.abs(d.x - cx)).toBeGreaterThanOrEqual(RINGS.channel - 0.001);
    }
  });

  it("runs a side's dots out from the upright in order: a decision first on the left, the furthest along last on the right", () => {
    const layout = holds([date(46, { kind: "internal" }), date(46), date(46, { stage: "developing" }), date(46, { stage: "asked" }), date(46, { stage: "answered" })]);
    const byAngle = (side: -1 | 1) => layout.dots.filter((d) => Math.sign(d.x - cx) === side).sort((a, b) => Math.abs(a.x - cx) - Math.abs(b.x - cx)).map((d) => d.mark);
    expect(byAngle(-1)).toEqual(["decide", "open"]);
    expect(byAngle(1)).toEqual(["asked", "answered", "developing"]);
  });

  it("marks an internal deadline apart, whichever side it is on", () => {
    const layout = holds([date(30, { kind: "internal" }), date(30, { kind: "internal", stage: "asked" }), date(30)]);
    expect(layout.dots.filter((d) => d.internal).map((d) => [d.mark, d.x < cx])).toEqual([["decide", true], ["asked", false]]);
  });
});

describe("nothing is left off", () => {
  it("says how many more there are where a side of an arc runs out of room", () => {
    // Day 2 is close to the centre, where an arc holds only a few dots.
    const layout = holds([...pile(2, 40), ...pile(2, 3, { stage: "asked" })]);
    const left = layout.dots.filter((d) => d.x < cx).length;
    expect(layout.more).toHaveLength(1);
    expect(layout.more[0]).toMatchObject({ day: 2, side: "left" });
    expect(left + layout.more[0]!.count).toBe(40);
    expect(layout.dots.filter((d) => d.x > cx)).toHaveLength(3);
  });

  it("draws every date as a dot where there is room, which there is on a far arc", () => {
    const layout = holds([...pile(60, 40), ...pile(60, 30, { stage: "asked" })]);
    expect(layout.more).toEqual([]);
    expect(layout.dots).toHaveLength(70);
  });

  it("draws the dots smaller when days in a row have dates, so that none is over another", () => {
    const every = holds(Array.from({ length: 71 }, (_, day) => date(day)));
    expect(every.dot).toBeLessThan(RINGS.dot);
    expect(every.dot).toBeGreaterThanOrEqual(RINGS.dotMin);
    expect(holds([date(10), date(40)]).dot).toBe(RINGS.dot);
  });
});

describe("the left side's stretches", () => {
  it("has its edges at thirty days and two weeks past it, and words for each stretch", () => {
    const layout = holds([date(10), date(35), date(60)]);
    expect(layout.rFloor).toBeCloseTo(layout.radius(STRIP.floor - 0.5), 6);
    expect(layout.rAhead).toBe(layout.rFloor);
    expect(layout.rClosing).toBeCloseTo(layout.radius(STRIP.floor + STRIP.closing + 0.5), 6);
    expect(layout.caps.map((c) => c.stretch)).toEqual(["tight", "closing", "open"]);
    for (const c of layout.caps) expect(c.x + c.width).toBeLessThanOrEqual(cx);
  });

  it("moves the edges out when looking ahead, and names what closes first", () => {
    const layout = holds([date(10), date(35), date(60)], [], 14);
    expect(layout.rAhead).toBeGreaterThan(layout.rFloor);
    expect(layout.rAhead).toBeCloseTo(layout.radius(STRIP.floor + 14 - 0.5), 6);
    expect(layout.rClosing).toBeCloseTo(layout.radius(STRIP.floor + 14 + STRIP.closing + 0.5), 6);
    expect(layout.caps.map((c) => c.stretch)).toEqual(["tight", "lost", "closing", "open"]);
  });
});

describe("parent dates", () => {
  it("writes each day's award types on its own arc, on the right side, clear of the dots and of each other", () => {
    // Jan 5, Jan 25, Feb 5, Feb 12 and Feb 16 from Dec 21.
    const parents = [parent(15, "R43"), parent(15, "R44", 1), parent(35, "P01"), parent(35, "T32", 1), parent(35, "T35", 2), parent(35, "R25", 3), parent(46), parent(53, "P01"), parent(57, "R21"), parent(57, "R03", 1)];
    const layout = holds([...pile(46, 18), ...pile(46, 8, { stage: "asked" }), ...pile(57, 10), date(35), date(20)], parents);
    expect(layout.labels.map((l) => [l.day, l.family, l.when])).toEqual([[15, "R43 · R44", "Jan 5"], [35, "P01 · T32 · T35 +1", "Jan 25"], [46, "R01", "Feb 5"], [53, "P01", "Feb 12"], [57, "R21 · R03", "Feb 16"]]);
    for (const l of layout.labels) expect(l.x).toBeGreaterThan(cx);
  });

  it("leaves a label out where it has nowhere to stand, and keeps the gold arc", () => {
    // So many dates are in hand on the day that its side of the arc is full.
    const layout = holds(pile(46, 200, { stage: "asked" }), [parent(46)]);
    expect(layout.labels).toEqual([]);
    expect(layout.more).toHaveLength(1);
    expect(layout.arcs.find((a) => a.day === 46)).toMatchObject({ gold: true });
  });
});

describe("under the base line", () => {
  it("names the first of each month and leaves out a label that would sit on another", () => {
    // From Dec 21: Jan 1 is day 11, Feb 1 is day 42, Mar 1 is the last day.
    const layout = holds(fixtureStripDates(25));
    expect(layout.feet.map((f) => [f.day, f.label])).toEqual([[11, "Jan 1"], [42, "Feb 1"], [70, "Mar 1"]]);
    for (let i = 1; i < layout.feet.length; i++) expect(layout.feet[i]!.r - layout.feet[i - 1]!.r).toBeGreaterThanOrEqual(46);
  });
});

describe("crowded and scattered dates", () => {
  it("holds for any scatter, looking ahead or not", () => {
    for (let seed = 1; seed <= 30; seed++) {
      let s = seed;
      const next = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
      const dates = Array.from({ length: 6 + (seed % 90) }, (_, i) => date(Math.floor(next() * 85), { id: `s${seed}-${i}`, kind: next() < 0.2 ? "internal" : "sponsor", stage: (["none", "none", "asked", "developing"] as const)[Math.floor(next() * 4)]! }));
      const parents = Array.from({ length: 1 + (seed % 7) }, (_, i) => parent(Math.floor(next() * 71), ["R01", "R21", "P01", "T32", "K99"][i % 5]!, i));
      holds(dates, parents, [0, 7, 14, 21][seed % 4]!);
    }
  });

  it("holds for no dates, for a date on every day, and for every invented strip the fixtures page can ask for", () => {
    expect(holds([])).toMatchObject({ dots: [], more: [], labels: [], arcs: [] });
    holds(Array.from({ length: 71 }, (_, day) => date(day)));
    const page = buildToday({ ...fixtureTodayFacts({ community: null, includeLeads: false, extras: true }), parents: fixtureStripParents() });
    for (const count of [0, 1, 2, 25, 60, 160, 240]) {
      const dates = fixtureStripDates(count);
      const layout = holds(dates, page.parents);
      const onLine = dates.filter((d) => d.day <= STRIP.days).length;
      expect(layout.dots.length + layout.more.reduce((sum, m) => sum + m.count, 0)).toBe(onLine);
    }
  });

  it("is one size, whatever it holds", () => {
    expect(RINGS_HEIGHT).toBe(RINGS.cy + RINGS.foot);
    for (const d of holds(fixtureStripDates(160)).dots) {
      expect(d.x).toBeGreaterThan(0);
      expect(d.x).toBeLessThan(RINGS.width);
      expect(d.y).toBeGreaterThan(0);
    }
  });
});
