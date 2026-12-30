import { describe, expect, it } from "vitest";
import { FIXTURE_NOTICES, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { buildMorning, morningPlaceOf, morningRowId, type MorningAction, type MorningFacts, type MorningPage, type MorningRecord } from "@/lib/orbit/morning/model";
import type { CampusCheck, CheckState } from "@/lib/orbit/opportunity/campus";
import { buildToday, type TodayFacts, type TodayNotice } from "@/lib/orbit/today";

/** Monday, December 21, 2026. Everyone and everything here is invented. */
const TODAY = FIXTURE_TODAY;
const NOW = `${TODAY}T18:00:00Z`;
const EARLIER = "2026-12-17T18:00:00Z";
const id = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const CALLS = ["spatial", "therapy", "pilot"] as const;
const routing = { days: 5, dayType: "business", holidayCalendar: "ucsf" } as const;

const story = (): TodayFacts => fixtureTodayFacts({ community: null, includeLeads: false });
const me = story().viewer.id;
const check = (state: CheckState, over: Partial<CampusCheck> = {}): CampusCheck => ({ state, reportedDue: null, note: null, updatedBy: me, updatedByName: null, updatedAt: NOW, ...over });

/** The invented day with nobody waiting and three limited calls the program has not been asked about. */
function calls(checks: Partial<Record<string, CampusCheck>> = {}, over: Partial<TodayFacts> = {}): TodayFacts {
  const s = story();
  const notices = new Map<string, TodayNotice>(s.notices);
  for (const key of CALLS) notices.set(id(key), { ...notices.get(id(key))!, overlay: { internalDue: null, cap: 1, listUrl: null }, finding: null, fresh: false, check: checks[key] ?? null });
  const someone = s.pairs.find((p) => p.opportunityId === id("spatial"))!;
  const pairs = [...s.pairs.filter((p) => !CALLS.some((k) => id(k) === p.opportunityId)), ...CALLS.map((k) => ({ ...someone, opportunityId: id(k), state: "new" as const }))];
  return { ...s, notices, pairs, matches: [], ...over };
}
const record = (key: string, over: Partial<MorningRecord> = {}): MorningRecord => ({ opportunityId: id(key), note: null, remindOn: null, remindSetOn: null, updatedAt: EARLIER, ...over });
const action = (key: string, over: Partial<MorningAction> = {}): MorningAction => ({ id: `act-${key}`, opportunityId: id(key), label: "Check whether teams can apply.", doneAt: null, question: null, createdAt: EARLIER, updatedAt: EARLIER, ...over });
const brief = (today: TodayFacts, over: Partial<MorningFacts> = {}) => buildMorning({ today, routing, records: [], actions: [], ...over });
const order = (p: MorningPage) => p.decisions.map((d) => [d.id, d.notices.map((n) => n.id)]);
const notice = (p: MorningPage, key: string) => p.decisions.flatMap((d) => d.notices).find((n) => n.id === id(key));

describe("what the brief holds", () => {
  it("is the head of Today's own order, three decisions at most", () => {
    const p = brief(story());
    expect(p.headline).toBe("Three decisions for this morning.");
    expect(p.decisions.map((d) => d.id)).toEqual(buildToday(story()).rows.slice(0, 3).map((r) => r.id));
  });

  it("holds each notice once, with every row Today has on it", () => {
    const s = story();
    const first = s.matches.find((m) => m.state === "ready")!;
    const p = brief({ ...s, matches: [...s.matches, { ...first, recipientId: "second", name: "Another Person" }] });
    const ids = p.decisions.flatMap((d) => d.notices.map((n) => n.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(notice(p, FIXTURE_NOTICES.find((n) => n.id === first.opportunityId)!.key)!.rows.length).toBeGreaterThan(1);
  });

  it("asks about every limited call in one decision, where Today puts the first of them", () => {
    const facts = calls();
    const rows = buildToday(facts).rows;
    const p = brief(facts);
    expect(p.decisions.findIndex((d) => d.kind === "campus")).toBe(rows.findIndex((r) => r.kind === "campus"));
    expect(p.decisions.find((d) => d.kind === "campus")!.notices.map((n) => n.id)).toEqual(CALLS.map(id));
  });

  it("says nothing is left on an empty day", () => {
    const p = brief({ ...story(), matches: [], pairs: [] });
    expect(p.headline).toBe("Nothing left for this morning.");
    expect(p.decisions).toEqual([]);
  });
});

describe("check 1: saving with nothing else required", () => {
  const before = order(brief(calls()));
  it.each([
    ["a note alone", { records: [record("spatial", { note: "Called the office.", updatedAt: NOW })] }],
    ["actions alone", { actions: [action("spatial", { createdAt: NOW, updatedAt: NOW })] }],
    ["both", { records: [record("spatial", { note: "Called the office.", updatedAt: NOW })], actions: [action("spatial", { createdAt: NOW, updatedAt: NOW })] }],
  ])("%s counts as addressed today and moves nothing", (_, over) => {
    const p = brief(calls(), over);
    expect(order(p)).toEqual(before);
    expect(notice(p, "spatial")!.handled).toBe(true);
    expect(notice(p, "therapy")!.handled).toBe(false);
    expect(notice(p, "spatial")!.campus!.word).toBe("Not checked");
  });

  it("an old note is shown, and does not count as this morning's work", () => {
    const n = notice(brief(calls(), { records: [record("spatial", { note: "Last week." })] }), "spatial")!;
    expect([n.note, n.handled]).toEqual(["Last week.", false]);
  });
});

describe("check 2: each call keeps its own dates and tasks", () => {
  it("a deadline on one call changes that call only, and it keeps its place today", () => {
    const over = { actions: [action("therapy")] };
    const before = brief(calls(), over);
    const p = brief(calls({ spatial: check("known", { reportedDue: "2027-01-08" }) }), over);
    expect(order(p)).toEqual(order(before));
    expect(notice(p, "spatial")!.dates.internal).toMatchObject({ state: "date", iso: "2027-01-08", word: "Jan 8", sub: "Given by the program" });
    for (const key of ["therapy", "pilot"]) expect(notice(p, key)).toEqual(notice(before, key));
  });

  it("has a different wording for not reported, a date, and no separate deadline", () => {
    const p = brief(calls({ spatial: check("open"), therapy: check("none"), pilot: check("known", { reportedDue: "2027-01-08" }) }));
    expect(CALLS.map((k) => notice(p, k)!.dates.internal!.word)).toEqual(["Not reported yet", "None separate", "Jan 8"]);
  });

  it("keeps the four dates apart, and gives an ordinary notice no internal deadline", () => {
    const n = notice(brief(calls(), { records: [record("spatial", { remindOn: "2026-12-29", remindSetOn: TODAY, updatedAt: NOW })] }), "spatial")!;
    expect(n.dates.sponsor.iso).toBe("2027-03-30");
    expect(n.dates.routing.iso! < n.dates.sponsor.iso!).toBe(true);
    expect(n.dates.reminder).toMatchObject({ iso: "2026-12-29", state: "ahead" });
    expect(n.cutoff).toEqual({ date: n.dates.routing.iso, whose: "OSR routing date" });
    const plain = brief(story()).decisions.flatMap((d) => d.notices).find((x) => !x.limited)!;
    expect(plain.dates.internal).toBeNull();
  });

  it("lets a published date win over the team's", () => {
    const facts = calls({ spatial: check("known", { reportedDue: "2027-01-08" }) });
    const notices = new Map(facts.notices);
    notices.set(id("spatial"), { ...notices.get(id("spatial"))!, overlay: { internalDue: "2027-01-06", cap: 1, listUrl: null } });
    const p = brief({ ...facts, notices }, { records: [record("spatial", { remindOn: TODAY, remindSetOn: "2026-12-17" })] });
    expect(notice(p, "spatial")!.dates.internal).toMatchObject({ iso: "2027-01-06", sub: "From the published campus record" });
  });
});

describe("check 3: outreach waits for the program", () => {
  const review = (c: CampusCheck | undefined) => {
    // A due reminder keeps the call in the brief whatever its record says.
    const p = brief(calls({ spatial: c }), { records: [record("spatial", { remindOn: TODAY, remindSetOn: "2026-12-17" })] });
    return notice(p, "spatial")!;
  };

  it("is held before the program is asked, while it is waiting, and after the deadline", () => {
    expect(review(undefined).review).toMatchObject({ allowed: false, hold: expect.stringContaining("has not been asked") });
    expect(review(check("asked", { updatedAt: EARLIER })).review).toMatchObject({ allowed: false, hold: expect.stringContaining("Still waiting") });
    expect(review(check("known", { reportedDue: "2026-12-18", updatedAt: EARLIER })).review).toMatchObject({ allowed: false, hold: "The internal deadline passed on Dec 18." });
  });

  it("is available once the call is open, and flags a missing or same-day deadline without blocking it", () => {
    const open = review(check("open"));
    expect(open.main).toEqual({ do: "review", label: "Review potential teams" });
    expect(open.review).toMatchObject({ allowed: true, hold: null, flags: [expect.stringContaining("No internal deadline reported yet")] });
    expect(review(check("known", { reportedDue: TODAY })).review).toMatchObject({ allowed: true, flags: [expect.stringContaining("is today")] });
    expect(review(check("known", { reportedDue: "2027-01-08" })).review.flags).toEqual([]);
  });

  it.each(["selected", "passed"] as const)("%s: leaves on the day after, and offers only a correction until then", (state) => {
    const n = notice(brief(calls({ spatial: check(state) })), "spatial")!;
    expect(n.left).toContain("Left Today");
    expect(n.main).toEqual({ do: "reply", label: "Correct this reply" });
    expect(n.review.allowed).toBe(false);
    expect(notice(brief(calls({ spatial: check(state, { updatedAt: EARLIER }) })), "spatial")).toBeUndefined();
  });

  it("does not offer a first message or a nudge on a call that is still waiting", () => {
    const s = calls({ spatial: check("asked", { updatedAt: EARLIER }) });
    const ready = story().matches.find((m) => m.state === "ready")!;
    const p = brief({ ...s, matches: [{ ...ready, opportunityId: id("spatial"), title: "Spatial" }] });
    expect(notice(p, "spatial")!.main).toEqual({ do: "reply", label: "Update the reply" });
  });
});

describe("check 4: reminders, and what is finished", () => {
  const ahead = (setOn: string) => ({ records: [record("spatial", { remindOn: "2026-12-29", remindSetOn: setOn, updatedAt: `${setOn}T18:00:00Z` })] });

  it("stays, marked as scheduled, on the day the reminder is set, and is out from the next day", () => {
    const n = notice(brief(calls(), ahead(TODAY)), "spatial")!;
    expect([n.handled, n.main.do]).toEqual([true, "remind"]);
    const later = brief(calls(), ahead("2026-12-18"));
    expect(notice(later, "spatial")).toBeUndefined();
    expect(later.returns).toEqual([expect.objectContaining({ tag: "not_yet", id: id("spatial") })]);
  });

  it("comes back first when it is due, with its open actions, and does not claim a reply", () => {
    const facts = calls({ pilot: check("asked", { updatedAt: EARLIER }) });
    const p = brief(facts, { records: [record("pilot", { remindOn: TODAY, remindSetOn: "2026-12-17" })], actions: [action("pilot"), action("pilot", { id: "done", doneAt: EARLIER })] });
    expect(p.decisions[0]).toMatchObject({ kind: "campus", over: "Follow-up due" });
    expect(p.decisions[0]!.notices.map((n) => n.id)).toEqual([id("pilot"), id("spatial"), id("therapy")]);
    expect(notice(p, "pilot")!.back).toBe("Back in Today because your reminder for Dec 21 is due. The record still reads “Waiting for the program”. Nothing here means the program has replied. 1 action still open.");
    expect(p.returns[0]).toMatchObject({ tag: "returned" });
    expect(p.openActions).toBe(1);
  });

  it("does not bring back a call whose team is selected, and says why", () => {
    const p = brief(calls({ spatial: check("selected", { updatedAt: EARLIER, updatedBy: "a-teammate" }) }), { records: [record("spatial", { remindOn: TODAY, remindSetOn: "2026-12-17" })] });
    expect(notice(p, "spatial")).toBeUndefined();
    expect(p.returns).toEqual([expect.objectContaining({ tag: "not_returned", why: expect.stringContaining("Team already selected") })]);
  });

  it("brings a scheduled notice back early when someone on it answers", () => {
    const s = story();
    const reply = s.matches.find((m) => m.state === "replied_interested")!;
    const key = FIXTURE_NOTICES.find((n) => n.id === reply.opportunityId)!.key;
    const only = (repliedAt: string) => brief({ ...s, matches: [{ ...reply, repliedAt }], pairs: [] }, { records: [record(key, { remindOn: "2027-01-04", remindSetOn: "2026-12-17" })] });
    expect(notice(only("2026-12-19T18:00:00Z"), key)).toBeDefined();
    expect(notice(only("2026-12-16T18:00:00Z"), key)).toBeUndefined();
  });

  it("keeps a decision settled from the brief in its place until tomorrow, and does not refill it", () => {
    const s = story();
    const [first, second, third] = brief(s).decisions.map((d) => d.id);
    const line = { id: "line", rowId: morningRowId(1, second!), opportunityId: null, noticeTitle: null, line: "Marked as developing.", undo: null, settledAt: NOW };
    const matches = s.matches.filter((m) => !second!.endsWith(m.recipientId));
    const p = brief({ ...s, matches, settled: [line] });
    expect(p.decisions.map((d) => d.id)).toEqual([first, line.rowId, third]);
    expect(p.headline).toBe("Two decisions for this morning.");
    const next = brief({ ...s, matches, settled: [{ ...line, settledAt: EARLIER }] });
    expect(next.decisions.every((d) => !d.settled)).toBe(true);
    expect([morningPlaceOf(line.rowId), morningPlaceOf(second!)]).toEqual([{ place: 1, rowId: second }, null]);
  });

  it("does not wait for a reminder that a newly given deadline has overtaken", () => {
    const set = { records: [record("spatial", { remindOn: "2027-01-11", remindSetOn: "2026-12-17" })] };
    const given = (reportedDue: string) => brief(calls({ spatial: check("known", { reportedDue, updatedAt: EARLIER, updatedBy: "a-teammate" }) }), set);
    const p = given("2027-01-05");
    expect(notice(p, "spatial")).toMatchObject({ handled: false, back: "Your reminder for Jan 11 falls after the internal deadline (Jan 5), so this did not wait for it. Choose an earlier day or clear it." });
    expect(p.returns).toEqual([expect.objectContaining({ tag: "returned" })]);
    expect(notice(given("2027-01-12"), "spatial")).toBeUndefined();
  });

  it("counts a day in Pacific time: yesterday evening is not today", () => {
    const evening = { records: [record("spatial", { note: "Late.", updatedAt: `${TODAY}T02:00:00Z` })] };
    expect(notice(brief(calls(), evening), "spatial")!.handled).toBe(false);
  });

  it("flags a saved question when the internal deadline has changed since", () => {
    const question = (internalDue: string | null) => notice(brief(calls({ spatial: check("known", { reportedDue: "2027-01-08" }) }), { actions: [action("spatial", { question: { investigatorId: "p", text: "Is a team forming?", internalDue } })] }), "spatial")!.actions[0]!.stale;
    expect(question("2027-01-08")).toBeNull();
    expect(question(null)).toContain("it was not reported");
  });
});

it("never says anything was sent", () => {
  const texts = [brief(story()), brief(calls({ spatial: check("open"), therapy: check("selected") }), { records: [record("pilot", { remindOn: TODAY, remindSetOn: "2026-12-17" })] })].flatMap((p) => p.decisions.flatMap((d) => d.notices.flatMap((n) => [n.back, n.left, n.review.hold, ...n.review.flags])));
  for (const t of texts) expect(t ?? "").not.toMatch(/\bsent\b|notified/i);
});
