import type { FieldPicture } from "@/lib/orbit/insights/field";
import type { FitMark, ReachMark } from "@/lib/orbit/insights/field";
import { cn } from "@/lib/utils/cn";

/**
 * The picture of one field (Insights spec, sections 3.8 and 5): people at
 * the centre, open notices around them. Each kind has its own shape as well
 * as its colour, and all of it is said in the lists beside it, so the
 * drawing is hidden from a screen reader and from a narrow screen.
 */
const FIT: Record<FitMark, (r: number) => JSX.Element> = {
  close_fit: (r) => <circle r={r} className="fill-orbit-mint" />,
  worth_checking: (r) => <rect x={-r} y={-r} width={2 * r} height={2 * r} transform="rotate(45) scale(.86)" className="fill-orbit-amber" />,
  possible_lead: (r) => <circle r={r * 0.9} className="fill-none stroke-orbit-violet" strokeWidth={r * 0.55} />,
  nobody: (r) => <circle r={r * 0.62} className="fill-orbit-muted" />,
  not_assessed: (r) => <circle r={r * 0.95} className="fill-none stroke-orbit-muted" strokeWidth={r * 0.35} strokeDasharray={`${r * 0.8} ${r * 0.6}`} />,
  unknown: (r) => <path d={`M ${-r * 0.8} 0 H ${r * 0.8}`} className="stroke-orbit-muted" strokeWidth={r * 0.5} />,
};
const REACH: Record<ReachMark, (r: number) => JSX.Element> = {
  message: (r) => <circle r={r} className="fill-orbit-blue" />,
  none: (r) => <circle r={r * 0.85} className="fill-orbit-ground stroke-orbit-ink" strokeWidth={r * 0.35} />,
  no_record: (r) => <circle r={r * 0.85} className="fill-orbit-ground stroke-orbit-amber" strokeWidth={r * 0.35} strokeDasharray={`${r * 0.7} ${r * 0.5}`} />,
  unknown: (r) => <circle r={r * 0.7} className="fill-orbit-text" />,
};

export function PictureOfField({ picture: p, large = false, className }: { picture: FieldPicture; large?: boolean; className?: string }) {
  const r = large ? 0.026 : 0.034;
  return (
    <svg aria-hidden="true" viewBox="-1.04 -1.04 2.08 2.08" className={cn("block aspect-square w-full", className)}>
      <circle r={1} className="fill-orbit-panel stroke-orbit-rule" strokeWidth={0.008} />
      <circle r={p.runup} data-line="runup" className="fill-none stroke-orbit-muted" strokeWidth={0.009} strokeDasharray="0.008 0.032" strokeLinecap="round" />
      {p.notices.map((n, i) => (
        <g key={i} data-notice={n.fit} transform={`translate(${n.x} ${n.y})`}>
          {FIT[n.fit](r)}
          {n.asked ? <circle r={r * 1.75} className="fill-none stroke-orbit-blue" strokeWidth={r * 0.38} /> : null}
        </g>
      ))}
      {p.people.map((x, i) => (
        <g key={i} data-person={x.mark} transform={`translate(${x.x} ${x.y})`}>
          {REACH[x.mark](large ? r : r * 0.9)}
        </g>
      ))}
    </svg>
  );
}

/** One mark on its own, for a row or the key. */
export function FieldMarkIcon({ person, notice, asked = false }: { person?: ReachMark; notice?: FitMark; asked?: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="-10 -10 20 20" className="size-[18px] flex-none">
      {person ? REACH[person](5) : null}
      {notice ? FIT[notice](5) : null}
      {asked ? <circle r={8.4} className="fill-none stroke-orbit-blue" strokeWidth={1.8} /> : null}
    </svg>
  );
}
