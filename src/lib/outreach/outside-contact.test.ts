import { describe, expect, it } from "vitest";
import { OUTSIDE_WAY_LABEL, OUTSIDE_WAYS, outsideMoment, outsideNoteBody, outsideNoteText, outsidePayload, outsideThreadWords } from "@/lib/outreach/outside-contact";

describe("a contact made outside Prospera, in words", () => {
  it("offers three ways, each with a label", () => {
    expect(OUTSIDE_WAYS.map((w) => OUTSIDE_WAY_LABEL[w])).toEqual(["By email", "By phone or in person", "Another way"]);
  });
  it("writes the note for the notice's activity, with the strategist's own words after it", () => {
    expect(outsideNoteText("Maya Chen", "email", " Sent the notice Tuesday. ")).toBe("contacted Maya Chen outside Prospera, by email — Sent the notice Tuesday.");
    expect(outsideNoteText("Maya Chen", "conversation", null)).toBe("contacted Maya Chen outside Prospera, by phone or in person");
    expect(outsideNoteText("Maya Chen", "other", "  ")).toBe("contacted Maya Chen outside Prospera");
  });
  it("reads the strategist's own words back out, and nothing where they wrote none", () => {
    expect(outsideNoteBody(outsideNoteText("Maya Chen", "email", "Sent the notice — twice."))).toBe("Sent the notice — twice.");
    expect(outsideNoteBody(outsideNoteText("Maya Chen", "email", null))).toBeNull();
  });
  it("says it in the thread without repeating who", () => {
    expect(outsideThreadWords("email")).toBe("contacted them outside Prospera, by email");
    expect(outsideThreadWords("other")).toBe("contacted them outside Prospera");
  });
  it("knows its own note from any other", () => {
    expect(outsidePayload({ investigator_id: "p", outside: true, how: "conversation", on: "2026-12-14" })).toEqual({ outside: true, how: "conversation", on: "2026-12-14" });
    expect(outsidePayload({ investigator_id: "p", call: true })).toBeNull();
    expect(outsidePayload({ outside: "true" })).toBeNull();
    expect(outsidePayload(null)).toBeNull();
    // A way or a day it cannot read does not hide the note.
    expect(outsidePayload({ outside: true, how: "fax", on: "Tuesday" })).toEqual({ outside: true, how: "other", on: "" });
  });
  it("keeps now for a contact made today, and midday Pacific for an earlier day", () => {
    const now = new Date("2026-12-21T18:30:00.000Z");
    expect(outsideMoment("2026-12-21", "2026-12-21", now)).toBe("2026-12-21T18:30:00.000Z");
    expect(outsideMoment("2026-12-14", "2026-12-21", now)).toBe("2026-12-14T20:00:00.000Z");
  });
});
