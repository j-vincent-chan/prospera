import { describe, expect, it } from "vitest";
import { FIXTURE_NOTICES, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureActivity, type FixtureDay } from "@/lib/orbit/fixtures/morning";
import { fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { buildActivity, type ActivityPage } from "@/lib/orbit/morning/activity";
import type { MorningAction, MorningFacts, MorningRecord } from "@/lib/orbit/morning/model";
import type { CampusCheck, CheckState } from "@/lib/orbit/opportunity/campus";
import type { TodayNotice } from "@/lib/orbit/today";
import type { SettledRecord } from "@/lib/orbit/today-settled";

/** Monday, December 21, 2026. Everyone and everything here is invented. */
const TODAY = FIXTURE_TODAY;
const NOW = `${TODAY}T18:00:00Z`;
const EARLIER = "2026-12-17T18:00:00Z";
const id = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const routing = { days: 5, dayType: "business", holidayCalendar: "ucsf" } as const;
const base = fixtureTodayFacts({ community: null, includeLeads: false });
const me = base.viewer.id;
const check = (state: CheckState, over: Partial<CampusCheck> = {}): CampusCheck => ({ state, reportedDue: null, note: null, updatedBy: me, updatedByName: null, updatedAt: NOW, ...over });
const record = (key: string, over: Partial<MorningRecord>): MorningRecord => ({ opportunityId: id(key), note: null, remindOn: null, remindSetOn: null, updatedAt: EARLIER, ...over });
const action = (n: string, key: string, over: Partial<MorningAction> = {}): MorningAction => ({ id: n, opportunityId: id(key), label: `Do ${n}`, doneAt: null, question: null, createdAt: EARLIER, updatedAt: EARLIER, ...over });
const line = (n: string, key: string | null, over: Partial<SettledRecord> = {}): SettledRecord => ({ id: n, rowId: `whom:${n}`, opportunityId: key && id(key), noticeTitle: "Kept title", line: `Line ${n}`, undo: null, settledAt: NOW, ...over });

function activity(over: { checks?: Record<string, CampusCheck>; records?: MorningRecord[]; actions?: MorningAction[]; settled?: SettledRecord[]; notices?: (all: Map<string, TodayNotice>) => void } = {}): ActivityPage {
  const notices = new Map<string, TodayNotice>(base.notices);
  for (const [nid, n] of Array.from(notices)) notices.set(nid, { ...n, check: null });
  for (const key of ["spatial", "therapy"]) notices.set(id(key), { ...notices.get(id(key))!, overlay: { internalDue: null, cap: 1, listUrl: null }, finding: null });
  for (const [key, c] of Object.entries(over.checks ?? {})) notices.set(id(key), { ...notices.get(id(key))!, check: c });
  over.notices?.(notices);
  const facts: MorningFacts = { today: { ...base, notices, settled: over.settled ?? [] }, routing, records: over.records ?? [], actions: over.actions ?? [] };
  return buildActivity(facts, null);
}
const texts = (p: ActivityPage) => p.history.map((l) => [l.kind, l.text]);

describe("open actions", () => {
  it("are grouped by notice, nearest date first, whatever order they were added in", () => {
    const p = activity({ actions: [action("a", "therapy"), action("b", "spatial"), action("c", "therapy")] });
    expect(p.open).toBe(3);
    const dates = p.groups.map((g) => p.notices[g.id]!.cutoff?.date ?? "");
    expect(dates).toEqual([...dates].sort());
    expect(p.groups.find((g) => g.id === id("therapy"))!.actions.map((a) => a.id)).toEqual(["a", "c"]);
  });
  it("keep one checked off today in its place, and count the ones done before", () => {
    const p = activity({ actions: [action("a", "spatial", { doneAt: NOW }), action("b", "spatial", { doneAt: EARLIER }), action("c", "therapy", { doneAt: EARLIER })] });
    expect(p.open).toBe(0);
    expect(p.groups).toMatchObject([{ id: id("spatial"), earlier: 1, actions: [{ id: "a", done: true }] }]);
  });
  it("carry where the call stands, its internal deadline and the person's reminder", () => {
    const p = activity({ checks: { spatial: check("known", { reportedDue: "2027-01-08" }) }, actions: [action("a", "spatial")], records: [record("spatial", { remindOn: "2026-12-29", remindSetOn: "2026-12-17" })] });
    expect(p.groups[0]!.meta).toMatch(/Open to UCSF teams · internal deadline Jan 8 · your reminder Dec 29$/);
  });
});

describe("reminders", () => {
  const on = (key: string, remindOn: string) => record(key, { remindOn, remindSetOn: "2026-12-17" });
  it("say which are due and which are ahead, soonest first", () => {
    expect(activity({ records: [on("spatial", "2026-12-29"), on("therapy", TODAY)] }).reminders.map((r) => [r.id, r.state, r.day])).toEqual([[id("therapy"), "due", "Dec 21"], [id("spatial"), "ahead", "Dec 29"]]);
  });
  it("say so when a deadline now comes first", () => {
    const [r] = activity({ checks: { spatial: check("known", { reportedDue: "2026-12-28" }) }, records: [on("spatial", "2026-12-29")] }).reminders;
    expect(r).toMatchObject({ state: "due", said: expect.stringContaining("Falls after the internal deadline (Dec 28)") });
  });
  it("do not promise a return on a notice the sponsor has closed", () => {
    const p = activity({ records: [on("spatial", "2026-12-29")], notices: (all) => all.set(id("spatial"), { ...all.get(id("spatial"))!, notice: { ...all.get(id("spatial"))!.notice, bucket: "closed" } }) });
    expect(p.reminders[0]).toMatchObject({ state: "off", said: expect.stringContaining("will not return") });
  });
});

describe("what left Today", () => {
  it("lists a call the person answered or kept something on, and not its reminder", () => {
    const p = activity({ checks: { spatial: check("selected"), therapy: check("passed", { updatedBy: "someone-else" }) }, records: [record("therapy", { note: "Mine", remindOn: "2026-12-29", remindSetOn: "2026-12-17" })] });
    expect(new Map(p.left.map((l) => [l.id, l.said]))).toEqual(
      new Map([
        [id("spatial"), "Team already selected. No new outreach."],
        [id("therapy"), "Closed to new teams, recorded by a teammate. No new outreach. Your Dec 29 reminder will not bring it back."],
      ]),
    );
    expect(p.reminders).toEqual([]);
  });
  it("leaves out a call only a teammate has touched", () => {
    const p = activity({ checks: { spatial: check("selected", { updatedBy: "someone-else" }) } });
    expect([p.left, p.history]).toEqual([[], []]);
  });
});

describe("what was recorded", () => {
  it("is labelled by kind and runs newest first across both sources", () => {
    const p = activity({
      records: [record("spatial", { note: "Called.", noteAt: "2026-12-18T18:00:00Z", remindOn: "2026-12-29", remindSetOn: "2026-12-17", updatedAt: "2026-12-18T18:00:00Z" })],
      actions: [action("a", "spatial", { createdAt: "2026-12-16T18:00:00Z" }), action("q", "spatial", { label: "Question for Theo Shah", question: { investigatorId: "p", text: "Free in January?", internalDue: null }, updatedAt: "2026-12-19T18:00:00Z" })],
      settled: [line("1", "therapy", { settledAt: NOW }), line("2", "spatial", { rowId: `campus:${id("spatial")}`, settledAt: "2026-12-20T18:00:00Z" })],
    });
    expect(texts(p)).toEqual([
      ["handled", "Line 1"],
      ["reply", "Line 2"],
      ["question", "Question for Theo Shah: “Free in January?”"],
      ["mine", "Note: “Called.”"],
      ["reminder", "Reminder set for Dec 29"],
      ["mine", "Action added: Do a"],
    ]);
    expect(p.history.map((l) => l.when)).toEqual(["Today", "Dec 20", "Dec 19", "Dec 18", "Dec 17", "Dec 16"]);
  });
  it("says a reply once when its line was kept, and still says one that has no line", () => {
    const kept = line("1", "spatial", { rowId: `campus:${id("spatial")}`, line: "Reply recorded: Waiting for the program.", settledAt: "2026-12-21T17:59:59.500Z" });
    expect(texts(activity({ checks: { spatial: check("asked") }, settled: [kept] }))).toEqual([["reply", "Reply recorded: Waiting for the program."]]);
    expect(texts(activity({ checks: { spatial: check("known", { reportedDue: "2027-01-08", updatedAt: "2026-10-02T18:00:00Z" }) } }))).toEqual([["reply", "Reply recorded: Open to UCSF teams. Internal deadline Jan 8."]]);
    expect(texts(activity({ checks: { spatial: check("selected") }, settled: [{ ...kept, settledAt: EARLIER }] })).map(([, t]) => t)).toEqual(["Reply recorded: Team already selected.", "Reply recorded: Waiting for the program."]);
  });
  it("keeps the words of a line whose notice is gone, with nothing to open", () => {
    const p = activity({ settled: [line("1", null), line("2", null, { noticeTitle: null })] });
    expect(p.history.map((l) => l.notice)).toEqual([{ id: null, title: "Kept title", href: null }, null]);
  });
  it("reaches back thirty days for settled lines, and offers Undo only where one is kept", () => {
    const undo = { do: "set_aside" as const, opportunityId: id("spatial"), people: ["p"] };
    const p = activity({ settled: [line("1", "spatial", { undo }), line("old", "spatial", { settledAt: "2026-11-01T18:00:00Z" }), line("2", "spatial")] });
    expect(p.history.map((l) => [l.key, l.undo])).toEqual([["settled:1", { line: "1", undo }], ["settled:2", null]]);
  });
  it("counts days in Pacific time", () => {
    expect(activity({ settled: [line("1", "spatial", { settledAt: "2026-12-21T05:00:00Z" })] }).history[0]!.when).toBe("Dec 20");
  });
});

it.each(["start", "worked", "returned", "clear"] as FixtureDay[])("every invented morning gives a page whose notices can all be opened: %s", (day) => {
  const p = buildActivity({ ...fixtureActivity(fixtureTodayFacts({ community: null, includeLeads: false, extras: true }), day), routing }, null);
  for (const nid of [...p.groups.map((g) => g.id), ...p.reminders.map((r) => r.id), ...p.left.map((l) => l.id), ...p.history.flatMap((l) => l.notice?.id ?? [])]) expect(p.notices[nid]).toBeDefined();
  expect(new Set(p.history.map((l) => l.key)).size).toBe(p.history.length);
});
