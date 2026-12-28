import { describe, expect, it } from "vitest";
import { isWorkingDay } from "@/lib/orbit/dates";
import { EARLIEST_STARTS, NEW_DATES, NIH_DUE_DATES_SOURCE, nextNewDate, nextRenewal, nextRenewalDate, observedDueDate, RENEWAL_DATES } from "@/lib/orbit/people/nih-dates";
import { nextR01Date } from "@/lib/orbit/people/research";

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

describe("NIH's dates for a new R01", () => {
  it("are February 5, June 5 and October 5, and the one function the rest of the app asks", () => {
    expect(NEW_DATES).toEqual(["02-05", "06-05", "10-05"]);
    for (const today of ["2026-12-18", "2027-02-05", "2027-02-06", "2027-10-06"]) expect(nextR01Date(today)).toBe(nextNewDate(today));
  });

  it("move off a weekend and off a federal holiday", () => {
    // June 5, 2027 and February 5, 2028 are Saturdays.
    expect(nextNewDate("2027-02-06")).toBe("2027-06-07");
    expect(nextNewDate("2027-10-06")).toBe("2028-02-07");
    for (let y = 2026; y <= 2032; y++) for (const md of NEW_DATES) expect(isWorkingDay(observedDueDate(`${y}-${md}`), "us_federal")).toBe(true);
  });
});

describe("the earliest start NIH gives a renewal", () => {
  it("is September or December of the same year for March, April of the next for July, and July of the next for November", () => {
    expect(EARLIEST_STARTS).toEqual({ "03-05": [{ month: 9, yearsOn: 0 }, { month: 12, yearsOn: 0 }], "07-05": [{ month: 4, yearsOn: 1 }], "11-05": [{ month: 7, yearsOn: 1 }] });
    expect(nextRenewal("2026-12-21")).toEqual({ due: "2027-03-05", month: "March", starts: ["2027-09-01", "2027-12-01"] });
    expect(nextRenewal("2027-03-06")).toEqual({ due: "2027-07-06", month: "July", starts: ["2028-04-01"] });
    expect(nextRenewal("2027-07-07")).toEqual({ due: "2027-11-05", month: "November", starts: ["2028-07-01"] });
  });

  it("keeps the cycle's own month and starts when the due date moves off a weekend or holiday", () => {
    // March 5, 2028 is a Sunday: due on the 6th, still the March cycle.
    expect(nextRenewal("2027-11-06")).toEqual({ due: "2028-03-06", month: "March", starts: ["2028-09-01", "2028-12-01"] });
    // July 5, 2027 is the day Independence Day is observed: due on the 6th, and the 6th itself still counts.
    expect(nextRenewal("2027-07-06")).toEqual({ due: "2027-07-06", month: "July", starts: ["2028-04-01"] });
  });

  it("agrees with the date alone", () => {
    for (const today of ["2026-07-01", "2026-12-21", "2027-03-05", "2027-03-06", "2027-11-06"]) expect(nextRenewal(today).due).toBe(nextRenewalDate(today));
  });
});
