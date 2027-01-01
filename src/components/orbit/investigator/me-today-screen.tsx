"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Choices } from "@/components/orbit/investigator/choices";
import { useLooking } from "@/components/orbit/investigator/me-key";
import { LeavePutOff, TakeBack, SaveButton } from "@/components/orbit/investigator/me-plan";
import { MeSearchBar, MeSearchScope, useMeSearch, type SearchAlerts } from "@/components/orbit/investigator/me-search";
import type { TeamCalendar } from "@/lib/orbit/dates";
import type { SavedSearch } from "@/lib/orbit/investigator/saved-searches";
import { button, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { ME_GROUP_WORD, ME_GROUPS, meLead, type MeGroup } from "@/lib/orbit/investigator/me-words";
import type { Card } from "@/lib/orbit/investigator/model";
import type { MeRow, MeToday } from "@/lib/orbit/investigator/today";
import { EarlierMessages, WaitingMessages } from "@/components/orbit/talk/me-messages";
import type { MeTalkRow } from "@/lib/orbit/talk/model";
import { generalPath, investigatorPath, opportunitiesPath, opportunityPath, pursuitPath, pursuitsPath, type MeView } from "@/lib/orbit/links/paths";
import { COMING_LINE, COMING_NOTE, COMING_OVER, type MeComing } from "@/lib/orbit/investigator/coming";
import { GENERAL_LINE, GENERAL_OVER, GENERAL_SOON, type GeneralDates } from "@/lib/orbit/investigator/general";
import { keepPlaces } from "@/lib/orbit/today-settle";
import { headlineOf } from "@/lib/orbit/today-words";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * An investigator's Today (investigator plan, step 1), in the strategists'
 * layout: a count, an ordered list worked in place, and what is in motion.
 *
 * The server decides the list, the order and the words (`buildMeToday`).
 * An answer is the same two presses as before, choose and then send, with
 * the same component and the same action. Each row leads to the opportunity's own page (step 2).
 * Opening one writes nothing.
 *
 * An answered row keeps its place as one line, so the others do not jump.
 */
const stacked = "w-full min-[901px]:justify-center";
const pill = "inline-flex min-h-[40px] items-center gap-2 rounded-full border px-4 text-[14px] font-[580] max-[900px]:min-h-[44px]";
const label = cn(overline, "text-orbit-muted");
const EMPTY: Record<MeGroup, string> = {
  waiting: "No one is waiting for an answer from you.",
  back: "Nothing you put off is back today.",
  found: "Nothing found for you is waiting to be looked at.",
  answered: "You have not answered anything that is still open.",
};

type Rows = Record<MeGroup, MeRow[]>;

/** `chart` is the person's time and money, which the server may still be finishing when the list is already here. */
type Props = { /** Which of the three lists is open, and the list itself where it is not the first. */ view?: MeView; children?: ReactNode; token: string; page: MeToday; chart?: ReactNode; /** Every conversation with the office. */ talks?: readonly MeTalkRow[]; /** The conversations could not be read. */ talkUnread?: boolean; /** Their saved searches. Null where saving is not kept. */ searches?: readonly SavedSearch[] | null; alerts?: SearchAlerts; /** Which holidays the page counts with: the search field counts days as the list does. */ calendar?: TeamCalendar; /** The next dates of NIH's general announcements. Null where there are none, or off the first list. */ general?: GeneralDates | null; /** Forecasts an early look flags for them. Null where there are none, or they were not read. */ coming?: MeComing | null };

/** The search field and the list that shows its results share what was asked for. */
export function MeTodayScreen(props: Props) {
  return (
    <MeSearchScope>
      <MeToday_ {...props} />
    </MeSearchScope>
  );
}

const NO_ALERTS: SearchAlerts = { on: false, reaches: false };

function MeToday_({ token, page, chart = null, talks = [], talkUnread = false, view = "today", children = null, searches = null, alerts = NO_ALERTS, calendar = "ucsf", general = null, coming = null }: Props) {
  const looking = useLooking();
  /** A search's results are on screen: the lists' line, with the field on it, comes straight after the heading. */
  const { showing } = useMeSearch();
  const [group, setGroup] = useState<MeGroup>(() => ME_GROUPS.find((g) => page.rows[g].length) ?? "waiting");
  const [answering, setAnswering] = useState<string | null>(null);
  /** Bookmarked, or not any more, since the page was read. */
  const [marked, setMarked] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [done, setDone] = useState<ReadonlySet<string>>(() => new Set());
  const [rows, setRows] = useState<Rows>(page.rows);
  const [seen, setSeen] = useState(page.rows);
  const list = useRef<HTMLOListElement>(null);
  const last = useRef<string | null>(null);

  // The server has answered again. An answered row stays where it was; the Answered list is the server's own.
  if (seen !== page.rows) {
    setSeen(page.rows);
    setRows({ waiting: keepPlaces(rows.waiting, page.rows.waiting, done), back: keepPlaces(rows.back, page.rows.back, done), found: keepPlaces(rows.found, page.rows.found, done), answered: page.rows.answered });
  }

  const find = (id: string) => list.current?.querySelector<HTMLElement>(`[data-row="${id}"]`) ?? null;
  // The control that sent the answer is gone with its form. Focus moves to the line, so a keyboard is not sent back to the top.
  useEffect(() => {
    if (last.current && (!document.activeElement || document.activeElement === document.body)) find(last.current)?.focus();
    last.current = null;
  }, [done]);

  const answered = useMemo(() => new Map(page.rows.answered.map((r) => [r.id, r])), [page.rows.answered]);
  const settledHere = (g: MeGroup, id: string) => g !== "answered" && done.has(id);
  const counts = useMemo<Record<MeGroup, number>>(() => {
    const left = (g: "waiting" | "back" | "found") => rows[g].filter((r) => !done.has(r.id)).length;
    return { waiting: left("waiting"), back: left("back"), found: left("found"), answered: page.rows.answered.length };
  }, [rows, done, page.rows.answered]);

  const finish = (id: string) => {
    last.current = id;
    setAnswering(null);
    setDone((s) => new Set(s).add(id));
  };
  /** The answer is gone, so the row is one to answer again. */
  const reopen = (id: string) => {
    last.current = id;
    setDone((s) => new Set(Array.from(s).filter((x) => x !== id)));
  };
  const choices = (card: Card, onDone: () => void) => (
    <div className="mt-2 border-t border-orbit-rule pt-4">
      <h3 className={cn(label, "mb-3")}>Your answer, and what happens next</h3>
      {card.earlier ? <p className="mb-3 text-[15px] text-orbit-text">{card.earlier}</p> : null}
      <Choices card={card} token={token} picked={null} onDone={onDone} />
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
              {now?.plan?.backSaid ? ` ${now.plan.backSaid}` : ""}
            </span>
            {now && !changing ? <TakeBack card={now} onDone={() => reopen(r.id)} /> : null}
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
    return (
      <li key={r.id} data-row={r.id} tabIndex={-1} className="grid gap-x-7 gap-y-3 border-t border-orbit-rule py-[22px] outline-none min-[901px]:grid-cols-[clamp(104px,11vw,168px)_minmax(0,1fr)_clamp(196px,17vw,240px)]">
        <div className="flex flex-col gap-2 max-[900px]:flex-row max-[900px]:items-baseline max-[900px]:gap-3">
          {r.figure ? (
            <>
              <p className={cn("font-orbit-serif font-[450] leading-[0.95] tracking-[-0.03em]", /^\d/.test(r.figure.value) ? "text-[46px] max-[900px]:text-[34px]" : "text-[34px] max-[900px]:text-[28px]", r.figure.warn ? "text-orbit-amber" : "text-orbit-ink")}>{r.figure.value}</p>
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
          <h2 className="max-w-[820px] text-balance font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
            <Link href={opportunityPath(token, r.id)} prefetch={false} className="text-orbit-ink hover:text-orbit-ink hover:underline hover:decoration-1 hover:underline-offset-4">
              {card.title}
            </Link>
          </h2>
          {card.why.line ? (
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
              {card.plan?.backSaid && !card.plan.due ? ` ${card.plan.backSaid}` : ""}
            </p>
          ) : null}
          {r.why ? <p className="text-[13px] text-orbit-muted">{r.why}</p> : null}
          {open ? choices(card, () => (group === "answered" ? setAnswering(null) : finish(r.id))) : null}
        </div>
        <div className="flex flex-col items-stretch gap-2">
          <Link href={opportunityPath(token, r.id)} prefetch={false} className={cn(card.answer && !card.plan?.due ? button : primary, stacked)}>
            {card.answer && !card.plan?.due ? "Open it" : "See if it is worth it"}
            <span className="sr-only">: {card.title}</span>
          </Link>
          {looking ? null : <button type="button" aria-expanded={open} onClick={() => setAnswering(open ? null : r.id)} className={cn(button, stacked)}>
            {open ? "Close my answer" : card.answer ? "Change my answer" : "Answer"}
            <span className="sr-only">: {card.title}</span>
          </button>}
          {card.plan?.saved != null && !looking ? <SaveButton id={r.id} title={card.title} saved={marked.get(r.id) ?? card.plan.saved} onDone={(now) => setMarked((m) => new Map(m).set(r.id, now))} className={stacked} /> : null}
          {group === "back" ? <LeavePutOff card={card} onDone={() => finish(r.id)} className={stacked} /> : null}
          {group === "answered" ? <TakeBack card={card} /> : null}
        </div>
      </li>
    );
  };

  const shownRows = rows[group];
  const messages = talks.filter((t) => t.waiting).length;
  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-2.5 pb-7 pt-[clamp(18px,2.4vw,34px)]">
        <p className={cn(overline, "text-orbit-blue")}>Opportunities · {page.dateLine}</p>
        <h1 className="max-w-[1100px] text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink" aria-live="polite">
          {headlineOf(counts.waiting + counts.back + messages)}
        </h1>
        <p className="max-w-[900px] text-orbit-lead text-orbit-text">{messages ? (messages === 1 ? "A message waits for your answer. " : `${messages} messages wait for your answer. `) : ""}
          {page.empty ?? meLead(counts, page.office)}</p>
      </header>

      {showing ? null : <WaitingMessages rows={talks} unread={talkUnread} />}

      {showing ? null : chart}

      {/* One page, three lists. Each is an address, so a link can open the one it means. */}
      {/* The search field sits on their line (owner's choice, 2026-12-31): everything open can be searched from any of the three, whether or not anything was matched to them. Its panel opens under the line. */}
      <div data-lists-line className={cn("relative flex scroll-mt-3 flex-wrap items-end gap-x-7 gap-y-3 min-[901px]:border-b min-[901px]:border-orbit-line", showing ? "mt-4" : "mt-8")}>
        <nav aria-label="Lists" data-views className="flex flex-wrap gap-x-7 max-[900px]:w-full max-[900px]:border-b max-[900px]:border-orbit-line">
          {(
            [
              ["today", investigatorPath(token, "for-you"), "Needs you"],
              ["all", opportunitiesPath(token), "All opportunities"],
              ["pursuing", pursuitsPath(token), "Pursuing"],
            ] as const
          ).map(([id, href, word]) => (
            <Link key={id} href={href} prefetch={false} scroll={false} data-view={id} aria-current={view === id ? "page" : undefined} className={cn("-mb-px inline-flex min-h-[44px] items-center border-b-2 text-[16px]", view === id ? "border-orbit-blue font-semibold text-white" : "border-transparent text-orbit-muted hover:text-orbit-ink")}>
              {word}
            </Link>
          ))}
        </nav>
        <MeSearchBar view={view} office={page.office} searches={searches} alerts={alerts} calendar={calendar} />
      </div>

      {view !== "today" ? (
        children
      ) : (
        <>
      {/* NIH's general announcements are matched to nobody, so no list here would ever raise one. Their next dates are a block of their own, by day, and lead to the list of them (owner's question, 2026-12-31; a block in place of one small line, owner's choice the same day). */}
      {general ? (
        <section data-general-dates aria-labelledby="me-general" className="mb-3 mt-6 flex flex-col gap-[18px] rounded-[10px] bg-orbit-panel px-6 pb-6 pt-[22px] max-[900px]:px-4 max-[900px]:pb-4">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="flex min-w-0 flex-col gap-1">
              <p className={cn(overline, "text-orbit-gold")}>{GENERAL_OVER}</p>
              <h2 id="me-general" className="font-orbit-serif text-[26px] font-[450] leading-[1.18] tracking-[-0.025em] text-orbit-ink">{GENERAL_LINE}</h2>
            </div>
            <Link href={generalPath(token)} prefetch={false} scroll={false} className={cn(button, "whitespace-nowrap")}>
              See all {general.total}<span className="sr-only"> of NIH’s general announcements</span>
            </Link>
          </div>
          {general.days.length ? (
            <ol className="flex flex-col border-t border-orbit-rule min-[901px]:flex-row">
              {general.days.map((d, i) => (
                <li key={d.date} data-general-day={d.date} style={{ flexGrow: d.awards.length }} className={cn("flex min-w-0 flex-col gap-3.5 pt-[18px] min-[901px]:basis-0", i ? "border-orbit-rule max-[900px]:mt-[18px] max-[900px]:border-t min-[901px]:border-l min-[901px]:pl-6" : "", i < general.days.length - 1 ? "min-[901px]:pr-6" : "")}>
                  <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="whitespace-nowrap font-orbit-serif text-[34px] font-[450] leading-none tracking-[-0.03em] text-orbit-ink">{d.said}</span>
                    <span data-general-when className={cn("whitespace-nowrap font-orbit-mono text-[12px] font-medium uppercase tracking-[0.04em]", d.left <= GENERAL_SOON ? "text-orbit-amber" : "text-orbit-muted")}>{d.when}</span>
                  </p>
                  <ul className="flex flex-wrap gap-x-7 gap-y-2">
                    {d.awards.map((a) => (
                      <li key={a.award} data-general-award className="flex min-w-0 items-baseline gap-2.5">
                        <span className="flex-none rounded-[5px] border border-orbit-gold/50 px-[7px] py-0.5 font-orbit-mono text-[13px] font-medium text-orbit-gold">{a.award}</span>
                        {a.name || a.opens ? (
                          <span className="min-w-0 text-[15px] text-orbit-text">
                            {a.name}
                            {a.opens ? <span className="text-orbit-muted">{a.name ? " · " : ""}opens</span> : null}
                          </span>
                        ) : null}
                      </li>
                    ))}
                    {d.more ? <li className="text-[15px] text-orbit-muted">and {d.more} more</li> : null}
                  </ul>
                </li>
              ))}
            </ol>
          ) : null}
        </section>
      ) : null}
      {page.empty ? null : (
        <>
          <div role="group" aria-label="Show" className={cn("flex flex-wrap gap-2 py-3", general ? "" : "border-t border-orbit-rule")}>
            {ME_GROUPS.filter((g) => g !== "back" || page.rows.back.length || rows.back.length).map((g) => (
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

      {/* Forecasts an early look flags for them: not open, not assessed, and so not among the matches below. A block of their own, under their own list: what needs them comes first. */}
      {coming ? (
        <section data-coming aria-labelledby="me-coming" className="mt-10 flex flex-col gap-[18px] rounded-[10px] bg-orbit-panel px-6 pb-6 pt-[22px] max-[900px]:px-4 max-[900px]:pb-4">
          <div className="flex min-w-0 flex-col gap-1">
            <p className={cn(overline, "text-orbit-blue")}>{COMING_OVER}</p>
            <h2 id="me-coming" className="font-orbit-serif text-[26px] font-[450] leading-[1.18] tracking-[-0.025em] text-orbit-ink">{COMING_LINE}</h2>
            <p className="max-w-[820px] pt-1 text-[14.5px] text-orbit-text">{COMING_NOTE}</p>
          </div>
          <ul className="flex flex-col border-t border-orbit-rule">
            {coming.rows.map((r) => (
              <li key={r.id} data-coming-row={r.id} className="flex flex-col gap-x-8 gap-y-1 border-b border-orbit-rule py-3.5 min-[901px]:flex-row min-[901px]:items-baseline min-[901px]:justify-between">
                <div className="min-w-0">
                  <h3 className="break-words text-[16.5px] font-semibold leading-[1.35] text-orbit-ink">
                    {r.noticeUrl ? (
                      <a href={r.noticeUrl} target="_blank" rel="noreferrer" className="hover:underline hover:underline-offset-4">
                        {r.title}
                        <span className="sr-only"> (the sponsor’s forecast, in a new tab)</span>
                      </a>
                    ) : (
                      r.title
                    )}
                  </h3>
                  <p className="mt-0.5 text-[13px] text-orbit-muted">{r.source}</p>
                </div>
                <p data-coming-when className={cn("flex-none whitespace-nowrap font-orbit-mono text-[12px] font-medium uppercase tracking-[0.04em]", r.overdue ? "text-orbit-amber" : "text-orbit-muted")}>{r.when}</p>
              </li>
            ))}
          </ul>
          {coming.more ? <p className="text-[14px] text-orbit-muted">and {coming.more} more, further off</p> : null}
        </section>
      ) : null}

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
                <Link href={pursuitPath(token, m.id)} prefetch={false} className={quiet}>
                  Open Pursuits<span className="sr-only">: {m.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
        </>
      )}

      <EarlierMessages rows={talks} />

      <p className="flex max-w-[900px] items-center gap-2 pb-2 pt-10 text-[13px] text-orbit-muted">
        Opening anything here tells no one.
        <HelpMark about="How this is ordered">
          What a person sent you comes first: close dates, then whoever has waited longest. Days “to spare” are the working days left beyond what an application usually takes, which is an estimate.
          {page.away ? " Weeks you marked as away are left out of every count." : ""}
        </HelpMark>
        {/* Something could not be read, so a count may be wrong: that stays on the screen. */}
        {page.unread ? <span>Your weeks away and saved opportunities could not be read just now, so no week is left out.</span> : null}
      </p>
    </div>
  );
}
