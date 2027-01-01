"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { addPersonNoteAction, logPersonCallAction } from "@/app/actions/orbit-people-actions";
import { movePipelineStageAction, setPipelineStepAction, undoPipelineStageAction, undoPipelineStepAction } from "@/app/actions/orbit-pipeline-actions";
import { button, field, fold, foldSummary, labelled, lines as linesField, overline, primary, quiet, td, th } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { OrbitPanel } from "@/components/orbit/orbit-panel";
import { countOf } from "@/lib/orbit/dates";
import { ORBIT_LABELS, ORBIT_ROOT } from "@/lib/orbit/paths";
import { LOG_ON_NOTICE_MAX, LOG_ON_PERSON_MAX, suggestPerson, type DateRow, type Move, type PipelineColumn, type PipelinePage, type PipelineRow, type Tone } from "@/lib/orbit/pipeline/model";
import { OfficeConversation } from "@/components/orbit/talk/office-messages";
import type { OfficeTalk } from "@/lib/orbit/talk/model";
import { keyOf } from "@/lib/orbit/talk/words";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/** Rows of the Outcome column shown at first. It only ever grows. */
export const OUTCOME_STEP = 12;

/** Where the person has it under their Pursuits, so a checklist reaches them. The server checks again. */
const SHARES: ReadonlySet<PipelineRow["state"]> = new Set(["interested", "developing", "submitted", "outcome"] as const);

const chip = "inline-flex min-h-[44px] items-center gap-2 rounded-[30px] border px-3.5 text-[14px] font-[560] hover:bg-orbit-raised";
const TONE_TEXT: Record<Tone, string> = { amber: "text-orbit-amber", mint: "text-orbit-mint", blue: "text-orbit-blue", violet: "text-orbit-violet", red: "text-orbit-red", muted: "text-orbit-muted" };
const link = "text-orbit-ink underline decoration-orbit-line underline-offset-4 hover:text-orbit-ink hover:decoration-orbit-ink";

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-1 inline-flex h-11 w-11 flex-none items-center justify-center rounded-md text-orbit-muted hover:text-orbit-ink">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
        <path d="M18 6 6 18M6 6l12 12" />
      </svg>
    </button>
  );
}

/** One match in a column. The whole row opens its panel. */
function RowButton({ row, waiting, onOpen }: { row: PipelineRow; /** They wrote, and nobody here has answered. */ waiting: boolean; onOpen: (id: string) => void }) {
  return (
    <li className="border-b border-orbit-rule">
      <button type="button" onClick={() => onOpen(row.id)} aria-haspopup="dialog" className="flex min-h-[44px] w-full flex-col gap-1 py-3.5 text-left hover:bg-orbit-raised">
        <span className="text-[16px] font-semibold leading-snug text-orbit-ink">{row.name}</span>
        <span className="text-[14px] leading-snug text-orbit-text">{row.title}</span>
        <span className={cn(overline, "pt-0.5", TONE_TEXT[row.tone])}>{row.stateWord}</span>
        <span className={cn("text-[13px]", row.late ? "text-orbit-amber" : "text-orbit-muted")}>{row.wait}</span>
        {row.next ? <span className="text-[13px] text-orbit-muted">{row.next}</span> : null}
        {waiting ? <span className="text-[13px] font-semibold text-orbit-mint">A message waits for an answer</span> : null}
      </button>
    </li>
  );
}

function Column({ column, talks, onOpen }: { column: PipelineColumn; talks: Readonly<Record<string, OfficeTalk>>; onOpen: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const capped = column.stage === "outcome" && !all && column.rows.length > OUTCOME_STEP;
  const rows = capped ? column.rows.slice(0, OUTCOME_STEP) : column.rows;
  const heading = `pipeline-${column.stage}`;
  return (
    <section aria-labelledby={heading} data-stage={column.stage} data-count={column.count} className="flex min-w-0 flex-col border-t border-orbit-line pt-3">
      <div className="flex items-center gap-3 border-b border-orbit-rule pb-2.5">
        <h2 id={heading} className="text-[17px] font-semibold text-orbit-ink">
          {column.word}
        </h2>
        <span className="rounded-full bg-orbit-raised px-2 py-0.5 font-orbit-mono text-[11px] text-orbit-text" aria-label={countOf(column.count, "match", "matches")}>
          {column.count}
        </span>
      </div>
      {rows.length ? (
        <ul className="flex flex-col">
          {rows.map((row) => (
            <RowButton key={row.id} row={row} waiting={Boolean(talks[keyOf(row)]?.waiting)} onOpen={onOpen} />
          ))}
        </ul>
      ) : (
        <p className="py-3 text-[14px] text-orbit-muted">Nobody here</p>
      )}
      {capped ? (
        <p className="pt-3">
          <button type="button" className={quiet} onClick={() => setAll(true)}>
            Show all {column.count}
          </button>
        </p>
      ) : null}
    </section>
  );
}

function DatesTable({ rows }: { rows: readonly DateRow[] }) {
  return (
    <table role="table" className="mt-4 w-full border-separate border-spacing-0 max-[900px]:block">
      <thead role="rowgroup" className="max-[900px]:hidden">
        <tr role="row">
          <th role="columnheader" scope="col" className={th}>Date</th>
          <th role="columnheader" scope="col" className={th}>What</th>
          <th role="columnheader" scope="col" className={th}>Who and which opportunity</th>
          <th role="columnheader" scope="col" className={th}>When</th>
        </tr>
      </thead>
      <tbody role="rowgroup" className="max-[900px]:block">
        {rows.map((row, i) => (
          <tr key={row.id} role="row" data-kind={row.kind} className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-3">
            <td role="cell" className={cn(td, "whitespace-nowrap font-semibold text-orbit-ink min-[901px]:w-[150px]")}>
              {rows[i - 1]?.month !== row.month ? <span className={cn(overline, "block pb-1 text-orbit-muted")}>{row.month}</span> : null}
              {row.day}
            </td>
            <td role="cell" data-l="What" className={cn(td, labelled, "min-[901px]:w-[190px]", row.office ? "text-orbit-amber" : "text-orbit-text")}>
              {row.word}
            </td>
            <td role="cell" className={td}>
              <Link href={row.href} className="text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4 max-[900px]:inline-flex max-[900px]:min-h-[44px] max-[900px]:items-center">
                {row.who} · {row.title}
              </Link>
              {row.text ? <span className="block text-[13px] text-orbit-muted">{row.text}</span> : null}
            </td>
            <td role="cell" data-l="When" className={cn(td, labelled, "whitespace-nowrap min-[901px]:w-[140px]", row.past ? "text-orbit-amber" : "text-orbit-muted")}>
              {row.past ? `Overdue, ${row.when}` : row.when}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One match: where it stands, what was said, the next step, and where it can go. */
function MatchPanel({ row, talk, pending, onClose, onMove, onStep }: { row: PipelineRow | null; talk: OfficeTalk | null; pending: boolean; onClose: () => void; onMove: (row: PipelineRow, move: Move) => void; onStep: (row: PipelineRow, text: string, date: string | null) => void }) {
  const [text, setText] = useState("");
  const [date, setDate] = useState("");
  const id = row?.id ?? null;
  const stepText = row?.step?.text ?? "";
  const stepDate = row?.step?.date ?? "";
  // The fields follow the record: a new row, or the same row after a save.
  useEffect(() => {
    setText(stepText);
    setDate(stepDate);
  }, [id, stepText, stepDate]);

  if (!row) return <OrbitPanel open={false} onClose={onClose} label="Match">{null}</OrbitPanel>;
  const unchanged = text.trim() === stepText && (text.trim() ? date === stepDate : true);

  return (
    <OrbitPanel open onClose={onClose} label={`${row.name} and ${row.title}`}>
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className={cn(overline, TONE_TEXT[row.tone])}>{row.stateWord}</p>
          <h2 className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
            {row.name} and {row.title}
          </h2>
        </div>
        <CloseButton onClose={onClose} />
      </div>

      <div className="flex flex-col gap-1 text-[15px] text-orbit-text">
        <p className={row.late ? "text-orbit-amber" : undefined}>{row.wait}.</p>
        {row.lines.map((l) => (
          <p key={l}>{l}</p>
        ))}
      </div>

      {row.thread.length ? (
        <section aria-label="What was said" className="flex flex-col gap-2 border-t border-orbit-rule pt-3.5">
          <p className={cn(overline, "text-orbit-muted")}>What was said</p>
          <ul className="flex flex-col gap-2.5">
            {row.thread.map((t, i) => (
              <li key={`${i}-${t.head}`} className="text-[14px] leading-normal">
                <span className="block text-orbit-muted">{t.head}</span>
                {t.body ? <span className="block whitespace-pre-wrap text-orbit-text">{t.body}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {talk ? (
        <section aria-label="Messages" className="flex flex-col gap-3 border-t border-orbit-rule pt-3.5">
          <p className={cn(overline, "text-orbit-muted")}>Messages in Prospera</p>
          <OfficeConversation talk={talk} tasks={SHARES.has(row.state)} />
        </section>
      ) : null}

      {row.canStep ? (
        <form
          className="flex flex-col gap-2.5 border-t border-orbit-rule pt-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!unchanged) onStep(row, text.trim(), text.trim() && date ? date : null);
          }}
        >
          <p className={cn(overline, "text-orbit-muted")}>Next step</p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-[1_1_260px] flex-col gap-1.5 text-[13px] text-orbit-muted">
              What comes next
              <input type="text" value={text} onChange={(e) => setText(e.target.value)} maxLength={120} autoComplete="off" className={field} />
            </label>
            <label className="flex flex-[0_1_180px] flex-col gap-1.5 text-[13px] text-orbit-muted">
              By
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={field} />
            </label>
          </div>
          <p className="flex items-center gap-2 text-[13px] text-orbit-muted">
            Clear the words to remove it.
            <HelpMark about="Where a step shows">A step with a day shows under By date as a follow-up.</HelpMark>
          </p>
          <div>
            <button type="submit" className={button} disabled={pending || unchanged}>
              {text.trim() || !stepText ? "Save the step" : "Remove the step"}
            </button>
          </div>
        </form>
      ) : null}

      {row.moves.length || row.outcomes.length ? (
        <section aria-label="Move it" className="flex flex-col gap-3 border-t border-orbit-rule pt-3.5">
          {row.outcomes.length ? (
            <>
              <p className={cn(overline, "text-orbit-muted")}>Record the outcome</p>
              <div className="flex flex-wrap gap-2.5">
                {row.outcomes.map((m) => (
                  <button key={m.id} type="button" className={button} disabled={pending} onClick={() => onMove(row, m)}>
                    {m.label}
                  </button>
                ))}
              </div>
            </>
          ) : null}
          {row.moves.length ? (
            <div className="flex flex-wrap gap-2.5">
              {row.moves.map((m) => (
                <button key={m.id} type="button" className={m.primary ? primary : button} disabled={pending} onClick={() => onMove(row, m)}>
                  {m.label}
                </button>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <div className="flex flex-wrap gap-x-5 border-t border-orbit-rule pt-2">
        <Link href={row.matchHref} className={quiet}>
          Open the match
        </Link>
        <Link href={row.personHref} className={quiet}>
          {row.firstName}’s page
        </Link>
      </div>
    </OrbitPanel>
  );
}

/** A conversation, pasted and filed under a person. Nothing is read from anyone's mail. */
function LogPanel({ open, people, pending, onClose, onFile }: { open: boolean; people: PipelinePage["log"]; pending: boolean; onClose: () => void; onFile: (person: PipelinePage["log"][number], recipientId: string | null, note: string) => void }) {
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [place, setPlace] = useState("");
  useEffect(() => {
    if (!open) return;
    setNote("");
    setPicked(null);
    setPlace("");
  }, [open]);

  const guess = useMemo(() => suggestPerson(note, people), [note, people]);
  const personId = picked ?? guess ?? "";
  const person = people.find((p) => p.id === personId) ?? null;
  const chosen = person?.places.find((p) => p.recipientId === place) ?? null;
  const max = chosen ? LOG_ON_NOTICE_MAX : LOG_ON_PERSON_MAX;
  const length = note.trim().length;
  const over = length > max;

  if (!open) return <OrbitPanel open={false} onClose={onClose} label="Log a conversation">{null}</OrbitPanel>;

  return (
    <OrbitPanel open onClose={onClose} label="Log a conversation">
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className={cn(overline, "text-orbit-blue")}>{ORBIT_LABELS.pipeline}</p>
          <h2 className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">Log a conversation</h2>
        </div>
        <CloseButton onClose={onClose} />
      </div>

      {people.length ? (
        <form
          className="flex flex-col gap-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (person && length && !over) onFile(person, chosen?.recipientId ?? null, note.trim());
          }}
        >
          <p className="flex items-center gap-2 text-[15px] text-orbit-text">
            Paste an email or a note, and say whom it is about.
            <HelpMark about="What is kept">Only what you paste is kept. Prospera does not read your mail.</HelpMark>
          </p>
          <label className="flex flex-col gap-1.5 text-[13px] text-orbit-muted">
            The note
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={6} className={linesField} />
          </label>
          <p className={cn("text-[13px]", over ? "text-orbit-amber" : "text-orbit-muted")} role="status">
            {over ? `${chosen ? "A conversation filed on an opportunity" : "A note about a person"} holds ${max.toLocaleString("en-US")} characters. This has ${length.toLocaleString("en-US")}.` : `${length.toLocaleString("en-US")} of ${max.toLocaleString("en-US")} characters`}
          </p>
          <div className="grid gap-3 min-[901px]:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-[13px] text-orbit-muted">
              Person
              <select
                value={personId}
                onChange={(e) => {
                  setPicked(e.target.value);
                  setPlace("");
                }}
                className={field}
              >
                <option value="">Choose a person</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] text-orbit-muted">
              Opportunity
              <select value={chosen ? place : ""} onChange={(e) => setPlace(e.target.value)} disabled={!person} className={field}>
                <option value="">None in particular</option>
                {(person?.places ?? []).map((p) => (
                  <option key={p.recipientId} value={p.recipientId}>
                    {p.title} · {p.stateWord}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {picked == null && guess && person ? <p className="text-[13px] text-orbit-muted">This reads as being about {person.name}. Change the person if that is wrong.</p> : null}
          <p className="text-[13px] text-orbit-muted">{chosen ? "It is kept with that opportunity’s history, where the Outreach board shows it too." : "With no opportunity chosen, it is kept as a note on the person’s page, for this team only."}</p>
          <div>
            <button type="submit" className={primary} disabled={pending || !person || !length || over}>
              File it
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-2 text-[15px] text-orbit-text">
          <p>Nobody has a place on an opportunity yet, so there is no conversation to file here.</p>
          <p>
            A note about anyone can be added on their page, under{" "}
            <Link href={`${ORBIT_ROOT}/people`} className={link}>
              {ORBIT_LABELS.people}
            </Link>
            .
          </p>
        </div>
      )}
    </OrbitPanel>
  );
}

/**
 * Pipeline (spec section 9): every pursuit by stage, or by date. The rows
 * come from the server whole. A row opens its match, where the stage and the
 * next step can be changed. Each change goes through the action Outreach
 * uses, and the page is asked for again afterwards.
 */
export function PipelineScreen({ page, talks = {} }: { page: PipelinePage; /** Messages and checklists, by person and notice. Empty where they are not kept. */ talks?: Readonly<Record<string, OfficeTalk>> }) {
  const { pending, write } = useOrbitWrite();
  const [openId, setOpenId] = useState<string | null>(null);
  const [logging, setLogging] = useState(false);

  const rows = useMemo(() => [...page.columns.flatMap((c) => c.rows), ...page.parked], [page.columns, page.parked]);
  const open = openId ? (rows.find((r) => r.id === openId) ?? null) : null;

  const move = (row: PipelineRow, m: Move) => {
    const input = { recipientId: row.recipientId, opportunityId: row.opportunityId, stage: m.stage, outcome: m.outcome };
    write(
      () => movePipelineStageAction(input),
      (r) => {
        setOpenId(null);
        const { previous, stamp } = r;
        return { message: m.said, undo: previous && stamp ? () => write(() => undoPipelineStageAction({ recipientId: row.recipientId, opportunityId: row.opportunityId, stage: m.stage, stamp, previous }), () => ({ message: "Undone. It is back where it was." })) : undefined };
      },
    );
  };

  const step = (row: PipelineRow, text: string, date: string | null) => {
    const set = { text, date: text ? date : null };
    write(
      () => setPipelineStepAction({ recipientId: row.recipientId, opportunityId: row.opportunityId, ...set }),
      (r) => ({
        message: text ? `Next step saved for ${row.name}.` : `Next step removed for ${row.name}.`,
        undo: () => write(() => undoPipelineStepAction({ recipientId: row.recipientId, opportunityId: row.opportunityId, set, previous: r.previous }), () => ({ message: "Undone. The step is as it was." })),
      }),
    );
  };

  const file = (person: PipelinePage["log"][number], recipientId: string | null, note: string) => {
    const place = person.places.find((p) => p.recipientId === recipientId) ?? null;
    write(
      () => (recipientId ? logPersonCallAction({ investigatorId: person.id, recipientId, note }) : addPersonNoteAction({ investigatorId: person.id, body: note })),
      () => {
        setLogging(false);
        return { message: place ? `Filed under ${person.name}, ${place.title}.` : `Filed as a note about ${person.name}.` };
      },
    );
  };

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-4 pb-2.5 pt-[clamp(22px,2.8vw,42px)]">
        <p className={cn(overline, "text-orbit-blue")}>{page.overline}</p>
        <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">{page.headline}</h1>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
        <nav aria-label={`${ORBIT_LABELS.pipeline} views`} className="flex flex-wrap gap-2.5">
          <Link href={page.hrefs.stage} aria-current={page.view === "stage" ? "page" : undefined} className={cn(chip, page.view === "stage" ? "border-orbit-blue text-orbit-ink hover:text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-text")}>
            By stage
          </Link>
          <Link href={page.hrefs.dates} aria-current={page.view === "dates" ? "page" : undefined} className={cn(chip, page.view === "dates" ? "border-orbit-blue text-orbit-ink hover:text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-text")}>
            By date
          </Link>
        </nav>
        <span className="flex-1" />
        <button type="button" className={button} onClick={() => setLogging(true)} aria-haspopup="dialog">
          Log a conversation
        </button>
      </div>

      {page.notes.map((n) => (
        <p key={n} className="max-w-[860px] pt-3 text-[14px] text-orbit-amber">
          {n}
        </p>
      ))}

      {page.view === "stage" ? (
        <>
          <div className="mt-4 grid gap-x-[22px] gap-y-7 min-[901px]:grid-cols-5">
            {page.columns.map((c) => (
              <Column key={c.stage} column={c} talks={talks} onOpen={setOpenId} />
            ))}
          </div>
          {page.tally ? <p className="max-w-[860px] pt-6 text-[13px] text-orbit-muted">{page.tally}</p> : null}
          {page.parked.length ? (
            <details className={cn(fold, "mt-6 border-b")}>
              <summary className={foldSummary}>
                Parked
                <span className="rounded-full bg-orbit-raised px-2 py-0.5 font-orbit-mono text-[11px] text-orbit-text">{page.parked.length}</span>
              </summary>
              <p className="flex items-center gap-2 pb-1 text-[13px] text-orbit-muted">
                Set down for now.
                <HelpMark about="How a parked match counts">A parked match is not counted as an outcome.</HelpMark>
              </p>
              <ul className="grid gap-x-[22px] pb-3 min-[901px]:grid-cols-3">
                {page.parked.map((row) => (
                  <RowButton key={row.id} row={row} waiting={Boolean(talks[keyOf(row)]?.waiting)} onOpen={setOpenId} />
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : page.dates?.length ? (
        <DatesTable rows={page.dates} />
      ) : (
        <p className="pt-6 text-[15px] text-orbit-text">{page.datesEmpty ?? "No dates to show."}</p>
      )}

      <MatchPanel row={open} talk={open ? (talks[keyOf(open)] ?? null) : null} pending={pending} onClose={() => setOpenId(null)} onMove={move} onStep={step} />
      <LogPanel open={logging} people={page.log} pending={pending} onClose={() => setLogging(false)} onFile={file} />
    </div>
  );
}
