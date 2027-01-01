/**
 * Where everything stands on the chart of a person's time and money. Pure,
 * and apart from `time.ts` because the browser draws the two windows with it
 * and should not have to load the rules with it.
 *
 * Every position is a share of the plot, from 0 to 1, so one layout serves
 * every width.
 */
import { addDays, calendarDaysBetween } from "@/lib/orbit/dates";

export const TIME_LANES = ["waiting", "found", "pursuing", "general", "funding"] as const;
export type TimeLane = (typeof TIME_LANES)[number];
export const LANE_WORD: Record<TimeLane, string> = { waiting: "Waiting on you", found: "Found for you", pursuing: "Pursuing", general: "NIH general dates", funding: "Your funding" };
export const LANE_NOTE: Record<TimeLane, string> = { waiting: "Sent by a person", found: "No one is told until you answer", pursuing: "You said yes", general: "Open to any field", funding: "NIH grants on record" };

export type TimeItem = {
  id: string;
  lane: TimeLane;
  /** `general`: a day NIH's general announcements are due (`general-time.ts`). A mark, not a bar. */
  kind: "opportunity" | "renewal" | "grant" | "shared" | "general";
  title: string;
  /** What stands beside a general date's mark: "R21 · R03". */
  mark?: string;
  href: string | null;
  /** The day it is due, or the day a grant ends. Null for a program with no end date on record. */
  due: string | null;
  /** The last day to start with the usual time. Null where that has passed, and for a grant. */
  start: string | null;
  /** Less time than usual is left, or the person's own grant ends within a year. */
  short: boolean;
  /** "Due Feb 16 · start by Jan 4". */
  sub: string;
  /** "Start by January 4". */
  head: string;
  /** "You have 33 working days, 3 more than it usually takes." */
  said: string;
};
export type TimeOpen = { today: string; items: TimeItem[]; undated: Array<{ id: string; lane: TimeLane; title: string; href: string; said: string }>; /** The weeks that can be marked away, by their Monday. Absent where that is not kept. */ weeks?: Array<{ on: string; away: boolean }> };
export type TimeFunding = { items: TimeItem[]; note: string | null };

export type TimeSpan = "weeks" | "months";
export const SPAN_WORD: Record<TimeSpan, string> = { weeks: "16 weeks", months: "12 months" };
const WEEKS = 16;
/** This month and the twelve after it, so that a year is always ahead. */
const MONTHS = 13;
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
/** The share of the plot kept for a bar's words, so that no two run over each other. */
export const LABEL_SHARE = 0.26;
/** The share kept for the award types beside a general date's mark. */
export const MARK_SHARE = 0.13;

export type Placed = { item: TimeItem; row: number; /** Where the bar starts and ends. */ from: number; to: number; /** False where it runs on past the window. */ ends: boolean; /** Where its words start. For a general date near the window's end, where they end: they stand before the mark. */ label: number };
export type TimeLayout = {
  columns: Array<{ label: string; x: number }>;
  today: number;
  /** Where the weeks away stand in the window. */
  away: Array<{ from: number; to: number }>;
  lanes: Record<TimeLane, { placed: Placed[]; rows: number }>;
  /** Those that start after the window. */
  later: TimeItem[];
};

function windowOf(span: TimeSpan, today: string): { from: string; to: string; columns: Array<{ label: string; on: string }> } {
  if (span === "weeks") {
    const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
    const columns = Array.from({ length: WEEKS }, (_, i) => { const on = addDays(monday, i * 7); return { on, label: i ? `${SHORT[Number(on.slice(5, 7)) - 1]} ${Number(on.slice(8, 10))}` : "This week" }; });
    return { from: monday, to: addDays(monday, WEEKS * 7), columns };
  }
  const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1];
  const first = (i: number) => `${y + Math.floor((m + i) / 12)}-${String(((m + i) % 12) + 1).padStart(2, "0")}-01`;
  const columns = Array.from({ length: MONTHS }, (_, i) => { const on = first(i); return { on, label: `${SHORT[(m + i) % 12]}${i === 0 || (m + i) % 12 === 0 ? ` ${on.slice(0, 4)}` : ""}` }; });
  return { from: first(0), to: first(MONTHS), columns };
}

/** Pure. */
export function layoutTime(items: readonly TimeItem[], today: string, span: TimeSpan, away: readonly string[] = []): TimeLayout {
  const w = windowOf(span, today);
  const days = calendarDaysBetween(w.from, w.to);
  const at = (iso: string) => Math.min(1, Math.max(0, calendarDaysBetween(w.from, iso) / days));
  const lanes = Object.fromEntries(TIME_LANES.map((l) => [l, { placed: [] as Placed[], rows: 0 }])) as TimeLayout["lanes"];
  const later: TimeItem[] = [];
  for (const lane of TIME_LANES) {
    const mine = items.filter((i) => i.lane === lane);
    const bars = mine.filter((i) => i.kind === "opportunity" || i.kind === "renewal").map((item) => ({ item, begins: item.start && item.start > today ? item.start : today }));
    /** How far along each row is taken. */
    const taken: number[] = [];
    for (const { item, begins } of bars.sort((a, b) => a.begins.localeCompare(b.begins) || a.item.due!.localeCompare(b.item.due!) || a.item.title.localeCompare(b.item.title))) {
      if (begins >= w.to) { later.push(item); continue; }
      const from = at(begins);
      const to = at(item.due!);
      const label = Math.min(from, 1 - LABEL_SHARE);
      let row = taken.findIndex((end) => end <= label);
      if (row < 0) row = taken.length;
      taken[row] = Math.max(to, label + LABEL_SHARE) + 0.008;
      lanes[lane].placed.push({ item, row, from, to, ends: item.due! < w.to, label });
    }
    // A general date is a day, not a stretch to write in: a mark where it falls, its award types beside it. One past the window is in the list and not drawn.
    for (const item of mine.filter((i) => i.kind === "general").sort((a, b) => a.due!.localeCompare(b.due!) || a.id.localeCompare(b.id))) {
      if (item.due! >= w.to) continue;
      const x = at(item.due!);
      // Near the window's end there is no room after the mark, so its words stand before it.
      const label = x > 1 - MARK_SHARE ? x - MARK_SHARE : x;
      let row = taken.findIndex((end) => end <= label);
      if (row < 0) row = taken.length;
      taken[row] = label + MARK_SHARE + 0.008;
      lanes[lane].placed.push({ item, row, from: x, to: x, ends: true, label });
    }
    let rows = taken.length;
    // A grant is running today, so it is always in the window. Each has a row to itself.
    for (const item of mine.filter((i) => i.kind === "grant" || i.kind === "shared")) lanes[lane].placed.push({ item, row: rows++, from: at(today), to: item.due ? at(item.due) : 1, ends: item.due != null && item.due < w.to, label: at(today) });
    lanes[lane].rows = rows;
  }
  return { columns: w.columns.map((c) => ({ label: c.label, x: at(c.on) })), today: at(today), away: away.filter((on) => on < w.to && addDays(on, 7) > w.from).map((on) => ({ from: at(on), to: at(addDays(on, 7)) })), lanes, later };
}

/** Pure. What the panel opens on: the one to start first. One with less time than usual comes before any other. */
export function firstToStart(items: readonly TimeItem[]): string | null {
  const order = items.filter((i) => i.kind === "opportunity" || i.kind === "renewal").sort((a, b) => (a.start ?? "").localeCompare(b.start ?? "") || a.due!.localeCompare(b.due!));
  return order[0]?.id ?? items[0]?.id ?? null;
}
