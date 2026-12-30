/**
 * The morning brief's words and date rules that the screen needs in the
 * browser as well as on the server. Pure: dates in, a sentence or a refusal
 * out. Kept apart from `model.ts` so the browser does not take the model.
 *
 * Four dates, never merged: the sponsor's, OSR routing (this office's own
 * day, from the team's routing rule), the internal deadline (only ever one
 * the campus program gave), and the person's own reminder.
 *
 * Nothing here says a message was sent or that anyone was told.
 */
import { calendarDaysBetween, countOf, shortDate } from "@/lib/orbit/dates";
import { isIsoDay } from "@/lib/orbit/opportunity/campus";
import { numberWord } from "@/lib/orbit/today-words";

/** Pure. "Three decisions for this morning." */
export function morningHeadline(left: number): string {
  if (left <= 0) return "Nothing left for this morning.";
  return left === 1 ? "One decision for this morning." : `${numberWord(left)} decisions for this morning.`;
}

/** Said wherever a reminder is set. */
export const REMINDER_IS_YOURS = "Personal to you. On that day the notice returns to Today. No meeting is created and no one is notified.";

/** The last day a reminder can fall on, and whose date that is. */
export type ReminderCutoff = { date: string; whose: "internal deadline" | "OSR routing date" | "sponsor’s date" };

/**
 * Pure. The earliest cutoff that still applies: the internal deadline where
 * the program gave one, otherwise OSR routing, otherwise the sponsor's date.
 * A date already behind us limits nothing. Null where nothing does.
 */
export function reminderCutoff(dates: { internal: string | null; routing: string | null; sponsor: string | null }, today: string): ReminderCutoff | null {
  const all: ReminderCutoff[] = [];
  if (dates.internal) all.push({ date: dates.internal, whose: "internal deadline" });
  if (dates.routing) all.push({ date: dates.routing, whose: "OSR routing date" });
  if (dates.sponsor) all.push({ date: dates.sponsor, whose: "sponsor’s date" });
  return all.find((c) => c.date >= today) ?? null;
}

export type ReminderTarget = { title: string; cutoff: ReminderCutoff | null };

/**
 * Pure. Why a reminder cannot be set on this day, or null when it can. For
 * several notices at once the earliest cutoff among them decides, and the
 * sentence names the notice it belongs to.
 */
export function reminderError(value: string | null, targets: readonly ReminderTarget[], today: string): string | null {
  if (!targets.length) return "Select at least one call.";
  if (!value || !isIsoDay(value)) return targets.length > 1 ? "Choose the date these calls should come back." : "Choose the date this notice should come back.";
  if (value <= today) return `Choose a date after today (${shortDate(today)}).`;
  let first: { title: string; cutoff: ReminderCutoff } | null = null;
  for (const t of targets) if (t.cutoff && (!first || t.cutoff.date < first.cutoff.date)) first = { title: t.title, cutoff: t.cutoff };
  if (!first || value <= first.cutoff.date) return null;
  const { date, whose } = first.cutoff;
  const last = shortDate(date, today);
  const advice = date > today ? ` Choose ${last} or earlier.` : " That is today, so no later reminder can be set.";
  return targets.length > 1 ? `${shortDate(value, today)} is after the earliest cutoff among the selected calls: ${first.title}, ${whose} ${last}.${advice}` : `A reminder on ${shortDate(value, today)} would arrive after the ${whose} (${last}).${advice}`;
}

/** Pure. What one reminder will be set on, and what it will leave alone. Shown before saving. */
export function reminderScope(selected: readonly string[], others: readonly string[], value: string | null, today: string): string {
  if (!selected.length) return "No calls selected yet.";
  const and = (list: readonly string[]) => (list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);
  const when = value && isIsoDay(value) ? shortDate(value, today) : "the date you choose";
  return `${countOf(selected.length, "call")}: sets ${when} as your reminder on ${and(selected)}.${others.length ? ` ${and(others)} will not change.` : ""} Each call keeps its own note, actions and campus reply.`;
}

/** Pure. The typed internal deadline, read back in plain words, with whatever should be checked. */
export function deadlineReadBack(input: { value: string | null; noSeparate: boolean; sponsor: string | null; routing: string | null; today: string }): { text: string; check: boolean } {
  const { value, noSeparate, sponsor, routing, today } = input;
  const due = sponsor ? ` The sponsor’s date is ${shortDate(sponsor, today)}.` : "";
  if (noSeparate) return { text: `Recorded as: no selection is planned, so there is no separate internal deadline.${due}`, check: false };
  if (!value || !isIsoDay(value)) return { text: "Leave this empty if the program has not given a date yet. It then reads “Not reported yet”, which is different from “no separate deadline”.", check: false };
  const day = shortDate(value, today);
  if (sponsor && value > sponsor) return { text: `${day} is after the sponsor’s date (${shortDate(sponsor, today)}). Check the date.`, check: true };
  const away = calendarDaysBetween(today, value);
  const first = away < 0 ? `${day} has already passed.` : away === 0 ? `${day} is today. Check the cutoff time.` : `${day} is in ${countOf(away, "day")}.`;
  const against = (iso: string, whose: string): string => {
    const n = calendarDaysBetween(value, iso);
    return n === 0 ? `the same day as ${whose}` : `${countOf(Math.abs(n), "day")} ${n > 0 ? "before" : "after"} ${whose} (${shortDate(iso, today)})`;
  };
  const rest = [sponsor ? against(sponsor, "the sponsor’s date") : null, routing ? against(routing, "OSR routing") : null].filter(Boolean);
  return { text: `${first}${rest.length ? ` That is ${rest.join(" and ")}.` : ""}`, check: away <= 0 };
}
