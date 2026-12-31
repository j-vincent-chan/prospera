"use client";

import { useId } from "react";
import { body, cellLabel, columnHead, h2, partHead } from "@/components/orbit/people/profile-parts";
import type { Rgb } from "@/lib/orbit/atlas/geometry";
import type { DirectionCard, DirectionView } from "@/lib/orbit/people/direction";
import type { ResearchView } from "@/lib/orbit/people/research";
import { cn } from "@/lib/utils/cn";

/**
 * Two parts of Overview that only show what the server worked out: where
 * the work is heading, and the person's background. The office's profile of
 * a person and the person's own My research both show them, so they are
 * kept apart from the parts that decide or write anything.
 */
const rgbOf = (rgb: Rgb): string => `rgb(${rgb.join(",")})`;

/** One small chart: a bar for each year. The sentence beside it gives the counts. */
function YearBars({ card, from, to }: { card: DirectionCard; from: number; to: number }) {
  const max = Math.max(1, ...card.bars);
  const total = card.bars.reduce((a, b) => a + b, 0);
  return (
    <div className="flex flex-col gap-1">
      <div role="img" aria-label={`Papers each year from ${from} to ${to}: ${total} in all, at most ${max} in a year.`} className="flex h-14 items-end gap-[2px] border-b border-orbit-rule">
        {card.bars.map((v, i) => (
          <span key={i} className="min-w-0 flex-1 rounded-t-[1px]" style={{ height: v ? `max(2px, ${((v / max) * 100).toFixed(1)}%)` : 0, background: card.rgb ? rgbOf(card.rgb) : "rgb(var(--orbit-blue))" }} />
        ))}
      </div>
      <div aria-hidden="true" className="flex justify-between font-orbit-mono text-[13px] text-orbit-muted">
        <span>{from}</span>
        <span>{to}</span>
      </div>
    </div>
  );
}

/**
 * "Where the work is heading" (profile spec, section 9): the themes whose
 * share of the papers moved most, and the papers the person led each year.
 * Only counts are said (`buildDirection`).
 */
export function PersonDirection({ direction, heading = direction.heading, narrow = false }: { direction: DirectionView; /** The section's name, where the page has its own for it. */ heading?: string; /** In half the page's width: two charts to a row at most. */ narrow?: boolean }) {
  const id = useId();
  const cards = [...direction.themes, direction.led];
  return (
    <section aria-labelledby={id} data-direction className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <h2 id={id} className={h2}>
          {heading}
        </h2>
        <p className={cn(body, "max-w-[80ch]")}>{direction.line}</p>
      </div>
      <ul className={cn("grid gap-x-8 gap-y-7 min-[701px]:grid-cols-2", narrow ? "" : "min-[1100px]:grid-cols-4")}>
        {cards.map((card) => (
          <li key={card.key} data-direction-card={card.key} data-word={card.word ?? undefined} className="flex flex-col gap-2">
            <h3 className="text-[16px] font-semibold leading-[1.35] text-orbit-ink">{card.head}</h3>
            <p className="text-[14px] leading-[1.55] text-orbit-text">{card.text}</p>
            <div className="mt-auto pt-1">
              <YearBars card={card} from={direction.from} to={direction.to} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Background (profile spec, section 9): the education and training on record, and what the person works on, as Atlas groups it. */
export function PersonBackground({ research }: { research: { summary: Pick<ResearchView["summary"], "education" | "worksOn"> } }) {
  const id = useId();
  const s = research.summary;
  return (
    <section aria-labelledby={id} data-background className="flex max-w-[1040px] flex-col gap-4">
      <h2 id={id} className={h2}>
        Background
      </h2>
      {s.education?.length ? (
        <table className="w-full border-separate border-spacing-0 max-[900px]:block">
          <caption className="sr-only">Education and training</caption>
          <thead className="max-[900px]:hidden">
            <tr>
              {["Stage", "Where", "Years", "Source"].map((h) => (
                <th key={h} scope="col" className={columnHead}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="max-[900px]:block">
            {s.education.map((e, i) => (
              <tr key={i} className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-2.5">
                <td className="border-b border-orbit-rule py-3 pr-4 align-top text-[15px] text-orbit-ink max-[900px]:block max-[900px]:border-0 max-[900px]:py-[3px]">{[e.label, e.detail].filter(Boolean).join(", ") || "Not given"}</td>
                <td data-l="Where" className={cn("border-b border-orbit-rule py-3 pr-4 align-top text-[15px] text-orbit-text max-[900px]:block max-[900px]:border-0 max-[900px]:py-[3px]", cellLabel)}>
                  {e.organization ?? "Not given"}
                </td>
                <td data-l="Years" className={cn("border-b border-orbit-rule py-3 pr-4 align-top font-orbit-mono text-[13px] text-orbit-text max-[900px]:block max-[900px]:border-0 max-[900px]:py-[3px]", cellLabel)}>
                  {e.years ?? "Not given"}
                </td>
                <td data-l="Source" className={cn("border-b border-orbit-rule py-3 pr-4 align-top text-[14px] text-orbit-muted max-[900px]:block max-[900px]:border-0 max-[900px]:py-[3px]", cellLabel)}>
                  {e.source}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-[14px] text-orbit-muted">No education or training on record in Atlas.</p>
      )}
      <div className="flex flex-col gap-2">
        <h3 className={partHead}>Works on</h3>
        {s.worksOn.length ? (
          <ul className="flex flex-wrap gap-2">
            {s.worksOn.map((w) => (
              <li key={w} className="inline-flex items-center border border-orbit-line px-2.5 py-[3px] text-[14px] text-orbit-text">
                {w}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[14px] text-orbit-muted">Nothing to group yet: no paper carries a subject.</p>
        )}
      </div>
    </section>
  );
}
