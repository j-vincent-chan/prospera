"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type SyntheticEvent } from "react";
import { button, quiet } from "@/components/orbit/opportunity/styles";
import { PersonEvidence, type EvidenceOf } from "@/components/orbit/people/person-evidence";
import { partHead, RaiseEvidence, useRaiseDetails } from "@/components/orbit/people/person-raise";
import { body, cellLabel, columnHead, h2, small } from "@/components/orbit/people/profile-parts";
import { TierMark } from "@/components/orbit/tier-mark";
import type { Rgb } from "@/lib/orbit/atlas/geometry";
import { dashSize, litSentence, shownBars, type CareerLaneId, type CareerView } from "@/lib/orbit/people/career";
import type { DirectionCard, DirectionView } from "@/lib/orbit/people/direction";
import type { PapersView } from "@/lib/orbit/people/papers";
import { dateLine, type RaiseRow, type RaiseView } from "@/lib/orbit/people/raise";
import type { ResearchView } from "@/lib/orbit/people/research";
import { cn } from "@/lib/utils/cn";

const ROW = 30;
const rgbOf = (rgb: Rgb | null): string => (rgb ? `rgb(${rgb.join(",")})` : "rgb(var(--orbit-muted))");
const pct = (v: number): string => `${(v * 100).toFixed(3)}%`;

/** How a bar of each lane is drawn. The lane's name beside it says what it is, so the look is never the only sign. */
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
function CareerList({ list, alone }: { list: CareerView["list"]; alone: boolean }) {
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
      {list.papersMore ? <p className={small}>{`${list.papersMore.toLocaleString("en-US")} more ${list.papersMore === 1 ? "paper is" : "papers are"} under Research.`}</p> : null}
    </div>
  );
}

/**
 * The career line (profile spec, section 9): every dated paper, grant,
 * shared program and study of one person on one time axis, and "Read the
 * record against" a notice.
 *
 * The server decides what is drawn, where, and every word (`buildCareer`).
 * This screen draws it and does three things of its own: it shows the title
 * of the mark that is pointed at or focused, walks the marks with the arrow
 * keys (the drawing is one stop for the Tab key, not six hundred), and when a
 * notice is chosen dims everything its stored answer does not cite.
 *
 * The block under the drawing is a short summary of the stored answer. "Read
 * evidence" opens the whole of it in the panel the notice's own page uses,
 * and that is the only place here where anything is decided or written.
 */
export function PersonCareer({
  career,
  papers,
  raise,
  personId,
  personName,
  firstName,
  community,
  notice,
  onNotice,
  onCompare,
}: {
  career: CareerView;
  /** The papers of the Research section: a dash's title and the person's part in it are read from here. */
  papers: PapersView;
  raise: RaiseView;
  personId: string;
  personName: string;
  firstName: string;
  community: string | null;
  /** The notice the record is read against. Null: everything. */
  notice: string | null;
  onNotice: (id: string | null) => void;
  /** Opens Opportunities, where the notices stand side by side. */
  onCompare: () => void;
}) {
  const headingId = useId();
  const panelId = useId();
  const box = useRef<HTMLDivElement>(null);
  const touch = useRef(false);
  const [shown, setShown] = useState<number | null>(null);
  const [current, setCurrent] = useState(0);
  const { details, ask } = useRaiseDetails(personId, firstName, community);
  const [reading, setReading] = useState<EvidenceOf | null>(null);

  const chosen = notice != null && career.offered.some((o) => o.opportunityId === notice) ? notice : null;
  const lit = useMemo(() => (chosen ? new Set(career.lit[chosen] ?? []) : null), [chosen, career.lit]);
  const row = useMemo<RaiseRow | null>(() => {
    if (!chosen) return null;
    for (const g of raise.groups) for (const r of g.rows) if (r.opportunityId === chosen) return r;
    return null;
  }, [chosen, raise.groups]);

  // The evidence for the chosen notice is asked for once each time a notice is chosen, as it is for an opened row under
  // Opportunities. A read that fails is said, and is not tried again until the notice is chosen again.
  const asking = useRef(ask);
  asking.current = ask;
  const rowId = row?.opportunityId ?? null;
  useEffect(() => {
    if (row) asking.current(row);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the notice, not on the row object or the changing reader
  }, [rowId]);

  const axis = career.axis;
  const drawing = career.mode === "drawing" && axis != null;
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
        opacity: lit ? (cited ? 1 : 0.14) : d.led ? 1 : 0.42,
      };
      return <a key={d.key} href={m.href ?? undefined} target="_blank" rel="noopener noreferrer" data-i={i} data-mark={d.key} data-led={d.led || undefined} data-cited={cited || undefined} tabIndex={i === at ? 0 : -1} aria-label={`${m.title}. ${m.meta}.${d.led ? ` ${firstName} led it.` : ""}${cited ? " Cited for the chosen notice." : ""} Opens in a new tab.`} className={cn("absolute block min-w-[2px] rounded-[1px] focus-visible:z-20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-orbit-ink", cited ? "z-10 outline outline-1 outline-offset-1 outline-orbit-ink" : "")} style={style} />;
    });
  }, [axis, career.papers.dashes, indexOf, marks, lit, n, size.pitch, size.height, themeColor, at, firstName]);

  const shownMark = shown != null ? (marks[shown] ?? null) : null;

  return (
    <section aria-labelledby={headingId} data-career={career.mode} data-lit={chosen ?? undefined} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-1.5">
          <h2 id={headingId} className={h2}>
            {career.heading}
          </h2>
          <p className={cn(body, "max-w-[80ch]")}>{career.sentence}</p>
        </div>
        {drawing && career.offered.length ? (
          <label className="flex w-[min(100%,380px)] flex-none flex-col gap-1 text-[14px] text-orbit-muted">
            <span>{`Read ${firstName}’s record against`}</span>
            <select data-career-notice value={chosen ?? ""} onChange={(e) => onNotice(e.target.value || null)} className="min-h-[44px] w-full cursor-pointer rounded-[7px] border border-orbit-line bg-orbit-ground px-3 py-2 text-[15px] font-medium text-orbit-ink">
              <option value="">Everything</option>
              {career.offered.map((o) => (
                <option key={o.opportunityId} value={o.opportunityId}>
                  {o.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      {drawing && axis ? (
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
                      const style: CSSProperties = { left: pct(b.x0 ?? 0), width: `max(6px, ${pct((b.x1 ?? 0) - (b.x0 ?? 0))})`, top: b.at * ROW + 4, height: ROW - 6, opacity: lit && !cited ? 0.22 : 1 };
                      const look = cn("absolute block overflow-hidden rounded-[4px] [container-type:inline-size] focus-visible:z-20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-orbit-ink", b.gold ? "bg-orbit-gold font-semibold text-orbit-ground" : BAR_LOOK[l.lane.id], cited ? "z-10 outline outline-2 outline-offset-1 outline-orbit-ink" : "");
                      const text = (
                        // The label is cut to fit its bar, and left off a bar too short to hold a word. The title shows under the drawing either way.
                        <span aria-hidden="true" className="block truncate px-2 text-[13px] leading-[24px] [@container(max-width:52px)]:hidden">
                          {b.label}
                        </span>
                      );
                      const label = `${b.title}. ${b.meta}.${b.gold ? " Ends within a year." : ""}${cited ? " Cited for the chosen notice." : ""}`;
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
                <div className="relative h-7 border-t border-orbit-rule">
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
              </>
            ) : (
              <span className="text-orbit-muted">Point at a dash or a bar to read it. Select it to open its source.</span>
            )}
          </p>

          {chosen ? (
            <p data-career-lit role="status" className={body}>
              {litSentence(lit?.size ?? 0)}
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
                {`A grant of ${firstName}’s own that ends within a year`}
              </li>
            ) : null}
          </ul>
        </>
      ) : null}

      {career.notes.map((note) => (
        <p key={note} data-career-note className={small}>
          {note}
        </p>
      ))}

      {row ? (
        <section id={panelId} data-career-panel={row.opportunityId} aria-label={`${row.title}: what the stored answer says`} className="flex flex-col gap-5 rounded-[12px] bg-orbit-raised px-[clamp(18px,3vw,32px)] py-[clamp(18px,2.6vw,28px)]">
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5">
            <h3 className="min-w-0 font-orbit-serif text-[21px] font-[500] leading-[1.3] text-orbit-ink">
              <Link href={row.href} className="hover:underline hover:underline-offset-4">
                {row.title}
              </Link>
            </h3>
            <TierMark tier={row.tier} explain={false} />
            <span className={cn("text-[13px]", row.short ? "text-orbit-amber" : "text-orbit-muted")}>{dateLine(row)}</span>
          </div>
          {row.why ? (
            <div className="flex max-w-[80ch] flex-col gap-1.5">
              <h4 className={partHead}>Why it could work</h4>
              <p className="text-[15px] leading-[1.55] text-orbit-text">{row.why}</p>
            </div>
          ) : null}
          <RaiseEvidence row={row} loaded={details[row.opportunityId]} />
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <button type="button" className={button} onClick={onCompare}>
              Compare with other notices
            </button>
            {row.general ? (
              <Link href={row.href} className={quiet}>
                Open the notice
                <span className="sr-only"> for {row.title}</span>
              </Link>
            ) : (
              <button type="button" className={button} onClick={() => setReading({ opportunityId: row.opportunityId, title: row.title, href: row.href })}>
                Read evidence<span className="sr-only"> for {row.title}</span>
              </button>
            )}
          </div>
        </section>
      ) : null}
      <PersonEvidence of={reading} personId={personId} personName={personName} onClose={() => setReading(null)} />

      {drawing ? (
        <details data-career-list className="border-y border-orbit-rule">
          <summary className="flex min-h-[48px] cursor-pointer list-none items-center gap-2 text-[15px] font-semibold text-orbit-ink marker:hidden [&::-webkit-details-marker]:hidden">Read the same record as a list</summary>
          <CareerList list={career.list} alone={false} />
        </details>
      ) : career.dated || career.list.items.length ? (
        <div data-career-list>
          <CareerList list={career.list} alone />
        </div>
      ) : null}
    </section>
  );
}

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
export function PersonDirection({ direction }: { direction: DirectionView }) {
  const id = useId();
  const cards = [...direction.themes, direction.led];
  return (
    <section aria-labelledby={id} data-direction className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <h2 id={id} className={h2}>
          {direction.heading}
        </h2>
        <p className={cn(body, "max-w-[80ch]")}>{direction.line}</p>
      </div>
      <ul className="grid gap-x-8 gap-y-7 min-[701px]:grid-cols-2 min-[1100px]:grid-cols-4">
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
export function PersonBackground({ research }: { research: ResearchView }) {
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
