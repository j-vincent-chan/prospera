"use client";

/**
 * On a person's page: their personal link (plan PR 8). A strategist makes
 * one, copies it into their own message, and can withdraw it.
 *
 * Prospera sends nothing here. The address is shown once, in this session,
 * and is not kept: after the page is left it cannot be shown again, only
 * replaced.
 */
import Link from "next/link";
import { useState } from "react";
import { createInvestigatorLinkAction, withdrawInvestigatorLinkAction } from "@/app/actions/orbit-link-actions";
import { button, field, overline, quiet } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import type { PersonLink } from "@/lib/orbit/investigator/strategist";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

export function PersonLinkSection({ investigatorId, firstName, link }: { investigatorId: string; firstName: string; link: PersonLink }) {
  const { pending, write } = useOrbitWrite();
  const [made, setMade] = useState<{ url: string; until: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const make = () =>
    write(
      () => createInvestigatorLinkAction({ investigatorId }),
      (r) => {
        setMade({ url: `${window.location.origin}${r.path}`, until: new Date(r.expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) });
        setCopied(false);
        return { message: "The link is made. Copy it now: it is shown once." };
      },
    );
  const copy = async () => {
    if (!made) return;
    try {
      await navigator.clipboard.writeText(made.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section aria-labelledby="person-link-heading" className="mx-auto mt-10 w-full max-w-[1380px] border-t border-orbit-rule pt-6">
      <h2 id="person-link-heading" className={cn(overline, "text-orbit-muted")}>
        {firstName}’s own page
      </h2>
      {!link.available ? (
        <p className="max-w-[640px] pt-2 text-[14px] text-orbit-muted">Personal links are not set up yet. They need a database change that has not been applied (investigator_links).</p>
      ) : (
        <div className="max-w-[760px]">
          <p className="flex flex-wrap items-center gap-2 pt-2 text-[15px] leading-relaxed text-orbit-text">
            <span>
              A personal link opens {firstName}’s own page, with no sign-in. Prospera sends nothing: copy the link into your own message. Anyone who has the link can open the page, answer and write as {firstName}, and it works for {link.days} days.
            </span>
            <HelpMark about="What they can do there">
              They can answer what this office sent them, and see what Prospera found for them. They can also write to this office there, and what they write is marked as coming from a personal link.
            </HelpMark>
          </p>

          {made ? (
            <div className="mt-3 border-l-2 border-orbit-line pl-4">
              <label htmlFor="person-link-url" className="mb-1.5 block text-[14px] text-orbit-text">
                The link, shown once. It works until {made.until}. Prospera keeps no copy of it.
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input id="person-link-url" readOnly value={made.url} onFocus={(e) => e.currentTarget.select()} className={cn(field, "min-w-0 flex-[1_1_320px] font-orbit-mono text-[16px]")} />
                <button type="button" onClick={copy} className={button}>
                  {copied ? "Copied" : "Copy the link"}
                </button>
              </div>
            </div>
          ) : null}

          {link.links.length ? (
            <ul className="m-0 mt-3 list-none p-0">
              {link.links.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-x-4 border-t border-orbit-rule py-2 text-[14.5px] text-orbit-text">
                  <span>
                    A link made {l.made}
                    {l.by ? ` by ${l.by}` : ""}. It works until {l.until}.
                  </span>
                  <button type="button" disabled={pending} onClick={() => write(() => withdrawInvestigatorLinkAction({ linkId: l.id }), () => ({ message: "The link is withdrawn. It no longer opens anything." }))} className={quiet}>
                    Withdraw
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="pt-2 text-[14px] text-orbit-muted">No working link.</p>
          )}

          <button type="button" disabled={pending} onClick={make} className={cn(button, "mt-3")}>
            {link.links.length || made ? "Make another link" : "Make a personal link"}
          </button>

          {link.answers.length ? (
            <div className="mt-5">
              <h3 className="text-[15px] font-semibold text-orbit-ink">Answered from their own page</h3>
              <ul className="m-0 mt-1 list-none p-0">
                {link.answers.map((i) => (
                  <li key={i.href} data-answered={i.word} className="border-t border-orbit-rule py-2 text-[14.5px] text-orbit-text">
                    <Link href={i.href} className="inline-flex min-h-[44px] items-center font-semibold text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4">
                      {i.title}
                    </Link>
                    <span className="block text-orbit-muted">{i.word} · {i.on}. Nobody had written to them about it.</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {link.bookmarks.length ? (
            <div className="mt-5" data-bookmarks>
              <h3 className="text-[15px] font-semibold text-orbit-ink">Bookmarked to pursue, from their own page</h3>
              <ul className="m-0 mt-1 list-none p-0">
                {link.bookmarks.map((i) => (
                  <li key={i.href} className="border-t border-orbit-rule py-2 text-[14.5px] text-orbit-text">
                    <Link href={i.href} className="inline-flex min-h-[44px] items-center font-semibold text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4">
                      {i.title}
                    </Link>
                    <span className="block text-orbit-muted">Bookmarked {i.on}. Their page tells them the office can see this.</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {link.directions.length ? (
            <div className="mt-5">
              <h3 className="text-[15px] font-semibold text-orbit-ink">Where they say they are headed</h3>
              <p className="mt-0.5 flex items-center gap-2 text-[13.5px] text-orbit-muted">
                In their own words, and only what they chose to share.
                <HelpMark about="Whether matching reads them">Matching does not read these.</HelpMark>
              </p>
              <ul className="m-0 mt-1 list-none p-0">
                {link.directions.map((d) => (
                  <li key={`${d.body}-${d.on}`} className="border-t border-orbit-rule py-2 text-[14.5px] text-orbit-text">
                    <span className="font-semibold text-orbit-ink">{d.body}</span>
                    <span className="block text-orbit-muted">Shared {d.on}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
