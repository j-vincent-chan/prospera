"use client";

import Link from "next/link";
import { useState } from "react";
import { pageTitle } from "@/components/orbit/investigator/page-parts";
import { button, field } from "@/components/orbit/opportunity/styles";
import type { ViewablePerson } from "@/lib/orbit/investigator/view-as";
import { investigatorPath, OWN_PAGES_HREF, viewAsToken } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/** Everyone whose pages can be looked at, with a box to find a name. What is typed stays in the browser. */
export function ViewAsList({ people, own }: { people: readonly ViewablePerson[] | null; /** The account is an investigator too, and has pages of its own. */ own: boolean }) {
  const [text, setText] = useState("");
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (people ?? []).filter((p) => words.every((w) => `${p.name} ${p.department ?? ""}`.toLowerCase().includes(w)));
  return (
    <div className="max-w-[860px]">
      <h1 className={pageTitle}>View as an investigator.</h1>
      <p className="mb-0 mt-4 flex max-w-[640px] items-center gap-2 text-[15.5px] leading-relaxed text-orbit-text">
        Choose someone to see the pages Prospera has for them.
        <HelpMark about="What you can do there">You can look and not answer, and what they keep private is not shown.</HelpMark>
      </p>
      {own ? (
        <Link href={OWN_PAGES_HREF} prefetch={false} className={cn(button, "mt-4")}>
          My own pages
        </Link>
      ) : null}
      {people === null ? (
        <p className="mb-0 mt-6 text-[15px] text-orbit-text">The list could not be read just now. Reload the page to try again.</p>
      ) : (
        <>
          <label htmlFor="view-as-find" className="mb-1.5 mt-6 block text-[15px] text-orbit-ink">
            Find by name or department
          </label>
          <input id="view-as-find" type="search" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" className={cn(field, "w-full max-w-[440px]")} />
          <p aria-live="polite" className="mb-0 mt-3 text-[13.5px] text-orbit-muted">
            {words.length ? `${shown.length} of ${people.length} people` : `${people.length} ${people.length === 1 ? "person" : "people"}`}
          </p>
          <ul className="m-0 mt-2 list-none border-t border-orbit-rule p-0">
            {shown.map((p) => (
              <li key={p.id} className="border-b border-orbit-rule">
                <Link href={investigatorPath(viewAsToken(p.id))} prefetch={false} className="flex min-h-[48px] flex-wrap items-baseline gap-x-4 py-3 text-orbit-ink hover:text-orbit-blue">
                  <span className="text-[16px] font-semibold">{p.name}</span>
                  {p.department ? <span className="text-[13.5px] text-orbit-muted">{p.department}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
