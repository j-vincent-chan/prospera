"use client";

import { button, primary } from "@/components/orbit/opportunity/styles";
import { addDays, isWorkingDay, type HolidayCalendar } from "@/lib/orbit/dates";
import { cn } from "@/lib/utils/cn";

/** Small pieces the morning's editor, its reminder for several calls and its review share. */

export const fieldLabel = "mb-1.5 block text-[14px] font-semibold text-orbit-ink";
export const optional = "pl-1 text-[13px] font-normal text-orbit-muted";
export const hint = "mt-2 max-w-[70ch] text-[13px] leading-[1.5] text-orbit-muted";
export const warnBox = "rounded-[8px] border border-orbit-amber/50 px-3.5 py-2.5 text-[15px] text-orbit-amber";
export const plainBox = "rounded-[8px] border border-orbit-line px-3.5 py-2.5 text-[15px] text-orbit-text";
/** A checkbox or radio with its words: the whole line is the target. */
export const tick = "flex min-h-[44px] cursor-pointer items-center gap-3 text-[15px] text-orbit-ink";
export const box = "size-[18px] flex-none accent-orbit-mint";
export const link = "inline-flex min-h-[44px] items-center text-left text-[14px] font-[580] text-orbit-blue underline decoration-orbit-line underline-offset-[6px] hover:text-orbit-blue hover:decoration-orbit-blue disabled:cursor-not-allowed disabled:opacity-45";

/** "Tue, Dec 29". */
export const weekday = (iso: string): string => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

/** The next working day, and the one a week from today, where they are not past the last day a reminder can fall on. */
function quickDays(today: string, last: string | null, calendar: HolidayCalendar): string[] {
  const from = (iso: string) => {
    let d = iso;
    for (let i = 0; i < 14 && !isWorkingDay(d, calendar); i++) d = addDays(d, 1);
    return d;
  };
  return Array.from(new Set([from(addDays(today, 1)), from(addDays(today, 7))])).filter((d) => !last || d <= last);
}

export function QuickDays({ today, last, calendar, value, onPick }: { today: string; last: string | null; calendar: HolidayCalendar; value: string; onPick: (iso: string) => void }) {
  return (
    <>
      {quickDays(today, last, calendar).map((d) => (
        <button key={d} type="button" className={cn(button, value === d && "border-orbit-blue text-orbit-blue")} aria-pressed={value === d} onClick={() => onPick(d)}>
          {weekday(d)}
        </button>
      ))}
    </>
  );
}

/** Asked once, in place, before typed words are lost. */
export function AskDiscard({ what, main, onKeep, onDiscard }: { what: string; /** The page's one primary button is here, on the choice that loses nothing. */ main: boolean; onKeep: () => void; onDiscard: () => void }) {
  return (
    <>
      <span role="alert" className="min-w-0 flex-[1_1_220px] text-[15px] text-orbit-amber">
        {what}
      </span>
      <button type="button" className={main ? primary : button} data-keep="" data-primary={main || undefined} onClick={onKeep}>
        Keep editing
      </button>
      <button type="button" className={button} onClick={onDiscard}>
        Discard changes
      </button>
    </>
  );
}
