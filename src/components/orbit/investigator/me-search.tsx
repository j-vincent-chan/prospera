"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { removeSavedSearchAction, setSearchAlertAction } from "@/app/actions/orbit-investigator-actions";
import { useLooking, useMeKey } from "@/components/orbit/investigator/me-key";
import { SEARCH_FIELD } from "@/components/orbit/investigator/me-nav";
import { field, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import type { SavedSearch } from "@/lib/orbit/investigator/saved-searches";
import { opportunitiesPath, type MeView } from "@/lib/orbit/links/paths";
import { QUERY_MAX } from "@/lib/orbit/search/query";
import { cn } from "@/lib/utils/cn";

/**
 * The search bar at the top of Opportunities, on each of its three lists
 * (owner's request, 2026-12-31), and what it shares with the list that
 * shows the results.
 *
 * The words are held here, in the page's memory, while the pages are open.
 * They go to the server in a request's body and are never put in an
 * address: from another list the bar moves to "All opportunities", whose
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
    <div data-saved-searches className="flex flex-col gap-2 pt-3">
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
        <div id="me-saved-manage" className="flex max-w-[820px] flex-col rounded-[10px] border border-orbit-line bg-orbit-panel/60 px-4 py-2 motion-safe:animate-orbit-in">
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
  const { setSaved } = s;

  // The server's list is the one to show, each time it answers.
  useEffect(() => setSaved(looking ? null : searches), [setSaved, searches, looking]);
  useEffect(() => {
    if (window.location.hash === `#${SEARCH_FIELD}`) input.current?.focus();
  }, []);

  /** Runs it where the results are shown. The address it moves to names the list and nothing else. */
  const run = (words: string, browse = false) => {
    if (!words.trim() && !browse) return s.clear();
    s.submit(words, browse);
    if (view !== "all") router.push(opportunitiesPath(token), { scroll: false });
    // The results come in under the bar: it is brought to the top, so both are in view.
    bar.current?.scrollIntoView?.({ block: "start" });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(s.query);
  };

  return (
    <section ref={bar} aria-label="Search funding opportunities" data-search-bar className="flex scroll-mt-3 flex-col pb-2">
      <form role="search" onSubmit={submit} className="flex flex-wrap items-stretch gap-2.5">
        <label htmlFor={SEARCH_FIELD} className="sr-only">
          Search everything open or forecast, by topic, sponsor, kind of award, amount or month
        </label>
        <input ref={input} id={SEARCH_FIELD} type="search" value={s.query} maxLength={QUERY_MAX} onChange={(e) => s.setQuery(e.target.value)} autoComplete="off" placeholder="Search every open funding opportunity, by topic, sponsor, amount or month" className={cn(field, "min-h-[56px] flex-[1_1_300px] rounded-[10px] px-4 text-[17px]")} />
        <button type="submit" disabled={s.busy || !s.query.trim()} className={cn(primary, "min-w-[112px]")}>
          {s.busy ? "Searching…" : "Search"}
        </button>
      </form>
      {s.showing ? null : (
        <div className="flex min-h-[48px] flex-wrap items-center gap-x-4 gap-y-1 pt-1.5 text-[14px] text-orbit-muted">
          <button type="button" data-fk="browse" onClick={() => run("", true)} className={cn(quiet, "font-semibold")}>
            Browse everything open
          </button>
          <span>or try</span>
          {TRY.map((t) => (
            <button key={t} type="button" onClick={() => run(t)} className={quiet}>
              {t}
            </button>
          ))}
        </div>
      )}
      <p data-search-kept className="pt-1 text-[13px] text-orbit-muted">
        {looking ? "A search you run here is not kept, and it is not shown to them." : `What you search for is not kept, and ${office} does not see it${searches ? ", unless you save a search: a saved search is kept for you alone" : ""}.`}
      </p>
      {looking ? null : <Saved office={office} alerts={alerts} run={run} />}
    </section>
  );
}
