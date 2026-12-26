"use client";

import Link from "next/link";
import { useState } from "react";
import { button, overline, quiet } from "@/components/orbit/opportunity/styles";
import { TierMark } from "@/components/orbit/tier-mark";
import { countOf, shortDate } from "@/lib/orbit/dates";
import { PARENT_NOTE } from "@/lib/orbit/opportunities/parent";
import type { ParentDate, StripDate } from "@/lib/orbit/today";
import { askByDate, isInHand, isUnasked, markOf, weekdayOf, whenWords, type StripDay, type StripItem, type StripList, type StripMark } from "@/lib/orbit/today-strip";
import { cn } from "@/lib/utils/cn";

/**
 * The parts the two pictures of the approach share: the marks, the lists a
 * click opens, and the card a hover raises. Nothing here decides anything:
 * which mark a date takes and what a list holds are worked out in
 * `lib/orbit/today-strip.ts`.
 *
 * Wherever a day's dates are listed, its NIH parent announcements come first
 * (owner's request, 2026-12-25).
 */

/** How a date's mark is drawn as a dot. An internal deadline is a diamond whatever its mark. */
const DOT: Record<StripMark, string> = {
  open: "rounded-full border-[1.5px] border-orbit-blue",
  closing: "rounded-full border-[1.5px] border-orbit-amber",
  lost: "rounded-full border-[1.5px] border-orbit-red",
  tight: "rounded-full border-[1.5px] border-orbit-muted bg-orbit-ground",
  decide: "rounded-full border-[1.5px] border-orbit-amber",
  asked: "rounded-full bg-orbit-blue/60",
  answered: "rounded-full bg-orbit-blue",
  developing: "rounded-full bg-orbit-mint",
};

/**
 * One date's mark. A ring is a date nobody has been asked about: blue with
 * time to ask, the date color when the last day to ask is near, grey once it
 * is inside thirty days. A filled dot has someone on it: asked, answered
 * (brighter) or developing (mint). A diamond is an internal deadline, hollow
 * until someone has been asked.
 */
export function DateMark({ kind, mark, className }: { kind: StripDate["kind"]; mark: StripMark; className?: string }) {
  return <span aria-hidden="true" data-mark={mark} className={cn("block flex-none", kind === "internal" ? cn("size-2 rotate-45 border-[1.5px] border-orbit-amber", mark === "decide" ? "bg-orbit-ground" : "bg-orbit-amber") : cn("size-[9px]", DOT[mark]), className)} />;
}

/** A parent announcement's mark: a gold square. */
export function ParentMark({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("block size-[9px] flex-none bg-orbit-gold", className)} />;
}

/** The color a standing is said in: the date color where it is the office's move, mint for an application in development. */
const standingLook = (d: Pick<StripItem, "mark" | "waiting">): string => (d.waiting || d.mark === "decide" || d.mark === "closing" ? "text-orbit-amber" : d.mark === "lost" ? "text-orbit-red" : d.mark === "developing" ? "text-orbit-mint" : d.mark === "tight" ? "text-orbit-muted" : "text-orbit-text");

/** `beside` is the list in the narrow column beside the rings, where the day is already said over it. */
export function ParentList({ parents, beside = false }: { parents: readonly ParentDate[]; beside?: boolean }) {
  return (
    <ol className="flex flex-col" data-parents>
      {parents.map((p) => (
        <li key={p.id} className="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-orbit-rule py-2 first:border-t-0">
          <ParentMark />
          <span className={cn("w-[190px] flex-none font-orbit-mono text-[11px] uppercase tracking-[0.05em] text-orbit-muted", beside && "min-[1380px]:w-[136px]")}>
            {p.when} · Parent{p.code ? ` ${p.code}` : ""}
          </span>
          <Link href={p.href} className="inline-flex min-w-0 flex-[1_1_220px] items-center text-[14px] font-medium text-orbit-text hover:underline hover:underline-offset-4 max-[900px]:min-h-[44px]">
            {p.title}
          </Link>
          {p.day != null ? <span className={cn("flex-none text-[13px] text-orbit-muted", beside && "min-[1380px]:hidden")}>{whenWords(p.day)}</span> : null}
        </li>
      ))}
    </ol>
  );
}

/** Every date, one line each: what a screen reader and a keyboard reach, and all there is on a small screen. */
export function DateList({ dates, ahead = 0 }: { dates: readonly StripDate[]; ahead?: number }) {
  return (
    <ol className="flex flex-col">
      {dates.map((d) => {
        const mark = markOf(d, ahead);
        return (
          <li key={d.id} className="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-orbit-rule py-2 first:border-t-0">
            <DateMark kind={d.kind} mark={mark} />
            <span className={cn("w-[190px] flex-none font-orbit-mono text-[11px] uppercase tracking-[0.05em]", d.kind === "internal" ? "text-orbit-amber" : "text-orbit-muted")}>{d.sub}</span>
            <Link href={d.href} className={cn("inline-flex min-w-0 flex-[1_1_220px] items-center text-[14px] hover:underline hover:underline-offset-4 max-[900px]:min-h-[44px]", d.tight ? "font-medium text-orbit-muted" : "font-semibold text-orbit-ink")}>
              {d.title}
            </Link>
            <span className={cn("min-w-0 flex-[0_1_300px] text-[13px]", standingLook({ mark, waiting: d.waiting }))}>{d.standing}</span>
            <span className="w-[88px] flex-none text-right text-[13px] text-orbit-muted max-[900px]:w-auto">{whenWords(d.day)}</span>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// The card a hover raises
// ---------------------------------------------------------------------------

/** How many of a day's parent announcements and dates a card names before it says how many more there are. */
export type CardRoom = { parents: number; dates: number };

/**
 * One day, in a card: its parent announcements first, then its dates. A card
 * raised from a parent date gives the room to the announcements.
 */
export function DayCard({ day, room, className, style }: { day: StripDay; room: CardRoom; className?: string; style?: React.CSSProperties }) {
  const first = day.dates[0];
  const internal = day.dates.find((d) => d.kind === "internal");
  const chips: Array<[number, string, StripMark]> = [
    [day.unasked, "nobody asked", day.closing ? "closing" : day.lost ? "lost" : "open"],
    [day.tight, "inside 30 days", "tight"],
    [day.asked, "asked", "answered"],
    [day.developing, "developing", "developing"],
  ];
  const alert = internal
    ? { text: `Internal deadline: ${internal.title}. ${internal.standing}.`, look: "text-orbit-amber" }
    : day.closing
      ? { text: `The last day to ask is ${askByDate(day.date)}. After that it is too late to start.`, look: "text-orbit-amber" }
      : day.lost
        ? { text: `The last day to ask is ${askByDate(day.date)}, before the day you are looking ahead to.`, look: "text-orbit-red" }
        : null;
  return (
    <div role="status" data-card={day.date} className={cn("pointer-events-none absolute z-20 flex w-[330px] flex-col gap-1.5 rounded-lg border border-orbit-line bg-orbit-raised px-3.5 pb-[11px] pt-3 shadow-[0_14px_34px_rgb(0_0_0/0.5)]", className)} style={style}>
      <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <span className="font-orbit-serif text-[21px] font-[450] leading-[1.15] tracking-[-0.02em] text-orbit-ink">
          {weekdayOf(day.date)}, {shortDate(day.date)}
        </span>
        <span className="font-orbit-mono text-[10px] uppercase tracking-[0.03em] text-orbit-muted">
          {whenWords(day.day)}
          {first ? ` · ${first.working} working` : ""}
        </span>
      </p>
      {day.parents.length ? (
        <>
          <p className={cn(overline, "pt-[3px] text-[10.5px] text-orbit-gold")}>{countOf(day.parents.length, "NIH parent announcement")}</p>
          <ul className="flex flex-col gap-[3px]">
            {day.parents.slice(0, room.parents).map((p) => (
              <li key={p.id} className="grid grid-cols-[9px_minmax(0,1fr)] items-baseline gap-[9px] text-[13px] leading-[1.35] text-orbit-text">
                <ParentMark className="-translate-y-px" />
                <span>{p.title}</span>
              </li>
            ))}
          </ul>
          {day.parents.length > room.parents ? <p className="pl-[18px] text-[12px] text-orbit-muted">+{day.parents.length - room.parents} more</p> : null}
        </>
      ) : null}
      {day.dates.length ? (
        <>
          <p className={cn(overline, "pt-[3px] text-[10.5px] text-orbit-blue")}>{countOf(day.dates.length, "matched notice")}</p>
          <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px] text-orbit-text">
            {chips
              .filter(([n]) => n > 0)
              .map(([n, word, mark]) => (
                <span key={word} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <DateMark kind="sponsor" mark={mark} />
                  {n} {word}
                </span>
              ))}
          </p>
          {alert ? <p className={cn("text-[12.5px] leading-[1.4]", alert.look)}>{alert.text}</p> : null}
          <ul className="flex flex-col gap-[3px]">
            {day.dates.slice(0, room.dates).map((d) => (
              <li key={d.id} className="grid grid-cols-[9px_minmax(0,1fr)] items-baseline gap-[9px] text-[13px] leading-[1.35] text-orbit-text">
                <DateMark kind={d.kind} mark={d.mark} className="-translate-y-px" />
                <span className="truncate">{d.title}</span>
              </li>
            ))}
          </ul>
          {day.dates.length > room.dates ? <p className="pl-[18px] text-[12px] text-orbit-muted">+{day.dates.length - room.dates} more</p> : null}
        </>
      ) : null}
      <p className="mt-0.5 border-t border-orbit-rule pt-1.5 text-[11.5px] text-orbit-muted">Click to keep this open</p>
    </div>
  );
}

/** One date, in a card: the parent announcements that share its day first, then the notice and where it stands. */
export function DateCard({ date, day, className, style }: { date: StripItem; day: StripDay; className?: string; style?: React.CSSProperties }) {
  return (
    <div role="status" data-card={date.id} className={cn("pointer-events-none absolute z-20 flex w-[300px] flex-col gap-1.5 rounded-lg border border-orbit-line bg-orbit-raised px-3.5 pb-[11px] pt-3 shadow-[0_14px_34px_rgb(0_0_0/0.5)]", className)} style={style}>
      {day.parents.length ? (
        <p className="flex items-baseline gap-2 text-[12px] leading-[1.35] text-orbit-gold">
          <ParentMark className="-translate-y-px" />
          <span>
            On the {day.family} parent date · {countOf(day.parents.length, "parent announcement")}
          </span>
        </p>
      ) : null}
      <p className={cn("font-orbit-mono text-[10px] uppercase tracking-[0.03em]", date.kind === "internal" ? "text-orbit-amber" : "text-orbit-muted")}>
        {date.kind === "internal" ? "Internal deadline · " : ""}
        {weekdayOf(date.date)} {shortDate(date.date)} · {whenWords(date.day)}
      </p>
      <p className="text-[15px] font-semibold leading-[1.3] text-orbit-ink">{date.title}</p>
      {date.facts.length ? <p className="text-[12.5px] text-orbit-muted">{date.facts.join(" · ")}</p> : null}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px]">
        <span className={standingLook(date)}>{date.standing}</span>
        {date.tier ? <TierMark tier={date.tier} explain={false} /> : null}
      </p>
      <p className="mt-0.5 border-t border-orbit-rule pt-1.5 text-[11.5px] text-orbit-muted">Click for everything due {shortDate(date.date)}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The list a click opens
// ---------------------------------------------------------------------------

const OVER_LOOK: Record<StripList["tone"], string> = { plain: "text-orbit-muted", amber: "text-orbit-amber", gold: "text-orbit-gold", red: "text-orbit-red" };

/** How many dates a list opens with. "Show more" adds twice as many. */
const PAGE = 8;

type Part = "all" | "unasked" | "inHand" | "developing";
const PART_WORD: Record<Part, string> = { all: "All", unasked: "Nobody asked", inHand: "Asked", developing: "Developing" };
const inPart = (part: Part, d: StripItem): boolean => part === "all" || (part === "unasked" ? isUnasked(d.mark) || d.mark === "tight" : part === "developing" ? d.mark === "developing" : isInHand(d.mark) && d.mark !== "developing");

/**
 * What a day or a stretch holds: a day's parent announcements, then its
 * dates, a few at a time. Each date is one line with its notice a click
 * away, which is where a person is compared, asked or set aside.
 *
 * `beside` is the list that stands beside the rings on a wide screen: there
 * it is a narrow column that scrolls inside its own height.
 */
export function StripDetail({ list, onClose, closeLabel = "Close", beside = false }: { list: StripList; onClose: () => void; closeLabel?: string; beside?: boolean }) {
  const [part, setPart] = useState<Part>("all");
  const [limit, setLimit] = useState(PAGE);
  const parts = (["all", "unasked", "inHand", "developing"] as const).map((p) => ({ part: p, count: list.dates.filter((d) => inPart(p, d)).length })).filter((p) => p.part === "all" || p.count > 0);
  // The parts are offered only where they divide the list.
  const divided = parts.length > 2;
  const held = divided ? list.dates.filter((d) => inPart(part, d)) : list.dates;
  const shown = held.slice(0, limit);
  const left = held.length - shown.length;
  return (
    <div role="region" aria-label={list.title} data-detail data-day={list.day ?? undefined} className={cn("flex flex-col gap-2", beside ? "max-[1379px]:border-t max-[1379px]:border-orbit-rule max-[1379px]:pt-3 min-[1380px]:max-h-[492px] min-[1380px]:overflow-y-auto min-[1380px]:pr-3 min-[1380px]:[scrollbar-width:thin]" : "border-t border-orbit-rule pt-3")}>
      <div className="flex flex-wrap items-start gap-x-[18px] gap-y-1">
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-0.5">
          <p className={cn(overline, OVER_LOOK[list.tone])}>{list.over}</p>
          <h3 className="font-orbit-serif text-[clamp(23px,2vw,28px)] font-[450] leading-[1.18] tracking-[-0.025em] text-orbit-ink">
            {list.title}
            {list.lead ? <span className="whitespace-nowrap pl-2 font-orbit-sans text-[14px] tracking-normal text-orbit-muted">{list.lead}</span> : null}
          </h3>
        </div>
        <button type="button" className={cn(quiet, "min-h-[36px] text-[13.5px]")} onClick={onClose}>
          {closeLabel}
        </button>
      </div>
      {list.note ? <p className={cn("max-w-[780px] text-[13.5px] leading-normal", list.noteTone === "amber" ? "text-orbit-amber" : "text-orbit-muted")}>{list.note}</p> : null}

      {list.parents.length ? (
        <div className="flex flex-col gap-1 pt-1.5" data-part="parents">
          <p className={cn(overline, "text-orbit-gold")}>{countOf(list.parents.length, "NIH parent announcement")}</p>
          <p className="max-w-[780px] text-[13.5px] leading-normal text-orbit-muted">{PARENT_NOTE}</p>
          <div className="border-y border-orbit-rule">
            <ParentList parents={list.parents} beside={beside} />
          </div>
        </div>
      ) : null}
      {list.empty ? <p className="text-[13.5px] text-orbit-muted">{list.empty}</p> : null}

      {list.parents.length && list.dates.length ? (
        <p className={cn(overline, "pt-2.5 text-orbit-blue")}>
          Matched notices <span className="font-orbit-mono text-[11px] tracking-normal text-orbit-muted">{list.dates.length}</span>
        </p>
      ) : null}
      {divided ? (
        <div role="group" aria-label="Show" className="inline-flex flex-wrap gap-0.5 self-start rounded-lg border border-orbit-rule p-0.5">
          {parts.map((p) => (
            <button
              key={p.part}
              type="button"
              aria-pressed={part === p.part}
              onClick={() => {
                setPart(p.part);
                setLimit(PAGE);
              }}
              className={cn("inline-flex min-h-[30px] items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[12.5px] font-[580]", part === p.part ? "bg-orbit-raised text-orbit-ink shadow-[inset_0_0_0_1px_rgb(var(--orbit-line))]" : "text-orbit-muted hover:text-orbit-ink")}
            >
              {PART_WORD[p.part]} <span className="font-orbit-mono text-[11px] text-orbit-muted">{p.count}</span>
            </button>
          ))}
        </div>
      ) : null}
      {shown.length ? (
        <ol className="flex flex-col border-b border-orbit-rule" data-part="dates">
          {shown.map((d) => (
            <li key={d.id} className={cn("grid grid-cols-[9px_minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(150px,auto)] items-start gap-x-[18px] gap-y-0.5 border-t border-orbit-rule py-2.5", beside && "min-[1380px]:grid-cols-[9px_minmax(0,1fr)]")}>
              <DateMark kind={d.kind} mark={d.mark} className="mt-1.5" />
              <div className="min-w-0">
                <Link href={d.href} className="text-[14.5px] font-semibold leading-[1.35] text-orbit-ink hover:underline hover:underline-offset-4">
                  {d.title}
                </Link>
                {d.facts.length ? <p className="text-[12.5px] leading-[1.4] text-orbit-muted">{d.facts.join(" · ")}</p> : null}
              </div>
              <div className={cn("flex min-w-0 flex-col gap-0.5", beside && "min-[1380px]:col-start-2 min-[1380px]:flex-row min-[1380px]:flex-wrap min-[1380px]:items-center min-[1380px]:gap-x-3")}>
                <p className={cn("text-[13px] leading-[1.4]", standingLook(d))}>{d.standing}</p>
                {d.tier ? <TierMark tier={d.tier} /> : null}
              </div>
              <div className={cn("flex min-w-0 flex-col gap-0.5 text-right", beside && "min-[1380px]:col-start-2 min-[1380px]:flex-row min-[1380px]:flex-wrap min-[1380px]:items-baseline min-[1380px]:gap-x-3 min-[1380px]:text-left")}>
                <p className={cn("font-orbit-mono text-[10px] uppercase leading-normal tracking-[0.02em]", d.kind === "internal" ? "text-orbit-amber" : "text-orbit-muted")}>
                  {d.sub} · {whenWords(d.day)}
                </p>
                <p className="text-[12.5px] leading-[1.4] text-orbit-muted">{d.short ? `${d.working} working · ${d.short.replace(/ working days?/, "")}` : `${d.working} working`}</p>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      {left > 0 ? (
        <p className="pb-0.5 pt-1.5">
          <button type="button" className={cn(button, "min-h-[36px] px-[13px] py-[5px] text-[13.5px]")} onClick={() => setLimit((n) => n + PAGE * 2)}>
            Show {Math.min(PAGE * 2, left)} more
            <span className="pl-1 font-orbit-mono text-[11px] text-orbit-muted">{left} left</span>
          </button>
        </p>
      ) : null}
    </div>
  );
}
