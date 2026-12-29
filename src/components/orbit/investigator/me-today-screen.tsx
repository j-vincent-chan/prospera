"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Choices, type DecisionStart } from "@/components/orbit/investigator/decision-screen";
import { button, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { ME_GROUP_WORD, ME_GROUPS, meLead, type MeGroup } from "@/lib/orbit/investigator/me-words";
import type { Card } from "@/lib/orbit/investigator/model";
import type { MeRow, MeToday } from "@/lib/orbit/investigator/today";
import { investigatorPath } from "@/lib/orbit/links/paths";
import { keepPlaces } from "@/lib/orbit/today-settle";
import { headlineOf } from "@/lib/orbit/today-words";
import { cn } from "@/lib/utils/cn";

/**
 * An investigator's Today (investigator plan, step 1), in the strategists'
 * layout: a count, an ordered list worked in place, and what is in motion.
 *
 * The server decides the list, the order and the words (`buildMeToday`).
 * An answer is the same two presses as before, choose and then send, with
 * the same component and the same action. Opening a row writes nothing.
 *
 * An answered row keeps its place as one line, so the others do not jump.
 */
const stacked = "w-full min-[901px]:justify-center";
const pill = "inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-[14px] font-[580] max-[900px]:min-h-[44px]";
const label = cn(overline, "text-orbit-muted");
const EMPTY: Record<MeGroup, string> = {
  waiting: "No one is waiting for an answer from you.",
  found: "Nothing found for you is waiting to be looked at.",
  answered: "You have not answered anything that is still open.",
};

type Rows = Record<MeGroup, MeRow[]>;

/** Everything the card holds beyond the row: the records it was connected with, what it would take, and the notice. */
function Details({ card }: { card: Card }) {
  return (
    <div className="mt-2 grid gap-x-10 gap-y-5 border-t border-orbit-rule pt-4 min-[901px]:grid-cols-2">
      <section aria-label={card.why.label}>
        <h3 className={label}>{card.why.label}</h3>
        {card.why.line ? <p className="mt-2 text-[15px] text-orbit-text">{card.why.line}</p> : null}
        {card.why.lead ? (
          <>
            <p className="mt-2 text-[15px] text-orbit-text">{card.why.lead}</p>
            <ul className="mt-1 flex flex-col">
              {card.why.cited.map((c, i) => (
                <li key={`${c.title}-${i}`} className="border-b border-orbit-rule py-2.5 last:border-b-0">
                  <span className="block text-[15px] font-semibold leading-snug text-orbit-ink">{c.title}</span>
                  <span className="block text-[13px] text-orbit-muted">{[c.kindWord, c.meta].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {card.why.none ? <p className="mt-2 text-[15px] text-orbit-text">{card.why.none}</p> : null}
      </section>
      <section aria-label="What it would take">
        <h3 className={label}>What it would take</h3>
        {card.takes.length ? (
          <ul className="mt-2 flex flex-col gap-1.5 text-[15px] text-orbit-text">
            {card.takes.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-[15px] text-orbit-text">Nothing is on file beyond the notice itself.</p>
        )}
        {card.noticeUrl ? (
          <a href={card.noticeUrl} target="_blank" rel="noopener noreferrer" className={cn(quiet, "mt-1")}>
            View the notice<span className="sr-only"> (opens the sponsor’s page in a new tab)</span>
          </a>
        ) : null}
      </section>
    </div>
  );
}

export function MeTodayScreen({ token, page, start = null }: { token: string; page: MeToday; /** An answer link from the brief, or "Change my answer" on another page: the row opens with it chosen, and nothing is sent. */ start?: DecisionStart | null }) {
  const [group, setGroup] = useState<MeGroup>(() => (start ? ME_GROUPS.find((g) => page.rows[g].some((r) => r.id === start.cardId)) : null) ?? ME_GROUPS.find((g) => page.rows[g].length) ?? "waiting");
  const [answering, setAnswering] = useState<string | null>(start?.cardId ?? null);
  const [detail, setDetail] = useState<string | null>(start?.cardId ?? null);
  const [done, setDone] = useState<ReadonlySet<string>>(() => new Set());
  const [rows, setRows] = useState<Rows>(page.rows);
  const [seen, setSeen] = useState(page.rows);
  const list = useRef<HTMLOListElement>(null);
  const last = useRef<string | null>(null);

  // The server has answered again. An answered row stays where it was; the Answered list is the server's own.
  if (seen !== page.rows) {
    setSeen(page.rows);
    setRows({ waiting: keepPlaces(rows.waiting, page.rows.waiting, done), found: keepPlaces(rows.found, page.rows.found, done), answered: page.rows.answered });
  }

  const find = (id: string) => list.current?.querySelector<HTMLElement>(`[data-row="${id}"]`) ?? null;
  useEffect(() => {
    if (!start) return;
    const el = find(start.cardId);
    el?.scrollIntoView?.({ block: "start" });
    // Once, for the row the address named.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The control that sent the answer is gone with its form. Focus moves to the line, so a keyboard is not sent back to the top.
  useEffect(() => {
    if (last.current && (!document.activeElement || document.activeElement === document.body)) find(last.current)?.focus();
    last.current = null;
  }, [done]);

  const answered = useMemo(() => new Map(page.rows.answered.map((r) => [r.id, r])), [page.rows.answered]);
  const settledHere = (g: MeGroup, id: string) => g !== "answered" && done.has(id);
  const counts = useMemo<Record<MeGroup, number>>(() => {
    const left = (g: "waiting" | "found") => rows[g].filter((r) => !done.has(r.id)).length;
    return { waiting: left("waiting"), found: left("found"), answered: page.rows.answered.length };
  }, [rows, done, page.rows.answered]);

  const finish = (id: string) => {
    last.current = id;
    setAnswering(null);
    setDetail((d) => (d === id ? null : d));
    setDone((s) => new Set(s).add(id));
  };
  const choices = (card: Card, onDone: () => void) => (
    <div className="mt-2 border-t border-orbit-rule pt-4">
      <h3 className={cn(label, "mb-3")}>Your answer, and what happens next</h3>
      {card.earlier ? <p className="mb-3 text-[15px] text-orbit-text">{card.earlier}</p> : null}
      <Choices card={card} token={token} picked={start?.cardId === card.id ? start.answer : null} onDone={onDone} />
    </div>
  );

  const row = (r: MeRow) => {
    if (settledHere(group, r.id)) {
      const now = answered.get(r.id)?.card ?? null;
      const changing = answering === r.id && now;
      return (
        <li key={r.id} data-row={r.id} tabIndex={-1} className="border-t border-orbit-rule py-2 outline-none">
          <div className="flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-1 text-[14px]">
            <span className={cn(overline, "flex-none text-orbit-mint")}>
              <span aria-hidden="true">✓ </span>Answered
            </span>
            <span role="status" className="min-w-0 flex-[1_1_240px] text-orbit-text">
              <span className="font-semibold text-orbit-ink">{r.card.title}.</span> {now?.answer?.said ?? "Saved."}
            </span>
            {now && !changing ? (
              <button type="button" className={quiet} onClick={() => setAnswering(r.id)}>
                Change my answer<span className="sr-only">: {r.card.title}</span>
              </button>
            ) : null}
          </div>
          {changing ? choices(now, () => finish(r.id)) : null}
        </li>
      );
    }
    const { card } = r;
    const open = answering === r.id;
    const shown = detail === r.id;
    return (
      <li key={r.id} data-row={r.id} tabIndex={-1} className="grid gap-x-7 gap-y-3 border-t border-orbit-rule py-[22px] outline-none min-[901px]:grid-cols-[clamp(104px,11vw,168px)_minmax(0,1fr)_clamp(196px,17vw,240px)]">
        <div className="flex flex-col gap-2 max-[900px]:flex-row max-[900px]:items-baseline max-[900px]:gap-3">
          {r.figure ? (
            <>
              <p className={cn("font-orbit-serif text-[46px] font-[450] leading-[0.95] tracking-[-0.03em] max-[900px]:text-[34px]", r.figure.warn ? "text-orbit-amber" : "text-orbit-ink")}>{r.figure.value}</p>
              <p className={label}>{r.figure.label}</p>
            </>
          ) : card.answer ? (
            <p className={cn(overline, "text-orbit-mint")}>{card.answer.word}</p>
          ) : (
            <p className={label}>No date yet</p>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <p className={cn(overline, "text-orbit-blue")}>{r.over}</p>
          <h2 className="max-w-[820px] text-balance font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">{card.title}</h2>
          {card.why.line && !shown ? (
            <p className="max-w-[760px] border-l-2 border-orbit-line pl-4">
              <span className="block text-[15px] text-orbit-ink">{card.why.line}</span>
              <span className={cn(label, "mt-1 block")}>{card.why.label}</span>
            </p>
          ) : null}
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-orbit-text">
            {r.facts.map((f) => (
              <span key={f}>{f}</span>
            ))}
          </p>
          {card.answer ? (
            <p className="text-[15px] text-orbit-text">
              {card.answer.said}
              {card.answer.reason ? ` Your reason: “${card.answer.reason}”` : ""}
            </p>
          ) : null}
          {r.why ? <p className="text-[13px] text-orbit-muted">{r.why}</p> : null}
          {shown ? <Details card={card} /> : null}
          {open ? choices(card, () => (group === "answered" ? setAnswering(null) : finish(r.id))) : null}
        </div>
        <div className="flex flex-col items-stretch gap-2">
          <button type="button" aria-expanded={open} onClick={() => setAnswering(open ? null : r.id)} className={cn(card.answer || open ? button : primary, stacked)}>
            {open ? "Close my answer" : card.answer ? "Change my answer" : "Answer"}
            <span className="sr-only">: {card.title}</span>
          </button>
          <button type="button" aria-expanded={shown} onClick={() => setDetail(shown ? null : r.id)} className={cn(button, stacked)}>
            {shown ? "Close details" : "See details"}
            <span className="sr-only">: {card.title}</span>
          </button>
        </div>
      </li>
    );
  };

  const shownRows = rows[group];
  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-2.5 pb-7 pt-[clamp(18px,2.4vw,34px)]">
        <p className={cn(overline, "text-orbit-blue")}>{page.dateLine}</p>
        <h1 className="max-w-[1100px] text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink" aria-live="polite">
          {headlineOf(counts.waiting)}
        </h1>
        <p className="max-w-[900px] text-orbit-lead text-orbit-text">{page.empty ?? meLead(counts, page.office)}</p>
      </header>

      {page.empty ? null : (
        <>
          <div role="group" aria-label="Show" className="flex flex-wrap gap-2 border-t border-orbit-rule py-3">
            {ME_GROUPS.map((g) => (
              <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)} className={cn(pill, group === g ? "border-orbit-ink text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-ink")}>
                {ME_GROUP_WORD[g]} <span className="font-orbit-mono text-[11.5px] text-orbit-muted">{counts[g]}</span>
              </button>
            ))}
          </div>
          {shownRows.length ? (
            <ol ref={list} aria-label={ME_GROUP_WORD[group]} className="flex flex-col border-b border-orbit-rule">
              {shownRows.map(row)}
            </ol>
          ) : (
            <p className="border-y border-orbit-rule py-8 text-orbit-text">{EMPTY[group]}</p>
          )}
        </>
      )}

      <section aria-labelledby="me-motion" className="flex flex-col pt-12">
        <h2 id="me-motion" className="flex items-baseline gap-3 font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
          In motion
          <span className="font-orbit-mono text-[12px] tracking-normal text-orbit-muted">{page.motion.length}</span>
        </h2>
        <p className="pb-4 pt-1 text-[14px] text-orbit-muted">{page.motion.length ? "You said yes to these. Each line is where it stands, as your office has recorded it." : "Nothing yet. What you say yes to shows here."}</p>
        {page.motion.length ? (
          <ul className="flex flex-col border-b border-orbit-rule">
            {page.motion.map((m) => (
              <li key={m.id} className="grid items-baseline gap-x-6 gap-y-0.5 border-t border-orbit-rule py-3 min-[901px]:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto]">
                <span className="text-[15px] font-semibold text-orbit-ink">{m.title}</span>
                <span className="text-[15px] text-orbit-text">{m.text}</span>
                <Link href={investigatorPath(token, "pursuits")} prefetch={false} className={quiet}>
                  Open Pursuits<span className="sr-only">: {m.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <p className="max-w-[900px] pb-2 pt-10 text-[13px] text-orbit-muted">
        What a person sent you comes first: close dates, then whoever has waited longest. Days “to spare” are the working days left beyond what an application usually takes, which is an estimate. Opening anything here tells no one.
      </p>
    </div>
  );
}
