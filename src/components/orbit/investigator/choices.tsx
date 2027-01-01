"use client";

/**
 * The three answers to one opportunity (spec section 10): Interested, Not
 * now and Not for me. On something nobody sent, one switch over all three
 * says whether the office is told (owner's request, 2027-01-01). It is on
 * unless the person turns it off, and it stands where they left it.
 *
 * Nothing is written until the person presses "Send my answer" or "Save my
 * answer". Choosing one of the three only shows what it would do.
 */
import { useState } from "react";
import { answerCardAction } from "@/app/actions/orbit-investigator-actions";
import { button, field, lines, primary, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { shortDate } from "@/lib/orbit/dates";
import { ANSWERS, ANSWER_WORD, REASON_MAX, type Answer, type Card } from "@/lib/orbit/investigator/model";
import { isViewAs } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";

/** The three answers of one card, chosen and then sent. In a row on Today, and beside an opportunity. */
export function Choices({ card, token, picked, onDone, stacked = false }: { card: Card; token: string; picked: Answer | null; onDone: () => void; /** One under another, for a narrow panel. */ stacked?: boolean }) {
  const { pending, write } = useOrbitWrite();
  const [choice, setChoice] = useState<Answer | null>(picked ?? card.answer?.value ?? null);
  const [reason, setReason] = useState(card.answer?.reason ?? "");
  const [tell, setTell] = useState(card.tell?.on ?? true);
  const [outside, setOutside] = useState(card.answer?.outside ?? false);
  // A day that has come is behind them: the field starts empty.
  const chosenDay = card.plan && !card.plan.due ? (card.plan.back ?? "") : "";
  const [back, setBack] = useState(chosenDay);
  const offer = choice === "not_now" ? (card.plan?.offer ?? null) : null;
  const day = offer ? back : "";
  const badDay = Boolean(offer && day && (day < offer.min || day > offer.max));
  const marksOutside = card.canMarkOutside && choice === "not_for_me";
  const withReason = choice === "not_now" || choice === "not_for_me";
  const unchanged = choice === card.answer?.value && (!card.tell || tell === card.tell.on) && (reason.trim() || null) === (card.answer?.reason ?? null) && (!marksOutside || outside === (card.answer?.outside ?? false)) && (choice !== "not_now" || day === chosenDay);

  const send = () => {
    if (!choice) return;
    write(
      () => answerCardAction({ token, opportunityId: card.id, answer: choice, reason: withReason ? reason.trim() || null : null, outside: marksOutside && outside, ...(card.tell ? { tell } : {}), ...(card.plan ? { bringBackOn: day || null } : {}) }),
      () => {
        onDone();
        const returns = day ? ` It comes back to Today on ${shortDate(day)}.` : "";
        return { message: card.shared ? `Sent: ${ANSWER_WORD[choice]}.${returns}` : card.tell && tell ? `Saved, and shared: ${ANSWER_WORD[choice]}.${returns}` : `Saved for you alone: ${ANSWER_WORD[choice]}.${returns}` };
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
            <button key={a} type="button" aria-pressed={on} onClick={() => setChoice(a)} className={cn(button, "w-full", on && "bg-orbit-raised ring-2 ring-orbit-ink")}>
              {on ? <span aria-hidden>✓</span> : null}
              {ANSWER_WORD[a]}
            </button>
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

      {card.goesTo ? <p className="mb-0 mt-4 text-[14px] leading-normal text-orbit-text">{card.goesTo}</p> : null}
      {card.tell ? (
        <div className="mt-3 flex justify-end">
          <button type="button" role="switch" aria-checked={tell} data-tell={tell ? "on" : "off"} onClick={() => setTell(!tell)} className="inline-flex min-h-[44px] items-center gap-3 text-right text-[14.5px] text-orbit-text hover:text-orbit-ink">
            {card.tell.label}
            <span aria-hidden="true" className={cn("relative h-[22px] w-[38px] flex-none rounded-full border", tell ? "border-orbit-blue bg-orbit-blue" : "border-orbit-muted")}>
              <span className={cn("absolute top-[3px] size-3.5 rounded-full", tell ? "right-[3px] bg-orbit-ground" : "left-[3px] bg-orbit-muted")} />
            </span>
          </button>
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        <button type="button" disabled={!choice || pending || unchanged || badDay} onClick={send} className={primary}>
          {pending ? "Saving…" : card.shared ? "Send my answer" : "Save my answer"}
        </button>
        {card.answer ? (
          <button type="button" onClick={onDone} className={quiet}>
            Keep my answer as it is
          </button>
        ) : null}
      </div>
    </div>
  );
}
