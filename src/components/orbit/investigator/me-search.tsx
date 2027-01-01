"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { removeSavedSearchAction, setSearchAlertAction } from "@/app/actions/orbit-investigator-actions";
import { useLooking, useMeKey } from "@/components/orbit/investigator/me-key";
import { SEARCH_FIELD } from "@/components/orbit/investigator/me-nav";
import { overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import type { SavedSearch } from "@/lib/orbit/investigator/saved-searches";
import { opportunitiesPath, type MeView } from "@/lib/orbit/links/paths";
import { QUERY_MAX } from "@/lib/orbit/search/query";
import { cn } from "@/lib/utils/cn";

/**
 * The search field of Opportunities, on the line of its three lists (owner's
 * choice, 2026-12-31), and what it shares with the list that shows the
 * results.
 *
 * At rest it is one slim field and nothing else. In use, a panel opens under
 * it with what the old bar kept above every list: examples to try, everything
 * open to look through, the person's saved searches, and what is kept.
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
};

const Search = createContext<Held | null>(null);

export function MeSearchProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState("");
  const [ask, setAsk] = useState<SearchAsk | null>(null);
  const [busy, setBusy] = useState(false);
  const [showing, setShowing] = useState(false);
  const [saved, setSaved] = useState<readonly SavedSearch[] | null>(null);
  const n = useRef(0);
  const submit = useCallback((words: string, browse = false) => {
    setQuery(words);
    setAsk({ words, browse: browse && !words.trim(), n: (n.current += 1) });
  }, []);
  const clear = useCallback(() => {
    setQuery("");
    setAsk(null);
  }, []);
  const held = useMemo<Held>(() => ({ query, setQuery, ask, submit, clear, busy, setBusy, showing, setShowing, saved, setSaved }), [query, ask, submit, clear, busy, showing, saved]);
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
  if (!saved.length) return null;
  return (
    <div data-saved-searches className="flex flex-col gap-2 pt-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className={cn(overline, "text-orbit-muted")}>Saved searches</span>
        {saved.map((x) => (
          <button key={x.id} type="button" data-saved-search={x.id} onClick={() => run(x.query)} className={chip}>
            {x.query}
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
          <p data-alert-line className="py-2 text-[13.5px] text-orbit-muted">
            {alertLine(alerts, office)} Only you can see your saved searches.
          </p>
        </div>
      ) : null}
    </div>
  );
}

export function MeSearchBar({ view, office, searches, alerts }: { /** The list that is open. Results are shown on "All opportunities". */ view: MeView; office: string; /** Their saved searches, as the server read them. Null where saving is not kept. */ searches: readonly SavedSearch[] | null; alerts: SearchAlerts }) {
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
          placeholder={open ? "Topic, sponsor, award, month or amount" : "Search everything open"}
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
        ) : null}
      </form>
      {open ? (
        <div id={PANEL} role="group" aria-label="Ways to search" data-search-panel className="absolute right-0 top-full z-30 mt-1.5 flex w-full flex-col rounded-[12px] border border-orbit-line bg-orbit-panel px-[18px] pb-3 pt-3.5 shadow-[0_24px_60px_rgba(3,6,13,0.8)] motion-safe:animate-orbit-in min-[901px]:max-w-[640px]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[14px] text-orbit-muted">
            <span className={cn(overline, "text-orbit-muted")}>Try</span>
            {TRY.map((t) => (
              <button key={t} type="button" onClick={() => run(t)} className={quiet}>
                {t}
              </button>
            ))}
          </div>
          {looking ? null : <Saved office={office} alerts={alerts} run={run} />}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-orbit-rule pt-2.5">
            <button type="button" data-fk="browse" onClick={() => run("", true)} className={cn(quiet, "font-semibold")}>
              Browse everything open
            </button>
            <button type="button" disabled={s.busy || !s.query.trim()} onClick={() => run(s.query)} className={primary}>
              {s.busy ? "Searching…" : "Search"}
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
