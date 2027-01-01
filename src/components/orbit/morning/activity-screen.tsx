"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { closeSettledAction } from "@/app/actions/orbit-settled-actions";
import { MorningEditor } from "@/components/orbit/morning/morning-editor";
import { box, link, tick } from "@/components/orbit/morning/parts";
import { useLeaveGuard, useMorningEdits, type OpenAt } from "@/components/orbit/morning/use-morning-edits";
import { overline } from "@/components/orbit/opportunity/styles";
import { NoticeTitle } from "@/components/orbit/today/notice-title";
import { HelpMark } from "@/components/orbit/help-mark";
import { todayHead, todayHeadText } from "@/components/orbit/today/today-head";
import { undoSettled } from "@/components/orbit/today/undo-settled";
import { countOf, type HolidayCalendar } from "@/lib/orbit/dates";
import { openActionsTitle, type ActivityKind, type ActivityLine, type ActivityPage } from "@/lib/orbit/morning/activity";
import { isDirty } from "@/lib/orbit/morning/draft";
import { cn } from "@/lib/utils/cn";

/**
 * Activity: the person's own record. Open actions first, then reminders, the
 * calls that left Today, and what was recorded, newest first.
 *
 * A notice can be named in several places here. Its editor opens under the
 * line it was opened from, and is the same editor the morning brief has, on
 * the same record. A notice has one editor however many lines name it.
 */

type Props = { page: ActivityPage; today: string; calendar: HolidayCalendar; /** The switch between Today's three views. */ views?: ReactNode };

const KIND: Record<ActivityKind, { word: string; look: string }> = {
  reply: { word: "Campus reply, as you recorded it", look: "text-orbit-mint" },
  reminder: { word: "Personal reminder", look: "text-orbit-amber" },
  mine: { word: "Your note or action", look: "text-orbit-blue" },
  question: { word: "Private question · not sent", look: "text-orbit-blue" },
  handled: { word: "Handled in Today", look: "text-orbit-muted" },
};
const LINES_SHOWN = 20;
const h2 = "font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink";
const rowLook = "flex flex-wrap items-baseline gap-x-4 border-t border-orbit-rule py-2.5";

export function ActivityScreen({ page, today, calendar, views = null }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState(false);
  /** The line each open editor was opened from. */
  const [at, setAt] = useState<Readonly<Record<string, string>>>({});
  /** The notice whose Save is the page's one primary button: the last one opened or used. */
  const [focus, setFocus] = useState<string | null>(null);
  const { drafts, changes, pending, write, stayWith, undo, openEditor, toggleAction, editorProps } = useMorningEdits({ root, page, today, controls: (id) => [`[data-of="${id}"]`, "[data-top]"] });

  const history = all ? page.history : page.history.slice(0, LINES_SHOWN);
  // Every line that can hold an editor, in the order they are drawn.
  const places: Array<readonly [string, string]> = [
    ...page.groups.map((g) => [`action:${g.id}`, g.id] as const),
    ...page.reminders.map((r) => [`reminder:${r.id}`, r.id] as const),
    ...page.left.map((l) => [`left:${l.id}`, l.id] as const),
    ...history.flatMap((l) => (l.notice?.id ? [[`line:${l.key}`, l.notice.id] as const] : [])),
  ];
  const opened = Object.keys(drafts).filter((id) => page.notices[id]);
  /** Where an editor is drawn. Its line can go while it is open, and what is typed in it then moves to another line on the notice, or to the top. */
  const placeOf = (id: string): string => {
    const mine = places.filter(([, of]) => of === id).map(([place]) => place);
    return mine.includes(at[id] ?? "") ? at[id]! : (mine[0] ?? "top");
  };
  const main = focus && opened.includes(focus) ? focus : (opened[opened.length - 1] ?? null);
  useLeaveGuard(opened.some((id) => isDirty(page.notices[id]!, drafts[id], today)));

  const open = (id: string, place: string, where: OpenAt) => {
    const n = page.notices[id];
    if (!n) return;
    setFocus(id);
    setAt((map) => ({ ...map, [id]: place }));
    openEditor(n, where, `open:${place}`);
  };
  const opener = (id: string, place: string, where: OpenAt, words: string, title: string) => (
    <button type="button" className={link} data-k={`open:${place}`} data-of={id} aria-expanded={drafts[id] != null && placeOf(id) === place} onClick={() => open(id, place, where)}>
      {words}
      <span className="sr-only">: {title}</span>
    </button>
  );
  const editorsAt = (place: string): ReactNode =>
    opened
      .filter((id) => placeOf(id) === place)
      .map((id) => (
        <div key={id} className="w-full scroll-mt-3 py-3" onFocus={() => setFocus(id)}>
          <MorningEditor {...editorProps(page.notices[id]!)} calendar={calendar} main={main === id} narrow />
        </div>
      ));

  const toggle = (id: string, done: boolean) => {
    stayWith([`[data-act="${id}"]`, "[data-top]"]);
    toggleAction(id, done);
  };
  /** A line kept from Today has its own way back, for as long as nothing has changed since. */
  const undoLine = (l: ActivityLine) => {
    const { line, undo: u } = l.undo!;
    stayWith([...(l.notice?.id ? [`[data-of="${l.notice.id}"]`] : []), "[data-top]"]);
    write(
      async () => {
        const r = await undoSettled(u);
        if (r.ok || !r.fixtures) await closeSettledAction({ id: line, outcome: r.ok ? "undone" : "refused" }).catch(() => undefined);
        return r;
      },
      (r) => ({ message: r.message }),
    );
  };

  return (
    <div ref={root} className="flex flex-col">
      <header className={cn(todayHead, "pb-7")}>
        {views}
        <div className={todayHeadText}>
          <p className={cn(overline, "text-orbit-blue")}>Your record</p>
          <h1 tabIndex={-1} data-top="" className="font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink outline-none">
            Activity.
          </h1>
          <div className="flex flex-wrap items-center gap-x-5 text-orbit-text">
            <p className="flex max-w-[74ch] items-center gap-2">
              Open actions first, then what you recorded.
              <HelpMark about="Who sees this">Your notes, actions, questions and reminders are private to you. None of them was sent to anyone.</HelpMark>
            </p>
            {changes.length ? (
              <button type="button" className={link} disabled={pending} onClick={() => undo(changes[changes.length - 1]!)}>
                Undo last change
              </button>
            ) : null}
          </div>
          {editorsAt("top")}
        </div>
      </header>

      <div className="grid gap-x-12 gap-y-10 min-[1001px]:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-9">
          <section aria-labelledby="activity-actions">
            <h2 id="activity-actions" className={h2}>
              {openActionsTitle(page.open)}
            </h2>
            {page.groups.map((g) => {
              const n = page.notices[g.id]!;
              return (
                <div key={g.id} data-group={g.id} className="mt-3.5 border-t border-orbit-rule pt-3.5">
                  <h3 className="font-semibold text-orbit-ink">
                    <NoticeTitle notice={n} />
                  </h3>
                  {g.meta ? <p className="text-[13px] text-orbit-muted">{g.meta}</p> : null}
                  <div role="group" aria-label={`Your actions on ${n.title}`}>
                    {g.actions.map((a) => (
                      <div key={a.id}>
                        <label className={tick}>
                          <input type="checkbox" className={box} data-act={a.id} checked={a.done} disabled={pending} onChange={() => toggle(a.id, !a.done)} />
                          <span className={cn("min-w-0", a.done && "text-orbit-muted line-through")}>{a.label}</span>
                        </label>
                        {a.question ? <p className="max-w-[66ch] whitespace-pre-wrap pb-1 pl-[30px] text-[14px] text-orbit-muted">“{a.question.text}”</p> : null}
                        {a.stale && !a.done ? <p className="max-w-[66ch] pb-1 pl-[30px] text-[14px] text-orbit-amber">{a.stale}</p> : null}
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4">
                    {opener(g.id, `action:${g.id}`, "note", "Reopen note and actions", n.title)}
                    {g.earlier ? <span className="text-[13px] text-orbit-muted">{countOf(g.earlier, "action")} done earlier</span> : null}
                  </div>
                  {editorsAt(`action:${g.id}`)}
                </div>
              );
            })}
            {page.groups.length ? null : <p className="mt-2 text-orbit-muted">Nothing waiting. Add an action to any notice in Today with “Note and actions”.</p>}
          </section>

          <section aria-labelledby="activity-reminders">
            <h2 id="activity-reminders" className={h2}>
              Personal reminders
            </h2>
            {page.reminders.length ? (
              <ul className="mt-3.5">
                {page.reminders.map((r) => {
                  const notice = page.notices[r.id]!;
                  return (
                    <li key={r.id} data-reminder={r.state} className={rowLook}>
                      <span className={cn("w-[56px] flex-none font-semibold", r.state === "due" ? "text-orbit-amber" : r.state === "ahead" ? "text-orbit-blue" : "text-orbit-muted")}>{r.day}</span>
                      <span className="min-w-0 flex-[1_1_200px]">
                        <span className="block text-orbit-ink">
                          <NoticeTitle notice={notice} />
                        </span>
                        <span className="block text-[14px] text-orbit-muted">{r.said}</span>
                      </span>
                      {opener(r.id, `reminder:${r.id}`, "remind", "Change", `the reminder on ${notice.title}`)}
                      {editorsAt(`reminder:${r.id}`)}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-2 text-orbit-muted">None set. A reminder returns a notice to Today on the day you choose.</p>
            )}
          </section>

          {page.left.length ? (
            <section aria-labelledby="activity-left">
              <h2 id="activity-left" className={h2}>
                Left Today
              </h2>
              <ul className="mt-3.5">
                {page.left.map((l) => {
                  const notice = page.notices[l.id]!;
                  return (
                    <li key={l.id} data-left={l.id} className={rowLook}>
                      <span className="min-w-0 flex-[1_1_200px]">
                        <span className="block text-orbit-ink">
                          <NoticeTitle notice={notice} />
                        </span>
                        <span className="block text-[14px] text-orbit-muted">{l.said}</span>
                      </span>
                      {opener(l.id, `left:${l.id}`, "reply", "Correct this reply", notice.title)}
                      {editorsAt(`left:${l.id}`)}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>

        <section aria-labelledby="activity-history" className="min-w-0">
          <h2 id="activity-history" className={h2}>
            What you recorded
          </h2>
          {history.length ? (
            <ol className="mt-3.5">
              {history.map((l) => (
                <li key={l.key} data-line={l.kind} className="border-t border-orbit-rule pt-3">
                  <p className={cn(overline, KIND[l.kind].look)}>{KIND[l.kind].word}</p>
                  <p className="mt-1 max-w-[66ch] whitespace-pre-wrap text-orbit-ink">{l.text}</p>
                  <div className="flex flex-wrap items-center gap-x-4 text-[13px] text-orbit-muted">
                    <span className="max-[480px]:w-full">
                      {l.notice ? <NoticeTitle notice={l.notice} /> : null}
                      {l.notice && l.when ? " · " : null}
                      {l.when}
                    </span>
                    {l.notice?.id ? opener(l.notice.id, `line:${l.key}`, l.kind === "reply" ? "reply" : l.kind === "reminder" ? "remind" : "note", "Reopen", l.notice.title) : null}
                    {l.notice?.href ? (
                      <Link href={l.notice.href} className={link}>
                        Details<span className="sr-only"> of {l.notice.title}</span>
                      </Link>
                    ) : null}
                    {l.undo ? (
                      <button type="button" className={link} disabled={pending} onClick={() => undoLine(l)}>
                        Undo<span className="sr-only">: {l.text}</span>
                      </button>
                    ) : null}
                  </div>
                  {editorsAt(`line:${l.key}`)}
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-2 text-orbit-muted">Nothing recorded yet. Saved replies, notes, actions and reminders appear here, newest first.</p>
          )}
          {page.history.length > LINES_SHOWN ? (
            <button type="button" className={link} aria-expanded={all} onClick={() => setAll((v) => !v)}>
              {all ? "Show fewer" : `Show all ${page.history.length}`}
            </button>
          ) : null}
        </section>
      </div>
    </div>
  );
}
