"use client";

/**
 * Your record (profile spec, section 12): the person's papers, grants and
 * studies as Prospera holds them, a way to say what is wrong with one, and
 * the changes they have made so far.
 *
 * Second person throughout. Before anything is saved the page says who will
 * see it and what it changes. After a save or an undo the page is read
 * again from the server, so what is shown is what is kept.
 *
 * The screen holds no rules of its own: which answers a field takes, what
 * the source says and what a change affects all come in the page's model
 * (`record/model.ts`), and the server checks every answer again.
 */
import { useId, useState, type FormEvent } from "react";
import { saveCorrectionAction, undoCorrectionAction } from "@/app/actions/orbit-record-actions";
import { pageTitle, sectionTitle } from "@/components/orbit/investigator/investigator-nav";
import { button, field, lines, primary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import type { RecordChange, RecordForm, RecordList, RecordPage, RecordRow } from "@/lib/orbit/record/model";
import type { CorrectionField, RecordKind } from "@/lib/orbit/record/rules";
import { cn } from "@/lib/utils/cn";

const FIRST = 10;
const MORE = 20;
const NOTE_MAX = 600;
const ADD_MAX = 300;

type Tab = RecordKind | "changes";
type Write = ReturnType<typeof useOrbitWrite>["write"];

/** The small label over a field or a step. Its own size: nothing on this page is set under 13px. */
const overline = "font-orbit-mono text-[13px] font-medium uppercase tracking-[0.05em]";
const chip = "inline-flex min-h-[44px] items-center rounded-full border px-4 text-[14.5px] font-[560]";

/** The form under one record: what is wrong, the right answer, what the source says, what it changes. */
function Fix({ token, page, row, forms, pending, write, onDone }: { token: string; page: RecordPage; row: RecordRow; forms: RecordForm[]; pending: boolean; write: Write; onDone: () => void }) {
  const id = useId();
  const [fieldKey, setFieldKey] = useState<CorrectionField | null>(null);
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const form = forms.find((f) => f.field === fieldKey) ?? null;

  const pick = (f: RecordForm) => {
    setFieldKey(f.field);
    // A date starts from the one on the record; a choice starts empty, so that saving is always a decision.
    setValue(f.input === "date" ? (row.now[f.field] ?? "") : "");
  };

  const ready = form != null && (form.input === "confirm" || (form.input === "note" ? note.trim().length > 0 : value.trim().length > 0 && value !== row.now[form.field]));
  const said = form ? row.source[form.field] : undefined;
  const shows = form != null && form.input !== "note";

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!form || !ready) return;
    write(
      () => saveCorrectionAction({ token, kind: row.kind, key: row.key, field: form.field, value: form.input === "confirm" || form.input === "note" ? null : value, note: note.trim() || null }),
      (res) => {
        onDone();
        return {
          message: shows ? "Saved. Your page shows it now, marked as your change." : "Saved. Nothing on your page changes until the Atlas team has looked at it.",
          undo: () => write(() => undoCorrectionAction({ token, id: res.id }), () => ({ message: "Undone." })),
        };
      },
    );
  };

  return (
    <form onSubmit={save} data-record-fix className="mt-3 rounded-[10px] bg-orbit-raised p-[clamp(14px,2.4vw,22px)]">
      <fieldset className="m-0 border-0 p-0">
        <legend className={cn(overline, "p-0 text-orbit-muted")}>What is wrong?</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {forms.map((f) => {
            const on = f.field === fieldKey;
            return (
              <button key={f.field} type="button" aria-pressed={on} onClick={() => pick(f)} className={cn(chip, on ? "border-orbit-blue bg-orbit-ground text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-ink")}>
                {f.word}
              </button>
            );
          })}
        </div>
      </fieldset>

      {form ? (
        <div className="mt-5 grid gap-x-10 gap-y-5 min-[900px]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div>
            {form.input === "date" ? (
              <>
                <label htmlFor={`${id}-value`} className={cn(overline, "block text-orbit-muted")}>
                  What should it say?
                </label>
                <input id={`${id}-value`} type="date" value={value} onChange={(e) => setValue(e.target.value)} className={cn(field, "mt-2 max-w-[260px] [color-scheme:dark]")} />
              </>
            ) : form.input === "choice" ? (
              <fieldset className="m-0 border-0 p-0">
                <legend className={cn(overline, "p-0 text-orbit-muted")}>What should it say?</legend>
                <div className="mt-1">
                  {form.choices.map((c) => {
                    const current = c.value === row.now[form.field];
                    return (
                      <label key={c.value} className={cn("flex min-h-[44px] items-center gap-2.5 text-[15px]", current ? "text-orbit-muted" : "cursor-pointer text-orbit-ink")}>
                        <input type="radio" name={`${id}-choice`} value={c.value} checked={value === c.value} disabled={current} onChange={() => setValue(c.value)} className="size-[18px] flex-none accent-orbit-blue" />
                        <span>
                          {c.word}
                          {current ? <span className="text-[13.5px]"> (what it says now)</span> : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ) : form.input === "confirm" ? (
              <p className="m-0 text-[15px] leading-normal text-orbit-ink">You are saying this {row.kind === "trial" ? "study" : row.kind} is not yours.</p>
            ) : null}

            {said ? (
              <p className="mb-0 mt-3 text-[14px] leading-normal text-orbit-text">
                {form.source}: <b className="font-semibold text-orbit-ink">{said}</b>.{" "}
                {row.href ? (
                  <a href={row.href} target="_blank" rel="noopener noreferrer" className="text-orbit-blue underline underline-offset-4">
                    See the original<span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : null}
              </p>
            ) : row.href ? (
              <p className="mb-0 mt-3 text-[14px]">
                <a href={row.href} target="_blank" rel="noopener noreferrer" className="text-orbit-blue underline underline-offset-4">
                  See the original<span className="sr-only"> (opens in a new tab)</span>
                </a>
              </p>
            ) : null}

            <label htmlFor={`${id}-note`} className={cn(overline, "mt-5 block text-orbit-muted")}>
              {form.input === "note" ? "What is wrong?" : "Anything the person checking should know (optional)"}
            </label>
            <textarea id={`${id}-note`} value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} className={cn(lines, "mt-2")} />
          </div>

          <div>
            <p className={cn(overline, "m-0 text-orbit-muted")}>What this changes</p>
            <p className="mb-0 mt-2 text-[14.5px] leading-relaxed text-orbit-text">{form.affects}</p>
            <p className="mb-0 mt-2 text-[14.5px] leading-relaxed text-orbit-text">{page.waits}</p>
            <p className="mb-0 mt-4 text-[13.5px] leading-normal text-orbit-muted">{page.who}</p>
          </div>
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending || !ready} className={primary}>
          {page.saveWord}
        </button>
        <button type="button" onClick={onDone} className={button}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Asking for a record that is missing. Nothing shows until Atlas adds it, and the form says so. */
function Add({ token, page, kind, list, pending, write }: { token: string; page: RecordPage; kind: RecordKind; list: RecordList; pending: boolean; write: Write }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    write(
      () => saveCorrectionAction({ token, kind, key: null, field: "add", value: value.trim(), note: note.trim() || null }),
      (res) => {
        setOpen(false);
        setValue("");
        setNote("");
        return { message: "Saved. It is listed under Your changes.", undo: () => write(() => undoCorrectionAction({ token, id: res.id }), () => ({ message: "Undone." })) };
      },
    );
  };

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={cn(button, "mt-4")}>
        {list.addWord}
      </button>
    );
  return (
    <form onSubmit={save} data-record-add className="mt-4 rounded-[10px] bg-orbit-raised p-[clamp(14px,2.4vw,22px)]">
      <label htmlFor={`${id}-what`} className="block text-[15px] font-semibold text-orbit-ink">
        {list.addLabel}
      </label>
      <p id={`${id}-hint`} className="mb-0 mt-1 text-[14px] text-orbit-text">
        {list.addHint}
      </p>
      <input id={`${id}-what`} type="text" value={value} maxLength={ADD_MAX} aria-describedby={`${id}-hint`} autoComplete="off" onChange={(e) => setValue(e.target.value)} className={cn(field, "mt-2 max-w-[640px]")} />
      <label htmlFor={`${id}-note`} className={cn(overline, "mt-4 block text-orbit-muted")}>
        Anything the person checking should know (optional)
      </label>
      <textarea id={`${id}-note`} value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} className={cn(lines, "mt-2 max-w-[640px]")} />
      <p className="mb-0 mt-3 max-w-[640px] text-[14.5px] leading-relaxed text-orbit-text">{page.later}</p>
      <p className="mb-0 mt-2 max-w-[640px] text-[13.5px] leading-normal text-orbit-muted">{page.who}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending || !value.trim()} className={primary}>
          {page.saveWord}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={button}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Rows({ token, page, kind, list, canSave, pending, write, toChanges }: { token: string; page: RecordPage; kind: RecordKind; list: RecordList; canSave: boolean; pending: boolean; write: Write; toChanges: () => void }) {
  const [shown, setShown] = useState(FIRST);
  const [open, setOpen] = useState<string | null>(null);
  const [find, setFind] = useState("");
  // A long list can be searched by any words of a title, a journal, a number or a year.
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? list.rows.filter((r) => words.every((w) => `${r.title} ${r.meta ?? ""} ${r.key}`.toLowerCase().includes(w))) : list.rows;
  const rows = found.slice(0, shown);
  const left = found.length - rows.length;
  const word = kind === "paper" ? "paper" : kind === "grant" ? "grant" : "study";

  return (
    <section aria-labelledby={`record-${kind}-heading`} data-record-list={kind}>
      <h2 id={`record-${kind}-heading`} className={sectionTitle}>
        {list.heading}
      </h2>
      {list.line ? <p className="mb-0 mt-1.5 max-w-[760px] text-[14.5px] leading-normal text-orbit-text">{list.line}</p> : null}

      {list.rows.length > FIRST ? (
        <div className="mt-4 max-w-[480px]">
          <label htmlFor={`record-${kind}-find`} className={cn(overline, "block text-orbit-muted")}>
            Find a {word}
          </label>
          <input
            id={`record-${kind}-find`}
            type="search"
            value={find}
            autoComplete="off"
            onChange={(e) => {
              setFind(e.target.value);
              setShown(FIRST);
            }}
            placeholder="Words from the title, the journal or the year"
            className={cn(field, "mt-2")}
          />
        </div>
      ) : null}
      {words.length && !found.length ? (
        <p role="status" className="mb-0 mt-3 text-[14.5px] text-orbit-text">
          Nothing on your list matches that. If it is missing, you can ask for it to be added below.
        </p>
      ) : null}

      {rows.length ? (
        <ul className="m-0 mt-4 list-none border-t border-orbit-rule p-0">
          {rows.map((r) => {
            const on = open === r.key;
            return (
              <li key={r.key} data-record-row={r.key} className="border-b border-orbit-rule py-3.5">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                  <div className="min-w-0 flex-[1_1_340px]">
                    <p className={cn("m-0 text-[16px] font-semibold leading-snug", r.notMine ? "text-orbit-muted line-through" : "text-orbit-ink")}>{r.title}</p>
                    {r.meta ? <p className="mb-0 mt-0.5 break-words text-[13.5px] text-orbit-muted">{r.meta}</p> : null}
                    {r.notMine ? (
                      <p data-record-mark className="mb-0 mt-1 text-[13.5px] font-[560] text-orbit-violet">
                        You said this is not yours. {r.mark}.
                      </p>
                    ) : r.mark ? (
                      <p data-record-mark className="mb-0 mt-1 text-[13.5px] font-[560] text-orbit-violet">
                        {r.mark}
                      </p>
                    ) : null}
                  </div>
                  {r.notMine ? null : (
                    <div className="flex-[0_1_250px] text-[14px] leading-snug">
                      <p className="m-0 text-orbit-text">{r.facts[0]}</p>
                      <p className={cn("mb-0 mt-0.5", r.ahead ? "text-orbit-ink" : "text-orbit-muted")}>{r.facts[1]}</p>
                    </div>
                  )}
                  {r.notMine ? (
                    <button type="button" onClick={toChanges} className={cn(quiet, "flex-none")}>
                      See your changes
                    </button>
                  ) : canSave ? (
                    <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : r.key)} className={cn(button, "min-w-[84px] flex-none")}>
                      {on ? "Close" : "Fix"}
                      <span className="sr-only">: {r.title}</span>
                    </button>
                  ) : null}
                </div>
                {on ? <Fix token={token} page={page} row={r} forms={page.forms[kind]} pending={pending} write={write} onDone={() => setOpen(null)} /> : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {left > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          <button type="button" onClick={() => setShown((n) => n + MORE)} className={button}>
            Show {Math.min(MORE, left)} more
          </button>
          <span className="text-[13.5px] text-orbit-muted">
            Showing {rows.length} of {found.length}
          </span>
        </div>
      ) : null}

      {canSave ? <Add token={token} page={page} kind={kind} list={list} pending={pending} write={write} /> : null}
    </section>
  );
}

const STATE_LOOK: Record<RecordChange["state"], string> = { saved: "text-orbit-violet", sent: "text-orbit-violet", asked: "text-orbit-amber", accepted: "text-orbit-mint", declined: "text-orbit-amber", undone: "text-orbit-muted", replaced: "text-orbit-muted" };

function Changes({ token, page, pending, write }: { token: string; page: RecordPage; pending: boolean; write: Write }) {
  return (
    <section aria-labelledby="record-changes-heading" data-record-list="changes">
      <h2 id="record-changes-heading" className={sectionTitle}>
        Your changes
      </h2>
      {page.changes.length ? (
        <>
          <p className="mb-0 mt-1.5 max-w-[760px] text-[14.5px] leading-normal text-orbit-text">Everything you have changed, newest first, and where each one stands. You can undo any that still stands.</p>
          <ul className="m-0 mt-4 list-none border-t border-orbit-rule p-0">
            {page.changes.map((c) => (
              <li key={c.id} data-record-change={c.state} className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-orbit-rule py-3.5">
                <div className="min-w-0 flex-[1_1_360px]">
                  <p className={cn("m-0 text-[16px] font-semibold leading-snug", c.canUndo ? "text-orbit-ink" : "text-orbit-text")}>{c.what}</p>
                  {c.values ? <p className="mb-0 mt-0.5 text-[14.5px] text-orbit-text">{c.values}</p> : null}
                  {c.note ? <p className="mb-0 mt-0.5 text-[14px] text-orbit-muted">Your note: {c.note}</p> : null}
                  <p className={cn("mb-0 mt-1 text-[13.5px] font-[560]", STATE_LOOK[c.state])}>
                    {c.when}. {c.stateLine}
                  </p>
                </div>
                {c.canUndo ? (
                  <button type="button" disabled={pending} onClick={() => write(() => undoCorrectionAction({ token, id: c.id }), () => ({ message: "Undone. Your page shows the source’s value again." }))} className={cn(button, "flex-none")}>
                    Undo<span className="sr-only">: {c.what}</span>
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mb-0 mt-3 border-t border-orbit-rule pt-3 text-[15px] text-orbit-text">You have not changed anything yet.</p>
      )}
    </section>
  );
}

export function RecordScreen({ token, page }: { token: string; page: RecordPage }) {
  const { pending, write } = useOrbitWrite();
  const [tab, setTab] = useState<Tab>("grant");
  const canSave = page.cannotKeep == null;
  const tabs: Array<{ key: Tab; word: string; count: number }> = [
    { key: "paper", word: "Papers", count: page.papers.rows.length },
    { key: "grant", word: "Grants", count: page.grants.rows.length },
    { key: "trial", word: "Studies", count: page.trials.rows.length },
    { key: "changes", word: "Your changes", count: page.changes.length },
  ];
  const lists: Record<RecordKind, RecordList> = { paper: page.papers, grant: page.grants, trial: page.trials };

  return (
    <div data-record>
      <p className={cn(overline, "m-0 text-orbit-blue")}>Your record</p>
      <h1 className={cn(pageTitle, "mt-2")}>{page.heading}</h1>
      <p className="mb-0 mt-4 max-w-[720px] text-[17px] leading-relaxed text-orbit-text">{page.lead}</p>

      {page.none ? (
        <p data-record-none className="mb-0 mt-8 max-w-[720px] border-t border-orbit-rule pt-4 text-[16px] leading-relaxed text-orbit-ink">
          {page.none}
        </p>
      ) : (
        <>
          <ol className="m-0 mt-8 grid list-none gap-x-8 gap-y-5 border-y border-orbit-rule p-0 py-5 min-[620px]:grid-cols-2 min-[1100px]:grid-cols-4">
            {page.steps.map((s, i) => (
              <li key={s.head}>
                <p className={cn(overline, "m-0 text-orbit-muted")}>Step {i + 1}</p>
                <p className="mb-0 mt-1 text-[16px] font-semibold text-orbit-ink">{s.head}</p>
                <p className="mb-0 mt-1 text-[14px] leading-normal text-orbit-text">{s.text}</p>
              </li>
            ))}
          </ol>
          <p data-record-who className="mb-0 mt-4 max-w-[760px] text-[14.5px] leading-normal text-orbit-text">
            {page.who}
          </p>
          {page.cannotKeep ? (
            <p role="note" className="mb-0 mt-3 max-w-[760px] text-[14.5px] text-orbit-amber">
              {page.cannotKeep}
            </p>
          ) : null}

          <div role="group" aria-label="Parts of your record" className="-mx-1 mt-8 flex flex-wrap gap-x-1 border-b border-orbit-rule">
            {tabs.map((t) => {
              const on = t.key === tab;
              return (
                <button key={t.key} type="button" aria-pressed={on} onClick={() => setTab(t.key)} className={cn("-mb-px inline-flex min-h-[44px] items-center gap-2 border-b-2 px-3 text-[15px] font-[560] hover:text-orbit-ink", on ? "border-orbit-blue text-orbit-ink" : "border-transparent text-orbit-text")}>
                  {t.word}
                  <span className="font-orbit-mono text-[13px] text-orbit-muted">{t.count.toLocaleString("en-US")}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-7">
            {tab === "changes" ? <Changes token={token} page={page} pending={pending} write={write} /> : <Rows key={tab} token={token} page={page} kind={tab} list={lists[tab]} canSave={canSave} pending={pending} write={write} toChanges={() => setTab("changes")} />}
          </div>
        </>
      )}
    </div>
  );
}
