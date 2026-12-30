"use client";

/**
 * My record in the Investigator view (investigator plan, step 7): the
 * person's papers, grants and studies, each corrected and put back in its
 * own row, and what Today's funding shows as a result.
 *
 * The screen holds no rules of its own: which answers a field takes, what
 * the source says, what a change affects and who sees it all come in the
 * page's model (`me-record.ts`), and the server checks every answer again.
 * After a save or an undo the pages are read again from the server, so what
 * is shown is what is kept.
 */
import Link from "next/link";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { saveCorrectionAction, undoCorrectionAction } from "@/app/actions/orbit-record-actions";
import { button, field, fold, foldSummary, lines, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import type { FundingLine, MeRecord } from "@/lib/orbit/investigator/me-record";
import { investigatorPath, isViewAs } from "@/lib/orbit/links/paths";
import type { RecordChange, RecordForm, RecordList, RecordRow } from "@/lib/orbit/record/model";
import type { CorrectionField, RecordKind } from "@/lib/orbit/record/rules";
import { cn } from "@/lib/utils/cn";

const FIRST = 10;
const MORE = 20;
const NOTE_MAX = 600;
const ADD_MAX = 300;

type Tab = RecordKind | "changes";
type Saving = { token: string; pending: boolean; write: ReturnType<typeof useOrbitWrite>["write"] };

const label = "block text-[14px] text-orbit-text";
const chip = "inline-flex min-h-[44px] items-center rounded-full border px-[17px] text-[14.5px] font-[560]";
const WORD: Record<RecordKind, string> = { paper: "paper", grant: "grant", trial: "study" };
/** Where a change shows once it is saved. */
const SAVED: Record<RecordKind, string> = { grant: "Saved. Today and My research use it now.", paper: "Saved. My research uses it now.", trial: "Saved. My research uses it now." };
const UNDONE = "Undone. Your pages show the source’s value again.";

/** Puts the person back where they were once a form closes: its button is gone. */
const focusOn = (id: string) => setTimeout(() => document.getElementById(id)?.focus(), 0);

function Original({ href }: { href: string | null }) {
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[28px] items-center text-orbit-blue underline underline-offset-4 max-[900px]:min-h-[44px]">
      See the original<span className="sr-only"> (opens in a new tab)</span>
    </a>
  ) : null;
}

/** The form under one record: what is wrong, the right answer, what the source says, what it changes. */
function Fix({ page, row, saving, onDone }: { page: MeRecord; row: RecordRow; saving: Saving; onDone: () => void }) {
  const { token, pending, write } = saving;
  const id = useId();
  const [fieldKey, setFieldKey] = useState<CorrectionField | null>(null);
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const forms = page.forms[row.kind];
  const form = forms.find((f) => f.field === fieldKey) ?? null;
  const said = form ? row.source[form.field] : undefined;
  const ready = form != null && (form.input === "confirm" || (form.input === "note" ? note.trim().length > 0 : value.trim().length > 0 && value !== row.now[form.field]));

  const pick = (f: RecordForm) => {
    setFieldKey(f.field);
    // A date starts from the one on the record; a choice starts empty, so that saving is always a decision.
    setValue(f.input === "date" ? (row.now[f.field] ?? "") : "");
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!form || !ready) return;
    const plain = form.input === "confirm" || form.input === "note";
    write(
      () => saveCorrectionAction({ token, kind: row.kind, key: row.key, field: form.field, value: plain ? null : value, note: note.trim() || null }),
      (res) => {
        onDone();
        return {
          message: form.input === "note" ? "Saved. Nothing on your pages changes until the Atlas team has looked at it." : SAVED[row.kind],
          undo: () => write(() => undoCorrectionAction({ token, id: res.id }), () => ({ message: UNDONE })),
        };
      },
    );
  };

  return (
    <form onSubmit={save} data-record-fix className="mt-3.5 rounded-[10px] bg-orbit-raised p-[clamp(16px,2vw,26px)]">
      <fieldset className="m-0 border-0 p-0">
        <legend className={cn(overline, "p-0 text-orbit-text")}>What is wrong?</legend>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {forms.map((f) => (
            <button key={f.field} type="button" aria-pressed={f.field === fieldKey} onClick={() => pick(f)} className={cn(chip, f.field === fieldKey ? "border-orbit-ink bg-orbit-ground text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-ink")}>
              {f.word}
            </button>
          ))}
        </div>
      </fieldset>

      {form ? (
        <div className="mt-5 grid gap-x-14 gap-y-6 min-[901px]:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-4">
            {form.input === "date" ? (
              <div>
                <label htmlFor={`${id}-value`} className={label}>
                  It should say
                </label>
                <input id={`${id}-value`} type="date" value={value} onChange={(e) => setValue(e.target.value)} className={cn(field, "mt-1.5 max-w-[240px] [color-scheme:dark]")} />
              </div>
            ) : form.input === "choice" ? (
              <fieldset className="m-0 border-0 p-0">
                <legend className={cn(label, "p-0")}>It should say</legend>
                {form.choices.map((c) => {
                  const current = c.value === row.now[form.field];
                  return (
                    <label key={c.value} className={cn("flex min-h-[44px] items-center gap-2.5 text-[15px]", current ? "text-orbit-muted" : "cursor-pointer text-orbit-ink")}>
                      <input type="radio" name={`${id}-choice`} value={c.value} checked={value === c.value} disabled={current} onChange={() => setValue(c.value)} className="size-[18px] flex-none accent-orbit-blue" />
                      <span>
                        {c.word}
                        {current ? " (what it says now)" : null}
                      </span>
                    </label>
                  );
                })}
              </fieldset>
            ) : form.input === "confirm" ? (
              <p className="text-[15px] text-orbit-ink">You are saying this {WORD[row.kind]} is not yours.</p>
            ) : null}
            {said || row.href ? (
              <p className="text-[14px] leading-normal text-orbit-text">
                {said ? (
                  <>
                    {form.source}: <b className="font-semibold text-orbit-ink">{said}</b>.{" "}
                  </>
                ) : null}
                <Original href={row.href} />
              </p>
            ) : null}
            <div>
              <label htmlFor={`${id}-note`} className={label}>
                {form.input === "note" ? "What is wrong?" : "Anything the person checking should know (optional)"}
              </label>
              <textarea id={`${id}-note`} value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} className={cn(lines, "mt-1.5")} />
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-2">
            <p className={cn(overline, "text-orbit-text")}>What this changes</p>
            <p className="text-[15.5px] leading-normal text-orbit-ink">{form.affects}</p>
            <p className="text-[14px] leading-normal text-orbit-text">{page.waits}</p>
            <p className="text-[14px] leading-normal text-orbit-text">{page.who}</p>
            <div className="mt-2.5 flex flex-wrap gap-3">
              <button type="submit" disabled={pending || !ready} className={primary}>
                Save this change
              </button>
              <button type="button" onClick={onDone} className={button}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </form>
  );
}

/** Asking for a record that is missing. Nothing shows until Atlas adds it, and the form says so. */
function Add({ page, kind, list, saving }: { page: MeRecord; kind: RecordKind; list: RecordList; saving: Saving }) {
  const { token, pending, write } = saving;
  const id = useId();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const close = () => {
    setOpen(false);
    setValue("");
    setNote("");
    focusOn(`${id}-open`);
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    write(
      () => saveCorrectionAction({ token, kind, key: null, field: "add", value: value.trim(), note: note.trim() || null }),
      (res) => {
        close();
        return { message: "Saved. It is listed under Your changes.", undo: () => write(() => undoCorrectionAction({ token, id: res.id }), () => ({ message: "Undone." })) };
      },
    );
  };

  if (!open)
    return (
      <button id={`${id}-open`} type="button" onClick={() => setOpen(true)} className={cn(button, "mt-4")}>
        Add a missing {WORD[kind]}
      </button>
    );
  return (
    <form onSubmit={save} data-record-add className="mt-4 grid gap-x-14 gap-y-5 rounded-[10px] bg-orbit-raised p-[clamp(16px,2vw,26px)] min-[901px]:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-4">
        <div>
          <label htmlFor={`${id}-what`} className="block text-[15px] font-semibold text-orbit-ink">
            {list.addLabel}
          </label>
          <p id={`${id}-hint`} className="mt-0.5 text-[14px] text-orbit-text">
            {list.addHint}
          </p>
          <input id={`${id}-what`} type="text" autoFocus value={value} maxLength={ADD_MAX} aria-describedby={`${id}-hint`} autoComplete="off" onChange={(e) => setValue(e.target.value)} className={cn(field, "mt-1.5")} />
        </div>
        <div>
          <label htmlFor={`${id}-note`} className={label}>
            Anything the person checking should know (optional)
          </label>
          <textarea id={`${id}-note`} value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} className={cn(lines, "mt-1.5")} />
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <p className={cn(overline, "text-orbit-text")}>What this changes</p>
        <p className="text-[15.5px] leading-normal text-orbit-ink">{page.later}</p>
        <p className="text-[14px] leading-normal text-orbit-text">{page.who}</p>
        <div className="mt-2.5 flex flex-wrap gap-3">
          <button type="submit" disabled={pending || !value.trim()} className={primary}>
            Save this request
          </button>
          <button type="button" onClick={close} className={button}>
            Cancel
          </button>
        </div>
      </div>
    </form>
  );
}

function Row({ page, row, open, canSave, saving, onOpen }: { page: MeRecord; row: RecordRow; open: boolean; canSave: boolean; saving: Saving; onOpen: (key: string | null) => void }) {
  const id = useId();
  const made = page.made[`${row.kind}:${row.key}`] ?? [];
  return (
    <li data-record-row={row.key} className="border-b border-orbit-rule py-3.5">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
        <div className="min-w-0 flex-[1_1_340px]">
          <p className={cn("break-words text-[16px] font-semibold leading-snug", row.notMine ? "text-orbit-muted line-through" : "text-orbit-ink")}>{row.title}</p>
          {row.meta ? <p className="mt-0.5 break-words text-[13.5px] text-orbit-muted">{row.meta}</p> : null}
        </div>
        {row.notMine ? null : (
          <div className="flex-[0_1_250px] text-[14px] leading-snug">
            <p className="text-orbit-text">{row.facts[0]}</p>
            <p className={cn("mt-0.5", row.ahead ? "text-orbit-ink" : "text-orbit-muted")}>{row.facts[1]}</p>
          </div>
        )}
        {canSave && !row.notMine ? (
          <button id={`${id}-fix`} type="button" aria-expanded={open} onClick={() => onOpen(open ? null : row.key)} className={cn(button, "min-w-[84px] flex-none")}>
            {open ? "Close" : "Fix"}
            <span className="sr-only">: {row.title}</span>
          </button>
        ) : null}
      </div>
      {made.map((c) => (
        <div key={c.id} data-record-made={c.id} className="mt-1 flex flex-wrap items-center gap-x-4 text-[14px] text-orbit-text">
          <p>
            <span className="font-[560] text-orbit-violet">{row.mark ?? "Your change"}.</span> {c.line}
          </p>
          {isViewAs(saving.token) ? null : <button type="button" disabled={saving.pending} onClick={() => saving.write(() => undoCorrectionAction({ token: saving.token, id: c.id }), () => ({ message: UNDONE }))} className={quiet}>
            Undo<span className="sr-only">: {row.title}</span>
          </button>}
        </div>
      ))}
      {open ? (
        <Fix
          page={page}
          row={row}
          saving={saving}
          onDone={() => {
            onOpen(null);
            focusOn(`${id}-fix`);
          }}
        />
      ) : null}
    </li>
  );
}

/** What Today's funding shows from the list of grants as it stands. */
function OnToday({ funding, today }: { funding: { lines: FundingLine[]; note: string | null }; today: string }) {
  return (
    <section aria-labelledby="record-today" data-record-funding className="mt-7 rounded-[10px] border border-orbit-line px-[clamp(16px,2vw,26px)] py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6">
        <h2 id="record-today" className={cn(overline, "text-orbit-blue")}>
          What Today shows from these grants
        </h2>
        <Link href={today} prefetch={false} className={quiet}>
          See it on Today
        </Link>
      </div>
      <ul>
        {funding.lines.map((l) => (
          <li key={l.id} data-funding-line={l.id} className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-0.5 border-t border-orbit-rule py-2.5 text-[15px]">
            <span className="min-w-0 break-words text-orbit-text">{l.title}</span>
            <span>
              <span className={cn("font-semibold", l.now ? "text-orbit-ink" : "text-orbit-muted")}>{l.now ?? "Not shown"}</span>
              {l.was ? <span className="text-[14px] text-orbit-violet"> · before your changes: {l.was}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      {funding.note ? <p className="border-t border-orbit-rule pt-2.5 text-[14px] text-orbit-text">{funding.note}</p> : null}
    </section>
  );
}

function Rows({ page, kind, list, canSave, saving, children }: { page: MeRecord; kind: RecordKind; list: RecordList; canSave: boolean; saving: Saving; children?: ReactNode }) {
  const [shown, setShown] = useState(FIRST);
  const [open, setOpen] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? list.rows.filter((r) => words.every((w) => `${r.title} ${r.meta ?? ""} ${r.key}`.toLowerCase().includes(w))) : list.rows;
  const rows = found.slice(0, shown);
  const left = found.length - rows.length;

  return (
    <section aria-label={list.heading} data-record-list={kind}>
      {list.line ? <p className="max-w-[900px] pt-4 text-[14.5px] leading-normal text-orbit-text">{list.line}</p> : null}
      {list.rows.length > FIRST ? (
        <div className="max-w-[480px] pt-3">
          <label htmlFor={`record-${kind}-find`} className={label}>
            Find a {WORD[kind]}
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
            placeholder="Words from the title, journal or year"
            className={cn(field, "mt-1.5")}
          />
        </div>
      ) : null}
      {words.length ? (
        <p role="status" className="pt-3 text-[14.5px] text-orbit-text">
          {found.length ? `${found.length.toLocaleString("en-US")} of ${list.rows.length.toLocaleString("en-US")} match.` : "Nothing on your list matches that. If it is missing, you can ask for it to be added below."}
        </p>
      ) : null}
      {rows.length ? (
        <ul className="mt-3 border-t border-orbit-rule">
          {rows.map((r) => (
            <Row key={r.key} page={page} row={r} open={open === r.key} canSave={canSave} saving={saving} onOpen={setOpen} />
          ))}
        </ul>
      ) : null}
      {left > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
          <button type="button" onClick={() => setShown((n) => n + MORE)} className={button}>
            Show {Math.min(MORE, left)} more
          </button>
          <span className="text-[13.5px] text-orbit-muted">
            Showing {rows.length} of {found.length.toLocaleString("en-US")}
          </span>
        </div>
      ) : null}
      {canSave ? <Add page={page} kind={kind} list={list} saving={saving} /> : null}
      {children}
    </section>
  );
}

const STATE_LOOK: Record<RecordChange["state"], string> = { saved: "text-orbit-violet", sent: "text-orbit-violet", asked: "text-orbit-amber", accepted: "text-orbit-mint", declined: "text-orbit-amber", undone: "text-orbit-muted", replaced: "text-orbit-muted" };

function Changes({ changes, saving }: { changes: readonly RecordChange[]; saving: Saving }) {
  if (!changes.length) return <p className="pt-4 text-[15px] text-orbit-text">You have not changed anything yet.</p>;
  return (
    <section aria-label="Your changes" data-record-list="changes">
      <p className="pt-4 text-[14.5px] text-orbit-text">Newest first, with where each one stands.{isViewAs(saving.token) ? "" : " You can undo any that still stands."}</p>
      <ul className="mt-3 border-t border-orbit-rule">
        {changes.map((c) => (
          <li key={c.id} data-record-change={c.state} className="flex flex-wrap items-center gap-x-8 gap-y-2 border-b border-orbit-rule py-3.5">
            <div className="min-w-0 flex-[1_1_340px]">
              <p className={cn("break-words text-[16px] font-semibold leading-snug", c.canUndo ? "text-orbit-ink" : "text-orbit-text")}>{c.what}</p>
              {c.values ? <p className="mt-0.5 text-[14.5px] text-orbit-text">{c.values}</p> : null}
              {c.note ? <p className="mt-0.5 break-words text-[14px] text-orbit-muted">Your note: {c.note}</p> : null}
              <p className={cn("mt-1 text-[13.5px] font-[560]", STATE_LOOK[c.state])}>
                {c.when}. {c.stateLine}
              </p>
            </div>
            {c.canUndo && !isViewAs(saving.token) ? (
              <button type="button" disabled={saving.pending} onClick={() => saving.write(() => undoCorrectionAction({ token: saving.token, id: c.id }), () => ({ message: UNDONE }))} className={cn(button, "flex-none")}>
                Undo<span className="sr-only">: {c.what}</span>
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MeRecordScreen({ token, page }: { token: string; page: MeRecord }) {
  const saving: Saving = { token, ...useOrbitWrite() };
  const [tab, setTab] = useState<Tab>("grant");
  const canSave = page.cannotKeep == null && !isViewAs(token);
  const lists: Record<RecordKind, RecordList> = { paper: page.papers, grant: page.grants, trial: page.trials };
  const tabs: Array<[Tab, string, number]> = [
    ["paper", "Papers", page.papers.rows.length],
    ["grant", "Grants", page.grants.rows.length],
    ["trial", "Studies", page.trials.rows.length],
    ["changes", "Your changes", page.changes.length],
  ];

  return (
    <div data-me-record className="flex flex-col">
      <header className="flex flex-col gap-2.5 pb-7 pt-[clamp(18px,2.4vw,34px)]">
        <p className={cn(overline, "text-orbit-blue")}>My record</p>
        <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">{page.heading}</h1>
        <p className="max-w-[900px] text-orbit-lead text-orbit-text">{page.lead}</p>
      </header>

      {page.none ? (
        <div data-record-none className="border-t border-orbit-rule pt-5">
          <p className="max-w-[760px] text-[15px] text-orbit-text">{page.none}</p>
        </div>
      ) : (
        <>
          {page.cannotKeep ? (
            <p role="note" className="pb-4 text-[14.5px] text-orbit-amber">
              {page.cannotKeep}
            </p>
          ) : null}
          <div role="group" aria-label="Parts of your record" className="flex flex-wrap gap-x-1 border-b border-orbit-rule">
            {tabs.map(([key, word, count]) => (
              <button key={key} type="button" aria-pressed={key === tab} onClick={() => setTab(key)} className={cn("-mb-px inline-flex min-h-[46px] items-center gap-1.5 border-b-2 px-3 text-[15px] font-[560] hover:text-orbit-ink", key === tab ? "border-orbit-blue text-orbit-ink" : "border-transparent text-orbit-text")}>
                {word}
                <span className="font-orbit-mono text-[12.5px] text-orbit-muted">{count.toLocaleString("en-US")}</span>
              </button>
            ))}
          </div>
          {tab === "changes" ? (
            <Changes changes={page.changes} saving={saving} />
          ) : (
            <Rows key={tab} page={page} kind={tab} list={lists[tab]} canSave={canSave} saving={saving}>
              {tab === "grant" && page.funding ? <OnToday funding={page.funding} today={investigatorPath(token, "for-you")} /> : null}
            </Rows>
          )}

          <details data-record-steps className={cn(fold, "mt-10 border-b")}>
            <summary className={foldSummary}>
              <span aria-hidden="true" className="text-orbit-muted group-open:rotate-90">
                ›
              </span>
              What happens to a change you make
            </summary>
            <ol className="grid gap-x-8 gap-y-5 pb-4 pt-1 min-[620px]:grid-cols-2 min-[1100px]:grid-cols-4">
              {page.steps.map((s, i) => (
                <li key={s.head}>
                  <p className="text-[15.5px] font-semibold text-orbit-ink">
                    {i + 1}. {s.head}
                  </p>
                  <p className="mt-1 text-[14px] leading-normal text-orbit-text">{s.text}</p>
                </li>
              ))}
            </ol>
            <p className="pb-4 text-[14px] text-orbit-text">{page.who}</p>
          </details>
        </>
      )}
    </div>
  );
}
