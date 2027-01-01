"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { removeSavedSearchAction, saveSearchAction, searchListAction, setSearchAlertAction, waysInAction } from "@/app/actions/orbit-investigator-actions";
import { searchAsAction, waysInAsAction } from "@/app/actions/orbit-search-as-actions";
import { useLooking, useMeKey } from "@/components/orbit/investigator/me-key";
import { SEARCH_FIELD } from "@/components/orbit/investigator/me-nav";
import { WaysShort } from "@/components/orbit/investigator/me-ways-in";
import { overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import type { TeamCalendar } from "@/lib/orbit/dates";
import { QUICK_WORD, type Order, type Quick } from "@/lib/orbit/investigator/opp-order";
import type { OppRow, OppSearch } from "@/lib/orbit/investigator/opportunities";
import type { SavedSearch } from "@/lib/orbit/investigator/saved-searches";
import type { WaysIn } from "@/lib/orbit/investigator/ways-in";
import { opportunitiesPath, opportunityFromList, viewAsId, type MeView } from "@/lib/orbit/links/paths";
import { QUERY_MAX, withoutFilter } from "@/lib/orbit/search/query";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * The search field of Opportunities, on the line of its three lists (owner's
 * choice, 2026-12-31), and what it shares with the list that shows the
 * results.
 *
 * At rest it is one slim field and nothing else. In use, a panel opens under
 * it with what the old bar kept above every list: examples to try, everything
 * open to look through, the person's saved searches, and what is kept. Once
 * there are words it shows what they are understood as, how many notices
 * answer them, the first few, and what one press would change, each with the
 * number it would find (step 2). Before a word is typed it offers the
 * person's own ways in, each with its number (step 3, `me-ways-in.tsx`):
 * they are asked for the first time the field is used, and kept while the
 * pages are open.
 *
 * The words are held here, in the page's memory, while the pages are open.
 * They go to the server in a request's body and are never put in an
 * address: from another list the field moves to "All opportunities", whose
 * address says nothing of what was typed, and the list there runs what is
 * waiting. They are kept only when the person presses "Save this search".
 */
export type SearchAsk = { words: string; /** With no words: everything open or forecast. */ browse: boolean; n: number };
/** Whether saved searches are emailed, and whether an email could reach this person. */
export type SearchAlerts = { on: boolean; reaches: boolean };

type Held = {
  query: string;
  setQuery: (words: string) => void;
  /** The search asked for, until it is cleared. The list runs it. */
  ask: SearchAsk | null;
  submit: (words: string, browse?: boolean) => void;
  clear: () => void;
  /** The list is waiting for the server's answer. */
  busy: boolean;
  setBusy: (busy: boolean) => void;
  /** Results are on screen, in place of the person's own matches. */
  showing: boolean;
  setShowing: (showing: boolean) => void;
  /** Their saved searches. Null where saving is not kept, or for someone looking. */
  saved: readonly SavedSearch[] | null;
  setSaved: (saved: readonly SavedSearch[] | null) => void;
  /** The list's own filters that are on. The field counts with them, so what it says is what the list will show. */
  quick: readonly Quick[];
  setQuick: (quick: readonly Quick[]) => void;
  /** The ways into everything open, with their numbers. Null until they are asked for and have come. */
  ways: WaysIn | null;
  /** They were asked for and could not be read. */
  waysFailed: boolean;
  /** Asks for them once. The field does when it is first used, and the list does where it is empty. */
  wantWays: (token: string, calendar: TeamCalendar) => void;
};

/**
 * Asks the server, as the person or as someone looking at their pages (who
 * is checked again there). The words go in the request's body.
 */
export function askSearch(token: string, what: { query: string; quick: Quick[]; order: Order; calendar: TeamCalendar; browse?: boolean; peek?: boolean }): Promise<{ ok: true; result: OppSearch } | { ok: false; error: string }> {
  const person = viewAsId(token);
  return person ? searchAsAction({ person, ...what }) : searchListAction({ token, ...what });
}

/** The ways in, for the person or for someone looking at their pages (who is checked again there). It carries no words. */
export function askWays(token: string, calendar: TeamCalendar): Promise<{ ok: true; ways: WaysIn } | { ok: false; error: string }> {
  const person = viewAsId(token);
  return person ? waysInAsAction({ person, calendar }) : waysInAction({ token, calendar });
}

const Search = createContext<Held | null>(null);

export function MeSearchProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState("");
  const [ask, setAsk] = useState<SearchAsk | null>(null);
  const [busy, setBusy] = useState(false);
  const [showing, setShowing] = useState(false);
  const [saved, setSaved] = useState<readonly SavedSearch[] | null>(null);
  const [quick, setQuick] = useState<readonly Quick[]>([]);
  const n = useRef(0);
  const submit = useCallback((words: string, browse = false) => {
    setQuery(words);
    setAsk({ words, browse: browse && !words.trim(), n: (n.current += 1) });
  }, []);
  const clear = useCallback(() => {
    setQuery("");
    setAsk(null);
  }, []);
  const [ways, setWays] = useState<WaysIn | null>(null);
  const [waysFailed, setWaysFailed] = useState(false);
  const wanted = useRef(false);
  const wantWays = useCallback((token: string, calendar: TeamCalendar) => {
    if (wanted.current) return;
    wanted.current = true;
    setWaysFailed(false);
    // A failure is not kept against the next time the field is used.
    const failed = () => (setWaysFailed(true), void (wanted.current = false));
    askWays(token, calendar)
      .then((r) => (r.ok ? setWays(r.ways) : failed()))
      .catch(failed);
  }, []);
  const held = useMemo<Held>(() => ({ query, setQuery, ask, submit, clear, busy, setBusy, showing, setShowing, saved, setSaved, quick, setQuick, ways, waysFailed, wantWays }), [query, ask, submit, clear, busy, showing, saved, quick, ways, waysFailed, wantWays]);
  return <Search.Provider value={held}>{children}</Search.Provider>;
}

/** The frame gives one for all three lists. A screen drawn outside it gets its own. */
export function MeSearchScope({ children }: { children: ReactNode }) {
  return useContext(Search) ? <>{children}</> : <MeSearchProvider>{children}</MeSearchProvider>;
}

export function useMeSearch(): Held {
  const held = useContext(Search);
  if (!held) throw new Error("useMeSearch is used inside MeSearchScope.");
  return held;
}

/** The panel under the field. */
const PANEL = "me-search-panel";
/** How long the typing has to pause before the server is asked, and the fewest letters worth asking about. */
const PEEK_WAIT = 250;
const PEEK_MIN = 2;
const tidy = (words: string) => words.replace(/\s+/g, " ").trim();
const TRY = ["R01 due before March", "over $300k", "early career", "foundations"];
const chip = "inline-flex min-h-[44px] items-center gap-2 rounded-full border border-orbit-line px-3.5 text-[14px] font-[560] text-orbit-ink hover:bg-orbit-raised";

function alertLine(alerts: SearchAlerts, office: string): string {
  if (!alerts.on) return "Email alerts are not switched on yet. Your saved searches are kept until they are.";
  if (!alerts.reaches) return `No email address is on file for you, so alerts cannot reach you yet. Ask ${office} to add one.`;
  return "Prospera emails you when a new funding notice matches one with Email on: one email a day at most, and none on a day with nothing new.";
}

/** The person's saved searches: one press runs one again. Managing them is closed until asked for. */
function Saved({ office, alerts, run }: { office: string; alerts: SearchAlerts; run: (words: string) => void }) {
  const token = useMeKey();
  const s = useMeSearch();
  const { pending, write } = useOrbitWrite();
  const [managing, setManaging] = useState(false);
  const saved = s.saved ?? [];
  const found = s.ways?.saved ?? null;
  if (!saved.length) return null;
  return (
    <div data-saved-searches className="flex flex-col gap-2 pt-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className={cn(overline, "text-orbit-muted max-[900px]:w-full")}>Your saved searches</span>
        {saved.map((x) => (
          <button key={x.id} type="button" data-saved-search={x.id} onClick={() => run(x.query)} className={chip}>
            {x.query}
            {found?.[x.id] != null ? <span className="font-orbit-mono text-[11.5px] text-orbit-muted">{found[x.id]!.toLocaleString("en-US")}</span> : null}
            <span className="sr-only">: run this saved search</span>
          </button>
        ))}
        <button type="button" aria-expanded={managing} aria-controls="me-saved-manage" onClick={() => setManaging((v) => !v)} className={quiet}>
          {managing ? "Done" : "Manage"}
        </button>
      </div>
      {managing ? (
        <div id="me-saved-manage" className="flex flex-col rounded-[10px] border border-orbit-line bg-orbit-ground/60 px-4 py-2 motion-safe:animate-orbit-in">
          <ul className="flex flex-col">
            {saved.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-orbit-rule py-1.5 last:border-b-0">
                <span className="min-w-0 flex-[1_1_220px] text-[15px] text-orbit-ink">{x.query}</span>
                <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-[14px] text-orbit-text">
                  <input
                    type="checkbox"
                    checked={x.email}
                    disabled={pending}
                    onChange={(e) => {
                      const email = e.target.checked;
                      write(
                        () => setSearchAlertAction({ token, id: x.id, email }),
                        () => (s.setSaved(saved.map((y) => (y.id === x.id ? { ...y, email } : y))), { message: email ? `Email is on for “${x.query}”.` : `Email is off for “${x.query}”. The search is still saved.` }),
                      );
                    }}
                    className="h-[18px] w-[18px] accent-[#7aa7ff]"
                  />
                  Email me new matches
                </label>
                <button
                  type="button"
                  disabled={pending}
                  className={quiet}
                  onClick={() => write(() => removeSavedSearchAction({ token, id: x.id }), () => (s.setSaved(saved.filter((y) => y.id !== x.id)), { message: `“${x.query}” is no longer saved.` }))}
                >
                  Remove<span className="sr-only">: {x.query}</span>
                </button>
              </li>
            ))}
          </ul>
          <p data-alert-line className="flex items-center gap-2 py-2 text-[13.5px] text-orbit-muted">
            {alertLine(alerts, office)}
            <HelpMark about="Who sees them">Only you can see your saved searches.</HelpMark>
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** One of the first few: its title leads to the opportunity's own page where the person has one, and to the sponsor's page otherwise. */
function PeekTitle({ row, token }: { row: OppRow; token: string }) {
  const look = "text-orbit-ink hover:text-orbit-ink hover:underline hover:decoration-1 hover:underline-offset-4";
  if (row.card)
    return (
      <Link href={opportunityFromList(token, row.id)} prefetch={false} className={look}>
        {row.title}
      </Link>
    );
  if (!row.noticeUrl) return <>{row.title}</>;
  return (
    <a href={row.noticeUrl} target="_blank" rel="noopener noreferrer" className={look}>
      {row.title}
      <span className="sr-only"> (opens the sponsor’s page in a new tab)</span>
    </a>
  );
}

export function MeSearchBar({ view, office, searches, alerts, calendar }: { /** The list that is open. Results are shown on "All opportunities". */ view: MeView; office: string; /** Their saved searches, as the server read them. Null where saving is not kept. */ searches: readonly SavedSearch[] | null; alerts: SearchAlerts; /** Which holidays the page counts with. */ calendar: TeamCalendar }) {
  const token = useMeKey();
  const looking = useLooking();
  const router = useRouter();
  const s = useMeSearch();
  const input = useRef<HTMLInputElement>(null);
  const bar = useRef<HTMLElement>(null);
  /** The panel under the field: open while the field is in use. */
  const [open, setOpen] = useState(false);
  const closing = useRef(false);
  const { setSaved } = s;
  const { pending, write } = useOrbitWrite();
  /** What the server says of the words as they stand: asked for once the typing pauses. */
  const [peek, setPeek] = useState<OppSearch | null>(null);
  const [peeking, setPeeking] = useState(false);
  const asked = useRef(0);
  const words = tidy(s.query);
  const typing = words.length >= PEEK_MIN;
  const quick = s.quick;

  useEffect(() => {
    const mine = (asked.current += 1);
    if (!open || !typing) {
      setPeek(null);
      setPeeking(false);
      return;
    }
    setPeeking(true);
    const timer = setTimeout(() => {
      askSearch(token, { query: words, quick: [...quick], order: "first", calendar, peek: true })
        .then((r) => mine === asked.current && setPeek(r.ok ? r.result : null))
        .catch(() => mine === asked.current && setPeek(null))
        .finally(() => mine === asked.current && setPeeking(false));
    }, PEEK_WAIT);
    return () => clearTimeout(timer);
  }, [open, typing, words, quick, token, calendar]);
  // The ways in are asked for the first time the field is used, and not before: a page that is only read does not pay for them.
  const { wantWays, ways } = s;
  useEffect(() => {
    if (open) wantWays(token, calendar);
  }, [open, wantWays, token, calendar]);
  /** The answer on screen is for the words as they stand now, not for what was there a moment ago. */
  const fresh = peek != null && peek.query === words;
  const total = peek ? peek.rows.length + peek.more : 0;
  const isSaved = (q: string) => (s.saved ?? []).some((x) => x.query.toLowerCase() === q.toLowerCase());
  /** Changes the words in the field, and leaves the cursor there: the panel answers again. */
  const retype = (next: string) => {
    s.setQuery(next);
    closing.current = true;
    input.current?.focus();
    closing.current = false;
  };

  // The server's list is the one to show, each time it answers.
  useEffect(() => setSaved(looking ? null : searches), [setSaved, searches, looking]);
  useEffect(() => {
    // Arrived by the header's Search button: the field is in use from the start.
    if (window.location.hash !== `#${SEARCH_FIELD}`) return;
    input.current?.focus();
    setOpen(true);
  }, []);
  // Results take the place of the chart above the lists, and a cleared search brings it back: the line moves on the page either way, so it is brought to the top again.
  const shown = useRef(s.showing);
  useEffect(() => {
    if (shown.current === s.showing) return;
    shown.current = s.showing;
    bar.current?.closest("[data-lists-line]")?.scrollIntoView?.({ block: "start" });
  }, [s.showing]);
  // "/" puts the cursor in the field, from anywhere on the page that is not itself being typed in.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const at = e.target instanceof HTMLElement ? e.target : null;
      if (at && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName))) return;
      e.preventDefault();
      input.current?.focus();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  // A press or a tab to anywhere else on the page closes the panel. Leaving the field alone does not: a press inside the panel is still the search.
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e.target instanceof Node && !bar.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    return () => (document.removeEventListener("pointerdown", away), document.removeEventListener("focusin", away));
  }, [open]);

  /** Runs it where the results are shown. The address it moves to names the list and nothing else. */
  const run = (words: string, browse = false) => {
    setOpen(false);
    if (!words.trim() && !browse) return s.clear();
    s.submit(words, browse);
    if (view !== "all") router.push(opportunitiesPath(token), { scroll: false });
    // The results come in under the lists' line: it is brought to the top, so the field and they are both in view.
    bar.current?.closest("[data-lists-line]")?.scrollIntoView?.({ block: "start" });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(s.query);
  };

  return (
    <section
      ref={bar}
      aria-label="Search funding opportunities"
      data-search-bar
      data-open={open ? "" : undefined}
      // Escape closes the panel and leaves the words. A second one clears the field, as a search field does.
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.preventDefault();
        setOpen(false);
        // Back to the field, without that opening the panel again.
        closing.current = true;
        input.current?.focus();
        closing.current = false;
      }}
      className={cn("min-w-0 max-[900px]:w-full min-[901px]:mb-2 min-[901px]:ml-auto", open ? "min-[901px]:max-w-[640px] min-[901px]:flex-[1_1_520px]" : "min-[901px]:flex-[0_1_380px]")}
    >
      <form role="search" onSubmit={submit} className="flex min-h-[44px] items-center gap-2.5 rounded-[8px] border border-orbit-rule bg-orbit-ground pl-3.5 pr-2 focus-within:border-orbit-blue focus-within:shadow-[0_0_0_3px_rgba(160,184,255,0.18)] hover:border-orbit-line focus-within:hover:border-orbit-blue">
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="flex-none text-orbit-muted">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.6-3.6" />
        </svg>
        <label htmlFor={SEARCH_FIELD} className="sr-only">
          Search everything open or forecast, by topic, sponsor, kind of award, amount or month
        </label>
        <input
          ref={input}
          id={SEARCH_FIELD}
          type="search"
          value={s.query}
          maxLength={QUERY_MAX}
          onChange={(e) => (s.setQuery(e.target.value), setOpen(true))}
          onFocus={() => {
            if (!closing.current) setOpen(true);
          }}
          onClick={() => setOpen(true)}
          autoComplete="off"
          aria-controls={open ? PANEL : undefined}
          placeholder={open ? "Topic, sponsor, award, month or amount" : ways ? `Search all ${ways.open.toLocaleString("en-US")} open notices` : "Search everything open"}
          className="h-[42px] min-w-0 flex-1 bg-transparent text-[15px] text-orbit-ink placeholder:text-orbit-muted focus-visible:!outline-none max-[900px]:text-[16px]"
        />
        {open || s.query ? null : (
          <kbd aria-hidden="true" className="min-w-[22px] flex-none rounded-[5px] border border-orbit-line py-0.5 text-center font-orbit-mono text-[12px] text-orbit-muted max-[900px]:hidden">
            /
          </kbd>
        )}
        {s.busy ? (
          <span role="status" className="flex-none pr-1.5 text-[13px] text-orbit-muted">
            Searching…
          </span>
        ) : open && !s.query && ways ? (
          <span data-open-count className="flex-none whitespace-nowrap pr-1.5 text-[13px] text-orbit-muted max-[600px]:hidden">
            {ways.open.toLocaleString("en-US")} open
          </span>
        ) : null}
      </form>
      {open ? (
        <div id={PANEL} role="group" aria-label="Ways to search" data-search-panel className="absolute right-0 top-full z-30 mt-1.5 flex w-full flex-col rounded-[12px] border border-orbit-line bg-orbit-panel px-[18px] pb-3 pt-3.5 shadow-[0_24px_60px_rgba(3,6,13,0.8)] motion-safe:animate-orbit-in min-[901px]:max-w-[640px]">
          {typing ? (
            <div data-search-peek aria-busy={peeking} className={cn("flex flex-col motion-safe:transition-opacity", peek && !fresh && "opacity-55")}>
              {peek ? (
                <>
                  {peek.filters.length || quick.length ? (
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 pb-2">
                      <span className={cn(overline, "mr-1 text-orbit-muted max-[900px]:w-full")}>Understood as</span>
                      {peek.filters.map((f) => (
                        <button key={`${f.label}-${f.raw}`} type="button" onClick={() => retype(withoutFilter(words, f.raw))} aria-label={`Remove ${f.label}`} className={cn(chip, "border-orbit-blue")}>
                          {f.label} <span aria-hidden="true">×</span>
                        </button>
                      ))}
                      {quick.map((q) => (
                        <button key={q} type="button" onClick={() => s.setQuick(quick.filter((x) => x !== q))} aria-label={`Remove ${QUICK_WORD[q]}`} className={cn(chip, "border-orbit-blue")}>
                          {QUICK_WORD[q]} <span aria-hidden="true">×</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <p role="status" data-peek-count className="font-orbit-serif text-[21px] font-[450] leading-[1.25] tracking-[-0.015em] text-orbit-ink">
                    {peek.headline}
                  </p>
                  {peek.notes.map((n) => (
                    <p key={n} className="pt-0.5 text-[14px] text-orbit-text">
                      {n}
                    </p>
                  ))}
                  {peek.rows.length ? (
                    <ul aria-label="The first of them" className="mt-2 flex flex-col border-t border-orbit-rule">
                      {peek.rows.map((r) => (
                        <li key={r.id} data-peek-row={r.id} className="border-b border-orbit-rule py-2">
                          <p className="text-[15px] font-semibold leading-[1.35] text-orbit-ink">
                            <PeekTitle row={r} token={token} />
                          </p>
                          <p className="text-[13px] text-orbit-muted">{[r.source, r.date].filter(Boolean).join(" · ")}</p>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {peek.changes?.length ? (
                    <div data-peek-changes className="flex flex-wrap items-center gap-x-2.5 gap-y-2 pt-3">
                      <span className={cn(overline, "mr-1 text-orbit-muted max-[900px]:w-full")}>{total ? "One press changes it" : "One press finds more"}</span>
                      {peek.changes.map((c) => (
                        <button key={`${c.word}-${c.quick ?? c.query}`} type="button" data-peek-change={c.quick ?? "words"} onClick={() => (c.quick ? s.setQuick([...quick, c.quick]) : retype(c.query))} className={cn(chip, "border-orbit-line text-orbit-text")}>
                          <span aria-hidden="true" className="text-orbit-blue">
                            {c.quick ? "+" : "−"}
                          </span>
                          {c.word}
                          <span className="font-orbit-mono text-[11.5px] text-orbit-muted">{c.count.toLocaleString("en-US")}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="min-h-[44px] py-2.5 text-[14px] text-orbit-muted">{peeking ? "Looking…" : "That could not be counted just now. Press Search to run it."}</p>
              )}
            </div>
          ) : (
            <>
              {ways ? <WaysShort ways={ways} go={run} /> : null}
              {looking ? null : <Saved office={office} alerts={alerts} run={run} />}
              <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[14px] text-orbit-muted", Boolean(ways || (!looking && s.saved?.length)) && "pt-2")}>
                <span className={cn(overline, "text-orbit-muted")}>{ways ? "Or just type. Try" : "Try"}</span>
                {TRY.map((t) => (
                  <button key={t} type="button" onClick={() => run(t)} className={quiet}>
                    {t}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-orbit-rule pt-2.5">
            {typing ? (
              // Keeping a search is the person's own press. Someone looking is not offered it.
              looking || !s.saved || !fresh ? null : isSaved(peek.query) ? (
                <p data-peek-saved className="inline-flex min-h-[44px] items-center text-[14px] font-semibold text-orbit-ink">
                  <span aria-hidden="true" className="mr-2 text-orbit-mint">✓</span>Saved
                </p>
              ) : (
                <button
                  type="button"
                  data-fk="save-search-peek"
                  disabled={pending}
                  className={cn(quiet, "font-semibold")}
                  onClick={() => {
                    const kept = peek.query;
                    write(() => saveSearchAction({ token, query: kept }), (r) => (s.setSaved([r.search, ...(s.saved ?? []).filter((x) => x.id !== r.search.id)]), { message: `“${kept}” is saved. Only you can see it.` }));
                  }}
                >
                  Save this search
                </button>
              )
            ) : (
              <button type="button" data-fk="browse" onClick={() => run("", true)} className={cn(quiet, "font-semibold")}>
                {ways ? `Browse all ${(ways.open + ways.forecast).toLocaleString("en-US")}` : "Browse everything open"}
              </button>
            )}
            <button type="button" data-fk="run-search" disabled={s.busy || !words} onClick={() => run(s.query)} className={cn(primary, "ml-auto")}>
              {s.busy ? "Searching…" : fresh && total ? `See all ${total.toLocaleString("en-US")}` : "Search"}
            </button>
          </div>
          <p data-search-kept className="pt-2 text-[13px] text-orbit-muted">
            {looking ? "A search you run here is not kept, and it is not shown to them." : `What you search for is not kept, and ${office} does not see it${searches ? ", unless you save a search: a saved search is kept for you alone" : ""}.`}
          </p>
        </div>
      ) : null}
    </section>
  );
}
