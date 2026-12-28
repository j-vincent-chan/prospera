import { describe, expect, it } from "vitest";
import { isWorkingDay } from "@/lib/orbit/dates";
import { NIH_DUE_DATES_SOURCE, nextRenewalDate, observedDueDate, RENEWAL_DATES } from "@/lib/orbit/people/nih-dates";

describe("NIH's renewal dates for an R01 or U01", () => {
  it("are March 5, July 5 and November 5, from NIH's standard due dates", () => {
    expect(RENEWAL_DATES).toEqual(["03-05", "07-05", "11-05"]);
    expect(NIH_DUE_DATES_SOURCE).toBe("https://grants.nih.gov/node/1091");
  });

  it("gives the next one on or after today", () => {
    expect(nextRenewalDate("2026-12-21")).toBe("2027-03-05");
    expect(nextRenewalDate("2027-03-05")).toBe("2027-03-05");
    expect(nextRenewalDate("2027-03-06")).toBe("2027-07-06");
    expect(nextRenewalDate("2027-07-07")).toBe("2027-11-05");
    // After the last date of a year, the first of the next.
    expect(nextRenewalDate("2027-11-06")).toBe("2028-03-06");
  });

  it("moves a date that falls on a weekend to the next working day", () => {
    // March 5, 2028 is a Sunday. November 5, 2028 is a Sunday.
    expect(observedDueDate("2028-03-05")).toBe("2028-03-06");
    expect(observedDueDate("2028-11-05")).toBe("2028-11-06");
    // July 5, 2026 is a Sunday.
    expect(nextRenewalDate("2026-07-01")).toBe("2026-07-06");
  });

  it("moves a date that falls on a federal holiday to the next working day", () => {
    // July 5, 2027 is the Monday on which Independence Day (a Sunday) is observed.
    expect(isWorkingDay("2027-07-05", "us_federal")).toBe(false);
    expect(observedDueDate("2027-07-05")).toBe("2027-07-06");
    // A date that is itself a working day stays.
    expect(observedDueDate("2027-03-05")).toBe("2027-03-05");
  });

  it("always lands on a federal working day", () => {
    for (let y = 2026; y <= 2032; y++) for (const md of RENEWAL_DATES) expect(isWorkingDay(observedDueDate(`${y}-${md}`), "us_federal")).toBe(true);
  });
});
