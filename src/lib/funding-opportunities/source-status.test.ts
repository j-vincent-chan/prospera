import { describe, expect, it } from "vitest";
import { isInactiveStatusWord, isSourceActive, listedOpen, noticeStanding, reasonWords, sourceStatusOf, standingOf } from "./source-status";

describe("source status: the sponsor's word", () => {
  it("reads Simpler's status words, and Prospera's own word for a record that is gone", () => {
    expect(sourceStatusOf({ status: "posted", forecasted: false })).toBe("open");
    expect(sourceStatusOf({ status: "forecasted", forecasted: true })).toBe("forecasted");
    expect(sourceStatusOf({ status: "closed" })).toBe("closed");
    expect(sourceStatusOf({ status: "archived" })).toBe("archived");
    expect(sourceStatusOf({ status: "removed" })).toBe("removed");
  });
  it("reads a row with no status word from its forecast flag", () => {
    expect(sourceStatusOf({ status: null, forecasted: true })).toBe("forecasted");
    expect(sourceStatusOf({ status: null, forecasted: false })).toBe("open");
  });
  it("says which statuses are current", () => {
    expect(isSourceActive({ status: "posted" })).toBe(true);
    expect(isSourceActive({ status: "forecasted" })).toBe(true);
    for (const s of ["closed", "archived", "removed"]) {
      expect(isSourceActive({ status: s })).toBe(false);
      expect(isInactiveStatusWord(s)).toBe(true);
    }
    expect(isInactiveStatusWord("posted")).toBe(false);
    expect(isInactiveStatusWord(null)).toBe(false);
  });
});

describe("standing: the source status and actionability, kept apart", () => {
  it("calls an open notice with a date ahead actionable", () => {
    expect(standingOf({ status: "posted", availability: "open", window_reason: "Dated posting" })).toEqual({ source: "open", actionability: "actionable", reason: null });
  });
  it("keeps a notice open at the source when its dates need checking, and says why", () => {
    expect(standingOf({ status: "posted", availability: "review", window_reason: "No future application cycle" })).toEqual({ source: "open", actionability: "verify", reason: "Every application date listed has passed" });
    expect(standingOf({ status: "posted", availability: "review", window_reason: "Verify distant deadline" }).reason).toBe("The deadline listed is more than ten years away");
  });
  it("keeps a notice open at the source when Prospera finds nothing to apply to, and says why", () => {
    expect(standingOf({ status: "posted", availability: "closed", window_reason: "Sponsor reports no upcoming dates and is awaiting a new publication" })).toEqual({ source: "open", actionability: "not_actionable", reason: "Sponsor reports no upcoming dates and is awaiting a new publication" });
    expect(standingOf({ status: "posted", availability: "closed", window_reason: "Expired" }).reason).toBe("The notice has expired");
  });
  it("lets the source close a notice whatever the stored dates say", () => {
    expect(standingOf({ status: "closed", availability: "closed", window_reason: "Closed by sponsor" })).toEqual({ source: "closed", actionability: "not_actionable", reason: "Closed on Simpler.Grants.gov" });
    expect(standingOf({ status: "archived", availability: "closed" }).reason).toBe("Archived on Simpler.Grants.gov");
    expect(standingOf({ status: "removed", availability: "closed" }).reason).toBe("No longer listed on Simpler.Grants.gov");
  });
  it("reads a forecast as a forecast", () => {
    expect(standingOf({ status: "forecasted", forecasted: true, availability: "forecasted", window_reason: "Forecast" })).toEqual({ source: "forecasted", actionability: "forecast", reason: null });
  });
  it("shows a reason a person wrote as it is, without its full stop", () => {
    expect(reasonWords("Treasury now links the 2026 series. Verify the previous number before using this listing.")).toBe("Treasury now links the 2026 series. Verify the previous number before using this listing");
    expect(reasonWords("  ")).toBe(null);
  });
});

describe("a catalog record's standing", () => {
  it("uses the record's own facts when it has them", () => {
    expect(noticeStanding({ bucket: "closed", source: "open", standing: "verify", reason: "No application date is on file" })).toEqual({ source: "open", actionability: "verify", reason: "No application date is on file" });
    expect(listedOpen({ bucket: "closed", source: "open", standing: "not_actionable", reason: null })).toBe(true);
  });
  it("falls back to the bucket for a record built without them", () => {
    expect(noticeStanding({ bucket: "open" }).actionability).toBe("actionable");
    expect(noticeStanding({ bucket: "forecasted" }).source).toBe("forecasted");
    expect(noticeStanding({ bucket: "closed" })).toEqual({ source: "closed", actionability: "not_actionable", reason: null });
    expect(listedOpen({ bucket: "closed" })).toBe(false);
  });
});
