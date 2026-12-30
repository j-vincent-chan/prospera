/**
 * Days and working days, the way Orbit counts them. Pure.
 *
 * A working day is Monday to Friday and not a holiday. The holiday lists are
 * the ones the internal routing date already uses (`receipt-cycles.ts`), so
 * the two never disagree about a day. Which list applies is the team's own
 * routing setting.
 *
 * An investigator's own pages count with the same list and leave out the
 * weeks that person says they are away (`PersonCalendar`). No strategist's
 * page is given one.
 */
import { UCSF_HOLIDAYS, US_FEDERAL_HOLIDAYS } from "@/lib/funding-opportunities/receipt-cycles";
import type { HolidayCalendar as TeamCalendar } from "@/lib/team/types";

export type { TeamCalendar };
/** The team's holidays, and the weeks one person is away, each by its Monday. */
export type PersonCalendar = { holidays: TeamCalendar; away: readonly string[] };
export type HolidayCalendar = TeamCalendar | PersonCalendar;

const MS_DAY = 86_400_000;
const at = (iso: string): number => Date.parse(`${iso}T00:00:00Z`);

const HOLIDAYS: Record<TeamCalendar, ReadonlySet<string>> = {
  ucsf: new Set(UCSF_HOLIDAYS),
  us_federal: new Set(US_FEDERAL_HOLIDAYS),
  none: new Set(),
};

/** Pure. `iso` moved by a number of calendar days. */
export function addDays(iso: string, days: number): string {
  return new Date(at(iso) + days * MS_DAY).toISOString().slice(0, 10);
}

/** Pure. Calendar days from one date to another; negative when the second is earlier. */
export function calendarDaysBetween(fromIso: string, toIso: string): number {
  return Math.round((at(toIso) - at(fromIso)) / MS_DAY);
}

/** Pure. Whether a date is a working day on the given calendar. */
export function isWorkingDay(iso: string, calendar: HolidayCalendar): boolean {
  const weekday = new Date(at(iso)).getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  if (typeof calendar === "string") return !HOLIDAYS[calendar].has(iso);
  return !HOLIDAYS[calendar.holidays].has(iso) && !calendar.away.includes(addDays(iso, 1 - weekday));
}

/** Pure. The working days between two dates that are left out because the person is away. None on a team's own calendar. */
export function awayDaysBetween(fromIso: string, toIso: string, calendar: HolidayCalendar): number {
  return typeof calendar === "string" ? 0 : workingDaysBetween(fromIso, toIso, calendar.holidays) - workingDaysBetween(fromIso, toIso, calendar);
}

/**
 * Pure. The working days left before a date: every working day from `from`
 * up to, and not including, `to`. Today counts when it is a working day; the
 * day something is due does not, because the work has to be finished by then.
 * Zero when `to` is on or before `from`.
 */
export function workingDaysBetween(fromIso: string, toIso: string, calendar: HolidayCalendar): number {
  let n = 0;
  for (let t = at(fromIso), end = at(toIso); t < end; t += MS_DAY) {
    if (isWorkingDay(new Date(t).toISOString().slice(0, 10), calendar)) n += 1;
  }
  return n;
}

/** How far ahead the counter keeps its table. A date beyond it is counted the slow way. */
const COUNTER_SPAN = 1100;
const counters = new Map<string, Int32Array>();

/**
 * Pure. `workingDaysBetween` from one fixed day, for when thousands of dates
 * are counted against the same today: one table, then a lookup for each.
 */
export function workingDayCounter(fromIso: string, calendar: HolidayCalendar): (toIso: string) => number {
  const key = `${fromIso}:${typeof calendar === "string" ? calendar : JSON.stringify(calendar)}`;
  let table = counters.get(key);
  if (!table) {
    table = new Int32Array(COUNTER_SPAN + 1);
    for (let i = 0, t = at(fromIso); i < COUNTER_SPAN; i++, t += MS_DAY) {
      table[i + 1] = table[i]! + (isWorkingDay(new Date(t).toISOString().slice(0, 10), calendar) ? 1 : 0);
    }
    if (counters.size >= 8) counters.clear();
    counters.set(key, table);
  }
  const start = at(fromIso);
  const known = table;
  return (toIso) => {
    const days = Math.round((at(toIso.slice(0, 10)) - start) / MS_DAY);
    if (!(days > 0)) return 0;
    return days <= COUNTER_SPAN ? known[days]! : workingDaysBetween(fromIso, toIso.slice(0, 10), calendar);
  };
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Pure. "Jan 27". The year is added only when it differs from `today`'s and the date is more than eleven months away, where a bare month would mislead. */
export function shortDate(iso: string, today?: string): string {
  const base = `${MONTHS_SHORT[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
  if (!today) return base;
  const far = Math.abs(calendarDaysBetween(today, iso)) > 330;
  return far ? `${base}, ${iso.slice(0, 4)}` : base;
}

/** Pure. "1 day", "37 days". */
export const countOf = (n: number, one: string, many: string = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
