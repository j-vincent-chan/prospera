"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode, type SyntheticEvent } from "react";
import { quiet } from "@/components/orbit/opportunity/styles";
import { body, columnHead, partHead, small } from "@/components/orbit/people/profile-parts";
import type { Rgb } from "@/lib/orbit/atlas/geometry";
import { dashSize, shownBars, type CareerLaneId, type CareerView } from "@/lib/orbit/people/career";
import type { PapersView } from "@/lib/orbit/people/papers";
import { cn } from "@/lib/utils/cn";

/**
 * The career line's drawing and the list of the same facts, for the two
 * pages that show them: the office's profile of a person
 * (`person-career.tsx`) and the person's own My research. What is drawn and
 * where comes from the server (`buildCareer`), so both pages draw one
 * record the same way. The words that name the person are handed in.
 */
const ROW = 30;
const rgbOf = (rgb: Rgb | null): string => (rgb ? `rgb(${rgb.join(",")})` : "rgb(var(--orbit-muted))");
const pct = (v: number): string => `${(v * 100).toFixed(3)}%`;

/** How a bar of each lane is drawn. The lane's name beside it says what it is, so the look is never the only sign. */
/** The mark that is chosen: a heavier outline than a cited one, so it is told apart without colour. */
const PICKED = "z-20 outline outline-[3px] outline-offset-2 outline-orbit-ink";

const BAR_LOOK: Record<CareerLaneId, string> = {
  own: "bg-orbit-blue/30 text-orbit-ink",
  programs: "border border-orbit-line text-orbit-text",
  studies: "border border-orbit-mint/50 bg-orbit-mint/10 text-orbit-text",
};

/** One mark of the drawing, in the order the arrow keys walk them. */
type Mark = { key: string; lane: "papers" | CareerLaneId; year: number | null; title: string; meta: string; href: string | null };

const lane = "grid gap-x-4 gap-y-1 min-[1000px]:grid-cols-[170px_minmax(0,1fr)]";
const laneLabel = "sticky left-0 flex w-max flex-col min-[1000px]:static min-[1000px]:w-auto min-[1000px]:justify-center min-[1000px]:py-1.5";

/** The year lines, the line for today and the shaded years after it, behind one lane's marks. */
function Backdrop({ axis }: { axis: NonNullable<CareerView["axis"]> }) {
  const n = axis.last - axis.first + 1;
  return (
    <>
      <span aria-hidden="true" className="absolute inset-y-0 right-0 bg-orbit-raised/60" style={{ left: pct(axis.today.x) }} />
      {axis.ticks.map((y) => (
        <span key={y} aria-hidden="true" className="absolute inset-y-0 w-px bg-orbit-rule" style={{ left: pct((y - axis.first) / n) }} />
      ))}
      <span aria-hidden="true" className="absolute inset-y-0 w-px bg-orbit-ink/70" style={{ left: pct(axis.today.x) }} />
    </>
  );
}

/** The same facts as the drawing, in words: papers by year, then every grant, program and study. With too few records to draw, this is all there is. */
export function CareerList({ list, alone, rest = "under Research" }: { list: CareerView["list"]; alone: boolean; /** Where the papers past the named ones are. */ rest?: string }) {
  return (
    <div className="flex flex-col gap-5 pb-2">
      {!alone && list.years.length ? (
        <table className="w-full max-w-[420px] border-separate border-spacing-0">
          <caption className="sr-only">Papers by year</caption>
          <thead>
            <tr>
              {["Year", "Papers", "Led"].map((h) => (
                <th key={h} scope="col" className={columnHead}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.years.map((y) => (
              <tr key={y.year}>
                <th scope="row" className="border-b border-orbit-rule py-1.5 pr-4 text-left font-orbit-mono text-[13px] font-medium text-orbit-text">
                  {y.year}
                </th>
                <td className="border-b border-orbit-rule py-1.5 pr-4 text-[14px] text-orbit-text">{y.papers}</td>
                <td className="border-b border-orbit-rule py-1.5 pr-4 text-[14px] text-orbit-text">{y.led}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {list.items.length ? (
        <ul className="flex flex-col">
          {list.items.map((item) => (
            <li key={item.key} data-career-item={item.key} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-orbit-rule py-2 text-[14px] text-orbit-text">
              <span className={cn(partHead, "w-[140px] flex-none")}>{item.kind}</span>
              <span className="flex min-w-0 flex-[1_1_320px] flex-col gap-0.5">
                {item.href ? (
                  <a href={item.href} target="_blank" rel="noopener noreferrer" className="text-orbit-ink hover:underline hover:underline-offset-4 max-[900px]:inline-flex max-[900px]:min-h-[44px] max-[900px]:items-center">
                    {item.title}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : (
                  <span className="text-orbit-ink">{item.title}</span>
                )}
                <span className={small}>{item.meta}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {list.papersMore ? <p className={small}>{`${list.papersMore.toLocaleString("en-US")} more ${list.papersMore === 1 ? "paper is" : "papers are"} ${rest}.`}</p> : null}
    </div>
  );
}

export type CareerWords = {
  /** "Maya led it.", read out on a paper they led. */
  led: string;
  /** Read out on a mark that is lit. */
  cited: string;
  /** What gold means, in the legend. */
  gold: string;
};

/**
 * The drawing: one stop for the Tab key, walked with the arrow keys. With
 * `lit`, the marks named are outlined and everything else is dimmed; with
 * `theme`, the papers of the other themes are dimmed.
 */
export function CareerDrawing({ career, papers, lit, theme = null, said, words, about, picked = null, onPick, hint = "Point at a dash or a bar to read it. Select it to open its source." }: { career: CareerView; /** A dash's title and the person's part in it are read from here. */ papers: PapersView; lit: ReadonlySet<string> | null; theme?: number | null; /** What is said about the marks that are lit. */ said: string | null; words: CareerWords; /** More to say about the mark that is shown. */ about?: (key: string) => ReactNode; /** With `onPick`, selecting a mark chooses it and does not open its source: the page shows what it is, and offers the source there. `picked` is the one chosen. */ picked?: string | null; onPick?: (key: string) => void; /** What is said under the drawing while no mark is shown. */ hint?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const touch = useRef(false);
  const [shown, setShown] = useState<number | null>(null);
  const [current, setCurrent] = useState(0);

  const axis = career.axis;
  const size = dashSize(career.papers.max);
  const lanes = useMemo(() => career.lanes.map((l) => ({ lane: l, ...shownBars(l, lit) })), [career.lanes, lit]);

  // Every mark in the order the arrow keys walk them: the papers by year, then each lane's bars from the left.
  const marks = useMemo<Mark[]>(() => {
    const paperOf = new Map(papers.rows.map((r) => [r.pmid, r] as const));
    const out: Mark[] = career.papers.dashes.map((d) => {
      const p = paperOf.get(d.pmid);
      return { key: d.key, lane: "papers", year: d.year, title: p?.title ?? "A paper", meta: [d.year, p?.part, p?.theme].filter(Boolean).join(" · "), href: `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(d.pmid)}/` };
    });
    for (const l of lanes) for (const b of [...l.bars].sort((a, c) => (a.x0 ?? 0) - (c.x0 ?? 0) || a.at - c.at)) out.push({ key: b.key, lane: l.lane.id, year: null, title: b.title, meta: b.meta, href: b.href });
    return out;
  }, [career.papers.dashes, papers.rows, lanes]);
  const indexOf = useMemo(() => new Map(marks.map((m, i) => [m.key, i] as const)), [marks]);
  const at = Math.min(current, Math.max(0, marks.length - 1));

  // On a narrow screen the drawing scrolls inside its own box, and opens with today in view.
  useEffect(() => {
    const el = box.current;
    if (!el || !axis || el.scrollWidth <= el.clientWidth) return;
    el.scrollLeft = Math.max(0, axis.today.x * el.scrollWidth - el.clientWidth * 0.7);
  }, [axis]);

  // A mark chosen from outside the drawing (the list beside it) is the one read out here, and is brought into view where the drawing scrolls sideways.
  useEffect(() => {
    const i = picked != null ? indexOf.get(picked) : undefined;
    if (i == null) return;
    setCurrent(i);
    setShown(i);
    const el = box.current;
    const mark = el?.querySelector<HTMLElement>(`[data-i="${i}"]`);
    if (!el || !mark || el.scrollWidth <= el.clientWidth) return;
    const left = mark.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    if (left < el.scrollLeft + 24 || left > el.scrollLeft + el.clientWidth - 24) el.scrollLeft = Math.max(0, left - el.clientWidth / 2);
  }, [picked, indexOf]);

  const markAt = (target: EventTarget | null): number | null => {
    const el = target instanceof Element ? target.closest("[data-i]") : null;
    const i = el ? Number(el.getAttribute("data-i")) : NaN;
    return Number.isInteger(i) ? i : null;
  };
  const focusMark = (i: number) => {
    setCurrent(i);
    setShown(i);
    box.current?.querySelector<HTMLElement>(`[data-i="${i}"]`)?.focus();
  };
  const onOver = (e: MouseEvent) => {
    const i = markAt(e.target);
    if (i != null) setShown(i);
  };
  const onFocus = (e: SyntheticEvent) => {
    const i = markAt(e.target);
    if (i == null) return;
    setCurrent(i);
    setShown(i);
  };
  // By touch there is no pointing: the first tap on a mark shows its title, and the second opens it.
  const onClick = (e: MouseEvent) => {
    const i = markAt(e.target);
    if (i != null && onPick) {
      setCurrent(i);
      setShown(i);
      onPick(marks[i]!.key);
      return;
    }
    if (i == null || !touch.current || shown === i) return;
    e.preventDefault();
    setCurrent(i);
    setShown(i);
  };
  const onKey = (e: KeyboardEvent) => {
    if (!marks.length || markAt(e.target) == null) return;
    const here = marks[at]!;
    // Where each lane starts, in the order the lanes are drawn.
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
    if (next !== at) focusMark(next);
  };

  const n = axis ? axis.last - axis.first + 1 : 1;
  const themeColor = useMemo(() => new Map(career.legend.map((l) => [l.k, rgbOf(l.rgb)] as const)), [career.legend]);

  // The marks are made once for a choice of notice, and not again each time one is pointed at.
  const dashes = useMemo(() => {
    if (!axis) return null;
    return career.papers.dashes.map((d) => {
      const i = indexOf.get(d.key)!;
      const m = marks[i]!;
      const cited = lit?.has(d.key) ?? false;
      const style: CSSProperties = {
        left: `calc(${pct((d.year - axis.first) / n)} + 1px)`,
        width: `calc(${pct(1 / n)} - 2px)`,
        bottom: d.i * size.pitch,
        height: cited ? Math.max(5, size.height) : size.height,
        background: themeColor.get(d.themeK) ?? rgbOf(null),
        opacity: lit ? (cited ? 1 : 0.14) : theme != null && d.themeK !== theme ? 0.14 : d.led ? 1 : 0.42,
      };
      const chosen = picked === d.key;
      if (chosen) Object.assign(style, { opacity: 1, height: Math.max(5, size.height) });
      const label = `${m.title}. ${m.meta}.${d.led ? ` ${words.led}` : ""}${cited ? ` ${words.cited}` : ""}`;
      const look = cn("absolute block min-w-[2px] rounded-[1px] focus-visible:z-20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-orbit-ink", chosen ? PICKED : cited ? "z-10 outline outline-1 outline-offset-1 outline-orbit-ink" : "");
      // Where selecting a mark chooses it, the mark is a button, and what is chosen is said as pressed.
      if (onPick) return <button key={d.key} type="button" data-i={i} data-mark={d.key} data-led={d.led || undefined} data-cited={cited || undefined} data-picked={chosen || undefined} aria-pressed={chosen} tabIndex={i === at ? 0 : -1} aria-label={label} className={cn(look, "cursor-pointer p-0")} style={style} />;
      return <a key={d.key} href={m.href ?? undefined} target="_blank" rel="noopener noreferrer" data-i={i} data-mark={d.key} data-led={d.led || undefined} data-cited={cited || undefined} tabIndex={i === at ? 0 : -1} aria-label={`${label} Opens in a new tab.`} className={look} style={style} />;
    });
  }, [axis, career.papers.dashes, indexOf, marks, lit, n, size.pitch, size.height, themeColor, at, words.led, words.cited, theme, picked, onPick]);

  const shownMark = shown != null ? (marks[shown] ?? null) : null;

  if (!axis) return null;
  return (
        <>
          {/* On a narrow screen the drawing keeps a readable width and scrolls inside this box. The page itself never scrolls sideways. */}
          <div ref={box} data-career-box role="group" aria-label={`${career.heading}. Arrow keys move between the marks, and up and down between the lanes. Page Up and Page Down move a year at a time among the papers.`} className="overflow-x-auto pb-2" onMouseOver={onOver} onFocus={onFocus} onClick={onClick} onKeyDown={onKey} onPointerDown={(e) => (touch.current = e.pointerType === "touch")}>
            <div className="flex min-w-[680px] flex-col">
              <div className={lane}>
                <span className="max-[999px]:hidden" />
                <div className="relative h-6">
                  <span data-career-today className={cn("absolute top-0 whitespace-nowrap font-orbit-mono text-[13px] text-orbit-text", axis.today.x > 0.55 ? "pr-2" : "pl-2")} style={axis.today.x > 0.55 ? { right: pct(1 - axis.today.x) } : { left: pct(axis.today.x) }}>
                    {axis.today.label}
                  </span>
                </div>
              </div>

              <div className={lane} data-lane="papers">
                <p className={laneLabel}>
                  <span className="text-[14px] font-semibold text-orbit-ink">{career.papers.label}</span>
                  <span className={small}>{career.papers.sub}</span>
                </p>
                <div className="relative" style={{ minHeight: size.lane + 14 }}>
                  <Backdrop axis={axis} />
                  <div className="absolute inset-x-0 bottom-2" style={{ height: size.lane }}>
                    {dashes}
                  </div>
                </div>
              </div>

              {lanes.map((l) => (
                <div key={l.lane.id} className={lane} data-lane={l.lane.id}>
                  <p className={cn(laneLabel, "pt-2 min-[1000px]:pt-0")}>
                    <span className="text-[14px] font-semibold text-orbit-ink">{l.lane.label}</span>
                    <span className={small}>{l.lane.sub}</span>
                    {l.lane.more ? <span data-lane-more className={small}>{`and ${l.lane.more} more, in the list below`}</span> : null}
                  </p>
                  <div className="relative" style={{ minHeight: l.rows * ROW + 8 }}>
                    <Backdrop axis={axis} />
                    {l.bars.map((b) => {
                      const i = indexOf.get(b.key)!;
                      const cited = lit?.has(b.key) ?? false;
                      const chosen = picked === b.key;
                      const style: CSSProperties = { left: pct(b.x0 ?? 0), width: `max(6px, ${pct((b.x1 ?? 0) - (b.x0 ?? 0))})`, top: b.at * ROW + 4, height: ROW - 6, opacity: lit && !cited && !chosen ? 0.22 : 1 };
                      const look = cn("absolute block overflow-hidden rounded-[4px] [container-type:inline-size] focus-visible:z-20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-orbit-ink", b.gold ? "bg-orbit-gold font-semibold text-orbit-ground" : BAR_LOOK[l.lane.id], chosen ? PICKED : cited ? "z-10 outline outline-2 outline-offset-1 outline-orbit-ink" : "");
                      const text = (
                        // The label is cut to fit its bar, and left off a bar too short to hold a word. The title shows under the drawing either way.
                        <span aria-hidden="true" className="block truncate px-2 text-[13px] leading-[24px] [@container(max-width:52px)]:hidden">
                          {b.label}
                        </span>
                      );
                      const label = `${b.title}. ${b.meta}.${b.gold ? " Ends within a year." : ""}${cited ? ` ${words.cited}` : ""}`;
                      if (onPick)
                        return (
                          <button key={b.key} type="button" data-i={i} data-mark={b.key} data-gold={b.gold || undefined} data-cited={cited || undefined} data-picked={chosen || undefined} aria-pressed={chosen} tabIndex={i === at ? 0 : -1} aria-label={label} className={cn(look, "cursor-pointer p-0 text-left")} style={style}>
                            {text}
                          </button>
                        );
                      return b.href ? (
                        <a key={b.key} href={b.href} target="_blank" rel="noopener noreferrer" data-i={i} data-mark={b.key} data-gold={b.gold || undefined} data-cited={cited || undefined} tabIndex={i === at ? 0 : -1} aria-label={`${label} Opens in a new tab.`} className={look} style={style}>
                          {text}
                        </a>
                      ) : (
                        // A mark with no source to open is still read with the arrow keys.
                        <span key={b.key} role="img" data-i={i} data-mark={b.key} data-gold={b.gold || undefined} data-cited={cited || undefined} tabIndex={i === at ? 0 : -1} aria-label={label} className={look} style={style}>
                          {text}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div className={lane} aria-hidden="true">
                <span className="max-[999px]:hidden" />
                <div className="relative h-7 overflow-hidden border-t border-orbit-rule">
                  {axis.ticks
                    .filter((y) => (y - axis.first) / n < 0.96)
                    .map((y) => (
                      <span key={y} className="absolute top-1 pl-1 font-orbit-mono text-[13px] text-orbit-muted" style={{ left: pct((y - axis.first) / n) }}>
                        {y}
                      </span>
                    ))}
                </div>
              </div>
            </div>
          </div>

          <p data-career-readout className="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-orbit-text">
            {shownMark ? (
              <>
                <span className="font-semibold text-orbit-ink">{shownMark.title}</span>
                <span className="text-orbit-muted">{shownMark.meta}</span>
                {shownMark.href ? (
                  <a href={shownMark.href} target="_blank" rel="noopener noreferrer" className={quiet}>
                    Open it<span className="sr-only">: {shownMark.title} (opens in a new tab)</span>
                  </a>
                ) : null}
                {about?.(shownMark.key)}
              </>
            ) : (
              <span className="text-orbit-muted">{hint}</span>
            )}
          </p>

          {said ? (
            <p data-career-lit role="status" className={body}>
              {said}
            </p>
          ) : null}

          <ul data-career-legend aria-label="What the colours mean" className="flex flex-wrap gap-x-6 gap-y-1.5">
            {career.legend.map((t) => (
              <li key={t.k} className="flex items-center gap-2 text-[14px] text-orbit-text">
                <span aria-hidden="true" className="h-[5px] w-4 flex-none rounded-[1px]" style={{ background: rgbOf(t.rgb) }} />
                {t.name}
                <span className="font-orbit-mono text-[13px] text-orbit-muted">{t.count}</span>
              </li>
            ))}
            {career.gold ? (
              <li className="flex items-center gap-2 text-[14px] text-orbit-text">
                <span aria-hidden="true" className="h-3 w-4 flex-none rounded-[2px] bg-orbit-gold" />
                {words.gold}
              </li>
            ) : null}
          </ul>
        </>
  );
}
