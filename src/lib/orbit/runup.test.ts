import { describe, expect, it } from "vitest";
import { RUNUP_DAYS, runupSizeOf, slackLine, slackOf } from "@/lib/orbit/runup";

describe("the usual run-up", () => {
  it("is 30 working days for an R01 or larger, 15 for smaller, 5 for a letter", () => {
    expect(RUNUP_DAYS).toEqual({ large: 30, small: 15, letter: 5 });
  });
  it("sizes a notice by its activity code where it has one", () => {
    for (const code of ["R01", "U01", "P50", "U24", "R35", "DP2", "r01", "UG3/UH3"]) expect(runupSizeOf({ code, ceiling: null })).toBe("large");
    for (const code of ["R21", "R03", "K01", "K99", "T32", "R43", "F31"]) expect(runupSizeOf({ code, ceiling: 2_000_000 })).toBe("small");
    expect(runupSizeOf({ code: "R61/R33", ceiling: null })).toBe("large");
  });
  it("falls back to the award ceiling, and to the smaller run-up when nothing is on file", () => {
    expect(runupSizeOf({ code: null, ceiling: 500_000 })).toBe("large");
    expect(runupSizeOf({ code: null, ceiling: 499_999 })).toBe("small");
    expect(runupSizeOf({ code: null, ceiling: null })).toBe("small");
    expect(runupSizeOf({ code: "Discovery award", ceiling: 250_000 })).toBe("small");
  });
  it("says how the working days left compare with it, and says usual", () => {
    expect(slackOf(22, "large")).toBe(-8);
    expect(slackLine(22, "large")).toBe("8 working days short of the usual 30");
    expect(slackLine(29, "large")).toBe("1 working day short of the usual 30");
    expect(slackLine(30, "large")).toBe("Exactly the usual 30 working days");
    expect(slackLine(17, "small")).toBe("2 working days to spare");
    expect(slackLine(6, "letter")).toBe("1 working day to spare");
  });
});
