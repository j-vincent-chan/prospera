"use client";

import { useId } from "react";
import { button, field, lines, overline, primary } from "@/components/orbit/opportunity/styles";
import { AskDiscard, box, fieldLabel, hint, link, optional, plainBox, QuickDays, tick, warnBox } from "@/components/orbit/morning/parts";
import { shortDate, type HolidayCalendar } from "@/lib/orbit/dates";
import { cutoffOf, fieldsOf, leavesToday, REPLY_WORD, SUGGESTED_ACTIONS, type MorningDraft, type Reply } from "@/lib/orbit/morning/draft";
import type { MorningNotice } from "@/lib/orbit/morning/model";
import { deadlineReadBack, REMINDER_IS_YOURS } from "@/lib/orbit/morning/words";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

const REPLIES: readonly Reply[] = ["unchecked", "asked", "open", "passed", "selected"];

type Props = {
  notice: MorningNotice;
  draft: MorningDraft;
  today: string;
  calendar: HolidayCalendar;
  dirty: boolean;
  /** Save is the page's one primary button. */
  main: boolean;
  pending: boolean;
  error: string | null;
  asking: boolean;
  /** Drawn in a column of its own, so the note and the actions go one under the other. */
  narrow?: boolean;
  onChange: (next: Partial<MorningDraft>) => void;
  onSave: () => void;
  onCancel: () => void;
  onKeep: () => void;
  onDiscard: () => void;
};

/**
 * The reply, the note, the actions and the reminder on one notice, edited in
 * its row. Nothing is required: whatever was touched is what is saved. On a
 * phone the notice's name stays above the fields and Save stays below them.
 */
export function MorningEditor({ notice: n, draft: d, today, calendar, dirty, main, pending, error, asking, narrow = false, onChange, onSave, onCancel, onKeep, onDiscard }: Props) {
  const id = useId();
  const f = fieldsOf(n, d);
  const leaves = leavesToday(f.reply);
  const read = deadlineReadBack({ value: f.due || null, noSeparate: f.noSeparate, sponsor: n.dates.sponsor.iso, routing: n.dates.routing.iso, today });
  const last = cutoffOf(n, d, today);
  const edit = (key: string, change: MorningDraft["edits"][string]) => onChange({ edits: { ...d.edits, [key]: { ...d.edits[key], ...change } } });
  const addLine = (label: string, rest: Partial<MorningDraft> = {}) => onChange({ ...rest, added: [...d.added, { key: `${label}:${d.added.length}:${Date.now()}`, label }] });
  const addTyped = () => d.add.trim() && addLine(d.add.trim(), { add: "" });
  const suggestions = n.limited ? SUGGESTED_ACTIONS.filter((s) => !f.actions.some((a) => a.label === s)) : [];

  const reminder = leaves ? null : (
    <div>
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        <label className="w-full max-w-[240px]">
          <span className={fieldLabel}>
            Remind me on <span className={optional}>optional, personal</span>
          </span>
          <input type="date" data-remind="" className={field} min={today} max={last?.date} value={f.remindOn} aria-describedby={`${id}-remind`} onChange={(e) => onChange({ remindOn: e.target.value })} />
        </label>
        <QuickDays today={today} last={last?.date ?? null} calendar={calendar} value={f.remindOn} onPick={(remindOn) => onChange({ remindOn })} />
        {f.remindOn ? (
          <button type="button" className={link} onClick={() => onChange({ remindOn: "" })}>
            Clear reminder
          </button>
        ) : null}
      </div>
      <p id={`${id}-remind`} className={hint}>
        {f.remindOn ? `${shortDate(f.remindOn, today)}. ` : ""}
        {REMINDER_IS_YOURS}
      </p>
    </div>
  );

  return (
    <div
      data-ed={n.id}
      role="group"
      aria-label={`Editing ${n.title}`}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        if (asking) onKeep();
        else onCancel();
      }}
      className="col-span-full min-w-0 animate-orbit-in rounded-[12px] border border-orbit-line bg-orbit-panel"
    >
      <div data-pinned="top" className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-t-[12px] border-b border-orbit-rule bg-orbit-panel px-[18px] py-3">
        <div className="min-w-0">
          <p className={cn(overline, "text-orbit-muted")}>Editing · sponsor {n.dates.sponsor.word}</p>
          <p className="font-semibold text-orbit-ink">{n.title}</p>
        </div>
        {dirty ? (
          <p className="inline-flex items-center gap-2 text-[13px] font-[580] text-orbit-amber">
            <span aria-hidden="true" className="size-2 rotate-45 bg-orbit-amber" />
            Unsaved changes
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-6 px-[18px] py-5">
        {f.reply != null ? (
          <div className="flex flex-col gap-4">
            <fieldset className="min-w-0">
              <legend className={fieldLabel}>What did the campus program say about this call?</legend>
              <div className="flex flex-wrap gap-2 max-[480px]:flex-col">
                {[...REPLIES, ...(n.campus?.canDismiss ? (["not_limited"] as const) : [])].map((r) => (
                  <label key={r} className="relative">
                    <input type="radio" name={`${id}-reply`} className="peer absolute size-px opacity-0" checked={f.reply === r} onChange={() => onChange({ reply: r })} />
                    <span className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-[7px] border border-orbit-line px-3.5 py-2 text-[15px] font-[540] text-orbit-text hover:bg-orbit-raised peer-checked:border-orbit-blue peer-checked:bg-orbit-raised peer-checked:text-orbit-ink peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-[3px] peer-focus-visible:outline-orbit-blue">
                      <span aria-hidden="true" className={cn("size-3 flex-none rounded-full border-[1.5px]", f.reply === r ? "border-orbit-blue bg-orbit-blue" : "border-orbit-muted")} />
                      {REPLY_WORD[r]}
                    </span>
                  </label>
                ))}
              </div>
              <p className={cn(hint, "flex items-center gap-2")}>
                The reply is the team’s record.
                <HelpMark about="Who sees the rest">The note, actions and reminder below are only yours.</HelpMark>
              </p>
            </fieldset>
            {f.reply === "open" ? (
              <div className="animate-orbit-in">
                <div className="flex flex-wrap items-end gap-x-6 gap-y-1">
                  <label className="w-full max-w-[240px]">
                    <span className={fieldLabel}>
                      Internal deadline <span className={optional}>from the program</span>
                    </span>
                    <input type="date" data-due="" className={cn(field, "disabled:opacity-45")} min={today} max={n.dates.sponsor.iso ?? undefined} value={f.noSeparate ? "" : f.due} disabled={f.noSeparate} aria-describedby={`${id}-due`} onChange={(e) => onChange({ due: e.target.value })} />
                  </label>
                  <label className={tick}>
                    <input type="checkbox" className={box} checked={f.noSeparate} onChange={(e) => onChange({ noSeparate: e.target.checked })} />
                    No selection planned, so no separate deadline
                  </label>
                </div>
                <p id={`${id}-due`} aria-live="polite" className={cn(hint, read.check && "text-orbit-amber")}>
                  {read.text}
                </p>
              </div>
            ) : null}
            {leaves ? <p className={cn(plainBox, "animate-orbit-in")}>Saving this takes the call out of Today and clears any reminder. No new outreach. Your record is kept, and you can correct the reply if the program sends an update.</p> : null}
            {f.reply === "not_limited" ? <p className={cn(plainBox, "animate-orbit-in")}>Saving this says the notice has no limit for each institution. The campus question goes, for the whole team.</p> : null}
          </div>
        ) : n.campus?.published ? (
          <p className={plainBox}>The internal deadline{n.dates.internal?.iso ? `, ${shortDate(n.dates.internal.iso, today)},` : ""} is from the published campus record, so there is no reply to record here.</p>
        ) : null}

        {/* On a limited call the reminder is what brings a waiting call back, so it comes before the note. */}
        {n.limited ? reminder : null}

        <div className={cn("grid gap-x-7 gap-y-6", !narrow && "min-[901px]:grid-cols-2")}>
          <label className="block">
            <span className={fieldLabel}>
              Note <span className={optional}>optional</span>
            </span>
            <textarea className={cn(lines, "min-h-[116px]")} maxLength={2000} value={f.note} placeholder={n.limited ? "What did the program say? What still needs checking?" : "What did you learn? What still needs checking?"} onChange={(e) => onChange({ note: e.target.value })} />
          </label>
          <div role="group" aria-label="Actions" className="min-w-0">
            <p className={fieldLabel}>
              Actions <span className={optional}>optional, yours to check off</span>
            </p>
            {f.actions.map((a) => (
              <div key={a.key} className="mb-2 flex items-center gap-2">
                {/* A line not saved yet is not done yet, so it has no box to tick. */}
                {a.id ? <input type="checkbox" className={box} aria-label={`Done: ${a.label}`} checked={a.done} onChange={(e) => edit(a.id!, { done: e.target.checked })} /> : <span aria-hidden="true" className="w-[18px] flex-none" />}
                {a.question ? (
                  <span className="min-w-0 flex-1 text-[15px] text-orbit-text">
                    {a.label}. <span className="text-orbit-muted">Its words are under the matches.</span>
                  </span>
                ) : (
                  <input
                    type="text"
                    className={field}
                    aria-label="Action"
                    maxLength={300}
                    value={a.label}
                    onChange={(e) => (a.id ? edit(a.id, { label: e.target.value }) : onChange({ added: d.added.map((x) => (x.key === a.key ? { ...x, label: e.target.value } : x)) }))}
                  />
                )}
                <button type="button" className={cn(button, "w-11 flex-none !px-0")} aria-label={`Remove: ${a.label}`} onClick={() => (a.id ? edit(a.id, { removed: true }) : onChange({ added: d.added.filter((x) => x.key !== a.key) }))}>
                  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </div>
            ))}
            <div className="flex gap-2">
              <input
                type="text"
                className={field}
                aria-label="New action"
                placeholder="Add an action"
                maxLength={300}
                value={d.add}
                onChange={(e) => onChange({ add: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  addTyped();
                }}
              />
              <button type="button" className={button} onClick={addTyped}>
                Add
              </button>
            </div>
            {suggestions.map((s) => (
              <button key={s} type="button" className={cn(link, "mr-4")} onClick={() => addLine(s)}>
                + {s}
              </button>
            ))}
          </div>
        </div>

        {n.limited ? null : reminder}
        {error ? (
          <p role="alert" className={warnBox}>
            {error}
          </p>
        ) : null}
      </div>

      {/* Above the phone's own tab bar, which is fixed to the bottom of the screen. */}
      <div data-pinned="bottom" className="sticky bottom-0 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-b-[12px] border-t border-orbit-rule bg-orbit-panel px-[18px] py-3 max-[900px]:bottom-[calc(57px+env(safe-area-inset-bottom))]">
        {asking ? (
          <AskDiscard what="Discard the unsaved changes on this notice?" main={main} onKeep={onKeep} onDiscard={onDiscard} />
        ) : (
          <>
            <button type="button" className={cn(main ? primary : button, "max-[480px]:flex-1")} data-primary={main || undefined} disabled={pending} onClick={onSave}>
              {pending ? "Saving…" : "Save"}
            </button>
            <button type="button" className={link} onClick={onCancel}>
              Cancel
            </button>
            <span className="min-w-0 flex-[1_1_220px] text-[13px] text-orbit-muted max-[480px]:hidden">Nothing here is required.</span>
          </>
        )}
      </div>
    </div>
  );
}
