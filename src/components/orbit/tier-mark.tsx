"use client";

import { useId, useState } from "react";
import { TIER_LOOK, TIER_MEANS, type OrbitTier, type TierColor } from "@/lib/orbit/tiers";
import { cn } from "@/lib/utils/cn";

/**
 * A fit as Orbit draws it: a shape and a word, never a number (spec §1).
 * The shape is decoration for the word beside it, so it is hidden from a
 * screen reader, and the color is never the only thing that tells two tiers
 * apart: each has its own shape.
 *
 * The word says what it means when it is asked: on hover, on keyboard focus,
 * and on a tap, since a phone has no hover. A screen reader is given the
 * meaning as the word's description. `explain={false}` leaves the word plain,
 * for a mark that sits inside a link or a button.
 */
const WORD_COLOR: Record<TierColor, string> = { mint: "text-orbit-mint", amber: "text-orbit-amber", violet: "text-orbit-violet", muted: "text-orbit-muted" };

export function TierMark({ tier, count, className, explain = true, edge = false }: { tier: OrbitTier; /** How many people, when the mark stands for several. */ count?: number; className?: string; explain?: boolean; /** The mark stands at the right edge from 721px up, so its meaning opens to the left there. */ edge?: boolean }) {
  const look = TIER_LOOK[tier];
  const [open, setOpen] = useState(false);
  const id = useId();
  const mark = (
    <>
      {look.shape ? (
        <span
          aria-hidden="true"
          className={cn(
            "size-2 flex-none",
            look.shape === "circle" && "rounded-full bg-orbit-mint",
            look.shape === "diamond" && "rotate-45 bg-orbit-amber",
            look.shape === "ring" && "rounded-full border-[1.5px] border-orbit-violet",
          )}
        />
      ) : null}
      <span>
        {count != null ? `${count} ` : ""}
        {look.word}
      </span>
    </>
  );
  const base = cn("inline-flex items-center gap-[7px] whitespace-nowrap text-[13px] font-[580]", WORD_COLOR[look.color], className);
  if (!explain) return <span className={base}>{mark}</span>;
  return (
    <span className="group/tier relative inline-flex">
      <button
        type="button"
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
        className={cn(base, "cursor-help rounded-[4px] underline decoration-dotted decoration-1 underline-offset-[5px] outline-none focus-visible:ring-2 focus-visible:ring-orbit-blue")}
      >
        {mark}
      </button>
      <span
        id={id}
        role="tooltip"
        className={cn(
          "pointer-events-none absolute top-full z-30 mt-1.5 w-[min(260px,70vw)] whitespace-normal rounded-[7px] border border-orbit-line bg-orbit-raised px-3 py-2 text-left text-[13px] font-normal leading-[1.45] text-orbit-text shadow-lg",
          edge ? "left-0 min-[721px]:left-auto min-[721px]:right-0" : "left-0",
          open ? "block" : "hidden group-hover/tier:block group-focus-within/tier:block",
        )}
      >
        {TIER_MEANS[tier]}
      </span>
    </span>
  );
}
