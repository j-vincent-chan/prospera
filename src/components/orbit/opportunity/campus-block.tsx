"use client";

import { useEffect, useId, useState } from "react";
import { clearCampusAction, recordCampusAction, undoCampusAction, type CampusSnapshot } from "@/app/actions/orbit-campus-actions";
import { OrbitPanel } from "@/components/orbit/orbit-panel";
import { area, button, dayWord, field, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import type { AskDraft, CheckState } from "@/lib/orbit/opportunity/campus";
import type { OpportunityPage } from "@/lib/orbit/opportunity/model";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * The campus block on an opportunity's page (spec §4, "Limited
 * submissions"). UCSF's Limited Submission Program runs the selection and
 * sets the internal deadline, so this block only ever asks and records:
 *
 *   - "Ask the program" opens an editable draft and hands it to the person's
 *     own mail. Prospera sends nothing, and the person presses Send there;
 *   - "Record what they said" saves the date the program gave, or that the
 *     deadline has passed, or that no selection is planned. No date is ever
 *     suggested;
 *   - every change can be undone, and a record can be cleared.
 *
 * InfoReady is linked, never read.
 */
type Campus = OpportunityPage["campus"];

type Written = { ok: true; previous: CampusSnapshot; stamp: string | null };

const external = (
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="flex-none">
    <path d="M7 17 17 7M9 7h8v8" />
  </svg>
);

const SAID: Record<CheckState, string> = {
  asked: "Marked as asked.",
  known: "Saved the internal deadline.",
  passed: "Recorded that the internal deadline has passed.",
  none: "Recorded that no selection is planned.",
  not_limited: "Marked as not a limited submission.",
  open: "Recorded that UCSF teams can still apply.",
  selected: "Recorded that a campus team has already been selected.",
};

type Quote = NonNullable<NonNullable<Campus["block"]>["quote"]>;

/** The notice's own sentence, with where it was found and that campus has not confirmed it. */
export function CampusQuote({ quote }: { quote: Quote }) {
  return (
    <figure className="max-w-[860px] border-l-2 border-orbit-amber pl-4">
      <blockquote className="text-[15px] text-orbit-ink">“{quote.sentence}”</blockquote>
      <figcaption className="mt-1 text-[13px] text-orbit-muted">
        From the {quote.source === "notice" ? `notice${quote.heading ? `, under “${quote.heading}”` : ""}` : "notice’s summary"}. Prospera found this sentence by its wording. It has not been confirmed with campus.
      </figcaption>
    </figure>
  );
}

/** What a change to the record was, for a screen that says so itself: the sentence, and what Undo needs. */
export type CampusSaid = { message: string; stamp: string | null; previous: CampusSnapshot };

export function CampusBlock({
  opportunityId,
  campus,
  controlsOnly = false,
  onSaid,
}: {
  opportunityId: string;
  campus: Campus;
  /** Only the controls, one under another: for a row on Today, which says the rest itself. */
  controlsOnly?: boolean;
  /** Given a change instead of a toast, so the screen can say it in place with its own Undo. */
  onSaid?: (said: CampusSaid) => void;
}) {
  const { block, dismissed, ask } = campus;
  const [panel, setPanel] = useState<"ask" | "record" | null>(null);
  const { pending, write } = useOrbitWrite();

  /** Undo of one change: put back what was there, unless someone has changed the record since. */
  const undoOf = (r: Written) => () => write(() => undoCampusAction({ opportunityId, stamp: r.stamp, previous: r.previous }), () => ({ message: "Undone." }));

  const record = (state: CheckState, extra: { reportedDue?: string; note?: string | null } = {}) =>
    write(
      () => recordCampusAction({ opportunityId, state, reportedDue: extra.reportedDue ?? null, note: extra.note ?? null }),
      (r) => {
        setPanel(null);
        const message = state === "known" && extra.reportedDue ? `Saved. Internal deadline ${dayWord(extra.reportedDue)}.` : SAID[state];
        if (onSaid) {
          onSaid({ message, stamp: r.stamp, previous: r.previous });
          return null;
        }
        return { message, undo: undoOf(r) };
      },
    );

  const clear = () =>
    write(
      () => clearCampusAction({ opportunityId }),
      (r) => {
        setPanel(null);
        return { message: "Cleared the record.", undo: r.previous ? undoOf(r) : undefined };
      },
    );

  if (!block) {
    if (!dismissed) return null;
    return (
      <p className="flex flex-wrap items-center gap-x-3 border-t border-orbit-rule py-3 text-[14px] text-orbit-muted">
        <span>{dismissed}</span>
        <button type="button" className={quiet} disabled={pending} onClick={clear}>
          Bring the question back
        </button>
      </p>
    );
  }

  // One main action in the row, and only while something is owed: asking, then recording the answer. Once an answer is on file, nothing presses.
  const askFirst = block.canAsk && block.step === "not_asked" && Boolean(ask);
  const recordFirst = !askFirst && (block.step === "asked" || block.step === "not_asked");

  const controls = (
    <div className={controlsOnly ? "flex flex-col items-stretch gap-2 min-[901px]:[&>a]:justify-center min-[901px]:[&>button]:justify-center" : "flex flex-wrap items-center gap-x-3 gap-y-2"}>
      {block.canAsk && ask ? (
        <button type="button" className={askFirst ? primary : button} onClick={() => setPanel("ask")}>
          Ask the program
        </button>
      ) : null}
      {block.record ? (
        <button type="button" className={recordFirst ? primary : button} onClick={() => setPanel("record")}>
          {block.record}
        </button>
      ) : null}
      {block.canDismiss ? (
        <button type="button" className={quiet} disabled={pending} onClick={() => record("not_limited")}>
          Not limited
        </button>
      ) : null}
      <a href={campus.program.how} target="_blank" rel="noreferrer" className={quiet}>
        The program’s page {external}
      </a>
      <a href={block.listUrl} target="_blank" rel="noreferrer" className={quiet}>
        InfoReady {external}
      </a>
    </div>
  );

  const panels = (
    <>
      {ask ? <AskPanel open={panel === "ask"} draft={ask} program={campus.program.name} pending={pending} onClose={() => setPanel(null)} onAsked={() => record("asked")} /> : null}
      <RecordPanel open={panel === "record"} program={campus.program.name} sponsorDate={campus.sponsorDate} canClear={block.canClear} pending={pending} onClose={() => setPanel(null)} onRecord={record} onClear={clear} />
    </>
  );

  if (controlsOnly) {
    return (
      <>
        {controls}
        {panels}
      </>
    );
  }

  return (
    <section aria-label="Limited submission" className="flex flex-col gap-3 border-t border-orbit-rule py-[22px]">
      <p className={cn(overline, "text-orbit-amber")}>{block.eyebrow}</p>
      <h2 className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">{block.headline}</h2>
      <p className="max-w-[860px] text-orbit-text">{block.body}</p>

      {block.quote ? <CampusQuote quote={block.quote} /> : null}

      {block.recorded || block.note ? (
        <p className="text-[13px] text-orbit-muted">
          {block.recorded}
          {block.note ? <span className="text-orbit-text">{block.recorded ? " " : ""}Note: {block.note}</span> : null}
        </p>
      ) : null}

      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
        {block.progress.map((p) => (
          <li key={p.label} className={p.done ? "font-[580] text-orbit-mint" : "text-orbit-muted"}>
            <span aria-hidden="true">{p.done ? "✓ " : "○ "}</span>
            {p.label}
            <span className="sr-only">{p.done ? " (done)" : " (not yet)"}</span>
          </li>
        ))}
      </ul>

      {controls}
      {panels}
    </section>
  );
}

function PanelHead({ eyebrow, title, onClose }: { eyebrow: string; title: string; onClose: () => void }) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className={cn(overline, "text-orbit-blue")}>{eyebrow}</p>
        <h2 className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">{title}</h2>
      </div>
      <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-1 inline-flex h-11 w-11 flex-none items-center justify-center rounded-md text-orbit-muted hover:text-orbit-ink">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}

function AskPanel({ open, draft, program, pending, onClose, onAsked }: { open: boolean; draft: AskDraft; program: string; pending: boolean; onClose: () => void; onAsked: () => void }) {
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const id = useId();
  // Each time the panel opens it starts from the draft again.
  useEffect(() => {
    if (open) {
      setSubject(draft.subject);
      setBody(draft.body);
    }
  }, [open, draft.subject, draft.body]);

  const mailto = `mailto:${draft.to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <OrbitPanel open={open} onClose={onClose} label="Ask the program">
      <PanelHead eyebrow="Ask the program" title="A question for campus" onClose={onClose} />
      <p className="text-[14px] text-orbit-text">
        {program} runs the selection and sets the internal deadline. This is a starting draft. Change anything, then open it in your own mail and send it from there. Prospera does not send it.
      </p>
      <div className="flex flex-col gap-1">
        <span className={cn(overline, "text-orbit-muted")}>To</span>
        <span className="text-[15px] text-orbit-ink">{draft.to}</span>
      </div>
      <label htmlFor={`${id}-subject`} className="flex flex-col gap-1">
        <span className={cn(overline, "text-orbit-muted")}>Subject</span>
        <input id={`${id}-subject`} type="text" className={field} value={subject} maxLength={160} autoComplete="off" onChange={(e) => setSubject(e.target.value)} />
      </label>
      <label htmlFor={`${id}-body`} className="flex flex-col gap-1">
        <span className={cn(overline, "text-orbit-muted")}>Message</span>
        <textarea id={`${id}-body`} className={area} value={body} maxLength={4000} onChange={(e) => setBody(e.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <a href={mailto} className={primary}>
          Open in my mail
        </a>
        <button type="button" className={button} disabled={pending} onClick={onAsked}>
          Mark as asked
        </button>
        <button type="button" className={quiet} onClick={onClose}>
          Cancel
        </button>
      </div>
      <p className="flex items-center gap-2 text-[13px] text-orbit-muted">
        Mark it as asked once it has gone, and record the answer here when it comes.
        <HelpMark about="Why you have to mark it" align="end">Prospera cannot see whether the message was sent or answered.</HelpMark>
      </p>
    </OrbitPanel>
  );
}

function RecordPanel({
  open,
  program,
  sponsorDate,
  canClear,
  pending,
  onClose,
  onRecord,
  onClear,
}: {
  open: boolean;
  program: string;
  sponsorDate: string | null;
  canClear: boolean;
  pending: boolean;
  onClose: () => void;
  onRecord: (state: CheckState, extra?: { reportedDue?: string; note?: string | null }) => void;
  onClear: () => void;
}) {
  const [due, setDue] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  useEffect(() => {
    if (open) {
      setDue("");
      setNote("");
      setProblem(null);
    }
  }, [open]);

  const extra = () => ({ note: note.trim() || null });
  const save = () => {
    if (!due) {
      setProblem("Enter the date the program gave.");
      return;
    }
    setProblem(null);
    // The server checks the date again: it must be a real day, not passed, and before the sponsor's.
    onRecord("known", { reportedDue: due, ...extra() });
  };

  return (
    <OrbitPanel open={open} onClose={onClose} label="Record what the program said">
      <PanelHead eyebrow="Record what they said" title="What did the program say?" onClose={onClose} />
      <p className="text-[14px] text-orbit-text">
        Save what {program} told you. The date is theirs to set, so Prospera does not suggest one.{sponsorDate ? ` The sponsor’s own date is ${dayWord(sponsorDate)}.` : ""}
      </p>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label htmlFor={`${id}-due`} className="flex flex-col gap-1">
          <span className={cn(overline, "text-orbit-muted")}>Internal deadline</span>
          <input id={`${id}-due`} type="date" className={cn(field, "max-w-[240px]")} value={due} max={sponsorDate ?? undefined} aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${id}-problem` : undefined} onChange={(e) => setDue(e.target.value)} />
        </label>
        {problem ? (
          <p id={`${id}-problem`} role="alert" className="text-[14px] text-orbit-red">
            {problem}
          </p>
        ) : null}
        <label htmlFor={`${id}-note`} className="flex flex-col gap-1">
          <span className={cn(overline, "text-orbit-muted")}>A note for the team (optional)</span>
          <input id={`${id}-note`} type="text" className={field} value={note} maxLength={500} autoComplete="off" placeholder="Who said it, or anything else worth keeping" onChange={(e) => setNote(e.target.value)} />
        </label>
        <div>
          <button type="submit" className={primary} disabled={pending}>
            Save this deadline
          </button>
        </div>
      </form>
      <div className="flex flex-col gap-2 border-t border-orbit-rule pt-4">
        <p className="text-[14px] text-orbit-text">Or, if there is no date to save:</p>
        <div className="flex flex-wrap gap-x-3 gap-y-2">
          <button type="button" className={button} disabled={pending} onClick={() => onRecord("passed", extra())}>
            It has already passed
          </button>
          <button type="button" className={button} disabled={pending} onClick={() => onRecord("none", extra())}>
            No selection is planned
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3">
        {canClear ? (
          <button type="button" className={quiet} disabled={pending} onClick={onClear}>
            Clear the record
          </button>
        ) : null}
        <button type="button" className={quiet} onClick={onClose}>
          Cancel
        </button>
      </div>
    </OrbitPanel>
  );
}
