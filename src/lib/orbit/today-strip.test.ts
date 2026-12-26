import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/orbit/dates";
import { FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureStripDates, fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { ASK_FLOOR_DAYS, buildToday, STRIP_DAYS, type ParentDate, type StripDate } from "@/lib/orbit/today";
import { askByDate, DEFAULT_STRIP_VIEW, familyOf, inStretch, keyHolds, laterBuckets, listOf, markOf, readStrip, samePick, STRIP, STRIP_KEYS, STRIP_LAYOUTS, STRIP_VIEWS, stripTicks, stripViewOf, weekdayOf, whenWords, type StripMark } from "@/lib/orbit/today-strip";

const today = FIXTURE_TODAY;

/** One date, a sponsor's with nobody asked unless said otherwise. */
const date = (day: number, over: Partial<StripDate> = {}): StripDate => {
  const kind = over.kind ?? "sponsor";
  return { id: `d${day}-${kind}-${over.title ?? ""}`, day, date: addDays(today, day), kind, title: `Notice ${day}`, sub: "x", href: `/orbit/opportunities/${day}`, stage: "none", standing: "2 in range · nobody asked", askBy: kind === "internal" ? null : day - ASK_FLOOR_DAYS, working: day, facts: [], tier: null, ...over };
};
const parent = (day: number | null, code: string | null = "R01", n = 0): ParentDate => ({ id: `p${day}-${code}-${n}`, title: `Parent ${code}`, code, date: day == null ? null : addDays(today, day), day, when: day == null ? "Standard NIH due dates" : `day ${day}`, forecast: false, href: "/orbit/opportunities/p" });

describe("the numbers the browser's reading shares with the server's", () => {
  it("are the same numbers", () => {
    expect(STRIP.days).toBe(STRIP_DAYS);
    expect(STRIP.floor).toBe(ASK_FLOOR_DAYS);
  });
});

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

describe("the two pictures", () => {
  it("open on the line, and on the rings only where the rings were chosen", () => {
    expect(STRIP_VIEWS).toEqual(["line", "rings"]);
    expect(DEFAULT_STRIP_VIEW).toBe("line");
    expect(stripViewOf("rings")).toBe("rings");
    for (const stored of ["line", "", "Rings", "radial", undefined, null, 1]) expect(stripViewOf(stored)).toBe("line");
  });
});

describe("the mark of one date", () => {
  it("is how far someone has got, once anyone has been asked", () => {
    for (const stage of ["asked", "answered", "developing"] as const) {
      expect(markOf(date(10, { stage }))).toBe(stage);
      expect(markOf(date(10, { stage, kind: "internal" }))).toBe(stage);
    }
  });

  it("is a decision to make for an internal deadline with nobody asked, whatever the day", () => {
    expect(markOf(date(3, { kind: "internal" }))).toBe("decide");
    expect(markOf(date(60, { kind: "internal" }))).toBe("decide");
  });

  it("goes by the last day to ask for a sponsor's date with nobody asked", () => {
    const marks = (days: number[], ahead = 0): StripMark[] => days.map((day) => markOf(date(day), ahead));
    // Inside thirty days it is too late to start. The two weeks after that are the ones to ask in now.
    expect(marks([0, 29, 30, 44, 45, 70])).toEqual(["tight", "tight", "closing", "closing", "open", "open"]);
    // Looking ten days ahead: what is inside thirty days now stays so, and the asks that close before that day are lost.
    expect(marks([29, 30, 39, 40, 54, 55], 10)).toEqual(["tight", "lost", "lost", "closing", "closing", "open"]);
  });

  it("has no day to ask by where the office works to an internal deadline that is still ahead", () => {
    expect(markOf(date(12, { askBy: null }))).toBe("open");
    expect(markOf(date(12, { askBy: null }), 21)).toBe("open");
  });
});

describe("what the legend singles out", () => {
  it("holds the dates of its own kind, and no date at all for parent announcements", () => {
    const held = (mark: StripMark, kind: StripDate["kind"] = "sponsor") => STRIP_KEYS.filter((k) => keyHolds(k, { kind, mark }));
    expect(held("open")).toEqual(["all", "unasked"]);
    expect(held("closing")).toEqual(["all", "unasked"]);
    expect(held("decide", "internal")).toEqual(["all", "unasked", "internal"]);
    expect(held("tight")).toEqual(["all", "tight"]);
    expect(held("asked")).toEqual(["all", "asked"]);
    expect(held("answered", "internal")).toEqual(["all", "asked", "internal"]);
    expect(held("developing")).toEqual(["all", "developing"]);
  });
});

describe("the ten weeks, read once for both pictures", () => {
  const dates = [date(46), date(46, { stage: "asked", title: "b" }), date(46, { stage: "developing", title: "c" }), date(46, { kind: "internal", title: "a" }), date(12), date(35), date(71), date(-2)];
  const reading = readStrip(dates, [parent(46), parent(46, "R21", 1), parent(57, "P01"), parent(108, "F31"), parent(null, "R13")], today);

  it("keeps the dates on the line by day, nearest first, and leaves out what has passed or lies beyond", () => {
    expect(reading.days.map((d) => [d.day, d.dates.length, d.parents.length])).toEqual([[12, 1, 0], [35, 1, 0], [46, 4, 2], [57, 0, 1]]);
    expect(reading.byDay.get(46)!.date).toBe(addDays(today, 46));
    expect(reading.end).toBe("Mar 1");
  });

  it("lists a day's dates with what still needs someone first", () => {
    expect(reading.byDay.get(46)!.dates.map((d) => d.mark)).toEqual(["decide", "open", "asked", "developing"]);
  });

  it("counts each day and all of them the same way", () => {
    expect(reading.byDay.get(46)).toMatchObject({ unasked: 2, closing: 0, tight: 0, asked: 1, developing: 1, internal: 1, family: "R01 · R21" });
    expect(reading.totals).toEqual({ dates: 6, unasked: 3, closing: 1, lost: 0, decide: 1, tight: 1, asked: 1, developing: 1, internal: 1, waiting: 0, parents: 3, parentDays: 2 });
  });

  it("looks ahead when asked to, and counts what will have closed by then", () => {
    const later = readStrip(dates, [], today, 14);
    expect(later.ahead).toBe(14);
    // Day 35 can be asked about until day 5. Fourteen days on, that has passed.
    expect(later.byDay.get(35)!.dates[0]!.mark).toBe("lost");
    expect(later.byDay.get(46)!.dates.map((d) => d.mark)).toContain("closing");
    expect(later.totals).toMatchObject({ lost: 1, closing: 1, unasked: 3 });
  });

  it("counts the dates whose standing waits on the office", () => {
    expect(readStrip([date(40, { stage: "answered", waiting: true }), date(41, { stage: "asked" })], [], today).totals.waiting).toBe(1);
  });

  it("names a day's parent announcements by award type, each once and three at most", () => {
    expect(familyOf([{ code: "R01" }, { code: "R01" }])).toBe("R01");
    expect(familyOf([{ code: "P01" }, { code: "T32" }, { code: "T35" }])).toBe("P01 · T32 · T35");
    expect(familyOf([{ code: "P01" }, { code: "T32" }, { code: "T35" }, { code: "R25" }, { code: "K99" }])).toBe("P01 · T32 · T35 +2");
    expect(familyOf([{ code: null }, { code: null }])).toBe("2 parents");
    expect(familyOf([])).toBe("");
  });

  it("keeps the parent announcements past the line by day, and the undated last", () => {
    expect(reading.laterParents).toEqual([
      { date: addDays(today, 108), when: "Apr 8", family: "F31", count: 1 },
      { date: null, when: "Standard NIH due dates", family: "R13", count: 1 },
    ]);
  });
});

describe("the dates past the ten weeks", () => {
  it("are counted by stretch: the rest of the month the line ends in, three months, and what follows", () => {
    // From Dec 21 the line ends on Mar 1.
    const buckets = laterBuckets([date(70), date(71), date(100), date(101), date(140), date(165), date(200), date(900)], today);
    expect(buckets.map((b) => [b.key, b.label, b.count, b.far])).toEqual([
      ["rest", "Mar 2–31", 2, false],
      ["month:24327", "April", 1, false],
      ["month:24328", "May", 1, false],
      ["month:24329", "June", 1, false],
      ["onward", "Jul onward", 2, false],
    ]);
    expect(buckets[0]!.last).toBe(addDays(today, 100));
  });

  it("set apart a closing date more than three years away, so one of them does not set the range of the rest", () => {
    const buckets = laterBuckets([date(90), date(1096), date(1097), date(18_000)], today);
    expect(buckets.map((b) => [b.label, b.count, b.far])).toEqual([["Mar 2–31", 1, false], ["Jul onward", 1, false], ["3+ years out", 2, true]]);
    expect(buckets[2]!.last).toBe(addDays(today, 18_000));
  });

  it("leave out a stretch with nothing in it, and say nothing with no later date", () => {
    expect(laterBuckets([date(3), date(70)], today)).toEqual([]);
    expect(readStrip([date(3)], [], today)).toMatchObject({ later: [], laterCount: 0 });
  });

  it("start a line that ends on the last of a month at the month after", () => {
    // From Dec 23 the line ends on Mar 3; from Jan 20, on Mar 31.
    expect(laterBuckets([{ ...date(71), date: "2027-03-04" }], "2026-12-23")[0]!.label).toBe("Mar 4–31");
    const buckets = laterBuckets([{ ...date(71), date: "2027-04-01" }], "2027-01-20");
    expect(buckets.map((b) => b.label)).toEqual(["April"]);
  });
});

describe("the words", () => {
  it("say when a day is, and which day of the week", () => {
    expect([0, 1, 2, 46].map(whenWords)).toEqual(["today", "tomorrow", "in 2 days", "in 46 days"]);
    expect(weekdayOf("2027-02-05")).toBe("Fri");
    expect(weekdayOf("2026-12-21")).toBe("Mon");
  });

  it("say the last day a new ask can start: thirty days before", () => {
    expect(askByDate("2027-02-05")).toBe("Jan 6");
  });
});

describe("what a click on the picture lists", () => {
  const dates = [date(46), date(46, { stage: "asked", title: "b" }), date(31, { title: "soon" }), date(40, { title: "next week" }), date(20, { title: "near" }), date(60, { kind: "internal", title: "campus" }), date(64, { stage: "answered", waiting: true, title: "reply" }), date(90), date(4000)];
  const reading = readStrip(dates, [parent(46), parent(46, "R21", 1), parent(57, "P01")], today);

  it("lists a day with its parent announcements first, and says the last day to ask", () => {
    const list = listOf(reading, { on: "day", day: 46 })!;
    expect(list).toMatchObject({ day: addDays(today, 46), over: "NIH parent announcement date · R01 · R21", tone: "gold", title: "Fri, Feb 5", lead: "in 46 days · 46 working", noteTone: "plain", empty: null });
    expect(list.note).toBe("The last day to ask is Jan 6. No new ask starts inside 30 days of a sponsor’s date.");
    expect(list.parents.map((p) => p.code)).toEqual(["R01", "R21"]);
    expect(list.dates.map((d) => d.mark)).toEqual(["open", "asked"]);
  });

  it("says so for a parent date that no matched notice falls on", () => {
    const list = listOf(reading, { on: "day", day: 57 })!;
    expect(list).toMatchObject({ lead: "in 57 days", note: null, dates: [], empty: "No date for a notice with someone in range falls on this day." });
    expect(list.parents).toHaveLength(1);
  });

  it("names a day by its stretch where no parent announcement falls on it", () => {
    expect(listOf(reading, { on: "day", day: 20 })).toMatchObject({ over: "Inside 30 days", tone: "plain", note: "Too near to start an ask. Each notice is a click away for the case where someone is asked anyway." });
    expect(listOf(reading, { on: "day", day: 31 })).toMatchObject({ over: "Ask now", tone: "amber", noteTone: "amber" });
    expect(listOf(reading, { on: "day", day: 60 })).toMatchObject({ over: "Time to plan", note: null });
    expect(listOf(reading, { on: "day", day: 5 })).toBeNull();
  });

  it("lists a stretch nearest first, and counts it in its title", () => {
    expect(listOf(reading, { on: "stretch", stretch: "closing" })).toMatchObject({ day: null, over: "Ask now", tone: "amber", title: "2 asks close within two weeks" });
    expect(listOf(reading, { on: "stretch", stretch: "closing" })!.dates.map((d) => d.title)).toEqual(["soon", "next week"]);
    expect(listOf(reading, { on: "stretch", stretch: "week" })!.dates.map((d) => d.title)).toEqual(["soon"]);
    expect(listOf(reading, { on: "stretch", stretch: "next" })!.dates.map((d) => d.title)).toEqual(["next week"]);
    expect(listOf(reading, { on: "stretch", stretch: "tight" })).toMatchObject({ over: "Inside 30 days", title: "1 date with nobody asked" });
    expect(listOf(reading, { on: "stretch", stretch: "waiting" })!.dates.map((d) => d.title)).toEqual(["reply"]);
    expect(listOf(reading, { on: "stretch", stretch: "inHand" })!.dates.map((d) => d.title)).toEqual(["b", "reply"]);
    expect(listOf(reading, { on: "stretch", stretch: "decide" })).toMatchObject({ over: "Internal deadlines", title: "1 internal deadline with nobody asked" });
  });

  it("puts internal deadlines first among the dates still to ask about", () => {
    expect(listOf(reading, { on: "stretch", stretch: "unasked" })!.dates.map((d) => d.title)).toEqual(["campus", "soon", "next week", "Notice 46"]);
  });

  it("lists a stretch of the dates past the line, and says why the far ones are kept apart", () => {
    expect(listOf(reading, { on: "later", key: "rest" })).toMatchObject({ over: "After Mar 1", title: "Mar 2–31", lead: "1 date", note: null });
    const far = listOf(reading, { on: "later", key: "far" })!;
    expect(far.title).toBe("3+ years out");
    expect(far.note).toBe("It lists a closing date more than three years away. A date that far off usually stands for no closing date, so it is kept apart from the months.");
    expect(listOf(reading, { on: "later", key: "month:1" })).toBeNull();
  });

  it("knows the halves of the closing stretch apart when looking ahead", () => {
    const ahead = readStrip(dates, [], today, 7);
    const all = ahead.days.flatMap((d) => d.dates);
    // Seven days on, the ask for day 31 has closed, and the one for day 40 closes within the week.
    expect(all.filter((d) => inStretch("lost", d, 7)).map((d) => d.title)).toEqual(["soon"]);
    expect(all.filter((d) => inStretch("week", d, 7)).map((d) => d.title)).toEqual(["next week"]);
    expect(listOf(ahead, { on: "day", day: 31 })).toMatchObject({ over: "Would close unasked", tone: "red" });
  });

  it("tells two picks apart", () => {
    expect(samePick({ on: "day", day: 4 }, { on: "day", day: 4 })).toBe(true);
    expect(samePick({ on: "day", day: 4 }, { on: "day", day: 5 })).toBe(false);
    expect(samePick({ on: "stretch", stretch: "week" }, { on: "stretch", stretch: "week" })).toBe(true);
    expect(samePick({ on: "stretch", stretch: "week" }, { on: "later", key: "week" })).toBe(false);
    expect(samePick({ on: "later", key: "far" }, { on: "later", key: "far" })).toBe(true);
    expect(samePick(null, null)).toBe(true);
    expect(samePick(null, { on: "day", day: 0 })).toBe(false);
  });
});

describe("the invented day", () => {
  const page = buildToday(fixtureTodayFacts({ community: null, includeLeads: false, extras: true }));
  const reading = readStrip(page.dates, page.parents, today);

  it("reads the same whichever picture draws it", () => {
    expect(reading.totals).toEqual({ dates: 7, unasked: 3, closing: 0, lost: 0, decide: 1, tight: 1, asked: 3, developing: 0, internal: 1, waiting: 2, parents: 5, parentDays: 3 });
    expect(reading.days.filter((d) => d.parents.length).map((d) => [d.date, d.family])).toEqual([["2027-02-05", "R01"], ["2027-02-12", "P01"], ["2027-02-16", "R21 · R03"]]);
    expect(reading.later.map((b) => [b.label, b.count])).toEqual([["Mar 2–31", 3], ["April", 1]]);
    expect(reading.laterCount).toBe(4);
  });

  it("holds every invented date the fixtures page can ask for", () => {
    for (const count of [0, 1, 25, 60, 160, 240]) {
      const dates = fixtureStripDates(count);
      expect(dates).toHaveLength(count);
      const r = readStrip(dates, page.parents, today);
      expect(r.totals.dates + r.laterCount).toBe(count);
      expect(r.totals.dates).toBe(r.totals.unasked + r.totals.tight + r.totals.asked + r.totals.developing);
    }
  });
});

describe("the ticks", () => {
  it("mark each week, starting from today", () => {
    const ticks = stripTicks(today);
    expect(ticks).toHaveLength(11);
    expect(ticks[0]).toEqual({ day: 0, x: 0, label: "Today" });
    expect(ticks[1]).toEqual({ day: 7, x: 0.1, label: "Dec 28" });
    expect(ticks[10]).toMatchObject({ day: 70, x: 1, label: "Mar 1" });
  });
});
