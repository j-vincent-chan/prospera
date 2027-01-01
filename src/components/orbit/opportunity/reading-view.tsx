"use client";

import { useState } from "react";
import type { CitedRecord, EvidenceReading, ReadingPoint, ReadingTurn } from "@/lib/orbit/opportunity/model";
import { TIER_LOOK, type OrbitTier, type TierColor } from "@/lib/orbit/tiers";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * The assessment as a plain-English answer to "is this person a good fit for
 * this notice?" (design_handoff_evidence_reading): the four grades with this
 * pair's lit, the answer, why the match could work, what holds it back, and
 * what it depends on. Each point opens to the notice's own words and the
 * records behind it.
 *
 * Every sentence here was written from the stored answer by the reading step
 * and checked against it (`fit/v3/reader.ts`). The grade shown is the stored
 * one. Nothing here decides anything.
 */
const GRADES: readonly OrbitTier[] = ["close_fit", "worth_checking", "possible_lead", "ruled_out"];
const LIT: Record<TierColor, string> = {
  mint: "border-orbit-mint bg-orbit-mint/10 text-orbit-mint",
  amber: "border-orbit-amber bg-orbit-amber/10 text-orbit-amber",
  violet: "border-orbit-violet bg-orbit-violet/10 text-orbit-violet",
  muted: "border-orbit-muted bg-orbit-muted/10 text-orbit-ink",
};
const MARK: Record<TierColor, string> = { mint: "bg-orbit-mint", amber: "bg-orbit-amber", violet: "border-[1.5px] border-orbit-violet", muted: "bg-orbit-muted" };
const WORD: Record<TierColor, string> = { mint: "text-orbit-mint", amber: "text-orbit-amber", violet: "text-orbit-violet", muted: "text-orbit-muted" };

function Grades({ tier }: { tier: OrbitTier }) {
  return (
    <ul aria-label="Fit" className="grid list-none grid-cols-[repeat(auto-fit,minmax(min(136px,100%),1fr))] gap-1.5">
      {GRADES.map((g) => {
        const look = TIER_LOOK[g];
        const on = g === tier;
        return (
          <li key={g} aria-current={on ? "true" : undefined} className={cn("flex items-center gap-[9px] rounded-[7px] border px-3 py-[9px] text-[14px] leading-[1.3]", on ? cn("font-bold", LIT[look.color]) : "border-orbit-rule font-medium text-orbit-muted")}>
            <span aria-hidden="true" className={cn("size-2 flex-none", on ? cn(look.shape === "diamond" ? "rotate-45 rounded-[1px]" : "rounded-full", MARK[look.color]) : "rounded-full border-[1.5px] border-orbit-muted")} />
            <span>
              {look.word}
              {on ? <span className="sr-only"> (this match)</span> : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Sources({ quote, cited }: { quote: string | null; cited: readonly CitedRecord[] }) {
  return (
    <div className="mb-2 mt-0.5 flex flex-col gap-3 rounded-lg bg-orbit-ground px-4 py-3.5 text-[14px] leading-[1.5]">
      {quote ? (
        <div>
          <span className="block text-[13px] text-orbit-muted">The notice says</span>
          <span className="text-orbit-ink">{quote}</span>
        </div>
      ) : null}
      {cited.map((c, i) => (
        <div key={`${c.title}-${i}`}>
          <span className="block text-[13px] text-orbit-muted">{[c.kindWord, c.meta].filter(Boolean).join(" · ")}</span>
          {c.href ? (
            <a href={c.href} target="_blank" rel="noreferrer" className="text-orbit-blue underline decoration-orbit-line underline-offset-[3px] hover:text-orbit-blue hover:decoration-orbit-blue">
              {c.title}
              <span className="sr-only"> (opens the source)</span>
            </a>
          ) : (
            <span className="text-orbit-ink">{c.title}</span>
          )}
        </div>
      ))}
    </div>
  );
}

function Point({ point, open, onToggle, panelId }: { point: ReadingPoint; open: boolean; onToggle: () => void; panelId: string }) {
  return (
    <li className="flex flex-col gap-0.5">
      <h4 className="text-[17px] font-bold leading-[1.4] text-orbit-ink">{point.head}</h4>
      <p className="text-[16px] leading-[1.6] text-orbit-text [text-wrap:pretty]">{point.text}</p>
      {point.sources ? (
        <>
          <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={panelId} className="group/pill flex min-h-[44px] items-center self-start text-left">
            <span className="flex items-center gap-2 rounded-full bg-orbit-raised px-[11px] py-1 text-[13px] font-medium leading-[1.4] text-orbit-text group-hover/pill:text-orbit-ink">
              {point.sources}
              <svg aria-hidden="true" width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={cn("flex-none", open && "rotate-180")}>
                <path d="M2.5 4.5 6 8l3.5-3.5" />
              </svg>
            </span>
          </button>
          <div id={panelId} hidden={!open}>
            {open ? <Sources quote={point.quote} cited={point.cited} /> : null}
          </div>
        </>
      ) : null}
    </li>
  );
}

function Turn({ turn, up }: { turn: ReadingTurn; up: boolean }) {
  const color = turn.tier ? TIER_LOOK[turn.tier].color : up ? "mint" : "violet";
  const shape = turn.tier ? TIER_LOOK[turn.tier].shape : up ? "circle" : "ring";
  return (
    <div className="flex flex-col gap-1.5 rounded-[9px] bg-orbit-raised px-[18px] pb-[18px] pt-4">
      <h4 className={cn("flex items-center gap-[9px] text-[15px] font-semibold leading-[1.4]", WORD[color])}>
        {shape ? <span aria-hidden="true" className={cn("size-2 flex-none", shape === "diamond" ? "rotate-45 rounded-[1px]" : "rounded-full", MARK[color])} /> : null}
        {turn.head}
      </h4>
      <p className="text-[15px] leading-[1.55] text-orbit-text [text-wrap:pretty]">{turn.text}</p>
    </div>
  );
}

const section = "flex flex-col gap-[18px] border-t border-orbit-rule pt-[26px]";
const heading = "font-orbit-serif text-[24px] font-[450] leading-[1.25] tracking-[-0.015em]";

export function ReadingView({ reading, tier, id }: { reading: EvidenceReading; tier: OrbitTier; id: string }) {
  const keys = [...reading.reasons.map((p, i) => (p.sources ? `r${i}` : null)), ...reading.caveats.map((p, i) => (p.sources ? `c${i}` : null))].filter((k): k is string => Boolean(k));
  // The first reason starts open, so the notice's words and a record are in view without a tap.
  const [open, setOpen] = useState<Record<string, boolean>>(() => ({ r0: Boolean(reading.reasons[0]?.sources) }));
  const all = keys.length > 0 && keys.every((k) => open[k]);
  const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const depends = reading.stronger || reading.weaker;

  return (
    <div data-reading="body" className="flex flex-col gap-[30px] pt-1">
      <section aria-label="The answer" data-reading="answer" className="flex flex-col gap-[18px]">
        <Grades tier={tier} />
        <p className="text-[clamp(18px,2.8vw,20px)] leading-[1.5] text-orbit-ink [text-wrap:pretty]">{reading.answer}</p>
        <p className="text-[16px] leading-[1.6] text-orbit-text [text-wrap:pretty]">{reading.summary}</p>
      </section>

      <section aria-labelledby={`${id}-why`} data-reading="reasons" className={section}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h3 id={`${id}-why`} className={cn(heading, "text-orbit-mint")}>
            {reading.headings.reasons}
          </h3>
          {keys.length ? (
            <button type="button" onClick={() => setOpen(all ? {} : Object.fromEntries(keys.map((k) => [k, true])))} className="min-h-[44px] text-[14px] font-semibold text-orbit-blue hover:underline hover:underline-offset-4">
              {all ? "Hide all sources" : "Show all sources"}
            </button>
          ) : null}
        </div>
        <ul className="flex list-none flex-col gap-[18px]">
          {reading.reasons.map((p, i) => (
            <Point key={`r${i}`} point={p} open={Boolean(open[`r${i}`])} onToggle={() => toggle(`r${i}`)} panelId={`${id}-r${i}`} />
          ))}
        </ul>
      </section>

      <section aria-labelledby={`${id}-back`} data-reading="caveats" className={section}>
        <h3 id={`${id}-back`} className={cn(heading, "text-orbit-amber")}>
          {reading.headings.caveats}
        </h3>
        <ul className="flex list-none flex-col gap-[18px]">
          {reading.caveats.map((p, i) => (
            <Point key={`c${i}`} point={p} open={Boolean(open[`c${i}`])} onToggle={() => toggle(`c${i}`)} panelId={`${id}-c${i}`} />
          ))}
        </ul>
      </section>

      {depends || reading.askFirst || reading.nextSteps ? (
        <section aria-labelledby={`${id}-next`} data-reading="depends" className={cn(section, "gap-4")}>
          <h3 id={`${id}-next`} className={cn(heading, "text-orbit-ink")}>
            {depends ? reading.headings.depends : "What to do next"}
          </h3>
          {depends ? (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-3">
              {reading.stronger ? <Turn turn={reading.stronger} up /> : null}
              {reading.weaker ? <Turn turn={reading.weaker} up={false} /> : null}
            </div>
          ) : null}
          {reading.askFirst ? (
            <div className="flex flex-col gap-1">
              <h4 className="text-[17px] font-bold leading-[1.4] text-orbit-ink">Ask first</h4>
              <p className="text-[16px] leading-[1.6] text-orbit-text [text-wrap:pretty]">{reading.askFirst}</p>
            </div>
          ) : null}
          {reading.nextSteps ? (
            <div className="flex flex-col gap-1">
              <h4 className="text-[17px] font-bold leading-[1.4] text-orbit-ink">Next steps for you</h4>
              <p className="text-[16px] leading-[1.6] text-orbit-text [text-wrap:pretty]">{reading.nextSteps}</p>
            </div>
          ) : null}
        </section>
      ) : null}

      <p className="flex items-center gap-2 text-[13px] text-orbit-muted">
        The stored assessment, rewritten in plain English.
        <HelpMark about="What that means">It says only what the assessment says, and the grade is the assessment’s.</HelpMark>
      </p>
    </div>
  );
}
