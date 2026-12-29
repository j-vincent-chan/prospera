"use client";

/**
 * My research (spec section 11, reference 14): what Prospera holds about
 * the person, where they say they are headed, what was learned from their
 * answers, and how often the brief comes.
 *
 * Each write says who can see the result before it is pressed. After one,
 * the page is read again from the server, so what is shown is what is kept.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { addDirectionAction, clearLearnedAction, removeDirectionAction, shareDirectionAction } from "@/app/actions/orbit-investigator-actions";
import { BriefCadence } from "@/components/orbit/investigator/brief-cadence";
import { pageTitle, sectionTitle } from "@/components/orbit/investigator/investigator-nav";
import { button, field, overline, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { RingCanvas } from "@/components/orbit/people/ring-canvas";
import { TONE_FILL } from "@/components/orbit/people/ring-mini";
import { DIRECTION_MAX } from "@/lib/orbit/investigator/direction-limits";
import type { ResearchPage } from "@/lib/orbit/investigator/research";
import { investigatorPath, isViewAs } from "@/lib/orbit/links/paths";
import { RING_CAPTION, THEME_SOURCE } from "@/lib/orbit/ring";
import { cn } from "@/lib/utils/cn";

const THEMES_ID = "my-ring-themes";
const rule = "border-t border-orbit-rule";

function Record({ page, recordHref }: { page: ResearchPage; recordHref: string | null }) {
  const { ring, label, words, lines, omissions } = page.ring;
  return (
    <div className="grid gap-x-12 gap-y-6 min-[1000px]:grid-cols-2">
      <div>
        <p className={cn(overline, "m-0 tracking-[0.07em] text-orbit-blue")}>My research</p>
        <h1 className={cn(pageTitle, "mt-2")}>What Prospera knows about you.</h1>
        {page.counts ? <p className="mb-0 mt-4 text-[15px] text-orbit-text">{page.counts}</p> : null}
        <p className="mb-0 mt-2 max-w-[560px] text-[14px] leading-normal text-orbit-muted">
          Papers are counted only where it has been checked that they are yours.{" "}
          {recordHref ? (
            <>
              If something here is wrong,{" "}
              <Link href={recordHref} prefetch={false} className="text-orbit-blue underline underline-offset-4">
                fix it in Your record
              </Link>
              .
            </>
          ) : (
            <>If something here is wrong, tell {page.office}.</>
          )}
        </p>
        {words.map((w) => (
          <p key={w} className="mb-0 mt-3 max-w-[560px] text-[15px] leading-relaxed text-orbit-text">
            {w}
          </p>
        ))}
        {ring.drawable ? (
          <section id={THEMES_ID} aria-labelledby={`${THEMES_ID}-heading`} className="mt-6 max-w-[560px]">
            <h2 id={`${THEMES_ID}-heading`} className={cn(overline, "m-0 text-orbit-muted")}>
              Themes, {THEME_SOURCE}
            </h2>
            <ul className="m-0 mt-2 list-none border-b border-orbit-rule p-0">
              {lines.map((p) => (
                <li key={p.name} className="flex items-baseline gap-3 border-t border-orbit-rule py-2 text-[14px]">
                  <span aria-hidden="true" className={cn("size-2 flex-none translate-y-[-1px] rounded-[2px]", TONE_FILL[p.tone] ?? TONE_FILL[4])} />
                  <span>
                    <b className="font-semibold text-orbit-ink">{p.name}</b>
                    <span className="block text-[13px] text-orbit-muted">{p.line}</span>
                  </span>
                </li>
              ))}
            </ul>
            {omissions.map((o) => (
              <p key={o} className="mb-0 mt-2 text-[13px] text-orbit-muted">
                {o}
              </p>
            ))}
          </section>
        ) : null}
      </div>
      {ring.drawable ? (
        <figure className="m-0 flex flex-col gap-3">
          <div className="mx-auto w-full max-w-[520px]">
            <RingCanvas ring={ring} label={label} describedBy={THEMES_ID} />
          </div>
          <figcaption className="mx-auto max-w-[460px] text-center text-[13px] text-orbit-muted">{RING_CAPTION}</figcaption>
        </figure>
      ) : null}
    </div>
  );
}

function Directions({ token, page, after }: { token: string; page: ResearchPage; after: () => void }) {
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
    <section aria-labelledby="headed-heading" className="mt-12">
      <h2 id="headed-heading" className={sectionTitle}>
        Where I’m headed
      </h2>
      <p className="mb-0 mt-1.5 max-w-[760px] text-[14.5px] leading-normal text-orbit-text">
        Your record looks back. This looks forward, in your own words. It never changes how your record is read, and Prospera does not match on it yet: it shows you what is open for each one when you come here.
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
                      {r.open ? ` · ${r.open}` : ""}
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
            <p className={cn(rule, "mb-0 mt-3 pt-3 text-[15px] text-orbit-text")}>{looking ? "No direction is shared with the office. Any they keep private are not shown here." : "Nothing yet."}</p>
          )}

          {looking ? null : d.full ? (
            <p className="mb-0 mt-3 text-[14px] text-orbit-text">That is the most that can be kept. Remove one to add another.</p>
          ) : (
            <form onSubmit={add} className="mt-4 max-w-[640px]">
              <label htmlFor="direction-body" className="mb-1.5 block text-[15px] text-orbit-ink">
                Add a direction
              </label>
              <input id="direction-body" type="text" value={body} maxLength={DIRECTION_MAX} onChange={(e) => setBody(e.target.value)} autoComplete="off" placeholder="A method, a question, a kind of funding" className={cn(field, "w-full")} />
              <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1">
                <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[14.5px] text-orbit-ink">
                  <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} className="size-[18px] accent-orbit-blue" />
                  Share it with {page.office}
                </label>
                <button type="submit" disabled={pending || !body.trim()} className={button}>
                  Add to Where I’m headed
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

/** `record` is true where "Your record" is a page here (`record/on.ts`); the line about a wrong record then links to it. */
export function ResearchScreen({ token, page, record = false }: { token: string; page: ResearchPage; record?: boolean }) {
  const router = useRouter();
  const { pending, write } = useOrbitWrite();
  const after = () => router.refresh();
  const looking = isViewAs(token);
  return (
    <div>
      <Record page={page} recordHref={record ? investigatorPath(token, "record") : null} />
      <Directions token={token} page={page} after={after} />

      {looking ? null : (
        <>
          <section aria-labelledby="learned-heading" className="mt-12">
            <h2 id="learned-heading" className={sectionTitle}>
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
            <p className="mb-0 mt-2 text-[13.5px] text-orbit-muted">Only you can see this. It changes the order of your own page and nothing else.</p>
          </section>

          <section aria-labelledby="else-heading" className="mt-12">
            <h2 id="else-heading" className={sectionTitle}>
              Looking for something else?
            </h2>
            <p className="mb-0 mt-1.5 text-[15px] text-orbit-text">Search everything that is open, including what was not matched to you.</p>
            <Link href={investigatorPath(token, "search")} prefetch={false} className={cn(button, "mt-3")}>
              {page.searchWord}
            </Link>
          </section>
        </>
      )}

      <div className="mt-12">
        <BriefCadence token={token} cadence={page.cadence} office={page.office} />
      </div>
    </div>
  );
}
