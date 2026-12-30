"use client";

import Link from "next/link";
import { useState } from "react";
import { action, label, PersonName, small, subhead } from "@/components/orbit/insights/briefing-body";
import { FieldMarkIcon, PictureOfField } from "@/components/orbit/insights/field-picture";
import type { FieldDetail } from "@/lib/orbit/insights/briefing";
import { FIT_MARK_WORD, REACH_MARK_WORD } from "@/lib/orbit/insights/field";
import { FIELD_ROWS_SHOWN } from "@/lib/orbit/insights/rules";
import { cn } from "@/lib/utils/cn";

/** One field in full, in the Field and inside a finding alike: its picture, everyone in it, and every open notice with why it is there. */
export function FieldLists({ detail: d, first = FIELD_ROWS_SHOWN }: { detail: FieldDetail; first?: number }) {
  const [shown, setShown] = useState(first);
  return (
    <div className="grid gap-x-9 gap-y-7 min-[1000px]:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-6">
        <PictureOfField picture={d.picture} large className="max-w-[340px] max-[720px]:hidden" />
        <section>
          <h3 className={subhead}>People, by name</h3>
          {d.people.length ? (
            <ul className="mt-2 border-t border-orbit-line">
              {d.people.map((p) => (
                <li key={p.id} className="border-b border-orbit-rule pb-2">
                  <PersonName href={p.href}>{p.name}</PersonName>
                  <p className={cn(small, "pt-1")}>{p.role}</p>
                  <p className="text-[13.5px] leading-[1.45] text-orbit-text">{p.why}</p>
                  <p className={cn(small, "flex items-start gap-1.5 pt-0.5")}>
                    <FieldMarkIcon person={p.mark} />
                    {REACH_MARK_WORD[p.mark]}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="pt-1 text-[14.5px] text-orbit-text">Nobody in view is placed here.</p>
          )}
        </section>
      </div>
      <div className="flex min-w-0 flex-col gap-6">
        <section>
          <h3 className={subhead}>Open notices, soonest first</h3>
          {d.notices.length ? (
            <ul className="mt-2 border-t border-orbit-line">
              {d.notices.slice(0, shown).map((n) => (
                <li key={n.id} className="grid gap-x-6 gap-y-1 border-b border-orbit-rule py-2 min-[721px]:grid-cols-[minmax(0,1fr)_190px]">
                  <div className="min-w-0">
                    <Link href={n.href} className="-mb-2.5 -mt-1 inline-flex min-h-[44px] items-center py-2.5 text-[14.5px] leading-[1.4] text-orbit-ink underline decoration-orbit-line underline-offset-4 hover:text-orbit-ink">
                      {n.title}
                    </Link>
                    <p className="pt-0.5 text-[13.5px] text-orbit-muted">{n.facts}</p>
                    {n.why ? <p className="break-words text-[13.5px] leading-[1.45] text-orbit-text">{n.why}</p> : null}
                  </div>
                  <div className="flex flex-col gap-1 pb-1 min-[721px]:pt-2.5">
                    <p className={cn(label, "text-orbit-text")}>{n.date}</p>
                    <p className={cn(small, "flex items-start gap-1.5")}>
                      <FieldMarkIcon notice={n.fit} asked={n.asked === true} />
                      <span>
                        {FIT_MARK_WORD[n.fit]}
                        {n.asked ? ". Someone has been asked or shortlisted" : null}
                      </span>
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="pt-1 text-[14.5px] text-orbit-text">No open notice in the catalog is about it.</p>
          )}
          {d.notices.length > shown ? (
            <button type="button" onClick={() => setShown((n) => n + FIELD_ROWS_SHOWN)} className={action}>
              Show more, {d.notices.length - shown} left
            </button>
          ) : null}
          {d.left.length ? <p className={cn(small, "pt-2.5")}>{d.left.join(" ")}</p> : null}
        </section>
        <details>
          <summary className={cn(action, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>How this field is defined</summary>
          <p className="max-w-[780px] pt-1 text-[14px] leading-[1.5] text-orbit-text">{d.defined}</p>
        </details>
      </div>
    </div>
  );
}
