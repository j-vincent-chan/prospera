"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { undoCampusAction } from "@/app/actions/orbit-campus-actions";
import { closeSettledAction, recordSettledAction } from "@/app/actions/orbit-settled-actions";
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
import { button, overline, primary, quiet, STATUS_LOOK } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { useOrbitToast } from "@/components/orbit/orbit-toast";
import { PersonAvatar, PersonFaces } from "@/components/orbit/person-avatar";
import { TierMark } from "@/components/orbit/tier-mark";
import { PARENT_NOTE } from "@/lib/orbit/opportunities/parent";
import { ParentList, TodayStrip } from "@/components/orbit/today/today-strip";
import { WriteComposer, type WriteRequest } from "@/components/orbit/write/composer";
import { countOf } from "@/lib/orbit/dates";
import { EVIDENCE_PARAM } from "@/lib/orbit/paths";
import type { TodayAction, TodayPage, TodayRow, TodaySub } from "@/lib/orbit/today";
import { countRows, keepRows } from "@/lib/orbit/today-settle";
import { SETTLED_DAYS, type SettledUndo } from "@/lib/orbit/today-settled";
import type { StripLayout, StripTick } from "@/lib/orbit/today-strip";
import { GROUP_WORD, headlineOf, leadOf, TODAY_GROUPS, totalOf, type TodayGroup } from "@/lib/orbit/today-words";
import type { OrbitTier } from "@/lib/orbit/tiers";
import { cn } from "@/lib/utils/cn";

/**
 * Today (spec section 2): one ordered list of what needs this person, worked
 * without leaving the page.
 *
 * The server decides what is on the list, in what order and in what words
 * (`buildToday`). This screen draws it one group at a time, ten rows to begin
 * with, opening on "Waiting on you" or the first group after it that holds
 * anything. It does three things of its own:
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
  /** The group the page opens on. Left out, it is the first group with something in it. */
  open?: TodayGroup;
};

/** A row settled on this visit: its line, what Undo needs, and the stored line's id once it has been kept for the Settled tab. */
type Settled = { text: string; undo: SettledUndo | null; notice: NoticeRef | null; saved: string | null; /** Fixtures mode only: a look at the line. Nothing was written. */ sample?: boolean };
type NoticeRef = { id: string; title: string; href: string };
type Filter = TodayGroup | "settled";
/** How many rows a tab opens with, and how many "Show more" adds. */
const PAGE = 10;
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
          Details<span className="sr-only"> of {notice.title}</span>
        </Link>
      ) : null}
    </p>
  );
}

function SettledLine({ id, settled, pending, focus, onUndo, inner = false }: { id: string; settled: Settled; pending: boolean; focus: boolean; onUndo: (() => void) | null; inner?: boolean }) {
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
      {onUndo ? (
        <button type="button" className={quiet} disabled={pending} onClick={onUndo}>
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
              <div className="flex items-start gap-2.5">
                <PersonAvatar name={p.name} photo={p.photo} size={36} className="mt-0.5" />
                <p className="min-w-0">
                  <Link href={matchHref(noticeHref, p.id)} className="text-[15px] font-semibold text-orbit-ink hover:underline hover:underline-offset-4">
                    {p.name}
                  </Link>
                  {p.role ? <span className="block text-[13px] text-orbit-muted">{p.role}</span> : null}
                </p>
              </div>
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

export function TodayScreen({ page, strip, community, showSettled = false, open }: Props) {
  // The page opens on the first group with something in it, "Waiting on you" before any other.
  const [filter, setFilter] = useState<Filter>(() => open ?? TODAY_GROUPS.find((g) => page.counts[g] > 0) ?? "you");
  // Stored lines that were undone on this visit, and ones whose Undo was refused. The server says the same on the next read.
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  const [stuck, setStuck] = useState<ReadonlySet<string>>(() => new Set());
  const [limit, setLimit] = useState(PAGE);
  const [allParents, setAllParents] = useState(false);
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
    setSettled(new Map(sampleSettled(page.rows).map(([id, text]) => [id, { text, undo: null, notice: null, saved: null, sample: true }])));
    // Once, for the rows the page opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSettled]);

  const done = useMemo(() => new Set(settled.keys()), [settled]);
  const counts = useMemo(() => countRows(rows, done), [rows, done]);
  const total = totalOf(counts);
  const inGroup = filter === "settled" ? [] : rows.filter((r) => r.group === filter);
  const shown = inGroup.slice(0, limit);
  const more = inGroup.length - shown.length;
  // Under Dates the open notices come first and the forecasts after, each under its own heading. Every other tab is one list.
  const forecast = (r: TodayRow) => r.status === "forecast";
  const parts: Array<{ key: string; label: string | null; note: string; count: number; rows: TodayRow[] }> =
    filter === "dates"
      ? [
          { key: "open", label: "Open", note: "The sponsor is taking applications.", count: inGroup.filter((r) => !forecast(r)).length, rows: shown.filter((r) => !forecast(r)) },
          { key: "forecast", label: "Forecasted", note: "Announced, not open yet. A date here is the sponsor’s estimate, and some have none.", count: inGroup.filter(forecast).length, rows: shown.filter(forecast) },
        ].filter((part) => part.rows.length)
      : [{ key: "all", label: null, note: "", count: inGroup.length, rows: shown }];

  const settle = (id: string, line: { text: string; undo: SettledUndo | null }, notice: NoticeRef | null) => {
    lastSettled.current = id;
    setCompare((c) => (c?.id === id ? null : c));
    setSettled((m) => new Map(m).set(id, { ...line, notice, saved: null }));
    // Kept for the Settled tab. The row has settled whether or not this goes through.
    recordSettledAction({ rowId: id, opportunityId: notice?.id ?? null, title: notice?.title ?? null, text: line.text, undo: line.undo })
      .then((res) => {
        const saved = res.ok ? res.id : null;
        if (saved) setSettled((m) => (m.has(id) ? new Map(m).set(id, { ...m.get(id)!, saved }) : m));
      })
      .catch(() => undefined);
  };
  const unsettle = (id: string) =>
    setSettled((m) => {
      const next = new Map(m);
      next.delete(id);
      return next;
    });

  /** The Undo action a change has, with what it says once it is done. */
  const undoCall = async (u: SettledUndo): Promise<{ ok: true; message: string } | { ok: false; error: string; fixtures?: true }> => {
    const back = "Undone. It is back on your list.";
    switch (u.do) {
      case "shortlist": {
        const r = await undoShortlistNoticeAction({ opportunityId: u.opportunityId, people: u.people });
        return r.ok ? { ok: true, message: partly(r) } : r;
      }
      case "set_aside": {
        const r = await undoSetAsideNoticeAction({ opportunityId: u.opportunityId, people: u.people });
        return r.ok ? { ok: true, message: partly(r) } : r;
      }
      case "stage": {
        const r = await undoTodayStageAction({ recipientId: u.recipientId, opportunityId: u.opportunityId, stage: u.stage, stamp: u.stamp, previous: u.previous });
        return r.ok ? { ok: true, message: back } : r;
      }
      case "campus": {
        const r = await undoCampusAction({ opportunityId: u.opportunityId, stamp: u.stamp, previous: u.previous });
        return r.ok ? { ok: true, message: back } : r;
      }
    }
  };

  /**
   * One Undo, from the line in the list or from the Settled tab. A refusal
   * means the record has moved on: the line stays, and its Undo goes. `rowId`
   * is the row settled on this visit, and `saved` the stored line, where
   * there is one of each.
   */
  const undo = (u: SettledUndo, at: { rowId: string | null; saved: string | null }) =>
    write(
      async () => {
        const res = await undoCall(u);
        if (!res.ok && !res.fixtures) {
          const { rowId, saved } = at;
          if (rowId) setSettled((m) => (m.has(rowId) ? new Map(m).set(rowId, { ...m.get(rowId)!, undo: null }) : m));
          if (saved) {
            setStuck((set) => new Set(set).add(saved));
            void closeSettledAction({ id: saved, outcome: "refused" }).catch(() => undefined);
          }
        }
        return res;
      },
      (r) => {
        if (at.rowId) unsettle(at.rowId);
        if (at.saved) {
          const { saved } = at;
          setGone((set) => new Set(set).add(saved));
          void closeSettledAction({ id: saved, outcome: "undone" }).catch(() => undefined);
        }
        return { message: r.message };
      },
    );
  /** The Undo on a line settled on this visit. */
  const undoOf = (id: string, line: Settled): (() => void) | null =>
    line.sample ? () => toast({ message: "Fixtures mode. Nothing was saved or sent." }) : line.undo ? () => undo(line.undo!, { rowId: id, saved: line.saved }) : null;

  // The Settled tab: what was settled on this visit and is not yet in the server's list, then the stored lines, newest first.
  const stored = new Set(page.settled.map((l) => l.id));
  const here = new Map(Array.from(settled).flatMap(([rowId, l]) => (l.saved ? [[l.saved, rowId] as const] : [])));
  const history: Array<{ key: string; when: string; text: string; notice: { title: string; href: string } | null; undo: SettledUndo | null; rowId: string | null; saved: string | null }> = [
    ...Array.from(settled)
      .filter(([, l]) => !l.sample && !(l.saved && stored.has(l.saved)))
      .reverse()
      .map(([rowId, l]) => ({ key: `here:${rowId}`, when: "Just now", text: l.text, notice: l.notice, undo: l.undo, rowId, saved: l.saved })),
    ...page.settled.filter((l) => !gone.has(l.id)).map((l) => ({ key: l.id, when: l.when, text: l.text, notice: l.notice, undo: stuck.has(l.id) ? null : l.undo, rowId: here.get(l.id) ?? null, saved: l.id })),
  ];
  const moreSettled = filter === "settled" ? Math.max(0, history.length - limit) : 0;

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

  /** The notice a settled line is about: the row's own, or the notice inside the New row. */
  const noticeOf = (id: string, opportunityId: string): NoticeRef | null => {
    for (const r of rows) {
      if (r.id === id && r.notice) return { id: opportunityId, ...r.notice };
      const s = r.subs.find((x) => x.id === id);
      if (s) return { id: opportunityId, title: s.title, href: s.href };
    }
    return null;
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
            settle(id, { text: action.said, undo: previous && stamp ? { do: "stage", recipientId, opportunityId, stage, stamp, previous } : null }, noticeOf(id, opportunityId));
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
            settle(id, { text: `${action.said} Nothing has been sent.${missed}`, undo: { do: "shortlist", opportunityId, people: r.done } }, noticeOf(id, opportunityId));
            return null;
          },
        );
      }
      case "dismiss": {
        const { opportunityId } = action;
        return write(
          () => setAsideNoticeAction({ opportunityId, people: action.people }),
          (r) => {
            settle(id, { text: action.said, undo: r.cleared.length ? { do: "set_aside", opportunityId, people: r.cleared } : null }, noticeOf(id, opportunityId));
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
          <SettledLine id={s.id} settled={line} pending={pending} focus={lastSettled.current === s.id} onUndo={undoOf(s.id, line)} inner />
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
          <SettledLine id={r.id} settled={line} pending={pending} focus={lastSettled.current === r.id} onUndo={undoOf(r.id, line)} />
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
          <p className={cn(overline, "flex flex-wrap items-center gap-x-3 gap-y-1.5", r.overWarn ? "text-orbit-amber" : "text-orbit-blue")}>
            {r.status ? (
              <span data-status={r.status} className={cn("inline-flex items-center rounded-full border px-2.5 py-[3px]", STATUS_LOOK[r.status])}>
                {r.status === "forecast" ? "Forecast" : "Open"}
              </span>
            ) : null}
            <span className="min-w-0">{r.over}</span>
          </p>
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
            {r.main && r.main.do === "compare" && r.faces?.length ? (
              // Who "the three" are, as small round pictures after the button. They stand outside it, so the button is still called what it says.
              <span className="flex items-center gap-2.5">
                {control(r.main, r.id, cn(primary, stacked, "min-w-0 flex-1"))}
                <PersonFaces people={r.faces} />
              </span>
            ) : r.main ? (
              control(r.main, r.id, cn(primary, stacked))
            ) : null}
            {r.second ? control(r.second, r.id, cn(button, stacked)) : null}
            {r.campus ? (
              <CampusBlock
                opportunityId={r.campus.opportunityId}
                campus={r.campus.payload}
                controlsOnly
                onSaid={(said) => {
                  const { opportunityId } = r.campus!;
                  settle(r.id, { text: said.message, undo: { do: "campus", opportunityId, stamp: said.stamp, previous: said.previous } }, noticeOf(r.id, opportunityId));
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

      <TodayStrip layouts={strip.layouts} ticks={strip.ticks} dates={page.dates} later={strip.later} parents={page.parents} />

      <div role="group" aria-label="Show" className="flex flex-wrap gap-2 border-t border-orbit-rule py-3">
        {TODAY_GROUPS.map((g) => {
          const n = counts[g];
          const on = filter === g;
          return (
            <button
              key={g}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setFilter(g);
                setLimit(PAGE);
              }}
              className={cn("inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-[14px] font-[580] max-[900px]:min-h-[44px]", on ? "border-orbit-ink text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-ink")}
            >
              {/* The space is for a screen reader, which would otherwise run the word and the count together. */}
              {GROUP_WORD[g]}{" "}
              <span className="font-orbit-mono text-[11.5px] text-orbit-muted">{n}</span>
            </button>
          );
        })}
        {/* Not something that needs anyone: what this person already dealt with, kept for thirty days. */}
        <button
          type="button"
          aria-pressed={filter === "settled"}
          data-tab="settled"
          onClick={() => {
            setFilter("settled");
            setLimit(PAGE);
          }}
          className={cn("inline-flex min-h-[40px] items-center gap-2 rounded-full border border-dashed px-4 text-[14px] font-[580] max-[900px]:min-h-[44px]", filter === "settled" ? "border-orbit-ink text-orbit-ink" : "border-orbit-line text-orbit-muted hover:text-orbit-ink")}
        >
          Settled{" "}
          <span className="font-orbit-mono text-[11.5px] text-orbit-muted">{history.length}</span>
        </button>
      </div>

      {filter === "settled" ? (
        <section aria-label="Settled" data-part="settled" className="flex flex-col border-t border-orbit-rule">
          <p className="max-w-[820px] py-3 text-[13px] text-orbit-muted">
            What you settled in the last {SETTLED_DAYS} days, newest first. Undo steps back that one change, and only while the record is as you left it.
          </p>
          {history.length ? (
            <ol className="flex flex-col border-b border-orbit-rule">
              {history.slice(0, limit).map((h) => (
                <li key={h.key} data-history={h.saved ?? h.key} className="grid items-baseline gap-x-6 gap-y-1 border-t border-orbit-rule py-3 min-[901px]:grid-cols-[92px_minmax(0,1fr)_minmax(64px,auto)]">
                  <span className={cn(overline, "text-orbit-muted")}>{h.when}</span>
                  <span className="min-w-0 text-[15px] text-orbit-text">
                    {h.text}
                    {h.notice ? (
                      <>
                        {" "}
                        <Link href={h.notice.href} className={inlineLink}>
                          Details<span className="sr-only"> of {h.notice.title}</span>
                        </Link>
                      </>
                    ) : null}
                  </span>
                  {h.undo ? (
                    <button type="button" className={cn(quiet, "justify-self-start min-[901px]:justify-self-end")} disabled={pending} onClick={() => undo(h.undo!, { rowId: h.rowId, saved: h.saved })}>
                      Undo
                    </button>
                  ) : (
                    <span className="text-[13px] text-orbit-muted min-[901px]:text-right">No undo</span>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="border-y border-orbit-rule py-8 text-orbit-text">Nothing settled in the last {SETTLED_DAYS} days.</p>
          )}
          {moreSettled > 0 ? (
            <p className="py-4">
              <button type="button" className={cn(button, "max-[900px]:w-full")} onClick={() => setLimit((n) => n + PAGE)}>
                Show {Math.min(PAGE, moreSettled)} more
                <span className="pl-2 font-orbit-mono text-[11.5px] text-orbit-muted">{moreSettled} left</span>
              </button>
            </p>
          ) : null}
        </section>
      ) : shown.length ? (
        parts.map((part) => (
          <section key={part.key} data-part={part.key} aria-label={part.label ?? GROUP_WORD[filter]} className="flex flex-col">
            {part.label ? (
              <h2 className="flex flex-wrap items-baseline gap-x-3 border-t border-orbit-rule pb-1 pt-5">
                <span className={cn(overline, "text-orbit-ink")}>{part.label}</span>{" "}
                <span className="font-orbit-mono text-[11.5px] text-orbit-muted">{part.count}</span>{" "}
                <span className="text-[13px] text-orbit-muted">{part.note}</span>
              </h2>
            ) : null}
            <ol className="flex flex-col border-b border-orbit-rule">{part.rows.map(row)}</ol>
          </section>
        ))
      ) : (
        <p className="border-y border-orbit-rule py-8 text-orbit-text">
          {total === 0 ? "Nobody is waiting on you, no date you control is close, and nothing new has arrived since your last visit." : `Nothing under ${GROUP_WORD[filter]} right now.`}
        </p>
      )}
      {more > 0 ? (
        <p className="py-4">
          <button type="button" className={cn(button, "max-[900px]:w-full")} onClick={() => setLimit((n) => n + PAGE)}>
            Show {Math.min(PAGE, more)} more
            <span className="pl-2 font-orbit-mono text-[11.5px] text-orbit-muted">{more} left</span>
          </button>
        </p>
      ) : null}

      {/* Parent announcements belong with the dates, and ask nothing of anyone: they are listed, not counted. */}
      {filter === "dates" && page.parents.length ? (
        <section aria-labelledby="today-parents" data-part="parents" className="flex flex-col pt-6">
          <h2 id="today-parents" className="flex flex-wrap items-baseline gap-x-3 pb-1">
            <span className={cn(overline, "text-orbit-ink")}>NIH parent announcements</span>{" "}
            <span className="font-orbit-mono text-[11.5px] text-orbit-muted">{page.parents.length}</span>
          </h2>
          <p className="max-w-[760px] pb-2 text-[13px] text-orbit-muted">{PARENT_NOTE}</p>
          <div className="border-y border-orbit-rule">
            <ParentList parents={allParents ? page.parents : page.parents.slice(0, PAGE)} />
          </div>
          {page.parents.length > PAGE ? (
            <p className="py-4">
              <button type="button" className={cn(button, "max-[900px]:w-full")} aria-expanded={allParents} onClick={() => setAllParents((v) => !v)}>
                {allParents ? "Show the next ten only" : `Show all ${page.parents.length}`}
              </button>
            </p>
          ) : null}
        </section>
      ) : null}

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
          settle(writing.id, { text: `${sent.mode === "nudge" ? "Nudge sent" : "Message sent"} to ${whom}. Now waiting on ${sent.firstNames.length === 1 ? "them" : "their answers"}.`, undo: null }, noticeOf(writing.id, writing.request.opportunityId));
        }}
      />
    </div>
  );
}
