"use client";

import Link from "next/link";
import { useState } from "react";
import { useLooking, useMeKey } from "@/components/orbit/investigator/me-key";
import { BOOKMARK_SEEN, SaveButton } from "@/components/orbit/investigator/me-plan";
import { overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import type { MeLater, MePursuit, MePursuits, StageStep } from "@/lib/orbit/investigator/me-pursuits";
import { SharedTasks, Thread, WriteBox } from "@/components/orbit/talk/conversation";
import type { MeTalk } from "@/lib/orbit/talk/model";
import { opportunitiesPath, opportunityFromPursuits } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";

/**
 * Pursuits in the Investigator view (investigator plan, step 4): what the
 * person said yes to, one at a time beside the list, and what they put off.
 *
 * The server decides every word (`buildMePursuits`). What is written here is
 * a message or a line of the shared checklist (step 9). An answer is changed on the opportunity's own page, and only while it has one.
 */
const label = cn(overline, "text-orbit-muted");
const TONE: Record<MePursuit["stage"]["tone"], string> = { active: "text-orbit-blue", sent: "text-orbit-mint", aside: "text-orbit-muted" };
const DETAIL = "me-pursuit";

/** Done is a filled mint dot, now is a filled blue one with a ring, ahead is an empty one; each also says so in words. */
function StageLine({ steps }: { steps: readonly StageStep[] }) {
  const said = { done: "done", now: "where it is now", ahead: "not yet" };
  return (
    <ol aria-label="Stage" className="flex pt-1">
      {steps.map((s, i) => (
        <li key={s.label} aria-current={s.state === "now" ? "step" : undefined} className={cn("relative min-w-0 pr-2", i < steps.length - 1 ? "flex-1" : "flex-none")}>
          {i < steps.length - 1 ? <span aria-hidden="true" className={cn("absolute left-[13px] right-0 top-[6px] h-0.5", s.state === "done" ? "bg-orbit-mint" : "bg-orbit-line")} /> : null}
          <span aria-hidden="true" className={cn("relative block size-[14px] rounded-full border-2", s.state === "done" ? "border-orbit-mint bg-orbit-mint" : s.state === "now" ? "border-orbit-blue bg-orbit-blue outline outline-2 outline-offset-2 outline-orbit-blue/40" : "border-orbit-line bg-orbit-ground")} />
          <span className={cn("mt-2.5 block text-[12.5px] leading-tight min-[601px]:text-[14px]", s.state === "now" ? "font-semibold text-orbit-ink" : s.state === "done" ? "text-orbit-text" : "text-orbit-muted")}>
            {s.label}
            <span className="sr-only">, {said[s.state]}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function NoticeLink({ href, title }: { href: string | null; title: string }) {
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={quiet}>
      View the notice<span className="sr-only">: {title} (opens the sponsor’s page in a new tab)</span>
    </a>
  );
}

function Detail({ p, office, talk }: { p: MePursuit; office: string; talk: MeTalk | null }) {
  const looking = useLooking();
  const token = useMeKey();
  return (
    <div className="flex min-w-0 flex-col gap-7">
      <header>
        <h2 id={DETAIL} tabIndex={-1} className="scroll-mt-6 break-words font-orbit-serif text-[clamp(26px,2.8vw,38px)] font-[450] leading-[1.12] tracking-[-0.02em] text-orbit-ink outline-none">
          {p.title}
        </h2>
        <p className="mt-2 text-[14px] text-orbit-muted">{p.source}</p>
      </header>

      {p.steps ? <StageLine steps={p.steps} /> : null}

      <section aria-label="Where it stands" className="rounded-[12px] bg-orbit-raised px-[clamp(18px,2vw,26px)] py-5">
        {p.steps ? null : <p className={cn(overline, "mb-2", TONE[p.stage.tone])}>{p.stage.word}</p>}
        <p className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">{p.stands}</p>
        {p.notes.map((n) => (
          <p key={n} className="mt-1.5 text-[14.5px] text-orbit-text">
            {n}
          </p>
        ))}
      </section>

      <div className="grid gap-x-12 gap-y-8 min-[1101px]:grid-cols-2">
        <section aria-labelledby="me-pursuit-dates">
          <h3 id="me-pursuit-dates" className={label}>
            Dates
          </h3>
          <dl className="mt-2 flex flex-col">
            {p.dates.map((d) => (
              <div key={d.label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-x-4 border-b border-orbit-rule py-3">
                <dt className="text-[14.5px] text-orbit-muted">{d.label}</dt>
                <dd>
                  <span className="block text-[15px] font-semibold text-orbit-ink">{d.value}</span>
                  {d.note ? <span className={cn("block text-[13.5px]", d.warn ? "text-orbit-amber" : "text-orbit-text")}>{d.note}</span> : null}
                </dd>
              </div>
            ))}
          </dl>
          <div className="flex flex-wrap items-center gap-x-5 pt-3">
            {p.hasPage ? (
              <Link href={opportunityFromPursuits(token, p.id)} prefetch={false} className={quiet}>
                {looking ? "Open the opportunity" : "Open the opportunity, or change your answer"}<span className="sr-only">: {p.title}</span>
              </Link>
            ) : null}
            <NoticeLink href={p.noticeUrl} title={p.title} />
          </div>
          {talk?.tasks ? (
            <div className="pt-7">
              <SharedTasks person={token} opportunityId={p.id} view={talk.view} shared={`You and ${office} both see this and can tick it.`} canAdd={!looking} />
            </div>
          ) : null}
        </section>

        <section aria-labelledby="me-pursuit-said">
          <h3 id="me-pursuit-said" className={label}>
            What was said
          </h3>
          <Thread before={p.thread} view={talk?.view ?? null} className="mt-3" />
          {talk ? <WriteBox person={token} opportunityId={p.id} title={p.title} to={talk.to} seen={`${talk.seen} Answers sent by ordinary email do not show here.`} waiting={talk.view.waiting} className="mt-5" /> : <p className="mt-3 text-[14px] text-orbit-text">{p.write} Email replies do not show here.</p>}
        </section>
      </div>
    </div>
  );
}

function PutOff({ later, backs }: { later: readonly MeLater[]; backs: boolean }) {
  const looking = useLooking();
  const token = useMeKey();
  return (
    <section aria-labelledby="me-later" className="pt-14">
      <h2 id="me-later" className="flex items-baseline gap-3 font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
        Put off for now
        <span className="font-orbit-mono text-[12px] tracking-normal text-orbit-muted">{later.length}</span>
      </h2>
      <p className="pb-4 pt-1 text-[14px] text-orbit-muted">What you answered “Not now”. {backs ? "One comes back to Today only if you chose a day for it." : "Nothing here is followed up for you."}</p>
      <ul className="flex flex-col border-b border-orbit-rule">
        {later.map((l) => (
          <li key={l.id} data-later={l.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-orbit-rule py-3">
            <div className="min-w-0 flex-[1_1_320px]">
              <h3 className="break-words text-[16px] font-semibold leading-snug text-orbit-ink">{l.title}</h3>
              <p className="mt-0.5 text-[14px] text-orbit-text">{l.said}</p>
              {l.reason ? <p className="text-[14px] text-orbit-text">Your reason: “{l.reason}”</p> : null}
              {l.back ? <p className="text-[14px] text-orbit-ink">{l.back}</p> : null}
              {l.meta ? <p className="text-[13.5px] text-orbit-muted">{l.meta}</p> : null}
            </div>
            {l.hasPage ? (
              <Link href={opportunityFromPursuits(token, l.id)} prefetch={false} className={quiet}>
                {looking ? "Open it" : "Open, or change your answer"}<span className="sr-only">: {l.title}</span>
              </Link>
            ) : (
              <NoticeLink href={l.noticeUrl} title={l.title} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export type BookmarkedRow = { id: string; title: string; /** "NIH · NIDDK · R01 · Due Feb 16". */ line: string; /** It has a page of their own to open. */ hasPage: boolean; noticeUrl: string | null };

/** What they bookmarked to pursue. Their office sees the same list, and the section says so. */
function Bookmarked({ rows }: { rows: readonly BookmarkedRow[] }) {
  const looking = useLooking();
  const token = useMeKey();
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  const shown = rows.filter((r) => !gone.has(r.id));
  return (
    <section aria-labelledby="me-bookmarked" data-bookmarked className="pt-14">
      <h2 id="me-bookmarked" className="flex items-baseline gap-3 font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
        Bookmarked
        <span className="font-orbit-mono text-[12px] tracking-normal text-orbit-muted">{shown.length}</span>
      </h2>
      <p className="pb-4 pt-1 text-[14px] text-orbit-muted">{shown.length ? `What you marked to pursue. ${BOOKMARK_SEEN}` : `Nothing yet. Press Bookmark on any opportunity to keep it here. ${BOOKMARK_SEEN}`}</p>
      {shown.length ? (
        <ul className="flex flex-col border-b border-orbit-rule">
          {shown.map((r) => (
            <li key={r.id} data-bookmark={r.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-orbit-rule py-3">
              <div className="min-w-0 flex-[1_1_320px]">
                <h3 className="break-words text-[16px] font-semibold leading-snug text-orbit-ink">{r.title}</h3>
                {r.line ? <p className="mt-0.5 text-[14px] text-orbit-text">{r.line}</p> : null}
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                {r.hasPage ? (
                  <Link href={opportunityFromPursuits(token, r.id)} prefetch={false} className={quiet}>
                    Open it<span className="sr-only">: {r.title}</span>
                  </Link>
                ) : (
                  <NoticeLink href={r.noticeUrl} title={r.title} />
                )}
                {looking ? null : <SaveButton id={r.id} title={r.title} saved onDone={() => setGone((g) => new Set(g).add(r.id))} />}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function MePursuitsScreen({ page, start = null, talks = {}, embedded = false, bookmarked = null }: { /** What they bookmarked to pursue, the latest first. Null where bookmarks are not kept for them. */ bookmarked?: readonly BookmarkedRow[] | null; /** Set under New Opportunities, which has the page's heading. */ embedded?: boolean; page: MePursuits; /** What was written about each, by notice. Empty where messages are not kept. */ talks?: Readonly<Record<string, MeTalk>>; /** The one a link asked for, where it is on the list. */ start?: string | null }) {
  const token = useMeKey();
  const { pursuits, later } = page;
  const [picked, setPicked] = useState<string | null>(start);
  const shown = pursuits.find((p) => p.id === picked) ?? pursuits[0] ?? null;

  const pick = (id: string) => {
    setPicked(id);
    // Where the list is above the detail and not beside it, a press would otherwise change something out of sight.
    if (window.matchMedia?.("(max-width: 900px)").matches) requestAnimationFrame(() => document.getElementById(DETAIL)?.focus());
  };

  return (
    <div className="flex flex-col">
      {embedded ? (
        <h2 className="pb-6 pt-7 font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">What you said yes to.</h2>
      ) : (
        <header className="flex flex-col gap-2.5 pb-7 pt-[clamp(18px,2.4vw,34px)]">
          <p className={cn(overline, "text-orbit-blue")}>Pursuits</p>
          <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">What you said yes to.</h1>
        </header>
      )}

      {shown ? (
        <div className="grid gap-x-12 gap-y-8 min-[901px]:grid-cols-[minmax(260px,320px)_minmax(0,1fr)]">
          <nav aria-label="Your pursuits" className={pursuits.length === 1 ? "max-[900px]:hidden" : undefined}>
            <ul className="flex flex-col gap-1.5">
              {pursuits.map((p) => {
                const on = p.id === shown.id;
                return (
                  <li key={p.id}>
                    <button type="button" data-pursuit={p.id} aria-current={on ? "true" : undefined} onClick={() => pick(p.id)} className={cn("block w-full rounded-[10px] border px-[18px] py-4 text-left", on ? "border-orbit-line bg-orbit-raised" : "border-transparent hover:bg-orbit-raised")}>
                      <span className={cn(overline, "block", TONE[p.stage.tone])}>{p.stage.word}</span>
                      <span className="mt-1.5 block break-words text-[16px] font-semibold leading-snug text-orbit-ink">{p.title}</span>
                      <span className="mt-1.5 block text-[13px] text-orbit-muted">{p.when}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="min-w-0">
            <Detail key={shown.id} p={shown} office={page.office} talk={talks[shown.id] ?? null} />
          </div>
        </div>
      ) : (
        <div className="border-y border-orbit-rule py-9">
          <p className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">Nothing yet.</p>
          <p className="mt-1.5 max-w-[760px] text-orbit-text">When you say you are interested in something, it shows here with where it stands. It stays here after the notice closes.</p>
          <Link href={opportunitiesPath(token)} prefetch={false} className={cn(primary, "mt-4")}>
            See what fits your work
          </Link>
        </div>
      )}

      {bookmarked ? <Bookmarked rows={bookmarked} /> : null}
      {later.length ? <PutOff later={later} backs={page.backs} /> : null}
    </div>
  );
}
