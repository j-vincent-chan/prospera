/**
 * NIH's standard due dates, as far as the profile needs them. Pure.
 *
 * Source: NIH Standard Due Dates, https://grants.nih.gov/node/1091. The R01
 * and U01 row gives March 5, July 5 and November 5 for renewals. A date that
 * falls on a weekend or a federal holiday moves to the next working day, as
 * `nextR01Date` does for new applications.
 *
 * Only that row is here. Other award types follow other cycles, and the
 * profile gives no renewal date for them.
 */
import { addDays, isWorkingDay } from "@/lib/orbit/dates";

export const NIH_DUE_DATES_SOURCE = "https://grants.nih.gov/node/1091";

/** The days NIH takes R01 and U01 renewals each year, as month and day. */
export const RENEWAL_DATES = ["03-05", "07-05", "11-05"] as const;

/** Pure. A due date as NIH observes it: the day itself, or the next working day after a weekend or federal holiday. */
export function observedDueDate(iso: string): string {
  let day = iso;
  while (!isWorkingDay(day, "us_federal")) day = addDays(day, 1);
  return day;
}

/** Pure. The next day NIH takes R01 and U01 renewals, on or after `today`. */
export function nextRenewalDate(today: string): string {
  const year = Number(today.slice(0, 4));
  for (const y of [year, year + 1]) {
    for (const md of RENEWAL_DATES) {
      const day = observedDueDate(`${y}-${md}`);
      if (day >= today) return day;
    }
  }
  return observedDueDate(`${year + 1}-${RENEWAL_DATES[0]}`);
}
