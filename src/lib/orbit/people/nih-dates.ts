/**
 * NIH's standard due dates, as far as the profile needs them. Pure. This is
 * the one file that holds them.
 *
 * Source: NIH Standard Due Dates, https://grants.nih.gov/node/1091. The R01
 * and U01 row gives February 5, June 5 and October 5 for new applications,
 * and March 5, July 5 and November 5 for renewals. A date that falls on a
 * weekend or a federal holiday moves to the next working day.
 *
 * The same page gives the earliest a project can start for each cycle:
 *
 *   | Renewal due | Earliest start NIH gives             |
 *   |-------------|--------------------------------------|
 *   | March 5     | September or December, the same year |
 *   | July 5      | April, the next year                 |
 *   | November 5  | July, the next year                  |
 *
 * NIH names the month. A start is counted here from the first day of it.
 *
 * Only that row is here. Other award types follow other cycles, and the
 * profile gives no renewal date for them.
 */
import { addDays, isWorkingDay } from "@/lib/orbit/dates";

export const NIH_DUE_DATES_SOURCE = "https://grants.nih.gov/node/1091";

/** The days NIH takes new R01 and U01 applications each year, as month and day. */
export const NEW_DATES = ["02-05", "06-05", "10-05"] as const;

/** The days NIH takes R01 and U01 renewals each year, as month and day. */
export const RENEWAL_DATES = ["03-05", "07-05", "11-05"] as const;
export type RenewalDate = (typeof RENEWAL_DATES)[number];

/** The earliest months a renewal can start in, for each renewal date: the month, and how many years after the year it was due. */
export const EARLIEST_STARTS: Readonly<Record<RenewalDate, ReadonlyArray<{ month: number; yearsOn: number }>>> = {
  "03-05": [
    { month: 9, yearsOn: 0 },
    { month: 12, yearsOn: 0 },
  ],
  "07-05": [{ month: 4, yearsOn: 1 }],
  "11-05": [{ month: 7, yearsOn: 1 }],
};

const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

/** Pure. A due date as NIH observes it: the day itself, or the next working day after a weekend or federal holiday. */
export function observedDueDate(iso: string): string {
  let day = iso;
  while (!isWorkingDay(day, "us_federal")) day = addDays(day, 1);
  return day;
}

/** Pure. The first observed day among `dates`, on or after `today`, and the month and day it stands for. */
function nextOf<D extends string>(dates: readonly D[], today: string): { due: string; date: D; year: number } {
  const year = Number(today.slice(0, 4));
  for (const y of [year, year + 1]) {
    for (const md of dates) {
      const due = observedDueDate(`${y}-${md}`);
      if (due >= today) return { due, date: md, year: y };
    }
  }
  return { due: observedDueDate(`${year + 1}-${dates[0]}`), date: dates[0]!, year: year + 1 };
}

/** Pure. The next day NIH takes new R01 applications, on or after `today`. */
export const nextNewDate = (today: string): string => nextOf(NEW_DATES, today).due;

export type RenewalCycle = {
  /** The day the renewal is due, as NIH observes it. */
  due: string;
  /** The month the cycle is known by: "March". */
  month: string;
  /** The earliest days a renewal sent in for `due` can start, the first of each month NIH names, in order. */
  starts: string[];
};

/** Pure. The next R01 and U01 renewal date on or after `today`, with the earliest starts NIH gives for it. */
export function nextRenewal(today: string): RenewalCycle {
  const { due, date, year } = nextOf(RENEWAL_DATES, today);
  return {
    due,
    month: MONTH[Number(date.slice(0, 2)) - 1]!,
    starts: EARLIEST_STARTS[date].map((s) => `${year + s.yearsOn}-${String(s.month).padStart(2, "0")}-01`),
  };
}

/** Pure. The next day NIH takes R01 and U01 renewals, on or after `today`. */
export const nextRenewalDate = (today: string): string => nextRenewal(today).due;
