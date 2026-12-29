/**
 * The usual run-up: how many working days an application usually takes
 * (spec §2, decision 2). Pure.
 *
 * These are working assumptions, not measurements. They live in this one
 * file, and every screen that uses them says "usually". Nothing here is
 * stored, and nothing here changes how a match is assessed.
 *
 *   - 30 working days for an R01 or larger;
 *   - 15 for anything smaller;
 *   - 5 for a letter.
 */
import { addDays, isWorkingDay, type HolidayCalendar } from "@/lib/orbit/dates";

export const RUNUP_DAYS = { large: 30, small: 15, letter: 5 } as const;

export type RunupSize = keyof typeof RUNUP_DAYS;

/** Activity codes that are an R01 or larger: full research projects, program projects, centers and cooperative agreements. */
const LARGE_CODES = new Set(["R01", "R35", "R37", "RM1", "DP1", "DP2", "DP5", "R61"]);
const LARGE_FAMILIES = /^(P|U)[A-Z0-9]/;

/** Where no activity code says, an award ceiling at or above this is treated as R01-sized. */
export const LARGE_CEILING = 500_000;

/**
 * Pure. The size of the application a notice asks for. An activity code
 * decides where there is one; otherwise the award ceiling does; with neither
 * on file it is the smaller run-up, so nothing is called late on a guess.
 */
export function runupSizeOf(notice: { code: string | null; ceiling: number | null }): Exclude<RunupSize, "letter"> {
  const codes = (notice.code ?? "").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  if (codes.length) return codes.some((c) => LARGE_CODES.has(c) || LARGE_FAMILIES.test(c)) ? "large" : "small";
  return notice.ceiling != null && notice.ceiling >= LARGE_CEILING ? "large" : "small";
}

/** Pure. Working days to spare against the usual run-up; negative when short. */
export function slackOf(workingDaysLeft: number, size: RunupSize): number {
  return workingDaysLeft - RUNUP_DAYS[size];
}

/** Pure. "11 working days short of the usual 30" · "2 working days to spare" · "Exactly the usual 30 working days". */
export function slackLine(workingDaysLeft: number, size: RunupSize): string {
  const slack = slackOf(workingDaysLeft, size);
  const n = Math.abs(slack);
  const days = `${n} working ${n === 1 ? "day" : "days"}`;
  if (slack === 0) return `Exactly the usual ${RUNUP_DAYS[size]} working days`;
  return slack < 0 ? `${days} short of the usual ${RUNUP_DAYS[size]}` : `${days} to spare`;
}

/**
 * Pure. The last working day to start on and still have the usual run-up
 * before `due`. Counted the way the days left are counted: on that day there
 * are exactly the usual number left, and nothing to spare.
 */
export function startByOf(due: string, size: RunupSize, calendar: HolidayCalendar): string {
  let day = due.slice(0, 10);
  for (let left: number = RUNUP_DAYS[size]; left > 0; ) {
    day = addDays(day, -1);
    if (isWorkingDay(day, calendar)) left -= 1;
  }
  return day;
}
