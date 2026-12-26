"use client";

import { overline } from "@/components/orbit/opportunity/styles";
import { DateCard, DateMark, DayCard, ParentMark, type CardRoom } from "@/components/orbit/today/today-strip-parts";
import { addDays, countOf, shortDate } from "@/lib/orbit/dates";
import { askByDate, inStretch, keyHolds, STRIP, type StripDay, type StripItem, type StripKey, type StripMark, type StripPick, type StripReading, type StripStretch } from "@/lib/orbit/today-strip";
import { RINGS, RINGS_HEIGHT, type RingCap, type RingsLayout } from "@/lib/orbit/today-strip-rings";
import { numberWord } from "@/lib/orbit/today-words";
import { cn } from "@/lib/utils/cn";

/**
 * The approach as rings: the second picture of the same dates. Every
 * position comes from `layoutRings`, and this component only draws them.
 *
 * Today is the centre and each day is an arc. Dates nobody has been asked
 * about are dots on the left, dates with someone on them on the right, and a
 * day an NIH parent announcement falls on is a gold arc with its award types
 * written on it. Beside the picture the same dates are read out in words: the
 * parent dates first, then what needs someone.
 *
 * The picture is one size at every screen width it is shown at. Hovering a
 * dot raises that date's card, and hovering a gold date raises its day's,
 * parent announcements first. Clicking either opens the day as a list in the
 * place of the reading. The picture is hidden from a screen reader and
 * skipped by the keyboard: the list under it has every date.
 */

export type RingsHover = { on: "day"; day: number } | { on: "dot"; id: string; day: number };

const { cx, cy } = RINGS;
const FADED = "opacity-[0.14]";
const px = (n: number): number => Math.round(n * 100) / 100;

/** A dot: a ring for a date nobody has been asked about, filled for one that is in hand. */
const DOT: Record<StripMark, string> = {
  open: "border-[1.5px] border-orbit-blue",
  closing: "border-[1.5px] border-orbit-amber",
  lost: "border-[1.5px] border-orbit-red",
  tight: "border-[1.5px] border-orbit-muted/60",
  decide: "border-[1.5px] border-orbit-amber",
  asked: "bg-orbit-blue/60",
  answered: "bg-orbit-blue",
  developing: "bg-orbit-mint",
};

const CAP_WORD: Record<RingCap["stretch"], { word: string; look: string }> = {
  tight: { word: "No new asks", look: "text-orbit-muted" },
  lost: { word: "Closes first", look: "text-orbit-red" },
  closing: { word: "Ask now", look: "text-orbit-amber" },
  open: { word: "Time to plan", look: "text-orbit-muted" },
};

/** Where the beads sit on the rim, in degrees from the upright, for up to six stretches in order. */
const BEAD_ANGLES = [-60, -40, -20, 20, 40, 60];

/** How tall a day's card will be, near enough to keep it inside the picture. */
function cardHeight(day: StripDay, room: CardRoom): number {
  let h = 88;
  if (day.parents.length) h += 26 + day.parents.slice(0, room.parents).reduce((sum, p) => sum + (p.title.length > 44 ? 40 : 22), 0) + (day.parents.length > room.parents ? 22 : 0);
  if (day.dates.length) h += 78 + Math.min(day.dates.length, room.dates) * 21 + (day.dates.length > room.dates ? 22 : 0);
  return h;
}

function Arc({ r, className }: { r: number; className: string }) {
  return <span className={cn("pointer-events-none absolute rounded-full border", className)} style={{ left: px(cx - r), top: px(cy - r), width: px(2 * r), height: px(2 * r) }} />;
}

type Props = {
  reading: StripReading;
  layout: RingsLayout;
  hover: RingsHover | null;
  pick: StripPick | null;
  /** What the legend singles out. Everything else is faded. */
  only: StripKey;
  onHover: (hover: RingsHover | null) => void;
  onPick: (pick: StripPick) => void;
  /** What stands beside the picture: the reading, or the list a pick opened. */
  children: React.ReactNode;
};

export function StripRings({ reading, layout, hover, pick, only, onHover, onPick, children }: Props) {
  const { totals, ahead } = reading;
  const pickedDay = pick?.on === "day" ? pick.day : null;
  const lit = (day: number) => hover?.day === day || pickedDay === day;
  const datesFaded = only === "parents";
  const goldFaded = only !== "all" && only !== "parents";
  const stretchOn = (s: StripStretch) => pick?.on === "stretch" && pick.stretch === s;
  const capCount: Record<RingCap["stretch"], number> = { tight: totals.tight, lost: totals.lost, closing: totals.closing, open: Math.max(0, totals.unasked - totals.closing - totals.decide - totals.lost) };
  const beadAngles = BEAD_ANGLES.slice(Math.floor((BEAD_ANGLES.length - reading.later.length) / 2));

  // The left side's shading: grey inside thirty days, the failure color for what closes before the day looked ahead to, the date color for the two weeks to ask in.
  const shade = `radial-gradient(circle at 50% 50%, rgb(var(--orbit-muted) / 0.1) 0px ${px(layout.rFloor)}px, ${ahead ? `rgb(var(--orbit-red) / 0.13) ${px(layout.rFloor)}px ${px(layout.rAhead)}px, ` : ""}rgb(var(--orbit-amber) / 0.12) ${px(layout.rAhead)}px ${px(layout.rClosing)}px, transparent ${px(layout.rClosing)}px)`;

  const hoveredDay = hover ? reading.byDay.get(hover.day) : undefined;
  let card: React.ReactNode = null;
  if (hover?.on === "day" && hoveredDay) {
    const label = layout.labels.find((l) => l.day === hover.day);
    const room = { parents: 7, dates: 2 };
    const height = cardHeight(hoveredDay, room);
    let left = label ? label.x + label.width + 14 : cx + 22;
    if (left + 330 > RINGS.width - 2) left = label && label.x - 344 >= 8 ? label.x - 344 : RINGS.width - 332;
    const mid = label ? label.y + RINGS.label / 2 : cy - layout.radius(hover.day);
    card = <DayCard day={hoveredDay} room={room} style={{ left: px(Math.max(8, left)), top: px(Math.max(0, Math.min(RINGS_HEIGHT + 60 - height, mid - height / 2))) }} />;
  } else if (hover?.on === "dot" && hoveredDay) {
    const dot = layout.dots.find((d) => d.id === hover.id);
    const date = hoveredDay.dates.find((d) => d.id === hover.id);
    if (dot && date) {
      const left = Math.max(8, Math.min(RINGS.width - 308, dot.x > cx ? dot.x + 14 : dot.x - 314));
      card = <DateCard date={date} day={hoveredDay} style={dot.y > 210 ? { left: px(left), bottom: px(RINGS_HEIGHT - dot.y + 12) } : { left: px(left), top: px(dot.y + 12) }} />;
    }
  }

  return (
    <div data-strip="rings" className="hidden items-start gap-x-11 gap-y-3 min-[901px]:grid min-[1380px]:grid-cols-[776px_minmax(0,1fr)]">
      <div aria-hidden="true" className="relative" style={{ width: RINGS.width, height: RINGS_HEIGHT }} onMouseLeave={() => onHover(null)}>
        {/* Everything round is cut off at the base line. */}
        <div className="absolute inset-x-0 top-0 overflow-hidden" style={{ height: cy }}>
          <div className="absolute left-0 top-0 overflow-hidden" style={{ width: cx, height: cy }}>
            <span className="absolute rounded-full" style={{ left: px(cx - layout.rClosing), top: px(cy - layout.rClosing), width: px(2 * layout.rClosing), height: px(2 * layout.rClosing), background: shade }} />
            <Arc r={layout.rAhead} className="border-orbit-amber/50" />
            <Arc r={layout.rClosing} className="border-orbit-amber/50" />
            {ahead ? <Arc r={layout.rFloor} className="border-orbit-red/50" /> : null}
          </div>
          <Arc r={RINGS.outer} className="border-orbit-rule" />
          <Arc r={RINGS.horizon} className="border-dashed border-orbit-line" />
          {layout.weeks.map((w) => (
            <Arc key={w.day} r={w.r} className="border-orbit-rule/50" />
          ))}
          {layout.arcs
            .filter((a) => a.gold)
            .map((a) => (
              <Arc key={a.day} r={a.r} className={cn(lit(a.day) ? "border-[1.5px] border-orbit-gold" : "border-orbit-gold/60", goldFaded && FADED)} />
            ))}
          {hover && hoveredDay && !hoveredDay.parents.length ? <Arc r={layout.radius(hover.day)} className="border-orbit-blue/60" /> : null}
          {pickedDay != null && reading.byDay.has(pickedDay) ? <Arc r={layout.radius(pickedDay)} className="border-[1.5px] border-orbit-ink/75" /> : null}
        </div>
        <span className="absolute w-px bg-orbit-line" style={{ left: cx, top: cy - RINGS.horizon, height: RINGS.horizon - RINGS.first + 6 }} />
        <span className="absolute h-px bg-orbit-line" style={{ left: 4, width: RINGS.width - 8, top: cy }} />
        <span className="absolute size-[7px] rounded-full bg-orbit-ink" style={{ left: cx - 3.5, top: cy - 3.5 }} />

        {/* The two sides, counted. */}
        <button type="button" tabIndex={-1} data-side="unasked" aria-pressed={stretchOn("unasked")} onClick={() => onPick({ on: "stretch", stretch: "unasked" })} className="group absolute left-0 top-0 flex max-w-[170px] cursor-pointer flex-col text-left">
          <span className={cn(overline, "text-[10.5px] text-orbit-muted group-hover:text-orbit-ink group-hover:underline group-hover:underline-offset-[3px]", stretchOn("unasked") && "text-orbit-ink underline underline-offset-[3px]")}>Nobody asked</span>
          <span className="font-orbit-serif text-[44px] font-[450] leading-none tracking-[-0.03em] text-orbit-ink">{totals.unasked}</span>
          <span className="pt-[3px] text-[12px] leading-[1.35] text-orbit-muted">{totals.tight ? `+ ${totals.tight} inside 30 days` : "still to ask"}</span>
        </button>
        <button type="button" tabIndex={-1} data-side="inHand" aria-pressed={stretchOn("inHand")} onClick={() => onPick({ on: "stretch", stretch: "inHand" })} className="group absolute right-0 top-0 flex max-w-[170px] cursor-pointer flex-col items-end text-right">
          <span className={cn(overline, "text-[10.5px] text-orbit-muted group-hover:text-orbit-ink group-hover:underline group-hover:underline-offset-[3px]", stretchOn("inHand") && "text-orbit-ink underline underline-offset-[3px]")}>Asked</span>
          <span className="font-orbit-serif text-[44px] font-[450] leading-none tracking-[-0.03em] text-orbit-ink">{totals.asked + totals.developing}</span>
          <span className="pt-[3px] text-[12px] leading-[1.35] text-orbit-muted">
            {totals.asked} asked or answered · {totals.developing} developing
          </span>
        </button>

        {/* Past the ten weeks: a bead on the rim for each stretch. */}
        {reading.laterCount ? (
          <p className="absolute -translate-x-1/2 whitespace-nowrap font-orbit-mono text-[10px] uppercase tracking-[0.06em] text-orbit-muted" style={{ left: cx, top: Math.max(0, cy - RINGS.outer - 17) }}>
            After {reading.end} · {reading.laterCount} more
          </p>
        ) : null}
        {reading.later.slice(0, beadAngles.length).map((b, i) => {
          const at = layout.point(RINGS.bead, beadAngles[i]!);
          const word = layout.point(RINGS.outer + 15, beadAngles[i]!);
          const size = 16 + Math.sqrt(b.count) * 2.3;
          const on = pick?.on === "later" && pick.key === b.key;
          return (
            <span key={b.key}>
              <button
                type="button"
                tabIndex={-1}
                data-later={b.key}
                aria-pressed={on}
                onClick={() => onPick({ on: "later", key: b.key })}
                title={b.far ? "Closing dates more than three years away. Click to list them." : `${countOf(b.count, "date")}. Click to list them.`}
                className={cn("absolute grid cursor-pointer place-items-center rounded-full border bg-orbit-ground font-orbit-mono text-[10px]", b.far ? "border-dashed border-orbit-amber text-orbit-amber" : on ? "border-orbit-ink text-orbit-ink" : "border-orbit-muted/60 text-orbit-text hover:border-orbit-ink hover:text-orbit-ink")}
                style={{ left: px(at.x - size / 2), top: px(at.y - size / 2), width: px(size), height: px(size) }}
              >
                {b.count}
              </button>
              <span className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap font-orbit-mono text-[9.5px] uppercase tracking-[0.05em] text-orbit-muted" style={{ left: px(word.x), top: px(word.y) }}>
                {b.label}
              </span>
            </span>
          );
        })}

        {/* The words for each stretch of the left side. */}
        {layout.caps.map((c) =>
          capCount[c.stretch] || c.stretch === "closing" ? (
            <button
              key={c.stretch}
              type="button"
              tabIndex={-1}
              data-stretch-words={c.stretch}
              aria-pressed={stretchOn(c.stretch)}
              onClick={() => onPick({ on: "stretch", stretch: c.stretch })}
              className={cn("absolute inline-flex cursor-pointer items-baseline justify-center gap-1.5 whitespace-nowrap rounded-[3px] bg-orbit-ground/80 px-[5px] py-px font-orbit-mono text-[10px] uppercase tracking-[0.05em] hover:[&>b]:underline hover:[&>b]:underline-offset-[3px] [&>b]:font-medium", CAP_WORD[c.stretch].look, stretchOn(c.stretch) && "[&>b]:underline [&>b]:underline-offset-[3px]")}
              style={{ left: px(c.x), top: px(c.y), width: c.width }}
            >
              <b>{CAP_WORD[c.stretch].word}</b>
              <span>{capCount[c.stretch]}</span>
            </button>
          ) : null,
        )}

        {/* Every date is a dot on its day's arc. */}
        {layout.dots.map((d) => {
          const faded = datesFaded || !keyHolds(only, { kind: d.internal ? "internal" : "sponsor", mark: d.mark });
          const on = hover?.on === "dot" && hover.id === d.id;
          return (
            <button
              key={d.id}
              type="button"
              tabIndex={-1}
              data-dot={d.id}
              data-mark={d.mark}
              onMouseEnter={() => onHover({ on: "dot", id: d.id, day: d.day })}
              onClick={() => onPick({ on: "day", day: d.day })}
              className={cn("absolute grid size-3 cursor-pointer place-items-center rounded-full", faded && FADED)}
              style={{ left: px(d.x - 6), top: px(d.y - 6) }}
            >
              {d.internal ? (
                <span className={cn("block size-[7.5px] rotate-45 border-[1.5px] border-orbit-amber shadow-[0_0_0_3.5px_rgb(var(--orbit-amber)/0.2)] transition-transform motion-reduce:transition-none", d.mark === "decide" ? "bg-orbit-ground" : "bg-orbit-amber", on && "scale-150")} />
              ) : (
                <span className={cn("block rounded-full transition-transform motion-reduce:transition-none", DOT[d.mark], on && "scale-[1.65]")} style={{ width: px(layout.dot), height: px(layout.dot) }} />
              )}
            </button>
          );
        })}
        {layout.more.map((m) => (
          <button key={`${m.day}:${m.side}`} type="button" tabIndex={-1} data-more={m.day} onClick={() => onPick({ on: "day", day: m.day })} title="More dates than this arc has room for. Click to list them all." className={cn("absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer whitespace-nowrap font-orbit-mono text-[9px] text-orbit-text hover:text-orbit-ink", datesFaded && FADED)} style={{ left: px(m.x), top: px(m.y) }}>
            +{m.count}
          </button>
        ))}

        {/* A parent date: a gold square where its arc meets the upright, and its award types written on the arc. */}
        {layout.arcs
          .filter((a) => a.gold)
          .map((a) => (
            <button key={a.day} type="button" tabIndex={-1} data-parent-day={a.date} aria-pressed={pickedDay === a.day} onMouseEnter={() => onHover({ on: "day", day: a.day })} onClick={() => onPick({ on: "day", day: a.day })} className={cn("absolute grid size-[18px] cursor-pointer place-items-center rounded-sm bg-orbit-ground", goldFaded && FADED)} style={{ left: cx - 9, top: px(cy - a.r - 9) }}>
              <ParentMark className={cn(lit(a.day) && "shadow-[0_0_0_2px_rgb(var(--orbit-ground)),0_0_0_3px_rgb(var(--orbit-gold))]")} />
            </button>
          ))}
        {layout.labels.map((l) => (
          <button
            key={l.day}
            type="button"
            tabIndex={-1}
            data-parent-label={reading.byDay.get(l.day)?.date}
            aria-pressed={pickedDay === l.day}
            onMouseEnter={() => onHover({ on: "day", day: l.day })}
            onClick={() => onPick({ on: "day", day: l.day })}
            className={cn("absolute inline-flex cursor-pointer items-center gap-[7px] whitespace-nowrap rounded-[3px] bg-orbit-ground/90 pl-[3px] pr-[7px] hover:[&>span:nth-child(2)]:underline hover:[&>span:nth-child(2)]:underline-offset-[3px]", lit(l.day) && "[&>span:nth-child(2)]:underline [&>span:nth-child(2)]:underline-offset-[3px]", goldFaded && FADED)}
            style={{ left: px(l.x), top: px(l.y), height: RINGS.label }}
          >
            <ParentMark />
            <span className="text-[13px] font-[650] text-orbit-gold">{l.family}</span>
            <span className="font-orbit-mono text-[10px] uppercase tracking-[0.02em] text-orbit-muted">{l.when}</span>
          </button>
        ))}

        {/* Under the base line: today, and the first of each month on both sides. */}
        <span className="absolute -translate-x-1/2 whitespace-nowrap pt-2.5 font-orbit-mono text-[10px] uppercase tracking-[0.05em] text-orbit-ink" style={{ left: cx, top: cy }}>
          Today
        </span>
        {layout.feet.flatMap((f) =>
          [-1, 1].map((sign) => (
            <span key={`${f.day}:${sign}`} className="absolute -translate-x-1/2 whitespace-nowrap pt-2.5 font-orbit-mono text-[10px] uppercase tracking-[0.05em] text-orbit-muted" style={{ left: px(cx + sign * f.r), top: cy }}>
              <span className="absolute left-1/2 top-0 h-[5px] w-px bg-orbit-line" />
              {f.label}
            </span>
          )),
        )}

        {card}
      </div>

      <div className="min-w-0">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The reading beside the rings
// ---------------------------------------------------------------------------

/** How far ahead the reading can look, in days. */
export const LOOK_AHEAD = [0, 7, 14, 21] as const;

/** "Feb 5", "Feb 5–12", "Jan 30 – Feb 5": the days a list of dates runs over. */
function spanOf(dates: readonly StripItem[]): string {
  const first = dates[0]!.date;
  const last = dates[dates.length - 1]!.date;
  if (first === last) return shortDate(first);
  return first.slice(0, 7) === last.slice(0, 7) ? `${shortDate(first)}–${Number(last.slice(8, 10))}` : `${shortDate(first)} – ${shortDate(last)}`;
}

type Next = { key: string; when: string; look: "amber" | "red" | "plain"; head: string; sub: string; count: number | null; mark?: StripItem; pick: StripPick; day?: number };

/**
 * The ten weeks in words, as they stand today or as they will stand on a day
 * ahead if nothing changes: how many asks are closing, the parent dates, and
 * then what needs someone, nearest first. Every line opens its dates.
 */
export function RingsBrief({ reading, hover, pick, onAhead, onHover, onPick }: { reading: StripReading; hover: RingsHover | null; pick: StripPick | null; onAhead: (days: number) => void; onHover: (hover: RingsHover | null) => void; onPick: (pick: StripPick) => void }) {
  const { totals, ahead, today } = reading;
  const all = reading.days.flatMap((d) => d.dates);
  const week = all.filter((d) => inStretch("week", d, ahead));
  const next = all.filter((d) => inStretch("next", d, ahead));
  const lost = all.filter((d) => d.mark === "lost");
  const says = (n: number, one: string, many: string) => `${numberWord(n)} ${n === 1 ? one : many}`;

  const headline = ahead
    ? totals.lost
      ? `${says(totals.lost, "ask closes", "asks close")} with nobody asked.`
      : "Nothing closes unasked by then."
    : totals.closing
      ? `${says(totals.closing, "ask closes", "asks close")} within two weeks.`
      : "No ask closes in the next two weeks.";
  const lead = ahead
    ? totals.closing
      ? `${says(totals.closing, "more will be inside its last two weeks to ask", "more will be inside their last two weeks to ask")}.`
      : "Nothing else will be inside its last two weeks to ask."
    : week.length && week.length < totals.closing
      ? `${says(week.length, "of them closes", "of them close")} within seven days.`
      : week.length
        ? week.length === 1
          ? "It closes within seven days."
          : "All of them close within seven days."
        : totals.decide
          ? totals.decide === 1
            ? "An internal deadline is waiting on a decision."
            : `${numberWord(totals.decide)} internal deadlines are waiting on a decision.`
          : "Nothing has to be asked this week.";

  /** " · with the Feb 5 and Feb 12 parent dates", where the dates fall on them. */
  const withParents = (dates: readonly StripItem[]): string => {
    const days = Array.from(new Set(dates.filter((d) => reading.byDay.get(d.day)?.parents.length).map((d) => shortDate(d.date))));
    return days.length ? ` · with the ${days.length > 2 ? `${days.slice(0, -1).join(", ")} and ${days[days.length - 1]}` : days.join(" and ")} parent date${days.length > 1 ? "s" : ""}` : "";
  };

  const nexts: Next[] = [];
  // An internal deadline with nobody asked leads. Several are one line, so the reading stays about as tall as the picture.
  const decide = all.filter((x) => x.mark === "decide");
  if (decide.length === 1) {
    const d = decide[0]!;
    nexts.push({ key: d.id, when: shortDate(d.date), look: "amber", head: `Decide whom to ask about ${d.title}.`, sub: `Internal deadline · ${d.working} working · ${d.standing}`, count: null, mark: d, pick: { on: "day", day: d.day }, day: d.day });
  } else if (decide.length) {
    nexts.push({ key: "decide", when: `From ${shortDate(decide[0]!.date)}`, look: "amber", head: `${numberWord(decide.length)} internal deadlines are waiting on a decision`, sub: `The nearest is ${decide[0]!.title}, with ${decide[0]!.working} working ${decide[0]!.working === 1 ? "day" : "days"} left`, count: decide.length, pick: { on: "stretch", stretch: "decide" } });
  }
  if (totals.waiting) nexts.push({ key: "waiting", when: "Now", look: "amber", head: `${countOf(totals.waiting, "date has", "dates have")} an answer or a silence to deal with`, sub: "Each is also in your list, under Waiting on you or No answer yet", count: totals.waiting, pick: { on: "stretch", stretch: "waiting" } });
  if (lost.length) nexts.push({ key: "lost", when: `By ${shortDate(addDays(today, ahead))}`, look: "red", head: `${countOf(lost.length, "ask")} will have closed unasked`, sub: `Due ${spanOf(lost)}${withParents(lost)}`, count: lost.length, pick: { on: "stretch", stretch: "lost" } });
  if (week.length) nexts.push({ key: "week", when: `By ${askByDate(week[week.length - 1]!.date)}`, look: "amber", head: `${countOf(week.length, "ask closes", "asks close")} ${ahead ? "in the week after" : "within seven days"}`, sub: `Due ${spanOf(week)}${withParents(week)}`, count: week.length, pick: { on: "stretch", stretch: "week" } });
  if (next.length) nexts.push({ key: "next", when: `By ${askByDate(next[next.length - 1]!.date)}`, look: "amber", head: `${next.length} more ${next.length === 1 ? "closes" : "close"} the week after`, sub: `Due ${spanOf(next)}${withParents(next)}`, count: next.length, pick: { on: "stretch", stretch: "next" } });
  // Weeks out: the day that carries the most.
  const heaviest = reading.days.filter((d) => d.day > STRIP.floor + ahead + STRIP.closing && d.dates.length > 1).sort((a, b) => b.dates.length - a.dates.length || a.day - b.day)[0];
  if (heaviest) nexts.push({ key: "heaviest", when: "Weeks out", look: "plain", head: `${shortDate(heaviest.date)} carries ${countOf(heaviest.dates.length, "date")}`, sub: `${heaviest.family ? `${heaviest.family} parent date · ` : ""}${heaviest.unasked ? `${heaviest.unasked} to ask by ${askByDate(heaviest.date)}` : "someone is on every one"}`, count: heaviest.dates.length, pick: { on: "day", day: heaviest.day }, day: heaviest.day });

  const lands = reading.days.filter((d) => d.parents.length);
  const tone = { amber: "text-orbit-amber", red: "text-orbit-red", plain: "text-orbit-muted" } as const;

  return (
    <div data-brief className="flex flex-col gap-[7px] pt-0.5" onMouseLeave={() => onHover(null)}>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
        <p className={cn(overline, "min-w-0 flex-1 text-orbit-muted")}>{ahead ? `If nothing changes by ${shortDate(addDays(today, ahead))}` : "As things stand today"}</p>
        <div role="group" aria-label="Look ahead to" className="inline-flex flex-wrap gap-0.5 rounded-lg border border-orbit-rule p-0.5">
          {LOOK_AHEAD.map((days) => (
            <button key={days} type="button" aria-pressed={ahead === days} onClick={() => onAhead(days)} className={cn("inline-flex min-h-[30px] items-center whitespace-nowrap rounded-md px-2.5 text-[12.5px] font-[580]", ahead === days ? "bg-orbit-raised text-orbit-ink shadow-[inset_0_0_0_1px_rgb(var(--orbit-line))]" : "text-orbit-muted hover:text-orbit-ink")}>
              {days ? shortDate(addDays(today, days)) : "Today"}
            </button>
          ))}
        </div>
      </div>
      <h3 className="text-balance font-orbit-serif text-[clamp(25px,2.2vw,31px)] font-[450] leading-[1.15] tracking-[-0.025em] text-orbit-ink">{headline}</h3>
      <p className="max-w-[560px] text-[15px] leading-[1.45] text-orbit-text">{lead}</p>

      {/* Parent announcements come first. */}
      {lands.length ? (
        <>
          <p className={cn(overline, "pt-1.5 text-orbit-gold")}>
            {countOf(totals.parents, "NIH parent announcement")} on {countOf(lands.length, "date")}
          </p>
          <ol className="flex flex-wrap gap-x-1.5 gap-y-[5px]" data-part="parents">
            {lands.map((d) => (
              <li key={d.day}>
                <button
                  type="button"
                  aria-pressed={pick?.on === "day" && pick.day === d.day}
                  aria-label={`${shortDate(d.date)}: ${countOf(d.parents.length, "NIH parent announcement")}, ${d.family}`}
                  onMouseEnter={() => onHover({ on: "day", day: d.day })}
                  onFocus={() => onHover({ on: "day", day: d.day })}
                  onBlur={() => onHover(null)}
                  onClick={() => onPick({ on: "day", day: d.day })}
                  className={cn("inline-flex min-h-[28px] items-baseline gap-[7px] whitespace-nowrap rounded-md border px-2 hover:border-orbit-gold hover:bg-orbit-gold/[0.07]", hover?.day === d.day || (pick?.on === "day" && pick.day === d.day) ? "border-orbit-gold bg-orbit-gold/[0.07]" : "border-orbit-gold/30")}
                >
                  <span className="font-orbit-mono text-[10.5px] uppercase tracking-[0.04em] text-orbit-text">{shortDate(d.date)}</span>
                  <span className="text-[13px] font-[650] text-orbit-gold">{d.family}</span>
                  <span className="font-orbit-mono text-[10.5px] text-orbit-muted">{d.parents.length}</span>
                </button>
              </li>
            ))}
          </ol>
        </>
      ) : null}

      {nexts.length ? (
        <>
          <p className={cn(overline, "pt-1.5 text-orbit-blue")}>Matched notices that need someone</p>
          <ol className="flex flex-col border-b border-orbit-rule" data-part="dates">
            {nexts.map((n) => (
              <li key={n.key}>
                <button type="button" data-next={n.key} onMouseEnter={() => onHover(n.day == null ? null : { on: "day", day: n.day })} onClick={() => onPick(n.pick)} className="group grid w-full grid-cols-[84px_minmax(0,1fr)_40px] items-start gap-3 border-t border-orbit-rule py-[7px] text-left">
                  <span className={cn("pt-0.5 font-orbit-mono text-[10.5px] uppercase leading-normal tracking-[0.04em]", tone[n.look])}>{n.when}</span>
                  <span className="flex min-w-0 flex-col gap-px">
                    <span className="text-[15px] font-semibold leading-[1.35] text-orbit-ink group-hover:underline group-hover:underline-offset-4">{n.head}</span>
                    <span className="truncate text-[12.5px] leading-[1.4] text-orbit-muted">{n.sub}</span>
                  </span>
                  {n.count == null ? (
                    <span className="flex justify-end pt-2">{n.mark ? <DateMark kind={n.mark.kind} mark={n.mark.mark} /> : null}</span>
                  ) : (
                    <span className={cn("text-right font-orbit-serif text-[27px] font-[450] leading-none tracking-[-0.03em]", n.look === "plain" ? "text-orbit-ink" : tone[n.look])}>{n.count}</span>
                  )}
                </button>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="pt-1.5 text-[14px] text-orbit-muted">No date in the ten weeks needs anyone right now.</p>
      )}
    </div>
  );
}
