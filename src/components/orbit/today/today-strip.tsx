"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { overline } from "@/components/orbit/opportunity/styles";
import { countOf, shortDate } from "@/lib/orbit/dates";
import { PARENT_NOTE } from "@/lib/orbit/opportunities/parent";
import type { ParentDate, StripDate } from "@/lib/orbit/today";
import { PARENT_STRIP, parentLayouts, STRIP, type ParentFlag, type ParentLayout, type StripFlag, type StripLayout, type StripTick } from "@/lib/orbit/today-strip";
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
 *
 * A day with several dates is one flag ("4 dates"). Clicking it lists that
 * day's notices under the line; clicking it again, or Close, puts them away.
 *
 * NIH parent announcements are on the line too, in gold and under it, so
 * they read apart from the dates above, which ask something of the office:
 * a gold square on each day one is due, with a short label ("Parent R01",
 * or "3 parents" where several share a standard date) and the day.
 * `layoutParents` places the labels by the same two rules. Nobody is
 * recommended for a parent announcement. A square or its label opens its
 * day's list the same way, and the Dates tab lists them all, which is the
 * way in by keyboard and on a small screen.
 */

/** A lane's height, and the room over the line's own height for the lowest lane's label. */
const LANE = 40;
const HEAD = 20;
/** The line's distance from the bottom of the strip, with no parent announcement under it. */
const LINE = 26;
/** A lane of parent labels, and how far under the line the first one's middle is. */
const PARENT_LANE = 18;
const PARENT_DROP = 14;
/** The line's distance from the bottom of the strip: the week labels, then a lane for each row of parent labels. */
const lineAt = (parentLanes: number): number => (parentLanes ? LINE - 2 + parentLanes * PARENT_LANE : LINE);

/** Which layout shows at which screen width. Written out whole, since Tailwind reads class names as text. */
const SHOWN: Record<number, string> = {
  901: "hidden min-[901px]:max-[1099px]:block",
  1100: "hidden min-[1100px]:max-[1299px]:block",
  1300: "hidden min-[1300px]:block",
};

/** A diamond for an internal deadline, a dot for a sponsor date, and a hollow ring for a sponsor date that is too near to start asking. */
function Mark({ kind, tight, className }: { kind: "internal" | "sponsor"; tight?: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-tight={tight ? "" : undefined}
      className={cn("block size-[9px] flex-none", kind === "internal" ? "rotate-45 border-[1.5px] border-orbit-amber bg-orbit-ground" : tight ? "rounded-full border-[1.5px] border-orbit-muted bg-orbit-ground" : "rounded-full bg-orbit-blue", className)}
    />
  );
}

/** A parent announcement's mark: a gold square. */
function ParentMark({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("block size-[9px] flex-none bg-orbit-gold", className)} />;
}

/**
 * One day's parent announcements on the line: the square, and its label
 * where one fits. A labelled square sits in the first lane under the line,
 * with its label beside it or on a lane below, at the foot of a stem. A
 * square with no label sits just over the line, clear of every label.
 */
function ParentFlagMark({ flag, line, picked, onPick }: { flag: ParentFlag; line: number; picked: boolean; onPick: (date: string) => void }) {
  const left = `${flag.x * 100}%`;
  const hint = `${flag.when} · ${countOf(flag.count, "parent announcement")}`;
  const square = (
    <button
      type="button"
      tabIndex={-1}
      data-parent-day={flag.date}
      aria-pressed={picked}
      onClick={() => onPick(flag.date)}
      title={hint}
      className="absolute grid size-[18px] -translate-x-1/2 cursor-pointer place-items-center"
      style={{ left, bottom: flag.lane == null ? line - 1 : line - PARENT_DROP - 9 }}
    >
      <ParentMark className={cn(picked && "outline outline-1 outline-offset-2 outline-orbit-gold")} />
    </button>
  );
  if (flag.lane == null) return square;
  // The middle of the label's lane, measured down from the line.
  const drop = PARENT_DROP + flag.lane * PARENT_LANE;
  return (
    <>
      {flag.lane > 0 ? <span data-parent-stem={flag.date} className="absolute w-px bg-orbit-gold/50" style={{ left, bottom: line - drop - 8, height: drop - PARENT_DROP + 3 }} /> : null}
      <button
        type="button"
        tabIndex={-1}
        data-parent-label={flag.date}
        aria-pressed={picked}
        onClick={() => onPick(flag.date)}
        title={`${hint}. Click to list them.`}
        className={cn("absolute flex h-[16px] cursor-pointer items-baseline gap-1.5 whitespace-nowrap leading-[16px] hover:[&>span:first-child]:underline", flag.side === "right" ? "justify-start pl-2.5" : "flex-row-reverse justify-start pr-2.5", picked && "[&>span:first-child]:underline")}
        style={{ bottom: line - drop - 8, width: PARENT_STRIP.label, left: flag.side === "right" ? left : `calc(${left} - ${PARENT_STRIP.label}px)` }}
      >
        <span className="truncate text-[12.5px] font-semibold text-orbit-gold">{flag.title}</span>
        <span className="flex-none font-orbit-mono text-[10px] uppercase tracking-[0.02em] text-orbit-muted">{flag.when}</span>
      </button>
      {square}
    </>
  );
}

function Flag({ flag, line, picked, onPick }: { flag: StripFlag; line: number; picked: boolean; onPick: (date: string) => void }) {
  const LINE = line;
  const left = `${flag.x * 100}%`;
  const mark = (
    <span className="absolute -translate-x-1/2 translate-y-1/2" style={{ left, bottom: LINE }}>
      <Mark kind={flag.kind} tight={flag.tight} />
    </span>
  );
  if (flag.lane == null) return mark;
  const bottom = LINE + 12 + flag.lane * LANE;
  const text = (
    <>
      <span className={cn("block truncate text-[13px] leading-[1.3]", flag.tight ? "font-medium text-orbit-muted" : "font-semibold text-orbit-ink")}>{flag.title}</span>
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
        // Several dates on one day: the flag opens that day's list under the line. The full list below is still the way in by keyboard.
        <button type="button" tabIndex={-1} data-label={flag.id} aria-pressed={picked} onClick={() => onPick(flag.date)} className={cn(box, "cursor-pointer [&>span:first-child]:text-orbit-blue hover:[&>span:first-child]:underline", picked && "[&>span:first-child]:underline")} style={style} title={`${flag.title}. Click to list them.`}>
          {text}
        </button>
      )}
      {mark}
    </>
  );
}

function Line({ layout, ticks, className, picked, onPick, parents }: { layout: StripLayout; ticks: readonly StripTick[]; className: string; picked: string | null; onPick: (date: string) => void; parents: ParentLayout }) {
  const LINE = lineAt(parents.lanes);
  return (
    <div className={className} data-strip>
      <div className="relative" style={{ height: layout.lanes * LANE + LINE + HEAD + (layout.lanes ? 8 : 0) }}>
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
            <Flag key={f.id} flag={f} line={LINE} picked={f.count > 1 && picked === f.date} onPick={onPick} />
          ))}
          {/* Parent announcements sit under the line, between it and the week labels. The square's button is larger than the square it shows. */}
          {parents.flags.map((f) => (
            <ParentFlagMark key={f.date} flag={f} line={LINE} picked={picked === f.date} onPick={onPick} />
          ))}
        </div>
      </div>
      {layout.unlabelled ? <p className="pt-2 text-[13px] text-orbit-muted">{layout.unlabelled === 1 ? "One more day is marked without a label." : `${countOf(layout.unlabelled, "more day")} are marked without a label.`} The list has every date.</p> : null}
    </div>
  );
}

const NO_PARENTS: ParentLayout = { flags: [], lanes: 0 };

export function ParentList({ parents }: { parents: readonly ParentDate[] }) {
  return (
    <ol className="flex flex-col" data-parents>
      {parents.map((p) => (
        <li key={p.id} className="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-orbit-rule py-2 first:border-t-0">
          <ParentMark />
          <span className="w-[190px] flex-none font-orbit-mono text-[11px] uppercase tracking-[0.05em] text-orbit-muted">
            {p.when} · Parent{p.code ? ` ${p.code}` : ""}
          </span>
          <Link href={p.href} className="inline-flex min-w-0 flex-[1_1_220px] items-center text-[14px] font-medium text-orbit-text hover:underline hover:underline-offset-4 max-[900px]:min-h-[44px]">
            {p.title}
          </Link>
          {p.day != null ? <span className="flex-none text-[13px] text-orbit-muted">{p.day === 0 ? "today" : `in ${countOf(p.day, "day")}`}</span> : null}
        </li>
      ))}
    </ol>
  );
}

function DateList({ dates }: { dates: readonly StripDate[] }) {
  return (
    <ol className="flex flex-col">
      {dates.map((d) => (
        <li key={d.id} className="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-orbit-rule py-2 first:border-t-0">
          <Mark kind={d.kind} tight={d.tight} />
          <span className={cn("w-[190px] flex-none font-orbit-mono text-[11px] uppercase tracking-[0.05em]", d.kind === "internal" ? "text-orbit-amber" : "text-orbit-muted")}>{d.sub}</span>
          <Link href={d.href} className={cn("inline-flex min-w-0 flex-[1_1_220px] items-center text-[14px] hover:underline hover:underline-offset-4 max-[900px]:min-h-[44px]", d.tight ? "font-medium text-orbit-muted" : "font-semibold text-orbit-ink")}>
            {d.title}
          </Link>
          <span className="flex-none text-[13px] text-orbit-muted">{d.day === 0 ? "today" : `in ${countOf(d.day, "day")}`}</span>
        </li>
      ))}
    </ol>
  );
}

export function TodayStrip({ layouts, ticks, dates, later, parents = [] }: { layouts: ReadonlyArray<{ from: number; layout: StripLayout }>; ticks: readonly StripTick[]; dates: readonly StripDate[]; /** "4 more by Apr 14". */ later: string | null; /** NIH parent announcements, which are marked and listed apart. */ parents?: readonly ParentDate[] }) {
  const [picked, setPicked] = useState<string | null>(null);
  const onDay = picked ? dates.filter((d) => d.date === picked) : [];
  const parentsOnDay = picked ? parents.filter((p) => p.date === picked) : [];
  // One square for each day on the line that a parent announcement is due, placed for each width the line is drawn at.
  const parentLines = useMemo(() => parentLayouts(parents), [parents]);
  const parentDays = parentLines[0]?.layout.flags ?? [];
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
          {dates.some((d) => d.tight) ? (
            <span className="inline-flex items-center gap-2" data-legend="tight">
              <Mark kind="sponsor" tight /> Inside 30 days, nobody asked
            </span>
          ) : null}
          {parentDays.length ? (
            <span className="inline-flex items-center gap-2 max-[900px]:hidden" data-legend="parent">
              <ParentMark /> NIH parent announcement
            </span>
          ) : null}
          {later ? <span className="max-[900px]:hidden">{later}</span> : null}
        </p>
      </div>

      {dates.length === 0 ? <p className="text-[14px] text-orbit-muted">No dates on file for a notice with someone in range.</p> : null}

      {/* The line is a picture of the list: hidden from a screen reader, which reads the list. */}
      <div aria-hidden="true">
        {layouts.map((l) => (
          <Line key={l.from} layout={l.layout} ticks={ticks} className={SHOWN[l.from] ?? "hidden"} picked={picked} onPick={(date) => setPicked((p) => (p === date ? null : date))} parents={parentLines.find((p) => p.from === l.from)?.layout ?? NO_PARENTS} />
        ))}
      </div>

      {/* The dates of the day whose flag was clicked. Only the line can open it, so it is drawn only where the line is. */}
      {onDay.length || parentsOnDay.length ? (
        <div role="region" aria-label={`Dates on ${shortDate(picked!)}`} data-day={picked} className="border-t border-orbit-rule pt-2 max-[900px]:hidden">
          <p className="flex flex-wrap items-center gap-x-4">
            <span className={cn(overline, "min-w-0 flex-1 text-orbit-ink")}>
              {shortDate(picked!)} · {[onDay.length ? countOf(onDay.length, "date") : null, parentsOnDay.length ? countOf(parentsOnDay.length, "parent announcement") : null].filter(Boolean).join(" · ")}
            </span>
            <button type="button" onClick={() => setPicked(null)} className="inline-flex min-h-[36px] items-center text-[13px] font-[580] text-orbit-muted hover:text-orbit-ink">
              Close
            </button>
          </p>
          {onDay.length ? <DateList dates={onDay} /> : null}
          {parentsOnDay.length ? (
            <>
              {onDay.length ? <p className="border-t border-orbit-rule pt-2 text-[13px] text-orbit-muted">{PARENT_NOTE}</p> : null}
              <ParentList parents={parentsOnDay} />
            </>
          ) : null}
        </div>
      ) : null}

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
