"use client";

import { useRef, useState } from "react";
import { answerWaitingPaperAction, undoWaitingPaperAction } from "@/app/actions/orbit-investigator-actions";
import { sectionTitle } from "@/components/orbit/investigator/page-parts";
import { button } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import type { WaitingAnswer, WaitingList } from "@/lib/orbit/investigator/waiting";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * "Is this yours?" on My research: papers under the person's name that
 * nothing else confirms. It is not there at all when nothing waits.
 *
 * `fromAtlas` is true where the record on the page is Atlas's, which an
 * answer here does not change. The page then says so.
 */
export function WaitingPapers({ token, list, office, fromAtlas = false, className = "mt-12", title = sectionTitle }: { token: string; list: WaitingList; office: string; fromAtlas?: boolean; className?: string; title?: string }) {
  const { pending, write } = useOrbitWrite();
  const [answered, setAnswered] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  if (!list.rows.length && !answered) return null;

  const undo = (id: string, answer: WaitingAnswer) => write(() => undoWaitingPaperAction({ token, id, answer }), () => ({ message: "Undone. The paper is waiting for your answer again." }));
  const say = (id: string, answer: WaitingAnswer) =>
    write(
      () => answerWaitingPaperAction({ token, id, answer }),
      () => {
        setAnswered(true);
        // The row with the button is about to go; the keyboard stays with the list.
        heading.current?.focus();
        return { message: answer === "mine" ? "Kept as yours." : "Kept as not yours.", undo: () => undo(id, answer) };
      },
    );

  return (
    <section aria-labelledby="waiting-heading" data-waiting className={className}>
      <h2 id="waiting-heading" ref={heading} tabIndex={-1} className={cn(title, "outline-none")}>
        Is this yours?
      </h2>
      {list.rows.length ? (
        <>
          <p className="mb-0 mt-1.5 flex max-w-[760px] items-center gap-2 text-[14.5px] leading-normal text-orbit-text">
            <span>They are not counted until you say. {office} can see your answer.</span>
            <HelpMark about="Why we are asking">
              These papers carry your name, and nothing else confirms they are yours.
              {fromAtlas ? " The record on this page is kept by Atlas, so your answer does not change it." : ""}
            </HelpMark>
          </p>
          <ul className="m-0 mt-3 list-none border-t border-orbit-rule p-0">
            {list.rows.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-orbit-rule py-4">
                <div className="min-w-0 flex-[1_1_320px]">
                  <a href={p.href} target="_blank" rel="noopener noreferrer" className="break-words text-[16px] font-semibold leading-snug text-orbit-ink underline-offset-4 hover:text-orbit-ink hover:underline">
                    {p.title}
                    <span className="sr-only"> (PubMed, opens in a new tab)</span>
                  </a>
                  {p.authors ? <p className="mb-0 mt-1 break-words text-[14px] text-orbit-text">{p.authors}</p> : null}
                  {p.line ? <p className="mb-0 mt-0.5 text-[13.5px] text-orbit-muted">{p.line}</p> : null}
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <button type="button" disabled={pending} onClick={() => say(p.id, "mine")} className={button}>
                    Mine<span className="sr-only">: {p.title}</span>
                  </button>
                  <button type="button" disabled={pending} onClick={() => say(p.id, "not_mine")} className={button}>
                    Not mine<span className="sr-only">: {p.title}</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {list.more ? <p className="mb-0 mt-2 text-[13.5px] text-orbit-muted">{list.more} more after {list.rows.length === 1 ? "this one" : "these"}.</p> : null}
        </>
      ) : (
        <p className="mb-0 mt-1.5 text-[15px] text-orbit-text">That is all of them. Thank you.</p>
      )}
    </section>
  );
}
