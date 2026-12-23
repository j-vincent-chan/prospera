import type { MiniRing } from "@/lib/orbit/ring";
import { cn } from "@/lib/utils/cn";

/** The ring's colors, by a part's tone: four themes, then "Other topics". They are used on the ring and nowhere else. */
export const TONE_STROKE = ["stroke-orbit-theme-1", "stroke-orbit-theme-2", "stroke-orbit-theme-3", "stroke-orbit-theme-4", "stroke-orbit-muted"] as const;
export const TONE_FILL = ["bg-orbit-theme-1", "bg-orbit-theme-2", "bg-orbit-theme-3", "bg-orbit-theme-4", "bg-orbit-muted"] as const;

/**
 * The small version of the ring: one arc for each theme, sized by that
 * theme's share. It is an SVG, drawn on the server from the same numbers as
 * the ring, so it shows where a canvas cannot. It is decoration for the words
 * beside it, and is hidden from a screen reader.
 */
export function RingMini({ mini, className }: { mini: MiniRing; className?: string }) {
  return (
    <svg aria-hidden="true" data-ring-mini="" width={mini.size} height={mini.size} viewBox={`0 0 ${mini.size} ${mini.size}`} fill="none" strokeLinecap="round" className={cn("flex-none", className)}>
      <circle cx={mini.center} cy={mini.center} r={(mini.radius * 0.45).toFixed(1)} className="stroke-orbit-line" />
      {mini.arcs.map((a, i) => (
        <path key={i} d={a.d} strokeWidth={mini.stroke} className={TONE_STROKE[a.tone] ?? TONE_STROKE[4]} />
      ))}
    </svg>
  );
}
