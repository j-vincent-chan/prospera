"use client";

import { useId, useState } from "react";
import { OrbitPanel } from "@/components/orbit/orbit-panel";
import { overline } from "@/components/orbit/opportunity/styles";
import type { OwnEvidence, OwnEvidencePoint } from "@/lib/orbit/investigator/evidence";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * The evidence behind one of a person's own matches, as a screen of its own
 * (owner's request, 2026-12-31): the panel the office reads a match in,
 * drawn for the person the match is about. It opens over their opportunity
 * from under "Is it worth your time?", and closes back onto it.
 *
 * It holds what the page held before in a section lower down, and no more:
 * each reason for the match, with the notice's own words and the records of
 * theirs behind it. The grade, what holds the match back, what would change
 * it and what the office is advised to ask are not here, because the server
 * never sends them (`evidence.ts`). Opening it tells no one and writes
 * nothing.
 */
/** "The notice's words and 2 records of yours": what a reason opens to. Null where it has neither. */
function sourcesOf(p: OwnEvidencePoint): string | null {
  const n = p.records.length;
  const records = n ? `${n === 1 ? "1 record" : `${n} records`} of yours` : null;
  return [p.quote ? "The notice’s words" : null, records].filter(Boolean).join(" and ") || null;
}

function Sources({ point }: { point: OwnEvidencePoint }) {
  return (
    <div className="mb-2 mt-0.5 flex flex-col gap-3 rounded-lg bg-orbit-ground px-4 py-3.5 text-[14px] leading-[1.5]">
      {point.quote ? (
        <div>
          <span className="block text-[13px] text-orbit-muted">The notice says</span>
          <span data-evidence-quote className="text-orbit-ink">
            “{point.quote}”
          </span>
        </div>
      ) : null}
      {point.records.map((r, k) => (
        <div key={`${r.title}-${k}`} data-evidence-record>
          <span className="block text-[13px] text-orbit-muted">{["Your record", r.kindWord, r.meta].filter(Boolean).join(" · ")}</span>
          <span className="text-orbit-ink">{r.title}</span>
        </div>
      ))}
    </div>
  );
}

export function MeEvidencePanel({ open, onClose, evidence, title, office }: { open: boolean; onClose: () => void; evidence: OwnEvidence; /** The opportunity's own title. */ title: string; /** Who the reasons were written for. */ office: string }) {
  const id = useId();
  const keys = evidence.points.flatMap((p, i) => (sourcesOf(p) ? [i] : []));
  // The first reason starts open, so the notice's words and a record are in view without a tap.
  const [shown, setShown] = useState<ReadonlySet<number>>(() => new Set(keys.slice(0, 1)));
  const all = keys.length > 0 && keys.every((k) => shown.has(k));
  const toggle = (k: number) => setShown((now) => new Set(now.has(k) ? Array.from(now).filter((x) => x !== k) : [...Array.from(now), k]));

  return (
    <OrbitPanel open={open} onClose={onClose} label="The evidence behind this match">
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className={cn(overline, "text-orbit-blue")}>Evidence</p>
          <h2 className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink [text-wrap:pretty]">Why Prospera connected this with your work</h2>
          <p className="text-[15px] leading-[1.45] text-orbit-text [text-wrap:pretty]">{title}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-1 inline-flex h-11 w-11 flex-none items-center justify-center rounded-md text-orbit-muted hover:text-orbit-ink">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div id="me-evidence-list" data-evidence-body className="flex flex-col gap-[26px] pt-1">
        <p data-evidence-note className="flex items-center gap-2 text-[15px] leading-[1.55] text-orbit-text [text-wrap:pretty]">
          It gives the reasons for the match and is not a review of your work.
          <HelpMark about="Who it was written for">Written for {office} from your public records when the match was made, so it speaks of you by name.</HelpMark>
        </p>

        <section aria-labelledby={`${id}-why`} className="flex flex-col gap-[18px] border-t border-orbit-rule pt-[26px]">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <h3 id={`${id}-why`} className="font-orbit-serif text-[24px] font-[450] leading-[1.25] tracking-[-0.015em] text-orbit-mint">
              {evidence.points.length === 1 ? "The reason for the match" : "The reasons for the match"}
            </h3>
            {keys.length ? (
              <button type="button" onClick={() => setShown(all ? new Set() : new Set(keys))} className="min-h-[44px] text-[14px] font-semibold text-orbit-blue hover:underline hover:underline-offset-4">
                {all ? "Hide all sources" : "Show all sources"}
              </button>
            ) : null}
          </div>
          <ol className="flex list-none flex-col gap-[18px]">
            {evidence.points.map((p, i) => {
              const sources = sourcesOf(p);
              const isOpen = shown.has(i);
              return (
                <li key={`${p.head}-${i}`} data-evidence-point className="flex flex-col gap-0.5">
                  <h4 className="text-[17px] font-bold leading-[1.4] text-orbit-ink">{p.head}</h4>
                  <p className="text-[16px] leading-[1.6] text-orbit-text [text-wrap:pretty]">{p.text}</p>
                  {sources ? (
                    <>
                      <button type="button" onClick={() => toggle(i)} aria-expanded={isOpen} aria-controls={`${id}-s${i}`} className="group/pill flex min-h-[44px] items-center self-start text-left">
                        <span className="flex items-center gap-2 rounded-full bg-orbit-raised px-[11px] py-1 text-[13px] font-medium leading-[1.4] text-orbit-text group-hover/pill:text-orbit-ink">
                          {sources}
                          <svg aria-hidden="true" width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={cn("flex-none", isOpen && "rotate-180")}>
                            <path d="M2.5 4.5 6 8l3.5-3.5" />
                          </svg>
                        </span>
                      </button>
                      <div id={`${id}-s${i}`} hidden={!isOpen}>
                        {isOpen ? <Sources point={p} /> : null}
                      </div>
                    </>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </section>

        <p className="flex items-center gap-2 text-[13px] text-orbit-muted">
          Reading this tells no one.
          <HelpMark about="Where to answer" align="end">Your answer is given on the opportunity’s own page.</HelpMark>
        </p>
      </div>
    </OrbitPanel>
  );
}
