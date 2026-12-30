"use client";

import Link from "next/link";
import type { ComparePerson } from "@/app/actions/orbit-today-actions";
import { button, lines, overline, primary } from "@/components/orbit/opportunity/styles";
import { AskDiscard, hint, link, plainBox, warnBox } from "@/components/orbit/morning/parts";
import { PersonAvatar } from "@/components/orbit/person-avatar";
import { TierMark } from "@/components/orbit/tier-mark";
import type { MorningNotice } from "@/lib/orbit/morning/model";
import { EVIDENCE_PARAM } from "@/lib/orbit/paths";
import { TIER_LOOK, TIER_MEANS, type OrbitTier } from "@/lib/orbit/tiers";
import { cn } from "@/lib/utils/cn";

/** The people in range for one notice, once read. */
export type Review = { people: ComparePerson[] | null; error: string | null };

export type QuestionDraft = { text: string; /** What the field opened with. */ from: string; asking: boolean };

/** Offered as a start, never as something the record says. */
export const openingQuestion = (n: MorningNotice): string => (n.limited ? `Do you already know of a UCSF team preparing a proposal for ${n.title}?` : `Is ${n.title} something you would consider, and what would you need to know first?`);

/** A close fit reads its own way; the rest of the scale is only shown where someone is on it. */
const COLUMNS: readonly OrbitTier[] = ["close_fit", "worth_checking", "possible_lead", "not_assessed"];

type Props = {
  notice: MorningNotice;
  review: Review;
  evidence: ReadonlySet<string>;
  questions: Readonly<Record<string, QuestionDraft>>;
  /** The question whose Save is the page's one primary button. */
  main: string | null;
  pending: boolean;
  keyOf: (personId: string) => string;
  onEvidence: (key: string) => void;
  onQuestion: (key: string, next: QuestionDraft | null) => void;
  onSaveQuestion: (person: ComparePerson) => void;
  onWrite: (person: ComparePerson) => void;
};

/**
 * Who might fit, from what is on record. It says what supports the fit, what
 * is unsettled, and nothing about interest. Writing to someone is a separate
 * step that a saved question opens, and it is held while the campus program
 * has not said yes.
 */
export function MorningReview({ notice: n, review, evidence, questions, main, pending, keyOf, onEvidence, onQuestion, onSaveQuestion, onWrite }: Props) {
  const { hold, flags, allowed } = n.review;
  const people = review.people ?? [];
  const shown = COLUMNS.filter((t) => people.some((p) => p.tier === t));

  const person = (p: ComparePerson) => {
    const key = keyOf(p.id);
    const saved = n.actions.find((a) => a.question?.investigatorId === p.id) ?? null;
    const draft = questions[key];
    const open = evidence.has(key);
    const settled = p.eligibility?.settled ? p.eligibility.text : p.eligibility ? "not settled" : "nothing on file";
    return (
      <li key={p.id} data-person={p.id} className="flex flex-col gap-1.5 border-t border-orbit-rule py-4">
        <div className="flex items-start gap-3">
          <PersonAvatar name={p.name} photo={p.photo} size={36} className="mt-0.5" />
          <p className="min-w-0">
            <span className="block font-orbit-serif text-[21px] leading-[1.2] text-orbit-ink">{p.name}</span>
            <span className="block text-[13px] text-orbit-muted">{[p.role, p.stateWord].filter(Boolean).join(" · ")}</span>
          </p>
        </div>
        {p.tierNote ? <p className="text-[13px] text-orbit-muted">{p.tierNote}</p> : null}
        <p className="text-[15px] text-orbit-text">{p.why}</p>
        {p.check.length ? (
          <ul className="flex flex-col gap-1 text-[15px] text-orbit-muted">
            {p.check.map((c) => (
              <li key={c}>
                <span className="font-semibold text-orbit-amber">Still uncertain.</span> {c}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="text-[13px] text-orbit-muted">Eligibility: {settled}</p>

        {saved && !draft ? (
          <div className="mt-2 border-l-2 border-orbit-line pl-3">
            <p className={cn(overline, "text-orbit-mint")}>Private question, saved for you</p>
            <p className="mt-1 whitespace-pre-wrap text-[15px] text-orbit-ink">{saved.question!.text}</p>
            {saved.stale ? <p className="mt-2 text-[14px] text-orbit-amber">{saved.stale}</p> : null}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-x-5">
          <button type="button" className={link} aria-expanded={open} onClick={() => onEvidence(key)}>
            {open ? "Hide evidence" : "See evidence"}
            <span className="sr-only"> for {p.name}</span>
          </button>
          {allowed && !draft ? (
            <button type="button" className={link} data-k={`question:${key}`} onClick={() => onQuestion(key, { text: saved?.question!.text ?? openingQuestion(n), from: saved?.question!.text ?? openingQuestion(n), asking: false })}>
              {saved ? "Edit private question" : "Draft a private question"}
              <span className="sr-only"> for {p.name}</span>
            </button>
          ) : null}
          {allowed && saved && !draft && p.canAsk ? (
            <button type="button" className={link} onClick={() => onWrite(p)}>
              Write a message to {p.firstName}
            </button>
          ) : null}
        </div>

        {open ? (
          <div className="animate-orbit-in rounded-[8px] bg-orbit-raised p-4 text-[15px] text-orbit-text">
            <p className="font-orbit-serif text-[19px] leading-[1.3] text-orbit-ink">
              Is {p.name} a fit for {n.title}?
            </p>
            <p className="mt-2">
              <strong className="font-semibold text-orbit-ink">{TIER_LOOK[p.tier].word}.</strong> {TIER_MEANS[p.tier]}
            </p>
            <p className="mt-2">
              <strong className="font-semibold text-orbit-ink">What supports it.</strong> {p.why}
            </p>
            <p className="mt-2">
              <strong className="font-semibold text-orbit-ink">What is still uncertain.</strong> {p.check.length ? p.check.join(" ") : "The assessment names nothing."}
            </p>
            <p className="mt-2">
              <strong className="font-semibold text-orbit-ink">Eligibility.</strong> {p.eligibility ? p.eligibility.text.replace(/\.$/, "") : "Nothing on file"}
              {p.eligibility && !p.eligibility.settled ? ", so it is not settled" : ""}. Fit alone does not establish interest, availability or an active proposal.
            </p>
            <p className="mt-2 text-[13px] text-orbit-muted">
              Last funded: {p.lastFunded}.{" "}
              <Link href={`${n.href}${n.href.includes("?") ? "&" : "?"}${EVIDENCE_PARAM}=${p.id}`} className="font-[580] text-orbit-blue underline underline-offset-4 hover:text-orbit-blue">
                Read the records behind this
              </Link>
            </p>
          </div>
        ) : null}

        {draft ? (
          <div
            data-question={key}
            className="mt-1 animate-orbit-in rounded-[8px] border border-orbit-line bg-orbit-panel p-4"
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              onQuestion(key, draft.asking ? { ...draft, asking: false } : draft.text !== draft.from ? { ...draft, asking: true } : null);
            }}
          >
            <label>
              <span className="mb-1.5 block text-[14px] font-semibold text-orbit-ink">Private question for {p.name}</span>
              <textarea className={lines} maxLength={2000} value={draft.text} onChange={(e) => onQuestion(key, { ...draft, text: e.target.value, asking: false })} />
            </label>
            <p className={hint}>Saved as one of your own actions for this person and notice. {p.name} does not see it.</p>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              {draft.asking ? (
                <AskDiscard what="Discard the unsaved question?" main={main === key} onKeep={() => onQuestion(key, { ...draft, asking: false })} onDiscard={() => onQuestion(key, null)} />
              ) : (
                <>
                  <button type="button" className={cn(main === key ? primary : button, "max-[480px]:w-full")} data-primary={main === key || undefined} disabled={pending || !draft.text.trim()} onClick={() => onSaveQuestion(p)}>
                    Save private question
                  </button>
                  <button type="button" className={link} onClick={() => onQuestion(key, draft.text !== draft.from ? { ...draft, asking: true } : null)}>
                    Cancel
                  </button>
                </>
              )}
            </div>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <section data-review={n.id} aria-label={`Matches for ${n.title}`} aria-busy={!review.people && !review.error} className="col-span-full min-w-0 scroll-mt-3 animate-orbit-in rounded-[12px] border border-orbit-line bg-orbit-panel p-5 max-[680px]:p-4">
      <h4 className="font-orbit-serif text-[24px] leading-[1.2] text-orbit-ink">{n.limited ? "Who might help an existing team?" : "Who might be a fit?"}</h4>
      <p className="mt-1.5 max-w-[68ch] text-[15px] text-orbit-muted">
        {n.limited && allowed ? `The program says UCSF teams can apply. Internal deadline: ${n.dates.internal!.word.toLowerCase().startsWith("n") ? n.dates.internal!.word.toLowerCase() : n.dates.internal!.word}. Check for an existing proposal first. ` : ""}
        These matches show scientific fit only. {n.limited ? "Team membership, interest" : "Interest, availability"} and eligibility still need confirmation.
      </p>
      {hold ? (
        <p className={cn(plainBox, "mt-3 max-w-[68ch]")}>
          <strong className="font-semibold text-orbit-ink">Outreach on hold.</strong> {hold} You can read the matches, and nothing more for now.
        </p>
      ) : null}
      {flags.map((f) => (
        <p key={f} className={cn(warnBox, "mt-3 max-w-[68ch]")}>
          {f}
        </p>
      ))}
      {review.error ? (
        <p role="alert" className={cn(warnBox, "mt-3")}>
          {review.error}
        </p>
      ) : !review.people ? (
        <p className="mt-4 text-[14px] text-orbit-muted">Reading the people in range…</p>
      ) : !people.length ? (
        <p className="mt-4 text-[14px] text-orbit-muted">Nobody is in range for this notice now.</p>
      ) : (
        <div className={cn("mt-4 grid gap-x-8 gap-y-5", shown.length > 1 && "min-[901px]:grid-cols-2")}>
          {shown.map((t) => (
            <section key={t} aria-label={TIER_LOOK[t].word} className="min-w-0">
              <p className="pb-2.5">
                <TierMark tier={t} count={people.filter((p) => p.tier === t).length} explain={false} />
              </p>
              <ul className="border-b border-orbit-rule">{people.filter((p) => p.tier === t).map(person)}</ul>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
