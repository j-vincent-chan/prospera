import {
  BRAND_RING,
  INK,
  RING_COLORS,
  symbolGeometry,
  wordmarkGeometry,
  type MarkGeometry,
  type MarkTone,
  type RingShares,
  type SymbolCut,
  type WordmarkCut,
} from "@/lib/brand/complement";

/**
 * Prospera's logo, drawn as SVG so it stays sharp at any size and needs no
 * image request. Two pieces:
 *
 * - `ProsperaWordmark`: the name, whose first letter is the symbol. This is
 *   the logo wherever there is room for it.
 * - `ProsperaSymbol`: the p alone, for an icon rail or a very narrow header.
 *
 * `tone` says what it sits on: `night` for Orbit's dark ground, `paper` for a
 * light page, `mono` to draw every stroke in the current text color.
 *
 * Size it with `className` (`h-[30px] w-auto`); `height` only sets the
 * intrinsic size. `shares` redraws the ring for a person (see
 * `sharesFromWeights`); left out, it is Prospera's own ring.
 */
type Common = {
  tone?: MarkTone;
  shares?: RingShares;
  /** Intrinsic height in pixels. The width follows. */
  height?: number;
  className?: string;
};

function Mark({ g, tone, height, className, label }: { g: MarkGeometry; tone: MarkTone; height: number; className?: string; label: string | null }) {
  const ink = tone === "mono" ? "currentColor" : INK[tone];
  const colors: readonly string[] = tone === "mono" ? [ink, ink, ink, ink] : RING_COLORS[tone];
  return (
    <svg
      viewBox={g.viewBox}
      width={Math.round(((height * g.width) / g.height) * 100) / 100}
      height={height}
      fill="none"
      strokeWidth={g.strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {g.arcs.map((d, k) => (d ? <path key={k} d={d} stroke={colors[k]} /> : null))}
      <path d={g.ink} stroke={ink} />
    </svg>
  );
}

export function ProsperaWordmark({ tone = "paper", shares = BRAND_RING, height = 32, cut = "full", className, label = "Prospera" }: Common & { cut?: WordmarkCut; /** Read aloud in place of the drawing. Pass `null` when the name is already given next to it. */ label?: string | null }) {
  return <Mark g={wordmarkGeometry(cut, shares)} tone={tone} height={height} className={className} label={label} />;
}

export function ProsperaSymbol({ tone = "paper", shares = BRAND_RING, height = 32, cut = "mid", className, label = null }: Common & { cut?: SymbolCut; label?: string | null }) {
  return <Mark g={symbolGeometry(cut, shares)} tone={tone} height={height} className={className} label={label} />;
}
