import { describe, expect, it } from "vitest";
import { UCSF_HOLIDAYS, US_FEDERAL_HOLIDAYS, internalRoutingDate } from "@/lib/funding-opportunities/receipt-cycles";
import { addDays, calendarDaysBetween, countOf, isWorkingDay, shortDate, workingDayCounter, workingDaysBetween } from "@/lib/orbit/dates";

describe("working days", () => {
  it("counts today, and not the day something is due", () => {
    // Monday to the next Monday: five working days.
    expect(workingDaysBetween("2027-02-01", "2027-02-08", "none")).toBe(5);
    expect(workingDaysBetween("2027-02-01", "2027-02-02", "none")).toBe(1);
    expect(workingDaysBetween("2027-02-01", "2027-02-01", "none")).toBe(0);
    expect(workingDaysBetween("2027-02-08", "2027-02-01", "none")).toBe(0);
  });
  it("skips weekends", () => {
    expect(isWorkingDay("2027-02-06", "none")).toBe(false);
    expect(isWorkingDay("2027-02-07", "none")).toBe(false);
    // Saturday to Monday holds no working day.
    expect(workingDaysBetween("2027-02-06", "2027-02-08", "none")).toBe(0);
  });
  it("skips the holidays of the team's own calendar, from the lists routing already uses", () => {
    const holiday = UCSF_HOLIDAYS.find((d) => d.startsWith("2027-") && isWorkingDay(d, "none"))!;
    expect(holiday).toBeTruthy();
    expect(isWorkingDay(holiday, "ucsf")).toBe(false);
    const federalOnly = US_FEDERAL_HOLIDAYS.find((d) => !UCSF_HOLIDAYS.includes(d) && isWorkingDay(d, "none"));
    if (federalOnly) {
      expect(isWorkingDay(federalOnly, "us_federal")).toBe(false);
      expect(isWorkingDay(federalOnly, "ucsf")).toBe(true);
    }
    // The holiday itself is the one day the two calendars count differently.
    expect(workingDaysBetween(holiday, addDays(holiday, 1), "none")).toBe(1);
    expect(workingDaysBetween(holiday, addDays(holiday, 1), "ucsf")).toBe(0);
  });
  it("agrees with the internal routing date: the days it steps back are the days counted", () => {
    for (const calendar of ["ucsf", "us_federal", "none"] as const) {
      for (const due of ["2027-01-27", "2027-02-16", "2027-07-06", "2027-11-29"]) {
        for (const days of [1, 5, 15, 30]) {
          const start = internalRoutingDate(due, { days, dayType: "business", holidayCalendar: calendar });
          expect(workingDaysBetween(start, due, calendar)).toBe(days);
        }
      }
    }
  });
  it("gives the same answer through the table as the slow way", () => {
    for (const calendar of ["ucsf", "us_federal", "none"] as const) {
      const count = workingDayCounter("2026-12-21", calendar);
      for (const to of ["2026-12-01", "2026-12-21", "2026-12-22", "2027-01-05", "2027-01-27", "2027-12-21", "2029-06-30", "2031-01-01"]) {
        expect(count(to)).toBe(workingDaysBetween("2026-12-21", to, calendar));
      }
    }
  });
});

describe("words for dates and counts", () => {
  it("counts calendar days", () => {
    expect(calendarDaysBetween("2026-12-21", "2027-01-27")).toBe(37);
    expect(calendarDaysBetween("2027-01-27", "2026-12-21")).toBe(-37);
    expect(addDays("2026-12-21", 60)).toBe("2027-02-19");
  });
  it("names a date without its year unless it is far off", () => {
    expect(shortDate("2027-02-19")).toBe("Feb 19");
    expect(shortDate("2027-02-19", "2026-12-21")).toBe("Feb 19");
    expect(shortDate("2028-02-19", "2026-12-21")).toBe("Feb 19, 2028");
    expect(shortDate("2025-09-03", "2026-12-21")).toBe("Sep 3, 2025");
  });
  it("says one day and two days", () => {
    expect(countOf(1, "day")).toBe("1 day");
    expect(countOf(2, "day")).toBe("2 days");
    expect(countOf(1, "opportunity", "opportunities")).toBe("1 opportunity");
  });
});

describe("the holiday lists", () => {
  it("hold every year a twelve-month chart can reach, on weekdays, in order and once each", () => {
    for (const list of [UCSF_HOLIDAYS, US_FEDERAL_HOLIDAYS]) {
      expect(new Set(list).size).toBe(list.length);
      expect([...list].sort()).toEqual(list);
      for (const d of list) expect(isWorkingDay(d, "none"), d).toBe(true);
      expect(list.filter((d) => d.startsWith("2028-")).length).toBeGreaterThanOrEqual(10);
    }
    // New Year's Day 2028 is a Saturday: the federal holiday is the Friday before it.
    expect(isWorkingDay("2027-12-31", "us_federal")).toBe(false);
    expect(isWorkingDay("2028-02-21", "ucsf")).toBe(false);
  });
});
