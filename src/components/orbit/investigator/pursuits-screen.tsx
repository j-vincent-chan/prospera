import Link from "next/link";
import { pageTitle, sectionTitle } from "@/components/orbit/investigator/investigator-nav";
import { overline, quiet } from "@/components/orbit/opportunity/styles";
import type { PursuitsPage } from "@/lib/orbit/investigator/pursuits";
import { investigatorPath, isViewAs } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";

/**
 * Pursuits (spec section 11, reference 13): what they said yes to, where it
 * stands, what was said, and what they put off. It reads only. An answer is
 * changed on its own card, under For you.
 */
export function PursuitsScreen({ token, page }: { token: string; page: PursuitsPage }) {
  const looking = isViewAs(token);
  const cardHref = (id: string) => `${investigatorPath(token)}?o=${id}`;
  return (
    <div>
      <p className={cn(overline, "m-0 tracking-[0.07em] text-orbit-blue")}>Pursuits</p>
      <h1 className={cn(pageTitle, "mt-2")}>What you said yes to.</h1>

      {page.empty ? <p className="mb-0 mt-6 max-w-[640px] text-[17px] leading-relaxed text-orbit-text">{page.empty}</p> : null}

      {page.yes.length ? (
        <ul className="m-0 mt-6 list-none border-t border-orbit-rule p-0">
          {page.yes.map((p) => (
            <li key={p.id} className="grid gap-x-10 gap-y-4 border-b border-orbit-rule py-5 min-[900px]:grid-cols-2">
              <div>
                <h2 className={sectionTitle}>{p.title}</h2>
                <p className="mb-0 mt-3 text-[16px] leading-normal text-orbit-ink">{p.next}</p>
                {p.meta ? <p className="mb-0 mt-2 text-[14px] text-orbit-muted">{p.meta}</p> : null}
              </div>
              <div>
                <ol aria-label="What was said" className="m-0 flex list-none flex-col gap-2 p-0">
                  {p.thread.map((t, i) => (
                    <li key={i} className={cn("max-w-[560px] rounded-[8px] bg-orbit-raised px-4 py-3", t.mine && "self-end")}>
                      <span className="block text-[13px] text-orbit-muted">{[t.who, t.on].filter(Boolean).join(" · ")}</span>
                      <span className="block text-[15.5px] leading-normal text-orbit-ink">{t.text}</span>
                    </li>
                  ))}
                </ol>
                <p className="mb-0 mt-3 text-[14px] leading-normal text-orbit-text">{p.write}</p>
                {looking ? null : (
                  <Link href={cardHref(p.id)} prefetch={false} className={quiet}>
                  Change my answer<span className="sr-only">: {p.title}</span>
                </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : page.later.length ? (
        <p className="mb-0 mt-6 max-w-[640px] text-[16px] leading-relaxed text-orbit-text">You have not said yes to anything yet.</p>
      ) : null}

      {page.later.length ? (
        <section aria-labelledby="later-heading" className="mt-10">
          <h2 id="later-heading" className={sectionTitle}>
            Later
          </h2>
          <p className="mb-0 mt-1.5 text-[14.5px] text-orbit-text">What you answered “Not now”. Nothing here is followed up for you.</p>
          <ul className="m-0 mt-3 list-none border-t border-orbit-rule p-0">
            {page.later.map((l) => (
              <li key={l.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-orbit-rule py-3">
                <div className="min-w-0 flex-[1_1_320px]">
                  <p className="m-0 text-[16px] font-semibold leading-snug text-orbit-ink">{l.title}</p>
                  <p className="mb-0 mt-1 text-[14px] text-orbit-text">{l.said}</p>
                  {l.reason ? <p className="mb-0 mt-0.5 text-[14px] text-orbit-text">Your reason: “{l.reason}”</p> : null}
                  {l.meta ? <p className="mb-0 mt-0.5 text-[13.5px] text-orbit-muted">{l.meta}</p> : null}
                </div>
                {looking ? null : (
                  <Link href={cardHref(l.id)} prefetch={false} className={quiet}>
                  Change my answer<span className="sr-only">: {l.title}</span>
                </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
