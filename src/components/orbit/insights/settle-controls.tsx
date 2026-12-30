"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { setAsideAction, undoSetAsideAction } from "@/app/actions/orbit-insights-actions";
import { button, field, overline } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { NOTE_MAX, REASON_WORD, REASONS, type AsideLine, type Reason, type SettleTarget } from "@/lib/orbit/insights/settle";
import { cn } from "@/lib/utils/cn";

/**
 * "Not a gap" (Insights spec, 3.9): the question, its three answers, and the
 * line an answer leaves, with Undo. The Briefing uses it for a finding and
 * for a row inside one. Ahead uses it for a notice, as "Not pursuing".
 */
const quietAction = "inline-flex min-h-[44px] items-center text-[14px] font-[580] text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4 disabled:cursor-not-allowed disabled:opacity-45";

export type Settling = { pending: boolean; answer: (target: SettleTarget, reason: Reason, note: string, done: () => void) => void; undo: (id: string) => void };

export function useSettling(said = "Set aside for your team."): Settling {
  const { pending, write } = useOrbitWrite();
  const undo = (id: string) =>
    write(
      () => undoSetAsideAction({ id }),
      () => ({ message: "Undone. It is listed again." }),
    );
  const answer: Settling["answer"] = (target, reason, note, done) =>
    write(
      () => setAsideAction({ ...target, reason, note }),
      ({ id }) => {
        done();
        return { message: `${said} Nothing has been sent.`, undo: () => undo(id) };
      },
    );
  return { pending, answer, undo };
}

/**
 * The control, and the question it opens. The caller places the two, because
 * a row and a finding have room for them in different places. Both are null
 * where nothing can be set aside.
 */
export function Settleable({ target, settling, about, words = "Not a gap", question = "Why is it not a gap?", look, children }: { target: SettleTarget | null; settling: Settling; /** What is set aside, for a reader who hears the button alone. */ about: string; words?: string; question?: string; look?: string; children: (parts: { control: ReactNode; panel: ReactNode }) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const id = useId();
  const control = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) panel.current?.focus();
  }, [open]);
  const keep = () => {
    setOpen(false);
    control.current?.focus();
  };
  if (!target) return <>{children({ control: null, panel: null })}</>;
  return (
    <>
      {children({
        control: (
          <button ref={control} type="button" aria-expanded={open} aria-controls={open ? `${id}-p` : undefined} aria-label={`${words}: ${about}`} onClick={() => setOpen((o) => !o)} className={look ?? quietAction}>
            {words}
          </button>
        ),
        panel: open ? (
          <div ref={panel} id={`${id}-p`} role="group" tabIndex={-1} aria-label={`${question} ${about}`} onKeyDown={(e) => (e.key === "Escape" ? keep() : undefined)} className="flex flex-col gap-2.5 py-2 outline-none">
            <p className="text-[14px] text-orbit-text">{question}</p>
            <label className="flex flex-col gap-1 text-[13px] text-orbit-muted">
              Note for your team, if you like
              <input type="text" value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} className={field} />
            </label>
            <div className="flex flex-wrap gap-2.5">
              {REASONS.map((r) => (
                <button key={r} type="button" disabled={settling.pending} onClick={() => settling.answer(target, r, note, () => setOpen(false))} className={cn(button, "flex-auto whitespace-nowrap")}>
                  {REASON_WORD[r]}
                </button>
              ))}
            </div>
            <button type="button" onClick={keep} className={cn(quietAction, "self-start")}>
              Keep it
            </button>
          </div>
        ) : null,
      })}
    </>
  );
}

/** Why something set aside is here again. */
export const Back = ({ children }: { children: string | null }) => (children ? <p className="text-[13.5px] text-orbit-amber">{children}</p> : null);

/** One answer in force, with Undo. */
export function AsideRow({ line: l, settling, href }: { line: AsideLine; settling: Settling; href?: string }) {
  return (
    <div className="grid items-center gap-x-6 min-[721px]:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0 py-2">
        {href ? (
          <Link href={href} className="inline-flex min-h-[44px] items-center text-[14.5px] font-semibold text-orbit-ink underline decoration-orbit-line underline-offset-4 hover:text-orbit-ink">
            {l.what}
          </Link>
        ) : (
          <p className="text-[14.5px] font-semibold text-orbit-ink">{l.what}</p>
        )}
        <p className="text-[14.5px] leading-[1.5] text-orbit-text">{l.text}</p>
        <p className="text-[13px] text-orbit-muted">
          {l.who}
          {l.note ? <span className="block [overflow-wrap:anywhere]">Note: {l.note}</span> : null}
        </p>
      </div>
      <button type="button" disabled={settling.pending} onClick={() => settling.undo(l.id)} aria-label={`Undo setting aside ${l.what}`} className={cn(quietAction, "justify-self-start")}>
        Undo
      </button>
    </div>
  );
}

/** Several answers, under "Settled". */
export function AsideList({ lines, settling }: { lines: ReadonlyArray<AsideLine & { href?: string }>; settling: Settling }) {
  return (
    <ul className="mt-1 border-t border-orbit-rule">
      {lines.map((l) => (
        <li key={l.id} className="border-b border-orbit-rule">
          <AsideRow line={l} href={l.href} settling={settling} />
        </li>
      ))}
    </ul>
  );
}

export const SettledWord = ({ className }: { className?: string }) => <p className={cn(overline, "text-orbit-mint", className)}>Settled</p>;
