"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type SyntheticEvent } from "react";
import type { Rgb } from "@/lib/orbit/atlas/geometry";
import { MARK_SHAPES, markColumns, markSize, timelineLanes, type TimelineBar } from "@/lib/orbit/investigator/overview-timeline";
import type { CareerView } from "@/lib/orbit/people/career";
import type { PapersView } from "@/lib/orbit/people/papers";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * Overview's drawing of the person's work over time (owner's design,
 * 2026-12-30): one mark for each paper, stacked by year and shaped by its
 * theme, with thin bars for grants and studies under them on the same
 * years. What is drawn comes from the same career line as the office's
 * profile (`buildCareer`); only the drawing is Overview's own.
 *
 * A mark is a button: selecting one chooses it, and the list beside the
 * drawing says what it is. The whole drawing is one stop for the Tab key,
 * walked with the arrow keys. A theme is told by its shape as well as its
 * colour, a shared grant by its hatching, a study by its outline, and a
 * cited record by its ring and its number.
 */
const rgbOf = (rgb: Rgb | null): string => (rgb ? `rgb(${rgb.join(",")})` : "rgb(var(--orbit-muted))");
const pct = (v: number): string => `${(v * 100).toFixed(2)}%`;

/** A theme's shape, by its place in the legend: circle, square, diamond, triangle. */
export const SHAPE = ["rounded-full", "rounded-[1px]", "rotate-45 scale-[.84] rounded-[1px]", "[clip-path:polygon(50%_0,100%_100%,0_100%)]"] as const;
const HATCH = "repeating-linear-gradient(135deg, rgb(var(--orbit-ground)) 0 2px, transparent 2px 6px)";
const RING = "z-[2] shadow-[0_0_0_2px_rgb(var(--orbit-ground)),0_0_0_3.5px_rgb(var(--orbit-ink))]";
const CHOSEN = "z-[3] shadow-[0_0_0_2px_rgb(var(--orbit-ground)),0_0_0_4.5px_rgb(var(--orbit-ink))]";
const mark = "absolute p-0 motion-safe:transition-[opacity,scale,box-shadow] motion-safe:duration-300 focus-visible:z-[4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-orbit-blue";
const badge = "pointer-events-none absolute m-px h-[15px] min-w-[15px] rounded-[8px] px-[3px] text-center text-[10.5px] font-bold leading-[15px] max-[760px]:h-[13px] max-[760px]:min-w-[13px] max-[760px]:text-[9.5px] max-[760px]:leading-[13px]";
const lane = "grid grid-cols-[76px_minmax(0,1fr)] border-t border-orbit-rule max-[760px]:grid-cols-1";
const laneName = "pt-2.5 text-[12px] font-semibold uppercase tracking-[0.07em] text-orbit-muted";
const gapNote = "absolute inset-0 m-0 flex items-center rounded-[6px] px-3 text-[13px] text-orbit-text";
const missing = "border border-dashed border-orbit-line [background-image:repeating-linear-gradient(135deg,rgb(var(--orbit-muted)/0.1)_0_6px,transparent_6px_14px)]";
const ROW = 20;

type Mark = { key: string; lane: "papers" | "grants" | "studies"; year: number | null; unsure?: boolean };
export type TimelineUnsure = { id: string; title: string; year: number };

/** The years after today, lightly shaded, with a dashed line where today is. */
function Future({ x }: { x: number }) {
  return <span aria-hidden="true" className="pointer-events-none absolute -bottom-2 -top-3 right-0 border-l border-dashed border-orbit-line bg-orbit-blue/[0.05]" style={{ left: pct(x) }} />;
}

export function OverviewTimeline({ career, papers, lit, order, picked, onPick, labels, tints, lanes: state, checked, unsure, onUnsure }: { career: CareerView; /** A grant of their own drawn in its theme's colour, by the bar's key: the leading theme among the papers that acknowledge it. A grant with none is drawn plain. */ tints: Readonly<Record<string, { color: string; name: string }>>; /** A mark's title and the person's part in it are read from here. */ papers: PapersView; /** The marks a chosen opportunity cites. Everything else is dimmed. */ lit: ReadonlySet<string> | null; /** The same marks in the order the list numbers them. */ order: readonly string[]; picked: string | null; onPick: (key: string) => void; /** The bars written beside, by key: "Your R01 ends Aug 2027". */ labels: Readonly<Record<string, string>>; lanes: { grants: "ready" | "none" | "missing"; studies: "ready" | "none" | "missing" }; /** When the record was last gathered: "Dec 28". */ checked: string | null; /** Papers that wait for the person's own answer, drawn over their year. */ unsure: readonly TimelineUnsure[]; onUnsure: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const axis = career.axis;
  const n = axis ? axis.last - axis.first + 1 : 1;
  const cols = markColumns(career.papers.max);
  const size = useMemo(() => markSize(Math.ceil(career.papers.max / cols) + (unsure.length ? 1 : 0)), [career.papers.max, cols, unsure.length]);
  /** Where the mark at place `i` of its year's stack stands: its column beside the year's middle, and its row from the bottom. */
  const spot = (year: number, i: number, lift = 0): CSSProperties => ({
    left: cols === 1 ? pct((year - (axis?.first ?? year) + 0.5) / n) : `calc(${pct((year - (axis?.first ?? year) + 0.5) / n)} + ${((i % cols) - (cols - 1) / 2).toFixed(1)} * (var(--mark) + 1.5px))`,
    bottom: `calc(var(--pitch) * ${Math.floor(i / cols)}${lift ? ` + ${lift}px` : ""})`,
    width: "var(--mark)",
    height: "var(--mark)",
    marginLeft: "calc(var(--mark) / -2)",
  });
  const drawn = useMemo(() => timelineLanes(career, labels, lit), [career, labels, lit]);
  const shapeOf = useMemo(() => new Map(career.legend.map((l, i) => [l.k, { shape: SHAPE[i % MARK_SHAPES]!, color: rgbOf(l.rgb), name: l.name }] as const)), [career.legend]);
  const paperOf = useMemo(() => new Map(papers.rows.map((r) => [r.pmid, r] as const)), [papers.rows]);

  // Papers that wait for an answer sit on top of their year's stack. One outside the years drawn is left to the question below.
  const waiting = useMemo(() => {
    if (!axis) return [];
    const top = new Map<number, number>();
    for (const d of career.papers.dashes) top.set(d.year, Math.max(top.get(d.year) ?? 0, d.i + 1));
    return unsure.flatMap((u) => {
      if (u.year < axis.first || u.year > axis.last) return [];
      // On a row of its own, over the year's last full row.
      const i = Math.ceil((top.get(u.year) ?? 0) / cols) * cols;
      top.set(u.year, i + cols);
      return [{ ...u, key: `w:${u.id}`, i }];
    });
  }, [axis, career.papers.dashes, unsure, cols]);

  // Every mark in the order the arrow keys walk them: the papers by year, then the grants and the studies from the left.
  const marks = useMemo<Mark[]>(() => {
    const byStart = (a: TimelineBar, b: TimelineBar) => a.x0 - b.x0 || a.row - b.row;
    return [
      ...career.papers.dashes.map((d): Mark => ({ key: d.key, lane: "papers", year: d.year })),
      ...waiting.map((w): Mark => ({ key: w.key, lane: "papers", year: w.year, unsure: true })),
      ...[...drawn.grants.bars].sort(byStart).map((b): Mark => ({ key: b.key, lane: "grants", year: null })),
      ...[...drawn.studies.bars].sort(byStart).map((b): Mark => ({ key: b.key, lane: "studies", year: null })),
    ];
  }, [career.papers.dashes, waiting, drawn]);
  const indexOf = useMemo(() => new Map(marks.map((m, i) => [m.key, i] as const)), [marks]);
  const at = Math.min(current, Math.max(0, marks.length - 1));
  const numberOf = useMemo(() => new Map(order.map((k, i) => [k, i + 1] as const)), [order]);

  // A record chosen in the list beside the drawing is where the arrow keys start from.
  useEffect(() => {
    const i = picked != null ? indexOf.get(picked) : undefined;
    if (i != null) setCurrent(i);
  }, [picked, indexOf]);

  const markAt = (target: EventTarget | null): number | null => {
    const el = target instanceof Element ? target.closest("[data-i]") : null;
    const i = el ? Number(el.getAttribute("data-i")) : NaN;
    return Number.isInteger(i) ? i : null;
  };
  const onFocus = (e: SyntheticEvent) => {
    const i = markAt(e.target);
    if (i != null) setCurrent(i);
  };
  const onKey = (e: KeyboardEvent) => {
    if (!marks.length || markAt(e.target) == null) return;
    const here = marks[at]!;
    const starts = marks.flatMap((m, i) => (i === 0 || marks[i - 1]!.lane !== m.lane ? [i] : []));
    const mine = starts.filter((i) => i <= at).pop() ?? 0;
    const year = (by: 1 | -1): number => {
      let i = at;
      while (marks[i + by] && marks[i + by]!.lane === here.lane && marks[i + by]!.year === here.year) i += by;
      return marks[i + by] && marks[i + by]!.lane === here.lane ? i + by : at;
    };
    let next: number | null = null;
    if (e.key === "ArrowRight") next = Math.min(marks.length - 1, at + 1);
    else if (e.key === "ArrowLeft") next = Math.max(0, at - 1);
    else if (e.key === "ArrowDown") next = starts.find((i) => i > at) ?? at;
    else if (e.key === "ArrowUp") next = starts.filter((i) => i < mine).pop() ?? at;
    else if (e.key === "PageDown") next = year(1);
    else if (e.key === "PageUp") next = year(-1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = marks.length - 1;
    if (next == null) return;
    e.preventDefault();
    if (next === at) return;
    setCurrent(next);
    box.current?.querySelector<HTMLElement>(`[data-i="${next}"]`)?.focus();
  };

  const cite = (key: string): string => (numberOf.has(key) ? ` Cited record ${numberOf.get(key)} of ${order.length}.` : "");
  const stateOf = (key: string): string => cn(lit ? (lit.has(key) ? RING : "opacity-[0.17]") : "", picked === key ? cn(CHOSEN, "opacity-100") : "");

  // The paper marks are made once for a choice, and not again for each key press elsewhere on the page.
  const dots = useMemo(() => {
    if (!axis) return null;
    return career.papers.dashes.map((d) => {
      const i = indexOf.get(d.key)!;
      const p = paperOf.get(d.pmid);
      const theme = shapeOf.get(d.themeK);
      const chosen = picked === d.key;
      const cited = lit?.has(d.key) ?? false;
      const num = numberOf.get(d.key);
      const title = p?.title ?? "A paper";
      const style = spot(d.year, d.i);
      return (
        <button key={d.key} type="button" data-i={i} data-mark={d.key} data-led={d.led || undefined} data-cited={cited || undefined} data-picked={chosen || undefined} aria-pressed={chosen} tabIndex={i === at ? 0 : -1} title={`${title} · ${d.year}`} aria-label={`${title}. Paper${theme ? ` on ${theme.name}` : ""}, ${d.year}.${p?.part ? ` ${p.part}.` : ""}${cite(d.key)}`} onClick={() => onPick(d.key)} className={cn(mark, "rounded-full after:absolute after:-inset-[2px] after:content-['']", stateOf(d.key), chosen ? "scale-150" : "")} style={style}>
          <i aria-hidden="true" className={cn("block size-full", theme?.shape ?? SHAPE[0])} style={{ background: theme?.color ?? rgbOf(null) }} />
          {num ? (
            <span aria-hidden="true" className={cn(badge, "bottom-full left-full bg-orbit-ink text-orbit-ground")}>
              {num}
            </span>
          ) : null}
        </button>
      );
    });
  }, [axis, career.papers.dashes, indexOf, paperOf, shapeOf, picked, lit, numberOf, n, at, onPick, order.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!axis) return null;

  const bar = (b: TimelineBar) => {
    const i = indexOf.get(b.key)!;
    const chosen = picked === b.key;
    const cited = lit?.has(b.key) ?? false;
    const num = numberOf.get(b.key);
    const look = b.kind === "own" ? "bg-orbit-text" : b.kind === "shared" ? "bg-orbit-muted" : "rounded-full border-[1.5px] border-orbit-text bg-transparent";
    const tint = b.kind === "own" ? tints[b.key] : undefined;
    const style: CSSProperties = { left: pct(b.x0), width: `max(6px, ${pct(b.x1 - b.x0)})`, top: b.row * ROW + (b.kind === "study" ? 3 : 4), ...(b.kind === "shared" ? { backgroundImage: HATCH } : {}), ...(tint ? { background: tint.color } : {}) };
    return (
      <button key={b.key} type="button" data-i={i} data-mark={b.key} data-bar={b.kind} data-theme={tint?.name} data-cited={cited || undefined} data-picked={chosen || undefined} aria-pressed={chosen} tabIndex={i === at ? 0 : -1} title={`${b.title} · ${b.meta}${tint ? ` · ${tint.name}` : ""}`} aria-label={`${b.title}. ${b.kind === "own" ? "Your grant" : b.kind === "shared" ? "Shared grant" : "Study"}${tint ? `, mostly on ${tint.name}` : ""}. ${b.meta}.${cite(b.key)}`} onClick={() => onPick(b.key)} className={cn(mark, "h-[10px] min-w-[6px] rounded-[3px] after:absolute after:inset-x-0 after:-inset-y-[5px] after:content-['']", look, stateOf(b.key))} style={style}>
        {num ? (
          <span aria-hidden="true" className={cn(badge, "-left-[7px] bottom-full bg-orbit-ink text-orbit-ground")}>
            {num}
          </span>
        ) : null}
      </button>
    );
  };
  const barLabel = (b: TimelineBar) =>
    b.label ? (
      <span key={`l:${b.key}`} aria-hidden="true" data-bar-label={b.key} className={cn("pointer-events-none absolute whitespace-nowrap px-2 text-[12px] leading-4 text-orbit-text motion-safe:transition-opacity motion-safe:duration-300 max-[760px]:hidden", lit && !lit.has(b.key) && picked !== b.key ? "opacity-[0.17]" : "")} style={{ top: b.row * ROW + 1, ...(b.label.side === "right" ? { left: pct(b.x1) } : { right: pct(1 - b.x0), textAlign: "right" }) }}>
        {b.label.text}
      </span>
    ) : null;

  const wide = n <= 22 ? 1 : n <= 44 ? 2 : 5;
  const years = Array.from({ length: n }, (_, i) => axis.first + i).filter((y) => y % wide === 0);
  const vars = { "--pw": `${size.wide.pitch}px`, "--mw": `${size.wide.mark}px`, "--lw": `${size.wide.lane}px`, "--pn": `${size.narrow.pitch}px`, "--mn": `${size.narrow.mark}px`, "--ln": `${size.narrow.lane}px` } as CSSProperties;
  const was = checked ? ` was checked on ${checked}` : " was checked";

  return (
    <>
      <div ref={box} data-career-box role="group" aria-label="Your work over time. Arrow keys move between the marks, and up and down between papers, grants and studies. Page Up and Page Down move a year at a time among the papers. Select a mark to see what it is." onFocus={onFocus} onKeyDown={onKey} className="[--lane:var(--lw)] [--mark:var(--mw)] [--pitch:var(--pw)] max-[760px]:[--lane:var(--ln)] max-[760px]:[--mark:var(--mn)] max-[760px]:[--pitch:var(--pn)]" style={vars}>
        <div className={lane} data-lane="papers">
          <div className={laneName}>Papers</div>
          <div className="relative mb-2 mt-3" style={{ height: "var(--lane)" }}>
            <Future x={axis.today.x} />
            {/* Beside the line for today, on the side of the years to come, where no mark is drawn. */}
            <span aria-hidden="true" data-career-today className={cn("absolute -top-[9px] whitespace-nowrap text-[11.5px] text-orbit-text", axis.today.x <= 0.9 ? "pl-1.5" : "-translate-x-full pr-1.5")} style={{ left: pct(axis.today.x) }}>
              Today
            </span>
            {dots}
            {waiting.map((w) => {
              const i = indexOf.get(w.key)!;
              return (
                <button key={w.key} type="button" data-i={i} data-mark={w.key} data-unsure tabIndex={i === at ? 0 : -1} title={`${w.title} · ${w.year} · needs your answer`} aria-label={`${w.title}. ${w.year}. Needs your answer: is this paper yours?`} onClick={onUnsure} className={cn(mark, "scale-[1.3] rounded-full border-[1.5px] border-dashed border-orbit-ink after:absolute after:-inset-[2px] after:content-['']", lit ? "opacity-[0.17]" : "")} style={{ ...spot(w.year, w.i, 3), left: pct((w.year - axis.first + 0.5) / n) }}>
                  <span aria-hidden="true" className={cn(badge, "bottom-full left-full bg-orbit-ground text-orbit-ink shadow-[inset_0_0_0_1px_rgb(var(--orbit-ink))]")}>
                    ?
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className={lane} data-lane="grants" data-lane-state={state.grants}>
          <div className={laneName}>Grants</div>
          <div className="relative mb-2 mt-3" style={{ height: drawn.grants.rows ? drawn.grants.rows * ROW + 4 : 44 }}>
            <Future x={axis.today.x} />
            {drawn.grants.bars.map(bar)}
            {drawn.grants.bars.map(barLabel)}
            {state.grants === "missing" ? (
              <p className={cn(gapNote, missing)}>
                <span>Not loaded yet. NIH RePORTER has not been checked for you, so this is missing, not zero.</span>
              </p>
            ) : !drawn.grants.rows ? (
              <p className={gapNote}>
                <span>{state.grants === "none" ? `None on record. NIH RePORTER${was}.` : "No grant on your record has a date, so none is drawn. They are listed in Funding."}</span>
              </p>
            ) : null}
          </div>
        </div>

        <div className={lane} data-lane="studies" data-lane-state={state.studies}>
          <div className={laneName}>Studies</div>
          <div className="relative mb-2 mt-3" style={{ height: drawn.studies.rows ? drawn.studies.rows * ROW - 2 : 44 }}>
            <Future x={axis.today.x} />
            {drawn.studies.bars.map(bar)}
            {state.studies === "missing" ? (
              <p className={cn(gapNote, missing)}>
                <span>Not loaded yet. ClinicalTrials.gov has not been checked for you, so this is missing, not zero.</span>
              </p>
            ) : !drawn.studies.rows ? (
              <p className={gapNote}>
                <span>{state.studies === "none" ? `None on record. ClinicalTrials.gov${was}.` : "No study on your record has a date, so none is drawn. They are listed in Research."}</span>
              </p>
            ) : null}
          </div>
        </div>

        <div className={cn(lane, "max-[760px]:border-t")} aria-hidden="true">
          <div className="max-[760px]:hidden" />
          <div className="relative mt-2 h-[18px]">
            {years.map((y) => (
              <span key={y} className={cn("absolute top-0 -translate-x-1/2 text-[11.5px] tabular-nums text-orbit-muted", y % 5 === 0 ? "" : "max-[760px]:hidden")} style={{ left: pct((y - axis.first + 0.5) / n) }}>
                {y}
              </span>
            ))}
          </div>
        </div>
      </div>

      <ul data-career-legend aria-label="What the marks mean" className="mt-4 flex list-none flex-wrap gap-x-[18px] gap-y-1.5 p-0 text-[13px] text-orbit-text">
        {career.legend.map((t, i) => (
          <li key={t.k} className="inline-flex items-center gap-[7px]">
            <i aria-hidden="true" className={cn("inline-block size-[9px] flex-none", SHAPE[i % MARK_SHAPES])} style={{ background: rgbOf(t.rgb) }} />
            {t.name}
          </li>
        ))}
        <li className="inline-flex items-center gap-[7px]">
          <i aria-hidden="true" className="inline-block h-2 w-[18px] flex-none rounded-[2px] bg-orbit-text" />
          Your grant
        </li>
        <li className="inline-flex items-center gap-[7px]">
          <i aria-hidden="true" className="inline-block h-2 w-[18px] flex-none rounded-[2px] bg-orbit-muted" style={{ backgroundImage: HATCH }} />
          Shared grant
        </li>
        <li className="inline-flex items-center gap-[7px]">
          <i aria-hidden="true" className="inline-block h-[9px] w-[18px] flex-none rounded-full border-[1.5px] border-orbit-text" />
          Study
        </li>
        {waiting.length ? (
          <li className="inline-flex items-center gap-[7px]">
            <i aria-hidden="true" className="inline-block size-[9px] flex-none rounded-full border-[1.5px] border-dashed border-orbit-ink" />
            Needs your answer
          </li>
        ) : null}
      </ul>
      {Object.keys(tints).length ? (
        <p data-grant-tint-note className="mt-2 flex max-w-[86ch] items-center gap-2 text-[13px] leading-[1.45] text-orbit-muted">
          What a grant’s colour means
          <HelpMark about="What a grant’s colour means">
            A grant of yours is drawn in the colour of the leading theme among the papers that acknowledge it. A grant drawn plain has no leading theme yet.
          </HelpMark>
        </p>
      ) : null}
      {drawn.grants.more || drawn.studies.more ? (
        <p data-career-more className="mt-2 text-[13px] text-orbit-muted">
          {[drawn.grants.more ? `${drawn.grants.more} more ${drawn.grants.more === 1 ? "grant is" : "grants are"} listed in Funding` : null, drawn.studies.more ? `${drawn.studies.more} more ${drawn.studies.more === 1 ? "study is" : "studies are"} listed in Research` : null].filter(Boolean).join(", and ")}
          . There was no room to draw {drawn.grants.more + drawn.studies.more === 1 ? "it" : "them"} here.
        </p>
      ) : null}
    </>
  );
}
