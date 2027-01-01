"use client";

/**
 * Two parts of Overview that are the person's own to answer or write
 * (owner's design, 2026-12-30): the paper only they can settle, and what
 * they want to explore next. Each says who sees the result before anything
 * is pressed. They save through the same actions as the lists these parts
 * came from (`WaitingPapers`, `DirectionsPart`), so nothing new is stored.
 */
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { addDirectionAction, answerWaitingPaperAction, removeDirectionAction, shareDirectionAction, undoWaitingPaperAction } from "@/app/actions/orbit-investigator-actions";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { DIRECTION_MAX } from "@/lib/orbit/investigator/direction-limits";
import type { ResearchPage } from "@/lib/orbit/investigator/research";
import type { WaitingAnswer, WaitingList } from "@/lib/orbit/investigator/waiting";
import { interestPath, investigatorPath, isViewAs } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/** Overview's own controls: a filled pill for the one thing to do, an outlined pill beside it, and an underlined link. */
export const pillMain =
  "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-orbit-ink px-[22px] text-center text-[15px] font-semibold leading-[1.3] text-orbit-ground hover:bg-white hover:text-orbit-ground disabled:cursor-not-allowed disabled:opacity-40 aria-pressed:bg-orbit-ground aria-pressed:text-orbit-ink aria-pressed:shadow-[inset_0_0_0_1.5px_rgb(var(--orbit-ink))]";
export const pillQuiet = "inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-orbit-line px-4 text-center text-[14px] leading-[1.3] text-orbit-ink motion-safe:transition-colors hover:border-orbit-ink hover:text-orbit-ink disabled:cursor-not-allowed disabled:opacity-40";
export const textLink = "inline-flex min-h-[44px] items-center text-left text-[15px] text-orbit-ink underline decoration-orbit-muted/70 underline-offset-4 hover:text-orbit-ink hover:decoration-orbit-ink disabled:cursor-not-allowed disabled:opacity-40";
export const eyebrow = "m-0 text-[12px] font-semibold uppercase tracking-[0.09em] text-orbit-muted";
export const head = "m-0 mt-2 text-balance font-orbit-serif text-[27px] font-normal leading-[1.2] tracking-[-0.01em] text-orbit-ink";
export const para = "mb-0 mt-2.5 max-w-[560px] text-pretty text-[15px] leading-[1.5] text-orbit-text";
export const fine = "m-0 text-[13px] leading-[1.45] text-orbit-muted";
/** The count under an interest, where it opens what it counts. */
export const interestLink = "inline-flex min-h-[28px] items-center self-start underline decoration-orbit-muted/70 underline-offset-4 hover:text-orbit-ink hover:decoration-orbit-ink max-[900px]:min-h-[44px]";
const field = "min-h-[44px] w-full rounded-[8px] border border-orbit-line bg-orbit-panel/60 px-3 py-2 text-[16px] text-orbit-ink placeholder:text-orbit-muted";

/** "Only you can answer": the first paper that carries their name and that nothing else confirms. */
export function OverviewQuestion({ token, list, office, looking, fix }: { token: string; list: WaitingList; office: string; /** Someone else is looking: what waits for the person is theirs, and is not read. */ looking: boolean; /** Papers can be corrected under Research. */ fix: boolean }) {
  const { pending, write } = useOrbitWrite();
  const [answered, setAnswered] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = list.rows[0] ?? null;
  const more = list.rows.length - 1 + list.more;

  const undo = (id: string, answer: WaitingAnswer) => write(() => undoWaitingPaperAction({ token, id, answer }), () => ({ message: "Undone. The paper is waiting for your answer again." }));
  const say = (id: string, answer: WaitingAnswer) =>
    write(
      () => answerWaitingPaperAction({ token, id, answer }),
      () => {
        setAnswered(true);
        // The buttons are about to go; the keyboard stays with the question.
        heading.current?.focus();
        return { message: answer === "mine" ? "Kept as yours." : "Kept as not yours.", undo: () => undo(id, answer) };
      },
    );

  return (
    <section aria-labelledby="waiting-heading" data-waiting={looking ? "hidden" : first ? "asking" : "none"} className="min-w-0">
      <p className={eyebrow}>Only you can answer</p>
      {looking ? (
        <>
          <h2 id="waiting-heading" className={head}>
            Their questions are not shown here.
          </h2>
          <p className={para}>A paper that waits for their own answer is theirs to settle, so this read-only view leaves it out.</p>
        </>
      ) : first ? (
        <>
          <h2 id="waiting-heading" ref={heading} tabIndex={-1} className={cn(head, "outline-none")}>
            Is this paper yours?
          </h2>
          <div className="mt-3.5 rounded-[12px] border border-dashed border-orbit-line px-4 py-3.5">
            <p className="m-0 font-orbit-serif text-[19px] leading-[1.3] text-orbit-ink">
              <a href={first.href} target="_blank" rel="noopener noreferrer" className="text-orbit-ink underline-offset-4 hover:text-orbit-ink hover:underline">
                {first.title}
                <span className="sr-only"> (PubMed, opens in a new tab)</span>
              </a>
            </p>
            {first.line || first.authors ? <p className="mb-0 mt-1.5 break-words text-[14px] text-orbit-text">{[first.line, first.authors].filter(Boolean).join(" · ")}</p> : null}
            <p className="mb-0 mt-1.5 flex items-center gap-2 text-[14px] text-orbit-text">
              <span>It is not counted until you answer.</span>
              <HelpMark about="Why we are asking">It carries your name, and nothing else confirms it is yours.</HelpMark>
            </p>
          </div>
          <div className="mt-3.5 flex flex-wrap gap-2.5">
            <button type="button" disabled={pending} data-fk="q-yes" onClick={() => say(first.id, "mine")} className={pillMain}>
              Yes, it is mine<span className="sr-only">: {first.title}</span>
            </button>
            <button type="button" disabled={pending} data-fk="q-no" onClick={() => say(first.id, "not_mine")} className={cn(pillQuiet, "text-[15px] font-semibold")}>
              No, not mine<span className="sr-only">: {first.title}</span>
            </button>
          </div>
          {more > 0 ? <p className={cn(fine, "mt-2.5")}>{`${more} more ${more === 1 ? "paper waits" : "papers wait"} after this one.`}</p> : null}
          <p className={cn(para, "mt-3.5 flex items-center gap-2 text-[14px]")}>
            <span>
              <strong className="font-semibold text-orbit-ink">Who sees your answer.</strong> You and {office}.
            </span>
            <HelpMark about="What it does not change">Atlas, where your record comes from, keeps its own record, and your answer does not change it.</HelpMark>
          </p>
          {fix ? (
            <Link href={investigatorPath(token, "research")} prefetch={false} data-fk="q-research" className={cn(textLink, "mt-1")}>
              All paper corrections are in Research&nbsp;<span aria-hidden="true">→</span>
            </Link>
          ) : null}
        </>
      ) : (
        <>
          <h2 id="waiting-heading" ref={heading} tabIndex={-1} className={cn(head, "outline-none")}>
            {answered ? "That is all of them. Thank you." : "Nothing is waiting for your answer."}
          </h2>
          <p className={para}>When a paper might be yours and the record cannot tell, the question appears here. Only you can settle it.</p>
        </>
      )}
    </section>
  );
}

const Lock = () => (
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2.2" y="5.4" width="7.6" height="5" rx="1" />
    <path d="M4 5.4V3.8a2 2 0 014 0v1.6" />
  </svg>
);
const People = () => (
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="4.3" cy="4.2" r="1.9" />
    <path d="M1 10.4c.3-2 1.6-3 3.3-3s3 1 3.3 3M8.2 2.5a1.9 1.9 0 010 3.5M9.4 7.6c1 .4 1.5 1.3 1.7 2.8" />
  </svg>
);

/** "What I want to explore next": theirs to write, private unless they share it, and never part of how their record is read. */
export function OverviewInterests({ token, page, after }: { token: string; page: Pick<ResearchPage, "directions" | "office">; after: () => void }) {
  const { pending, write } = useOrbitWrite();
  const [draft, setDraft] = useState("");
  const d = page.directions;
  const looking = isViewAs(token);

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    write(
      () => addDirectionAction({ token, body: draft, shared: false }),
      () => {
        setDraft("");
        after();
        return { message: "Added. Only you can see it." };
      },
    );
  };

  return (
    <section aria-labelledby="headed-heading" data-interests className="min-w-0">
      <p className={eyebrow}>Yours to write</p>
      <h2 id="headed-heading" className={head}>
        What I want to explore next
      </h2>
      <p className={cn(para, "flex items-center gap-2")}>
        <span>Private unless you share it. Sharing shows it to {page.office}.</span>
        <HelpMark about="What it changes">It never changes which opportunities Prospera connects to you.</HelpMark>
      </p>

      {!d.available ? (
        <p className="mb-0 mt-3 text-[15px] text-orbit-text">Interests cannot be kept yet. Nothing you type here would be saved, so there is nothing to fill in for now.</p>
      ) : (
        <>
          {d.rows.length ? (
            <ul className="m-0 mt-3.5 list-none border-t border-orbit-rule p-0">
              {d.rows.map((r) => (
                <li key={r.id} data-interest={r.shared ? "shared" : "private"} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-orbit-rule py-3">
                  <span className="flex min-w-0 flex-[999_1_240px] flex-col gap-0.5">
                    <span className="font-orbit-serif text-[18px] leading-[1.35] text-orbit-ink">{r.body}</span>
                    {/* Their own count opens the list it counts. Someone looking at their pages runs no search for them. */}
                    {r.open && r.openCount && !looking ? (
                      <Link href={interestPath(token, r.id)} prefetch={false} data-interest-open="" className={cn(fine, interestLink)}>
                        {r.open}
                        <span className="sr-only">: {r.body}</span>&nbsp;<span aria-hidden="true">→</span>
                      </Link>
                    ) : r.open ? (
                      <span className={fine}>{r.open}</span>
                    ) : null}
                  </span>
                  <span className={cn("inline-flex min-h-[26px] items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[12.5px]", r.shared ? "border-orbit-ink text-orbit-ink" : "border-orbit-line text-orbit-text")}>
                    {r.shared ? <People /> : <Lock />}
                    {r.shared ? `Shared with ${page.office}` : "Private, only you"}
                  </span>
                  {looking ? null : (
                    <>
                      <button type="button" disabled={pending} onClick={() => write(() => shareDirectionAction({ token, id: r.id, shared: !r.shared }), () => (after(), { message: r.shared ? "Private again. Only you can see it." : `Shared with ${page.office}.` }))} className={pillQuiet}>
                        {r.shared ? "Make private" : `Share with ${page.office}`}
                        <span className="sr-only">: {r.body}</span>
                      </button>
                      <button type="button" disabled={pending} onClick={() => write(() => removeDirectionAction({ token, id: r.id }), () => (after(), { message: "Removed." }))} className={cn(textLink, "text-[14px] text-orbit-text")}>
                        Remove<span className="sr-only">: {r.body}</span>
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mb-0 mt-3.5 border-t border-orbit-rule pt-3 text-[15px] text-orbit-text">{looking ? "Nothing is shared with the office." : "Nothing written yet. Whatever you add stays private until you share it."}</p>
          )}

          {looking ? (
            <p className="mb-0 mt-3.5 text-[14px] text-orbit-text">Private interests are never shown in this view. You see only what they chose to share.</p>
          ) : d.full ? (
            <p className="mb-0 mt-3.5 text-[14px] text-orbit-text">That is the most that can be kept. Remove one to add another.</p>
          ) : (
            <form onSubmit={add} className="mt-4 flex flex-wrap items-end gap-2.5">
              <label className="flex flex-[999_1_260px] flex-col gap-1.5 text-[14px] text-orbit-ink">
                Add a research interest
                <input id="direction-body" type="text" value={draft} maxLength={DIRECTION_MAX} onChange={(e) => setDraft(e.target.value)} autoComplete="off" placeholder="A method, a question, a kind of funding" className={field} />
              </label>
              <button type="submit" disabled={pending} className={pillMain}>
                Add privately
              </button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
