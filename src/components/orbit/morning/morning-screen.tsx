"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { closeSettledAction, recordSettledAction } from "@/app/actions/orbit-settled-actions";
import { changeMorningAction, remindMorningAction, saveMorningQuestionAction, undoMorningAction, undoMorningRecordAction } from "@/app/actions/orbit-morning-actions";
import { comparePeopleAction, setAsideNoticeAction, setTodayStageAction, shortlistNoticeAction, type ComparePerson } from "@/app/actions/orbit-today-actions";
import { MorningEditor } from "@/components/orbit/morning/morning-editor";
import { MorningNoticeRow } from "@/components/orbit/morning/morning-notice";
import { MorningReview, type QuestionDraft, type Review } from "@/components/orbit/morning/morning-review";
import { MorningTogether, type Together } from "@/components/orbit/morning/morning-together";
import { link } from "@/components/orbit/morning/parts";
import { saveNotice, takeBack, type Answer } from "@/components/orbit/morning/save";
import { CampusQuote } from "@/components/orbit/opportunity/campus-block";
import { overline } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite, type WriteResult } from "@/components/orbit/opportunity/use-orbit-write";
import { undoSettled } from "@/components/orbit/today/undo-settled";
import { WriteComposer, type WriteRequest } from "@/components/orbit/write/composer";
import { countOf, shortDate, type HolidayCalendar } from "@/lib/orbit/dates";
import { draftError, EMPTY_DRAFT, isDirty, planOf, type MorningDraft } from "@/lib/orbit/morning/draft";
import { MORNING_DECISIONS, morningRowId, type MorningDecision, type MorningMain, type MorningNotice, type MorningPage, type MorningReturn } from "@/lib/orbit/morning/model";
import { reminderError } from "@/lib/orbit/morning/words";
import type { TodayAction } from "@/lib/orbit/today";
import type { SettledUndo } from "@/lib/orbit/today-settled";
import { cn } from "@/lib/utils/cn";

/**
 * The morning brief: a few decisions to open the day with, in two views of
 * the same notices in the same order.
 *
 * The server decides what is here, in what order and in what words
 * (`buildMorning`). This screen holds what is being typed. All of it lives
 * here, above the two views, so changing view or reading the page again
 * closes nothing and loses nothing.
 *
 * There is one primary button on the page at a time: the next step on the
 * notice the person is on, or the Save of what is open there.
 */

type Props = { page: MorningPage; today: string; calendar: HolidayCalendar; community: string | null; /** Today's full list. */ allHref: string };

type View = "brief" | "list";
/** One change made on this visit, and the way back. */
type Change = { id: number; undo: () => Promise<Answer & { message?: string }>; line: string | null };
/** A row settled on this visit: shown at once, where it was, until the server's own line stands there. */
type Line = { key: string; decisionId: string; place: number; whole: boolean; at: number; text: string; undo: SettledUndo | null; saved: string | null };

const TAG: Record<MorningReturn["tag"], { word: string; look: string }> = {
  returned: { word: "Returned", look: "text-orbit-amber" },
  not_returned: { word: "Not returned", look: "text-orbit-muted" },
  not_yet: { word: "Not yet due", look: "text-orbit-blue" },
};
const RETURNS_SHOWN = 5;
const RAIL: Partial<Record<MorningDecision["kind"], string>> = { campus: "Limited submissions", reply: "An answer to act on", write: "Ready to write", address: "An address to find", whom: "Whom to ask", quiet: "No answer yet", new: "New here", fact: "A missing fact", returned: "Reminder due", settled: "Settled" };

const without = <T,>(map: Readonly<Record<string, T>>, key: string): Record<string, T> => {
  const next = { ...map };
  delete next[key];
  return next;
};
const toggled = (set: ReadonlySet<string>, key: string, on = !set.has(key)): Set<string> => {
  const next = new Set(set);
  if (on) next.add(key);
  else next.delete(key);
  return next;
};

/** The decisions with this visit's settled rows in their places. The server's own line, once it has one, takes over. */
export function withLines(decisions: readonly MorningDecision[], lines: readonly Line[]): MorningDecision[] {
  const out = decisions.slice();
  for (const l of lines) {
    if (!l.whole || out.some((d) => d.id === l.key)) continue;
    const line: MorningDecision = { id: l.key, kind: "settled", over: "Settled", title: l.text, why: "", notices: [], more: 0, settled: { id: l.key, text: l.text, undo: l.undo } };
    const now = out.findIndex((d) => d.id === l.decisionId);
    if (now >= 0) out[now] = line;
    else out.splice(Math.min(l.place, out.length), 0, line);
  }
  return out.slice(0, MORNING_DECISIONS);
}

export function MorningScreen({ page, today, calendar, community, allHref }: Props) {
  const [view, setView] = useState<View>("brief");
  const [focus, setFocus] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Readonly<Record<string, MorningDraft>>>({});
  const [asking, setAsking] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [reviews, setReviews] = useState<Readonly<Record<string, Review>>>({});
  const [evidence, setEvidence] = useState<ReadonlySet<string>>(new Set());
  const [questions, setQuestions] = useState<Readonly<Record<string, QuestionDraft>>>({});
  const [together, setTogether] = useState<Together | null>(null);
  const [changes, setChanges] = useState<readonly Change[]>([]);
  const [lines, setLines] = useState<readonly Line[]>([]);
  const [flash, setFlash] = useState<string | null>(null);
  const [why, setWhy] = useState(false);
  const [limits, setLimits] = useState(false);
  const [allReturns, setAllReturns] = useState(false);
  const [writing, setWriting] = useState<{ notice: MorningNotice; request: WriteRequest } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const after = useRef<(() => void) | null>(null);
  /** The notice whose control was just used. When the page is read again that control may be gone, and focus goes to the notice's next step. */
  const last = useRef<string | null>(null);
  const opener = useRef<Record<string, string>>({});
  const count = useRef(0);
  const { pending, write } = useOrbitWrite();

  const decisions = withLines(page.decisions, lines);
  const notices = decisions.flatMap((d) => d.notices.filter((n) => !lines.some((l) => !l.whole && l.key === n.id)));
  const byId = new Map(notices.map((n) => [n.id, n]));
  // Where the person is: what they last touched, or the first thing not dealt with.
  const current = (focus && byId.has(focus) ? focus : null) ?? (notices.find((n) => !n.handled && !n.left) ?? notices[0])?.id ?? null;
  const key = (noticeId: string, personId: string) => `${noticeId}:${personId}`;
  const openQuestion = Object.keys(questions).filter((k) => k.startsWith(`${current}:`) && reviews[current!]).pop() ?? null;
  const primary: string | null = together ? "together" : !current ? null : drafts[current] ? `edit:${current}` : openQuestion ? `question:${openQuestion}` : `main:${current}`;

  const dirty = notices.filter((n) => isDirty(n, drafts[n.id], today));
  const unsaved = notices.filter((n) => dirty.includes(n) || Object.entries(questions).some(([k, q]) => k.startsWith(`${n.id}:`) && q.text !== q.from));
  const limited = notices.filter((n) => n.limited);

  // What has to wait until the next draw: scrolling to what opened, and moving focus into it or back to what opened it.
  useEffect(() => {
    const run = after.current;
    after.current = null;
    run?.();
  });
  useEffect(() => {
    const id = last.current;
    if (!id || (document.activeElement && document.activeElement !== document.body)) return;
    root.current?.querySelector<HTMLElement>(`[data-k="main:${id}"]`)?.focus({ preventScroll: true });
  }, [page]);
  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(null), 1700);
    return () => window.clearTimeout(t);
  }, [flash]);
  useEffect(() => {
    if (!unsaved.length) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [unsaved.length]);

  const go = (selectors: string[], opts: { focus?: boolean; block?: ScrollLogicalPosition } = {}) => {
    after.current = () => {
      const el = selectors.map((s) => root.current?.querySelector<HTMLElement>(s)).find(Boolean);
      if (!el) return;
      const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView?.({ block: opts.block ?? "nearest", behavior: still ? "auto" : "smooth" });
      if (opts.focus) el.focus({ preventScroll: true });
    };
  };
  const goNotice = (id: string) => {
    setFocus(id);
    go([`[data-n="${id}"]`], { block: "start" });
  };

  // -------------------------------------------------------------------------
  // Changes and their Undo
  // -------------------------------------------------------------------------

  const undo = (change: Change) =>
    write(
      async () => {
        const r = await change.undo();
        // A refusal means the record has moved on, so there is no longer a way back.
        if (!r.ok && !r.fixtures) setChanges((all) => all.filter((c) => c.id !== change.id));
        return r;
      },
      (r) => {
        setChanges((all) => all.filter((c) => c.id !== change.id));
        if (change.line) setLines((all) => all.filter((l) => l.key !== change.line));
        return { message: r.message ?? "Undone. Anything you have open was left as it is." };
      },
    );
  /** Notes a change, and gives what the toast says with its Undo. */
  const made = (message: string, back: Change["undo"] | null, line: string | null = null) => {
    if (!back) return { message };
    const change: Change = { id: ++count.current, undo: back, line };
    setChanges((all) => [...all, change]);
    return { message, undo: () => undo(change) };
  };

  // -------------------------------------------------------------------------
  // The editor
  // -------------------------------------------------------------------------

  const openEditor = (n: MorningNotice, at: "reply" | "remind" | "note", from: string) => {
    opener.current[n.id] = from;
    setFocus(n.id);
    if (!drafts[n.id]) setDrafts((all) => ({ ...all, [n.id]: EMPTY_DRAFT }));
    const ed = `[data-ed="${n.id}"]`;
    go(at === "remind" ? [`${ed} [data-remind]`, `${ed} textarea`] : at === "reply" ? [`${ed} input:checked`, `${ed} textarea`] : [`${ed} textarea`], { focus: true });
  };
  const closeEditor = (id: string) => {
    setDrafts((all) => without(all, id));
    setErrors((all) => without(all, id));
    setAsking((set) => toggled(set, id, false));
    last.current = id;
    go([`[data-k="${opener.current[id] ?? `main:${id}`}"]`, `[data-k="main:${id}"]`], { focus: true });
  };
  const change = (id: string, next: Partial<MorningDraft>) => {
    setDrafts((all) => ({ ...all, [id]: { ...(all[id] ?? EMPTY_DRAFT), ...next } }));
    setErrors((all) => without(all, id));
  };
  const cancel = (n: MorningNotice) => {
    if (!isDirty(n, drafts[n.id], today)) return closeEditor(n.id);
    setAsking((set) => toggled(set, n.id, true));
    go([`[data-ed="${n.id}"] [data-keep]`], { focus: true });
  };
  const keep = (id: string) => {
    setAsking((set) => toggled(set, id, false));
    go([`[data-ed="${id}"] textarea`], { focus: true });
  };
  const save = (n: MorningNotice) => {
    const draft = drafts[n.id] ?? EMPTY_DRAFT;
    const problem = draftError(n, draft, today);
    if (problem) return setErrors((all) => ({ ...all, [n.id]: problem }));
    const plan = planOf(n, draft, today);
    if (!plan.said.length) return closeEditor(n.id);
    write(
      async (): Promise<Answer & { result?: Awaited<ReturnType<typeof saveNotice>> }> => {
        const result = await saveNotice(n, plan);
        // Nothing was saved and fixtures mode says why: that is information, in the usual place.
        if (result.failed?.fixtures) return { ok: false, error: result.failed.error, fixtures: true };
        return { ok: true, result };
      },
      ({ result }) => {
        const { undo: steps, added, typed, failed } = result!;
        const back = steps.length ? () => takeBack(steps) : null;
        if (failed) {
          // What did go through is no longer typed here; the rest stays, with the reason.
          setDrafts((all) => {
            const d = all[n.id];
            return d ? { ...all, [n.id]: { ...d, added: d.added.filter((a) => !added.includes(a.key)), add: typed ? "" : d.add } } : all;
          });
          setErrors((all) => ({ ...all, [n.id]: steps.length ? `Part of this was saved. The rest was not: ${failed.error}` : failed.error }));
          return back ? made(`${n.title}: part of this was saved.`, back) : null;
        }
        closeEditor(n.id);
        setFlash(n.id);
        return made(`${n.title}: ${plan.said.join(". ")}.`, back);
      },
    );
  };

  const toggle = (n: MorningNotice, id: string, done: boolean) => {
    last.current = n.id;
    write(
      () => changeMorningAction({ do: done ? "check" : "reopen", id }),
      (r) => made(done ? "Action done." : "Action reopened.", () => undoMorningAction(r.change)),
    );
  };

  // -------------------------------------------------------------------------
  // One reminder for several calls
  // -------------------------------------------------------------------------

  const openTogether = () => {
    if (together) return closeTogether();
    // The calls still waiting on the program are the likely ones. A call that is open is left for the person to add.
    setTogether({ chosen: limited.filter((n) => !n.left && (n.campus?.step === "asked" || n.campus?.step === "not_asked")).map((n) => n.id), date: "", error: null });
    go(["[data-together] input"], { focus: true });
  };
  const closeTogether = () => {
    setTogether(null);
    go(['[data-k="together"]'], { focus: true });
  };
  const saveTogether = () => {
    if (!together) return;
    const chosen = limited.filter((n) => together.chosen.includes(n.id) && !n.left);
    const error = reminderError(together.date || null, chosen, today);
    if (error) return setTogether({ ...together, error });
    const ids = chosen.map((n) => n.id);
    write(
      async () => {
        const r = await remindMorningAction({ opportunityIds: ids, remindOn: together.date });
        if (!r.ok && !("fixtures" in r && r.fixtures)) setTogether((t) => (t ? { ...t, error: r.error } : t));
        return r;
      },
      (r) => {
        // An editor open on one of these now follows the new date.
        setDrafts((all) => Object.fromEntries(Object.entries(all).map(([id, d]) => [id, ids.includes(id) ? { ...d, remindOn: undefined } : d])));
        closeTogether();
        return made(`Reminder set for ${shortDate(together.date, today)} on ${countOf(ids.length, "call")}. Notes, actions and replies were kept.`, () => undoMorningRecordAction({ changes: r.changes }));
      },
    );
  };

  // -------------------------------------------------------------------------
  // The matches and private questions
  // -------------------------------------------------------------------------

  const toggleReview = (n: MorningNotice) => {
    setFocus(n.id);
    if (reviews[n.id]) return setReviews((all) => without(all, n.id));
    setReviews((all) => ({ ...all, [n.id]: { people: null, error: null } }));
    go([`[data-review="${n.id}"]`]);
    const put = (r: Review) => setReviews((all) => (all[n.id] ? { ...all, [n.id]: r } : all));
    comparePeopleAction({ opportunityId: n.id, community })
      .then((r) => put(r.ok ? { people: r.people, error: null } : { people: null, error: r.error }))
      .catch(() => put({ people: null, error: "The people could not be read. Try again." }));
  };
  const setQuestion = (k: string, next: QuestionDraft | null) => {
    const was = questions[k];
    setQuestions((all) => (next ? { ...all, [k]: next } : without(all, k)));
    if (!next) go([`[data-k="question:${k}"]`], { focus: true });
    else if (!was) go([`[data-question="${k}"] textarea`], { focus: true });
    else if (next.asking) go([`[data-question="${k}"] [data-keep]`], { focus: true });
    else if (was.asking) go([`[data-question="${k}"] textarea`], { focus: true });
  };
  const saveQuestion = (n: MorningNotice, p: ComparePerson) => {
    const k = key(n.id, p.id);
    const question = questions[k]?.text.trim();
    if (!question) return;
    write(
      () => saveMorningQuestionAction({ opportunityId: n.id, investigatorId: p.id, question }),
      (r) => {
        setQuestion(k, null);
        return made(`Private question for ${p.name} saved as one of your actions.`, () => undoMorningAction(r.change));
      },
    );
  };

  // -------------------------------------------------------------------------
  // Today's own controls
  // -------------------------------------------------------------------------

  /** Puts a line where the row was, keeps it on file, and gives the toast its Undo. */
  const settle = async (n: MorningNotice, text: string, back: SettledUndo | null): Promise<{ key: string; undo: Change["undo"] | null }> => {
    const place = decisions.findIndex((d) => d.notices.some((x) => x.id === n.id));
    const d = decisions[place]!;
    const whole = d.notices.length - lines.filter((l) => !l.whole && l.decisionId === d.id).length + d.more <= 1;
    const rowKey = whole ? morningRowId(place, d.id) : n.id;
    setLines((all) => [...all, { key: rowKey, decisionId: d.id, place, whole, at: d.notices.findIndex((x) => x.id === n.id), text, undo: back, saved: null }]);
    const r = await recordSettledAction({ rowId: rowKey, opportunityId: n.id, title: n.title, text, undo: back }).catch(() => null);
    const saved = r?.ok ? r.id : null;
    return { key: rowKey, undo: back ? () => undoLine(back, saved) : null };
  };
  const undoLine = async (u: SettledUndo, saved: string | null): Promise<Answer & { message?: string }> => {
    const r = await undoSettled(u);
    if (saved && (r.ok || !r.fixtures)) await closeSettledAction({ id: saved, outcome: r.ok ? "undone" : "refused" }).catch(() => undefined);
    return r;
  };
  const runRow = (n: MorningNotice, a: TodayAction) => {
    setFocus(n.id);
    last.current = n.id;
    /** Runs the change, then keeps its line before the page is read again, so nothing takes the row's place in between. */
    const settled = <R extends WriteResult>(call: () => Promise<R>, lineOf: (r: Extract<R, { ok: true }>) => { text: string; undo: SettledUndo | null }) =>
      write(
        async (): Promise<Answer & { line?: { text: string; key: string; undo: Change["undo"] | null } }> => {
          const r = await call();
          if (!r.ok) return r;
          const { text, undo: u } = lineOf(r as Extract<R, { ok: true }>);
          return { ok: true, line: { text, ...(await settle(n, text, u)) } };
        },
        ({ line }) => made(line!.text, line!.undo, line!.key),
      );
    switch (a.do) {
      case "compose":
        return setWriting({ notice: n, request: { opportunityId: a.opportunityId, people: a.people } });
      case "stage": {
        const { recipientId, opportunityId, stage } = a;
        return settled(
          () => setTodayStageAction({ recipientId, opportunityId, stage }),
          (r) => ({ text: a.said, undo: r.previous && r.stamp ? { do: "stage", recipientId, opportunityId, stage, stamp: r.stamp, previous: r.previous } : null }),
        );
      }
      case "shortlist": {
        const { opportunityId } = a;
        return settled(
          () => shortlistNoticeAction({ opportunityId, people: a.people }),
          (r) => ({ text: `${a.said}${r.failed ? ` ${countOf(r.failed, "person", "people")} could not be shortlisted.` : ""}`, undo: { do: "shortlist", opportunityId, people: r.done } }),
        );
      }
      case "dismiss": {
        const { opportunityId } = a;
        return settled(
          () => setAsideNoticeAction({ opportunityId, people: a.people }),
          (r) => ({ text: a.said, undo: r.cleared.length ? { do: "set_aside", opportunityId, people: r.cleared } : null }),
        );
      }
      case "compare":
        return toggleReview(n);
      case "link":
        return;
    }
  };
  const runMain = (n: MorningNotice, m: MorningMain) => {
    if (m.do === "row") return runRow(n, m.action);
    if (m.do === "review") return toggleReview(n);
    openEditor(n, m.do, `main:${n.id}`);
  };

  // -------------------------------------------------------------------------
  // What is drawn
  // -------------------------------------------------------------------------

  const row = (n: MorningNotice, saysWhy: boolean) => (
    <MorningNoticeRow
      key={n.id}
      notice={n}
      current={current === n.id}
      main={primary === `main:${n.id}`}
      flash={flash === n.id}
      editing={drafts[n.id] != null}
      reviewing={reviews[n.id] != null}
      pending={pending}
      saysWhy={saysWhy}
      onHere={() => {
        if (current !== n.id || focus == null) setFocus(n.id);
      }}
      onMain={(m) => runMain(n, m)}
      onEdit={() => openEditor(n, n.campus && !n.campus.published && n.main.do !== "reply" ? "reply" : "note", `edit:${n.id}`)}
      onReview={() => toggleReview(n)}
      onRow={(a) => runRow(n, a)}
      onToggle={(id, done) => toggle(n, id, done)}
    >
      {drafts[n.id] ? (
        <MorningEditor
          notice={n}
          draft={drafts[n.id]!}
          today={today}
          calendar={calendar}
          dirty={dirty.includes(n)}
          main={primary === `edit:${n.id}`}
          pending={pending}
          error={errors[n.id] ?? null}
          asking={asking.has(n.id)}
          onChange={(next) => change(n.id, next)}
          onSave={() => save(n)}
          onCancel={() => cancel(n)}
          onKeep={() => keep(n.id)}
          onDiscard={() => closeEditor(n.id)}
        />
      ) : null}
      {reviews[n.id] ? (
        <MorningReview
          notice={n}
          review={reviews[n.id]!}
          evidence={evidence}
          questions={questions}
          main={primary?.startsWith("question:") ? primary.slice("question:".length) : null}
          pending={pending}
          keyOf={(p) => key(n.id, p)}
          onEvidence={(k) => setEvidence((set) => toggled(set, k))}
          onQuestion={setQuestion}
          onSaveQuestion={(p) => saveQuestion(n, p)}
          onWrite={(p) => setWriting({ notice: n, request: { opportunityId: n.id, people: [p.id] } })}
        />
      ) : null}
    </MorningNoticeRow>
  );

  const settledLine = (id: string, text: string, back: (() => void) | null) => (
    <p key={id} data-settled={id} className="flex min-h-[56px] flex-wrap items-center gap-x-3 gap-y-1 border-t border-orbit-rule py-2 text-[15px]">
      <span className={cn(overline, "flex-none text-orbit-mint")}>
        <span aria-hidden="true">✓ </span>Settled
      </span>
      <span className="min-w-0 flex-[1_1_240px] text-orbit-text">{text}</span>
      {back ? (
        <button type="button" className={link} disabled={pending} onClick={back}>
          Undo
        </button>
      ) : null}
    </p>
  );
  /** The way back from a settled decision: this visit's own, or the one kept with the line. */
  const backOf = (d: MorningDecision): (() => void) | null => {
    const mine = changes.find((c) => c.line === d.id);
    if (mine) return () => undo(mine);
    const { undo: u, id } = d.settled!;
    return u && !lines.some((l) => l.key === d.id) ? () => undo({ id: -1, undo: () => undoLine(u, id), line: null }) : null;
  };
  const itemsOf = (d: MorningDecision, saysWhy: boolean) => {
    const here = lines.filter((l) => !l.whole && l.decisionId === d.id);
    const items = d.notices.filter((n) => byId.has(n.id)).map((n) => row(n, saysWhy));
    for (const l of here) {
      const mine = changes.find((c) => c.line === l.key);
      items.splice(Math.min(l.at, items.length), 0, settledLine(l.key, l.text, mine ? () => undo(mine) : null));
    }
    return items;
  };

  const calls = limited.filter((n) => !n.left);
  const unchecked = calls.find((n) => n.campus?.step === "not_asked" && !drafts[n.id]);
  const waiting = calls.find((n) => n.campus?.step === "asked" && !n.dates.reminder.iso && !drafts[n.id]);
  const tools = limited.length ? (
    <div className="mt-1">
      <div className="flex flex-wrap items-center gap-x-6">
        {unchecked ? (
          <button type="button" className={link} onClick={() => openEditor(unchecked, "reply", `main:${unchecked.id}`)}>
            Next: record the reply for {unchecked.title}
          </button>
        ) : waiting ? (
          <button type="button" className={link} onClick={() => openEditor(waiting, "remind", `main:${waiting.id}`)}>
            Next: set a reminder so {waiting.title} comes back
          </button>
        ) : (
          <span className="inline-flex min-h-[44px] items-center text-[14px] text-orbit-mint">Every call has a recorded outcome.</span>
        )}
        {calls.length > 1 || together ? (
          <button type="button" className={link} data-k="together" aria-expanded={together != null} onClick={openTogether}>
            Set one reminder for several calls
          </button>
        ) : null}
        <button type="button" className={link} aria-expanded={limits} onClick={() => setLimits((v) => !v)}>
          Sponsor limits
        </button>
      </div>
      {limits ? (
        <div className="flex max-w-[70ch] animate-orbit-in flex-col gap-2 pb-2 text-[14px] text-orbit-muted">
          <p>UCSF can put forward only so many applications for each of these. The Limited Submission Program runs the selection. Prospera records what the program tells you, and does not contact it.</p>
          {limited.map((n) => (
            <div key={n.id}>
              <p>
                <span className="font-semibold text-orbit-text">{n.title}.</span> {n.campus!.limit}.
              </p>
              {n.campus!.quote ? <CampusQuote quote={n.campus!.quote} /> : null}
            </div>
          ))}
        </div>
      ) : null}
      {together ? <MorningTogether calls={limited} value={together} today={today} calendar={calendar} pending={pending} onChange={(next) => setTogether((t) => (t ? { ...t, ...next } : t))} onSave={saveTogether} onClose={closeTogether} /> : null}
    </div>
  ) : null;
  /** The decision the limited calls' own tools sit under. A call can also turn up on its own, under an answer to act on. */
  const toolsAt = decisions.find((d) => d.kind === "campus")?.id ?? decisions.find((d) => d.notices.some((n) => n.limited && byId.has(n.id)))?.id ?? null;

  const ordered = (["returned", "not_returned", "not_yet"] as const).flatMap((tag) => page.returns.filter((r) => r.tag === tag));
  const shownReturns = allReturns ? ordered : ordered.slice(0, RETURNS_SHOWN);
  // A notice settled out of a decision that holds others is no longer in the server's count once the page is read again.
  const served = new Map(page.decisions.flatMap((d) => d.notices.map((n) => [n.id, n.handled] as const)));
  const parts = lines.filter((l) => !l.whole && decisions.some((d) => d.id === l.decisionId));
  const total = page.progress.total + parts.filter((l) => !served.has(l.key)).length;
  const handled = page.progress.handled + parts.filter((l) => !served.get(l.key)).length;

  return (
    <div ref={root} className="flex flex-col">
      <header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5 pb-5 pt-[clamp(18px,2.4vw,34px)]">
        <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-2.5">
          <p className={cn(overline, "text-orbit-blue")}>{page.dateLine}</p>
          <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink" aria-live="polite">
            {page.headline}
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 text-orbit-text">
            {total ? <span>{countOf(notices.length, "notice")} to look at</span> : <span>Nothing in the brief needs you. Everything else is in the full list.</span>}
            {total ? (
              <button type="button" className={link} aria-expanded={why} onClick={() => setWhy((v) => !v)}>
                Why these?
              </button>
            ) : null}
          </div>
          {why ? (
            <p className="max-w-[68ch] animate-orbit-in text-[15px] text-orbit-muted">
              These are the first of today’s full list, in its own order: your reminders that are due, then people waiting on you, then dates that are close. Limited submissions are kept together. What you deal with stays here until tomorrow, so the brief can be finished. Fit never decides the order.
            </p>
          ) : null}
          {page.notes.map((note) => (
            <p key={note} className="max-w-[900px] text-[14px] text-orbit-amber">
              {note}
            </p>
          ))}
        </div>
        {notices.length ? (
          <div role="group" aria-label="View of this morning’s work" className="flex gap-1 rounded-[11px] border border-orbit-line p-1 max-[480px]:w-full">
            {(["brief", "list"] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                className={cn("min-h-[44px] rounded-[8px] px-4 text-[15px] font-semibold max-[480px]:flex-1", view === v ? "bg-orbit-raised text-orbit-ink" : "text-orbit-muted hover:text-orbit-ink")}
                onClick={() => {
                  if (view === v) return;
                  setView(v);
                  if (current && focus) go([`[data-n="${current}"]`], { block: "start" });
                }}
              >
                {v === "brief" ? "Morning brief" : "Priority list"}
              </button>
            ))}
          </div>
        ) : null}
      </header>

      {total || changes.length ? (
        <div className="flex flex-wrap items-center gap-x-5 border-y border-orbit-rule py-1 text-[14px] text-orbit-text">
          <span aria-hidden="true" className="flex gap-1">
            {Array.from({ length: total }, (_, i) => (
              <span key={i} className={cn("h-1 w-6 rounded-full", i < handled ? "bg-orbit-mint" : "bg-orbit-line")} />
            ))}
          </span>
          <span data-progress="" className="inline-flex min-h-[44px] items-center">
            {handled} of {total} addressed or scheduled
          </span>
          {unsaved.length ? (
            <button
              type="button"
              className={cn(link, "text-orbit-amber hover:text-orbit-amber")}
              onClick={() => {
                const n = unsaved[0]!;
                setFocus(n.id);
                go([`[data-ed="${n.id}"] textarea`, `[data-question^="${n.id}:"] textarea`], { focus: true, block: "center" });
              }}
            >
              {countOf(unsaved.length, "unsaved draft")}: go to {unsaved[0]!.title}
            </button>
          ) : null}
          {changes.length ? (
            <button type="button" className={link} disabled={pending} onClick={() => undo(changes[changes.length - 1]!)}>
              Undo last change
            </button>
          ) : null}
        </div>
      ) : null}

      {page.returns.length ? (
        <section aria-labelledby="morning-returns" className="mt-6 rounded-[12px] border border-orbit-line bg-orbit-panel px-5 py-4 max-[680px]:px-4">
          <h2 id="morning-returns" className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
            What returned, and why.
          </h2>
          <ul className="mt-2">
            {shownReturns.map((r) => (
              <li key={r.id} data-return={r.tag} className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 border-t border-orbit-rule py-2.5">
                <span className={cn(overline, "w-[112px] flex-none", TAG[r.tag].look)}>{TAG[r.tag].word}</span>
                <span className="min-w-0 flex-[1_1_320px] text-[15px] text-orbit-text">
                  <strong className="font-semibold text-orbit-ink">{r.title}.</strong> {r.why}
                </span>
                {byId.has(r.id) ? (
                  <button type="button" className={link} onClick={() => goNotice(r.id)}>
                    Go to notice<span className="sr-only">: {r.title}</span>
                  </button>
                ) : (
                  <Link href={r.href} className={link}>
                    Details<span className="sr-only"> of {r.title}</span>
                  </Link>
                )}
              </li>
            ))}
          </ul>
          {page.returns.length > RETURNS_SHOWN ? (
            <button type="button" className={link} aria-expanded={allReturns} onClick={() => setAllReturns((v) => !v)}>
              {allReturns ? "Show fewer" : `Show all ${page.returns.length}`}
            </button>
          ) : null}
        </section>
      ) : null}

      <div className={cn("grid gap-x-12", view === "brief" && decisions.length ? "min-[901px]:grid-cols-[minmax(0,1fr)_minmax(232px,280px)]" : "")}>
        {view === "brief" && decisions.length ? (
          <aside aria-label="This morning" className="min-w-0 pt-6 min-[901px]:col-start-2 min-[901px]:row-start-1 min-[901px]:pt-9">
            <div className="min-[901px]:sticky min-[901px]:top-4">
              <p className={cn(overline, "pb-2 text-orbit-muted")}>This morning</p>
              <ol>
                {decisions.map((d, i) => {
                  const mine = d.notices.filter((n) => byId.has(n.id));
                  const here = mine.some((n) => n.id === current);
                  const done = mine.filter((n) => n.handled).length;
                  const first = mine.find((n) => n.id === current) ?? mine[0];
                  const body = (
                    <>
                      <span aria-hidden="true" className={cn(overline, "pt-[3px] text-orbit-muted")}>
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span className="min-w-0">
                        <span className={cn("block text-[15px] font-semibold", here ? "text-orbit-blue" : "text-orbit-ink")}>{RAIL[d.kind] ?? d.over}</span>
                        <span className="block text-[13px] text-orbit-muted max-[900px]:hidden">{d.settled ? d.settled.text : d.kind === "campus" ? countOf(mine.length + d.more, "call") : mine[0]?.title}</span>
                        <span className={cn("block text-[13px]", d.settled || done === mine.length ? "text-orbit-mint" : "text-orbit-muted")}>
                          {d.settled ? "Settled" : mine.length > 1 ? `${done} of ${mine.length} addressed or scheduled` : done ? "Addressed or scheduled" : "Not started"}
                        </span>
                      </span>
                    </>
                  );
                  const look = cn("grid w-full grid-cols-[28px_minmax(0,1fr)] gap-x-2 border-l-2 border-t border-t-orbit-rule py-3 pl-3 text-left max-[900px]:py-2", here ? "border-l-orbit-blue" : "border-l-transparent");
                  return (
                    <li key={d.id}>
                      {first ? (
                        <button type="button" className={cn(look, "hover:bg-orbit-raised")} aria-current={here || undefined} onClick={() => goNotice(first.id)}>
                          {body}
                        </button>
                      ) : (
                        <div className={look}>{body}</div>
                      )}
                    </li>
                  );
                })}
              </ol>
              <p className="border-t border-orbit-rule pt-1">
                <Link href={allHref} className={link}>
                  {page.next ? `${page.next} more in the full list` : "Open the full list"}
                </Link>
              </p>
            </div>
          </aside>
        ) : null}

        <div className="min-w-0 min-[901px]:row-start-1">
          {view === "brief" ? (
            decisions.map((d, i) =>
              d.settled ? (
                <section key={d.id} aria-label="Settled" className="pt-9">
                  {settledLine(d.id, d.settled.text, backOf(d))}
                </section>
              ) : (
                <section key={d.id} data-decision={d.kind} aria-labelledby={`morning-${i}`} className="pt-9">
                  <p className={cn(overline, "text-orbit-amber")}>
                    {String(i + 1).padStart(2, "0")} / {String(decisions.length).padStart(2, "0")} · {d.over}
                  </p>
                  <h2 id={`morning-${i}`} className="mt-2 max-w-[24ch] text-balance font-orbit-serif text-[clamp(28px,2.7vw,36px)] font-[450] leading-[1.12] tracking-[-0.025em] text-orbit-ink min-[681px]:max-w-[34ch]">
                    {d.title}
                  </h2>
                  <p className="mt-2 max-w-[64ch] text-orbit-muted">{d.why}</p>
                  {d.id === toolsAt ? tools : null}
                  <div className="mt-5">{itemsOf(d, d.notices.length > 1)}</div>
                  {d.more ? (
                    <Link href={allHref} className={link}>
                      {countOf(d.more, "more notice")} in the full list
                    </Link>
                  ) : null}
                </section>
              ),
            )
          ) : (
            <section aria-label="Priority list" className="pt-7">
              <p className={cn(overline, "text-orbit-amber")}>{countOf(notices.length, "notice")}, in the same order as the brief</p>
              {tools}
              <div className="mt-4">{decisions.flatMap((d) => (d.settled ? [settledLine(d.id, d.settled.text, backOf(d))] : itemsOf(d, true)))}</div>
              <Link href={allHref} className={link}>
                {page.next ? `${page.next} more in the full list` : "Open the full list"}
              </Link>
            </section>
          )}
          {!decisions.length ? (
            <p className="py-6">
              <Link href={allHref} className={link}>
                Open the full list
              </Link>
            </p>
          ) : null}
        </div>
      </div>

      <WriteComposer
        request={writing?.request ?? null}
        onClose={() => setWriting(null)}
        onSent={(sent) => {
          // A reply leaves its row where it is. Anything else moves the match on, and its row settles.
          if (!writing || sent.mode === "reply") return;
          const one = sent.firstNames.length === 1;
          void settle(writing.notice, `${sent.mode === "nudge" ? "Nudge sent" : "Message sent"} to ${one ? sent.firstNames[0] : `${sent.count} people`}. Now waiting on ${one ? "them" : "their answers"}.`, null);
        }}
      />
    </div>
  );
}
