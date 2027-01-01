"use client";

/** How often the brief comes, chosen by the investigator (plan PR 9; shown under My research since PR 10). */
import { useState } from "react";
import { setBriefCadenceAction } from "@/app/actions/orbit-investigator-actions";
import { sectionTitle } from "@/components/orbit/investigator/page-parts";
import { button } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { CADENCES, CADENCE_WORD, type Cadence } from "@/lib/orbit/brief/model";
import { isViewAs } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

export function BriefCadence({ token, cadence, office, title = sectionTitle }: { token: string; cadence: Cadence; office: string; title?: string }) {
  const { pending, write } = useOrbitWrite();
  const [saved, setSaved] = useState<Cadence>(cadence);
  const [choice, setChoice] = useState<Cadence>(cadence);
  if (isViewAs(token)) {
    return (
      <section aria-labelledby="brief-heading" className="max-w-[760px]">
        <h2 id="brief-heading" className={title}>
          How often the brief comes
        </h2>
        <p className="mb-0 mt-2 text-[15px] leading-normal text-orbit-text">Set to: {CADENCE_WORD[cadence].toLowerCase()}. Only they can change it.</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="brief-heading" className="max-w-[760px]">
      <h2 id="brief-heading" className={title}>
        How often the brief comes
      </h2>
      <p className="mb-0 mt-2 flex items-center gap-2 text-[15px] leading-normal text-orbit-text">
        The brief is one email from {office} with up to three opportunities. How often would you like it?
        <HelpMark about="When the first one comes">It is sent only after someone there has looked at your first one.</HelpMark>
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
