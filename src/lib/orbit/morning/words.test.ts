import { describe, expect, it } from "vitest";
import { deadlineReadBack, morningHeadline, reminderCutoff, reminderError, reminderScope } from "@/lib/orbit/morning/words";

const TODAY = "2026-12-21";
const cutoff = { date: "2027-01-08", whose: "internal deadline" } as const;

describe("reminders", () => {
  it("works to the internal deadline, then routing, then the sponsor's date, and to nothing where none is ahead", () => {
    const all = { internal: "2027-01-08", routing: "2027-01-22", sponsor: "2027-01-29" };
    expect(reminderCutoff(all, TODAY)).toEqual(cutoff);
    expect(reminderCutoff({ ...all, internal: null }, TODAY)?.whose).toBe("OSR routing date");
    expect(reminderCutoff({ ...all, internal: null, routing: "2026-12-18" }, TODAY)?.whose).toBe("sponsor’s date");
    expect(reminderCutoff({ internal: null, routing: null, sponsor: null }, TODAY)).toBeNull();
  });

  it("refuses a bad day with the reason", () => {
    const one = [{ title: "A", cutoff }];
    expect(reminderError(null, one, TODAY)).toContain("Choose the date");
    expect(reminderError("2026-02-31", one, TODAY)).toContain("Choose the date");
    expect(reminderError(TODAY, one, TODAY)).toBe("Choose a date after today (Dec 21).");
    expect(reminderError("2027-01-09", one, TODAY)).toBe("A reminder on Jan 9 would arrive after the internal deadline (Jan 8). Choose Jan 8 or earlier.");
    expect(reminderError("2027-01-08", one, TODAY)).toBeNull();
    expect(reminderError("2027-06-01", [{ title: "A", cutoff: null }], TODAY)).toBeNull();
    expect(reminderError("2026-12-22", [{ title: "A", cutoff: { date: TODAY, whose: "internal deadline" } }], TODAY)).toContain("no later reminder can be set");
  });

  it("holds several calls to the earliest cutoff among them, and names it", () => {
    const targets = [{ title: "Later", cutoff: { date: "2027-02-01", whose: "OSR routing date" as const } }, { title: "Sooner", cutoff }];
    expect(reminderError("2027-01-20", targets, TODAY)).toBe("Jan 20 is after the earliest cutoff among the selected calls: Sooner, internal deadline Jan 8. Choose Jan 8 or earlier.");
    expect(reminderError("2027-01-04", targets, TODAY)).toBeNull();
    expect(reminderError("2027-01-04", [], TODAY)).toBe("Select at least one call.");
  });

  it("states the scope before saving", () => {
    expect(reminderScope(["A", "B"], ["Malaria"], "2026-12-29", TODAY)).toBe("2 calls: sets Dec 29 as your reminder on A and B. Malaria will not change. Each call keeps its own note, actions and campus reply.");
  });
});

describe("the internal deadline, read back", () => {
  const base = { value: null, noSeparate: false, sponsor: "2027-01-29", routing: "2027-01-22", today: TODAY };
  it("has different words for unknown, none and a date", () => {
    expect(deadlineReadBack(base).text).toContain("Not reported yet");
    expect(deadlineReadBack({ ...base, noSeparate: true }).text).toContain("no separate internal deadline");
    expect(deadlineReadBack({ ...base, value: "2027-01-08" })).toEqual({ text: "Jan 8 is in 18 days. That is 21 days before the sponsor’s date (Jan 29) and 14 days before OSR routing (Jan 22).", check: false });
  });
  it("points at a day that needs checking", () => {
    expect(deadlineReadBack({ ...base, value: "2027-02-01" })).toMatchObject({ check: true, text: expect.stringContaining("after the sponsor’s date") });
    expect(deadlineReadBack({ ...base, value: TODAY })).toMatchObject({ check: true, text: expect.stringContaining("is today") });
  });
});

it("counts decisions in words", () => {
  expect([0, 1, 3].map(morningHeadline)).toEqual(["Nothing left for this morning.", "One decision for this morning.", "Three decisions for this morning."]);
});
