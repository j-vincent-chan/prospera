"use client";

import { overline, quiet } from "@/components/orbit/opportunity/styles";
import { hexOf } from "@/lib/orbit/atlas/geometry";
import type { SavedSearch } from "@/lib/orbit/investigator/saved-searches";
import type { ThemeWay, Way, WaysIn } from "@/lib/orbit/investigator/ways-in";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * The ways into everything open, drawn (search redesign, step 3): short, in
 * the panel under the search field before a word is typed, and in full, on
 * the page of a person to whom nothing has been matched.
 *
 * Each is a button that runs a search in words: `go` puts the words in the
 * field and runs them, so the person sees what was asked and can change it.
 * Every number is the count that search gives (`ways-in.ts`).
 */
const num = (n: number) => n.toLocaleString("en-US");
const head = cn(overline, "text-orbit-ink");
const count = "whitespace-nowrap font-orbit-mono text-[12.5px] text-orbit-muted";
const wayChip = "inline-flex min-h-[44px] items-center gap-2 rounded-full border border-orbit-line px-3.5 text-left text-[14px] font-[560] text-orbit-ink hover:bg-orbit-raised";
const papersOf = (t: ThemeWay) => `${num(t.papers)} of your ${t.papers === 1 ? "paper" : "papers"}`;
const soonOf = (t: ThemeWay) => (t.soonest ? `soonest ${t.soonest.replace(/^(Due|Campus deadline)\s+/i, "")}` : null);

function Dot({ theme }: { theme: ThemeWay }) {
  return <span aria-hidden="true" className="size-2.5 flex-none rounded-full bg-orbit-muted" style={theme.rgb ? { background: hexOf(theme.rgb) } : undefined} />;
}

function Chips({ ways, go }: { ways: readonly Way[]; go: (words: string) => void }) {
  return (
    <>
      {ways.map((w) => (
        <button key={w.query} type="button" data-way={w.query} onClick={() => go(w.query)} className={wayChip}>
          {w.word} <span className={count}>{num(w.count)}</span>
        </button>
      ))}
    </>
  );
}

/** In the panel: their themes as rows, and the next months that have something due. */
export function WaysShort({ ways, go }: { ways: WaysIn; go: (words: string) => void }) {
  const themes = ways.themes.slice(0, 4);
  const months = ways.months.filter((m) => m.count > 0 && m.short !== "Later").slice(0, 3);
  return (
    <div data-ways="short" className="flex flex-col">
      {themes.length ? (
        <>
          <p className={cn(overline, "pb-1 text-orbit-muted")}>From your own work</p>
          <ul className="flex flex-col pb-3">
            {themes.map((t) => (
              <li key={t.k}>
                <button type="button" data-way-theme={t.k} onClick={() => go(t.query)} className="-mx-2.5 flex min-h-[48px] w-[calc(100%+20px)] flex-wrap items-center justify-between gap-x-4 gap-y-0 rounded-[7px] px-2.5 py-1 text-left text-orbit-ink hover:bg-orbit-raised">
                  <span className="flex min-w-0 items-baseline gap-3">
                    <Dot theme={t} />
                    <span className="font-orbit-serif text-[19px] leading-[1.25] tracking-[-0.015em]">{t.word}</span>
                    <span className="text-[13px] text-orbit-muted max-[600px]:hidden">{papersOf(t)}</span>
                  </span>
                  <span className={count}>{[`${num(t.count)} open`, soonOf(t)].filter(Boolean).join(" · ")}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {months.length ? (
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 pb-3">
          <span className={cn(overline, "mr-1 text-orbit-muted max-[900px]:w-full")}>{themes.length ? "Or start from the calendar" : "Start from the calendar"}</span>
          <Chips ways={months} go={go} />
        </div>
      ) : null}
    </div>
  );
}

/** On the page of someone with nothing matched: every way in, with room. */
export function WaysFull({ ways, office, saved, go, browse }: { ways: WaysIn; office: string; /** Their saved searches. Null where they are not kept, or for someone looking. */ saved: readonly SavedSearch[] | null; go: (words: string) => void; browse: () => void }) {
  const inMonths = ways.months.filter((m) => m.short !== "Later");
  const tallest = Math.max(1, ...inMonths.map((m) => m.count));
  const widest = Math.max(1, ...ways.sponsors.map((s) => s.count));
  const all = ways.open + ways.forecast;
  return (
    <div data-ways="full" className="flex flex-col">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1.5 pb-1.5 pt-7">
        <h2 className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">Look through everything that is open.</h2>
        <span data-ways-total className={cn(overline, "text-orbit-muted")}>
          {num(ways.open)} open{ways.forecast ? ` · ${num(ways.forecast)} forecast` : ""}
        </span>
      </div>
      <p className="max-w-[760px] text-[15px] text-orbit-text">Press anything below, or type in the search field above. Every number counts notices that are open{ways.forecast ? " or forecast" : ""} today.</p>

      {ways.themes.length ? (
        <section aria-labelledby="ways-own" className="pt-7">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 pb-3">
            <h3 id="ways-own" className={head}>
              Start from your own work
            </h3>
            <span className="inline-flex items-center gap-2 text-[13.5px] text-orbit-muted">
              Open notices that use the words of one of your themes.
              <HelpMark about="What that is not">Shared words, not a reading of fit.</HelpMark>
            </span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3.5">
            {ways.themes.map((t) => (
              <button key={t.k} type="button" data-way-theme={t.k} onClick={() => go(t.query)} className="flex flex-col gap-2.5 rounded-[12px] border border-orbit-rule bg-orbit-panel px-5 py-[18px] text-left text-orbit-ink hover:border-orbit-line hover:bg-orbit-raised">
                <span className="flex items-center gap-2.5 text-[13px] text-orbit-muted">
                  <Dot theme={t} />
                  {papersOf(t)}
                </span>
                <span className="font-orbit-serif text-[22px] leading-[1.2] tracking-[-0.02em]">{t.word}</span>
                <span className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-orbit-rule pt-1.5">
                  <span className="text-[15px] font-semibold">
                    {num(t.count)} open {t.count === 1 ? "notice" : "notices"}
                  </span>
                  {soonOf(t) ? <span className="text-[13px] text-orbit-muted">{soonOf(t)}</span> : null}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <div className="flex flex-wrap gap-x-14 gap-y-8 pt-8">
        <section aria-labelledby="ways-due" className="min-w-0 flex-[3_1_520px]">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 pb-3.5">
            <h3 id="ways-due" className={head}>
              By when it is due
            </h3>
            <span className="text-[13.5px] text-orbit-muted">Press a month to see what closes in it.</span>
          </div>
          <div className="flex items-end gap-2.5 border-b border-orbit-line">
            {ways.months.map((m) => {
              const later = m.short === "Later";
              return (
                <button key={m.query} type="button" data-way={m.query} disabled={!m.count} onClick={() => go(m.query)} aria-label={`${m.word}: ${num(m.count)} ${m.count === 1 ? "notice" : "notices"}`} className="group flex min-h-[44px] min-w-0 flex-[1_1_0] flex-col items-stretch justify-end gap-1.5 text-orbit-ink disabled:cursor-default">
                  <span className={cn(count, "text-center text-orbit-text")}>{num(m.count)}</span>
                  {/* "Later" is every month after these in one bar, so it is drawn to the same height as the tallest month and in a quieter colour: its number says how many. */}
                  <span aria-hidden="true" className={cn("block rounded-t-[5px] group-hover:brightness-125", later ? "bg-orbit-line" : "bg-orbit-blue")} style={{ height: m.count ? Math.max(4, Math.round((Math.min(m.count, tallest) / tallest) * 120)) : 2 }} />
                </button>
              );
            })}
          </div>
          <div aria-hidden="true" className="flex gap-2.5 pt-2">
            {ways.months.map((m) => (
              <span key={m.query} className="min-w-0 flex-[1_1_0] text-center text-[13px] text-orbit-muted">
                {m.short}
              </span>
            ))}
          </div>
        </section>
        {ways.sponsors.length ? (
          <section aria-labelledby="ways-sponsor" className="min-w-0 flex-[2_1_340px]">
            <h3 id="ways-sponsor" className={cn(head, "pb-2")}>
              By sponsor
            </h3>
            {ways.sponsors.map((s) => (
              <button key={s.query} type="button" data-way={s.query} onClick={() => go(s.query)} className="grid min-h-[44px] w-full grid-cols-[minmax(0,150px)_minmax(0,1fr)_44px] items-center gap-3.5 border-b border-orbit-rule py-1 text-left text-[15px] text-orbit-ink hover:bg-orbit-raised">
                <span>{s.word}</span>
                <span aria-hidden="true" className="block h-1.5 rounded-full bg-orbit-raised">
                  <span className="block h-1.5 rounded-full bg-orbit-blue" style={{ width: `${Math.max(2, Math.round((s.count / widest) * 100))}%` }} />
                </span>
                <span className={cn(count, "text-right")}>{num(s.count)}</span>
              </button>
            ))}
          </section>
        ) : null}
      </div>

      {ways.kinds.length || ways.asks.length ? (
        <section aria-labelledby="ways-kind" className="pt-8">
          <h3 id="ways-kind" className={cn(head, "pb-3")}>
            By kind of award, or what it asks of you
          </h3>
          <div className="flex flex-wrap gap-2">
            <Chips ways={[...ways.kinds, ...ways.asks]} go={go} />
          </div>
        </section>
      ) : null}

      {saved?.length ? (
        <section aria-labelledby="ways-saved" className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-7">
          <h3 id="ways-saved" className={cn(head, "mr-1.5 max-[900px]:w-full")}>
            Your saved searches
          </h3>
          {saved.map((x) => (
            <button key={x.id} type="button" data-way-saved={x.id} onClick={() => go(x.query)} className={wayChip}>
              {x.query}
              {ways.saved?.[x.id] != null ? <span className={count}>{num(ways.saved[x.id]!)}</span> : null}
            </button>
          ))}
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 pt-6">
        <button type="button" data-fk="browse-all" onClick={browse} className={cn(quiet, "font-semibold")}>
          Browse all {num(all)}
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
        <p className="flex max-w-[760px] items-center gap-2 text-[13px] text-orbit-muted">
          Looking through any of this tells no one.
          <HelpMark about="When they hear">{office} hears only if you open a notice and say you are interested.</HelpMark>
        </p>
      </div>
    </div>
  );
}
