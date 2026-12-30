/**
 * A person's own plans laid over their pages: weeks away, checks, and what
 * comes back. Every person and notice here is invented.
 */
import { describe, expect, it } from "vitest";
import { addDays, awayDaysBetween, isWorkingDay, workingDayCounter, workingDaysBetween } from "@/lib/orbit/dates";
import { fixtureGrants, fixtureInvestigatorFacts, fixtureNoticeDetail, fixturePlan, fixturePlanned, fixturePursuitFacts, fixtureSaved } from "@/lib/orbit/fixtures/investigator";
import { buildMePursuits } from "@/lib/orbit/investigator/me-pursuits";
import { backWindow, buildInvestigatorPage } from "@/lib/orbit/investigator/model";
import { buildMeOpportunities } from "@/lib/orbit/investigator/opportunities";
import { buildMeOpportunity } from "@/lib/orbit/investigator/opportunity";
import { calendarOf, dueBack, mondayOf, NO_PLAN, savedIds, weeksAhead, withBookmarks, withPlan, type MePlan, type NoticeNote } from "@/lib/orbit/investigator/plan";
import { buildMeFunding, buildMeTime } from "@/lib/orbit/investigator/time";
import { layoutTime } from "@/lib/orbit/investigator/time-layout";
import { buildMeToday } from "@/lib/orbit/investigator/today";
import { timingOf } from "@/lib/orbit/opportunity/model";
import { RUNUP_DAYS, startByOf } from "@/lib/orbit/runup";

const facts = () => fixtureInvestigatorFacts();
const today = facts().today;
const plan = (over: Partial<MePlan> = {}): MePlan => ({ state: "ready", away: [], notes: new Map(), ...over });
const note = (over: Partial<NoticeNote>): NoticeNote => ({ savedAt: null, checks: {}, back: null, ...over });
const AWAY = ["2027-01-04", "2027-01-11"];

describe("a week away", () => {
  const cal = calendarOf("ucsf", { away: AWAY });

  it("takes its working days out of every count, and no others", () => {
    expect(isWorkingDay("2027-01-06", cal)).toBe(false);
    expect(isWorkingDay("2027-01-20", cal)).toBe(true);
    expect(workingDaysBetween(today, "2027-02-16", cal)).toBe(workingDaysBetween(today, "2027-02-16", "ucsf") - 10);
    expect(awayDaysBetween(today, "2027-02-16", cal)).toBe(10);
    // A holiday inside a week away is left out once, not twice.
    const king = calendarOf("ucsf", { away: ["2027-01-18"] });
    expect(awayDaysBetween("2027-01-18", "2027-01-25", king)).toBe(workingDaysBetween("2027-01-18", "2027-01-25", "ucsf"));
    // The quick counter does not mix one person's weeks with another's, or with the team's.
    for (const c of ["ucsf", cal, king] as const) expect(workingDayCounter(today, c)("2027-02-16")).toBe(workingDaysBetween(today, "2027-02-16", c));
  });

  it("moves the day to start earlier, still leaving exactly the usual time", () => {
    for (const size of ["large", "small", "letter"] as const) {
      const start = startByOf("2027-01-20", size, cal);
      expect(start < startByOf("2027-01-20", size, "ucsf")).toBe(true);
      expect(workingDaysBetween(start, "2027-01-20", cal)).toBe(RUNUP_DAYS[size]);
    }
  });

  it("moves every start date on the chart the weeks stand before, the renewal's too, and says how many days are left out", async () => {
    const [before, after] = [plan(), plan({ away: ["2026-12-28", ...AWAY] })].map((p) => { const c = calendarOf("ucsf", p); const f = withPlan(facts(), p); return buildMeTime(f, buildMeToday(f, c), c, p); }) as [ReturnType<typeof buildMeTime>, ReturnType<typeof buildMeTime>];
    let moved = 0;
    for (const i of after.items) {
      const was = before.items.find((x) => x.id === i.id)!;
      expect(i.due).toBe(was.due);
      if (was.start && was.due! > "2027-01-18") { expect(i.start == null || i.start < was.start || was.start > "2027-01-17").toBe(true); moved += Number(i.start !== was.start); }
      if (i.due! > "2027-01-18") expect(i.said).toMatch(/working days you are away are left out\.$/);
    }
    expect(moved).toBeGreaterThan(0);
    const grants = await fixtureGrants();
    const renewal = (away: string[]) => buildMeFunding(grants, today, calendarOf("ucsf", { away })).items.find((i) => i.kind === "renewal")!;
    expect(renewal(AWAY).due).toBe(renewal([]).due);
    expect(renewal(AWAY).said).toContain("10 working days you are away are left out.");
    // Where they stand on the drawing.
    expect(layoutTime(after.items, today, "weeks", AWAY).away).toHaveLength(2);
    expect(layoutTime(after.items, today, "weeks").away).toEqual([]);
  });

  it("agrees between the opportunity's page, the list and Pursuits", () => {
    const f = withPlan(facts(), plan({ away: AWAY }));
    for (const r of buildMeOpportunities(f, cal).rows.filter((x) => x.days != null)) {
      const c = f.cards.find((x) => x.opportunityId === r.id)!;
      expect(r.days).toBe(timingOf(c.notice, c.limited?.internalDue ?? null, today, cal).working);
      const page = buildMeOpportunity({ facts: f, id: r.id, detail: fixtureNoticeDetail(r.id), calendar: cal, routing: null })!;
      if (!f.cards.find((x) => x.opportunityId === r.id)!.limited) expect(page.checks.find((k) => k.key === "time")!.text).toContain(`${r.days} working day`);
    }
  });

  it("can be marked for this week and the 25 after it, by Monday", () => {
    const weeks = weeksAhead(today);
    expect(weeks).toHaveLength(26);
    expect(weeks[0]).toBe(mondayOf(today));
    expect(mondayOf("2027-01-10")).toBe("2027-01-04");
  });
});

describe("what was put off until a day", () => {
  const putOff = (back: string | null) => {
    const f = facts();
    const c = f.cards.find((x) => !x.invitation)!;
    c.own = { answer: "not_now", reason: "PRIVATE", answeredAt: "2026-12-02T17:00:00Z" };
    return { f, id: c.opportunityId, p: plan({ notes: new Map([[c.opportunityId, note({ back })]]) }) };
  };

  it("is on Today again on that day and not before, and counts as something that needs them", () => {
    for (const [back, group] of [[addDays(today, 1), "answered"], [today, "back"], [addDays(today, -30), "back"], [null, "answered"]] as const) {
      const { f, id, p } = putOff(back);
      const page = buildMeToday(withPlan(f, p), "ucsf");
      expect(page.rows[group].map((r) => r.id), String(back)).toContain(id);
      expect(page.rows.back.length, String(back)).toBe(group === "back" ? 1 : 0);
    }
    const { f, id, p } = putOff(today);
    expect(buildMeToday(withPlan(f, p), "ucsf").rows.back[0]!.why).toBe("You asked for it back on Dec 21.");
    // And it is in the list and on the chart, once.
    expect(buildMeOpportunities(withPlan(f, p), "ucsf").rows.filter((r) => r.id === id)).toHaveLength(1);
    const g = withPlan(f, p);
    expect(buildMeTime(g, buildMeToday(g, "ucsf"), "ucsf", p).items.filter((i) => i.id === id)).toHaveLength(1);
  });

  it("does not come back once the answer is something else", () => {
    const { f, id, p } = putOff(today);
    f.cards.find((c) => c.opportunityId === id)!.own!.answer = "not_for_me";
    expect(buildMeToday(withPlan(f, p), "ucsf").rows.back).toEqual([]);
  });

  it("offers only days after today and before it is due", () => {
    const c = facts().cards[0]!;
    const at = (due: string | null, internalDue: string | null = null) => backWindow({ notice: { ...c.notice, due, bucket: "open" }, limited: internalDue ? { cap: 1, internalDue } : null }, today);
    expect(at("2027-02-16")).toEqual({ min: "2026-12-22", max: "2027-02-15" });
    expect(at("2027-02-16", "2027-01-08")).toEqual({ min: "2026-12-22", max: "2027-01-07" });
    expect(at(addDays(today, 1))).toBeNull();
    expect(at(null)!.min).toBe("2026-12-22");
  });

  it("says who will see the day before it is sent", () => {
    const cards = buildInvestigatorPage(withPlan(facts(), plan())).cards;
    for (const c of cards.filter((x) => x.plan!.offer)) expect(c.plan!.offer!.seen).toMatch(c.invited ? /will see this day with your answer\.$/ : /^Only you will see this day\.$/);
    expect(cards.some((c) => c.invited) && cards.some((c) => !c.invited)).toBe(true);
  });

  it("says under Pursuits when it comes back, and nothing where no day can be kept", () => {
    const f = fixturePursuitFacts();
    const later = (p: MePlan) => buildMePursuits(withPlan(f, p), "ucsf");
    expect(later(fixturePlan("1")).later.find((l) => l.id === "fixture-pursuit-later")!.back).toBe("It comes back to Today on Jan 20.");
    expect(later(NO_PLAN)).toMatchObject({ backs: false });
    expect(later(NO_PLAN).later.every((l) => l.back === null)).toBe(true);
  });
});

describe("answers to the checks", () => {
  const f = facts();
  const id = f.cards.find((c) => c.invitation)!.opportunityId;
  const page = (p: MePlan) => buildMeOpportunity({ facts: withPlan(f, p), id, detail: fixtureNoticeDetail(id), calendar: "ucsf", routing: null })!;

  it("settle a question with yes, and mark it to look at with no", () => {
    const base = page(plan());
    expect(base.checks.filter((c) => c.status === "yours").every((c) => c.ask && c.ask.mine === null)).toBe(true);
    expect(base.checks.filter((c) => c.status !== "yours").every((c) => !c.ask)).toBe(true);
    const yes = page(plan({ notes: new Map([[id, note({ checks: { room: "yes" } })]]) }));
    expect(yes.settled).toBe(base.settled + 1);
    const no = page(plan({ notes: new Map([[id, note({ checks: { room: "no" } })]]) }));
    expect(no.settled).toBe(base.settled);
    expect(no.checks.find((c) => c.key === "room")!.status).toBe("look");
  });

  it("do not stand for a different question when the notice changes", () => {
    const p = plan({ notes: new Map([[id, note({ checks: { "trial:required": "yes" } })]]) });
    const g = structuredClone(f);
    const c = g.cards.find((x) => x.opportunityId === id)!;
    const trial = (mode: "required" | "not_allowed") => { c.notice.trial = mode; return buildMeOpportunity({ facts: withPlan(g, p), id, detail: fixtureNoticeDetail(id), calendar: "ucsf", routing: null })!.checks.find((k) => k.key === "trial")!; };
    expect(trial("required").status).toBe("settled");
    expect(trial("not_allowed")).toMatchObject({ status: "yours", ask: { code: "trial:not_allowed", mine: null } });
  });
});

describe("without a plan", () => {
  it("every page is what it was, to the letter", () => {
    const f = facts();
    expect(withPlan(f, NO_PLAN)).toBe(f);
    expect(withPlan(f, { ...NO_PLAN, state: "unread" })).toBe(f);
    expect(JSON.stringify(buildInvestigatorPage(f))).not.toContain("plan");
    expect(calendarOf("ucsf", NO_PLAN)).toBe("ucsf");
    expect(buildMeTime(f, buildMeToday(f, "ucsf"), "ucsf", NO_PLAN)).not.toHaveProperty("weeks");
    expect(buildMeOpportunities(f, "ucsf")).toMatchObject({ saved: null, away: false });
  });

  it("what they bookmarked is laid over the plan from its own place, and nothing is offered where it could not be read", () => {
    const f = facts();
    const [a, b] = f.cards.map((c) => c.opportunityId) as [string, string];
    const p: MePlan = { state: "ready", away: [], notes: new Map([[a, note({ checks: { room: "yes" } })]]) };
    const marked = withBookmarks(p, new Map([[b, "2026-12-20T10:00:00Z"], [a, "2026-12-19T10:00:00Z"], ["elsewhere", "2026-12-18T10:00:00Z"]]));
    expect(savedIds(marked)).toEqual([b, a, "elsewhere"]);
    // Their answers to the checks stay as they were.
    expect(marked.notes.get(a)).toEqual({ savedAt: "2026-12-19T10:00:00Z", checks: { room: "yes" }, back: null });
    expect(withPlan(f, marked).cards.filter((c) => c.plan!.saved).map((c) => c.opportunityId).sort()).toEqual([a, b].sort());
    // Taken off: the plan no longer says so.
    expect(savedIds(withBookmarks(marked, new Map()))).toEqual([]);

    // A database without bookmarks: no button, no list, and the rest of the plan still there.
    const none = withBookmarks(p, null);
    expect([none.noBookmarks, savedIds(none), none.notes.get(a)!.checks]).toEqual([true, [], { room: "yes" }]);
    expect(withPlan(f, none).cards.every((c) => c.plan!.saved === null)).toBe(true);
    expect(buildMeOpportunities(withPlan(f, none), "ucsf").rows.every((r) => !("saved" in r))).toBe(true);
    // A plan that is not kept is left alone.
    expect(withBookmarks(NO_PLAN, new Map([[a, "2026-12-19T10:00:00Z"]]))).toBe(NO_PLAN);
  });

  it("what is saved is listed the latest first, also where nothing connects it with them", () => {
    const p = fixturePlan("1");
    const g = withPlan(fixturePlanned(facts(), p), p);
    const { saved } = buildMeOpportunities(g, "ucsf", fixtureSaved(p));
    expect(saved!.map((r) => Boolean(r.card))).toEqual([true, false]);
    expect(saved!.every((r) => r.saved)).toBe(true);
    expect(dueBack(p, today)).toHaveLength(1);
  });
});
