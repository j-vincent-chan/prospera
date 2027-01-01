"use client";

import Link from "next/link";
import { useId, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useMeKey } from "@/components/orbit/investigator/me-key";
import { button, fold, foldSummary, overline } from "@/components/orbit/opportunity/styles";
import { countOf } from "@/lib/orbit/dates";
import { firstToStart, LABEL_SHARE, LANE_NOTE, LANE_WORD, layoutTime, MARK_SHARE, SPAN_WORD, TIME_LANES, type Placed, type TimeFunding, type TimeItem, type TimeLane, type TimeOpen, type TimeSpan } from "@/lib/orbit/investigator/time-layout";
import { investigatorPath } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * "Your time and your money" on an investigator's Today (investigator plan,
 * step 5): a bar for each opportunity, from the day to start writing to the
 * day it is due, over the person's own grants.
 *
 * `time.ts` decides every date and word, and `time-layout.ts` every
 * position; this draws them. The server sends the opportunities with the
 * page and the grants after it: until they come, `funding` is null and their
 * lane says so.
 *
 * Choosing a bar writes nothing and leaves nothing: it fills the line under
 * the chart. The list below has every date in words, whatever the window or
 * the filter, and is all there is at 900 pixels and below.
 */
const ROW = 60;
const GRANT = 32;
/** A general date's row: a mark and the award types beside it. */
const MARK = 34;
const pct = (x: number): string => `${(x * 100).toFixed(3)}%`;
const LOOK: Record<TimeLane, { bar: string; end: string; dot: string }> = {
  waiting: { bar: "bg-orbit-blue", end: "bg-orbit-blue", dot: "bg-orbit-blue" },
  found: { bar: "bg-orbit-blue/45", end: "bg-orbit-blue/80", dot: "bg-orbit-blue/45" },
  pursuing: { bar: "bg-orbit-mint/70", end: "bg-orbit-mint", dot: "bg-orbit-mint" },
  // Gold as the office's pages mark them, and hollow so that it is not taken for a grant.
  general: { bar: "bg-orbit-gold", end: "bg-orbit-gold", dot: "border border-orbit-gold" },
  funding: { bar: "bg-orbit-gold/60", end: "bg-orbit-gold", dot: "bg-orbit-gold" },
};
const chip = "inline-flex min-h-[40px] items-center gap-2 rounded-[7px] border px-3 text-[14px]";
const isGrant = (i: TimeItem) => i.kind === "grant" || i.kind === "shared";

function Bar({ p, top, on, onPick }: { p: Placed; top: number; on: boolean; onPick: () => void }) {
  const { item } = p;
  if (isGrant(item)) {
    return (
      <button type="button" data-time-item={item.id} aria-pressed={on} onClick={onPick} title={`${item.title}, ${item.sub}`} className="absolute text-left" style={{ top: top + 3, left: pct(p.from), right: 0, height: GRANT - 4 }}>
        <span aria-hidden="true" className={cn("absolute inset-y-0 left-0 rounded-r-[3px] border", item.kind === "shared" ? "border-orbit-line" : item.short ? "border-orbit-gold bg-orbit-gold/25" : "border-orbit-gold/50 bg-orbit-gold/10", !p.ends && "rounded-r-none border-r-0")} style={{ width: pct((p.to - p.from) / (1 - p.from || 1)) }} />
        <span className={cn("absolute inset-0 flex items-center px-2.5 text-[13px] text-orbit-ink", on && "underline underline-offset-4")}>
          <span className="truncate font-semibold">{item.title}</span>
          <span className="flex-none whitespace-pre text-orbit-text">, {item.sub}</span>
        </span>
      </button>
    );
  }
  if (item.kind === "general") {
    // Near the window's end the words stand before the mark, so that they are not cut off.
    const before = p.label < p.from;
    return (
      <>
        <span aria-hidden="true" data-general-mark className="absolute w-[2px] bg-orbit-gold" style={{ top: top + 6, height: MARK - 12, left: `calc(${pct(p.from)} - 1px)` }} />
        <button type="button" data-time-item={item.id} aria-pressed={on} onClick={onPick} title={`${item.title}. ${item.sub}`} className={cn("group absolute flex items-center gap-2 px-2.5", before ? "justify-end text-right" : "text-left")} style={{ top, height: MARK, left: pct(p.label), width: pct(MARK_SHARE) }}>
          <span className={cn("truncate font-orbit-mono text-[12.5px] font-medium text-orbit-gold group-hover:underline group-hover:underline-offset-4", on && "underline underline-offset-4")}>{item.mark ?? item.title}</span>
          <span className="sr-only">. {item.sub}</span>
        </button>
      </>
    );
  }
  const look = LOOK[item.lane];
  return (
    <>
      <span aria-hidden="true" className={cn("absolute h-[5px]", look.bar)} style={{ top: top + 46, left: pct(p.from), width: `max(3px, ${pct(p.to - p.from)})` }} />
      {p.ends ? <span aria-hidden="true" className={cn("absolute h-[13px] w-[3px]", look.end)} style={{ top: top + 42, left: `calc(${pct(p.to)} - 1.5px)` }} /> : null}
      <button type="button" data-time-item={item.id} aria-pressed={on} onClick={onPick} title={`${item.title}. ${item.sub}`} className="group absolute flex flex-col justify-center px-1.5 text-left" style={{ top, left: pct(p.label), width: pct(LABEL_SHARE), height: 44 }}>
        <span className={cn("block truncate text-[13.5px] font-semibold leading-[1.35] text-orbit-ink group-hover:underline group-hover:underline-offset-4", on && "underline underline-offset-4")}>{item.title}</span>
        <span className={cn("block truncate text-[12.5px] leading-[1.35]", item.short ? "text-orbit-amber" : "text-orbit-text")}>{item.sub}</span>
      </button>
    </>
  );
}

export function MeTimeChart({ time, funding, fix = false, weeks = null }: { time: TimeOpen; funding: TimeFunding | null; /** Where the person marks the weeks they are away. The chart itself writes nothing. */ weeks?: ReactNode; /** "My record" is a page here: a grant with a wrong date can be put right there. */ fix?: boolean }) {
  const token = useMeKey();
  const id = useId();
  const [span, setSpan] = useState<TimeSpan>("weeks");
  const [only, setOnly] = useState<TimeLane | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  const items = useMemo(() => [...time.items, ...(funding?.items ?? [])], [time.items, funding]);
  const away = useMemo(() => (time.weeks ?? []).filter((w) => w.away).map((w) => w.on), [time.weeks]);
  const layout = useMemo(() => layoutTime(items, time.today, span, away), [items, time.today, span, away]);
  // The lane of NIH's general dates is there only where there is one to mark: without any, it would be an empty row on everyone's chart.
  const lanes = useMemo(() => TIME_LANES.filter((l) => l !== "general" || items.some((i) => i.kind === "general")), [items]);
  const shown = lanes.filter((l) => !only || l === only);
  const drawn = shown.flatMap((l) => layout.lanes[l].placed.map((p) => p.item));
  const chosen = drawn.find((i) => i.id === picked) ?? drawn.find((i) => i.id === firstToStart(drawn)) ?? null;
  const total = lanes.reduce((n, l) => n + layout.lanes[l].placed.length, 0);
  const later = layout.later.filter((i) => !only || i.lane === only).length;
  const undated = time.undated.filter((i) => !only || i.lane === only).length;
  const rest = [later ? `${countOf(later, "more")} ${later === 1 ? "starts" : "start"} after these ${SPAN_WORD[span]}.` : null, undated ? `${countOf(undated, "opportunity", "opportunities")} ${undated === 1 ? "has" : "have"} no date to draw.` : null].filter(Boolean).join(" ");
  const lines: CSSProperties = { left: pct(layout.today) };

  return (
    <section aria-labelledby={id} data-time-chart={funding ? "ready" : "loading"} className="flex flex-col border-t border-orbit-rule pb-9 pt-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pb-3">
        <h2 id={id} className={cn(overline, "text-orbit-blue")}>
          Your time and your money
        </h2>
        <div role="group" aria-label="How far ahead" className="inline-flex rounded-[8px] border border-orbit-line p-[3px] max-[900px]:hidden">
          {(["weeks", "months"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={span === s} onClick={() => setSpan(s)} className={cn("min-h-[34px] rounded-[5px] px-3 text-[14px]", span === s ? "bg-orbit-raised font-semibold text-orbit-ink" : "text-orbit-text hover:text-orbit-ink")}>
              {SPAN_WORD[s]}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Show on the chart" className="ml-auto flex flex-wrap gap-1 max-[900px]:hidden">
          <button type="button" aria-pressed={!only} onClick={() => setOnly(null)} className={cn(chip, !only ? "border-orbit-line bg-orbit-raised text-orbit-ink" : "border-transparent text-orbit-text hover:text-orbit-ink")}>
            Everything <span className="font-orbit-mono text-[11.5px] text-orbit-muted">{total}</span>
          </button>
          {lanes.map((l) => (
            <button key={l} type="button" aria-pressed={only === l} onClick={() => setOnly(only === l ? null : l)} className={cn(chip, only === l ? "border-orbit-line bg-orbit-raised text-orbit-ink" : "border-transparent text-orbit-text hover:text-orbit-ink")}>
              <span aria-hidden="true" className={cn("size-[9px] rounded-[2px]", LOOK[l].dot)} />
              {LANE_WORD[l]} <span className="font-orbit-mono text-[11.5px] text-orbit-muted">{l === "funding" && !funding ? "–" : layout.lanes[l].placed.length}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="max-[900px]:hidden">
        <div aria-hidden="true" className="grid grid-cols-[150px_minmax(0,1fr)] border-t border-orbit-rule">
          <span className={cn(overline, "self-center text-orbit-muted")}>{span === "weeks" ? "Week of" : "Month"}</span>
          <div className="relative h-[38px]">
            {layout.columns.map((c, i) => (
              <span key={c.label} className={cn("absolute inset-y-0 flex items-center whitespace-nowrap border-l border-orbit-rule pl-1.5 font-orbit-mono text-[11px]", i ? "text-orbit-muted" : "text-orbit-ink")} style={{ left: pct(c.x) }}>
                {/* A week is narrower than its date on a smaller screen: every other one is named there. */}
                <span className={cn(span === "weeks" && i % 2 === 1 && "max-[1240px]:hidden")}>{c.label}</span>
              </span>
            ))}
          </div>
        </div>
        {shown.map((l) => {
          const lane = layout.lanes[l];
          const waiting = l === "funding" && !funding;
          const note = l === "funding" ? (funding?.note ?? null) : null;
          const grants = lane.placed.filter((p) => isGrant(p.item)).length;
          const dated = lane.rows - grants;
          const rowHeight = l === "general" ? MARK : ROW;
          const noteTop = dated * rowHeight + grants * GRANT;
          return (
            <div key={l} role="group" aria-label={LANE_WORD[l]} data-lane={l} className="grid grid-cols-[150px_minmax(0,1fr)] border-t border-orbit-rule">
              <div className="flex flex-col gap-0.5 py-3 pr-3">
                <span className="text-[14px] font-semibold text-orbit-ink">{LANE_WORD[l]}</span>
                <span className="text-[12.5px] text-orbit-muted">{LANE_NOTE[l]}</span>
              </div>
              {/* While the grants are read, their lane keeps the room a renewal date and two grants take, so the list under it stays put. */}
              <div className="relative my-1.5" style={{ minHeight: waiting ? ROW + 2 * GRANT : Math.max(48, noteTop + (note ? 32 : 0)) }}>
                {layout.away.map((a) => (
                  <span key={a.from} aria-hidden="true" data-away className="absolute -inset-y-1.5 bg-[repeating-linear-gradient(135deg,transparent_0_5px,currentColor_5px_6px)] text-orbit-line" style={{ left: pct(a.from), width: pct(a.to - a.from) }} />
                ))}
                <span aria-hidden="true" data-today className="absolute -inset-y-1.5 w-px bg-orbit-ink/70" style={lines} />
                {lane.placed.map((p) => (
                  <Bar key={p.item.id} p={p} top={isGrant(p.item) ? dated * ROW + (p.row - dated) * GRANT : p.row * rowHeight} on={chosen?.id === p.item.id} onPick={() => setPicked(p.item.id)} />
                ))}
                {waiting || note || !lane.placed.length ? (
                  <p role={waiting ? "status" : undefined} className="absolute right-0 pl-2.5 pt-2 text-[13.5px] text-orbit-muted" style={{ top: waiting ? 6 : noteTop, ...lines }}>
                    {waiting ? "Reading your grants…" : (note ?? "Nothing here in this window.")}
                  </p>
                ) : null}
              </div>
            </div>
          );
        })}
        <p className="flex items-center gap-2 border-t border-orbit-rule pt-2.5 text-[13px] text-orbit-muted">
          How to read this
          <HelpMark about="How to read this">
            Each bar runs from the day to start writing to the day it is due. What an application usually takes is an estimate. {layout.lanes.general.placed.length ? "A gold mark is a date for one of NIH’s general announcements, which are open to any field. " : ""}
            {away.length ? "Striped weeks are the ones you are away. " : ""}
            {rest}
          </HelpMark>
        </p>
        {chosen ? (
          <div aria-live="polite" data-time-chosen={chosen.id} className="mt-3 flex flex-wrap items-center gap-x-7 gap-y-3 rounded-[10px] bg-orbit-raised px-6 py-4">
            <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-0.5">
              <p className="text-[15px] font-semibold text-orbit-ink">{chosen.title}</p>
              <p className="text-[14px] text-orbit-text">
                {isGrant(chosen) || chosen.kind === "general" ? null : `${chosen.sub.split(" · ")[0]}. `}
                {chosen.said}
              </p>
            </div>
            <p className={cn("font-orbit-serif text-[26px] font-[450] leading-tight tracking-[-0.015em]", chosen.short && !isGrant(chosen) ? "text-orbit-amber" : "text-orbit-ink")}>{chosen.head}</p>
            {chosen.href ? (
              <Link href={chosen.href} prefetch={false} className={button}>
                {chosen.kind === "general" ? "See the list" : "Open it"}<span className="sr-only">: {chosen.title}</span>
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>

      <details className={cn(fold, "mt-4 max-[900px]:mt-0")}>
        <summary className={foldSummary}>
          <span aria-hidden="true" className="text-orbit-muted group-open:rotate-90">
            ›
          </span>
          Read these dates as a list
        </summary>
        <div className="grid gap-x-10 gap-y-6 pb-4 pt-1 min-[901px]:grid-cols-2">
          {lanes.map((l) => {
            const dated = items.filter((i) => i.lane === l).sort((a, b) => Number(isGrant(a)) - Number(isGrant(b)) || (a.due ?? "9999").localeCompare(b.due ?? "9999"));
            const none = time.undated.filter((i) => i.lane === l);
            const note = l === "funding" ? (funding ? funding.note : "Reading your grants…") : null;
            return (
              <div key={l} data-time-list={l}>
                <h3 className={cn(overline, "pb-1 text-orbit-muted")}>{LANE_WORD[l]}</h3>
                <ul className="flex flex-col">
                  {dated.map((i) => (
                    <li key={i.id} className="border-t border-orbit-rule py-2.5 text-[14px] text-orbit-text">
                      <span className="block font-semibold text-orbit-ink">{i.href ? <Link href={i.href} prefetch={false} className="text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4">{i.title}</Link> : i.title}</span>
                      {isGrant(i) ? i.head : i.sub.replace(" · ", ", ")}. {i.said}
                    </li>
                  ))}
                  {none.map((i) => (
                    <li key={i.id} className="border-t border-orbit-rule py-2.5 text-[14px] text-orbit-text">
                      <Link href={i.href} prefetch={false} className="block font-semibold text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4">{i.title}</Link>
                      {i.said}
                    </li>
                  ))}
                </ul>
                {note || (!dated.length && !none.length) ? <p className="border-t border-orbit-rule py-2.5 text-[14px] text-orbit-muted">{note ?? "Nothing here."}</p> : null}
              </div>
            );
          })}
        </div>
      </details>
      {weeks}
      {fix ? (
        <p className="border-t border-orbit-rule pt-2.5 text-[14px] text-orbit-text">
          Is a grant missing, or its end date wrong?{" "}
          <Link href={investigatorPath(token, "grants")} prefetch={false} className="text-orbit-blue underline underline-offset-4 max-[900px]:inline-flex max-[900px]:min-h-[44px] max-[900px]:items-center">
            Fix it under Funding
          </Link>
        </p>
      ) : null}
    </section>
  );
}
