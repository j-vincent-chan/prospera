"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { undoCampusAction } from "@/app/actions/orbit-campus-actions";
import {
  comparePeopleAction,
  markTodayVisitAction,
  setAsideNoticeAction,
  setTodayStageAction,
  shortlistNoticeAction,
  undoSetAsideNoticeAction,
  undoShortlistNoticeAction,
  undoTodayStageAction,
  type ComparePerson,
} from "@/app/actions/orbit-today-actions";
import { CampusBlock, CampusQuote } from "@/components/orbit/opportunity/campus-block";
import { button, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite, type WriteResult } from "@/components/orbit/opportunity/use-orbit-write";
import { useOrbitToast } from "@/components/orbit/orbit-toast";
import { TierMark } from "@/components/orbit/tier-mark";
import { TodayStrip } from "@/components/orbit/today/today-strip";
import { WriteComposer, type WriteRequest } from "@/components/orbit/write/composer";
import { countOf } from "@/lib/orbit/dates";
import { EVIDENCE_PARAM } from "@/lib/orbit/paths";
import type { TodayAction, TodayPage, TodayRow, TodaySub } from "@/lib/orbit/today";
import { countRows, keepRows } from "@/lib/orbit/today-settle";
import type { StripLayout, StripTick } from "@/lib/orbit/today-strip";
import { GROUP_WORD, headlineOf, leadOf, TODAY_GROUPS, totalOf, type TodayGroup } from "@/lib/orbit/today-words";
import type { OrbitTier } from "@/lib/orbit/tiers";
import { cn } from "@/lib/utils/cn";

/**
 * Today (spec section 2): one ordered list of what needs this person, worked
 * without leaving the page.
 *
 * The server decides what is on the list, in what order and in what words
 * (`buildToday`). This screen draws it and does three things of its own:
 *
 *   - it settles a row in place. After a write the server no longer lists
 *     the row, and the screen keeps it where it was as one line with Undo,
 *     so the other rows do not jump (`keepRows`);
 *   - it opens the composer for a row that writes to someone. Nothing is
 *     sent from the list: a person reads the message there and presses Send;
 *   - it shows the people in range side by side for "Whom to ask".
 *
 * Undo reverses that one change. The server refuses when the record has
 * moved on since, and then the line stays and its Undo goes.
 */

export type TodayStripData = { layouts: ReadonlyArray<{ from: number; layout: StripLayout }>; ticks: readonly StripTick[]; later: string | null };

type Props = {
  page: TodayPage;
  strip: TodayStripData;
  /** The chosen community's slug, for the reads this screen makes. */
  community: string | null;
  /** Fixtures mode only, for looking at a settled line: the first rows that can settle are shown settled. Nothing is written. */
  showSettled?: boolean;
};

type Settled = { text: string; undo: (() => void) | null };
type Filter = "all" | TodayGroup;
type Compare = { id: string; opportunityId: string; people: ComparePerson[] | null; error: string | null };

const inlineLink = "inline-flex items-center text-[14px] font-[580] text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4 max-[900px]:min-h-[44px]";
/** A control in a row's right-hand column: the width of the column, and the width of the screen on a phone. */
const stacked = "w-full min-[901px]:justify-center";

const matchHref = (noticeHref: string, personId: string) => `${noticeHref}${noticeHref.includes("?") ? "&" : "?"}${EVIDENCE_PARAM}=${personId}`;

const partly = (r: { undone: number; changed: number }) =>
  r.changed ? `Undone for ${countOf(r.undone, "person", "people")}. ${r.changed === 1 ? "One had" : `${r.changed} had`} been changed since and stayed as it was.` : "Undone. It is back on your list.";

/** The words of the first control on a row that settles it, for the fixtures-only look at a settled line. */
function sampleSettled(rows: readonly TodayRow[]): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const r of rows) {
    const act = [r.main, r.second, ...r.quiet].find((a): a is Extract<TodayAction, { said: string }> => a != null && "said" in a);
    if (act && out.length < 2 && !out.some(([, said]) => said === act.said)) out.push([r.id, act.said]);
    const sub = r.subs[0];
    if (sub && "said" in sub.second) out.push([sub.id, sub.second.said]);
  }
  return out;
}

function Facts({ facts, tier, notice }: { facts: readonly string[]; tier: OrbitTier | null; notice: { title: string; href: string } | null }) {
  if (!facts.length && !tier && !notice) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-orbit-text">
      {facts.map((f) => (
        <span key={f}>{f}</span>
      ))}
      {tier ? <TierMark tier={tier} /> : null}
      {notice ? (
        <Link href={notice.href} className={inlineLink}>
          View notice<span className="sr-only">: {notice.title}</span>
        </Link>
      ) : null}
    </p>
  );
}

function SettledLine({ id, settled, pending, focus, inner = false }: { id: string; settled: Settled; pending: boolean; focus: boolean; inner?: boolean }) {
  const ref = useRef<HTMLParagraphElement>(null);
  // The control that settled the row is gone with it. Focus moves to the line, so a keyboard is not sent back to the top of the page.
  useEffect(() => {
    if (!focus) return;
    const el = ref.current;
    if (el && (!document.activeElement || document.activeElement === document.body)) (el.querySelector("button") ?? el).focus();
  }, [focus]);
  return (
    <p ref={ref} tabIndex={-1} data-settled={id} role="status" className={cn("flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-1 text-[14px] outline-none", inner ? "py-1" : "py-2")}>
      <span className={cn(overline, "flex-none text-orbit-mint")}>
        <span aria-hidden="true">✓ </span>Settled
      </span>
      <span className="min-w-0 flex-[1_1_240px] text-orbit-text">{settled.text}</span>
      {settled.undo ? (
        <button type="button" className={quiet} disabled={pending} onClick={settled.undo}>
          Undo
        </button>
      ) : null}
    </p>
  );
}

function ComparePanel({ compare, title, noticeHref, onAsk }: { compare: Compare; title: string; noticeHref: string; onAsk: (person: ComparePerson) => void }) {
  return (
    <div role="region" aria-label={`People in range for ${title}`} aria-busy={!compare.people && !compare.error} className="mt-1 border-t border-orbit-rule pt-3">
      {compare.error ? (
        <p role="alert" className="text-[14px] text-orbit-amber">
          {compare.error}
        </p>
      ) : !compare.people ? (
        <p className="text-[14px] text-orbit-muted">Reading the people in range…</p>
      ) : compare.people.length === 0 ? (
        <p className="text-[14px] text-orbit-muted">Nobody is in range for this notice now.</p>
      ) : (
        <ul className="grid gap-x-5 gap-y-5 min-[901px]:grid-cols-[repeat(auto-fit,minmax(190px,1fr))]">
          {compare.people.map((p) => (
            <li key={p.id} className="flex min-w-0 flex-col gap-1.5 max-[900px]:border-t max-[900px]:border-orbit-rule max-[900px]:pt-3 max-[900px]:first:border-t-0 max-[900px]:first:pt-0">
              <p>
                <Link href={matchHref(noticeHref, p.id)} className="text-[15px] font-semibold text-orbit-ink hover:underline hover:underline-offset-4">
                  {p.name}
                </Link>
                {p.role ? <span className="block text-[13px] text-orbit-muted">{p.role}</span> : null}
              </p>
              <p className="flex flex-wrap items-center gap-x-2">
                <TierMark tier={p.tier} />
                {p.tierNote ? <span className="text-[13px] text-orbit-muted">{p.tierNote}</span> : null}
              </p>
              <p className="text-[14px] text-orbit-text">{p.why}</p>
              {p.check.length ? (
                <ul className="flex flex-col gap-1 text-[13px] text-orbit-muted">
                  {p.check.map((c) => (
                    <li key={c}>
                      <span className="font-semibold text-orbit-amber">To check.</span> {c}
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="text-[13px] text-orbit-muted">
                Last funded: {p.lastFunded} · {p.stateWord}
              </p>
              {p.canAsk ? (
                <p className="mt-auto pt-1">
                  <button type="button" className={cn(button, "max-[900px]:w-full")} onClick={() => onAsk(p)}>
                    Ask {p.firstName}
                  </button>
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <p className="pt-3 text-[13px] text-orbit-muted">Asking opens the message to read first. Nothing is sent from this list.</p>
    </div>
  );
}

export function TodayScreen({ page, strip, community, showSettled = false }: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const [settled, setSettled] = useState<ReadonlyMap<string, Settled>>(() => new Map());
  const [rows, setRows] = useState(page.rows);
  const [seen, setSeen] = useState(page.rows);
  const [writing, setWriting] = useState<{ id: string; request: WriteRequest } | null>(null);
  const [compare, setCompare] = useState<Compare | null>(null);
  const asked = useRef(0);
  const lastSettled = useRef<string | null>(null);
  const { pending, write } = useOrbitWrite();
  const toast = useOrbitToast();

  // The server has answered again. Rows keep their places: a settled row stays where it was, as one line.
  if (seen !== page.rows) {
    setSeen(page.rows);
    setRows(keepRows(rows, page.rows, new Set(settled.keys())));
  }

  // The same stamp Discover keeps, a moment after the page is read, so "New" moves forward across days.
  useEffect(() => {
    const t = window.setTimeout(() => void markTodayVisitAction().catch(() => undefined), 4000);
    return () => window.clearTimeout(t);
  }, []);

  // Fixtures mode only: a look at the settled line. Nothing was written, and Undo says so.
  useEffect(() => {
    if (!showSettled) return;
    const said = () => toast({ message: "Fixtures mode. Nothing was saved or sent." });
    setSettled(new Map(sampleSettled(page.rows).map(([id, text]) => [id, { text, undo: said }])));
    // Once, for the rows the page opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSettled]);

  const done = useMemo(() => new Set(settled.keys()), [settled]);
  const counts = useMemo(() => countRows(rows, done), [rows, done]);
  const total = totalOf(counts);
  const shown = filter === "all" ? rows : rows.filter((r) => r.group === filter);

  const settle = (id: string, line: Settled) => {
    lastSettled.current = id;
    setCompare((c) => (c?.id === id ? null : c));
    setSettled((m) => new Map(m).set(id, line));
  };
  const unsettle = (id: string) =>
    setSettled((m) => {
      const next = new Map(m);
      next.delete(id);
      return next;
    });

  /** One Undo. A refusal means the record has moved on: the line stays, and its Undo goes. */
  const undo = <R extends WriteResult>(id: string, call: () => Promise<R>, said: (r: Extract<R, { ok: true }>) => string) =>
    write(
      async () => {
        const res = await call();
        if (!res.ok && !res.fixtures) setSettled((m) => (m.has(id) ? new Map(m).set(id, { text: m.get(id)!.text, undo: null }) : m));
        return res;
      },
      (r) => {
        unsettle(id);
        return { message: said(r) };
      },
    );

  const openCompare = (id: string, opportunityId: string) => {
    if (compare?.id === id) return setCompare(null);
    const mine = ++asked.current;
    setCompare({ id, opportunityId, people: null, error: null });
    comparePeopleAction({ opportunityId, community })
      .then((res) => {
        if (asked.current !== mine) return;
        setCompare(res.ok ? { id, opportunityId, people: res.people, error: null } : { id, opportunityId, people: null, error: res.error });
      })
      .catch(() => {
        if (asked.current === mine) setCompare({ id, opportunityId, people: null, error: "The people could not be read. Try again." });
      });
  };

  /** What a control does. `id` is the row, or the notice inside the New row, that the change settles. */
  const run = (action: TodayAction, id: string) => {
    switch (action.do) {
      case "compose":
        return setWriting({ id, request: { opportunityId: action.opportunityId, people: action.people } });
      case "compare":
        return openCompare(id, action.opportunityId);
      case "stage": {
        const { recipientId, opportunityId, stage } = action;
        return write(
          () => setTodayStageAction({ recipientId, opportunityId, stage }),
          (r) => {
            const { previous, stamp } = r;
            settle(id, { text: action.said, undo: previous && stamp ? () => undo(id, () => undoTodayStageAction({ recipientId, opportunityId, stage, stamp, previous }), () => "Undone. It is back on your list.") : null });
            return null;
          },
        );
      }
      case "shortlist": {
        const { opportunityId } = action;
        return write(
          () => shortlistNoticeAction({ opportunityId, people: action.people }),
          (r) => {
            const missed = r.failed ? ` ${countOf(r.failed, "person", "people")} could not be shortlisted.` : "";
            settle(id, { text: `${action.said} Nothing has been sent.${missed}`, undo: () => undo(id, () => undoShortlistNoticeAction({ opportunityId, people: r.done }), partly) });
            return null;
          },
        );
      }
      case "dismiss": {
        const { opportunityId } = action;
        return write(
          () => setAsideNoticeAction({ opportunityId, people: action.people }),
          (r) => {
            settle(id, { text: action.said, undo: () => undo(id, () => undoSetAsideNoticeAction({ opportunityId, people: r.cleared }), partly) });
            return null;
          },
        );
      }
      case "link":
        return;
    }
  };

  const control = (action: TodayAction, id: string, look: string, key?: string) =>
    action.do === "link" ? (
      <Link key={key} href={action.href} className={look}>
        {action.label}
      </Link>
    ) : (
      <button key={key} type="button" className={look} disabled={pending && action.do !== "compose" && action.do !== "compare"} aria-expanded={action.do === "compare" ? compare?.id === id : undefined} onClick={() => run(action, id)}>
        {action.label}
      </button>
    );

  const sub = (s: TodaySub) => {
    const line = settled.get(s.id);
    return (
      <li key={s.id} className="border-t border-orbit-rule py-3">
        {line ? (
          <SettledLine id={s.id} settled={line} pending={pending} focus={lastSettled.current === s.id} inner />
        ) : (
          <div className="flex flex-wrap items-start gap-x-5 gap-y-3">
            <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-1">
              <h3 className="text-[16px] font-semibold text-orbit-ink">{s.title}</h3>
              <Facts facts={s.facts} tier={s.tier} notice={{ title: s.title, href: s.href }} />
              <p className="text-[14px] text-orbit-muted">{s.names}</p>
            </div>
            <div className="flex flex-none flex-wrap gap-2 max-[900px]:w-full max-[900px]:flex-col">
              {control(s.main, s.id, button)}
              {control(s.second, s.id, button)}
            </div>
          </div>
        )}
      </li>
    );
  };

  const row = (r: TodayRow) => {
    const line = settled.get(r.id);
    if (line) {
      return (
        <li key={r.id} className="border-t border-orbit-rule">
          <SettledLine id={r.id} settled={line} pending={pending} focus={lastSettled.current === r.id} />
        </li>
      );
    }
    const wide = r.kind === "new";
    return (
      <li key={r.id} data-row={r.kind} className="grid gap-x-7 gap-y-3 border-t border-orbit-rule py-[22px] min-[901px]:grid-cols-[clamp(104px,11vw,168px)_minmax(0,1fr)_clamp(196px,17vw,240px)]">
        <div className="flex flex-col gap-2 max-[900px]:flex-row max-[900px]:items-baseline max-[900px]:gap-3">
          <p className={cn("font-orbit-serif text-[46px] font-[450] leading-[0.95] tracking-[-0.03em] max-[900px]:text-[34px]", r.figure.warn ? "text-orbit-amber" : "text-orbit-ink")}>{r.figure.value}</p>
          <p className={cn(overline, "text-orbit-muted")}>{r.figure.label}</p>
        </div>

        <div className={cn("flex min-w-0 flex-col gap-2", wide && "min-[901px]:col-span-2")}>
          <p className={cn(overline, r.overWarn ? "text-orbit-amber" : "text-orbit-blue")}>{r.over}</p>
          <h2 className="max-w-[820px] text-balance font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">{r.headline}</h2>
          {r.body ? <p className="max-w-[760px] text-orbit-text">{r.body}</p> : null}
          {r.note ? (
            <p className="max-w-[760px] border-l-2 border-orbit-line pl-4">
              <span className="block text-[15px] text-orbit-ink">{r.note.text}</span>
              <span className={cn(overline, "mt-1 block text-orbit-muted")}>{r.note.by}</span>
            </p>
          ) : null}
          {r.campus?.payload.block?.quote ? <CampusQuote quote={r.campus.payload.block.quote} /> : null}
          <Facts facts={r.facts} tier={r.tier} notice={r.notice} />
          {compare?.id === r.id && r.notice ? <ComparePanel compare={compare} title={r.notice.title} noticeHref={r.notice.href} onAsk={(p) => setWriting({ id: r.id, request: { opportunityId: compare.opportunityId, people: [p.id] } })} /> : null}
          {r.subs.length ? <ul className="mt-1 flex flex-col border-b border-orbit-rule">{r.subs.map(sub)}</ul> : null}
          <p className="text-[13px] text-orbit-muted">{r.why}</p>
        </div>

        {wide ? null : (
          <div className="flex flex-col items-stretch gap-2">
            {r.main ? control(r.main, r.id, cn(primary, stacked)) : null}
            {r.second ? control(r.second, r.id, cn(button, stacked)) : null}
            {r.campus ? (
              <CampusBlock
                opportunityId={r.campus.opportunityId}
                campus={r.campus.payload}
                controlsOnly
                onSaid={(said) => {
                  const { opportunityId } = r.campus!;
                  settle(r.id, { text: said.message, undo: () => undo(r.id, () => undoCampusAction({ opportunityId, stamp: said.stamp, previous: said.previous }), () => "Undone. It is back on your list.") });
                }}
              />
            ) : null}
            {r.quiet.map((a) => control(a, r.id, cn(quiet, stacked), a.label))}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-2.5 pb-5 pt-[clamp(18px,2.4vw,34px)]">
        <p className={cn(overline, "text-orbit-blue")}>{page.dateLine}</p>
        <h1 className="max-w-[1100px] text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink" aria-live="polite">
          {headlineOf(total)}
        </h1>
        <p className="max-w-[900px] text-orbit-lead text-orbit-text">{leadOf(counts, page.motion.length)}</p>
        {page.notes.map((note) => (
          <p key={note} className="max-w-[900px] text-[14px] text-orbit-amber">
            {note}
          </p>
        ))}
      </header>

      <TodayStrip layouts={strip.layouts} ticks={strip.ticks} dates={page.dates} later={strip.later} />

      <div role="group" aria-label="Show" className="flex flex-wrap gap-2 border-t border-orbit-rule py-3">
        {(["all", ...TODAY_GROUPS] as const).map((g) => {
          const n = g === "all" ? total : counts[g];
          const on = filter === g;
          return (
            <button
              key={g}
              type="button"
              aria-pressed={on}
              onClick={() => setFilter(g)}
              className={cn("inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-[14px] font-[580] max-[900px]:min-h-[44px]", on ? "border-orbit-ink text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-ink")}
            >
              {/* The space is for a screen reader, which would otherwise run the word and the count together. */}
              {g === "all" ? "Everything" : GROUP_WORD[g]}{" "}
              <span className="font-orbit-mono text-[11.5px] text-orbit-muted">{n}</span>
            </button>
          );
        })}
      </div>

      {shown.length ? (
        <ol className="flex flex-col border-b border-orbit-rule">{shown.map(row)}</ol>
      ) : (
        <p className="border-y border-orbit-rule py-8 text-orbit-text">
          {filter === "all" ? "Nobody is waiting on you, no date you control is close, and nothing new has arrived since your last visit." : `Nothing under ${GROUP_WORD[filter]} right now.`}
        </p>
      )}

      <section aria-labelledby="today-motion" className="flex flex-col pt-12">
        <h2 id="today-motion" className="flex items-baseline gap-3 font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
          In motion, not your move
          <span className="font-orbit-mono text-[12px] tracking-normal text-orbit-muted">{page.motion.length}</span>
        </h2>
        <p className="pb-4 pt-1 text-[14px] text-orbit-muted">{page.motion.length ? "Waiting on someone else. Each one returns to the list above when it needs you." : "Nothing is waiting on someone else."}</p>
        {page.motion.length ? (
          <ul className="flex flex-col border-b border-orbit-rule">
            {page.motion.map((m) => (
              <li key={m.id} className="grid items-baseline gap-x-6 gap-y-0.5 border-t border-orbit-rule py-3 min-[901px]:grid-cols-[minmax(140px,220px)_minmax(0,1fr)_auto]">
                <span className="text-[15px] font-semibold text-orbit-ink">{m.who}</span>
                <span className="text-[15px] text-orbit-text">{m.text}</span>
                <Link href={m.href} className={inlineLink}>
                  {m.wait}
                  {m.action ? <span className="sr-only">. {m.action}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <p className="max-w-[900px] pb-6 pt-10 text-[13px] text-orbit-muted">
        Today is ordered by who is waiting on you, then by dates you control, then messages with no answer past the team’s reply window, new opportunities and missing facts. Fit never comes first. Prospera does not read anyone’s mailbox: an answer shows
        here once it is recorded or comes back through a message’s own links.
      </p>

      <WriteComposer
        request={writing?.request ?? null}
        onClose={() => setWriting(null)}
        onSent={(sent) => {
          // A reply leaves its row where it is, saying a reply went. Anything else moves the match on, and its row settles.
          if (!writing || sent.mode === "reply") return;
          const whom = sent.firstNames.length === 1 ? sent.firstNames[0]! : `${sent.count} people`;
          settle(writing.id, { text: `${sent.mode === "nudge" ? "Nudge sent" : "Message sent"} to ${whom}. Now waiting on ${sent.firstNames.length === 1 ? "them" : "their answers"}.`, undo: null });
        }}
      />
    </div>
  );
}
