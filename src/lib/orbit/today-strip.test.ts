import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/orbit/dates";
import { FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureStripDates, fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { buildToday, type StripDate } from "@/lib/orbit/today";
import { laterLine, layoutParents, layoutStrip, PARENT_STRIP, parentFaults, parentLayouts, STRIP, STRIP_LAYOUTS, stripFaults, stripLayouts, stripTicks } from "@/lib/orbit/today-strip";

const today = FIXTURE_TODAY;
const date = (day: number, over: Partial<StripDate> = {}): StripDate => ({ id: `d${day}-${over.kind ?? "sponsor"}-${over.title ?? ""}`, day, date: addDays(today, day), kind: "sponsor", title: `Notice ${day}`, sub: "x", href: `/orbit/opportunities/${day}`, ...over });

/** Each layout, checked at every width from the one it was worked out for up to a very wide screen. */
const holdsEverywhere = (dates: readonly StripDate[]) => {
  for (const { width } of STRIP_LAYOUTS) {
    const layout = layoutStrip(dates, today, { ...STRIP, width });
    for (let w = width; w <= 2200; w += 20) expect(stripFaults(layout, w), `the ${width}px layout at ${w}px`).toEqual([]);
  }
  return layoutStrip(dates, today);
};

/** A repeatable scatter of dates, so a failure can be run again. */
function scatter(seed: number, count: number): StripDate[] {
  let s = seed;
  const next = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  return Array.from({ length: count }, (_, i) => date(Math.floor(next() * 85), { id: `s${seed}-${i}`, kind: next() < 0.3 ? "internal" : "sponsor" }));
}

describe("the widths a layout is worked out for", () => {
  it("are never wider than the page gives the strip, even with a scrollbar", () => {
    // The page's side padding is clamp(18px, 5vw, 72px), and a scrollbar can take 17px.
    const strip = (screen: number) => screen - 17 - 2 * Math.min(72, Math.max(18, screen * 0.05));
    for (const l of STRIP_LAYOUTS) expect(l.width).toBeLessThanOrEqual(strip(l.from));
    expect(STRIP_LAYOUTS[0].width).toBe(STRIP.width);
    expect(STRIP_LAYOUTS[0].from).toBe(901);
  });

  it("cover every screen width from 901 pixels up, with no gap", () => {
    expect(STRIP_LAYOUTS.map((l) => l.from).slice(1)).toEqual(STRIP_LAYOUTS.slice(0, -1).map((l) => l.to! + 1));
    expect(STRIP_LAYOUTS[STRIP_LAYOUTS.length - 1]!.to).toBeNull();
  });
});

describe("no dates", () => {
  it("is an empty line", () => {
    expect(layoutStrip([], today)).toEqual({ flags: [], lanes: 0, unlabelled: 0, later: null });
    holdsEverywhere([]);
  });
});

describe("one date", () => {
  it("gets its label on the lane nearest the line, running right", () => {
    const layout = holdsEverywhere([date(23)]);
    expect(layout.flags).toHaveLength(1);
    expect(layout.flags[0]).toMatchObject({ lane: 0, side: "right", x: 23 / 70, count: 1, href: "/orbit/opportunities/23" });
    expect(layout.lanes).toBe(1);
  });

  it("is labelled on the first and the last day of the line, running right on both", () => {
    expect(holdsEverywhere([date(0)]).flags[0]).toMatchObject({ lane: 0, side: "right", x: 0 });
    expect(holdsEverywhere([date(70)]).flags[0]).toMatchObject({ lane: 0, side: "right", x: 1 });
  });
});

describe("twenty-five dates", () => {
  const dates = fixtureStripDates(25);
  const layout = layoutStrip(dates, today);

  it("never lets two labels touch or a stem cross a label, at any width from the narrowest up", () => {
    expect(dates).toHaveLength(25);
    holdsEverywhere(dates);
  });

  it("marks every day on the line, labelled or not", () => {
    const onLine = new Set(dates.filter((d) => d.day <= STRIP.days).map((d) => d.day));
    expect(layout.flags.map((f) => f.day)).toEqual(Array.from(onLine).sort((a, b) => a - b));
    expect(layout.flags.every((f) => f.x >= 0 && f.x <= 1)).toBe(true);
  });

  it("says how many marks carry no label and how many dates come later", () => {
    expect(layout.unlabelled).toBe(layout.flags.filter((f) => f.lane == null).length);
    expect(layout.unlabelled).toBeGreaterThan(0);
    expect(layout.later).toEqual({ count: dates.filter((d) => d.day > STRIP.days).length, last: dates.filter((d) => d.day > STRIP.days).sort((a, b) => b.day - a.day)[0]!.date });
    expect(laterLine(layout.later, today)).toMatch(/^\d+ more by [A-Z][a-z]{2} \d+$/);
  });

  it("keeps the labels of the nearest days, and labels more of them on a wider screen", () => {
    const labelled = (width: number) => layoutStrip(dates, today, { ...STRIP, width }).flags.filter((f) => f.lane != null).length;
    expect(labelled(STRIP.width)).toBeGreaterThanOrEqual(6);
    expect(labelled(1140)).toBeGreaterThanOrEqual(labelled(STRIP.width));
    expect(layout.flags[0]!.lane).not.toBeNull();
  });

  it("uses no more lanes than it has", () => {
    expect(layout.lanes).toBeLessThanOrEqual(STRIP.lanes);
    expect(Math.max(...layout.flags.map((f) => f.lane ?? 0))).toBe(layout.lanes - 1);
  });
});

describe("crowded and scattered dates", () => {
  it("holds for any scatter of dates", () => {
    for (let seed = 1; seed <= 60; seed++) holdsEverywhere(scatter(seed, 5 + (seed % 36)));
  });

  it("holds for a date on every day", () => {
    const layout = holdsEverywhere(Array.from({ length: 71 }, (_, day) => date(day)));
    expect(layout.flags).toHaveLength(71);
    expect(layout.unlabelled).toBeGreaterThan(0);
  });

  it("steps a run of close days down toward the line, so each stem falls clear", () => {
    const layout = holdsEverywhere([date(10), date(13), date(16), date(19), date(22)]);
    expect(layout.flags.map((f) => f.lane)).toEqual([4, 3, 2, 1, 0]);
    expect(layout.flags.every((f) => f.side === "right")).toBe(true);
  });

  it("closes up the lanes nobody used", () => {
    const layout = holdsEverywhere([date(10), date(13)]);
    expect(layout.flags.map((f) => f.lane)).toEqual([1, 0]);
    expect(layout.lanes).toBe(2);
  });

  it("puts days that are far apart on one lane", () => {
    const layout = holdsEverywhere([date(5), date(30), date(55)]);
    expect(layout.flags.map((f) => f.lane)).toEqual([0, 0, 0]);
  });
});

describe("several dates on one day", () => {
  const layout = layoutStrip([date(20, { title: "A" }), date(20, { title: "B", kind: "internal" }), date(20, { title: "C" }), date(40, { title: "D" })], today);

  it("makes one flag of them, with a diamond when one is an internal deadline", () => {
    expect(layout.flags).toHaveLength(2);
    expect(layout.flags[0]).toMatchObject({ title: "3 dates", sub: "Jan 10 · 1 internal deadline, 2 sponsor dates", kind: "internal", href: null, count: 3 });
    expect(layout.flags[1]).toMatchObject({ title: "D", count: 1 });
  });

  it("says sponsor dates only when that is all there is", () => {
    expect(layoutStrip([date(20, { title: "A" }), date(20, { title: "B" })], today).flags[0]).toMatchObject({ sub: "Jan 10 · 2 sponsor dates", kind: "sponsor" });
  });
});

describe("dates outside the line", () => {
  it("leaves out a date that has passed, and counts the ones past ten weeks", () => {
    const layout = layoutStrip([date(-3), date(12), date(71), date(120)], today);
    expect(layout.flags.map((f) => f.day)).toEqual([12]);
    expect(layout.later).toEqual({ count: 2, last: addDays(today, 120) });
    expect(laterLine(layout.later, today)).toBe("2 more by Apr 20");
    expect(laterLine(null, today)).toBeNull();
  });
});

describe("the invented day", () => {
  it("lays out without a fault, with the internal deadline first", () => {
    const page = buildToday(fixtureTodayFacts({ community: null, includeLeads: false }));
    const layout = holdsEverywhere(page.dates);
    expect(layout.flags[0]).toMatchObject({ kind: "internal", title: "Islet repair after autoimmune injury", sub: "Dec 29 · Internal deadline" });
    expect(layout.unlabelled).toBe(0);
    expect(laterLine(layout.later, today)).toBe("4 more by Apr 14");
  });
});

describe("parent announcements under the line", () => {
  const parent = (day: number | null, code: string | null = "R01") => ({ date: day == null ? null : addDays(today, day), day, code, when: day == null ? "Standard NIH due dates" : `day ${day}` });
  /** Each layout, checked at every width from the one it was worked out for up. */
  const holds = (parents: ReadonlyArray<ReturnType<typeof parent>>) => {
    for (const { width } of STRIP_LAYOUTS) {
      const layout = layoutParents(parents, width);
      for (let w = width; w <= 2200; w += 20) expect(parentFaults(layout, w), `the ${width}px layout at ${w}px`).toEqual([]);
    }
  };

  it("labels one by its award type and several on a day by their number", () => {
    const { flags, lanes } = layoutParents([parent(46), parent(46, "R21"), parent(66, "K08"), parent(20, null)], 780);
    expect(flags.map((f) => [f.day, f.title, f.when, f.count])).toEqual([[20, "1 parent", "day 20", 1], [46, "2 parents", "day 46", 2], [66, "Parent K08", "day 66", 1]]);
    // Far enough apart to share the lane nearest the line, each beside its own square.
    expect(flags.map((f) => [f.lane, f.side])).toEqual([[0, "right"], [0, "right"], [0, "right"]]);
    expect(lanes).toBe(1);
  });

  it("leaves out one with no date, a date that has passed, and one past the end of the line", () => {
    expect(layoutParents([parent(null), parent(-1), parent(71), parent(70)], 780).flags.map((f) => f.day)).toEqual([70]);
    expect(layoutParents([], 780)).toEqual({ flags: [], lanes: 0 });
  });

  it("steps the NIH standard dates, which fall close together, down from the line", () => {
    // Feb 5, Feb 12 and Feb 16 from Dec 21.
    const { flags, lanes } = layoutParents([parent(46), parent(53, "K08"), parent(57, "R21")], 780);
    expect(flags.map((f) => f.lane)).toEqual([2, 1, 0]);
    expect(lanes).toBe(3);
    holds([parent(46), parent(53, "K08"), parent(57, "R21")]);
  });

  it("never lets two labels touch, a stem cross a label or a label cover a square, at any width", () => {
    for (let seed = 1; seed <= 40; seed++) {
      let s = seed;
      const next = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
      holds(Array.from({ length: 2 + (seed % 9) }, () => parent(Math.floor(next() * 71))));
    }
    holds(Array.from({ length: 71 }, (_, day) => parent(day)));
  });

  it("keeps a square for a day whose label does not fit, and never uses more lanes than it has", () => {
    const crowded = layoutParents(Array.from({ length: 71 }, (_, day) => parent(day)), 780);
    expect(crowded.flags).toHaveLength(71);
    expect(crowded.flags.some((f) => f.lane == null)).toBe(true);
    expect(crowded.lanes).toBeLessThanOrEqual(PARENT_STRIP.lanes);
  });

  it("works out one layout for each range of screen widths", () => {
    expect(parentLayouts([parent(46)]).map((l) => l.from)).toEqual(STRIP_LAYOUTS.map((l) => l.from));
  });
});

describe("the ticks and the three layouts", () => {
  it("marks each week, starting from today", () => {
    const ticks = stripTicks(today);
    expect(ticks).toHaveLength(11);
    expect(ticks[0]).toEqual({ day: 0, x: 0, label: "Today" });
    expect(ticks[1]).toEqual({ day: 7, x: 0.1, label: "Dec 28" });
    expect(ticks[10]).toMatchObject({ day: 70, x: 1, label: "Mar 1" });
  });

  it("works out one layout for each range of screen widths", () => {
    const layouts = stripLayouts(fixtureStripDates(25), today);
    expect(layouts.map((l) => l.from)).toEqual([901, 1100, 1300]);
    expect(layouts[2]!.layout.unlabelled).toBeLessThanOrEqual(layouts[0]!.layout.unlabelled);
  });
});
