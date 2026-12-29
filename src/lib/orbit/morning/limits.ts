/**
 * Where a notice's campus process and dates leave a reminder. Pure. The page
 * and the save action both ask here, so what the page offers is what the
 * action accepts.
 */
import { internalRoutingDate, type RoutingRule } from "@/lib/funding-opportunities/receipt-cycles";
import { reminderCutoff, type ReminderCutoff } from "@/lib/orbit/morning/words";
import { campusBlock, type CampusBlock } from "@/lib/orbit/opportunity/campus";
import type { TodayFacts, TodayNotice } from "@/lib/orbit/today";

export type MorningLimits = {
  block: CampusBlock | null;
  /** The program closed the call or chose its team, by a recorded reply. A deadline that merely went by does not count, since the program can extend it. */
  gone: boolean;
  internal: string | null;
  routing: string | null;
  cutoff: ReminderCutoff | null;
};

export function morningLimits(entry: Omit<TodayNotice, "fresh">, opts: { routing: RoutingRule | null; today: string; calendar: TodayFacts["calendar"]; viewerId: string }): MorningLimits {
  const { notice: n, overlay, check, finding } = entry;
  const { today } = opts;
  const block = campusBlock({ overlay, check, finding, sponsor: { date: n.due, letter: n.loi != null && n.loi === n.due }, peopleAsked: false, viewerId: opts.viewerId, today, calendar: opts.calendar }).block;
  const gone = block?.step === "selected" || (block?.step === "passed" && check?.state === "passed");
  const internal = block?.internalDue ?? null;
  const routing = opts.routing && n.due && n.bucket === "open" ? internalRoutingDate(n.due, opts.routing) : null;
  return { block, gone, internal, routing, cutoff: reminderCutoff({ internal, routing, sponsor: n.due }, today) };
}
