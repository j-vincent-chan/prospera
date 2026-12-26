"use client";

import { useMemo, useState } from "react";
import { overline } from "@/components/orbit/opportunity/styles";
import { StripLine, type LineHover } from "@/components/orbit/today/today-strip-line";
import { DateList, DateMark, ParentMark, StripDetail } from "@/components/orbit/today/today-strip-parts";
import { RingsBrief, StripRings, type RingsHover } from "@/components/orbit/today/today-strip-rings";
import type { ParentDate, StripDate } from "@/lib/orbit/today";
import { DEFAULT_STRIP_VIEW, KEY_WORD, listOf, readStrip, samePick, STRIP_KEYS, STRIP_VIEW_COOKIE, STRIP_VIEW_COOKIE_MAX_AGE, STRIP_VIEWS, stripTicks, VIEW_WORD, type StripKey, type StripPick, type StripView } from "@/lib/orbit/today-strip";
import { lineLayouts } from "@/lib/orbit/today-strip-line";
import { layoutRings } from "@/lib/orbit/today-strip-rings";
import { cn } from "@/lib/utils/cn";

/**
 * The approach (spec section 2): the next ten weeks of dates, as one of two
 * pictures (owner's choice, 2026-12-25).
 *
 *   - The line is what the page opens on: every date stacked on its day,
 *     with the parent announcements in a lane of their own
 *     (`today-strip-line.tsx`).
 *   - The rings are one click away: every date by its distance from today,
 *     nobody asked on the left and asked on the right, with the ten weeks
 *     read out in words beside them (`today-strip-rings.tsx`).
 *
 * Both are drawn from one reading of the same dates (`readStrip`), so a
 * count on one is the count on the other. The picture a person chose is kept
 * in a cookie for that browser, and the server draws it the next time.
 *
 * A picture is a picture of the list under it. The list has every date, is
 * what a screen reader and a keyboard reach, and is all there is at 900
 * pixels and below, where it stays folded until it is asked for.
 *
 * The legend is also a way to look: pressing one of its entries fades
 * everything else on the picture, and pressing it again brings it back.
 *
 * Wherever a day's dates are listed, its NIH parent announcements come first
 * (owner's request, 2026-12-25), and hovering a parent date lists the
 * announcements due that day. Nobody is recommended for a parent
 * announcement, so nothing here offers to write to anyone about one.
 */

type Props = {
  dates: readonly StripDate[];
  /** NIH parent announcements, which are marked and listed apart. */
  parents?: readonly ParentDate[];
  /** The day the page was built for, as an ISO day. */
  today: string;
  /** The picture to open on: the one this browser last chose. */
  view?: StripView;
};

/** The mark beside each entry of the legend. */
function KeyMark({ entry }: { entry: StripKey }) {
  if (entry === "all") return null;
  if (entry === "parents") return <ParentMark />;
  if (entry === "internal") return <DateMark kind="internal" mark="decide" />;
  return <DateMark kind="sponsor" mark={entry === "unasked" ? "open" : entry === "asked" ? "answered" : entry} />;
}

export function TodayStrip({ dates, parents = [], today, view: opened = DEFAULT_STRIP_VIEW }: Props) {
  const [view, setView] = useState<StripView>(opened);
  const [ahead, setAhead] = useState(0);
  const [only, setOnly] = useState<StripKey>("all");
  const [onLine, setOnLine] = useState<LineHover | null>(null);
  const [onRings, setOnRings] = useState<RingsHover | null>(null);
  const [pick, setPick] = useState<StripPick | null>(null);

  // Looking ahead belongs to the rings' reading. The line always shows today.
  const looking = view === "rings" ? ahead : 0;
  const reading = useMemo(() => readStrip(dates, parents, today, looking), [dates, parents, today, looking]);
  const ticks = useMemo(() => stripTicks(today), [today]);
  const lines = useMemo(() => (view === "line" ? lineLayouts(reading) : []), [view, reading]);
  const rings = useMemo(() => (view === "rings" ? layoutRings(reading) : null), [view, reading]);
  const list = pick ? listOf(reading, pick) : null;
  const pickKey = pick ? `${pick.on}:${pick.on === "day" ? pick.day : pick.on === "stretch" ? pick.stretch : pick.key}` : "";

  const { totals } = reading;
  const counts: Record<StripKey, number> = { all: totals.dates, unasked: totals.unasked, asked: totals.asked, developing: totals.developing, internal: totals.internal, tight: totals.tight, parents: totals.parents };
  const toggle = (next: StripPick) => setPick((was) => (samePick(was, next) ? null : next));
  const close = () => setPick(null);

  const lookAhead = (days: number) => {
    setAhead(days);
    setPick(null);
    setOnRings(null);
  };

  const choose = (next: StripView) => {
    setView(next);
    setPick(null);
    setOnLine(null);
    setOnRings(null);
    // Kept for this browser, so the server draws the same picture next time. It names a picture and nothing else.
    document.cookie = `${STRIP_VIEW_COOKIE}=${next}; path=/; max-age=${STRIP_VIEW_COOKIE_MAX_AGE}; samesite=lax`;
  };

  return (
    <section aria-label="The approach: the next ten weeks" data-view={view} className="flex flex-col gap-2 border-t border-orbit-rule py-4">
      <div className="flex flex-wrap items-center gap-x-[18px] gap-y-1.5">
        <h2 className={cn(overline, "flex-none text-orbit-blue")}>The approach · Next ten weeks</h2>
        <div role="group" aria-label="Picture of the approach" className="inline-flex gap-0.5 rounded-lg border border-orbit-rule p-0.5 max-[900px]:hidden">
          {STRIP_VIEWS.map((v) => (
            <button key={v} type="button" data-picture={v} aria-pressed={view === v} title={VIEW_WORD[v].says} onClick={() => choose(v)} className={cn("inline-flex min-h-[28px] items-center rounded-md px-2.5 text-[12.5px] font-[580]", view === v ? "bg-orbit-raised text-orbit-ink shadow-[inset_0_0_0_1px_rgb(var(--orbit-line))]" : "text-orbit-muted hover:text-orbit-ink")}>
              {VIEW_WORD[v].label}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Single out on the picture" className="ml-auto flex flex-wrap items-center gap-x-1 gap-y-0.5 max-[900px]:hidden">
          {STRIP_KEYS.filter((k) => k === "all" || counts[k] > 0).map((k) => (
            <button
              key={k}
              type="button"
              data-legend={k === "parents" ? "parent" : k}
              aria-pressed={only === k}
              onClick={() => setOnly((was) => (was === k ? "all" : k))}
              className={cn("inline-flex min-h-[30px] items-center gap-[7px] whitespace-nowrap rounded-md px-2 text-[12.5px]", only === k ? "bg-orbit-raised text-orbit-ink shadow-[inset_0_0_0_1px_rgb(var(--orbit-line))]" : "text-orbit-muted hover:bg-orbit-panel hover:text-orbit-ink")}
            >
              <KeyMark entry={k} />
              {KEY_WORD[k]}{" "}
              <span className="font-orbit-mono text-[11px] text-orbit-muted">{counts[k]}</span>
            </button>
          ))}
        </div>
      </div>

      {dates.length === 0 ? <p className="text-[14px] text-orbit-muted">No dates on file for a notice with someone in range.</p> : null}

      {view === "line" ? (
        <>
          {/* The line is a picture of the list: hidden from a screen reader, which reads the list. */}
          <div aria-hidden="true">
            <StripLine reading={reading} layouts={lines} ticks={ticks} hover={onLine} pick={pick} only={only} onHover={setOnLine} onPick={toggle} />
          </div>
          {/* What the day or the stretch that was clicked holds. Only the picture can open it, so it is drawn only where the picture is. */}
          {list ? (
            <div className="max-[900px]:hidden">
              <StripDetail key={pickKey} list={list} onClose={close} />
            </div>
          ) : null}
        </>
      ) : rings ? (
        <StripRings reading={reading} layout={rings} hover={onRings} pick={pick} only={only} onHover={setOnRings} onPick={toggle}>
          {list ? <StripDetail key={pickKey} list={list} onClose={close} closeLabel="Back to the reading" beside /> : <RingsBrief reading={reading} hover={onRings} pick={pick} onAhead={lookAhead} onHover={setOnRings} onPick={toggle} />}
        </StripRings>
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
