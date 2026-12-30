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
import { answerCardAction, notMyLinkAction } from "@/app/actions/orbit-investigator-actions";
import { InvestigatorNav } from "@/components/orbit/investigator/investigator-nav";
import { button, field, lines, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { shortDate } from "@/lib/orbit/dates";
import { ANSWERS, ANSWER_WORD, REASON_MAX, type Answer, type Card, type InvestigatorPage } from "@/lib/orbit/investigator/model";
import { isViewAs, OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";

const rule = "border-t border-orbit-rule";
const labelBase = cn(overline, "m-0 tracking-[0.07em]");
const label = cn(labelBase, "text-orbit-muted");

/** The three answers of one card, chosen and then sent. Also used in a row on the redesigned Today and beside an opportunity. */
export function Choices({ card, token, picked, onDone, stacked = false }: { card: Card; token: string; picked: Answer | null; onDone: () => void; /** One under another, for a narrow panel. */ stacked?: boolean }) {
  const { pending, write } = useOrbitWrite();
  const [choice, setChoice] = useState<Answer | null>(picked ?? card.answer?.value ?? null);
  const [reason, setReason] = useState(card.answer?.reason ?? "");
  const [outside, setOutside] = useState(card.answer?.outside ?? false);
  // A day that has come is behind them: the field starts empty.
  const chosenDay = card.plan && !card.plan.due ? (card.plan.back ?? "") : "";
  const [back, setBack] = useState(chosenDay);
  const offer = choice === "not_now" ? (card.plan?.offer ?? null) : null;
  const day = offer ? back : "";
  const badDay = Boolean(offer && day && (day < offer.min || day > offer.max));
  const marksOutside = card.canMarkOutside && choice === "not_for_me";
  const withReason = choice === "not_now" || choice === "not_for_me";
  const unchanged = choice === card.answer?.value && (reason.trim() || null) === (card.answer?.reason ?? null) && (!marksOutside || outside === (card.answer?.outside ?? false)) && (choice !== "not_now" || day === chosenDay);

  const send = () => {
    if (!choice) return;
    write(
      () => answerCardAction({ token, opportunityId: card.id, answer: choice, reason: withReason ? reason.trim() || null : null, outside: marksOutside && outside, ...(card.plan ? { bringBackOn: day || null } : {}) }),
      () => {
        onDone();
        const returns = day ? ` It comes back to Today on ${shortDate(day)}.` : "";
        return { message: card.shared ? `Sent: ${ANSWER_WORD[choice]}.${returns}` : choice === "interested" ? "Saved, and shared: Interested." : `Saved for you alone: ${ANSWER_WORD[choice]}.${returns}` };
      },
    );
  };

  if (isViewAs(token)) return <p className="m-0 text-[15px] leading-normal text-orbit-text">There is no answer that the office can see. Only they can give one.</p>;

  return (
    <div>
      {picked && choice === picked && picked !== card.answer?.value ? (
        <p role="status" className="mb-3 mt-0 text-[15px] leading-normal text-orbit-ink">
          You chose {ANSWER_WORD[picked]} in the email. It is not sent yet: press the button below to send it, or choose another.
        </p>
      ) : null}
      <div role="group" aria-label="Your answer" className={cn("grid gap-2.5", !stacked && "min-[620px]:grid-cols-3")}>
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

      {offer ? (
        <div className="mt-4 max-w-[620px]">
          <label htmlFor={`back-${card.id}`} className="mb-1.5 block text-[14px] text-orbit-text">
            Bring it back to Today on, if you like
          </label>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <input id={`back-${card.id}`} type="date" value={back} min={offer.min} max={offer.max} aria-describedby={`back-note-${card.id}`} aria-invalid={badDay || undefined} onChange={(e) => setBack(e.target.value)} className={cn(field, "w-[200px]")} />
            {back ? (
              <button type="button" onClick={() => setBack("")} className={quiet}>
                No day
              </button>
            ) : null}
          </div>
          <p id={`back-note-${card.id}`} className={cn("mb-0 mt-1.5 text-[13.5px]", badDay ? "text-orbit-amber" : "text-orbit-muted")}>
            {badDay ? `Choose a day from ${shortDate(offer.min)} to ${shortDate(offer.max)}.` : `${offer.seen} No email is sent.`}
          </p>
        </div>
      ) : null}

      {marksOutside ? (
        <label className="mt-3 flex min-h-[44px] max-w-[620px] cursor-pointer items-start gap-3 py-2 text-[15px] leading-normal text-orbit-ink">
          <input type="checkbox" checked={outside} onChange={(e) => setOutside(e.target.checked)} className="mt-1 size-[18px] flex-none accent-orbit-blue" />
          <span>
            It is outside my work.
            <span className="block text-[13.5px] text-orbit-muted">Others that rest on the same records of yours are then shown later. Only you can see this, and you can clear it under My research.</span>
          </span>
        </label>
      ) : null}

      <p className="mb-0 mt-4 text-[14px] leading-normal text-orbit-text">{card.goesTo}</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        <button type="button" disabled={!choice || pending || unchanged || badDay} onClick={send} className={primary}>
          {pending ? "Saving…" : card.shared ? "Send my answer" : "Save my answer"}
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
  const looking = isViewAs(token);
  // An answer chosen in the brief opens the choices, also over an earlier answer. It is still not sent.
  const [changing, setChanging] = useState(Boolean(picked && card.answer && picked !== card.answer.value));
  return (
    <article aria-labelledby={`title-${card.id}`} className="max-w-[760px]">
      <p className={cn("m-0 text-[15px] font-semibold", card.invited ? "text-orbit-mint" : "text-orbit-text")}>{card.from}</p>
      {card.later ? <p className="mb-0 mt-1.5 text-[14px] leading-normal text-orbit-text">{card.later}</p> : null}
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
            {looking ? null : (
              <button type="button" onClick={() => setChanging(true)} className={cn(button, "mt-3")}>
                Change my answer
              </button>
            )}
          </div>
        ) : looking ? (
          <p className="mb-0 mt-2 text-[15px] leading-normal text-orbit-text">
            {card.shared ? "They have not answered yet." : "No answer the office can see. “Not now” and “Not for me” on something Prospera found are theirs alone, so this may have been answered."} Here they choose Interested, Not now or Not for me.
          </p>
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

export type DecisionStart = { cardId: string; answer: Answer | null };

export function DecisionScreen({ token, page, fixturesNote, start = null }: { token: string; page: InvestigatorPage; fixturesNote: string | null; start?: DecisionStart | null }) {
  const startAt = start ? Math.max(0, page.cards.findIndex((c) => c.id === start.cardId)) : 0;
  const [at, setAt] = useState(startAt);
  const index = Math.min(at, Math.max(0, page.cards.length - 1));
  const card = page.cards[index];
  const many = page.cards.length > 1;

  return (
    <div>
      <InvestigatorNav token={token} active="for-you" fixturesNote={fixturesNote} />
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <p className={cn(labelBase, "text-orbit-blue")}>{page.overline}</p>
        {/* Signed in as themselves there is no link to withdraw. */}
        {isViewAs(token) ? null : token === OWN_ACCOUNT ? <p className="m-0 text-[14px] text-orbit-text">Signed in as {page.name}.</p> : <NotMe name={page.name} office={page.office} token={token} />}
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
                {isViewAs(token) ? "" : page.waiting ? ` · ${page.waiting} without an answer` : " · all answered"}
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
    </div>
  );
}
