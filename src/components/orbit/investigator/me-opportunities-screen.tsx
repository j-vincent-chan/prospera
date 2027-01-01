"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { addDirectionAction, interestedAction, saveSearchAction } from "@/app/actions/orbit-investigator-actions";
import { useLooking, useMeKey } from "@/components/orbit/investigator/me-key";
import { Choices } from "@/components/orbit/investigator/choices";
import { SaveButton, TakeBack } from "@/components/orbit/investigator/me-plan";
import { askSearch, useMeSearch } from "@/components/orbit/investigator/me-search";
import { WaysFull } from "@/components/orbit/investigator/me-ways-in";
import { OrbitPanel } from "@/components/orbit/orbit-panel";
import { button, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import type { TeamCalendar } from "@/lib/orbit/dates";
import { GENERAL_NOTE, GENERAL_OPENED } from "@/lib/orbit/investigator/general";
import type { MeOpportunities, NarrowGroup, OppNone, OppRow, OppSearch } from "@/lib/orbit/investigator/opportunities";
import { narrowAndOrder, ORDER_WORD, ORDERS, QUICK, QUICK_WORD, type Order, type Quick } from "@/lib/orbit/investigator/opp-order";
import { opportunityFromList, pursuitsPath } from "@/lib/orbit/links/paths";
import { withoutFilter } from "@/lib/orbit/search/query";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * Opportunities in the Investigator view (investigator plan, step 3): what
 * fits the person and what they search for, on one page.
 *
 * The words of a search go to the server in a request's body, never in the
 * address, and the page keeps them only while it is open, unless the person
 * presses "Save this search". The field itself sits on the line of
 * Opportunities' three lists (`me-search.tsx`); this list runs what
 * it asks for and shows the answer. Opened from one of the person's own
 * interests (`start`), it begins on that search: the address named the
 * interest by its id, and the words came with the page. Their own matches
 * are narrowed here; a search is narrowed on the server, over everything
 * that matched. Opening a row or comparing writes nothing.
 *
 * "General NIH" (owner's request, 2026-12-31) lists NIH's parent
 * announcements, which are matched to nobody: the same list for everyone,
 * by next date. It is offered only where there is one to list.
 *
 * A search that was run has a column beside it that narrows it (search
 * redesign, step 4): when it is due, who funds it, the kind of award, and
 * the list's own filters, each with how many it would leave. All but the
 * last are words: ticking one changes the words in the field, so a choice
 * made here and one typed there are the same thing.
 *
 * Where nothing has been matched to the person, the page is not left empty:
 * it is filled with the ways into everything open, each with its number
 * (search redesign, step 3; `me-ways-in.tsx`).
 */
const label = cn(overline, "text-orbit-muted");
const pill = "inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-[14px] font-[580]";
const chip = "inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3.5 text-[14px] font-[560] hover:bg-orbit-raised";
const cols = "min-[901px]:grid-cols-[28px_minmax(0,2.3fr)_minmax(0,1.6fr)_minmax(0,0.9fr)_minmax(0,1.5fr)_44px]";
const COMPARE_MAX = 3;
type Show = "all" | "sent" | "saved" | "general";
const SHOW_WORD: Record<Show, string> = { all: "For you", sent: "Sent to you", saved: "Bookmarked", general: "General NIH" };
const TRIAL_WORD: Record<OppRow["facts"]["trial"], string> = { required: "Required", allowed: "Allowed, not required", not_allowed: "Not allowed", unknown: "Not on file" };

function Marked({ title, marks }: { title: string; marks: OppRow["marks"] }) {
  const out: ReactNode[] = [];
  let at = 0;
  marks.forEach(([from, to], i) => {
    out.push(title.slice(at, from));
    out.push(
      <mark key={i} className="rounded-[3px] bg-orbit-raised px-0.5 text-inherit">
        {title.slice(from, to)}
      </mark>,
    );
    at = to;
  });
  out.push(title.slice(at));
  return <>{out}</>;
}

/** The title leads to the opportunity's own page where the person has one, and to the sponsor's page otherwise. */
function Title({ row }: { row: OppRow }) {
  const token = useMeKey();
  const look = "text-orbit-ink hover:text-orbit-ink hover:underline hover:decoration-1 hover:underline-offset-4";
  const text = <Marked title={row.title} marks={row.marks} />;
  if (row.card)
    return (
      <Link href={opportunityFromList(token, row.id)} prefetch={false} className={look}>
        {text}
      </Link>
    );
  if (!row.noticeUrl) return text;
  return (
    <a href={row.noticeUrl} target="_blank" rel="noopener noreferrer" className={look}>
      {text}
      <span className="sr-only"> (opens the sponsor’s page in a new tab)</span>
    </a>
  );
}

const usually = (r: OppRow): string | null => (r.days == null ? null : `${r.days} working ${r.days === 1 ? "day" : "days"}${r.usual ? `, usually takes\u00a0${r.usual}` : ""}`);

/** How much of the time left the writing usually takes. The words beside it say the same. */
function TimeBar({ row }: { row: OppRow }) {
  if (row.days == null || !row.usual) return null;
  const short = row.usual > row.days;
  const width = short ? 100 : Math.max(4, Math.round((row.usual / row.days) * 100));
  return (
    <span aria-hidden="true" className="mt-2 block h-1 max-w-[190px] rounded-full bg-orbit-line">
      <span className={cn("block h-1 rounded-full", short ? "bg-orbit-amber" : "bg-orbit-mint")} style={{ width: `${width}%` }} />
    </span>
  );
}

function Opened({ row, office, token, said, saved, onSaved, onAnswered, onSaid }: { row: OppRow; office: string; token: string; /** They pressed "I'm interested" here. */ said: boolean; /** Null where saving is not kept. */ saved: boolean | null; onSaved: (saved: boolean) => void; onAnswered: () => void; onSaid: () => void }) {
  const { pending, write } = useOrbitWrite();
  const [changing, setChanging] = useState(false);
  const looking = useLooking();
  const { card } = row;
  const notice = row.noticeUrl ? (
    <a href={row.noticeUrl} target="_blank" rel="noopener noreferrer" className={quiet}>
      View the notice<span className="sr-only">: {row.title} (opens the sponsor’s page in a new tab)</span>
    </a>
  ) : null;

  // A bookmark is the person's to make: someone looking at their pages is not handed the button.
  const save = saved == null || looking ? null : <SaveButton id={row.id} title={row.title} saved={saved} onDone={onSaved} />;

  if (!card)
    return (
      <div className="flex flex-col gap-3">
        <p className="max-w-[760px] text-[15.5px] text-orbit-text">{said ? `You said you are interested. ${office} was told.` : (row.notNow ?? (row.general ? GENERAL_OPENED : "Prospera has not connected this with your record. That is not a judgment that it does not fit: read the notice, and say so if you are interested."))}</p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {said ? (
            <Link href={pursuitsPath(token)} prefetch={false} className={quiet}>
              See it under Pursuing
            </Link>
          ) : row.canAsk && !looking ? (
            // Saying so is theirs alone: someone looking at their pages is not offered it (and the server would refuse).
            <button type="button" disabled={pending} className={primary} onClick={() => write(() => interestedAction({ token, opportunityId: row.id }), () => (onSaid(), { message: `${office} was told you are interested. Nothing is committed.` }))}>
              I’m interested<span className="sr-only">: {row.title}</span>
            </button>
          ) : null}
          {save}
          {notice}
        </div>
        {row.canAsk && !said ? (
          <p data-interest-note={looking ? "theirs" : "own"} className="text-[13.5px] text-orbit-muted">
            {looking ? `Only they can say they are interested. On their own page a button here tells ${office}.` : `Saying you’re interested tells ${office}, and nothing is committed.`}
          </p>
        ) : null}
      </div>
    );

  return (
    <div className="grid gap-x-10 gap-y-7 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="flex flex-col gap-6">
        <section aria-label={card.why.label}>
          <h3 className={label}>{card.why.label}</h3>
          {card.why.line ? <p className="mt-2 font-orbit-serif text-[19px] leading-[1.35] text-orbit-ink">{card.why.line}</p> : null}
          {card.why.cited.length ? (
            <ul className="mt-2 flex flex-col gap-2.5">
              {card.why.cited.map((c, i) => (
                <li key={`${c.title}-${i}`}>
                  <span className="block text-[15px] font-semibold leading-snug text-orbit-ink">{c.title}</span>
                  <span className="block text-[13px] text-orbit-muted">{[c.kindWord, c.meta].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {card.why.none ? <p className="mt-2 text-[15px] text-orbit-text">{card.why.none}</p> : null}
          {card.later ? <p className="mt-2 text-[14px] text-orbit-text">{card.later}</p> : null}
        </section>
        <section aria-label="What it would take">
          <h3 className={label}>What it would take</h3>
          <ul className="mt-2 flex flex-col gap-1.5 text-[15px] text-orbit-text">
            {card.takes.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link href={opportunityFromList(token, row.id)} prefetch={false} className={primary}>
            {card.answer ? "Open it" : "See if it is worth it"}
            <span className="sr-only">: {row.title}</span>
          </Link>
          {save}
          {notice}
        </div>
      </div>
      <section aria-label="Your answer">
        <h3 className={cn(label, "mb-3")}>Your answer</h3>
        {card.earlier ? <p className="mb-3 text-[15px] text-orbit-text">{card.earlier}</p> : null}
        {card.answer && !changing ? (
          <>
            <p className="text-[15.5px] text-orbit-ink">{card.answer.said}</p>
            {card.answer.reason ? <p className="mt-1 text-[14.5px] text-orbit-text">Your reason: “{card.answer.reason}”</p> : null}
            {card.plan?.backSaid ? <p className="mt-1 text-[14.5px] text-orbit-text">{card.plan.backSaid}</p> : null}
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
              {looking ? null : <button type="button" className={button} onClick={() => setChanging(true)}>
                Change my answer
              </button>}
              <TakeBack card={card} onDone={onAnswered} />
            </div>
          </>
        ) : (
          <Choices
            card={card}
            token={token}
            picked={null}
            onDone={() => {
              setChanging(false);
              onAnswered();
            }}
          />
        )}
      </section>
    </div>
  );
}

/**
 * A search that found nothing (search redesign, step 5). It says what
 * taking each part away would find, each a press, and the closest notices
 * follow it in the list below. With one part there is nothing to take
 * away: everything open is offered instead.
 */
function Nothing({ none, busy, onDrop, browse }: { none: OppNone; busy: boolean; onDrop: (drop: OppNone["drops"][number]) => void; browse: () => void }) {
  const helps = none.drops.filter((d) => d.count > 0);
  const gone = none.gone.length ? `No open or forecast notice has ${none.gone.length > 1 ? `${none.gone.slice(0, -1).join(", ")} or ${none.gone[none.gone.length - 1]}` : none.gone[0]} at all.` : null;
  return (
    <div data-none className="mt-5 border-t border-orbit-rule pt-5">
      {/* Which part is the trouble comes first, where one is: nothing else taken away can help. One part alone is what the headline said. */}
      {gone && none.parts > 1 ? (
        <p data-none-gone className="mb-1.5 max-w-[760px] text-orbit-ink">
          {gone}
        </p>
      ) : null}
      <p className="max-w-[760px] text-orbit-text">
        {none.parts < 2 ? "Try another word, or look through everything open." : helps.length ? (none.near.length ? "Take one part away, or look at the closest ones below." : "Take one part away.") : "Taking any one part away still finds nothing. Start again with fewer parts."}
      </p>
      {helps.length ? (
        <>
          <p className={cn(overline, "pb-1 pt-6 text-orbit-ink")}>Take one part away</p>
          <ul aria-label="Take one part away" className="max-w-[640px]">
            {helps.map((d) => (
              <li key={d.word} className="border-b border-orbit-rule">
                <button type="button" data-drop disabled={busy} onClick={() => onDrop(d)} className="flex min-h-[50px] w-full items-center justify-between gap-4 text-left text-[15.5px] text-orbit-ink hover:text-orbit-blue disabled:opacity-60">
                  <span className="min-w-0 font-semibold">{d.word}</span>
                  <span className="whitespace-nowrap text-[14px] text-orbit-text">
                    {d.count.toLocaleString("en-US")} {d.count === 1 ? "opportunity" : "opportunities"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <button type="button" data-fk="browse-all" disabled={busy} className={cn(button, "mt-4")} onClick={browse}>
          Look through everything open
        </button>
      )}
      {none.near.length ? <p className={cn(overline, "pb-3 pt-8 text-orbit-ink")}>{none.near.length === 1 ? "The closest, and what it misses" : `The closest ${none.near.length === 2 ? "two" : "three"}, and what each one misses`}</p> : null}
    </div>
  );
}

/**
 * The choices that narrow a search. On a wide screen it is a column that
 * stays in view beside the results; on a narrow one it is closed behind a
 * button, so the results are not pushed down the page.
 */
function Narrow({ groups, busy, onWords, onQuick }: { groups: readonly NarrowGroup[]; /** The list is waiting for the server: a second press would be lost. */ busy: boolean; onWords: (next: string) => void; onQuick: (quick: Quick) => void }) {
  const [open, setOpen] = useState(false);
  const on = groups.reduce((n, g) => n + g.options.filter((o) => o.on).length, 0);
  return (
    <aside aria-label="Narrow the results" data-narrow className="pt-4 min-[1101px]:sticky min-[1101px]:top-3 min-[1101px]:w-[250px] min-[1101px]:flex-none min-[1101px]:pt-5">
      <button type="button" aria-expanded={open} aria-controls="me-narrow" onClick={() => setOpen((v) => !v)} className={cn(button, "min-[1101px]:hidden")}>
        Narrow the results{on ? ` · ${on} on` : ""}
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={cn("transition-transform motion-reduce:transition-none", open && "rotate-180")}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <div id="me-narrow" className={cn("flex-col gap-5 max-[1100px]:pt-4 min-[1101px]:flex", open ? "flex" : "hidden")}>
        {groups.map((g) => (
          <fieldset key={g.name} data-narrow-group={g.name} disabled={busy} className="min-w-0 disabled:opacity-60">
            <legend className={cn(overline, "pb-1 text-orbit-ink")}>{g.name}</legend>
            {g.options.map((o) => {
              const none = !o.on && !o.count;
              return (
                <label key={o.quick ?? o.word} className={cn("flex min-h-[44px] items-center gap-2.5 text-[14.5px]", none ? "text-orbit-muted" : "cursor-pointer", o.on ? "font-semibold text-orbit-ink" : !none && "text-orbit-text hover:text-orbit-ink")}>
                  <input type="checkbox" checked={o.on} disabled={none} onChange={() => (o.quick ? onQuick(o.quick) : onWords(o.next ?? ""))} className="size-[18px] flex-none accent-orbit-blue disabled:opacity-40" />
                  <span className="min-w-0 flex-1">{o.word}</span>
                  <span className="whitespace-nowrap font-orbit-mono text-[12.5px] font-normal text-orbit-muted">{o.count.toLocaleString("en-US")}</span>
                </label>
              );
            })}
          </fieldset>
        ))}
        <p className="flex items-center gap-2 text-[13px] text-orbit-muted">
          <HelpMark about="What each number counts">Each number is how many there are of that kind, with the other groups as they stand.</HelpMark>
        </p>
      </div>
    </aside>
  );
}

const COMPARED: ReadonlyArray<[string, (r: OppRow) => string]> = [
  ["Date", (r) => r.date],
  ["Working days left", (r) => (r.facts.rolling ? "No deadline" : r.days == null ? "No date to count to" : String(r.days))],
  ["Writing usually takes", (r) => (r.usual ? `${r.usual} working days` : "Not known")],
  ["Days to spare", (r) => (r.facts.rolling ? "No deadline" : r.facts.spare == null ? "Not known" : r.facts.spare < 0 ? `${-r.facts.spare} short` : String(r.facts.spare))],
  ["Award", (r) => r.award ?? "Not listed"],
  ["Clinical trial", (r) => TRIAL_WORD[r.facts.trial]],
  ["Career stage", (r) => (r.early ? "For early-career investigators" : "None on file")],
  ["Campus limit", (r) => (r.facts.limited ? "Yes, the campus chooses" : "None on file")],
  ["Your records", (r) => (r.cited ? `${r.cited} cited` : "None cited")],
];

function Compare({ rows, open, onClose }: { rows: readonly OppRow[]; open: boolean; onClose: () => void }) {
  return (
    <OrbitPanel open={open} onClose={onClose} label="Side by side">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className={cn(overline, "text-orbit-blue")}>Side by side</p>
          <h2 className="mt-1 font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">Which one deserves your time?</h2>
        </div>
        <button type="button" onClick={onClose} className={quiet}>
          Close
        </button>
      </div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Comparison">
        <table className="w-full border-separate border-spacing-0 text-left text-[14.5px]" style={{ minWidth: 130 + rows.length * 150 }}>
          <thead>
            <tr>
              <td className="border-b border-orbit-line" />
              {rows.map((r) => (
                <th key={r.id} scope="col" className="border-b border-orbit-line pb-3 pr-4 align-top font-semibold leading-snug text-orbit-ink">
                  <Title row={{ ...r, marks: [] }} />
                  <span className="mt-1 block text-[13px] font-normal text-orbit-muted">{r.source}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {COMPARED.map(([name, of]) => (
              <tr key={name}>
                <th scope="row" className="w-[130px] border-b border-orbit-rule py-3 pr-4 align-top font-normal text-orbit-muted">
                  {name}
                </th>
                {rows.map((r) => (
                  <td key={r.id} className="border-b border-orbit-rule py-3 pr-4 align-top text-orbit-ink">
                    {of(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="flex items-center gap-2 text-[13.5px] text-orbit-muted">
        Facts on file, side by side.
        <HelpMark about="Whether they are ranked">Prospera does not rank them for you.</HelpMark>
      </p>
    </OrbitPanel>
  );
}

export function MeOpportunitiesScreen({ token, page, calendar, start = null, list = null }: { token: string; page: MeOpportunities; calendar: TeamCalendar; /** The words of the interest of theirs the page was opened from: the search it begins on. */ start?: string | null; /** Opened from the line of NIH's next dates: the page begins on that list. */ list?: "general" | null }) {
  const { pending, write } = useOrbitWrite();
  const looking = useLooking();
  const held = useMeSearch();
  // The filters that are on are shared with the field, which counts with them as the words are typed.
  const { ask, submit: askFor, clear: forget, setBusy, setShowing, saved: savedSearches, setSaved: setSavedSearches, quick, setQuick, ways, waysFailed, wantWays } = held;
  const [result, setResult] = useState<OppSearch | null>(null);
  const [searching, setSearching] = useState(Boolean(start));
  const [problem, setProblem] = useState<string | null>(null);
  const [show, setShow] = useState<Show>(list === "general" && page.general?.length ? "general" : "all");
  /** Saved, or not any more, since the page was read. A search's rows are not read again after a press. */
  const [savedHere, setSavedHere] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [order, setOrder] = useState<Order>("first");
  const [opened, setOpened] = useState<string | null>(null);
  const [said, setSaid] = useState<ReadonlySet<string>>(() => new Set());
  const [kept, setKept] = useState<string | null>(null);
  const [picked, setPicked] = useState<readonly OppRow[]>([]);
  const [comparing, setComparing] = useState(false);
  const latest = useRef(0);
  // The order they were first shown in. An answered row stays where it was until the page is opened again.
  const [places] = useState(() => page.rows.map((r) => r.id));

  const clear = () => {
    latest.current += 1;
    forget();
    setResult(null);
    setProblem(null);
    setSearching(false);
    setKept(null);
    setOpened(null);
  };

  const run = async (words: string, how: { quick: readonly Quick[]; order: Order; browse?: boolean }): Promise<OppSearch | null> => {
    if (!words.trim() && !how.browse) return clear(), null;
    const mine = (latest.current += 1);
    setSearching(true);
    setProblem(null);
    try {
      const what = { query: words, quick: [...how.quick], order: how.order, calendar, ...(how.browse ? { browse: true } : {}) };
      // Someone looking at these pages asks as themselves, and is checked as the page checked them.
      const r = await askSearch(token, what);
      // Another search has started since: its answer is the one to show.
      if (mine !== latest.current) return null;
      if (r.ok) setResult(r.result);
      else setProblem(r.error);
      return r.ok ? r.result : null;
    } catch {
      if (mine === latest.current) setProblem("The search could not be run just now. Please try again.");
    } finally {
      if (mine === latest.current) setSearching(false);
    }
    return null;
  };
  // Opened from an interest: its search is asked for once, as if they had typed it in the bar.
  const began = useRef(false);
  const fromInterest = useRef(false);
  useEffect(() => {
    if (!start || began.current) return;
    began.current = true;
    fromInterest.current = true;
    askFor(start);
  });
  /** Asks the bar for it, so the field shows the words that were run. */
  const search = (words: string) => (words.trim() ? askFor(words) : clear());
  const change = (next: { quick?: readonly Quick[]; order?: Order }) => {
    const how = { quick: next.quick ?? quick, order: next.order ?? order };
    setQuick(how.quick);
    setOrder(how.order);
    if (result) void run(result.query, { ...how, browse: result.browse });
  };

  // What the bar asked for, also from another list before this one was opened.
  const asked = useRef({ quick, order });
  asked.current = { quick, order };
  useEffect(() => {
    if (!ask) return;
    setOpened(null);
    const interest = fromInterest.current;
    fromInterest.current = false;
    // The words of an interest are kept already, so the page does not offer to keep them again.
    void run(ask.words, { ...asked.current, browse: ask.browse }).then((r) => interest && r?.keep && setKept(r.keep));
    // Only a new ask runs a search: `run` and the filters are read as they stand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);
  // The bar and the frame above are told what this list is doing.
  useEffect(() => setBusy(searching), [setBusy, searching]);
  useEffect(() => setShowing(result != null), [setShowing, result]);
  useEffect(() => () => (setBusy(false), setShowing(false)), [setBusy, setShowing]);

  const matches = useMemo(() => {
    const at = new Map(places.map((id, i) => [id, i]));
    const held = [...page.rows].sort((a, b) => (at.get(a.id) ?? Infinity) - (at.get(b.id) ?? Infinity) || 0);
    const from = show === "general" ? (page.general ?? []) : show === "saved" ? (page.saved ?? []) : show === "sent" ? held.filter((r) => r.card?.invited) : held;
    return narrowAndOrder(from, (r) => r.facts, quick, order);
  }, [page.rows, page.saved, page.general, places, show, quick, order]);
  const savedOf = (r: OppRow): boolean | null => (r.saved == null ? null : (savedHere.get(r.id) ?? r.saved));

  // Nothing has been matched to them: the ways into everything open stand where their list would.
  const unmatched = !result && !page.rows.length && show === "all";
  useEffect(() => {
    if (unmatched) wantWays(token, calendar);
  }, [unmatched, wantWays, token, calendar]);
  /** The list's own controls are for a list: with none, and the ways in on the page, they are left out. */
  const waysOn = unmatched && !waysFailed;

  /** A search that found nothing: what to take away stands where the list would, over the closest notices. */
  const none = result?.none ?? null;
  const rows = result ? (none ? none.near : result.rows) : matches;
  const total = result ? result.rows.length + result.more : matches.length;
  const isPicked = (id: string) => picked.some((p) => p.id === id);
  const pick = (r: OppRow) => setPicked((now) => (now.some((p) => p.id === r.id) ? now.filter((p) => p.id !== r.id) : now.length < COMPARE_MAX ? [...now, r] : now));

  /** A search that was run has its choices in a column beside it, the list's own filters among them. */
  const narrowing = Boolean(result?.narrow?.length);

  const showPills = (
    <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
      {(["all", "sent", "saved", "general"] as const).filter((s) => (s === "saved" ? page.saved != null : s === "general" ? Boolean(page.general?.length) : true)).map((s) => (
        <button key={s} type="button" aria-pressed={show === s} onClick={() => setShow(s)} className={cn(pill, show === s ? "border-orbit-ink text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-ink")}>
          {SHOW_WORD[s]} <span className="font-orbit-mono text-[11.5px] text-orbit-muted">{s === "general" ? page.general!.length : s === "saved" ? page.saved!.length : s === "sent" ? page.rows.filter((r) => r.card?.invited).length : page.rows.length}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col">
      {/* The page's own heading is Opportunities': this is one of its three lists. */}
      {/* A search's own headline stands in its place while results are shown. */}
      {result || waysOn ? null : <h2 className="pb-5 pt-7 font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">What fits your work, and your time.</h2>}

      {result ? (
        <div className="flex min-h-[52px] flex-wrap items-center gap-x-4 gap-y-1 pt-1.5 text-[14px] text-orbit-muted">
          {result.filters.length ? <span>Understood as</span> : null}
          {result.filters.map((f) => (
            <button key={`${f.label}-${f.raw}`} type="button" onClick={() => search(withoutFilter(result.query, f.raw))} aria-label={`Remove ${f.label}`} className={cn(chip, "border-orbit-blue text-orbit-ink")}>
              {f.label} <span aria-hidden="true">×</span>
            </button>
          ))}
          <button type="button" onClick={clear} className={quiet}>
            Clear, and show what fits you
          </button>
        </div>
      ) : null}
      {problem ? (
        <p role="alert" className="pt-2 text-[15px] text-orbit-red">
          {problem}
        </p>
      ) : null}

      {result ? (
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 pt-5">
          <div>
            <h2 role="status" className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
              {result.headline}
            </h2>
            {result.notes.map((n) => (
              <p key={n} className="mt-1 text-[14px] text-orbit-text">
                {n}
              </p>
            ))}
          </div>
          {/* Keeping a search is the person's own press. Someone looking is offered neither. */}
          {looking ? null : <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
          {savedSearches && result.query && !result.browse ? (
            <div className="max-w-[320px]">
              {savedSearches.some((x) => x.query.toLowerCase() === result.query.toLowerCase()) ? (
                <p data-search-saved className="inline-flex min-h-[44px] items-center text-[15px] font-semibold text-orbit-ink">
                  <span aria-hidden="true" className="mr-2 text-orbit-mint">✓</span>Saved
                </p>
              ) : (
                <button
                  type="button"
                  data-fk="save-search"
                  disabled={pending}
                  className={primary}
                  onClick={() => {
                    const words = result.query;
                    write(() => saveSearchAction({ token, query: words }), (r) => (setSavedSearches([r.search, ...savedSearches.filter((x) => x.id !== r.search.id)]), { message: `“${words}” is saved. Only you can see it.` }));
                  }}
                >
                  Save this search
                </button>
              )}
              <p className="mt-1.5 flex items-center gap-2 text-[13px] text-orbit-muted">
                Kept for you alone, under the search field.
                <HelpMark about="Being told about new ones">Prospera can email you when a new notice matches.</HelpMark>
              </p>
            </div>
          ) : null}
          {result.keep ? (
            <div className="max-w-[360px]">
              <button
                type="button"
                disabled={pending || kept === result.keep}
                className={button}
                onClick={() => {
                  const words = result.keep!;
                  write(() => addDirectionAction({ token, body: words, shared: false }), () => (setKept(words), { message: `“${words}” added to Where I’m headed. Only you can see it.` }));
                }}
              >
                {kept === result.keep ? "Kept under My research" : "Keep looking for this"}
              </button>
              <p className="mt-1.5 flex items-center gap-2 text-[13px] text-orbit-muted">
                Adds these words to Where I’m headed.
                <HelpMark about="Who sees it">Only you can see what is there.</HelpMark>
              </p>
            </div>
          ) : null}
          </div>}
        </div>
      ) : null}

      {waysOn ? (
        <>
          {/* What they bookmarked, and NIH's general announcements, are still theirs to reach with nothing matched. */}
          {page.saved?.length || page.general?.length ? <div className="pt-5">{showPills}</div> : null}
          {ways ? (
            <WaysFull ways={ways} office={page.office} saved={looking ? null : savedSearches} go={search} browse={() => askFor("", true)} />
          ) : (
            <p role="status" data-ways="asking" className="min-h-[240px] pt-9 text-[15px] text-orbit-muted">
              Counting what is open…
            </p>
          )}
        </>
      ) : (
        <div className={cn(narrowing && "flex flex-col min-[1101px]:flex-row min-[1101px]:items-start min-[1101px]:gap-x-12")}>
          {narrowing ? <Narrow groups={result!.narrow!} busy={searching} onWords={(next) => (next ? search(next) : askFor("", true))} onQuick={(q) => change({ quick: quick.includes(q) ? quick.filter((x) => x !== q) : [...quick, q] })} /> : null}
          <div className="min-w-0 flex-1">
      <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 pt-4", none && "hidden")}>
        {result ? null : showPills}
        <label className="flex items-center gap-2.5 text-[14px] text-orbit-muted min-[901px]:ml-auto">
          Order
          <select value={order} onChange={(e) => change({ order: e.target.value as Order })} className="min-h-[44px] min-w-[180px] cursor-pointer rounded-[7px] border border-orbit-line bg-orbit-ground px-3 py-2 text-[15px] font-semibold text-orbit-ink hover:bg-orbit-raised max-[900px]:text-[16px]">
            {ORDERS.map((o) => (
              <option key={o} value={o}>
                {o === "first" ? (result ? (result.browse ? "Open now, soonest first" : "Closest to your words") : show === "general" ? "Next date first" : "What needs you first") : ORDER_WORD[o]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {show === "general" && !result ? (
        <p data-general-note className="max-w-[900px] pt-3 text-[14.5px] text-orbit-text">
          {GENERAL_NOTE}
        </p>
      ) : null}
      <div className={cn("flex flex-wrap items-center gap-2 pb-4 pt-3", none && "hidden")}>
        {(narrowing || none ? [] : QUICK).map((q) => {
          const on = quick.includes(q);
          return (
            <button key={q} type="button" aria-pressed={on} onClick={() => change({ quick: on ? quick.filter((x) => x !== q) : [...quick, q] })} className={cn(chip, on ? "border-orbit-blue bg-orbit-raised text-orbit-ink" : "border-orbit-line text-orbit-text")}>
              <span aria-hidden="true" className="text-orbit-blue">
                {on ? "✓" : "+"}
              </span>
              {QUICK_WORD[q]}
            </button>
          );
        })}
        <span role="status" className="text-[13px] text-orbit-muted min-[901px]:ml-auto">
          {result && result.more ? `${rows.length} of ${total.toLocaleString("en-US")} shown` : `${total} shown`}
        </span>
      </div>

      {none ? <Nothing none={none} busy={searching} onDrop={(d) => (d.quick ? change({ quick: d.quick }) : d.next ? search(d.next) : askFor("", true))} browse={() => (setQuick([]), askFor("", true))} /> : null}
      {rows.length ? (
        <>
          {result ? null : <h2 className="sr-only">The list</h2>}
          <div aria-hidden="true" className={cn("grid gap-x-6 border-b border-orbit-line pb-2.5 max-[900px]:hidden", cols, label)}>
            <span />
            <span>Opportunity</span>
            <span>Your time</span>
            <span>Award</span>
            <span>{none ? "What it misses" : "Why it is here"}</span>
            <span />
          </div>
          <ul aria-label={none ? "Closest notices" : result ? "Results" : "Opportunities"} aria-busy={searching} className={cn("flex flex-col max-[900px]:border-t max-[900px]:border-orbit-line", searching && "opacity-60")}>
            {rows.map((r) => {
              const open = opened === r.id;
              const yes = said.has(r.id);
              return (
                <li key={r.id} data-row={r.id} className="border-b border-orbit-rule py-3.5">
                  <div className={cn("grid grid-cols-[28px_minmax(0,1fr)_44px] gap-x-3 gap-y-2.5 min-[901px]:gap-x-6", cols)}>
                    <label className="-m-2.5 flex size-[44px] cursor-pointer items-center justify-center">
                      <input type="checkbox" checked={isPicked(r.id)} disabled={!isPicked(r.id) && picked.length >= COMPARE_MAX} onChange={() => pick(r)} aria-label={`Compare ${r.title}`} className="size-[18px] accent-orbit-blue disabled:opacity-40" />
                    </label>
                    <div className="min-w-0">
                      <h3 className="break-words text-[16.5px] font-semibold leading-[1.35] text-orbit-ink">
                        <Title row={r} />
                      </h3>
                      <p className="mt-0.5 text-[13px] text-orbit-muted">
                        {r.source}
                        {savedOf(r) ? <span className="text-orbit-blue"> · Bookmarked</span> : null}
                      </p>
                    </div>
                    <div className="min-w-0 max-[900px]:col-start-2">
                      <p className="text-[14.5px] text-orbit-ink">{r.date}</p>
                      {usually(r) ? <p className={cn("text-[13px]", r.usual && r.days! < r.usual ? "text-orbit-amber" : "text-orbit-muted")}>{usually(r)}</p> : null}
                      <TimeBar row={r} />
                    </div>
                    <p className={cn("text-[14.5px] max-[900px]:col-start-2", r.award ? "text-orbit-ink" : "text-orbit-muted")}>
                      {r.award ?? (
                        <>
                          Not listed<span className="min-[901px]:sr-only"> (award)</span>
                        </>
                      )}
                    </p>
                    <div className="min-w-0 max-[900px]:col-start-2">
                      {r.miss ? <p data-miss className="text-[14.5px] text-orbit-amber">{r.miss}</p> : null}
                      <p className={cn(r.miss ? "text-[13px]" : "text-[14.5px]", r.tone === "sent" ? "text-orbit-mint" : r.tone === "found" ? "text-orbit-ink" : "text-orbit-muted")}>{r.why}</p>
                      {r.card?.answer || yes ? <p className="text-[13px] text-orbit-mint">You answered {r.card?.answer?.word ?? "Interested"}</p> : r.notNow ? <p className="text-[13px] text-orbit-amber">{r.notNow}</p> : null}
                      {r.facts.limited ? <p className="text-[13px] text-orbit-muted">The campus limits who applies</p> : null}
                    </div>
                    <button type="button" aria-expanded={open} aria-label={`${open ? "Close" : "Open"} ${r.title}`} onClick={() => setOpened(open ? null : r.id)} className="flex size-[44px] items-center justify-center rounded-[7px] text-orbit-blue hover:bg-orbit-raised max-[900px]:col-start-3 max-[900px]:row-start-1">
                      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={cn("transition-transform motion-reduce:transition-none", open && "rotate-180")}>
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                  </div>
                  {open ? (
                    <div className="mt-3.5 rounded-[12px] bg-orbit-raised p-[clamp(16px,2vw,28px)]">
                      <Opened row={r} office={page.office} token={token} said={yes} saved={savedOf(r)} onSaved={(now) => setSavedHere((m) => new Map(m).set(r.id, now))} onSaid={() => setSaid((s) => new Set(s).add(r.id))} onAnswered={() => void (result && run(result.query, { quick, order }))} />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {result?.more ? <p className="pt-3 text-[14px] text-orbit-text">{result.more.toLocaleString("en-US")} more match. Add a word to narrow it.</p> : null}
        </>
      ) : none ? null : (
        <div className="border-y border-orbit-rule py-9">
          <p className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">{quick.length ? "Nothing passes all of that." : result ? (result.browse ? "Nothing is open just now." : "Nothing to show for those words.") : show === "saved" ? "Nothing saved yet." : "Nothing here yet."}</p>
          <p className="mt-1.5 max-w-[760px] text-orbit-text">{quick.length ? "A notice without that fact on file is left out too. Take one filter away." : result ? (result.browse ? "Look again later, or save a search to hear when something arrives." : "Try fewer words, or a broader one.") : show === "saved" ? `Open a row and press Bookmark to keep it here. ${page.office} can see what you bookmark.` : show === "sent" ? `${page.office} has not sent you anything that is still open.` : page.empty}</p>
          {quick.length ? (
            <button type="button" className={cn(button, "mt-4")} onClick={() => change({ quick: [] })}>
              Take the filters away
            </button>
          ) : !result && show === "all" ? (
            // Nothing was matched to them: everything open is still one press away, as it is from the field above.
            <button type="button" data-fk="browse-all" className={cn(button, "mt-4")} onClick={() => askFor("", true)}>
              Look through everything open
            </button>
          ) : null}
        </div>
      )}

          </div>
        </div>
      )}

      {picked.length ? (
        <div role="region" aria-label="Compare" className="sticky bottom-[70px] z-20 mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] border border-orbit-line bg-orbit-panel px-4 py-2.5 shadow-[0_12px_32px_rgba(3,6,13,0.7)] min-[901px]:bottom-3">
          <p role="status" className="mr-auto text-[15px] font-semibold text-orbit-ink">
            {picked.length} picked
            <span className="max-[600px]:sr-only">{picked.length === 1 ? ". Pick one or two more." : picked.length === COMPARE_MAX ? ", the most at once" : ""}</span>
          </p>
          <button type="button" className={quiet} onClick={() => setPicked([])}>
            Clear
          </button>
          <button type="button" className={primary} disabled={picked.length < 2} onClick={() => setComparing(true)}>
            Compare them
          </button>
        </div>
      ) : null}
      <Compare rows={picked} open={comparing} onClose={() => setComparing(false)} />

      {waysOn ? null : (
        <p className="flex max-w-[900px] items-center gap-2 pb-2 pt-9 text-[13px] text-orbit-muted">
          Opening or comparing anything here tells no one.
          <HelpMark about="How the days are worked out">
            The days one usually takes are a working assumption: 30 for an R01 or larger, 15 for a smaller one, 5 for a letter.{page.away ? " Weeks you marked as away on Today are left out of the days counted." : ""}
          </HelpMark>
        </p>
      )}
    </div>
  );
}
