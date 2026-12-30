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
import { BriefCadence } from "@/components/orbit/investigator/brief-cadence";
import { pageTitle, sectionTitle } from "@/components/orbit/investigator/investigator-nav";
import { DirectionsPart, LearnedPart } from "@/components/orbit/investigator/research-parts";
import { WaitingPapers } from "@/components/orbit/investigator/waiting-papers";
import { button, overline } from "@/components/orbit/opportunity/styles";
import { RingCanvas } from "@/components/orbit/people/ring-canvas";
import { TONE_FILL } from "@/components/orbit/people/ring-mini";
import type { ResearchPage } from "@/lib/orbit/investigator/research";
import { investigatorPath, isViewAs } from "@/lib/orbit/links/paths";
import { RING_CAPTION, THEME_SOURCE } from "@/lib/orbit/ring";
import { cn } from "@/lib/utils/cn";

const THEMES_ID = "my-ring-themes";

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

/** `record` is true where "Your record" is a page here (`record/on.ts`); the line about a wrong record then links to it. */
export function ResearchScreen({ token, page, record = false }: { token: string; page: ResearchPage; record?: boolean }) {
  const router = useRouter();
  const after = () => router.refresh();
  const looking = isViewAs(token);
  return (
    <div>
      <Record page={page} recordHref={record ? investigatorPath(token, "record") : null} />
      {looking ? null : <WaitingPapers token={token} list={page.waiting} office={page.office} />}
      <DirectionsPart token={token} page={page} after={after} />

      {looking ? null : (
        <>
          <LearnedPart token={token} page={page} after={after} />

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
