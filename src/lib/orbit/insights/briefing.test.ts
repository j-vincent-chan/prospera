import { describe, expect, it } from "vitest";
import { fixtureBriefingFacts, INSIGHTS_CASES, type InsightsCase } from "@/lib/orbit/fixtures/insights";
import {
  asksByPerson, briefingHeadline, briefingHref, briefingLead, buildAsking, buildBlindSpots, buildBriefing, buildUnasked, clusterOf, dateIn, DEFAULT_BRIEFING, inOrder, leanOf, monthsOn, NOT_READ_IN_FULL, NOTHING_STANDS_OUT, ORDER_NOTE, readBriefingRequest, readFromLine, shareWords, twoHolders, unaskedFits, UNREAD,
  type BriefingFacts, type BriefingPair, type BriefingView, type SentAsk,
} from "@/lib/orbit/insights/briefing";
import { ASK_DAYS, CLUSTER_MIN, DOTS_MAX, LEAN_MIN_ASKS, LEAN_MIN_PEOPLE, LEAN_MIN_TOTAL, LEAN_TOP, NO_MESSAGE_MIN, ROWS_SHOWN, SHORT_RECORD_WEEKS, SOON_START_DAYS, UNASKED_MIN } from "@/lib/orbit/insights/rules";
import { signatureOf, type SetAside, type Settle, type Subject } from "@/lib/orbit/insights/settle";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { addDays } from "@/lib/orbit/dates";
import { startByOf } from "@/lib/orbit/runup";

const TODAY = "2026-12-21";
const PERIOD = { funder: null, months: 6 as const };

/** A small world: people p1..pn, notices n1..nm (each due Mar 1), and nothing else on record. */
const notice = (id: string, over: Partial<CatalogNotice> = {}): CatalogNotice => ({ id, title: `Notice ${id}`, funder: "NIH", ics: [], number: null, code: "R01", mechanism: null, bucket: "open", due: "2027-03-01", dueNote: null, ceiling: null, loi: null, early: false, trial: "unknown", ...over });
const people = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `Person ${String(i + 1).padStart(3, "0")}`, role: null, open: 0 }));
const fit = (personId: string, opportunityId: string, over: Partial<BriefingPair> = {}): BriefingPair => ({ personId, opportunityId, tier: "strong", state: "new", ...over });
const ids = (...n: number[]) => new Set(n.map((i) => `p${i}`));
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
function world(over: Partial<BriefingFacts> = {}): BriefingFacts {
  return {
    today: TODAY, calendar: "ucsf", community: null, people: people(20), communities: [], matching: "ready", pairs: [], cutShort: false, standingRead: true,
    notices: new Map(range(1, 40).map((i) => [`n${i}`, notice(`n${i}`)])), internal: new Map(), motion: new Map(), watching: null, messages: { written: new Set(people(20).map((p) => p.id)), sends: [] }, stands: new Map(), coverage: null, withRecord: null, watched: null, atlasAsOf: null, awards: new Map(), together: { held: new Set(), joins: new Map() }, fields: "off", leads: null, settle: { state: "ready", asides: [], seen: null }, classic: true, ...over,
  };
}
const community = (slug: string, label: string, members: ReadonlySet<string> | null, since: string | null = "2020-01-01") => ({ slug, label, members, since });
const chosen = (members: ReadonlySet<string>, since: string | null = "2020-01-01") => ({ community: { label: "Alpha", slug: "alpha" }, communities: [community("alpha", "Alpha", members, since)] });
const fits = (n: number) => range(1, n).map((i) => fit(`p${i}`, `n${i}`));
/** `asks[i]` asks for person i+1, each on a notice of its own. */
const sent = (asks: readonly number[]): SentAsk[] => asks.flatMap((n, i) => range(1, n).map((k) => ({ personId: `p${i + 1}`, itemId: `i${i}-${k}`, noticeId: `n${k}`, day: "2026-10-01" })));
const asking = (asks: readonly number[], over: Partial<BriefingFacts> = {}) => world({ messages: { written: new Set(people(20).map((p) => p.id)), sends: sent(asks) }, ...over });

const fixture = (show: InsightsCase | null = null, slug: string | null = null) => fixtureBriefingFacts({ community: slug, show, watched: { total: 3, nobody: [{ id: "w1", title: "A watched notice", date: "Sponsor date Apr 26" }], unassessed: 1, unknown: 0 } });

describe("the address", () => {
  it("reads what is on the lists, and falls back for anything else", () => {
    expect(readBriefingRequest({ lens: "attention", funder: "NIH", months: "12" })).toEqual({ lens: "attention", funder: "NIH", field: null, months: 12 });
    expect(readBriefingRequest({ lens: "nonsense", months: "7", field: "Not a field" })).toEqual(DEFAULT_BRIEFING);
    expect(readBriefingRequest(undefined)).toEqual(DEFAULT_BRIEFING);
  });
  it("comes back the same, and leaves defaults out", () => {
    expect(briefingHref(DEFAULT_BRIEFING, null)).toBe("/orbit/landscape");
    const href = briefingHref({ lens: "unasked", funder: "A & B", field: "cancer", months: 3 }, "alpha");
    const query = new URL(href, "http://x").searchParams;
    expect(query.get("community")).toBe("alpha");
    expect(readBriefingRequest(Object.fromEntries(query))).toEqual({ lens: "unasked", funder: "A & B", field: "cancer", months: 3 });
  });
  it("reads a funder the catalog does not have as none chosen", () => {
    expect(buildBriefing(world({ pairs: fits(3) }), { ...DEFAULT_BRIEFING, funder: "Nobody" }).filters.funder).toBeNull();
  });
});

describe("dates and shares", () => {
  it("steps months on, to the last day of a shorter month", () => {
    expect([monthsOn("2026-12-21", 6), monthsOn("2026-08-31", 6)]).toEqual(["2027-06-21", "2027-02-28"]);
  });
  it("shows the year when the window is longer than nine months", () => {
    expect([dateIn("2027-03-05", TODAY, 6), dateIn("2027-03-05", TODAY, 12)]).toEqual(["Mar 5", "Mar 5, 2027"]);
  });
  it("says a share as a word at each floor, and one below", () => {
    expect([0.2, 0.219, 0.22, 0.289, 0.29, 0.359, 0.36, 0.449, 0.45, 0.5, 0.51, 1].map(shareWords)).toEqual(["A fifth", "A fifth", "A quarter", "A quarter", "A third", "A third", "More than a third", "More than a third", "Nearly half", "Nearly half", "More than half", "More than half"]);
  });
});

describe("which pairs are unasked fits", () => {
  const count = (pair: Partial<BriefingPair>, n: Partial<CatalogNotice> = {}, over: Partial<BriefingFacts> = {}, req: { funder: string | null; months: 3 | 6 | 12 } = PERIOD) =>
    unaskedFits(world({ pairs: [fit("p1", "n1", pair)], notices: new Map([["n1", notice("n1", n)]]), ...over }), req).length;
  it("needs a close fit nobody has acted on", () => {
    expect(count({})).toBe(1);
    expect(count({ tier: "moderate" })).toBe(0);
    for (const state of ["shortlisted", "asked", "snoozed", "set_aside", "interested"] as const) expect(count({ state })).toBe(0);
  });
  it("needs a person in scope", () => expect(count({ personId: "stranger" })).toBe(0));
  it("needs an open notice with a date inside the period", () => {
    expect(count({}, { due: "2027-06-21" })).toBe(1);
    expect(count({}, { due: "2027-06-22" })).toBe(0);
    expect(count({}, { due: "2027-06-22" }, {}, { funder: null, months: 12 })).toBe(1);
    expect(count({}, { due: TODAY })).toBe(1);
    expect(count({}, { due: "2026-12-20" })).toBe(0);
    expect(count({}, { due: null, rolling: true })).toBe(0);
    expect(count({}, { bucket: "forecasted" })).toBe(0);
    expect(count({}, { bucket: "closed" })).toBe(0);
    expect(count({}, { scope: "parent" as never, title: "NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)" })).toBe(0);
  });
  it("works to the internal deadline where there is one", () => {
    const [f] = unaskedFits(world({ pairs: [fit("p1", "n1")], internal: new Map([["n1", "2027-01-15"]]) }), PERIOD);
    expect(f!.date).toBe("2027-01-15");
  });
  it("keeps to the chosen funder", () => {
    expect(count({}, {}, {}, { funder: "NSF", months: 6 })).toBe(0);
    expect(count({}, { funder: "NSF" }, {}, { funder: "NSF", months: 6 })).toBe(1);
  });
  it("says nothing when standing, the catalog or matching is unread", () => {
    for (const over of [{ standingRead: false }, { notices: null }, { matching: "unavailable" as const }]) expect(count({}, {}, over)).toBe(0);
  });
});

describe("Unasked fits", () => {
  const build = (over: Partial<BriefingFacts>) => buildUnasked(world(over), PERIOD);

  it("shows at the threshold and not one below", () => {
    expect(build({ pairs: fits(UNASKED_MIN - 1) })).toBeNull();
    const f = build({ pairs: fits(UNASKED_MIN) })!;
    expect([f.figure.value, f.figure.label, f.headline]).toEqual(["3", "Close fits, not asked", "Three close fits have not been asked."]);
  });

  it("names a community at the threshold and not one below", () => {
    const communities = [community("alpha", "Alpha", ids(...range(1, 8))), community("beta", "Beta", ids(...range(9, 20)))];
    const inAlpha = (n: number) => build({ communities, pairs: [...fits(n), fit("p9", "n9")] })!;
    expect(inAlpha(CLUSTER_MIN - 1).headline).toBe("Four close fits have not been asked.");
    expect(inAlpha(CLUSTER_MIN).headline).toBe("Five close fits have not been asked. Four are in Alpha.");
    expect(build({ communities, pairs: fits(4) })!.headline).toBe("Four close fits have not been asked. All are in Alpha.");
  });

  it("names the community with more for its size, not the one with more", () => {
    const communities = [community("big", "Big", ids(...range(1, 15))), community("small", "Small", ids(...range(16, 20)))];
    const pairs = [...fits(6), ...range(16, 19).map((i) => fit(`p${i}`, `n${i}`))];
    expect(build({ communities, pairs })!.headline).toContain("Four are in Small.");
  });

  it("names none on a tie, with one community, or when members could not be read", () => {
    const list = unaskedFits(world({ pairs: fits(8) }), PERIOD);
    const everyone = new Set(people(20).map((p) => p.id));
    const [a, b] = [community("a", "A", ids(1, 2, 3, 4)), community("b", "B", ids(5, 6, 7, 8))];
    expect(clusterOf(list, [a, b], everyone)).toBeNull();
    expect(clusterOf(list, [a], everyone)).toBeNull();
    expect(clusterOf(list, [a, { ...b, members: null }], everyone)).toBeNull();
    expect(build({ communities: [a, b], pairs: fits(8) })!.why[0]).toBe("They are spread across two communities, with no one place standing out.");
  });

  it("compares reach with everyone in scope, and gives a chosen community its own", () => {
    const communities = [community("alpha", "Alpha", ids(...range(1, 8))), community("beta", "Beta", ids(...range(9, 20)))];
    const messages = { written: ids(1, 9, 10, 11), sends: [] };
    expect(build({ communities, messages, pairs: fits(4) })!.why[0]).toBe("One of that community’s 8 investigators has a message from this office on record, against 4 of 20 across all communities.");
    const f = build({ ...chosen(ids(...range(1, 8))), people: people(8), messages, pairs: fits(4) })!;
    expect(f.headline).toBe("Four close fits in Alpha have not been asked.");
    expect(f.why[0]).toBe("One of its 8 investigators has a message from this office on record.");
  });

  it("says who still has the usual run-up", () => {
    const dated = (late: number) => build({ pairs: fits(4), notices: new Map(range(1, 4).map((i) => [`n${i}`, notice(`n${i}`, { due: i <= late ? "2027-01-08" : "2027-03-01" })])) })!;
    expect(dated(0).why).toContain("All still have their usual run-up.");
    expect(dated(1).why).toContain("Three of the four still have their usual run-up.");
    expect(dated(3).why).toContain("One of the four still has its usual run-up.");
    expect(dated(4).why).toContain("None of the four still has its usual run-up.");
    expect(dated(4).because.reason).toBe("because none of these dates has its usual run-up left.");
    expect(dated(1).because.reason).toContain("would usually start by");
  });

  it("counts exactly the usual run-up as having it, and one day less as not", () => {
    // Thirty working days before this date is the day the page is read on.
    let due = TODAY;
    while (startByOf(due, "large", "ucsf") < TODAY) due = addDays(due, 1);
    const at = (date: string) => unaskedFits(world({ pairs: [fit("p1", "n1")], notices: new Map([["n1", notice("n1", { due: date })]]) }), PERIOD)[0]!;
    expect(at(due).slack).toBe(0);
    expect(at(addDays(due, -1)).slack).toBeLessThan(0);
  });

  it("names two people only when they are clearly two, and not all of it", () => {
    const of = (...held: number[]) => twoHolders(unaskedFits(world({ pairs: held.flatMap((n, i) => range(1, n).map((k) => fit(`p${i + 1}`, `n${k + i * 5}`))) }), PERIOD));
    expect(of(2, 2, 1)).toEqual({ names: ["Person 001", "Person 002"], count: 4 });
    expect(of(3, 1, 1)).toBeNull();
    expect(of(2, 2)).toBeNull();
    expect(of(3, 2, 2)).toBeNull();
  });

  it("says a record is short one week under the threshold, and not at it", () => {
    const since = (weeks: number, day = 0) => build({ ...chosen(ids(...range(1, 20)), addDays(TODAY, -(weeks * 7 + day))), pairs: fits(3) })!.grades[1]!.text;
    expect(since(SHORT_RECORD_WEEKS)).toBe("Mail sent from your own account.");
    expect(since(SHORT_RECORD_WEEKS - 1)).toContain("so its record is 29 weeks long.");
    expect(since(1)).toContain("1 week long.");
    expect(since(0, 2)).toContain("less than a week long.");
    expect(build({ ...chosen(ids(...range(1, 20)), null), pairs: fits(3) })!.grades[1]!.text).toBe("Mail sent from your own account.");
  });

  it("is amber when its start is soon, and not a day later", () => {
    const amber = (start: string) => {
      let due = start;
      while (startByOf(due, "large", "ucsf") < start) due = addDays(due, 1);
      const f = build({ pairs: fits(3), notices: new Map(range(1, 3).map((i) => [`n${i}`, notice(`n${i}`, { due })])) })!;
      return [f.start! <= addDays(TODAY, SOON_START_DAYS), f.figure.amber];
    };
    expect(amber(addDays(TODAY, SOON_START_DAYS))).toEqual([true, true]);
    expect(amber(addDays(TODAY, SOON_START_DAYS + 1))).toEqual([false, false]);
  });

  it("lists the nearest dates first, up to the limit, and says how many more there are", () => {
    const notes = (n: number) => build({ pairs: fits(n) })!.notes;
    expect(notes(ROWS_SHOWN)).toHaveLength(1);
    expect(notes(ROWS_SHOWN + 1)[1]).toBe("One more is in Funding, under Matched.");
    const f = build({ pairs: fits(ROWS_SHOWN + 1), notices: new Map(range(1, 9).map((i) => [`n${i}`, notice(`n${i}`, { due: `2027-03-${String(20 - i).padStart(2, "0")}` })])) })!;
    const rows = f.evidence.kind === "unasked" ? f.evidence.rows : [];
    expect(rows).toHaveLength(ROWS_SHOWN);
    expect(rows.map((r) => r.date)).toEqual([...rows.map((r) => r.date)].sort());
  });

  it("draws dots up to the limit and only the line above it", () => {
    const at = (n: number) => {
      const all = people(n);
      const f = build({ ...chosen(new Set(all.map((p) => p.id))), people: all, messages: { written: ids(1, 2), sends: [] }, pairs: fits(3) })!;
      return f.evidence.kind === "unasked" ? f.evidence.reach[0]! : null!;
    };
    expect(at(DOTS_MAX).dots).toHaveLength(DOTS_MAX);
    expect(at(DOTS_MAX + 1).dots).toBeNull();
    expect(at(DOTS_MAX + 1).line).toBe("2 of 121 have a message on record");
    expect(at(5).dots).toEqual([{ message: true, fit: true }, { message: true, fit: true }, { message: false, fit: true }, { message: false, fit: false }, { message: false, fit: false }]);
  });

  it("says at least when the read was cut short, and nothing about shares or places", () => {
    const f = build({ cutShort: true, pairs: fits(9), communities: [community("a", "A", ids(...range(1, 9))), community("b", "B", ids(10))] })!;
    expect(f.headline).toBe("At least nine close fits have not been asked.");
    expect(f.figure.label).toContain("At least");
    expect(f.why).toEqual(["There were more assessments than one read holds, so there may be more."]);
    expect(f.notes[1]).toBe("At least one more is in Funding, under Matched.");
  });

  it("without messages, still shows, says so, and draws no reach", () => {
    const f = build({ messages: null, ...chosen(ids(...range(1, 20))), pairs: fits(3) })!;
    expect(f.why[0]).toBe(UNREAD.messages);
    expect(f.why.join(" ")).not.toContain("message from this office");
    expect(f.evidence.kind === "unasked" && f.evidence.reach).toEqual([]);
    expect(f.grades[0]!.text).not.toContain("message");
  });
});

describe("Where the asking goes", () => {
  const build = (f: BriefingFacts, funder: string | null = null) => buildAsking(f, { funder });
  const lean = (asks: readonly number[]) => leanOf(asksByPerson(sent(asks), new Set(people(20).map((p) => p.id))), (id) => id);

  it("counts one person on one notice once, however many messages", () => {
    const s = (itemId: string, day: string) => ({ personId: "p1", itemId, noticeId: "n1", day });
    const c = asksByPerson([s("a", "2026-05-01"), s("a", "2026-05-08"), s("b", "2026-03-01"), { ...s("c", "2026-06-01"), personId: "stranger" }], ids(1));
    expect(c.size).toBe(1);
    expect([c.get("p1")!.asks, c.get("p1")!.last.day]).toEqual([2, "2026-05-08"]);
    expect(ASK_DAYS).toBe(365);
  });

  it("needs enough people, each asked often enough", () => {
    const filler = [1, 1, 1, 1, 1, 1];
    expect(lean([...Array(LEAN_MIN_PEOPLE).fill(LEAN_MIN_ASKS), ...filler])!.people).toHaveLength(4);
    expect(lean([4, 4, 4, LEAN_MIN_ASKS - 1, 3, 3])).toBeNull();
  });
  it("needs enough asks in all", () => {
    expect(lean([4, 4, 4, 4, 1, 1, 1])).toBeNull();
    expect(lean([4, 4, 4, 4, 1, 1, 1, 1])!.total).toBe(LEAN_MIN_TOTAL);
  });
  it("needs a fifth of them, and looks at nine people at most", () => {
    const share = (total: number) => leanOf(asksByPerson([...sent([4, 4, 4, 4]), ...range(1, total - 16).map((k) => ({ personId: `x${Math.floor(k / 3)}`, itemId: `x${k}`, noticeId: null, day: "2026-10-01" }))], new Set([...range(1, 4).map((i) => `p${i}`), ...range(0, 40).map((i) => `x${i}`)])), (id) => id);
    expect(share(80)).not.toBeNull();
    expect(share(81)).toBeNull();
    expect(lean(Array(12).fill(5))!.people).toHaveLength(LEAN_TOP);
  });

  it("says the share, the span, and who else was in range", () => {
    const f = build(asking([6, 5, 4, 4, 1, 1, 1], { pairs: [fit("p10", "n1"), fit("p10", "n2", { tier: "moderate" }), fit("p11", "n1"), fit("p1", "n3"), fit("p12", "n1", { state: "asked" }), fit("p13", "n30")] }))!;
    expect(f.headline).toBe("More than half of the asks in the last twelve months went to four people.");
    expect(f.figure.label).toBe("People, 19 of 22 asks");
    expect(f.why).toEqual(["Each was asked four to six times.", "For the notices they were asked about, two other people were in range and were not asked."]);
    expect(f.evidence.kind === "asking" && f.evidence.also!.rows.map((r) => [r.name, r.line])).toEqual([["Person 010", "In range for two of those notices."], ["Person 011", "In range for one of those notices."]]);
    expect(build(asking([5, 5, 5, 5]))!.why).toEqual(["Each was asked five times."]);
    expect(build(asking([5, 5, 4, 4, 3]))!.why).toEqual(["Each was asked four or five times."]);
  });

  it("says where the latest ask stands, and when the others last heard", () => {
    const f = build(asking([5, 5, 5, 5, 1], { stands: new Map([["n1:p1", "developing"]]), pairs: [fit("p5", "n2"), fit("p6", "n2"), fit("p7", "n2")], messages: { written: ids(...range(1, 6)), sends: sent([5, 5, 5, 5, 1]) } }))!;
    const e = f.evidence.kind === "asking" ? f.evidence : null!;
    expect(e.people.map((p) => p.stands)).toEqual(["Developing", "Asked Oct 1", "Asked Oct 1", "Asked Oct 1"]);
    expect(e.also!.rows.map((r) => r.last)).toEqual(["Last message Oct 1", "A message on record", "No message on record"]);
  });

  it("shows on its second half alone at the threshold, and not one below", () => {
    const quiet = (n: number) => build(world({ messages: { written: ids(...range(1, 20 - n)), sends: [] } }));
    expect(quiet(NO_MESSAGE_MIN - 1)).toBeNull();
    expect(quiet(NO_MESSAGE_MIN)!.headline).toBe("10 of 20 investigators have no message from this office on record.");
    expect(quiet(20)!.headline).toBe("None of the 20 investigators has a message from this office on record.");
  });

  it("is absent without messages, and leaves out who was in range without fit results", () => {
    expect(build(asking([5, 5, 5, 5], { messages: null }))).toBeNull();
    for (const over of [{ matching: "unavailable" as const }, { standingRead: false }, { notices: null }]) expect(build(asking([5, 5, 5, 5], { pairs: [fit("p9", "n1")], ...over }))!.why).toHaveLength(1);
  });

  it("says that a funder does not narrow it", () => {
    expect(build(asking([5, 5, 5, 5]), "NIH")!.notes[1]).toBe("This finding counts every ask, whichever funder is chosen.");
  });
});

describe("the order and the head", () => {
  const f = (key: string, start: string | null, careful = false) => ({ key, start, careful });
  it("puts what must start first, then what has no date, then what rests on an incomplete record", () => {
    expect(inOrder([f("care", "2026-12-22", true), f("none", null), f("late", "2027-02-01"), f("tie-a", "2027-01-05"), f("tie-b", "2027-01-05")]).map((x) => x.key)).toEqual(["tie-a", "tie-b", "late", "none", "care"]);
  });
  it("counts the findings in words", () => {
    expect([0, 1, 7, 13].map(briefingHeadline)).toEqual([NOTHING_STANDS_OUT, "One thing you may be missing.", "Seven things you may be missing.", "13 things you may be missing."]);
  });
  it("says what presses", () => {
    expect(briefingLead([], TODAY)).toBeNull();
    expect(briefingLead([f("a", null)], TODAY)).toBe("No date presses this month.");
    expect(briefingLead([f("a", "2027-01-05"), f("b", "2027-01-20"), f("c", "2027-03-01")], TODAY)).toBe("Two should start in January.");
    expect(briefingLead([f("a", "2026-12-28"), f("b", "2027-01-20")], TODAY)).toBe("Two should start within a month.");
    expect(briefingLead([f("a", "2026-12-01")], TODAY)).toBe("One is past its usual start.");
    expect(briefingLead([f("a", addDays(TODAY, SOON_START_DAYS))], TODAY)).toBe("One should start in January.");
    expect(briefingLead([f("a", addDays(TODAY, SOON_START_DAYS + 1), true)], TODAY)).toBe("No date presses this month. One rests on an incomplete record, and says so.");
  });
  it("leaves a clause out when its count could not be read", () => {
    const full = world({ coverage: { assessments: 333, waiting: new Set() }, atlasAsOf: "2026-12-19" });
    expect(readFromLine(full)).toBe("Read from 20 investigators, 40 open notices, 333 assessments and twelve months of outreach. Atlas as of Dec 19.");
    expect(readFromLine({ ...full, coverage: null, messages: null, atlasAsOf: null })).toBe("Read from 20 investigators and 40 open notices.");
    expect(readFromLine({ ...full, people: null, notices: null, coverage: null, messages: null, atlasAsOf: null })).toBeNull();
  });
  it("narrows by lens and keeps every count", () => {
    const v = buildBriefing(fixture(), { ...DEFAULT_BRIEFING, lens: "attention" });
    expect(v.findings.map((x) => x.lens)).toEqual(["attention"]);
    expect(v.lenses.map((l) => [l.word, l.count, l.current])).toEqual([["Everything", 10, false], ["Teams", 4, false], ["Continuity", 1, false], ["Unasked fits", 1, false], ["Positioning", 3, false], ["Attention", 1, true]]);
    expect(v.findings[0]!.because).toMatch(/^No date presses\. First because/);
  });
});

describe("what the briefing cannot see", () => {
  const spots = (over: Partial<BriefingFacts>) => new Map(buildBlindSpots(world(over)).map((s) => [s.key, `${s.count ?? ""} ${s.text}`.trim()]));
  it("counts people without a record, notices not assessed, and foundation notices", () => {
    const s = spots({ withRecord: ids(...range(1, 18)), coverage: { assessments: 0, waiting: new Set(["n1", "n2", "gone"]) } });
    expect(s.get("no-record")).toBe("2 investigators have no verified record, so nobody has read them against a notice.");
    expect(s.get("not-assessed")).toBe("2 open notices have not been assessed. That is not the same as nobody in range.");
    expect(s.get("foundations")).toBe("0 foundation or industry notices are in the catalog. Every count of open funding here is a count of federal notices.");
    expect(s.get("mail")).toBe("Only mail sent from Prospera, or logged in it, is counted. Messages written inside the Investigator view are not.");
  });
  it("leaves a line out when its source could not be read, and never says zero for it", () => {
    expect(Array.from(spots({}).keys())).toEqual(["foundations", "awards", "no-awards", "mail"]);
    expect(Array.from(spots({ notices: null, coverage: { assessments: 0, waiting: new Set(["n1"]) }, awards: "off" }).keys())).toEqual(["awards", "mail"]);
    for (const awards of ["off", null] as const) expect(spots({ awards }).get("awards")).toBe("Awards and papers together could not be read.");
    expect(spots({ awards: new Map([["p1", []], ["p2", null]]) }).get("no-awards")).toBe("19 investigators’ NIH awards are not loaded, so nothing here says when they end.");
  });
  it("tells nobody in range from not assessed", () => {
    const w = (nobody: number, unassessed: number) => spots({ watched: { total: 9, nobody: range(1, nobody).map((i) => ({ id: `n${i}`, title: "T", date: "" })), unassessed, unknown: 0 } }).get("watched");
    expect(w(6, 2)).toBe("6 notices you watch have nobody in range. Two more have not been assessed.");
    expect(w(0, 1)).toBe("1 notice you watch has not been assessed. That is not the same as nobody in range.");
    expect(w(0, 0)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Everything the page can say
// ---------------------------------------------------------------------------

const renewers = (f: BriefingView["findings"][number]) => (f.evidence.kind === "continuity" ? [...f.evidence.rows, ...f.evidence.past, ...f.evidence.undated] : []);
/** Every sentence of a view. Names, titles and what a notice says about itself are stored, not written here. */
function sentences(v: BriefingView): string[] {
  const out = [v.headline, v.lead, v.readFrom, v.note, ...v.unread, v.order, ...v.lenses.map((l) => l.word), ...v.filters.periods.map((p) => p.word)];
  for (const f of v.findings) {
    out.push(f.figure.label, f.overline, f.headline, ...f.why, f.because, ...f.notes, f.move?.label ?? null, ...f.grades.flatMap((g) => [g.short, g.text]));
    if (f.evidence.kind === "unasked") out.push(f.evidence.heading, ...f.evidence.reach.flatMap((r) => [r.line, r.holds]), ...f.evidence.rows.map((r) => r.left));
    else if (f.evidence.kind === "team") out.push(f.evidence.unread, f.evidence.more, ...(f.evidence.line?.says ?? []), f.evidence.line?.note ?? null, ...(f.evidence.line?.links ?? []).map((l) => l.label), f.also?.label ?? null);
    else if (f.evidence.kind === "continuity") out.push(f.evidence.heading, f.evidence.today, f.evidence.mark.label, ...f.evidence.rows.map((r) => r.label), ...renewers(f).flatMap((r) => [r.awards, r.gap, r.fact?.replace(/: .*/, "") ?? null]));
    else if (f.evidence.kind === "field") out.push(...f.evidence.detail.left, ...f.evidence.detail.people.map((p) => p.why), ...f.evidence.detail.notices.map((n) => n.date));
    else out.push(f.evidence.heading, ...f.evidence.people.flatMap((p) => [p.count, p.stands]), f.evidence.also?.more ?? null, ...(f.evidence.also?.rows ?? []).flatMap((r) => [r.line, r.last]), f.evidence.silent?.heading ?? null, ...(f.evidence.silent?.rows ?? []).map((r) => r.open));
  }
  const lines = [...v.settled, ...v.loose, ...v.findings.flatMap((f) => f.asides)];
  out.push(...lines.flatMap((l) => [l.text, l.who]), ...v.findings.flatMap((f) => [f.back, f.novelty]));
  for (const f of v.findings) out.push(...(f.evidence.kind === "unasked" ? f.evidence.rows : f.evidence.kind === "continuity" ? renewers(f) : f.evidence.kind === "team" || f.evidence.kind === "field" ? [] : [...f.evidence.people, ...(f.evidence.also?.rows ?? []), ...(f.evidence.silent?.rows ?? [])]).map((r) => r.back));
  for (const b of v.blind) out.push(b.text, b.link?.label ?? null);
  return out.filter((s): s is string => Boolean(s));
}
/** The left column of spec section 8. */
const NEVER = [/overlook/i, /neglect/i, /ignor/i, /\bnot pursued\b/i, /\bmissed\b/i, /not interested/i, /unresponsive/i, /poor fit/i, /\bno fit\b/i, /nobody could apply/i, /unfunded/i, /no funding/i, /funding gap/i, /underfunded/i, /funding has/i, /nothing in motion/i, /(?<!usually )\btakes? \d+ working/i, /\bscores?\b/i, /\brank/i, /\btop\b/i, /\bbest\b/i, /percent|%/i, /\b(he|she|him|her|his|hers)\b/i];

describe("words", () => {
  const cases: Array<InsightsCase | null> = [null, ...(Object.keys(INSIGHTS_CASES) as InsightsCase[])];
  const views = cases.flatMap((show) => [null, "immunox", "diabetes-center"].flatMap((slug) => ([null, "NIH"] as const).flatMap((funder) => ([3, 6, 12] as const).map((months) => buildBriefing(fixture(show, slug), { lens: null, funder, field: null, months })))));
  views.push(buildBriefing(fixture(), { ...DEFAULT_BRIEFING, field: "transplantation" }));

  it("never uses a word from the list, in any case, scope or period", () => {
    const said = new Set([...views.flatMap(sentences), ...Object.values(UNREAD), NOT_READ_IN_FULL]);
    expect(said.size).toBeGreaterThan(80);
    // The one sentence that names a score is the spec's own, saying that nothing here is one.
    said.delete(ORDER_NOTE);
    expect(Array.from(said).flatMap((s) => NEVER.filter((bad) => bad.test(s)).map((bad) => `${bad}: ${s}`))).toEqual([]);
  });

  it("gives every finding something on record and something not on record", () => {
    for (const f of views.flatMap((v) => v.findings)) expect(f.grades.map((g) => g.kind)).toEqual(f.lens === "continuity" ? ["record", "inferred", "absent"] : expect.arrayContaining(["record", "absent"]));
  });
});

describe("when something cannot be read", () => {
  const view = (show: InsightsCase, slug: string | null = null) => buildBriefing(fixture(show, slug), DEFAULT_BRIEFING);
  const kinds = (v: BriefingView) => v.findings.map((f) => f.lens);
  it.each([
    ["no-matching", UNREAD.not_set_up, ["continuity", "attention", "positioning", "positioning", "positioning"]],
    ["fit-unread", UNREAD.unavailable, ["continuity", "attention", "positioning", "positioning", "positioning"]],
    ["no-standing", UNREAD.standing, ["continuity", "positioning", "positioning", "positioning"]],
    ["no-catalog", UNREAD.catalog, ["continuity", "attention"]],
    ["no-people", UNREAD.directory, []],
    ["no-internal", UNREAD.internal, ["unasked", "teams", "teams", "continuity", "teams", "teams", "attention", "positioning", "positioning", "positioning"]],
    ["no-awards", UNREAD.awards, ["unasked", "teams", "teams", "teams", "teams", "attention", "positioning", "positioning", "positioning"]],
    ["no-together", UNREAD.together, ["unasked", "teams", "continuity", "teams", "attention", "positioning", "positioning", "positioning"]],
    ["no-fields", UNREAD.fields, ["unasked", "teams", "teams", "continuity", "teams", "teams", "attention"]],
  ] as Array<[InsightsCase, string, string[]]>)("%s says so and keeps what does not depend on it", (show, line, left) => {
    const v = view(show);
    expect(v.unread).toContain(line);
    expect(kinds(v)).toEqual(left);
  });
  it("does not say that nothing stands out when it could not look", () => {
    expect(view("no-people").headline).toBe(NOT_READ_IN_FULL);
    expect(view("quiet").headline).toBe(NOTHING_STANDS_OUT);
  });
  it("keeps unasked fits without messages, and leaves out the coverage lines", () => {
    expect(kinds(view("no-messages"))).toEqual(["unasked", "teams", "teams", "continuity", "teams", "teams", "positioning", "positioning", "positioning"]);
    expect(view("no-coverage").blind.map((b) => b.key)).not.toContain("not-assessed");
    expect(view("no-coverage").readFrom).not.toContain("assessment");
  });
  it("counts nothing under a lens it could not read, rather than zero", () => {
    const counts = (show: InsightsCase | null, slug: string | null = null) => buildBriefing(fixture(show, slug), DEFAULT_BRIEFING).lenses.map((l) => l.count);
    expect(counts("no-messages")).toEqual([9, 4, 1, 1, 3, null]);
    expect(counts("fit-unread")).toEqual([5, null, 1, null, 3, 1]);
    expect(counts("no-awards")).toEqual([9, 4, null, 1, 3, 1]);
    // Two people with no paper together cannot be told without Atlas. Several in range for one award can.
    expect(counts("awards-off")).toEqual([4, 2, null, 1, null, 1]);
    expect(counts("no-people")).toEqual([null, null, null, null, null, null]);
    expect(counts("no-fields")).toEqual([7, 4, 1, 1, null, 1]);
    expect(counts("quiet")).toEqual([0, 0, 0, 0, 0, 0]);
    expect(counts("empty", "immunox")).toEqual([0, 0, 0, 0, 0, 0]);
  });
  it("claims no absence from a read that was cut short", () => {
    const v = buildBriefing(fixture("cut-short"), DEFAULT_BRIEFING);
    const said = sentences(v).join("\n");
    expect(said).not.toMatch(/None in range|\d+ notices? you watch (has|have) nobody/);
    expect(said).toContain("At least 3 hold one of these fits");
    expect(said).toContain("Not counted");
    const none = buildBriefing(world({ cutShort: true }), DEFAULT_BRIEFING);
    expect([none.headline, none.unread, none.lenses.map((l) => l.count)]).toEqual([NOT_READ_IN_FULL, [UNREAD.cutShort], [null, null, 0, null, null, 0]]);
    expect(buildBlindSpots(world({ cutShort: true, watched: { total: 2, nobody: [{ id: "n1", title: "T", date: "" }], unassessed: 1, unknown: 0 } })).find((b) => b.key === "watched")).toMatchObject({ count: "1", list: [], text: "notice you watch has not been assessed. That is not the same as nobody in range." });
  });
  it("says a community has nobody in it", () => {
    expect(view("empty", "immunox")).toMatchObject({ unread: [UNREAD.nobody], findings: [], headline: NOTHING_STANDS_OUT });
  });
});

describe("setting aside", () => {
  const answer = (key: string, signature: string, subject: Subject | null = null, over: Partial<SetAside> = {}): SetAside => ({ id: `${key}-${subject?.id ?? ""}`, key, subject, signature, reason: "in_hand", note: null, by: null, mine: true, day: "2026-12-12", at: "2026-12-12T10:00:00Z", undone: false, ...over });
  const ready = (asides: SetAside[], seen: Extract<Settle, { state: "ready" }>["seen"] = null): Settle => ({ state: "ready", asides, seen });
  const base = (over: Partial<BriefingFacts> = {}) => world({ pairs: fits(5), ...over });
  const build = (f: BriefingFacts, over: Partial<typeof DEFAULT_BRIEFING> = {}) => buildBriefing(f, { ...DEFAULT_BRIEFING, ...over });
  const whole = (f: BriefingFacts) => answer("unasked:all", buildUnasked(f, PERIOD)!.signature);

  it("turns a finding into a line in its place, and counts it nowhere", () => {
    const f = asking([5, 5, 5, 5, 4], { pairs: fits(5) });
    const v = build({ ...f, settle: ready([whole(f)]) });
    expect(v.settled).toEqual([expect.objectContaining({ key: "unasked:all", at: 0, what: "Unasked fits · where they cluster", text: "Set aside: already in hand. Prospera will not raise it again unless the record changes." })]);
    expect([v.headline, v.lenses.map((l) => l.count), v.findings.map((x) => x.because)]).toEqual(["One thing you may be missing.", [1, 0, 0, 0, null, 1], [expect.stringMatching(/First because/)]]);
  });
  it("says so when everything is settled, and lists it again once undone", () => {
    const f = base();
    expect(build({ ...f, settle: ready([whole(f)]) }).headline).toBe("Everything here is settled.");
    expect(build({ ...f, settle: ready([{ ...whole(f), undone: true }]) })).toMatchObject({ settled: [], findings: [{ back: null }] });
  });
  it("brings a finding back, with its sentence, once the record behind it changes", () => {
    const f = base();
    const settle = ready([whole(f)]);
    const added = build({ ...f, pairs: fits(6), settle });
    expect(added.findings[0]).toMatchObject({ back: "Back because the record changed since Dec 12.", novelty: null });
    const moved = build({ ...f, notices: new Map([...f.notices!, ["n1", notice("n1", { due: "2027-04-01" })]]), settle });
    expect(moved.findings[0]!.back).toBe("Back because the record changed since Dec 12.");
  });
  it("stays settled when a fit is asked about, when a date passes, and in a narrower view", () => {
    const f = base();
    const settle = ready([whole(f)]);
    expect(build({ ...f, pairs: fits(5).map((p, i) => (i ? p : { ...p, state: "asked" as const })), settle }).findings).toEqual([]);
    expect(build({ ...f, today: "2027-01-04", settle }).findings).toEqual([]);
    expect(build({ ...f, settle }, { months: 3 }).findings).toEqual([]);
  });
  it("shows a wider view again, and does not call that a changed record", () => {
    const far = { ...base(), pairs: fits(6), notices: new Map([...world().notices!, ["n6", notice("n6", { due: "2027-10-01" })]]) };
    const settle = ready([whole(far)]);
    expect(build({ ...far, settle }).findings).toEqual([]);
    expect(build({ ...far, settle }, { months: 12 }).findings[0]!.back).toBe("Back because it covers more than when it was set aside on Dec 12.");
  });

  it("leaves one pair out of every count, says so, and keeps the way back", () => {
    const pair = answer("unasked:alpha", signatureOf([{ id: "n1:p1", day: "2027-03-01" }]), { kind: "pair", id: "n1:p1" });
    const v = build(base({ settle: ready([pair]) }));
    expect(v.findings[0]).toMatchObject({ figure: { value: "4" }, headline: "Four close fits have not been asked.", asides: [{ what: "Person 001, Notice n1" }] });
    expect(v.findings[0]!.why).toContain("One set aside.");
    // Under the threshold the finding goes. Undo does not.
    const gone = build(world({ pairs: fits(3), settle: ready([pair]) }));
    expect([gone.findings, gone.loose.length, gone.headline]).toEqual([[], 1, "Everything here is settled."]);
  });
  it("leaves out the fits of a notice nobody is pursuing, until someone is chosen for it", () => {
    const not = answer("notice:n1", signatureOf([{ id: "n1", day: "2027-03-01" }]));
    const pairs = [...fits(5), fit("p9", "n1")];
    const v = build(world({ pairs, settle: ready([not]) }));
    expect(v.findings[0]).toMatchObject({ figure: { value: "4" }, asides: [{ what: "Notice n1", text: expect.stringMatching(/^Not pursuing: /) }] });
    expect(v.findings[0]!.why).toContain("Two set aside.");
    expect(build(world({ pairs: [...pairs, fit("p8", "n1", { state: "shortlisted" })], settle: ready([not]) })).findings[0]!.figure.value).toBe("6");
  });
  it("leaves a person out of who the asking goes to, and brings them back once asked again", () => {
    const f = asking([5, 5, 5, 5, 4]);
    const person = (day: string) => answer("asking:all", signatureOf([{ id: "p1", day }]), { kind: "person", id: "p1" });
    const without = buildAsking({ ...f, messages: { ...f.messages!, sends: [...f.messages!.sends, ...sent([0, 0, 0, 0, 1]).map((s) => ({ ...s, itemId: "more" }))] }, settle: ready([person("2026-10-01")]) }, { funder: null })!;
    expect([without.figure.value, without.asides.map((a) => a.what), without.why.at(-1)]).toEqual(["4", ["Person 001"], "One set aside."]);
    const again = buildAsking({ ...f, settle: ready([person("2026-09-01")]) }, { funder: null })!;
    expect(again.evidence.kind === "asking" && again.evidence.people.find((p) => p.id === "p1")!.back).toBe("Back because the record changed since Dec 12.");
  });

  it("marks what is new and what changed, on the view as it opens and only there", () => {
    const f = base({ settle: ready([], { day: "2026-12-18", findings: {} }) });
    expect(build(f).findings[0]!.novelty).toBe("New");
    expect(build(f, { months: 12 }).findings[0]!.novelty).toBeNull();
    expect(build(base({ settle: ready([], { day: "2026-12-18", findings: { "unasked:all": "4.x" } }) })).findings[0]!.novelty).toBe("Changed");
    expect(build(base()).findings[0]!.novelty).toBeNull();
  });
  it("notes what was shown only for a full, unfiltered view, with what is settled in it", () => {
    const f = base();
    expect(build({ ...f, settle: ready([whole(f)]) }).seen).toEqual({ scope: "all", findings: { "unasked:all": expect.stringMatching(/^5\./) } });
    for (const v of [build(f, { lens: "unasked" }), build(f, { funder: "NIH" }), build(f, { months: 3 }), build({ ...f, cutShort: true }), build({ ...f, messages: null }), build({ ...f, settle: { state: "missing" } })]) expect(v.seen).toBeNull();
  });
  it("offers nothing to set aside without the tables, and says nothing about it", () => {
    const v = build(base({ settle: { state: "missing" } }));
    expect([v.findings[0]!.target, v.unread]).toEqual([null, []]);
    expect(build(base({ settle: { state: "unread" } })).unread).toEqual([UNREAD.settle]);
  });
});

describe("the invented world", () => {
  it("shows every kind of finding for everyone, and in each community every kind but the one that compares fields", () => {
    const every = ["unasked", "teams", "continuity", "attention"];
    for (const slug of [null, "immunox", "diabetes-center"]) {
      const { findings } = buildBriefing(fixture(null, slug), DEFAULT_BRIEFING);
      expect(Array.from(new Set(findings.map((f) => f.lens)))).toEqual(expect.arrayContaining(slug ? every : [...every, "positioning"]));
      if (slug) expect(findings.filter((f) => f.key.startsWith("thin:"))).toEqual([]);
    }
  });
  it("loses a pair, and only that pair, once it is shortlisted", () => {
    const before = fixture();
    const first = unaskedFits(before, PERIOD)[0]!.pair;
    const after = { ...before, pairs: before.pairs.map((p) => (p === first ? { ...p, state: "shortlisted" as const } : p)) };
    expect(unaskedFits(after, PERIOD)).toHaveLength(unaskedFits(before, PERIOD).length - 1);
  });
});
