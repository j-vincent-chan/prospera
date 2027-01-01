"use client";

import { classicOnce } from "@/lib/orbit/cut-over";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { stopWatchingSearchAction, watchOpportunityAction, watchSearchAction } from "@/app/actions/orbit-opportunity-actions";
import { useOrbitToast } from "@/components/orbit/orbit-toast";
import { TierMark } from "@/components/orbit/tier-mark";
import { useSubmitTransition } from "@/lib/hooks/use-submit-transition";
import { OPPORTUNITIES_SEARCH_PATH, oppAddress, oppQuery } from "@/lib/orbit/opportunities/address";
import { ORBIT_LABELS, opportunityHref } from "@/lib/orbit/paths";
import type { OpportunitiesPayload } from "@/lib/orbit/opportunities/load";
import type { ForecastCard, OppRow } from "@/lib/orbit/opportunities/model";
import { OPP_SORTS, OPP_VIEWS, PAGE_STEP, SORT_WORD, VIEW_WORD, type OppRequest, type OppSort, type OppView } from "@/lib/orbit/opportunities/request";
import { RUNUP_DAYS } from "@/lib/orbit/runup";
import { QUERY_MAX, withoutFilter } from "@/lib/orbit/search/query";
import { orbitTier } from "@/lib/orbit/tiers";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * Orbit's Opportunities (spec §3): what is out there, and for whom.
 *
 * The server renders the first answer. After that the screen asks the search
 * endpoint for each change and swaps the results in place, so typing never
 * waits on a page load and the cursor never leaves the bar. Every change is
 * also written to the address, so a reload or a shared link opens the same
 * view.
 *
 * The views, the order and "Show 25 more" are real links. They work without
 * this script, in a new tab, and when copied.
 */

const TYPING_DELAY = 140;

const n0 = (n: number): string => n.toLocaleString("en-US");

const quiet = "inline-flex min-h-[44px] items-center gap-1.5 px-1 text-[14px] font-[580] text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4 disabled:cursor-not-allowed disabled:opacity-45";
const button = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[7px] border border-orbit-line px-[17px] py-2 text-center text-[15px] font-semibold leading-[1.3] text-orbit-ink hover:bg-orbit-raised hover:text-orbit-ink disabled:cursor-not-allowed disabled:opacity-45";
const chip = "inline-flex min-h-[44px] items-center gap-2 rounded-[30px] border px-3.5 text-[14px] font-[560] hover:bg-orbit-raised";
const overline = "font-orbit-mono text-orbit-label font-medium uppercase text-orbit-blue";
const count = "rounded-[30px] bg-orbit-raised px-1.5 py-1 font-orbit-mono text-[11px] font-medium leading-none text-orbit-ink";
// `cn` joins class names and settles nothing between them, so these two leave out the color and the right-hand padding: each cell names its own.
const th = "border-b border-orbit-line pb-[9px] text-left align-bottom font-orbit-mono text-[10.5px] font-medium uppercase leading-normal tracking-[0.06em]";
const td = "border-b border-orbit-rule py-[13px] align-top text-[14px] leading-normal max-[900px]:block max-[900px]:border-0 max-[900px]:px-0 max-[900px]:py-[3px]";
const cell = "pr-4 text-orbit-text";
// Below 900px a row is a block, and each value carries its column's name in front of it.
const labelled = "max-[900px]:before:mr-2 max-[900px]:before:font-orbit-mono max-[900px]:before:text-[10.5px] max-[900px]:before:font-medium max-[900px]:before:uppercase max-[900px]:before:text-orbit-muted max-[900px]:before:content-[attr(data-l)]";

type Props = {
  initial: OpportunitiesPayload;
  /** The chosen community; null for all communities. */
  community: { slug: string; label: string } | null;
  /** Whether the classic screens can be linked to. False in fixtures mode, where there is no classic Prospera to open. */
  noticeLinks: boolean;
};

type ActionResult = { ok: true } | { ok: false; error: string; fixtures?: true };

/** A plain left click, which the screen handles itself. Anything else (a new tab, a copy) is the browser's. */
const plainClick = (e: MouseEvent): boolean => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

function Marked({ title, marks }: { title: string; marks: Array<[number, number]> }) {
  if (!marks.length) return <>{title}</>;
  const out: ReactNode[] = [];
  let at = 0;
  for (const [from, to] of marks) {
    if (from > at) out.push(title.slice(at, from));
    out.push(
      <mark key={from} className="rounded-[3px] bg-orbit-blue/20 text-inherit shadow-[0_0_0_2px_rgb(var(--orbit-blue)/0.2)]">
        {title.slice(from, to)}
      </mark>,
    );
    at = to;
  }
  if (at < title.length) out.push(title.slice(at));
  return <>{out}</>;
}

function NoticeTitle({ id, title, marks, slug }: { id: string; title: string; marks: Array<[number, number]>; slug: string | null }) {
  return (
    <Link href={opportunityHref(id, slug)} className="text-[15px] font-[620] text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-[3px]">
      <Marked title={title} marks={marks} />
    </Link>
  );
}

function Row({ row, slug }: { row: OppRow; slug: string | null }) {
  return (
    <tr role="row" className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-3.5">
      <td role="cell" className={cn(td, cell)}>
        <NoticeTitle id={row.id} title={row.title} marks={row.marks} slug={slug} />
        <div className="text-[13px] text-orbit-muted">
          {row.facts}
          {row.tag ? <span className="ml-2 rounded-[4px] border border-orbit-line px-1.5 py-px font-orbit-mono text-[10.5px] uppercase tracking-[0.06em] text-orbit-text">{row.tag}</span> : null}
          {row.watched ? <span className="ml-2 rounded-[4px] border border-orbit-line px-1.5 py-px font-orbit-mono text-[10.5px] uppercase tracking-[0.06em] text-orbit-text">Watching</span> : null}
        </div>
      </td>
      <td role="cell" data-l="Date" className={cn(td, labelled, "pr-4", row.dateWarn ? "text-orbit-amber" : "text-orbit-text")}>
        {row.date}
      </td>
      {row.amount ? (
        <td role="cell" data-l="Amount" className={cn(td, labelled, cell)}>
          {row.amount}
        </td>
      ) : (
        <td role="cell" className={cn(td, cell, "max-[900px]:hidden")} />
      )}
      <td role="cell" data-l="In range" className={cn(td, labelled, cell)}>
        {row.inRange.length ? (
          <span className="inline-flex flex-col gap-0.5 max-[900px]:flex-row max-[900px]:flex-wrap max-[900px]:gap-x-3">
            {row.inRange.map((c) => (
              <TierMark key={c.tier} tier={orbitTier(c.tier)} count={c.count} />
            ))}
          </span>
        ) : (
          <span className="text-orbit-muted">{row.rangeNote ?? ""}</span>
        )}
      </td>
      {row.stands ? (
        <td role="cell" data-l="Where it stands" className={cn(td, labelled, cell)}>
          {row.stands}
        </td>
      ) : (
        <td role="cell" className={cn(td, cell, "max-[900px]:hidden")} />
      )}
      <td role="cell" data-l="Why here" className={cn(td, labelled, "text-orbit-text")}>
        {row.why}
      </td>
    </tr>
  );
}

function Forecast({ card, slug, busy, onWatch }: { card: ForecastCard; slug: string | null; busy: boolean; onWatch: (card: ForecastCard) => void }) {
  return (
    <div className="flex flex-wrap items-start gap-x-[30px] gap-y-3 border-t border-orbit-rule py-[22px]">
      <div className="flex max-w-[800px] flex-[999_1_420px] flex-col gap-1.5">
        <p className={overline}>Forecast · {card.when}</p>
        <h2 className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
          <Link href={opportunityHref(card.id, slug)} className="text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-[3px]">
            {card.title}
          </Link>
        </h2>
        {card.facts ? <p className="text-[14px] text-orbit-text">{card.facts}</p> : null}
        <p className="text-orbit-text">The notice is not out yet, so nobody has been read against it.</p>
      </div>
      <div className="ml-auto flex max-w-[240px] flex-[1_1_200px] flex-col gap-2 max-[900px]:max-w-none">
        <button type="button" className={button} disabled={busy} aria-pressed={card.watched} onClick={() => onWatch(card)}>
          {card.watched ? "Stop watching" : "Watch"}
        </button>
      </div>
    </div>
  );
}

export function OpportunitiesScreen({ initial, community, noticeLinks }: Props) {
  const slug = community?.slug ?? null;
  const [payload, setPayload] = useState(initial);
  const [q, setQ] = useState(initial.result.request.q);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useSubmitTransition();
  const toast = useOrbitToast();

  const input = useRef<HTMLInputElement>(null);
  const asked = useRef<OppRequest>(initial.result.request);
  const turn = useRef(0);
  const inFlight = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A fresh render from the server (another community, or the address opened again) replaces what is shown. The bar keeps what is being typed.
  useEffect(() => {
    turn.current += 1;
    inFlight.current?.abort();
    if (timer.current) clearTimeout(timer.current);
    asked.current = initial.result.request;
    setPayload(initial);
    setLoading(false);
    setFailed(false);
    if (document.activeElement !== input.current) setQ(initial.result.request.q);
  }, [initial]);

  useEffect(
    () => () => {
      inFlight.current?.abort();
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  /** Asks for a request's results and shows them. Only the latest request's answer is used. */
  const ask = useCallback(
    (next: OppRequest, delay = 0) => {
      asked.current = next;
      const mine = ++turn.current;
      if (timer.current) clearTimeout(timer.current);
      const run = async () => {
        inFlight.current?.abort();
        const controller = new AbortController();
        inFlight.current = controller;
        setLoading(true);
        try {
          const res = await fetch(`${OPPORTUNITIES_SEARCH_PATH}?${oppQuery(next, slug)}`, { signal: controller.signal, headers: { Accept: "application/json" }, cache: "no-store" });
          if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) throw new Error(`search ${res.status}`);
          const data = (await res.json()) as OpportunitiesPayload;
          if (mine !== turn.current) return;
          setPayload(data);
          setFailed(false);
          setLoading(false);
          // `null`, not the current state: that is how the router is told the address changed without loading a page.
          window.history.replaceState(null, "", oppAddress(next, slug));
        } catch {
          if (mine !== turn.current) return;
          setLoading(false);
          setFailed(true);
        }
      };
      if (delay) timer.current = setTimeout(() => void run(), delay);
      else void run();
    },
    [slug],
  );

  const type = (value: string) => {
    const text = value.slice(0, QUERY_MAX);
    setQ(text);
    ask({ ...asked.current, q: text.trim(), shown: PAGE_STEP }, TYPING_DELAY);
  };

  /** Sets the bar from a control (a suggestion, a removed filter, Clear) and keeps the cursor in it. */
  const setSearch = (text: string) => {
    setQ(text);
    ask({ ...asked.current, q: text.trim(), shown: PAGE_STEP });
    input.current?.focus();
  };

  const go = (change: Partial<OppRequest>) => (e: MouseEvent) => {
    if (!plainClick(e)) return;
    e.preventDefault();
    ask({ ...asked.current, ...change });
  };

  const { result, searches, tries, classicSearches, watchingSearchId } = payload;
  const request = result.request;
  const u = result.understood;
  const hrefFor = (change: Partial<OppRequest>) => oppAddress({ ...request, q: q.trim(), ...change }, slug);

  const act = (run: () => Promise<ActionResult>, done: string, undo?: () => void) =>
    start(async () => {
      const r = await run();
      if (!r.ok) {
        toast({ message: r.error, tone: r.fixtures ? "default" : "error" });
        return;
      }
      toast({ message: done, action: undo ? { label: "Undo", onClick: undo } : undefined });
      ask(asked.current);
    });

  const watchSearch = (query: string) => act(() => watchSearchAction({ query }), `Watching “${query}”. It is saved for the team, with email alerts off.`);
  const stopWatchingSearch = (id: string, query: string) => act(() => stopWatchingSearchAction({ id }), `Stopped watching “${query}”.`, () => watchSearch(query));
  const watchForecast = (card: ForecastCard) =>
    act(
      () => watchOpportunityAction({ opportunityId: card.id, watching: !card.watched }),
      card.watched ? `Stopped watching ${card.title}.` : `Watching ${card.title}.`,
    );

  const view = request.view;
  const listsSearches = view === "watching" && !request.q && searches.length > 0;
  const showsForecasts = result.forecasts.length > 0;
  // On Watching the total counts the watched forecasts too, and they are on screen as cards above the table.
  const onScreen = result.rows.length + (view === "watching" ? result.forecasts.length : 0);
  const placeholder = `Search ${n0(result.catalogSize)} opportunities by topic, person, funder, amount or date`;
  const typed = q.trim().length > 0;
  const { verify: pendingDates, noDate: noDateAhead } = result.notActionable;

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-4 pb-2.5 pt-[clamp(22px,2.8vw,42px)]">
        <p className={overline}>{ORBIT_LABELS.opportunities} · {community?.label ?? "All communities"}</p>
        <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">
          What is out there, and for whom.{" "}
          <HelpMark about="How the run-up is worked out">
            The run-up a notice usually takes is a working assumption, not a measurement: {RUNUP_DAYS.large} working days for an R01 or larger, {RUNUP_DAYS.small} for a smaller one, {RUNUP_DAYS.letter} for a letter.
          </HelpMark>
        </h1>
      </div>

      <div role="search" className="mt-3.5 flex items-center gap-3 rounded-xl border border-orbit-line bg-orbit-panel py-1 pl-[18px] pr-3.5 text-orbit-blue focus-within:border-orbit-blue focus-within:shadow-[0_0_0_1px_rgb(var(--orbit-blue))]">
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="flex-none">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="M15.5 15.5 21 21" />
        </svg>
        <input
          ref={input}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          value={q}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") ask({ ...asked.current, q: q.trim(), shown: PAGE_STEP });
          }}
          maxLength={QUERY_MAX}
          placeholder={placeholder}
          aria-label={placeholder}
          aria-controls="orbit-opportunity-results"
          autoComplete="off"
          spellCheck={false}
          className="min-h-[48px] w-full flex-1 border-0 bg-transparent p-0 text-[16px] text-orbit-ink placeholder:text-orbit-muted focus-visible:!outline-none min-[901px]:min-h-[54px] min-[901px]:text-[18px]"
        />
        {typed ? (
          <button type="button" className={quiet} onClick={() => setSearch("")}>
            Clear
          </button>
        ) : null}
      </div>

      {!typed && tries.length ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-[18px]">
          <span className="text-[13px] text-orbit-muted">Try</span>
          {tries.map((t) => (
            <button key={t} type="button" className={quiet} onClick={() => setSearch(t)}>
              {t}
            </button>
          ))}
        </div>
      ) : null}

      <div id="orbit-opportunity-results" aria-busy={loading} className="flex flex-col">
        {failed ? (
          <p role="alert" className="mt-3 text-[14px] text-orbit-red">
            The search could not be reached, so this may be out of date.{" "}
            <button type="button" className={quiet} onClick={() => ask(asked.current)}>
              Try again
            </button>
          </p>
        ) : null}

        {u && (u.filters.length || u.words.length) ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {u.filters.length ? <span className="text-[13px] text-orbit-muted">Understood as</span> : null}
            {u.filters.map((f) => (
              <button key={`${f.label}-${f.raw}`} type="button" className={cn(chip, "border-orbit-line text-orbit-text")} aria-label={`Remove ${f.label}`} onClick={() => setSearch(withoutFilter(q, f.raw))}>
                {f.label} <span aria-hidden="true">✕</span>
              </button>
            ))}
            {u.words.length ? (
              <>
                <span className="text-[13px] text-orbit-muted">about</span>
                <b className="text-[14px] font-semibold text-orbit-ink">{u.words.join(" ")}</b>
              </>
            ) : null}
          </div>
        ) : null}
        {u?.corrected.map((c) => (
          <p key={c.from} className="mt-2 text-[14px] text-orbit-text">
            Nothing contains “{c.from}”, so this shows “{c.to}”.
          </p>
        ))}
        {u?.partial ? <p className="mt-2 text-[14px] text-orbit-amber">Nothing matches every word. These come closest.</p> : null}
        {u?.unsure.map((s) => (
          <p key={s.words} className="mt-2 flex flex-wrap items-center gap-x-3 text-[14px] text-orbit-text">
            <span>More than one person answers to “{s.words.replace(/^(for|suits?) /, "")}”, so no one was chosen. Did you mean</span>
            {s.names.map((name) => (
              <button key={name} type="button" className={quiet} onClick={() => setSearch(`${withoutFilter(q, s.words)} for ${name}`.trim())}>
                {name}
              </button>
            ))}
          </p>
        ))}
        {u?.notes.map((note) => (
          <p key={note} className="mt-2 max-w-[860px] text-[13px] text-orbit-muted">
            {note}
          </p>
        ))}
        {result.matching === "not_set_up" ? <p className="mt-3 max-w-[860px] text-[14px] text-orbit-amber">Matching is not set up for this team, so nobody is in range for anything yet. Every open notice is under Unmatched.</p> : null}
        {result.matching === "unavailable" ? <p className="mt-3 max-w-[860px] text-[14px] text-orbit-amber">The fit results could not be read just now, so who is in range is not known.</p> : null}

        <div className={cn("flex flex-wrap items-end justify-between gap-x-6 gap-y-1", request.q ? "mt-3.5" : "")}>
          {/* Always here, so a screen reader hears the count each time it changes. */}
          <p role="status" className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
            {result.status}
            {request.q && result.forecastAlso > 0 ? (
              <>
                {" "}
                <a href={hrefFor({ view: "forecast", shown: PAGE_STEP })} onClick={go({ view: "forecast", shown: PAGE_STEP })} className="font-orbit-sans text-[15px] font-medium tracking-normal text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4">
                  {result.forecastAlso === 1 ? "1 forecast fits too" : `${n0(result.forecastAlso)} forecasts fit too`}
                </a>
              </>
            ) : null}
          </p>
          {request.q ? (
            watchingSearchId ? (
              <span className="flex flex-wrap items-center gap-x-3 text-[14px] text-orbit-muted">
                You are watching this search. Email alerts are off for it.
                <button type="button" className={quiet} disabled={pending} onClick={() => stopWatchingSearch(watchingSearchId, request.q)}>
                  Stop watching
                </button>
              </span>
            ) : (
              <button type="button" className={button} disabled={pending} onClick={() => watchSearch(request.q)}>
                Watch this search
              </button>
            )
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 py-4">
          <nav aria-label="Views" className="flex flex-wrap gap-2">
            {OPP_VIEWS.map((v: OppView) => (
              <a
                key={v}
                href={hrefFor({ view: v, shown: PAGE_STEP })}
                onClick={go({ view: v, shown: PAGE_STEP })}
                aria-current={view === v ? "page" : undefined}
                className={cn(chip, view === v ? "border-orbit-blue text-orbit-ink hover:text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-text")}
              >
                {VIEW_WORD[v]} <span className={count}>{n0(result.counts[v])}</span>
              </a>
            ))}
          </nav>
          <span className="flex-1" />
          <label className="flex items-center gap-2.5 text-[14px] text-orbit-muted">
            Order
            <select
              value={request.sort}
              onChange={(e) => ask({ ...asked.current, sort: e.target.value as OppSort })}
              className="min-h-[44px] min-w-[180px] cursor-pointer rounded-[7px] border border-orbit-line bg-orbit-ground px-3 py-2 text-[15px] font-semibold text-orbit-ink hover:bg-orbit-raised max-[900px]:text-[16px]"
            >
              {OPP_SORTS.map((s) => (
                <option key={s} value={s}>
                  {SORT_WORD[s]}
                </option>
              ))}
            </select>
          </label>
        </div>

        {listsSearches ? (
          <div className="mb-[18px]">
            {searches.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center gap-x-4 border-t border-orbit-rule py-3.5 last:border-b">
                <button type="button" className={quiet} onClick={() => setSearch(s.query)}>
                  “{s.query}”
                </button>
                <span className="flex-[1_1_200px] text-[14px] text-orbit-text">{n0(s.openNow)} open now. Email alerts are off for searches saved here.</span>
                <button type="button" className={quiet} disabled={pending} onClick={() => stopWatchingSearch(s.id, s.query)}>
                  Stop watching
                </button>
              </div>
            ))}
          </div>
        ) : null}
        {view === "watching" && !request.q && classicSearches > 0 ? (
          <p className="mb-3 text-[13px] text-orbit-muted">
            {classicSearches === 1 ? "One more search was" : `${n0(classicSearches)} more searches were`} saved in classic Prospera.{" "}
            {noticeLinks ? (
              <Link href={classicOnce("/opportunities")} prefetch={false} className="text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4">
                See them on Funding Notices
              </Link>
            ) : null}
          </p>
        ) : null}

        {showsForecasts ? result.forecasts.map((card) => <Forecast key={card.id} card={card} slug={slug} busy={pending} onWatch={watchForecast} />) : null}

        {view === "forecast" ? (
          showsForecasts ? (
            result.total > result.forecasts.length ? <More shown={result.forecasts.length} total={result.total} href={hrefFor({ shown: request.shown + PAGE_STEP })} onClick={go({ shown: request.shown + PAGE_STEP })} /> : null
          ) : (
            <Empty>{request.q ? "No forecast matches this search." : "No forecasts are in the catalog right now."}</Empty>
          )
        ) : result.rows.length ? (
          <>
            <table role="table" className="w-full border-separate border-spacing-0 max-[900px]:block">
              <thead role="rowgroup" className="max-[900px]:hidden">
                <tr role="row">
                  <th role="columnheader" scope="col" className={cn(th, "w-[27%] pr-4 text-orbit-muted")}>
                    Opportunity
                  </th>
                  <th role="columnheader" scope="col" className={cn(th, "w-[19%] pr-4 text-orbit-muted")}>
                    Date the office works to
                  </th>
                  <th role="columnheader" scope="col" className={cn(th, "w-[13%] pr-4 text-orbit-muted")}>
                    Amount
                  </th>
                  <th role="columnheader" scope="col" className={cn(th, "w-[14%] pr-4 text-orbit-muted")}>
                    In range
                  </th>
                  <th role="columnheader" scope="col" className={cn(th, "w-[12%] pr-4 text-orbit-muted")}>
                    Where it stands
                  </th>
                  <th role="columnheader" scope="col" className={cn(th, "text-orbit-muted")}>
                    Why here
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="max-[900px]:block">
                {result.rows.map((row, i) => {
                  const group = result.groups.find((g) => g.before === i);
                  return (
                    <Group key={row.id} heading={group?.heading ?? null}>
                      <Row row={row} slug={slug} />
                    </Group>
                  );
                })}
              </tbody>
            </table>
            {result.total > onScreen ? <More shown={onScreen} total={result.total} href={hrefFor({ shown: request.shown + PAGE_STEP })} onClick={go({ shown: request.shown + PAGE_STEP })} /> : null}
          </>
        ) : showsForecasts || listsSearches ? null : (
          <Empty>
            {view === "watching" ? (
              request.q ? (
                "Nothing you watch matches this search."
              ) : (
                "Nothing watched yet. Watch a notice from its page in classic Prospera, or search here and choose Watch this search."
              )
            ) : result.counts.all > 0 ? (
              <>
                None in this group.{" "}
                <a href={hrefFor({ view: "all", shown: PAGE_STEP })} onClick={go({ view: "all", shown: PAGE_STEP })} className="text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4">
                  See all {n0(result.counts.all)}
                </a>
              </>
            ) : request.q ? (
              "Try fewer words, or remove one of the filters above."
            ) : (
              "No open notices are in the catalog."
            )}
          </Empty>
        )}

        {!typed && pendingDates + noDateAhead > 0 ? (
          <p className="mt-4 flex max-w-[860px] flex-wrap items-center gap-x-3 text-[13px] text-orbit-muted">
            Every notice the sponsor lists as open is here.
            {pendingDates > 0 ? (
              <button type="button" className={quiet} onClick={() => setSearch("dates need checking")}>
                {n0(pendingDates)} {pendingDates === 1 ? "has dates that need" : "have dates that need"} checking
              </button>
            ) : null}
            {noDateAhead > 0 ? (
              <button type="button" className={quiet} onClick={() => setSearch("not actionable")}>
                {n0(noDateAhead)} {noDateAhead === 1 ? "has" : "have"} no application date ahead
              </button>
            ) : null}
            Each says why.
          </p>
        ) : null}
        <p className="mt-4 flex flex-wrap items-center gap-x-3 text-[13px] text-orbit-muted">
          {request.closed ? "Notices that are no longer current, and dismissed ones, are included." : "Notices that are no longer current, and dismissed ones, are left out."}
          <a href={hrefFor({ closed: !request.closed, shown: PAGE_STEP })} onClick={go({ closed: !request.closed, shown: PAGE_STEP })} className={quiet}>
            {request.closed ? "Leave them out" : "Include them"}
          </a>
        </p>
      </div>
    </div>
  );
}

function Group({ heading, children }: { heading: string | null; children: ReactNode }) {
  return (
    <>
      {heading ? (
        <tr role="row" className="max-[900px]:block max-[900px]:pt-3.5">
          <th role="columnheader" colSpan={6} scope="colgroup" className={cn(th, "pt-[22px] text-orbit-ink max-[900px]:block max-[900px]:border-0 max-[900px]:p-0")}>
            {heading}
          </th>
        </tr>
      ) : null}
      {children}
    </>
  );
}

function More({ shown, total, href, onClick }: { shown: number; total: number; href: string; onClick: (e: MouseEvent) => void }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
      <a href={href} onClick={onClick} className={button}>
        Show {Math.min(PAGE_STEP, total - shown)} more
      </a>
      <span className="text-[14px] text-orbit-muted">
        Showing {n0(shown)} of {n0(total)}
      </span>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="border-t border-orbit-rule py-[22px] text-orbit-text">{children}</p>;
}
