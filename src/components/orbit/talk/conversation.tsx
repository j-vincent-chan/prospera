"use client";

import { useId, useState } from "react";
import { addTaskAction, removeTaskAction, sendMessageAction, settleMessageAction, tickTaskAction } from "@/app/actions/orbit-talk-actions";
import { button, field, lines as linesField, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { isViewAs } from "@/lib/orbit/links/paths";
import type { TalkView } from "@/lib/orbit/talk/model";
import { MESSAGE_MAX, TASK_MAX } from "@/lib/orbit/talk/words";
import { cn } from "@/lib/utils/cn";

/**
 * One conversation about one notice, and the checklist beside a pursuit
 * (investigator plan, step 9). The investigator's pages and the office's
 * draw the same one; `person` says which side is writing.
 *
 * What was typed stays until it has been sent. Showing it records nothing.
 */
type Line = { who: string; on: string; text: string; mine: boolean };

/** `before` is what was said about it outside these messages: what was sent to them, and their answer. */
export function Thread({ before = [], view, className }: { before?: readonly Line[]; view: TalkView | null; className?: string }) {
  const all: readonly Line[] = [...before, ...(view?.lines ?? [])];
  if (!all.length) return null;
  return (
    <ol aria-label="What was said" className={cn("flex flex-col gap-2", className)}>
      {all.map((t, i) => (
        <li key={i} className={cn("max-w-[88%] rounded-[8px] px-4 py-3", t.mine ? "self-end border border-orbit-line" : "self-start bg-orbit-raised")}>
          <span className="block text-[13px] text-orbit-muted">{[t.who, t.on].filter(Boolean).join(" · ")}</span>
          <span className="block whitespace-pre-wrap break-words text-[15px] leading-normal text-orbit-ink">{t.text}</span>
        </li>
      ))}
    </ol>
  );
}

export function WriteBox({ person, opportunityId, title, to, seen, waiting, className }: { person: string; opportunityId: string; title: string; /** Whom the box writes to. */ to: string; /** Who will read it, said before it is sent. */ seen: string; /** The message this would answer. */ waiting: string | null; className?: string }) {
  const { pending, write } = useOrbitWrite();
  const [body, setBody] = useState("");
  const id = useId();
  const over = body.trim().length > MESSAGE_MAX;
  // Someone looking at the person's pages reads the conversation there, and writes from the office's own.
  if (isViewAs(person)) return null;
  return (
    <form
      className={cn("flex flex-col gap-2", className)}
      onSubmit={(e) => {
        e.preventDefault();
        const text = body.trim();
        if (!text || over) return;
        write(() => sendMessageAction({ person, opportunityId, body: text }), () => (setBody(""), { message: `Sent to ${to}.` }));
      }}
    >
      <label htmlFor={id} className="text-[14px] text-orbit-text">
        {waiting ? "Answer" : "Write to"} {to}
        <span className="sr-only"> about {title}</span>
      </label>
      <textarea id={id} value={body} onChange={(e) => setBody(e.target.value)} rows={3} aria-describedby={`${id}-seen`} aria-invalid={over || undefined} className={linesField} />
      <p id={`${id}-seen`} className={cn("text-[13.5px]", over ? "text-orbit-amber" : "text-orbit-muted")}>
        {over ? `A message holds ${MESSAGE_MAX.toLocaleString("en-US")} characters. This has ${body.trim().length.toLocaleString("en-US")}.` : seen}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <button type="submit" className={waiting ? primary : button} disabled={pending || !body.trim() || over}>
          Send
        </button>
        {waiting ? (
          <button type="button" className={quiet} disabled={pending} onClick={() => write(() => settleMessageAction({ person, messageId: waiting }), () => ({ message: "Off the list. It stays in the conversation." }))}>
            No answer needed<span className="sr-only">: {title}</span>
          </button>
        ) : null}
      </div>
    </form>
  );
}

export function SharedTasks({ person, opportunityId, view, shared, canAdd, heading: Heading = "h3" }: { person: string; opportunityId: string; view: TalkView; /** Who else sees it. */ shared: string; canAdd: boolean; heading?: "h3" | "p" }) {
  const { pending, write } = useOrbitWrite();
  const [body, setBody] = useState("");
  const id = useId();
  const looking = isViewAs(person);
  if ((!canAdd || looking) && !view.tasks.length) return null;
  return (
    <section aria-labelledby={`${id}-h`} className="flex flex-col">
      <Heading id={`${id}-h`} className={cn(overline, "text-orbit-muted")}>
        Shared checklist
      </Heading>
      <p className="pt-1.5 text-[13.5px] text-orbit-muted">{shared}</p>
      {view.tasks.length ? (
        <ul className="mt-2 flex flex-col border-b border-orbit-rule">
          {view.tasks.map((t) => (
            <li key={t.id} className="flex items-start gap-3 border-t border-orbit-rule py-1.5">
              <label className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-start gap-3 py-2">
                <input type="checkbox" checked={t.done} disabled={pending || looking} onChange={() => write(() => tickTaskAction({ person, taskId: t.id, done: !t.done }), () => null)} className="mt-0.5 size-5 flex-none accent-orbit-mint" />
                <span className="min-w-0">
                  <span className={cn("block break-words text-[15px]", t.done ? "text-orbit-text line-through" : "text-orbit-ink")}>{t.text}</span>
                  <span className="block text-[13px] text-orbit-muted">{t.by}</span>
                </span>
              </label>
              {t.canRemove && !looking ? (
                <button type="button" className={quiet} disabled={pending} onClick={() => write(() => removeTaskAction({ person, taskId: t.id }), () => ({ message: "Removed from the checklist." }))}>
                  Remove<span className="sr-only">: {t.text}</span>
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {canAdd && !looking ? (
        <form
          className="mt-3 flex flex-wrap items-end gap-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            const text = body.trim();
            if (text) write(() => addTaskAction({ person, opportunityId, body: text }), () => (setBody(""), { message: "Added to the checklist." }));
          }}
        >
          <label className="flex min-w-0 flex-[1_1_200px] flex-col gap-1.5 text-[14px] text-orbit-text">
            Add something to do
            <input type="text" value={body} onChange={(e) => setBody(e.target.value)} maxLength={TASK_MAX} autoComplete="off" className={field} />
          </label>
          <button type="submit" className={button} disabled={pending || !body.trim()}>
            Add
          </button>
        </form>
      ) : null}
    </section>
  );
}
