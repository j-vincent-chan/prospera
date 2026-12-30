import { describe, expect, it } from "vitest";
import { addDays, workingDaysBetween } from "@/lib/orbit/dates";
import { fixtureBriefingFacts, INSIGHTS_CASES, type InsightsCase } from "@/lib/orbit/fixtures/insights";
import { fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { AHEAD_FOOT, aheadHeadline, aheadHref, AHEAD_GROUPINGS, axisOf, buildAhead, DEFAULT_AHEAD, lanesOf, lapseSentence, listedAhead, motionsOf, NOTHING_TO_START, readAheadRequest, startGroupOf, type AheadRequest, type AheadView } from "@/lib/orbit/insights/ahead";
import { buildTeams, monthsOn, NOT_READ_IN_FULL, UNREAD, type BriefingFacts, type BriefingPair } from "@/lib/orbit/insights/briefing";
import { AHEAD_MONTHS, START_AMBER_WORKING_DAYS, START_JUST_PASSED, START_NEXT_MONTH, START_THIS_WEEK, START_THREE_MONTHS, STRIP_GAP, STRIP_LANES } from "@/lib/orbit/insights/rules";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { startByOf } from "@/lib/orbit/runup";
import { buildToday } from "@/lib/orbit/today";

const TODAY = "2026-12-21";
const notice = (id: string, over: Partial<CatalogNotice> = {}): CatalogNotice => ({ id, title: `Notice ${id}`, funder: "NIH", ics: [], number: null, code: "R01", mechanism: null, bucket: "open", due: "2027-03-01", dueNote: null, ceiling: null, loi: null, early: false, trial: "unknown", ...over });
const fit = (personId: string, opportunityId: string, over: Partial<BriefingPair> = {}): BriefingPair => ({ personId, opportunityId, tier: "strong", state: "new", ...over });
function world(notices: CatalogNotice[], pairs: BriefingPair[], over: Partial<BriefingFacts> = {}): BriefingFacts {
  const people = [1, 2, 3].map((n) => ({ id: `p${n}`, name: `Person ${n}`, role: null, open: 0 }));
  return {
    today: TODAY, calendar: "ucsf", community: null, people, communities: [], matching: "ready", pairs, cutShort: false, standingRead: true, motion: new Map(), watching: new Set(),
    notices: new Map(notices.map((n) => [n.id, n])), internal: new Map(), messages: null, stands: new Map(), coverage: null, withRecord: null, watched: null, atlasAsOf: null, awards: new Map(), together: "off", fields: "off", leads: null, settle: { state: "ready", asides: [], seen: null }, classic: true, ...over,
  };
}
const fixture = (show: InsightsCase | null = null, slug: string | null = null) => fixtureBriefingFacts({ community: slug, show, watched: null });
const ahead = (f: BriefingFacts, over: Partial<AheadRequest> = {}) => buildAhead(f, { ...DEFAULT_AHEAD, ...over });
const rows = (v: AheadView) => v.groups.flatMap((g) => g.rows);
const inGroup = (v: AheadView, key: string) => v.groups.find((g) => g.key === key)?.rows ?? [];

describe("the address", () => {
  it("reads what is on the lists, and falls back for anything else", () => {
    expect(readAheadRequest({ months: "18", group: "funder", motion: "1" })).toEqual({ months: 18, group: "funder", motion: true });
    expect(readAheadRequest({ months: "7", group: "tier", motion: "yes" })).toEqual(DEFAULT_AHEAD);
    expect(readAheadRequest(undefined)).toEqual(DEFAULT_AHEAD);
  });
  it("comes back the same, and leaves defaults out", () => {
    expect(aheadHref(DEFAULT_AHEAD, null)).toBe("/orbit/landscape?view=ahead");
    const asked = { months: 12, group: "community", motion: true } as const;
    const query = new URL(aheadHref(asked, "alpha"), "http://x").searchParams;
    expect(query.get("community")).toBe("alpha");
    expect(readAheadRequest(Object.fromEntries(query))).toEqual(asked);
  });
});

describe("one set of facts with Today", () => {
  // Today's own people in range, so the two are asked about the same record.
  const story = fixtureTodayFacts({ community: null, includeLeads: false, extras: true });
  const f = { ...fixture(), pairs: story.pairs.flatMap((p) => (p.tier === "exploratory" ? [] : [{ opportunityId: p.opportunityId, personId: p.investigatorId, tier: p.tier, state: p.state }])), motion: motionsOf(story) };
  const strip = buildToday(story).dates.map((d) => ({ ...d, notice: d.id.slice(d.id.indexOf(":") + 1) }));
  const listed = new Map(listedAhead(f, 6).map((l) => [l.notice.id, l]));

  it("shows the same date, the same day count and the same stage for every notice on Today's strip", () => {
    const inWindow = strip.filter((d) => d.date <= monthsOn(TODAY, 6) && f.pairs.some((p) => p.opportunityId === d.notice));
    expect(inWindow.length).toBeGreaterThan(4);
    for (const id of new Set(inWindow.map((d) => d.notice))) {
      // A forecast is dated by when it opens, and with no fit: nobody is read against one.
      if (f.notices!.get(id)!.bucket === "forecasted") {
        expect([listed.has(id), rows(ahead(f)).find((r) => r.id === id)]).toEqual([false, expect.objectContaining({ kind: "Forecast", tier: null })]);
        continue;
      }
      const l = listed.get(id)!;
      expect(l, id).toBeDefined();
      // Where Today shows two dates for a notice, Ahead works to the campus one.
      const same = inWindow.find((d) => d.notice === id && d.date === l.time.date)!;
      expect(same, id).toBeDefined();
      expect([l.time.working, f.motion.get(id)!.stage, f.motion.get(id)!.standing]).toEqual([same.working, same.stage, same.standing]);
      expect(l.motion).toBe(same.stage !== "none" || f.motion.get(id)!.queued || l.pairs.some((p) => p.state !== "new"));
    }
  });
});

describe("what is listed", () => {
  it("needs a date in the window and someone in range", () => {
    const end = monthsOn(TODAY, 6);
    const f = world(
      [notice("in", { due: end }), notice("after", { due: addDays(end, 1) }), notice("undated", { due: null }), notice("closed", { bucket: "closed" }), notice("alone"), notice("aside")],
      [fit("p1", "in"), fit("p1", "after"), fit("p1", "undated"), fit("p1", "closed"), fit("p1", "aside", { state: "not_a_fit" as never })],
    );
    expect(rows(ahead(f)).map((r) => r.id)).toEqual(["in"]);
    expect(rows(ahead(f, { months: 12 })).map((r) => r.id)).toContain("after");
  });

  it("leaves out a notice with someone asked until In motion too is on, and counts it on the switch", () => {
    for (const state of ["asked", "shortlisted", "interested", "developing"] as const) {
      const f = world([notice("a"), notice("b")], [fit("p1", "a"), fit("p1", "b", { state }), fit("p2", "b")]);
      const off = ahead(f);
      expect([rows(off).map((r) => r.id), off.motion.count, off.strip.marks.length]).toEqual([["a"], 1, 1]);
      const on = ahead(f, { motion: true });
      expect(on.groups[on.groups.length - 1]!.key).toBe("motion");
      expect(inGroup(on, "motion").map((r) => [r.id, r.when.main, r.motion])).toEqual([["b", "In motion", true]]);
    }
  });

  it("counts a notice as in motion when Today says so, or someone out of range is on its board", () => {
    const at = (m: Partial<{ stage: "none" | "asked"; queued: boolean }>) => ahead(world([notice("a")], [fit("p1", "a")], { motion: new Map([["a", { stage: "none", standing: "x", queued: false, ...m }]]) })).motion.count;
    expect([at({}), at({ stage: "asked" }), at({ queued: true })]).toEqual([0, 1, 1]);
  });

  it("works to the internal deadline where there is one", () => {
    const [r] = rows(ahead(world([notice("a")], [fit("p1", "a")], { internal: new Map([["a", "2027-02-10"]]) })));
    expect(r!.dateLabel).toBe("Feb 10 · internal deadline");
    expect(r!.why).toContain("The internal deadline is Feb 10.");
  });

  it("shows no tier on a forecast, even with a fit on file", () => {
    const f = world([notice("f", { bucket: "forecasted", opens: "2027-04-10", due: "2027-05-01" })], [fit("p1", "f")], { watching: new Set(["f"]) });
    const [r] = rows(ahead(f));
    expect(r).toMatchObject({ kind: "Forecast", tier: null, people: [], start: null, watched: true, dateLabel: "Expected Apr", when: { main: "Nothing to start", sub: "Assessed when it opens" } });
    expect(ahead(f).strip.marks).toEqual([expect.objectContaining({ forecast: true, tier: null })]);
    for (const months of AHEAD_MONTHS) for (const x of rows(ahead(fixture(), { months, motion: true })).filter((x) => x.kind === "Forecast")) expect([x.tier, x.people]).toEqual([null, []]);
  });
});

describe("the groups", () => {
  it("falls each side of every threshold", () => {
    const at = (n: number) => startGroupOf(addDays(TODAY, n), TODAY);
    expect([at(-START_JUST_PASSED - 1), at(-START_JUST_PASSED), at(START_THIS_WEEK), at(START_THIS_WEEK + 1), at(START_NEXT_MONTH), at(START_NEXT_MONTH + 1), at(START_THREE_MONTHS), at(START_THREE_MONTHS + 1)]).toEqual(["past", "week", "week", "month", "month", "quarter", "quarter", "later"]);
  });
  it("starts Later folded, and nothing else", () => {
    const v = ahead(world([notice("a"), notice("b", { due: "2027-12-01" })], [fit("p1", "a"), fit("p1", "b")]), { months: 12 });
    expect(v.groups.filter((g) => g.folded).map((g) => g.key)).toEqual(["later"]);
  });
  it("groups by community, listing a notice under each, and by funder", () => {
    const f = world([notice("a"), notice("b", { funder: "Alder" })], [fit("p1", "a"), fit("p2", "a"), fit("p3", "b")], { communities: [{ slug: "x", label: "X", members: new Set(["p1"]), since: null }, { slug: "y", label: "Y", members: new Set(["p2"]), since: null }] });
    const of = (group: (typeof AHEAD_GROUPINGS)[number]) => ahead(f, { group }).groups.map((g) => [g.title, g.rows.map((r) => r.id)]);
    expect(of("community")).toEqual([["X", ["a"]], ["Y", ["a"]], ["No community on record", ["b"]]]);
    expect(of("funder")).toEqual([["Alder", ["b"]], ["NIH", ["a"]]]);
  });
  it("groups by field, renewals by their people, and says what has none", () => {
    const v = ahead(fixture(), { group: "field", months: 12 });
    expect(v.groups.map((g) => g.title)).toEqual(expect.arrayContaining(["Infection and host defense", "Autoimmunity and tolerance"]));
    const listed = new Set(ahead(fixture(), { months: 12 }).groups.flatMap((g) => g.rows.map((r) => r.id)));
    expect(new Set(rows(v).map((r) => r.id))).toEqual(listed);
    expect(v.groups.some((g) => g.key.startsWith("field:") && g.rows.some((r) => r.renewal))).toBe(true);
    // Without fields the grouping is not offered, and an old link opens by start date.
    for (const show of ["no-fields", "awards-off"] as const) {
      const w = ahead(fixture(show), { group: "field" });
      expect([w.groupings.map((g) => g.group), w.groupings.find((g) => g.current)!.group]).toEqual([["start", "community", "funder"], "start"]);
    }
  });
  it("says community could not be read, rather than none", () => {
    const f = world([notice("a")], [fit("p1", "a")], { communities: [{ slug: "x", label: "X", members: null, since: null }] });
    expect(ahead(f, { group: "community" }).groups.map((g) => g.title)).toEqual(["Community could not be read"]);
  });
});

describe("a row", () => {
  it("turns amber at the working-day threshold", () => {
    const seen = new Set<boolean>();
    for (let n = 1; n < 60; n++) {
      const due = addDays("2027-02-01", n);
      const start = startByOf(due, "large", "ucsf");
      if (start <= TODAY) continue;
      const [r] = rows(ahead(world([notice("a", { due })], [fit("p1", "a")])));
      const working = workingDaysBetween(TODAY, start, "ucsf");
      expect(r!.when.amber, due).toBe(working <= START_AMBER_WORKING_DAYS);
      expect(r!.when.main).toMatch(/^Start by /);
      seen.add(r!.when.amber);
    }
    expect(seen.size).toBe(2);
  });
  it("says a start that has passed three ways, and what is left", () => {
    const row = (due: string) => rows(ahead(world([notice("a", { due })], [fit("p1", "a")])))[0]!;
    expect(row("2027-02-03").when).toEqual({ main: "Start now", sub: "Usual start Dec 16", amber: true });
    const past = row("2027-01-11");
    expect(past.when.main).toMatch(/^Usual start Nov/);
    expect(past.when.sub).toMatch(/working days ago$/);
    expect(past.why).toMatch(/That day has passed, so what is left is \d+ working days\.$/);
    expect(past.bar!.gone).toBeGreaterThan(past.bar!.from);
  });
  it("lists people by tier and then name, and offers Shortlist only for someone not asked", () => {
    const f = world([notice("a")], [fit("p1", "a", { tier: "moderate" }), fit("p3", "a", { state: "asked" }), fit("p2", "a")]);
    expect(rows(ahead(f, { motion: true }))[0]!.people.map((p) => [p.name, p.stands, p.canShortlist])).toEqual([["Person 2", "Not asked", true], ["Person 3", "Asked", false], ["Person 1", "Not asked", true]]);
  });
  it("shows the year once the window is longer than nine months", () => {
    const f = world([notice("a")], [fit("p1", "a")]);
    expect(AHEAD_MONTHS.map((months) => rows(ahead(f, { months }))[0]!.dateLabel)).toEqual(["Mar 1", "Mar 1", "Mar 1, 2027", "Mar 1, 2027"]);
  });
});

describe("the headline and the sentence", () => {
  it("leads with this week, then the month, then what is past", () => {
    const h = (week: number, month: number, past: number, rest = 0) => aheadHeadline({ week, month, past, rest });
    expect([h(4, 3, 1), h(1, 0, 0), h(0, 3, 2), h(0, 0, 2), h(0, 0, 1), h(0, 0, 0), h(0, 0, 0, 5)]).toEqual([
      "Four things should start this week, and three more in the next month.", "One thing should start this week.", "Three things should start in the next month.",
      "Two things are past their usual start.", "One thing is past its usual start.", NOTHING_TO_START, "Nothing needs starting in the next month.",
    ]);
  });
  it("counts close fits and dates, one or the other, or says nothing lapses", () => {
    const f = (pairs: BriefingPair[]) => lapseSentence(world([notice("a"), notice("b")], pairs), 6);
    expect(f([fit("p1", "a"), fit("p2", "a"), fit("p1", "b", { tier: "moderate" })])).toBe("If nothing changes by Jun 21: two close fits pass unasked and two dates pass with nobody asked or shortlisted.");
    expect(f([fit("p1", "a", { state: "asked" }), fit("p2", "a")])).toBe("If nothing changes by Jun 21: one close fit passes unasked.");
    expect(f([fit("p1", "a", { tier: "moderate" })])).toBe("If nothing changes by Jun 21: one date passes with nobody asked or shortlisted.");
    expect(f([])).toBe("Nothing in this view lapses by Jun 21.");
  });
  it("calls a notice a team award by its type and three people in range, in the row and the sentence alike", () => {
    const f = (code: string, n: number, over: Partial<BriefingPair> = {}) => world([notice("a", { code }), notice("b")], [...[1, 2, 3].slice(0, n).map((i) => fit(`p${i}`, "a", { tier: "moderate", ...over })), fit("p1", "b", { tier: "moderate" })]);
    const kind = (w: BriefingFacts) => rows(ahead(w, { motion: true })).find((r) => r.id === "a")!;
    expect(kind(f("P01", 3))).toMatchObject({ kind: "Team award", line: expect.stringMatching(/^Team award · /) });
    expect([kind(f("P01", 2)).kind, kind(f("R01", 3)).kind]).toEqual(["Application", "Application"]);
    expect(lapseSentence(f("P01", 3), 6)).toBe("If nothing changes by Jun 21: two dates pass with nobody asked or shortlisted (one of them a team award).");
    expect(lapseSentence(f("P01", 2), 6)).not.toContain("team");
    expect(lapseSentence(f("P01", 3, { state: "asked" }), 6)).not.toContain("team");
    // The Briefing finds the same ones.
    expect(buildTeams(f("P01", 3), { funder: null, months: 6 }).drafts.map((d) => d.key)).toEqual(["team:a"]);
  });
});

describe("the strip", () => {
  it("gives every date a mark, none touching another in its lane", () => {
    for (const months of AHEAD_MONTHS) {
      const v = ahead(fixture(), { months, motion: true });
      expect(v.strip.marks).toHaveLength(rows(v).length);
      for (let l = 0; l < v.strip.lanes; l++) {
        const xs = v.strip.marks.filter((m) => m.lane === l).map((m) => m.x);
        xs.slice(1).forEach((x, i) => expect(x - xs[i]!).toBeGreaterThanOrEqual(STRIP_GAP));
      }
    }
  });
  it("counts what does not fit", () => {
    const s = lanesOf(Array.from({ length: STRIP_LANES + 3 }, () => ({ x: 0.5, tier: "close_fit" as const, motion: false, forecast: false })));
    expect([s.marks.length, s.lanes, s.more]).toEqual([STRIP_LANES, STRIP_LANES, [{ x: 0.5, count: 3 }]]);
  });
  it("keeps every place on the axis between its ends", () => {
    for (const months of AHEAD_MONTHS) {
      const a = axisOf(TODAY, months);
      for (const x of [a.today, a.at("2020-01-01"), a.at("2030-01-01"), ...a.ticks.map((t) => t.x)]) expect(x >= 0 && x <= 1).toBe(true);
    }
  });
});

describe("when something cannot be read", () => {
  it.each([["no-matching", UNREAD.not_set_up], ["fit-unread", UNREAD.unavailable], ["no-standing", UNREAD.standing], ["no-catalog", UNREAD.catalog], ["no-people", UNREAD.directory]] as Array<[InsightsCase, string]>)("%s says so, lists no notice, and keeps to what lapses in awards", (show, line) => {
    const v = ahead(fixture(show), { motion: true });
    expect(v.unread).toContain(line);
    // Who has an award ending is known without fit or the catalog. Without the people, nothing is.
    const awards = show !== "no-people";
    expect([v.headline, v.sentence, v.motion.count]).toEqual(awards ? ["At least one thing should start in the next month.", "If nothing changes by Jun 21: six investigators pass the last renewal date without a gap and two awards end before a renewal could start.", null] : [NOT_READ_IN_FULL, null, null]);
    expect(rows(v).every((r) => r.kind === "Forecast" || r.kind === "Renewals")).toBe(true);
    expect(rows(v).filter((r) => r.renewal)).toHaveLength(awards ? 1 : 0);
    expect(rows(v).some((r) => r.kind === "Forecast")).toBe(show !== "no-catalog");
  });
  it("keeps its dates without the internal deadlines, and says so", () => {
    const v = ahead(fixture("no-internal"));
    expect(v.unread).toEqual([UNREAD.internal]);
    expect(rows(v).length).toBeGreaterThan(3);
  });
  it("says at least once a read was cut short, and never that nothing lapses", () => {
    const v = ahead(fixture("cut-short"));
    expect(v.headline).toMatch(/^At least three things should start this week, and at least four more/);
    expect(v.sentence).toMatch(/at least .*, at least /);
    expect(v.groups.filter((g) => g.key !== "expected").every((g) => g.count.startsWith("at least "))).toBe(true);
    expect(lapseSentence(world([], [], { cutShort: true }), 6)).toBeNull();
    expect(ahead(world([], [], { cutShort: true })).headline).toBe(NOT_READ_IN_FULL);
  });
  it("says nobody is there, not that nothing lapses, for an empty scope", () => {
    const v = ahead(fixture("empty"));
    expect([v.sentence, v.unread.length]).toEqual([null, 1]);
  });
});

describe("not pursuing", () => {
  const f = world([notice("a"), notice("b")], [fit("p1", "a"), fit("p2", "b")]);
  const target = rows(ahead(f)).find((r) => r.id === "a")!.target!;
  const settle = (over: object = {}) => ({ state: "ready" as const, seen: null, asides: [{ id: "1", ...target, reason: "not_now" as const, note: null, by: null, mine: true, day: "2026-12-12", at: "2026-12-12T10:00:00Z", undone: false, ...over }] });
  it("takes the notice out of the groups, the strip and the sentence, and lists it apart", () => {
    const v = ahead({ ...f, settle: settle() });
    expect([rows(v).map((r) => r.id), v.strip.marks.length, v.asides.map((a) => a.what)]).toEqual([["b"], 1, ["Notice a"]]);
    expect(v.sentence).toBe("If nothing changes by Jun 21: one close fit passes unasked and one date passes with nobody asked or shortlisted. What was set aside is left out.");
  });
  it("brings it back when its date moves, and says so", () => {
    const moved = ahead({ ...f, notices: new Map([["a", notice("a", { due: "2027-04-20" })], ["b", notice("b")]]), settle: settle() });
    expect(rows(moved).find((r) => r.id === "a")!.back).toBe("Back because the record changed since Dec 12.");
  });
  it("gives way to the record once someone is asked, and offers nothing in motion", () => {
    const v = ahead({ ...f, pairs: [fit("p1", "a", { state: "asked" }), fit("p2", "b")], settle: settle() }, { motion: true });
    expect([inGroup(v, "motion").map((r) => [r.id, r.target]), v.asides]).toEqual([[["a", null]], []]);
  });
  it("is undone by Undo, and offered nowhere without the tables", () => {
    expect(rows(ahead({ ...f, settle: settle({ undone: true }) }))).toHaveLength(2);
    expect(rows(ahead({ ...f, settle: { state: "missing" } })).every((r) => r.target === null)).toBe(true);
  });
});

describe("words", () => {
  /** The left column of spec section 8. */
  const NEVER = [/overlook/i, /neglect/i, /ignor/i, /\bnot pursued\b/i, /\bmissed\b/i, /not interested/i, /unresponsive/i, /poor fit/i, /\bno fit\b/i, /nobody could apply/i, /unfunded/i, /no funding/i, /funding gap/i, /underfunded/i, /funding has/i, /nothing in motion/i, /(?<!usually )\btakes? \d+ working/i, /\bscores?\b/i, /\brank/i, /\btop\b/i, /\bbest\b/i, /percent|%/i, /\b(he|she|him|her|his|hers)\b/i];
  it("never uses a word from the list, in any case, scope, window or grouping", () => {
    const said = new Set<string>();
    for (const show of [null, ...(Object.keys(INSIGHTS_CASES) as InsightsCase[])])
      for (const facts of [null, "immunox", "diabetes-center"].map((slug) => fixture(show, slug)))
        for (const months of AHEAD_MONTHS)
          for (const group of AHEAD_GROUPINGS) {
            const v = ahead(facts, { months, group, motion: true });
            for (const s of [v.headline, v.sentence, v.foot, v.strip.says, ...v.unread, ...v.asides.flatMap((a) => [a.text, a.who]), ...v.windows.map((w) => w.word), ...v.groupings.map((g) => g.word), ...v.groups.flatMap((g) => [g.title, g.note]), ...v.blind.flatMap((b) => [b.text, b.link?.label ?? null])]) if (s) said.add(s);
            // A row's own words: the notice's title is stored, and is not ours to change.
            for (const r of rows(v)) [r.line, r.when.main, r.when.sub, r.dateLabel, r.why, r.back, ...(r.renewal?.people.flatMap((p) => [p.awards, p.gap]) ?? []), ...r.people.map((p) => p.stands)].forEach((s) => s && said.add(s));
          }
    expect(said.size).toBeGreaterThan(80);
    // The one sentence that names a score says that nothing here is one.
    said.delete(AHEAD_FOOT);
    expect(Array.from(said).flatMap((s) => NEVER.filter((bad) => bad.test(s)).map((bad) => `${bad}: ${s}`))).toEqual([]);
    // Some 800 pages are built here, which is slow beside the rest of the suite.
  }, 30_000);
});
