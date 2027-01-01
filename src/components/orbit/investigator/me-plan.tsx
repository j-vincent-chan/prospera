"use client";

import { leavePutOffAction, saveNoticeAction, setAwayWeekAction, takeBackAnswerAction } from "@/app/actions/orbit-investigator-actions";
import { useMeKey } from "@/components/orbit/investigator/me-key";
import { button, fold, foldSummary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { addDays, shortDate } from "@/lib/orbit/dates";
import type { TimeOpen } from "@/lib/orbit/investigator/time-layout";
import type { Card } from "@/lib/orbit/investigator/model";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * The small controls for what a person plans for themselves (investigator
 * plan, step 8). Each writes one thing, for them alone, and tells nobody.
 * The one exception is a bookmark, which their office can see, and says so.
 */

/** Words used wherever a bookmark is offered or listed. */
export const BOOKMARK_SEEN = "Your research development office can see what you bookmark.";

/** Bookmark a funding opportunity to pursue, or take the bookmark off. The words say which it is now. */
export function SaveButton({ id, title, saved, onDone, className }: { id: string; title: string; saved: boolean; onDone?: (saved: boolean) => void; className?: string }) {
  const token = useMeKey();
  const { pending, write } = useOrbitWrite();
  return (
    <button
      type="button"
      aria-pressed={saved}
      disabled={pending}
      className={cn(button, className)}
      onClick={() => write(() => saveNoticeAction({ token, opportunityId: id, saved: !saved }), () => (onDone?.(!saved), { message: saved ? "Bookmark removed." : `Bookmarked. ${BOOKMARK_SEEN}` }))}
    >
      <svg aria-hidden="true" width="14" height="16" viewBox="0 0 14 16" fill={saved ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <path d="M2 1.5h10v13L7 10.6 2 14.5z" />
      </svg>
      {saved ? "Bookmarked" : "Bookmark"}
      <span className="sr-only">: {title}</span>
    </button>
  );
}

/** Undo for an answer nobody else was told of. Nothing is drawn for any other. */
export function TakeBack({ card, onDone }: { card: Card; onDone?: () => void }) {
  const token = useMeKey();
  const { pending, write } = useOrbitWrite();
  if (!card.plan?.canTakeBack) return null;
  return (
    <button type="button" disabled={pending} className={quiet} onClick={() => write(() => takeBackAnswerAction({ token, opportunityId: card.id }), () => (onDone?.(), { message: "Taken back. It is as if you had not answered." }))}>
      Take it back<span className="sr-only">: your answer on {card.title}</span>
    </button>
  );
}

/** Something that is back, left put off with no new day. The answer stands, so nobody is told again. */
export function LeavePutOff({ card, onDone, className }: { card: Card; onDone: () => void; className?: string }) {
  const token = useMeKey();
  const { pending, write } = useOrbitWrite();
  return (
    <button type="button" disabled={pending} className={cn(button, className)} onClick={() => write(() => leavePutOffAction({ token, opportunityId: card.id }), () => (onDone(), { message: "Left put off. It stays under Pursuits, and no one is told." }))}>
      Leave it put off<span className="sr-only">: {card.title}</span>
    </button>
  );
}

/** "Jan 4 to 8": the working week, Monday to Friday. */
const weekWord = (monday: string): string => { const [a, b] = [shortDate(monday), shortDate(addDays(monday, 4))]; return a.slice(0, 3) === b.slice(0, 3) ? `${a} to ${b.slice(4)}` : `${a} to ${b}`; };

/** The weeks the person is away, marked by pressing one. Only they see it. */
export function AwayWeeks({ weeks }: { weeks: NonNullable<TimeOpen["weeks"]> }) {
  const token = useMeKey();
  const { pending, write } = useOrbitWrite();
  const marked = weeks.filter((w) => w.away);
  return (
    <details className={fold}>
      <summary className={foldSummary}>
        <span aria-hidden="true" className="text-orbit-muted group-open:rotate-90">
          ›
        </span>
        <span>
          Weeks you are away<span className="font-normal text-orbit-text">{marked.length ? `: ${marked.map((w) => weekWord(w.on)).join(", ")}` : ": none marked"}</span>
        </span>
      </summary>
      <p className="flex max-w-[760px] items-center gap-2 text-[14px] text-orbit-text">
        Press a week to mark it. Only you can see this.
        <HelpMark about="What marking one does">Its working days are left out, so every day to start moves earlier.</HelpMark>
      </p>
      <div role="group" aria-label="Weeks you are away" aria-busy={pending} className="flex flex-wrap gap-2 pb-5 pt-3">
        {weeks.map((w) => (
          <button key={w.on} type="button" aria-pressed={w.away} disabled={pending} onClick={() => write(() => setAwayWeekAction({ token, week: w.on, away: !w.away }), () => ({ message: w.away ? `${weekWord(w.on)} counts again.` : `Marked as away: ${weekWord(w.on)}. Your dates have moved.` }))} className={cn("inline-flex min-h-[44px] items-center gap-1.5 rounded-[7px] border px-3 text-[14px]", w.away ? "border-orbit-ink bg-orbit-raised font-semibold text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-ink")}>
            {w.away ? <span aria-hidden="true">✓</span> : null}
            {weekWord(w.on)}
          </button>
        ))}
      </div>
    </details>
  );
}
