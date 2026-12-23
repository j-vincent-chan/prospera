"use client";

/**
 * The investigator's decision card (spec section 10, reference 12 and 23).
 * One opportunity at a time: who sent it or that nobody did, why them, what
 * it would take, and three answers that each say what happens next.
 *
 * Nothing is written until the person presses "Send my answer" or "Save my
 * answer". Choosing one of the three only shows what it would do.
 *
 * The page holds what it shows and the token it was opened with, and
 * nothing else.
 */
import { useState } from "react";
import { answerCardAction, notMyLinkAction, setBriefCadenceAction } from "@/app/actions/orbit-investigator-actions";
import { button, lines, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { CADENCES, CADENCE_WORD, type Cadence } from "@/lib/orbit/brief/model";
import { ANSWERS, ANSWER_WORD, REASON_MAX, type Answer, type Card, type InvestigatorPage } from "@/lib/orbit/investigator/model";
import { cn } from "@/lib/utils/cn";

const rule = "border-t border-orbit-rule";
const labelBase = cn(overline, "m-0 tracking-[0.07em]");
const label = cn(labelBase, "text-orbit-muted");

function Choices({ card, token, picked, onDone }: { card: Card; token: string; picked: Answer | null; onDone: () => void }) {
  const { pending, write } = useOrbitWrite();
  const [choice, setChoice] = useState<Answer | null>(picked ?? card.answer?.value ?? null);
  const [reason, setReason] = useState(card.answer?.reason ?? "");
  const withReason = choice === "not_now" || choice === "not_for_me";
  const unchanged = choice === card.answer?.value && (reason.trim() || null) === (card.answer?.reason ?? null);

  const send = () => {
    if (!choice) return;
    write(
      () => answerCardAction({ token, opportunityId: card.id, answer: choice, reason: withReason ? reason.trim() || null : null }),
      () => {
        onDone();
        return { message: card.invited ? `Sent: ${ANSWER_WORD[choice]}.` : choice === "interested" ? "Saved, and shared: Interested." : `Saved for you alone: ${ANSWER_WORD[choice]}.` };
      },
    );
  };

  return (
    <div>
      {picked && choice === picked && picked !== card.answer?.value ? (
        <p role="status" className="mb-3 mt-0 text-[15px] leading-normal text-orbit-ink">
          You chose {ANSWER_WORD[picked]} in the email. It is not sent yet: press the button below to send it, or choose another.
        </p>
      ) : null}
      <div role="group" aria-label="Your answer" className="grid gap-2.5 min-[620px]:grid-cols-3">
        {ANSWERS.map((a) => {
          const on = choice === a;
          return (
            <div key={a} className="flex flex-col">
              <button type="button" aria-pressed={on} onClick={() => setChoice(a)} className={cn(button, "w-full", on && "bg-orbit-raised ring-2 ring-orbit-ink")}>
                {on ? <span aria-hidden>✓</span> : null}
                {ANSWER_WORD[a]}
              </button>
              <p className="mb-0 mt-1.5 text-[13.5px] leading-snug text-orbit-muted">{card.next[a]}</p>
            </div>
          );
        })}
      </div>

      {withReason ? (
        <div className="mt-4 max-w-[620px]">
          <label htmlFor={`reason-${card.id}`} className="mb-1.5 block text-[14px] text-orbit-text">
            {card.reasonLabel}
          </label>
          <textarea id={`reason-${card.id}`} value={reason} maxLength={REASON_MAX} onChange={(e) => setReason(e.target.value)} className={lines} />
        </div>
      ) : null}

      <p className="mb-0 mt-4 text-[14px] leading-normal text-orbit-text">{card.goesTo}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        <button type="button" disabled={!choice || pending || unchanged} onClick={send} className={primary}>
          {pending ? "Saving…" : card.invited ? "Send my answer" : "Save my answer"}
        </button>
        {card.answer ? (
          <button type="button" onClick={onDone} className={quiet}>
            Keep my answer as it is
          </button>
        ) : null}
        {!choice ? <span className="text-[13.5px] text-orbit-muted">Choose one of the three first. Nothing is sent until you press this.</span> : null}
      </div>
    </div>
  );
}

function CardView({ card, token, picked }: { card: Card; token: string; picked: Answer | null }) {
  // An answer chosen in the brief opens the choices, also over an earlier answer. It is still not sent.
  const [changing, setChanging] = useState(Boolean(picked && card.answer && picked !== card.answer.value));
  return (
    <article aria-labelledby={`title-${card.id}`} className="max-w-[760px]">
      <p className={cn("m-0 text-[15px] font-semibold", card.invited ? "text-orbit-mint" : "text-orbit-text")}>{card.from}</p>
      {card.overline ? <p className={cn(labelBase, "mt-3 text-orbit-blue")}>{card.overline}</p> : null}
      <h1 id={`title-${card.id}`} className="mb-0 mt-2 font-orbit-serif text-[clamp(30px,4.4vw,52px)] font-[520] leading-[1.04] tracking-[-0.03em] text-orbit-ink">
        {card.title}
      </h1>
      {card.noticeUrl ? (
        <a href={card.noticeUrl} target="_blank" rel="noopener noreferrer" className={cn(quiet, "mt-2")}>
          View the notice<span className="sr-only"> (opens the sponsor’s page in a new tab)</span>
        </a>
      ) : null}

      <section className={cn(rule, "mt-5 pt-4")}>
        <h2 className={label}>{card.why.label}</h2>
        {card.why.line ? <p className="mb-0 mt-2 font-orbit-serif text-[clamp(19px,2.1vw,24px)] leading-snug text-orbit-ink">{card.why.line}</p> : null}
        {card.why.lead ? (
          <>
            <p className="mb-0 mt-2 text-[15px] text-orbit-text">{card.why.lead}</p>
            <ol className="m-0 mt-1 list-none p-0">
              {card.why.cited.map((c, i) => (
                <li key={`${c.title}-${i}`} className="border-b border-orbit-rule py-3 last:border-b-0">
                  <span className="block text-[16px] font-semibold leading-snug text-orbit-ink">{c.title}</span>
                  <span className="block text-[13.5px] text-orbit-muted">{[c.kindWord, c.meta].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ol>
          </>
        ) : null}
        {card.why.none ? <p className="mb-0 mt-2 text-[15px] text-orbit-text">{card.why.none}</p> : null}
      </section>

      <section className={cn(rule, "mt-4 pt-4")}>
        <h2 className={label}>What it would take</h2>
        {card.takes.length ? (
          <ul className="m-0 mt-2 list-none p-0 text-[15.5px] leading-relaxed text-orbit-text">
            {card.takes.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        ) : (
          <p className="mb-0 mt-2 text-[15px] text-orbit-text">Nothing is on file beyond the notice itself.</p>
        )}
      </section>

      <section className={cn(rule, "mt-4 pt-4")}>
        <h2 className={label}>Your answer, and what happens next</h2>
        {card.earlier ? <p className="mb-0 mt-2 text-[15px] leading-normal text-orbit-text">{card.earlier}</p> : null}
        {card.answer && !changing ? (
          <div className="mt-2">
            <p className="m-0 text-[16px] leading-normal text-orbit-ink">{card.answer.said}</p>
            {card.answer.reason ? <p className="mb-0 mt-1 text-[14.5px] text-orbit-text">Your reason: “{card.answer.reason}”</p> : null}
            <button type="button" onClick={() => setChanging(true)} className={cn(button, "mt-3")}>
              Change my answer
            </button>
          </div>
        ) : (
          <div className="mt-3">
            <Choices card={card} token={token} picked={picked} onDone={() => setChanging(false)} />
          </div>
        )}
      </section>
    </article>
  );
}

function NotMe({ name, office, token }: { name: string; office: string; token: string }) {
  const { pending, write } = useOrbitWrite();
  const [asking, setAsking] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-x-3 text-[14px] text-orbit-text">
      <span>This page is {name}’s.</span>
      {asking ? (
        <span className="flex flex-wrap items-center gap-x-3">
          <span>Withdrawing the link stops it working for everyone, and {office} is told.</span>
          <button type="button" disabled={pending} onClick={() => write(() => notMyLinkAction({ token }), () => ({ message: "The link is withdrawn." }))} className={button}>
            Withdraw this link
          </button>
          <button type="button" onClick={() => setAsking(false)} className={quiet}>
            Cancel
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className={quiet}>
          This isn’t me
        </button>
      )}
    </div>
  );
}

function BriefCadence({ token, cadence, office }: { token: string; cadence: Cadence; office: string }) {
  const { pending, write } = useOrbitWrite();
  const [saved, setSaved] = useState<Cadence>(cadence);
  const [choice, setChoice] = useState<Cadence>(cadence);
  return (
    <section aria-labelledby="brief-heading" className={cn(rule, "mt-10 max-w-[760px] pt-5")}>
      <h2 id="brief-heading" className={label}>
        The brief
      </h2>
      <p className="mb-0 mt-2 text-[15px] leading-normal text-orbit-text">
        The brief is one email from {office} with up to three opportunities. It is sent only after someone there has looked at your first one. How often would you like it?
      </p>
      <div role="group" aria-label="How often the brief comes" className="mt-3 flex flex-wrap gap-2.5">
        {CADENCES.map((c) => {
          const on = choice === c;
          return (
            <button key={c} type="button" aria-pressed={on} onClick={() => setChoice(c)} className={cn(button, on && "bg-orbit-raised ring-2 ring-orbit-ink")}>
              {on ? <span aria-hidden>✓</span> : null}
              {CADENCE_WORD[c]}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        <button
          type="button"
          disabled={pending || choice === saved}
          onClick={() =>
            write(
              () => setBriefCadenceAction({ token, cadence: choice }),
              () => {
                setSaved(choice);
                return { message: choice === "never" ? "Saved. You will not get the brief." : `Saved: ${CADENCE_WORD[choice].toLowerCase()}.` };
              },
            )
          }
          className={button}
        >
          {pending ? "Saving…" : "Save"}
        </button>
        <span className="text-[13.5px] text-orbit-muted">{saved === "never" ? `${office} can see that you asked not to get it.` : `${office} can see how often you chose.`}</span>
      </div>
    </section>
  );
}

export type DecisionStart = { cardId: string; answer: Answer | null };

export function DecisionScreen({ token, page, fixturesNote, start = null, cadence = null }: { token: string; page: InvestigatorPage; fixturesNote: string | null; start?: DecisionStart | null; cadence?: Cadence | null }) {
  const startAt = start ? Math.max(0, page.cards.findIndex((c) => c.id === start.cardId)) : 0;
  const [at, setAt] = useState(startAt);
  const index = Math.min(at, Math.max(0, page.cards.length - 1));
  const card = page.cards[index];
  const many = page.cards.length > 1;

  return (
    <div>
      {fixturesNote ? (
        <p role="note" className="mb-4 mt-0 text-[13px] text-orbit-amber">
          {fixturesNote}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <p className={cn(labelBase, "text-orbit-blue")}>{page.overline}</p>
        <NotMe name={page.name} office={page.office} token={token} />
      </div>

      {card ? (
        <>
          {many ? (
            <nav aria-label="Your opportunities" className="mb-4 mt-2 flex items-center gap-3">
              <button type="button" aria-label="Previous opportunity" disabled={index === 0} onClick={() => setAt(index - 1)} className={cn(button, "w-[44px] px-0")}>
                ‹
              </button>
              <button type="button" aria-label="Next opportunity" disabled={index >= page.cards.length - 1} onClick={() => setAt(index + 1)} className={cn(button, "w-[44px] px-0")}>
                ›
              </button>
              <span aria-live="polite" className="text-[14px] text-orbit-text">
                {index + 1} of {page.cards.length}
                {page.waiting ? ` · ${page.waiting} without an answer` : " · all answered"}
              </span>
            </nav>
          ) : (
            <div className="mt-3" />
          )}
          {/* A new card starts with nothing chosen: the key drops the last card's unsent choice. */}
          <CardView key={card.id} card={card} token={token} picked={start && start.cardId === card.id ? start.answer : null} />
        </>
      ) : (
        <p className="mb-0 mt-6 max-w-[640px] font-orbit-serif text-[clamp(22px,2.6vw,30px)] leading-snug text-orbit-ink">{page.empty}</p>
      )}
      {cadence ? <BriefCadence token={token} cadence={cadence} office={page.office} /> : null}
    </div>
  );
}
