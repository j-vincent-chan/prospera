import Link from "next/link";
import { overline } from "@/components/orbit/opportunity/styles";
import { countOf } from "@/lib/orbit/dates";
import type { StripDate } from "@/lib/orbit/today";
import { STRIP, type StripFlag, type StripLayout, type StripTick } from "@/lib/orbit/today-strip";
import { cn } from "@/lib/utils/cn";

/**
 * The approach (spec section 2): the next ten weeks, with a diamond for an
 * internal deadline and a dot for a sponsor date.
 *
 * Above 900 pixels it is a line. Where each label goes is worked out by
 * `layoutStrip`, which never lets two labels touch or a stem cross a label,
 * and this component only draws those positions: a label is exactly
 * `STRIP.label` wide, and a mark sits at its share of the line, which stops
 * one label short of the right edge. Three layouts are drawn, one for each
 * range of screen widths, and CSS shows the one that fits.
 *
 * The line is a picture of the list under it. The list has every date, is
 * what a screen reader and a keyboard reach, and is all there is at 900
 * pixels and below, where it stays folded until it is asked for.
 */

/** A lane's height, and the room under the lowest lane for the line and its week labels. */
const LANE = 40;
const BASE = 46;
/** The line's distance from the bottom of the strip. */
const LINE = 26;

/** Which layout shows at which screen width. Written out whole, since Tailwind reads class names as text. */
const SHOWN: Record<number, string> = {
  901: "hidden min-[901px]:max-[1099px]:block",
  1100: "hidden min-[1100px]:max-[1299px]:block",
  1300: "hidden min-[1300px]:block",
};

function Mark({ kind, className }: { kind: "internal" | "sponsor"; className?: string }) {
  return <span aria-hidden="true" className={cn("block size-[9px] flex-none", kind === "internal" ? "rotate-45 border-[1.5px] border-orbit-amber bg-orbit-ground" : "rounded-full bg-orbit-blue", className)} />;
}

function Flag({ flag }: { flag: StripFlag }) {
  const left = `${flag.x * 100}%`;
  const mark = (
    <span className="absolute -translate-x-1/2 translate-y-1/2" style={{ left, bottom: LINE }}>
      <Mark kind={flag.kind} />
    </span>
  );
  if (flag.lane == null) return mark;
  const bottom = LINE + 12 + flag.lane * LANE;
  const text = (
    <>
      <span className="block truncate text-[13px] font-semibold leading-[1.3] text-orbit-ink">{flag.title}</span>
      {/* Small and close-set, so "Internal deadline" is never cut short at the label's width. */}
      <span className={cn("block truncate font-orbit-mono text-[10px] uppercase leading-[1.5] tracking-[0.02em]", flag.kind === "internal" ? "text-orbit-amber" : "text-orbit-muted")}>{flag.sub}</span>
    </>
  );
  const box = cn("absolute block", flag.side === "right" ? "pl-2 text-left" : "pr-2 text-right");
  const style = { bottom, width: STRIP.label, left: flag.side === "right" ? left : `calc(${left} - ${STRIP.label}px)` };
  return (
    <>
      {/* The stem: from the line up the edge of its own label. */}
      <span data-stem={flag.id} className="absolute w-px bg-orbit-line" style={{ left, bottom: LINE, height: bottom - LINE + 34 }} />
      {flag.href ? (
        // The list under the strip is the way in by keyboard, so the picture's own links are skipped.
        <Link href={flag.href} tabIndex={-1} data-label={flag.id} className={cn(box, "hover:[&>span:first-child]:underline")} style={style} title={flag.title}>
          {text}
        </Link>
      ) : (
        <span data-label={flag.id} className={box} style={style} title={`${flag.title}. The list has each of them.`}>
          {text}
        </span>
      )}
      {mark}
    </>
  );
}

function Line({ layout, ticks, className }: { layout: StripLayout; ticks: readonly StripTick[]; className: string }) {
  return (
    <div className={className} data-strip>
      <div className="relative" style={{ height: layout.lanes * LANE + BASE + (layout.lanes ? 8 : 0) }}>
        {/* The plot stops one label short of the right edge, so the last day's label has room to run right. */}
        <div className="absolute inset-y-0 left-0" style={{ right: STRIP.label }}>
          <span className="absolute inset-x-0 h-px bg-orbit-line" style={{ bottom: LINE }} />
          {ticks.map((t) => (
            <span key={t.day} className="absolute" style={{ left: `${t.x * 100}%`, bottom: 0 }}>
              <span className="absolute left-0 h-[5px] w-px bg-orbit-line" style={{ bottom: LINE - 5 }} />
              <span className="absolute left-0 whitespace-nowrap font-orbit-mono text-[10.5px] uppercase tracking-[0.05em] text-orbit-muted" style={{ bottom: 0, transform: t.day === 0 ? undefined : "translateX(-2px)" }}>
                {t.label}
              </span>
            </span>
          ))}
          {layout.flags.map((f) => (
            <Flag key={f.id} flag={f} />
          ))}
        </div>
      </div>
      {layout.unlabelled ? <p className="pt-2 text-[13px] text-orbit-muted">{layout.unlabelled === 1 ? "One more day is marked without a label." : `${countOf(layout.unlabelled, "more day")} are marked without a label.`} The list has every date.</p> : null}
    </div>
  );
}

function DateList({ dates }: { dates: readonly StripDate[] }) {
  return (
    <ol className="flex flex-col">
      {dates.map((d) => (
        <li key={d.id} className="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-orbit-rule py-2 first:border-t-0">
          <Mark kind={d.kind} />
          <span className={cn("w-[190px] flex-none font-orbit-mono text-[11px] uppercase tracking-[0.05em]", d.kind === "internal" ? "text-orbit-amber" : "text-orbit-muted")}>{d.sub}</span>
          <Link href={d.href} className="inline-flex min-w-0 flex-[1_1_220px] items-center text-[14px] font-semibold text-orbit-ink hover:underline hover:underline-offset-4 max-[900px]:min-h-[44px]">
            {d.title}
          </Link>
          <span className="flex-none text-[13px] text-orbit-muted">{d.day === 0 ? "today" : `in ${countOf(d.day, "day")}`}</span>
        </li>
      ))}
    </ol>
  );
}

export function TodayStrip({ layouts, ticks, dates, later }: { layouts: ReadonlyArray<{ from: number; layout: StripLayout }>; ticks: readonly StripTick[]; dates: readonly StripDate[]; /** "4 more by Apr 14". */ later: string | null }) {
  return (
    <section aria-label="The approach: the next ten weeks" className="flex flex-col gap-2 border-t border-orbit-rule py-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <h2 className={cn(overline, "min-w-0 flex-1 text-orbit-blue")}>The approach · Next ten weeks</h2>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-orbit-muted">
          <span className="inline-flex items-center gap-2">
            <Mark kind="internal" /> Internal deadline
          </span>
          <span className="inline-flex items-center gap-2">
            <Mark kind="sponsor" /> Sponsor date
          </span>
          {later ? <span className="max-[900px]:hidden">{later}</span> : null}
        </p>
      </div>

      {dates.length === 0 ? <p className="text-[14px] text-orbit-muted">No dates on file for a notice with someone in range.</p> : null}

      {/* The line is a picture of the list: hidden from a screen reader, which reads the list. */}
      <div aria-hidden="true">
        {layouts.map((l) => (
          <Line key={l.from} layout={l.layout} ticks={ticks} className={SHOWN[l.from] ?? "hidden"} />
        ))}
      </div>

      {/* At 900 pixels and below this fold is the whole of the approach, closed so the list of work comes first. */}
      {dates.length ? (
        <details className="group">
          <summary className="inline-flex min-h-[44px] cursor-pointer list-none items-center gap-2 text-[14px] font-[580] text-orbit-blue marker:hidden [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-90 motion-reduce:transition-none">
              ›
            </span>
            {dates.length === 1 ? "The one date, in a list" : `All ${dates.length} dates, in a list`}
          </summary>
          <DateList dates={dates} />
        </details>
      ) : null}
    </section>
  );
}
