"use client";

import { overline } from "@/components/orbit/opportunity/styles";
import { DayCard, ParentMark } from "@/components/orbit/today/today-strip-parts";
import { countOf } from "@/lib/orbit/dates";
import { keyHolds, STRIP, type StripKey, type StripMark, type StripPick, type StripReading, type StripStretch, type StripTick } from "@/lib/orbit/today-strip";
import { LINE, LINE_AXIS, type LineLayout } from "@/lib/orbit/today-strip-line";
import { cn } from "@/lib/utils/cn";

/**
 * The approach as a line: the picture the page opens on. Every position
 * comes from `layoutLine`, which keeps labels off each other and off the
 * stacks, and this component only draws them: a mark sits at its share of
 * the plot, and a label is a box of the width the layout placed.
 *
 * One layout is drawn for each range of screen widths, and CSS shows the one
 * that fits. The picture is hidden from a screen reader and skipped by the
 * keyboard: the list under it has every date.
 *
 * Hovering a day raises a card with that day's parent announcements and
 * dates. Clicking it keeps them open as a list under the picture. A parent
 * date does the same from its gold square or its label.
 */

export type LineHover = { day: number; from: "column" | "lane" };

/** Which layout shows at which screen width. Written out whole, since Tailwind reads class names as text. */
const SHOWN: Record<number, string> = {
  901: "hidden min-[901px]:max-[1099px]:block",
  1100: "hidden min-[1100px]:max-[1299px]:block",
  1300: "hidden min-[1300px]:block",
};

/** A brick: outlined for a date nobody has been asked about, filled for one that is in hand. */
const BRICK: Record<StripMark, string> = {
  open: "bg-orbit-blue/15 ring-1 ring-inset ring-orbit-blue/60",
  closing: "bg-orbit-amber/20 ring-1 ring-inset ring-orbit-amber",
  lost: "bg-orbit-red/20 ring-1 ring-inset ring-orbit-red",
  tight: "bg-orbit-muted/10 ring-1 ring-inset ring-orbit-muted/60",
  decide: "bg-orbit-amber/20 ring-1 ring-inset ring-orbit-amber",
  asked: "bg-orbit-blue/60",
  answered: "bg-orbit-blue",
  developing: "bg-orbit-mint",
};

const FADED = "opacity-[0.14]";
const pct = (share: number): string => `${Math.round(share * 100000) / 1000}%`;

/** Where the three stretches meet, as shares of the plot: thirty days, and two weeks past it. */
const FLOOR_AT = (STRIP.floor - 0.5) / STRIP.days;
const CLOSING_AT = (STRIP.floor + STRIP.closing + 0.5) / STRIP.days;

type Props = {
  reading: StripReading;
  layouts: ReadonlyArray<{ from: number; layout: LineLayout }>;
  ticks: readonly StripTick[];
  hover: LineHover | null;
  pick: StripPick | null;
  /** What the legend singles out. Everything else is faded. */
  only: StripKey;
  onHover: (hover: LineHover | null) => void;
  onPick: (pick: StripPick) => void;
};

function Plot({ reading, layout, ticks, hover, pick, only, onHover, onPick }: Omit<Props, "layouts"> & { layout: LineLayout }) {
  const { totals } = reading;
  const pickedDay = pick?.on === "day" ? pick.day : null;
  const lit = (day: number) => hover?.day === day || pickedDay === day;
  const datesFaded = only === "parents";
  const laneFaded = only !== "all" && only !== "parents";
  const foot = layout.height - LINE_AXIS;
  const laneTop = LINE_AXIS + LINE.ticks;
  const squareAt = laneTop + LINE.laneHead + 3;
  const hovered = hover ? reading.byDay.get(hover.day) : undefined;
  const stretches: Array<{ stretch: StripStretch; left: number; width: number; word: string; rest: string; look: string; band: string; style?: React.CSSProperties }> = [
    { stretch: "tight", left: 0, width: FLOOR_AT, word: "Inside 30 days", rest: `no new asks${totals.tight ? ` · ${totals.tight} not asked` : ""}`, look: "text-orbit-muted [&>b]:text-orbit-text", band: "", style: { background: "repeating-linear-gradient(135deg, rgb(var(--orbit-muted) / 0.11) 0 1px, transparent 1px 7px)" } },
    { stretch: "closing", left: FLOOR_AT, width: CLOSING_AT - FLOOR_AT, word: "Ask now", rest: `${totals.closing} to ask`, look: "text-orbit-amber", band: "bg-orbit-amber/[0.065] shadow-[inset_0_1.5px_0_rgb(var(--orbit-amber)/0.8)]" },
    { stretch: "open", left: CLOSING_AT, width: 1 - CLOSING_AT, word: "Time to plan", rest: `${Math.max(0, totals.unasked - totals.closing - totals.decide - totals.lost)} to ask`, look: "text-orbit-muted [&>b]:text-orbit-text", band: "" },
  ];
  const later = reading.laterParents.filter((p) => p.date);
  const laterWords = later.length ? `${later.slice(0, 2).map((p) => `${p.family} ${p.when}`).join(" · ")}${later.length > 2 ? ` · and ${countOf(later.length - 2, "more date")}` : ""}` : null;
  const most = Math.max(1, ...reading.later.filter((b) => !b.far).map((b) => b.count));

  return (
    <>
      <div className="relative" style={{ height: layout.height }} onMouseLeave={() => onHover(null)}>
        <div className="absolute inset-y-0 left-0" style={{ right: layout.after ? LINE.after + LINE.afterGap : 0 }}>
          {/* The three stretches: their bands, the words over them, and the edges between them. */}
          {stretches.map((z) => (
            <span key={z.stretch} data-stretch={z.stretch} className={cn("absolute", z.band)} style={{ left: pct(z.left), width: pct(z.width), top: LINE.cap, height: LINE.flag + LINE.col, ...z.style }} />
          ))}
          <span className="absolute w-0 border-l border-dashed border-orbit-line" style={{ left: pct(FLOOR_AT), top: LINE.cap, height: LINE.flag + LINE.col }} />
          <span className="absolute w-0 border-l border-dashed border-orbit-amber/50" style={{ left: pct(CLOSING_AT), top: LINE.cap, height: LINE.flag + LINE.col }} />
          {stretches.map((z) => {
            const on = pick?.on === "stretch" && pick.stretch === z.stretch;
            return (
              <button
                key={z.stretch}
                type="button"
                tabIndex={-1}
                data-stretch-words={z.stretch}
                aria-pressed={on}
                onClick={() => onPick({ on: "stretch", stretch: z.stretch })}
                title="Click to list them"
                className={cn("absolute top-0 flex h-[18px] items-center gap-1.5 overflow-hidden whitespace-nowrap font-orbit-mono text-[10px] uppercase tracking-[0.06em] hover:[&>b]:underline hover:[&>b]:underline-offset-[3px] [&>b]:font-medium", z.look, on && "[&>b]:underline [&>b]:underline-offset-[3px]")}
                style={{ left: `calc(${pct(z.left)} + ${z.left ? 8 : 0}px)`, maxWidth: `calc(${pct(z.width)} - 12px)` }}
              >
                <b>{z.word}</b>
                <span aria-hidden="true">·</span>
                <span className="truncate">{z.rest}</span>
              </button>
            );
          })}

          {/* A fine gold rule up from each parent date, so the dates that share the day are seen to. */}
          {layout.guides.map((g) => (
            <span key={`${g.day}:${g.from}`} className={cn("absolute w-px", lit(g.day) ? "bg-orbit-gold/70" : "bg-orbit-gold/20", laneFaded && FADED)} style={{ left: pct(g.x), top: LINE_AXIS - g.to, height: g.to - g.from }} />
          ))}

          <span className="absolute inset-x-0 h-px bg-orbit-line" style={{ top: LINE_AXIS }} />
          {ticks.map((t) => (
            <span key={t.day} className={cn("absolute whitespace-nowrap pt-[9px] font-orbit-mono text-[10.5px] uppercase tracking-[0.05em]", t.day === 0 ? "text-orbit-ink" : "text-orbit-muted", t.day === STRIP.days && "-translate-x-full")} style={{ left: pct(t.x), top: LINE_AXIS }}>
              <span className={cn("absolute", t.day === 0 ? "-top-1 left-0 h-[9px] w-0.5 bg-orbit-ink" : cn("top-0 h-[5px] w-px bg-orbit-line", t.day === STRIP.days ? "right-0" : "left-0"))} />
              {t.label}
            </span>
          ))}

          {/* Every date, stacked on its day. The whole height of the plot over a day is the day's button. */}
          {layout.columns.map((c) => {
            const on = pickedDay === c.day;
            return (
              <button
                key={c.day}
                type="button"
                tabIndex={-1}
                data-column={c.date}
                aria-pressed={on}
                onMouseEnter={() => onHover({ day: c.day, from: "column" })}
                onClick={() => onPick({ on: "day", day: c.day })}
                className={cn("absolute block cursor-pointer", on ? "bg-orbit-blue/10 shadow-[inset_0_-2px_0_rgb(var(--orbit-ink))]" : hover?.day === c.day && "bg-gradient-to-t from-orbit-blue/[0.13] to-orbit-blue/[0.03]")}
                style={{ left: pct((c.day - 0.5) / STRIP.days), width: pct(1 / STRIP.days), top: LINE.cap, height: LINE.flag + LINE.col }}
              >
                {c.bricks.map((mark, i) => (
                  <span key={i} data-brick={mark} className={cn("absolute rounded-[1.5px]", BRICK[mark], (datesFaded || !keyHolds(only, { kind: "sponsor", mark })) && FADED)} style={{ left: pct((1 - layout.brick) / 2), width: pct(layout.brick), height: layout.brickHeight, bottom: 3 + i * layout.step }} />
                ))}
                {c.diamonds.map((mark, i) => (
                  <span key={i} data-diamond={mark} className={cn("absolute size-[9px] rotate-45 border-[1.5px] border-orbit-amber", mark === "decide" ? "bg-orbit-ground" : "bg-orbit-amber", (datesFaded || !keyHolds(only, { kind: "internal", mark })) && FADED)} style={{ left: "calc(50% - 4.5px)", bottom: 3 + c.bricks.length * layout.step + 5 + i * LINE.diamond }} />
                ))}
                {c.says === "none" ? null : (
                  <span className="pointer-events-none absolute left-1/2 flex -translate-x-1/2 flex-col-reverse items-center gap-px whitespace-nowrap" style={{ bottom: c.top + 2 }}>
                    <span className={c.says === "heavy" ? "text-[15px] font-[650] leading-[1.1] tracking-[-0.01em] text-orbit-ink" : "font-orbit-mono text-[10px] leading-[1.1] text-orbit-muted"}>{c.count}</span>
                    {c.toAsk ? <span className={cn("font-orbit-mono text-[9.5px] uppercase leading-[1.2] tracking-[0.04em]", c.closing ? "text-orbit-amber" : "text-orbit-muted")}>{c.toAsk}</span> : null}
                  </span>
                )}
              </button>
            );
          })}

          {/* Internal deadlines keep a label with their title. On a quiet strip a day that holds one date has one too. */}
          {layout.flags.map((f) => {
            const right = f.side === "right";
            const internal = f.kind === "internal";
            return (
              <span key={f.id} className={cn((datesFaded || !keyHolds(only, f)) && FADED)}>
                <span data-stem={f.id} className={cn("absolute w-px", internal ? "bg-orbit-amber/55" : "bg-orbit-line")} style={{ left: pct(f.x), bottom: foot + f.from, height: f.y - f.from + 2 }} />
                <button
                  type="button"
                  tabIndex={-1}
                  data-label={f.id}
                  aria-pressed={pickedDay === f.day}
                  onMouseEnter={() => onHover({ day: f.day, from: "column" })}
                  onClick={() => onPick({ on: "day", day: f.day })}
                  className={cn("absolute block cursor-pointer hover:[&>span:first-child]:underline hover:[&>span:first-child]:underline-offset-[3px]", internal ? "border-orbit-amber/55" : "border-orbit-line", right ? "border-l pl-[9px] text-left" : "border-r pr-[9px] text-right", pickedDay === f.day && "[&>span:first-child]:underline [&>span:first-child]:underline-offset-[3px]")}
                  style={{ left: right ? pct(f.x) : `calc(${pct(f.x)} - ${LINE.flagW}px)`, bottom: foot + f.y, width: LINE.flagW }}
                >
                  <span className={cn("text-[13px] font-semibold leading-[1.3] text-orbit-ink", internal ? "line-clamp-2" : "block truncate")}>
                    {f.title}
                    {f.more ? ` +${f.more}` : ""}
                  </span>
                  <span className={cn("block truncate font-orbit-mono text-[10px] uppercase leading-normal tracking-[0.02em]", internal || f.warn ? "text-orbit-amber" : "text-orbit-muted")}>{f.sub}</span>
                  {/* An internal deadline's label also says where it stands. The shorter label of any other date leaves that to its card. */}
                  {internal ? <span className={cn("block truncate font-orbit-mono text-[10px] uppercase leading-normal tracking-[0.02em]", f.warn ? "text-orbit-amber" : "text-orbit-muted")}>{f.standing}</span> : null}
                </button>
              </span>
            );
          })}

          {/* The parent lane: a square for each day one is due, named by award type. */}
          {layout.parents.length ? (
            <div data-lane className={cn(laneFaded && FADED)}>
              <span className="absolute inset-x-0 h-px bg-gradient-to-r from-orbit-gold/50 to-orbit-gold/15" style={{ top: laneTop }} />
              <p className="absolute left-0 flex items-baseline gap-2.5 whitespace-nowrap bg-orbit-ground pr-2" style={{ top: laneTop + 6 }}>
                <span className={cn(overline, "text-[10.5px] text-orbit-gold")}>NIH parent announcements</span>
                <span className="text-[11.5px] text-orbit-muted">{totals.parents} in the ten weeks · hover a date for its list</span>
              </p>
              {layout.parents.map((p) => {
                const hot = lit(p.day);
                const right = p.side === "right";
                const enter = () => onHover({ day: p.day, from: "lane" });
                const choose = () => onPick({ on: "day", day: p.day });
                return (
                  <span key={p.day}>
                    {/* The rule comes down from the line to the square, and gives way to the row of week labels between them. */}
                    <span className={cn("absolute w-px", hot ? "bg-orbit-gold/70" : "bg-orbit-gold/20")} style={{ left: pct(p.x), top: LINE_AXIS + 24, height: squareAt - LINE_AXIS - 20 }} />
                    <span className="absolute h-[9px] w-[3px] bg-orbit-gold" style={{ left: `calc(${pct(p.x)} - 1px)`, top: LINE_AXIS - 4 }} />
                    {p.lane ? <span data-parent-stem={p.date} className="absolute w-px bg-orbit-gold/50" style={{ left: pct(p.x), top: squareAt + 5, height: p.lane * LINE.laneRow - 6 }} /> : null}
                    <button type="button" tabIndex={-1} data-parent-day={p.date} aria-pressed={pickedDay === p.day} onMouseEnter={enter} onClick={choose} className="absolute grid size-[18px] cursor-pointer place-items-center" style={{ left: `calc(${pct(p.x)} - 9px)`, top: squareAt - 4.5 }}>
                      <ParentMark className={cn(hot && "shadow-[0_0_0_2px_rgb(var(--orbit-ground)),0_0_0_3px_rgb(var(--orbit-gold))]")} />
                    </button>
                    {p.lane == null ? null : (
                      <button
                        type="button"
                        tabIndex={-1}
                        data-parent-label={p.date}
                        aria-pressed={pickedDay === p.day}
                        onMouseEnter={enter}
                        onClick={choose}
                        className={cn("absolute block cursor-pointer hover:[&>span:first-child]:underline hover:[&>span:first-child]:underline-offset-[3px]", right ? "text-left" : "text-right", hot && "[&>span:first-child]:underline [&>span:first-child]:underline-offset-[3px]")}
                        style={{ left: right ? `calc(${pct(p.x)} + ${LINE.parentGap}px)` : `calc(${pct(p.x)} - ${LINE.parentGap + p.width}px)`, top: laneTop + LINE.laneHead - 3 + p.lane * LINE.laneRow + (p.compact ? 7 : 0), width: p.width }}
                      >
                        <span className="block truncate text-[13px] font-[650] leading-[1.25] text-orbit-gold">{p.family}</span>
                        {p.compact ? null : <span className="block whitespace-nowrap font-orbit-mono text-[10px] uppercase leading-normal tracking-[0.02em] text-orbit-muted">{p.when}</span>}
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          ) : null}

          {hover && hovered ? (
            <DayCard day={hovered} room={hover.from === "lane" ? { parents: 8, dates: 2 } : { parents: 3, dates: 4 }} style={{ top: hover.from === "lane" ? 8 : 26, ...(hover.day / STRIP.days <= 0.56 ? { left: `calc(${pct(hover.day / STRIP.days)} + 22px)` } : { right: `calc(${pct(1 - hover.day / STRIP.days)} + 22px)` }) }} />
          ) : null}
        </div>

        {/* The dates past the ten weeks, by stretch, where the strip is wide enough to stand them beside the plot. */}
        {layout.after ? (
          <div data-after className="absolute right-0 flex flex-col border-l border-orbit-rule pl-4" style={{ top: LINE.cap, width: LINE.after }}>
            <p className="flex items-baseline justify-between gap-2 pb-[5px]">
              <span className={cn(overline, "text-[10.5px] text-orbit-muted")}>After {reading.end}</span>
              <span className="text-[13px] font-semibold text-orbit-ink">{reading.laterCount ? countOf(reading.laterCount, "date") : "No dates"}</span>
            </p>
            {reading.later.map((b) => {
              const on = pick?.on === "later" && pick.key === b.key;
              return (
                <button
                  key={b.key}
                  type="button"
                  tabIndex={-1}
                  data-later={b.key}
                  aria-pressed={on}
                  onClick={() => onPick({ on: "later", key: b.key })}
                  title={b.far ? "Closing dates more than three years away. Click to list them." : `${countOf(b.count, "date")}. Click to list them.`}
                  className={cn("grid min-h-[25px] w-full cursor-pointer grid-cols-[84px_minmax(0,1fr)_22px] items-center gap-2 border-t border-orbit-rule/70 text-left hover:[&>span:first-child]:text-orbit-ink hover:[&>span:first-child]:underline", on && "[&>span:first-child]:text-orbit-ink [&>span:first-child]:underline")}
                >
                  <span className={cn("whitespace-nowrap font-orbit-mono text-[10px] uppercase tracking-[0.03em] underline-offset-[3px]", b.far ? "text-orbit-amber" : "text-orbit-muted")}>{b.label}</span>
                  <span className="block h-1.5">
                    <span className={cn("block h-1.5", b.far ? "rounded-[3px] ring-1 ring-inset ring-orbit-muted/60" : "rounded-[1.5px] bg-orbit-blue/15 ring-1 ring-inset ring-orbit-blue/60")} style={{ width: Math.max(3, Math.min(1, b.count / most) * 68) }} />
                  </span>
                  <span className="text-right font-orbit-mono text-[10.5px] text-orbit-text">{b.count}</span>
                </button>
              );
            })}
            {laterWords ? (
              <p className="flex items-baseline gap-[7px] pt-[9px] text-[11.5px] leading-[1.4] text-orbit-gold">
                <ParentMark className="-translate-y-px" />
                <span>{laterWords}</span>
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* On a narrower strip the same stretches are a row under the picture. */}
      {!layout.after && reading.later.length ? (
        <p data-after className="flex flex-wrap items-center gap-x-2 gap-y-1.5 pt-0.5">
          <span className={cn(overline, "pr-1.5 text-[10.5px] text-orbit-muted")}>
            After {reading.end} · {reading.laterCount}
          </span>
          {reading.later.map((b) => (
            <button
              key={b.key}
              type="button"
              tabIndex={-1}
              data-later={b.key}
              aria-pressed={pick?.on === "later" && pick.key === b.key}
              onClick={() => onPick({ on: "later", key: b.key })}
              className={cn("inline-flex min-h-[28px] cursor-pointer items-center gap-[7px] whitespace-nowrap rounded-md border px-[9px] font-orbit-mono text-[10.5px] uppercase tracking-[0.03em] hover:border-orbit-line hover:bg-orbit-raised hover:text-orbit-ink", pick?.on === "later" && pick.key === b.key ? "border-orbit-line bg-orbit-raised text-orbit-ink" : "border-orbit-rule text-orbit-text")}
            >
              {b.label} <span className="text-orbit-muted">{b.count}</span>
            </button>
          ))}
        </p>
      ) : null}
    </>
  );
}

export function StripLine({ layouts, ...rest }: Props) {
  return (
    <>
      {layouts.map((l) => (
        <div key={l.from} data-strip="line" className={SHOWN[l.from] ?? "hidden"}>
          <Plot layout={l.layout} {...rest} />
        </div>
      ))}
    </>
  );
}
