import { TIER_LOOK, type OrbitTier, type TierColor } from "@/lib/orbit/tiers";
import { cn } from "@/lib/utils/cn";

/**
 * A fit as Orbit draws it: a shape and a word, never a number (spec §1).
 * The shape is decoration for the word beside it, so it is hidden from a
 * screen reader, and the color is never the only thing that tells two tiers
 * apart: each has its own shape.
 */
const WORD_COLOR: Record<TierColor, string> = { mint: "text-orbit-mint", amber: "text-orbit-amber", violet: "text-orbit-violet", muted: "text-orbit-muted" };

export function TierMark({ tier, count, className }: { tier: OrbitTier; /** How many people, when the mark stands for several. */ count?: number; className?: string }) {
  const look = TIER_LOOK[tier];
  return (
    <span className={cn("inline-flex items-center gap-[7px] whitespace-nowrap text-[13px] font-[580]", WORD_COLOR[look.color], className)}>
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
    </span>
  );
}
