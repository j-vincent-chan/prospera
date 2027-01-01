"use client";

import { useId } from "react";
import { field, primary } from "@/components/orbit/opportunity/styles";
import { box, fieldLabel, hint, link, optional, QuickDays, tick, warnBox } from "@/components/orbit/morning/parts";
import { countOf, type HolidayCalendar } from "@/lib/orbit/dates";
import type { MorningNotice } from "@/lib/orbit/morning/model";
import { reminderScope } from "@/lib/orbit/morning/words";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

export type Together = { chosen: readonly string[]; date: string; error: string | null };

/** The last day a reminder on all of these can fall on: the earliest of their own. */
export const lastDayOf = (notices: readonly MorningNotice[]): string | null => notices.reduce<string | null>((min, n) => (n.cutoff && (!min || n.cutoff.date < min) ? n.cutoff.date : min), null);

/** One reminder for several limited calls. What it will change, and what it will not, is said before it is saved. */
export function MorningTogether({ calls, value, today, calendar, pending, onChange, onSave, onClose }: { calls: readonly MorningNotice[]; value: Together; today: string; calendar: HolidayCalendar; pending: boolean; onChange: (next: Partial<Together>) => void; onSave: () => void; onClose: () => void }) {
  const id = useId();
  const chosen = calls.filter((n) => value.chosen.includes(n.id));
  const others = calls.filter((n) => !value.chosen.includes(n.id));
  return (
    <div
      role="group"
      aria-label="One reminder for several calls"
      data-together=""
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
      className="mt-3 animate-orbit-in rounded-[12px] border border-orbit-line bg-orbit-panel p-[18px]"
    >
      <fieldset className="min-w-0">
        <legend className={fieldLabel}>Which calls should come back together?</legend>
        {calls.map((n) => (
          <label key={n.id} className={cn(tick, "border-t border-orbit-rule py-2", n.left && "cursor-not-allowed opacity-60")}>
            <input type="checkbox" className={box} checked={value.chosen.includes(n.id)} disabled={n.left != null} onChange={(e) => onChange({ chosen: e.target.checked ? [...value.chosen, n.id] : value.chosen.filter((x) => x !== n.id), error: null })} />
            <span className="min-w-0">
              <span className="block font-[540]">{n.title}</span>
              <span className="block text-[13px] text-orbit-muted">
                {n.campus?.word}
                {n.left ? ", left Today" : ` · sponsor ${n.dates.sponsor.word}${n.dates.reminder.iso ? ` · reminder now ${n.dates.reminder.word}` : ""}`}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="mt-3 flex flex-wrap items-end gap-x-3 gap-y-2">
        <label className="w-full max-w-[240px]">
          <span className={fieldLabel}>
            Remind me on <span className={optional}>personal</span>
          </span>
          <input type="date" className={field} min={today} value={value.date} aria-describedby={`${id}-scope`} onChange={(e) => onChange({ date: e.target.value, error: null })} />
        </label>
        <QuickDays today={today} last={lastDayOf(chosen)} calendar={calendar} value={value.date} onPick={(date) => onChange({ date, error: null })} />
      </div>
      <p id={`${id}-scope`} data-scope="" aria-live="polite" className={cn(hint, "text-orbit-text")}>
        {reminderScope(
          chosen.map((n) => n.title),
          others.map((n) => n.title),
          value.date || null,
          today,
        )}
      </p>
      {value.error ? (
        <p role="alert" className={cn(warnBox, "mt-3")}>
          {value.error}
        </p>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" className={cn(primary, "max-[480px]:w-full")} data-primary="" disabled={pending} onClick={onSave}>
          Set reminder for {countOf(chosen.length, "call")}
        </button>
        <button type="button" className={link} onClick={onClose}>
          Cancel
        </button>
        <span className="inline-flex min-w-0 flex-[1_1_220px] items-center gap-2 text-[13px] text-orbit-muted">
          A reminder is only yours.
          <HelpMark about="What a reminder does not do">No meeting is created and no one is notified.</HelpMark>
        </span>
      </div>
    </div>
  );
}
