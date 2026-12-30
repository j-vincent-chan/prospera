import { describe, expect, it } from "vitest";
import { FIXTURE_NOTICES, FIXTURE_TODAY as TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureMorning, type FixtureDay } from "@/lib/orbit/fixtures/morning";
import { fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { draftError, EMPTY_DRAFT, fieldsOf, isDirty, planOf, type MorningDraft } from "@/lib/orbit/morning/draft";
import { buildMorning } from "@/lib/orbit/morning/model";

const routing = { days: 5, dayType: "business", holidayCalendar: "ucsf" } as const;
const notice = (key: string, day: FixtureDay = "start") =>
  buildMorning({ ...fixtureMorning(fixtureTodayFacts({ community: null, includeLeads: false }), day), routing })
    .decisions.flatMap((d) => d.notices)
    .find((n) => n.id === FIXTURE_NOTICES.find((x) => x.key === key)!.id)!;
const draft = (over: Partial<MorningDraft>): MorningDraft => ({ ...EMPTY_DRAFT, ...over });

describe("what a save writes", () => {
  it.each([
    ["a note alone", { note: " Called. " }, { reply: null, record: { note: "Called." }, actions: [] }],
    ["an action alone, added or only typed", { added: [{ key: "k", label: "Call" }], add: "Write" }, { reply: null, record: null, actions: [{ do: "add", label: "Call", key: "k" }, { do: "add", label: "Write", key: null }] }],
    ["a reminder alone", { remindOn: "2026-12-29" }, { reply: null, record: { remindOn: "2026-12-29" }, actions: [] }],
    ["a reply with a date", { reply: "open", due: "2027-01-08" }, { reply: { do: "record", state: "known", reportedDue: "2027-01-08" }, record: null, actions: [] }],
    ["a reply with no date yet", { reply: "open" }, { reply: { do: "record", state: "open", reportedDue: null } }],
    ["no separate deadline, whatever was typed before", { reply: "open", due: "2027-01-08", noSeparate: true }, { reply: { do: "record", state: "none", reportedDue: null } }],
  ] as Array<[string, Partial<MorningDraft>, object]>)("%s", (_n, over, plan) => {
    const n = notice("therapy");
    expect(planOf(n, draft(over), TODAY)).toMatchObject(plan);
    expect(isDirty(n, draft(over), TODAY)).toBe(true);
    expect(draftError(n, draft(over), TODAY)).toBeNull();
  });

  it("writes nothing for a field put back as it was", () => {
    const n = notice("early", "worked");
    expect(isDirty(n, draft({ note: n.note!, edits: { [n.actions[0]!.id]: { label: n.actions[0]!.label, done: n.actions[0]!.done } } }), TODAY)).toBe(false);
    expect(isDirty(n, undefined, TODAY)).toBe(false);
  });

  it("clears the reminder with a reply that takes the call out of Today", () => {
    const plan = planOf(notice("therapy", "worked"), draft({ reply: "selected" }), TODAY);
    expect(plan.reply).toEqual({ do: "record", state: "selected", reportedDue: null });
    expect(plan.record).toEqual({ remindOn: null });
  });

  it("goes back to not checked by clearing the record", () => {
    expect(planOf(notice("therapy", "worked"), draft({ reply: "unchecked" }), TODAY).reply).toEqual({ do: "clear" });
  });

  it("takes away an action that was emptied, and leaves the others", () => {
    const n = notice("early", "worked");
    expect(planOf(n, draft({ edits: { [n.actions[0]!.id]: { label: "  " } } }), TODAY).actions).toEqual([{ do: "remove", id: n.actions[0]!.id }]);
  });

  it("follows the record for a field nobody touched", () => {
    const d = draft({ remindOn: "2026-12-29" });
    expect(fieldsOf({ ...notice("early"), note: "From another tab" }, d)).toMatchObject({ note: "From another tab", remindOn: "2026-12-29" });
  });
});

describe("what is refused, with the reason", () => {
  it.each([
    ["a deadline after the sponsor's date", { reply: "open", due: "2027-05-01" }, /comes before the sponsor’s date, Apr 14/],
    ["a deadline already behind us", { reply: "open", due: "2026-12-18" }, /has passed.*“Closed to new teams”/],
    ["a reminder today", { remindOn: TODAY }, /after today/],
    ["a reminder past the deadline being typed", { reply: "open", due: "2027-01-08", remindOn: "2027-01-11" }, /after the internal deadline \(Jan 8\)/],
    ["a reminder past OSR routing", { remindOn: "2027-04-13" }, /after the OSR routing date/],
  ] as Array<[string, Partial<MorningDraft>, RegExp]>)("%s", (_n, over, reason) => {
    expect(draftError(notice("therapy"), draft(over), TODAY)).toMatch(reason);
  });

  it("holds a reminder already set to a deadline given after it", () => {
    expect(draftError(notice("therapy", "worked"), draft({ reply: "open", due: "2026-12-28" }), TODAY)).toMatch(/after the internal deadline \(Dec 28\)/);
  });

  it("lets a due reminder stay while a note is saved", () => {
    expect(draftError(notice("spatial", "returned"), draft({ note: "Called again." }), TODAY)).toBeNull();
  });
});
