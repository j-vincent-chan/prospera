/**
 * The chart of a person's time and money, from facts to positions. Every
 * person, notice and grant here is invented.
 */
import { describe, expect, it } from "vitest";
import { addDays, workingDaysBetween } from "@/lib/orbit/dates";
import { fixtureGrants, fixtureInvestigatorFacts, fixturePursuitFacts } from "@/lib/orbit/fixtures/investigator";
import type { CardFacts, InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { buildMeFunding, buildMeTime } from "@/lib/orbit/investigator/time";
import { firstToStart, LABEL_SHARE, layoutTime, MARK_SHARE, TIME_LANES, type TimeItem } from "@/lib/orbit/investigator/time-layout";
import { buildMeToday } from "@/lib/orbit/investigator/today";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { timingOf } from "@/lib/orbit/opportunity/model";
import type { GrantsAnswer } from "@/lib/orbit/people/atlas-source";
import { buildFunding } from "@/lib/orbit/people/funding";
import type { GrantRow } from "@/lib/orbit/people/research";
import { RUNUP_DAYS, startByOf } from "@/lib/orbit/runup";

const TODAY = "2026-12-21";
const card = (id: string, over: Partial<CardFacts> = {}, notice: Partial<CatalogNotice> = {}): CardFacts => ({
  opportunityId: id,
  notice: { id, title: `Notice ${id}`, funder: "NIH", ics: ["NIDDK"], number: "RFA-XX-27-001", code: "R01", mechanism: null, bucket: "open", due: "2027-02-16", dueNote: null, ceiling: 500000, loi: null, early: false, trial: "not_allowed", ...notice } as CatalogNotice,
  noticeUrl: null,
  invitation: null,
  cited: [],
  limited: null,
  own: null,
  ...over,
});
const sent = (over: Partial<NonNullable<CardFacts["invitation"]>> = {}): Pick<CardFacts, "invitation"> => ({ invitation: { messageRecipientId: "mr-SECRET", recipientId: "r-SECRET", itemId: "item-SECRET", senderName: "Alex Rivera", sentAt: "2026-12-17T17:00:00Z", line: "LINE-SECRET", answer: null, answeredAt: null, note: "NOTE-SECRET", ...over } });
const yes = sent({ answer: "interested", answeredAt: "2026-12-18T17:00:00Z" });
const facts = (cards: CardFacts[], today = TODAY): InvestigatorFacts => ({ today, person: { name: "Maya Chen" }, office: "Research Development", cards });
const time = (cards: CardFacts[], today = TODAY) => { const f = facts(cards, today); return buildMeTime(f, buildMeToday(f, "ucsf"), "ucsf"); };
const grant = (key: string, number: string | null, end: string | null, over: Partial<GrantRow> = {}): GrantRow => ({ key, title: `Grant ${key}`, number, years: null, status: "active", end, lastYear: 2026, roles: ["Contact PI"], organization: null, href: null, ...over });
const funding = (grants: GrantRow[] | null, today = TODAY) => buildMeFunding({ state: "ready", grants }, today, "ucsf");

describe("the day to start", () => {
  it("is the last working day that leaves exactly the usual time", () => {
    for (const calendar of ["ucsf", "us_federal", "none"] as const)
      for (const size of ["large", "small", "letter"] as const)
        for (const due of ["2027-01-04", "2027-02-16", "2027-07-06", "2028-01-10", "2028-07-05"]) {
          const start = startByOf(due, size, calendar);
          expect(workingDaysBetween(start, due, calendar)).toBe(RUNUP_DAYS[size]);
          expect(workingDaysBetween(addDays(start, 1), due, calendar)).toBe(RUNUP_DAYS[size] - 1);
        }
  });

  it("agrees with the strategists' pages about the date, the days left and whether there is time", () => {
    for (const f of [fixtureInvestigatorFacts(), fixtureInvestigatorFacts({ answered: "interested" }), fixturePursuitFacts()]) {
      const t = buildMeTime(f, buildMeToday(f, "ucsf"), "ucsf");
      expect(t.items.length).toBeGreaterThan(0);
      for (const i of t.items) {
        const c = f.cards.find((x) => x.opportunityId === i.id)!;
        const theirs = timingOf(c.notice, c.limited?.internalDue ?? null, f.today, "ucsf");
        expect(i.due).toBe(theirs.control);
        expect(i.short).toBe(theirs.slack! < 0);
        expect(i.said).toContain(`${theirs.working} working day`);
        if (i.start) expect(timingOf(c.notice, c.limited?.internalDue ?? null, i.start, "ucsf").slack).toBe(0);
      }
    }
  });

  it("says when to start, or that there is less time than usual, and never both", () => {
    const [far, today, late] = time([card("far"), card("today", {}, { due: "2027-02-08" }), card("late", {}, { due: "2027-01-08" })]).items.sort((a, b) => b.due!.localeCompare(a.due!));
    expect(far).toMatchObject({ short: false, sub: "Due Feb 16 · start by Dec 30", head: "Start by December 30", said: "You have 35 working days, 5 more than it usually takes." });
    expect(today).toMatchObject({ start: TODAY, sub: "Due Feb 8 · start today", head: "Start today", said: "You have 30 working days, exactly what it usually takes." });
    expect(late).toMatchObject({ start: null, short: true, sub: "Due Jan 8 · less time than usual", head: "Less time than usual" });
    expect(late!.said).toBe("You have 10 working days. One like this usually takes 30.");
  });

  it("counts to the campus deadline while it is ahead, and to a letter where that comes first", () => {
    const [campus] = time([card("c", { limited: { cap: 1, internalDue: "2027-02-10" } })]).items;
    expect(campus).toMatchObject({ due: "2027-02-10", sub: "Campus deadline Feb 10 · start by Dec 23" });
    const [letter] = time([card("l", {}, { due: "2027-01-19", loi: "2027-01-19" })]).items;
    expect(letter).toMatchObject({ sub: "Letter of intent Jan 19 · start by Jan 11" });
    const [past] = time([card("p", { limited: { cap: 1, internalDue: "2026-12-01" } })]).items;
    expect(past!.due).toBe("2027-02-16");
  });
});

describe("which opportunities", () => {
  it("are the ones on Today's list, in the lane the list has them in, and an answer of no is in none", () => {
    const t = time([card("w", sent()), card("f"), card("y", yes), card("n", sent({ answer: "not_for_me", answeredAt: "2026-12-18T17:00:00Z" })), card("later", { own: { answer: "not_now", reason: "REASON-SECRET", answeredAt: "2026-12-18T17:00:00Z" } })]);
    expect(t.items.map((i) => [i.id, i.lane])).toEqual([["w", "waiting"], ["f", "found"], ["y", "pursuing"]]);
  });

  it("leaves out what was sent in, set aside or closed for this round: there is nothing to start", () => {
    expect(time((["submitted", "outcome", "parked", "closed"] as const).map((stage) => card(stage, { ...yes, stage }))).items).toEqual([]);
    expect(time([card("on", { ...yes, stage: "pursuing" })]).items).toHaveLength(1);
  });

  it("names one with no date apart, in the sponsor's words where there are some", () => {
    const t = time([card("a", {}, { due: null, dueNote: "Rolling, no deadline" }), card("b", {}, { due: null })]);
    expect(t.items).toEqual([]);
    expect(t.undated.map((u) => [u.id, u.said]).sort()).toEqual([["a", "Rolling, no deadline"], ["b", "No date on file."]]);
  });

  it("carries nothing private and nothing from an assessment", () => {
    const text = JSON.stringify(time([card("w", sent()), card("later", { own: { answer: "not_now", reason: "REASON-SECRET", answeredAt: "2026-12-18T17:00:00Z" } }), card("y", yes)]));
    expect(text).not.toMatch(/SECRET|not_now|Alex Rivera|strong|moderate|exploratory|score|tier|gap/i);
  });
});

describe("the person's own grants", () => {
  const rows = [grant("a", "R01XX900001", "2027-08-31"), grant("b", "P30XX900002", "2030-05-31"), grant("c", "K08XX900003", "2027-06-30"), grant("old", "R01XX900004", "2025-06-30", { status: "ended" })];

  it("end on the day the office's profile of the person gives, and renew on its date", async () => {
    for (const answer of [{ state: "ready", grants: rows }, await fixtureGrants()] as GrantsAnswer[]) {
      if (answer.state !== "ready") throw new Error(answer.state);
      const theirs = buildFunding({ research: { grants: { rows: answer.grants }, trials: { rows: [] } } as never, listed: [], firstName: "Maya", today: TODAY });
      const mine = buildMeFunding(answer, TODAY, "ucsf");
      const bars = mine.items.filter((i) => i.kind !== "renewal");
      expect(bars.map((i) => i.id)).toEqual([...theirs.chart!.own, ...theirs.chart!.shared].map((b) => `grant:${b.key}`));
      const said = new Map(theirs.awards.rows!.map((r) => [`grant:${r.key}`, r.ends]));
      for (const b of bars) expect(b.head).toBe(said.get(b.id));
      for (const b of theirs.chart!.own) expect(bars.find((i) => i.id === `grant:${b.key}`)!.short).toBe(b.gold);
      expect(theirs.chart!.mark).toMatchObject({ renewal: true, label: "Next renewal date, Mar 5, 2027" });
      expect(mine.items.find((i) => i.kind === "renewal")).toMatchObject({ due: "2027-03-05", title: "Next renewal date for your R01", sub: "Due Mar 5 · start by Jan 21" });
    }
  });

  it("gives no renewal date for an award that does not follow the R01 dates, and says so", () => {
    const f = funding([rows[2]!]);
    expect(f.items.map((i) => i.kind)).toEqual(["grant"]);
    expect(f.items[0]!.said).toBe("No renewal date is given: K08 awards follow another NIH cycle.");
  });

  it("tells four kinds of nothing apart", () => {
    const notes = [buildMeFunding({ state: "not_in_atlas" }, TODAY, "ucsf"), buildMeFunding({ state: "unavailable" }, TODAY, "ucsf"), funding(null), funding([])];
    expect(notes.every((n) => n.items.length === 0 && n.note)).toBe(true);
    expect(new Set(notes.map((n) => n.note)).size).toBe(4);
    // A program the person helps run is still drawn, and is not called their own.
    const shared = funding([rows[1]!]);
    expect(shared.items).toHaveLength(1);
    expect(shared.note).toMatch(/No grant of your own/);
  });
});

describe("where it stands on the chart", () => {
  const item = (id: string, start: string | null, due: string, lane: TimeItem["lane"] = "found"): TimeItem => ({ id, lane, kind: "opportunity", title: id, href: null, due, start, short: start == null, sub: "", head: "", said: "" });

  it("runs sixteen weeks from this Monday, or this month and the twelve after it", () => {
    const weeks = layoutTime([], "2026-12-23", "weeks");
    expect(weeks.columns.map((c) => c.label).slice(0, 3)).toEqual(["This week", "Dec 28", "Jan 4"]);
    expect(weeks.columns).toHaveLength(16);
    expect(weeks.today).toBeCloseTo(2 / 112);
    // A Sunday belongs to the week that began on the Monday before it.
    expect(layoutTime([], "2026-12-27", "weeks").columns[1]!.label).toBe("Dec 28");
    const months = layoutTime([], "2027-01-31", "months");
    expect(months.columns.map((c) => c.label)).toEqual(["Jan 2027", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan 2028"]);
  });

  it("draws from the day to start to the day it is due, from today where that day has passed", () => {
    const l = layoutTime([item("a", "2027-01-04", "2027-02-01"), item("late", null, "2027-01-04", "waiting"), item("long", "2027-03-01", "2027-06-01", "pursuing"), item("after", "2027-06-01", "2027-07-01")], TODAY, "weeks");
    expect(l.lanes.found.placed[0]).toMatchObject({ from: 14 / 112, to: 42 / 112, ends: true });
    expect(l.lanes.waiting.placed[0]).toMatchObject({ from: 0, to: 14 / 112 });
    expect(l.lanes.pursuing.placed[0]).toMatchObject({ to: 1, ends: false });
    expect(l.later.map((i) => i.id)).toEqual(["after"]);
  });

  it("never lets two bars or their words run over each other, and keeps the words inside", () => {
    const many = Array.from({ length: 20 }, (_, i) => item(`n${i}`, addDays(TODAY, (i * 37) % 110), addDays(TODAY, ((i * 37) % 110) + 7 + ((i * 13) % 60))));
    for (const span of ["weeks", "months"] as const) {
      const { placed, rows } = layoutTime(many, TODAY, span).lanes.found;
      expect(placed).toHaveLength(20);
      for (const p of placed) {
        expect(p.row).toBeLessThan(rows);
        expect(p.label + LABEL_SHARE).toBeLessThanOrEqual(1.0001);
        for (const q of placed) if (p !== q && p.row === q.row) expect(Math.max(p.to, p.label + LABEL_SHARE) <= Math.min(q.from, q.label) || Math.max(q.to, q.label + LABEL_SHARE) <= Math.min(p.from, p.label)).toBe(true);
      }
    }
  });

  it("opens on the one to start first, and before any other the one with less time than usual", () => {
    expect(firstToStart([item("b", "2027-01-04", "2027-02-01"), item("a", "2027-01-02", "2027-03-01")])).toBe("a");
    expect(firstToStart([item("b", "2026-12-22", "2027-02-01"), item("a", null, "2027-03-01")])).toBe("a");
    expect(firstToStart([])).toBeNull();
    expect(TIME_LANES).toHaveLength(5);
  });

  it("marks a general date where it falls, with room for its words, and leaves one past the window to the list", () => {
    const mark = (due: string): TimeItem => ({ id: `general:${due}`, lane: "general", kind: "general", title: "NIH’s general announcement for the R01", mark: "R01", href: "/x", due, start: null, short: false, sub: "Due", head: "Due", said: "" });
    for (const span of ["weeks", "months"] as const) {
      const days = Array.from({ length: 14 }, (_, i) => addDays(TODAY, 3 + i * 8));
      const l = layoutTime(days.map(mark), TODAY, span);
      const { placed, rows } = l.lanes.general;
      expect(placed).toHaveLength(14);
      for (const p of placed) {
        expect(p.from).toBe(p.to);
        expect(p.row).toBeLessThan(rows);
        // The words start at the mark, or end at it where the window ends.
        expect(p.label === p.from || Math.abs(p.label + MARK_SHARE - p.from) < 1e-9).toBe(true);
        expect(p.label).toBeGreaterThanOrEqual(0);
        expect(p.label + MARK_SHARE).toBeLessThanOrEqual(1.0001);
        for (const q of placed) if (p !== q && p.row === q.row) expect(p.label + MARK_SHARE <= q.label || q.label + MARK_SHARE <= p.label).toBe(true);
      }
      expect(l.later).toEqual([]);
    }
    // A year and a half away is in neither window, and is not counted as one to start later.
    const far = layoutTime([mark(addDays(TODAY, 540))], TODAY, "months");
    expect(far.lanes.general.placed).toEqual([]);
    expect(far.later).toEqual([]);
  });
});
