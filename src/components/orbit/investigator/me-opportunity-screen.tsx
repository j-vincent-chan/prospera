"use client";

import Link from "next/link";
import { useState } from "react";
import { answerCheckAction } from "@/app/actions/orbit-investigator-actions";
import { useLooking, useMeKey } from "@/components/orbit/investigator/me-key";
import { Choices } from "@/components/orbit/investigator/choices";
import { LeavePutOff, SaveButton, TakeBack } from "@/components/orbit/investigator/me-plan";
import { ARCS, DatesSection, FactStrip, heading, WantsSection } from "@/components/orbit/opportunity/notice-view";
import { button, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { CHECK_ANSWERS } from "@/lib/orbit/investigator/plan";
import { OpportunityMessages } from "@/components/orbit/talk/me-messages";
import type { MeTalk } from "@/lib/orbit/talk/model";
import type { OwnEvidence } from "@/lib/orbit/investigator/evidence";
import type { Answer, Card } from "@/lib/orbit/investigator/model";
import type { MeCheck, MeCheckStatus, MeOpportunity } from "@/lib/orbit/investigator/opportunity";
import { type FROM_OVERVIEW, overviewPath } from "@/lib/orbit/investigator/me-overview";
import { type FROM_LIST, type FROM_PURSUITS, investigatorPath, opportunitiesPath, pursuitsPath } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";

/**
 * One opportunity in the Investigator view (investigator plan, step 2): is
 * it worth your time, on what grounds, and what do you say to it.
 *
 * The server decides everything shown (`buildMeOpportunity`). A question
 * only the person can answer is listed as a question, and where their plans
 * are kept they answer it here for themselves. Opening the page writes nothing, and an answer chosen in the
 * brief arrives chosen and not sent.
 */
const label = cn(overline, "text-orbit-muted");
const WORD: Record<MeCheckStatus, string> = { settled: "Settled", look: "Look closely", yours: "Yours to settle", unknown: "Not on file" };
const STROKE: Record<MeCheckStatus, string> = { settled: "stroke-orbit-mint", look: "stroke-orbit-amber", yours: "stroke-orbit-blue", unknown: "stroke-orbit-line" };
const TEXT: Record<MeCheckStatus, string> = { settled: "text-orbit-mint", look: "text-orbit-amber", yours: "text-orbit-blue", unknown: "text-orbit-muted" };
const WIDTH: Record<MeCheckStatus, number> = { settled: 9, look: 9, yours: 3, unknown: 3 };

/** Settled is a solid arc, one to look at is a row of dots, and a question is a thin line, so no state is told by its color alone. */
function Ring({ page }: { page: MeOpportunity }) {
  return (
    <section aria-labelledby="me-worth" className="flex flex-col gap-2 rounded-[12px] bg-orbit-raised px-[clamp(18px,2vw,26px)] py-5">
      <h2 id="me-worth" className="text-center text-[15px] font-semibold text-orbit-ink">
        Is it worth your time?
      </h2>
      <div className="relative w-full max-w-[338px] self-center">
        <svg role="img" aria-label={`${page.settled} of 6 settled. ${page.checks.map((c) => `${c.label}, ${wordOf(c).toLowerCase()}`).join(". ")}.`} viewBox="0 0 340 226" fill="none" className="block h-auto w-full">
          {ARCS.map((a, i) => {
            const c = page.checks[i]!;
            return (
              <g key={c.key}>
                <path d={a.d} strokeWidth={WIDTH[c.status]} strokeLinecap="round" strokeDasharray={c.status === "look" ? "0.1 13.2" : undefined} className={STROKE[c.status]} />
                <text x={a.x} y={a.y} textAnchor={a.end ? "end" : "start"} fontSize="13" fontWeight="500" className="fill-orbit-text">
                  {c.label}
                </text>
              </g>
            );
          })}
        </svg>
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-orbit-serif text-[29px] font-[450] leading-[1.1] tracking-[-0.02em] text-orbit-ink">{page.settled} of 6</span>
          <span className="text-[13px] text-orbit-muted">settled</span>
        </div>
      </div>
      <p className="text-center text-[15px] text-orbit-ink">{page.verdict}</p>
      <a href="#me-answer" className={cn(primary, "mt-2 min-[1101px]:hidden")}>
        Go to your answer
      </a>
    </section>
  );
}

function CheckMark({ status }: { status: MeCheckStatus }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" className="mt-[5px] flex-none">
      <circle cx="8" cy="8" r="6" strokeWidth={status === "look" ? 2.6 : 1.5} strokeLinecap="round" strokeDasharray={status === "look" ? "0.1 4.61" : undefined} className={status === "unknown" ? "stroke-orbit-muted" : STROKE[status]} />
      {status === "settled" ? <circle cx="8" cy="8" r="3" className="fill-orbit-mint" /> : null}
    </svg>
  );
}

/** What stands beside a check: the person's own word where they gave one. */
const wordOf = (c: MeCheck): string => (c.ask?.mine ? `You said ${c.ask.mine}` : WORD[c.status]);

/** Yes and no, for the person alone. Pressing the one that is on takes it away. */
function Ask({ id, check }: { id: string; check: MeCheck & { ask: NonNullable<MeCheck["ask"]> } }) {
  const token = useMeKey();
  const { pending, write } = useOrbitWrite();
  const { code, mine } = check.ask;
  return (
    <div role="group" aria-label={`Your answer: ${check.label}`} className="mt-3 flex flex-wrap gap-2">
      {CHECK_ANSWERS.map((a) => (
        <button key={a} type="button" aria-pressed={mine === a} disabled={pending} onClick={() => write(() => answerCheckAction({ token, opportunityId: id, code, answer: mine === a ? null : a }), () => null)} className={cn(button, "min-w-[84px]", mine === a && "bg-orbit-raised ring-2 ring-orbit-ink")}>
          {mine === a ? <span aria-hidden="true">✓</span> : null}
          {a === "yes" ? "Yes" : "No"}
        </button>
      ))}
    </div>
  );
}

function Checks({ checks, id }: { checks: readonly MeCheck[]; id: string }) {
  return (
    <section aria-labelledby="me-checks" className="flex flex-col">
      <h2 id="me-checks" className={heading}>
        Six checks
      </h2>
      <p className="pb-4 pt-1 text-[15px] text-orbit-muted">Prospera fills in what the notice and your record settle. The rest only you know.{checks.some((c) => c.ask) ? " Answer them here if it helps you decide: only you see what you say." : ""}</p>
      <ul className="flex flex-col border-b border-orbit-rule">
        {checks.map((c) => (
          <li key={c.key} data-check={c.key} data-status={c.status} className="flex gap-3.5 border-t border-orbit-rule py-4">
            <CheckMark status={c.status} />
            <div className="min-w-0">
              <h3 className="flex flex-wrap items-baseline gap-x-3.5 text-[16px] font-semibold text-orbit-ink">
                {c.label}
                <span className={cn("text-[14px] font-medium", TEXT[c.status])}>{wordOf(c)}</span>
              </h3>
              <p className="mt-0.5 text-[15.5px] leading-[1.5] text-orbit-text">{c.text}</p>
              {c.quote ? (
                <blockquote className="mt-2 border-l-2 border-orbit-line pl-4 text-[14.5px] leading-[1.5] text-orbit-text">
                  “{c.quote}”<span className={cn(label, "mt-1 block")}>The notice’s own words</span>
                </blockquote>
              ) : null}
              {c.ask ? <Ask id={id} check={{ ...c, ask: c.ask }} /> : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The reasons behind the match, for the person it is about (owner's decision,
 * 2026-12-31): the notice's own words beside what their records show. It is
 * closed until asked for, and opening it tells no one. The grade, what holds
 * the match back and what the office is advised to ask are not here: the
 * server never sends them.
 */
function Evidence({ evidence, office, start }: { evidence: OwnEvidence; office: string; /** Opened from a link that asked for it. */ start: boolean }) {
  const [open, setOpen] = useState(start);
  const n = evidence.points.length;
  return (
    <div id="me-evidence" data-evidence={open ? "open" : "closed"} className="flex scroll-mt-4 flex-col pt-5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <button type="button" aria-expanded={open} aria-controls="me-evidence-list" data-fk="evidence" onClick={() => setOpen((v) => !v)} className={button}>
          {open ? "Hide the evidence" : "Read the evidence"}
        </button>
        <p className="min-w-0 flex-[1_1_260px] text-[14px] text-orbit-muted">{n === 1 ? "One reason" : `${n} reasons`} Prospera connected this with your work, each with the notice’s own words.</p>
      </div>
      {open ? (
        <div id="me-evidence-list" className="flex flex-col pt-4 motion-safe:animate-orbit-in">
          <p data-evidence-note className="max-w-[70ch] pb-1 text-[14px] text-orbit-muted">
            Written for {office} from your public records when the match was made, so it speaks of you by name. It gives the reasons for the match and is not a review of your work.
          </p>
          <ol className="flex flex-col">
            {evidence.points.map((p, i) => (
              <li key={`${p.head}-${i}`} data-evidence-point className="flex flex-col gap-2.5 border-t border-orbit-rule py-5 first:mt-3">
                <h3 className="font-orbit-serif text-[20px] font-[500] leading-[1.3] text-orbit-ink">{p.head}</h3>
                <p className="max-w-[70ch] text-[16px] leading-[1.55] text-orbit-text">{p.text}</p>
                {p.quote ? (
                  <figure className="m-0 flex flex-col gap-1">
                    <figcaption className={label}>The notice says</figcaption>
                    <blockquote data-evidence-quote className="m-0 max-w-[70ch] border-l-2 border-orbit-blue pl-4 text-[15px] leading-[1.5] text-orbit-ink">“{p.quote}”</blockquote>
                  </figure>
                ) : null}
                {p.records.length ? (
                  <div className="flex flex-col gap-1">
                    <p className={label}>{p.records.length === 1 ? "Your record" : "Your records"}</p>
                    <ul className="flex flex-col gap-1.5">
                      {p.records.map((r, k) => (
                        <li key={`${r.title}-${k}`} data-evidence-record>
                          <span className="block text-[15px] font-semibold leading-snug text-orbit-ink">{r.title}</span>
                          <span className="block text-[13.5px] text-orbit-muted">{[r.kindWord, r.meta].filter(Boolean).join(" · ")}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </div>
  );
}

function Records({ cited, asks, evidence, office, evidenceOpen }: { cited: MeOpportunity["cited"]; /** What the sponsor asks for is on the page to compare with. */ asks: boolean; /** The reasons behind the match, where a reading is on file. */ evidence: OwnEvidence | null; office: string; evidenceOpen: boolean }) {
  return (
    <section aria-labelledby="me-records" className="flex flex-col">
      <h2 id="me-records" className={heading}>
        {cited.length ? "Records of yours it rests on" : "No record of yours is cited"}
      </h2>
      {cited.length ? (
        <>
          <p className="pb-4 pt-1 text-[15px] text-orbit-muted">Prospera connected this with your work through {cited.length === 1 ? "this one" : "these"}.{asks ? ` Compare ${cited.length === 1 ? "it" : "them"} with what the sponsor asks for, below.` : ""}</p>
          <ul className="flex flex-col border-b border-orbit-rule">
            {cited.map((c, i) => (
              <li key={`${c.title}-${i}`} className="border-t border-orbit-rule py-3">
                <span className="block text-[16px] font-semibold leading-snug text-orbit-ink">{c.title}</span>
                <span className="block text-[13.5px] text-orbit-muted">{[c.kindWord, c.meta].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
          {evidence ? (
            <Evidence evidence={evidence} office={office} start={evidenceOpen} />
          ) : evidenceOpen ? (
            <p id="me-evidence" data-evidence="none" className="scroll-mt-4 pt-4 text-[15px] text-orbit-muted">
              No written reasons are on file for this one. The {cited.length === 1 ? "record it rests on is" : "records it rests on are"} listed above.
            </p>
          ) : null}
        </>
      ) : (
        <p className="pt-1.5 text-[15px] text-orbit-text">Judge this one by what the sponsor asks for.</p>
      )}
    </section>
  );
}

function AnswerPanel({ card, token, picked, still = false }: { card: Card; token: string; picked: Answer | null; /** Something stands under it, so it does not follow the page. */ still?: boolean }) {
  // An answer chosen in the brief opens the choices, also over an earlier answer.
  const looking = useLooking();
  const [open, setOpen] = useState(!card.answer || Boolean(!looking && picked && picked !== card.answer.value));
  return (
    <aside id="me-answer" aria-labelledby="me-answer-heading" className={cn("scroll-mt-4 rounded-[12px] border border-orbit-line p-[clamp(18px,1.6vw,22px)]", still ? null : "self-start min-[1101px]:sticky min-[1101px]:top-5")}>
      <h2 id="me-answer-heading" className="mb-3 text-[17px] font-semibold text-orbit-ink">
        Your answer
      </h2>
      {card.earlier ? <p className="mb-3 text-[15px] text-orbit-text">{card.earlier}</p> : null}
      {open ? (
        <Choices card={card} token={token} picked={picked} onDone={() => setOpen(false)} stacked />
      ) : (
        <div>
          <p role="status" className="text-[15.5px] text-orbit-ink">
            {card.answer?.said ?? "Saved."}
          </p>
          {card.answer?.reason ? <p className="mt-1 text-[14.5px] text-orbit-text">Your reason: “{card.answer.reason}”</p> : null}
          {card.plan?.backSaid ? <p className="mt-1 text-[14.5px] text-orbit-text">{card.plan.backSaid}</p> : null}
          {card.answer && !looking ? (
            <button type="button" onClick={() => setOpen(true)} className={cn(button, "mt-3 w-full")}>
              Change my answer
            </button>
          ) : null}
          {card.plan?.due ? <LeavePutOff card={card} onDone={() => {}} className="mt-2 w-full" /> : null}
          <TakeBack card={card} onDone={() => setOpen(true)} />
        </div>
      )}
      <p className="mt-4 border-t border-orbit-rule pt-3 text-[13.5px] text-orbit-muted">Opening this page tells no one.</p>
    </aside>
  );
}

export function MeOpportunityScreen({ token, page, picked = null, from = null, talk = null, record = null, evidence = null, evidenceOpen = false, office = "your office" }: { /** The reasons behind the match, where a reading is on file and records of theirs are cited. */ evidence?: OwnEvidence | null; /** Opened by a link that asked to read the evidence. */ evidenceOpen?: boolean; /** Who the reading was written for. */ office?: string; /** Opened from Overview with this record chosen: the way back keeps it chosen. */ record?: string | null; token: string; page: MeOpportunity; /** What they and the office wrote about it. Null where messages are not kept. */ talk?: MeTalk | null; picked?: Answer | null; /** The page it was opened from, where that was not Today. */ from?: typeof FROM_LIST | typeof FROM_PURSUITS | typeof FROM_OVERVIEW | null }) {
  const back = from === "overview" ? { href: overviewPath(token, page.card.id, record), word: "Overview" } : from === "list" ? { href: opportunitiesPath(token), word: "All opportunities" } : from === "pursuits" ? { href: pursuitsPath(token), word: "Pursuing" } : { href: investigatorPath(token, "for-you"), word: "Opportunities" };
  const { card } = page;
  return (
    <article aria-labelledby="me-title" className="flex flex-col pt-[clamp(10px,1.4vw,20px)]">
      <div className="flex flex-wrap items-center justify-between gap-x-6">
        <Link href={back.href} className={quiet}>
          <span aria-hidden="true">←</span> {back.word}
        </Link>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {card.noticeUrl ? (
            <a href={card.noticeUrl} target="_blank" rel="noopener noreferrer" className={quiet}>
              View the notice<span className="sr-only"> (opens the sponsor’s page in a new tab)</span>
            </a>
          ) : null}
          {card.plan?.saved != null ? <SaveButton id={card.id} title={card.title} saved={card.plan.saved} /> : null}
        </div>
      </div>

      <header className="grid gap-x-12 gap-y-7 pb-7 pt-3 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]">
        <div className="flex min-w-0 flex-col">
          {card.overline ? <p className={cn(overline, "text-orbit-blue")}>{card.overline}</p> : null}
          <h1 id="me-title" className="mt-2 text-balance break-words font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">
            {card.title}
          </h1>
          {page.lead ? <p className="mt-4 max-w-[820px] text-orbit-lead text-orbit-text">{page.lead}</p> : null}
          {page.standing ? <p className="mt-3 text-[15px] text-orbit-amber">{page.standing}</p> : null}
          <div className="mt-6 border-t border-orbit-rule pt-4">
            <p className={cn("text-[15px] font-semibold", card.invited ? "text-orbit-mint" : "text-orbit-text")}>{card.from}</p>
            {card.later ? <p className="mt-1 text-[14px] text-orbit-text">{card.later}</p> : null}
            {card.why.line ? (
              <>
                <p className="mt-2 max-w-[820px] font-orbit-serif text-[clamp(20px,1.9vw,26px)] leading-[1.3] text-orbit-ink">{card.why.line}</p>
                <p className={cn(label, "mt-2")}>{card.why.label}</p>
              </>
            ) : null}
          </div>
        </div>
        <Ring page={page} />
      </header>

      <FactStrip strip={page.strip} />
      {page.unread ? (
        <p role="status" className="pt-4 text-[15px] text-orbit-amber">
          The notice’s full text could not be read just now, so some of this is missing. Your answer still works.
        </p>
      ) : null}

      <div className="grid gap-x-12 gap-y-12 pt-12 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]">
        <div className="flex min-w-0 flex-col gap-12">
          <Checks checks={page.checks} id={card.id} />
          <Records cited={page.cited} asks={page.topics.length > 0 || page.turnedAway.length > 0} evidence={evidence} office={office} evidenceOpen={evidenceOpen} />
          {/* These two are the strategists' own drawings and bring their space above with them. */}
          <div className="-mt-12 empty:hidden">
            <WantsSection brief={page} noticeUrl={card.noticeUrl} />
            <DatesSection brief={{ dates: page.dates, cycles: [] }} />
          </div>
        </div>
        {talk ? (
          <div className="flex flex-col gap-6 self-start">
            <AnswerPanel card={card} token={token} picked={picked} still />
            <OpportunityMessages id={card.id} title={card.title} talk={talk} />
          </div>
        ) : (
          <AnswerPanel card={card} token={token} picked={picked} />
        )}
      </div>
    </article>
  );
}
