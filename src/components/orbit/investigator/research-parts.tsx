"use client";

/**
 * Two parts of My research:
 * where the person says they are headed, and what was learned from their
 * answers. Each write says who can see the result before it is pressed.
 */
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { addDirectionAction, clearLearnedAction, removeDirectionAction, shareDirectionAction } from "@/app/actions/orbit-investigator-actions";
import { sectionTitle } from "@/components/orbit/investigator/page-parts";
import { button, field, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { DIRECTION_MAX } from "@/lib/orbit/investigator/direction-limits";
import type { ResearchPage } from "@/lib/orbit/investigator/research";
import { interestPath, isViewAs } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

const rule = "border-t border-orbit-rule";

/** "Where I'm headed": the person's directions, who can see each, and a form to add one. */
export function DirectionsPart({ token, page, after, className = "mt-12", title = sectionTitle, heading = "What I want to explore next" }: { token: string; page: Pick<ResearchPage, "directions" | "office">; after: () => void; className?: string; title?: string; /** The section's name on the page. */ heading?: string }) {
  const { pending, write } = useOrbitWrite();
  const [body, setBody] = useState("");
  const [shared, setShared] = useState(false);
  const d = page.directions;
  const looking = isViewAs(token);

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    write(
      () => addDirectionAction({ token, body, shared }),
      () => {
        setBody("");
        setShared(false);
        after();
        return { message: shared ? `Added, and shared with ${page.office}.` : "Added. Only you can see it." };
      },
    );
  };

  return (
    <section aria-labelledby="headed-heading" className={className}>
      <h2 id="headed-heading" className={title}>
        {heading}
      </h2>
      <p className="mb-0 mt-1.5 flex max-w-[760px] items-center gap-2 text-[14.5px] leading-normal text-orbit-text">
        Your record looks back. This looks forward, in your own words.
        <HelpMark about="What it changes">It never changes how your record is read, and Prospera does not match on it yet: it shows you what is open for each one when you come here.</HelpMark>
      </p>

      {!d.available ? (
        <p className="mb-0 mt-3 text-[15px] text-orbit-text">Directions cannot be kept yet. Nothing you type here would be saved, so there is nothing to fill in for now.</p>
      ) : (
        <>
          {d.rows.length ? (
            <ul className={cn(rule, "m-0 mt-3 list-none p-0")}>
              {d.rows.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-orbit-rule py-3">
                  <div className="min-w-0 flex-[1_1_300px]">
                    <p className="m-0 text-[16px] font-semibold leading-snug text-orbit-ink">{r.body}</p>
                    <p className="mb-0 mt-0.5 text-[13.5px] text-orbit-muted">
                      {r.shared ? `${page.office} can see this` : "Only you can see this"}
                      {r.open ? " · " : ""}
                      {r.open && r.openCount && !looking ? (
                        <Link href={interestPath(token, r.id)} prefetch={false} data-interest-open="" className="underline decoration-orbit-muted/70 underline-offset-4 hover:text-orbit-ink hover:decoration-orbit-ink">
                          {r.open}
                          <span className="sr-only">: {r.body}</span>&nbsp;<span aria-hidden="true">→</span>
                        </Link>
                      ) : (
                        r.open
                      )}
                    </p>
                  </div>
                  {looking ? null : <div className="flex flex-wrap items-center gap-x-3">
                    <button type="button" disabled={pending} onClick={() => write(() => shareDirectionAction({ token, id: r.id, shared: !r.shared }), () => (after(), { message: r.shared ? "Private again. Only you can see it." : `Shared with ${page.office}.` }))} className={quiet}>
                      {r.shared ? "Make private" : `Share with ${page.office}`}
                      <span className="sr-only">: {r.body}</span>
                    </button>
                    <button type="button" disabled={pending} onClick={() => write(() => removeDirectionAction({ token, id: r.id }), () => (after(), { message: "Removed." }))} className={quiet}>
                      Remove<span className="sr-only">: {r.body}</span>
                    </button>
                  </div>}
                </li>
              ))}
            </ul>
          ) : (
            <p className={cn(rule, "mb-0 mt-3 pt-3 text-[15px] text-orbit-text")}>{looking ? "Nothing is shared with the office. Anything they keep private is not shown here." : "Nothing yet."}</p>
          )}

          {looking ? null : d.full ? (
            <p className="mb-0 mt-3 text-[14px] text-orbit-text">That is the most that can be kept. Remove one to add another.</p>
          ) : (
            <form onSubmit={add} className="mt-4 max-w-[640px]">
              <label htmlFor="direction-body" className="mb-1.5 block text-[15px] text-orbit-ink">
                Add an interest
              </label>
              <input id="direction-body" type="text" value={body} maxLength={DIRECTION_MAX} onChange={(e) => setBody(e.target.value)} autoComplete="off" placeholder="A method, a question, a kind of funding" className={cn(field, "w-full")} />
              <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1">
                <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[14.5px] text-orbit-ink">
                  <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} className="size-[18px] accent-orbit-blue" />
                  Share it with {page.office}
                </label>
                <button type="submit" disabled={pending || !body.trim()} className={button}>
                  {shared ? "Add and share" : "Add privately"}
                </button>
              </div>
              <p className="mb-0 mt-1 text-[13.5px] text-orbit-muted">Private unless you choose to share it.</p>
            </form>
          )}
        </>
      )}
    </section>
  );
}

/** What was learned from "outside my work", each of which can be cleared. */
export function LearnedPart({ token, page, after, className = "mt-12", title = sectionTitle }: { token: string; page: Pick<ResearchPage, "learned">; after: () => void; className?: string; title?: string }) {
  const { pending, write } = useOrbitWrite();
  return (
    <section aria-labelledby="learned-heading" className={className}>
      <h2 id="learned-heading" className={title}>
        What Prospera learned from your answers
      </h2>
      {page.learned.length ? (
        <ul className={cn(rule, "m-0 mt-3 list-none p-0")}>
          {page.learned.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-orbit-rule py-3">
              <p className="m-0 min-w-0 flex-[1_1_320px] text-[15px] leading-normal text-orbit-text">{l.text}</p>
              <button type="button" disabled={pending} onClick={() => write(() => clearLearnedAction({ token, opportunityId: l.id }), () => (after(), { message: "Cleared. Your page is back in its usual order." }))} className={button}>
                Clear
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className={cn(rule, "mb-0 mt-3 max-w-[760px] pt-3 text-[15px] leading-normal text-orbit-text")}>Nothing yet. If you say something is outside your work, others that rest on the same records of yours come later, and you can clear that here.</p>
      )}
      <p className="mb-0 mt-2 flex items-center gap-2 text-[13.5px] text-orbit-muted">
        Only you can see this.
        <HelpMark about="What it changes">It changes the order of your own page and nothing else.</HelpMark>
      </p>
    </section>
  );
}
