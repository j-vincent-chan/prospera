"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { button, overline, primary } from "@/components/orbit/opportunity/styles";
import { box, link, tick, warnBox } from "@/components/orbit/morning/parts";
import { NoticeTitle } from "@/components/orbit/today/notice-title";
import { TierMark } from "@/components/orbit/tier-mark";
import { countOf } from "@/lib/orbit/dates";
import type { MorningDate, MorningMain, MorningNotice } from "@/lib/orbit/morning/model";
import type { TodayAction } from "@/lib/orbit/today";
import { cn } from "@/lib/utils/cn";

type Props = {
  notice: MorningNotice;
  /** The one the person is on. Its main button is the page's one primary button, unless something open in it has a Save. */
  current: boolean;
  main: boolean;
  /** Just saved. */
  flash: boolean;
  editing: boolean;
  reviewing: boolean;
  pending: boolean;
  /** The decision above says why this is here already. */
  saysWhy: boolean;
  onHere: () => void;
  onMain: (main: MorningMain) => void;
  onEdit: () => void;
  onReview: () => void;
  onRow: (action: TodayAction) => void;
  onToggle: (actionId: string, done: boolean) => void;
  /** The editor and the matches, open under the notice. */
  children?: ReactNode;
};

const STEP_LOOK: Record<string, string> = { open: "text-orbit-mint", known: "text-orbit-mint", none: "text-orbit-mint", passed: "text-orbit-muted", selected: "text-orbit-muted" };

function DateItem({ label, date, big = false, look }: { label: string; date: MorningDate; big?: boolean; look: string }) {
  return (
    <div className="min-w-0">
      <dt className={cn(overline, "text-[10.5px] text-orbit-muted")}>{label}</dt>
      <dd className={cn("mt-0.5", big && date.iso ? "font-orbit-serif text-[30px] leading-[1.1]" : "text-[15px] font-semibold", look)}>{date.word}</dd>
      {date.sub ? <dd className="text-[12.5px] leading-[1.35] text-orbit-muted">{date.sub}</dd> : null}
    </div>
  );
}

/** Controls Today has on this notice besides the main one. A new message waits for the campus program, and a choice of whom to ask starts from the matches. */
function besides(n: MorningNotice): TodayAction[] {
  const all = [...n.rows.flatMap((r) => [r.main, r.second, ...r.quiet].map((a) => ({ a, whom: r.kind === "whom" }))), ...(n.sub ? [n.sub.main, n.sub.second].map((a) => ({ a, whom: false })) : [])];
  const used = n.main.do === "row" ? n.main.action : null;
  const out: TodayAction[] = [];
  for (const { a, whom } of all) {
    if (!a || a.label === used?.label || a.do === "link" || a.do === "compare") continue;
    if (a.do === "compose" && (whom || n.review.hold)) continue;
    if (!out.some((x) => x.label === a.label)) out.push(a);
  }
  return out;
}

/** One notice in the brief: its four dates, who might fit, what the person has kept on it, and one next step. */
export function MorningNoticeRow({ notice: n, current, main, flash, editing, reviewing, pending, saysWhy, onHere, onMain, onEdit, onReview, onRow, onToggle, children }: Props) {
  const { internal, reminder } = n.dates;
  const row = n.rows[0] ?? null;
  const funder = row?.facts[0] ?? n.sub?.facts[0] ?? null;
  const done = n.actions.filter((a) => a.done).length;
  const mainLook = cn(main ? primary : button, "max-[480px]:w-full");
  const m = n.main;
  const mainButton =
    m.do === "row" && m.action.do === "link" ? (
      <Link href={m.action.href} className={mainLook} data-k={`main:${n.id}`} data-primary={main || undefined}>
        {m.action.label}
      </Link>
    ) : (
      <button type="button" className={mainLook} data-k={`main:${n.id}`} data-primary={main || undefined} disabled={pending} aria-expanded={m.do === "review" ? reviewing : undefined} onClick={() => onMain(m)}>
        {m.do === "review" && reviewing ? "Close the matches" : m.do === "row" ? m.action.label : m.label}
      </button>
    );

  return (
    <article
      data-n={n.id}
      data-current={current || undefined}
      aria-label={n.title}
      onClick={onHere}
      onFocus={onHere}
      className={cn("grid scroll-mt-3 gap-x-7 gap-y-5 border-l-2 border-t border-t-orbit-rule py-6 pl-[18px] min-[681px]:grid-cols-[136px_minmax(0,1fr)]", current ? "border-l-orbit-blue" : "border-l-transparent", flash && "animate-orbit-saved")}
    >
      <dl className="grid grid-cols-2 content-start gap-x-4 gap-y-3.5 min-[681px]:grid-cols-1">
        <DateItem label="Sponsor due" date={n.dates.sponsor} big look="text-orbit-ink" />
        <DateItem label="OSR routing" date={n.dates.routing} look="text-orbit-text" />
        {internal ? <DateItem label="Internal deadline" date={internal} look={internal.state === "unreported" ? "text-orbit-amber" : internal.state === "date" || internal.state === "none_separate" ? "text-orbit-mint" : "text-orbit-muted"} /> : null}
        <DateItem label="My reminder" date={reminder} look={reminder.state === "due" ? "text-orbit-amber" : reminder.state === "ahead" ? "text-orbit-blue" : "text-orbit-muted"} />
      </dl>

      <div className="flex min-w-0 flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <p className={cn(overline, "text-orbit-muted")}>{[n.limited ? "Limited submission" : "Funding notice", funder].filter(Boolean).join(" · ")}</p>
          {n.campus ? (
            <p data-step={n.campus.step} className={cn("inline-flex items-center gap-2 text-[13px] font-[580]", STEP_LOOK[n.campus.step] ?? "text-orbit-amber")}>
              <span aria-hidden="true" className={cn("size-2 flex-none rounded-full border-[1.5px] border-current", STEP_LOOK[n.campus.step] === "text-orbit-mint" && "bg-current")} />
              {n.campus.word}
            </p>
          ) : null}
          {reminder.iso ? <p className={cn("text-[13px] font-[580]", reminder.state === "due" ? "text-orbit-amber" : "text-orbit-blue")}>{reminder.state === "due" ? "Your reminder is due" : `Returns ${reminder.word}`}</p> : null}
        </div>
        <h3 className={cn("font-orbit-serif text-[26px] font-[450] leading-[1.18] tracking-[-0.02em]", n.left ? "text-orbit-muted" : "text-orbit-ink")}>
          <NoticeTitle notice={n} />
        </h3>

        {n.back ? <p className={cn(warnBox, "max-w-[66ch]")}>{n.back}</p> : null}
        {n.left ? (
          <p className="max-w-[60ch] text-orbit-text">{n.left}</p>
        ) : (
          <>
            {n.who ? (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <strong className="font-semibold text-orbit-ink">{n.who}</strong>
                <TierMark tier={n.people[0]!.tier} />
                {n.people.length > 1 ? <span className="text-[14px] text-orbit-muted">{n.tally}</span> : null}
              </p>
            ) : null}
            {row?.note ? (
              <p className="max-w-[66ch] border-l-2 border-orbit-line pl-3.5">
                <span className="block text-[15px] text-orbit-ink">{row.note.text}</span>
                <span className={cn(overline, "mt-1 block text-orbit-muted")}>{row.note.by}</span>
              </p>
            ) : null}
            {row?.body && row.kind !== "campus" ? <p className="max-w-[66ch] text-orbit-text">{row.body}</p> : null}
            {saysWhy && n.why ? (
              <p className="max-w-[66ch] text-[14px] text-orbit-muted">
                <span className={overline}>Why now · </span>
                {n.why}
              </p>
            ) : null}
            {n.rows.slice(1).map((r) => (
              <p key={r.id} className="max-w-[66ch] text-[14px] text-orbit-muted">
                <span className={overline}>Also here · </span>
                {r.headline}
              </p>
            ))}
            {n.campus?.teamNote ? <p className="max-w-[66ch] text-[14px] text-orbit-muted">The team’s note on the reply: {n.campus.teamNote}</p> : null}
            {n.note && !editing ? (
              <div data-note="" className="mt-1 max-w-[66ch] border-l-2 border-orbit-line pl-3.5">
                <p className={cn(overline, "text-orbit-muted")}>Your note</p>
                <p className="mt-0.5 whitespace-pre-wrap text-[15px] text-orbit-ink">{n.note}</p>
              </div>
            ) : null}
            {n.actions.length && !editing ? (
              <div role="group" aria-label={`Your actions on ${n.title}`}>
                {n.actions.map((a) => (
                  <div key={a.id}>
                    <label className={tick}>
                      <input type="checkbox" className={box} checked={a.done} disabled={pending} onChange={() => onToggle(a.id, !a.done)} />
                      <span className={cn("min-w-0", a.done && "text-orbit-muted line-through")}>{a.label}</span>
                    </label>
                    {a.stale ? <p className="pb-1 pl-[30px] text-[14px] text-orbit-amber">{a.stale}</p> : null}
                  </div>
                ))}
                <p className="text-[13px] text-orbit-muted">
                  {done} of {countOf(n.actions.length, "action")} done
                </p>
              </div>
            ) : null}
          </>
        )}

        {editing ? null : (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-5 gap-y-1.5">
            {mainButton}
            {n.left ? null : (
              <>
                {besides(n).map((a) => (
                  <button key={a.label} type="button" className={link} disabled={pending} onClick={() => onRow(a)}>
                    {a.label}
                  </button>
                ))}
                {m.do === "note" ? null : (
                  <button type="button" className={link} data-k={`edit:${n.id}`} onClick={onEdit}>
                    {n.campus && !n.campus.published && m.do !== "reply" ? "Reply, note and actions" : "Note and actions"}
                  </button>
                )}
                {n.people.length && m.do !== "review" ? (
                  <button type="button" className={link} aria-expanded={reviewing} onClick={onReview}>
                    {reviewing ? "Close the matches" : `See ${n.people.length === 1 ? "the match" : `the ${n.people.length} matches`}`}
                  </button>
                ) : null}
              </>
            )}
            <Link href={n.href} className={link}>
              Details<span className="sr-only"> of {n.title}</span>
            </Link>
          </div>
        )}
      </div>
      {children}
    </article>
  );
}
