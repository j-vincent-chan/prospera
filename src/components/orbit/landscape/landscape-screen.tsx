"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { LazyEveryoneMap } from "@/components/orbit/connections/lazy";
import { fold, foldSummary, labelled, overline, quiet, td, th } from "@/components/orbit/opportunity/styles";
import { drawRing } from "@/components/orbit/people/ring-canvas";
import { countOf } from "@/lib/orbit/dates";
import { ORBIT_LABELS } from "@/lib/orbit/paths";
import type { AwardsView, CommunityView, ConnectionsView, GapsView, LandscapePage, Placed, ThemesView } from "@/lib/orbit/landscape/model";
import { expandRing, type SmallRing } from "@/lib/orbit/ring";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/** Rows of a gap list shown at first. A directory holds hundreds of people. */
export const GAP_STEP = 40;
/** Themes shown at first. */
export const THEME_STEP = 16;

export const chip = "inline-flex min-h-[44px] items-center gap-2 rounded-[30px] border px-3.5 text-[14px] font-[560] hover:bg-orbit-raised";
const nameLink = "text-[16px] font-semibold text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4";
const rowLink = "text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4 max-[900px]:inline-flex max-[900px]:min-h-[44px] max-[900px]:items-center";
const lead = "max-w-[980px] pt-4 text-[15px] text-orbit-text";
const small = "max-w-[980px] pt-1.5 text-[13px] text-orbit-muted";

/** One person's ring, small. Drawn in the browser after the page has loaded. The link it sits in names the person. */
function SmallRingCanvas({ ring, label }: { ring: SmallRing; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const full = useMemo(() => expandRing(ring), [ring]);
  useEffect(() => {
    const canvas = ref.current;
    if (canvas && drawRing(canvas, full, { small: true })) canvas.dataset.drawn = "";
  }, [full]);
  return <canvas ref={ref} role="img" aria-label={label} data-ring="" className="block h-full w-full" />;
}

function PlacedRing({ p }: { p: Placed }) {
  const place = { "--x": p.x, "--lane": p.lane, "--lane-wide": p.laneWide } as CSSProperties;
  return (
    <li
      style={place}
      className="max-[900px]:border-b max-[900px]:border-orbit-rule min-[901px]:absolute min-[901px]:left-[calc((100%-260px)*var(--x))] min-[901px]:top-[calc(var(--lane)*92px+34px)] min-[901px]:w-[260px] min-[1280px]:top-[calc(var(--lane-wide)*92px+34px)]"
    >
      <Link href={p.href} className="group flex min-h-[44px] items-center gap-3 py-1.5 text-orbit-ink hover:text-orbit-ink">
        <span className="block h-[76px] w-[76px] flex-none max-[900px]:h-[60px] max-[900px]:w-[60px]">
          {p.ring ? <SmallRingCanvas ring={p.ring} label={p.label} /> : <span role="img" aria-label={p.label} className="block h-full w-full rounded-full border border-dashed border-orbit-line" />}
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[15px] font-semibold group-hover:underline group-hover:underline-offset-4">{p.name}</span>
          <span className="line-clamp-2 text-[12.5px] leading-snug text-orbit-muted">{p.line}</span>
        </span>
      </Link>
    </li>
  );
}

function CommunityBody({ body }: { body: CommunityView }) {
  if (body.empty) return <p className={lead}>{body.empty}</p>;
  const size = { "--lanes": body.lanes, "--lanes-wide": body.lanesWide } as CSSProperties;
  return (
    <>
      <p className={lead}>{body.caption}</p>
      {body.placed.length ? (
        <div style={size} className="relative mt-4 min-[901px]:h-[calc(var(--lanes)*92px+48px)] min-[1280px]:h-[calc(var(--lanes-wide)*92px+48px)]">
          <div aria-hidden="true" className="absolute inset-0 max-[900px]:hidden">
            {body.ticks.map((t) => (
              <span key={t.year} style={{ "--x": t.x } as CSSProperties} className="absolute bottom-0 top-0 left-[calc((100%-260px)*var(--x)+38px)] border-l border-orbit-rule">
                <span className="block pl-1.5 font-orbit-mono text-[10.5px] text-orbit-muted">{t.year}</span>
              </span>
            ))}
          </div>
          <ul aria-label="The community, by the year of each person’s first paper on record" className="flex flex-col min-[901px]:block">
            {body.placed.map((p) => (
              <PlacedRing key={p.id} p={p} />
            ))}
          </ul>
        </div>
      ) : null}
      {body.notes.length ? (
        <p className={cn(small, "flex items-center gap-2")}>
          How to read this
          {body.notes.map((n) => (
            <HelpMark key={n} about="How to read this">
              {n}
            </HelpMark>
          ))}
        </p>
      ) : null}
      <details className={cn(fold, "mt-6 border-b")}>
        <summary className={foldSummary}>The same facts as a table, {countOf(body.table.length, "person", "people")}</summary>
        <table role="table" className="mb-4 w-full border-separate border-spacing-0 max-[900px]:block">
          <thead role="rowgroup" className="max-[900px]:hidden">
            <tr role="row">
              <th role="columnheader" scope="col" className={th}>Person</th>
              <th role="columnheader" scope="col" className={th}>First paper on record</th>
              <th role="columnheader" scope="col" className={th}>Verified papers</th>
              <th role="columnheader" scope="col" className={th}>Themes, with papers in each</th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="max-[900px]:block">
            {body.table.map((r) => (
              <tr key={r.id} role="row" className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-3">
                <td role="cell" className={cn(td, "min-[901px]:w-[24%]")}>
                  <Link href={r.href} className={rowLink}>
                    {r.name}
                  </Link>
                </td>
                <td role="cell" data-l="First paper on record" className={cn(td, labelled, "text-orbit-text min-[901px]:w-[18%]")}>
                  {r.firstYear}
                </td>
                <td role="cell" data-l="Verified papers" className={cn(td, labelled, "text-orbit-text min-[901px]:w-[18%]")}>
                  {r.papers}
                </td>
                <td role="cell" data-l="Themes" className={cn(td, labelled, "text-orbit-text")}>
                  {r.themes || <span className="text-orbit-muted">None</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

function ThemesBody({ body }: { body: ThemesView }) {
  const [all, setAll] = useState(false);
  const rows = all ? body.rows : body.rows.slice(0, THEME_STEP);
  return (
    <>
      <p className={lead}>{body.caption}</p>
      {body.empty ? (
        <p className={lead}>{body.empty}</p>
      ) : (
        <table role="table" className="mt-4 w-full table-fixed border-separate border-spacing-0 max-[900px]:block">
          <thead role="rowgroup" className="max-[900px]:hidden">
            <tr role="row">
              <th role="columnheader" scope="col" className={cn(th, "w-[19%]")}>Theme</th>
              {body.months.map((m) => (
                <th key={m.key} role="columnheader" scope="col" className={th}>
                  {m.word}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup" className="max-[900px]:block">
            {rows.map((row) => (
              <tr key={row.theme} role="row" className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-3">
                <th role="rowheader" scope="row" className={cn(td, "text-left text-[15px] font-semibold text-orbit-ink")}>
                  {row.theme}
                </th>
                {row.cells.map((cell, i) => (
                  <td key={body.months[i]!.key} role="cell" data-l={body.months[i]!.word} className={cn(td, labelled, cell.length ? "" : "max-[900px]:hidden")}>
                    {cell.length ? (
                      <ul className="flex flex-col gap-2">
                        {cell.map((n) => (
                          <li key={n.id}>
                            <Link href={n.href} className={cn(rowLink, "underline decoration-orbit-line underline-offset-4")}>
                              {n.title}
                            </Link>
                            <span className="block text-[12.5px] text-orbit-muted">{n.who}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="text-orbit-muted">
                        <span aria-hidden="true">·</span>
                        <span className="sr-only">None</span>
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {body.rows.length > rows.length ? (
        <p className="pt-3">
          <button type="button" className={quiet} onClick={() => setAll(true)}>
            Show all {body.rows.length} themes
          </button>
        </p>
      ) : null}
      {body.notes.map((n) => (
        <p key={n} className={small}>
          {n}
        </p>
      ))}
    </>
  );
}

function AwardsBody({ body }: { body: AwardsView }) {
  if (body.empty) return <p className={lead}>{body.empty}</p>;
  return (
    <>
      <p className={lead}>{body.caption}</p>
      <table role="table" className="mt-4 w-full border-separate border-spacing-0 max-[900px]:block">
        <thead role="rowgroup" className="max-[900px]:hidden">
          <tr role="row">
            <th role="columnheader" scope="col" className={cn(th, "w-[28%]")}>Person</th>
            <th role="columnheader" scope="col" className={cn(th, "w-[17%]")}>Last funded year</th>
            {body.years.map((y) => (
              <th key={y} aria-hidden="true" className={cn(th, "text-center")}>
                {y}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="max-[900px]:block">
          {body.rows.map((r) => (
            <tr key={r.id} role="row" className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-3">
              <td role="cell" className={td}>
                <Link href={r.href} className={rowLink}>
                  {r.name}
                </Link>
              </td>
              <td role="cell" data-l="Last funded year" className={cn(td, labelled, r.column == null ? "text-orbit-muted" : "text-orbit-ink")}>
                {r.word}
              </td>
              {/* The strip says again, as a picture, what the year beside it says in words. */}
              {body.years.map((y, i) => (
                <td key={y} aria-hidden="true" className={cn(td, "text-center max-[900px]:hidden")}>
                  {r.column === i ? <span className="inline-block h-2.5 w-2.5 rounded-full bg-orbit-mint" /> : r.column === -1 && i === 0 ? <span className="font-orbit-mono text-[11px] text-orbit-muted">earlier</span> : <span className="inline-block h-px w-4 bg-orbit-rule align-middle" />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {body.notes.map((n) => (
        <p key={n} className={small}>
          {n}
        </p>
      ))}
    </>
  );
}

function GapsBody({ body }: { body: GapsView }) {
  const [shown, setShown] = useState(GAP_STEP);
  const people = body.people.rows.slice(0, shown);
  return (
    <div className="mt-5 grid gap-x-[54px] gap-y-10 min-[901px]:grid-cols-2">
      <section aria-labelledby="gap-people" className="flex min-w-0 flex-col">
        <h2 id="gap-people" className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
          {body.people.heading}
        </h2>
        {body.people.empty ? (
          <p className={lead}>{body.people.empty}</p>
        ) : (
          <>
            <p role="status" className="pt-2 text-[13px] text-orbit-muted">
              {countOf(body.people.rows.length, "person", "people")}
            </p>
            <ul className="mt-2 flex flex-col border-t border-orbit-line">
              {people.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 border-b border-orbit-rule py-1.5">
                  <Link href={p.href} className={cn(nameLink, "inline-flex min-h-[44px] items-center")}>
                    {p.name}
                  </Link>
                  <span className="text-[14px] text-orbit-text">{p.open}</span>
                </li>
              ))}
            </ul>
            {body.people.rows.length > people.length ? (
              <p className="pt-3">
                <button type="button" className={quiet} onClick={() => setShown(body.people.rows.length)}>
                  Show all {body.people.rows.length}
                </button>
              </p>
            ) : null}
          </>
        )}
        {body.people.note ? <p className={cn(small, "pt-3")}>{body.people.note}</p> : null}
      </section>

      <section aria-labelledby="gap-notices" className="flex min-w-0 flex-col">
        <h2 id="gap-notices" className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
          {body.notices.heading}
        </h2>
        {body.notices.empty ? (
          <p className={lead}>{body.notices.empty}</p>
        ) : (
          <ul className="mt-4 flex flex-col border-t border-orbit-line">
            {body.notices.rows.map((n) => (
              <li key={n.id} className="flex flex-col gap-0.5 border-b border-orbit-rule py-3">
                <Link href={n.href} className={cn(nameLink, "max-[900px]:inline-flex max-[900px]:min-h-[44px] max-[900px]:items-center")}>
                  {n.title}
                </Link>
                <span className="text-[14px] text-orbit-text">{n.why}</span>
                {n.date ? <span className="text-[13px] text-orbit-muted">{n.date}</span> : null}
              </li>
            ))}
          </ul>
        )}
        {body.notices.notes.map((n) => (
          <p key={n} className={cn(small, "pt-3")}>
            {n}
          </p>
        ))}
        <p className="pt-2">
          <Link href={body.notices.allHref} className={quiet}>
            See every open opportunity with nobody in range
          </Link>
        </p>
      </section>
    </div>
  );
}

/**
 * The map of everyone, as Atlas draws it. Its lists say everything the
 * picture does. Where it cannot be drawn, one sentence says why.
 */
export function ConnectionsBody({ body }: { body: ConnectionsView }) {
  if (body.pack === null)
    return (
      <p data-empty="connections" className={lead}>
        {body.empty}
      </p>
    );
  // Another community chosen in the header, or a newer copy of Atlas, starts the map afresh.
  return <LazyEveryoneMap fresh={`${body.pack.generation ?? ""}|${body.map.chosen ?? ""}`} pack={body.pack} scope={body.map} />;
}

/**
 * Landscape (spec section 9): a community seen whole. Five views, each an
 * address of its own, and each with a table or list that holds the same
 * facts as its picture. Nothing here writes.
 */
export function LandscapeScreen({ page }: { page: LandscapePage }) {
  const body = page.body;
  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-4 pb-2.5 pt-[clamp(22px,2.8vw,42px)]">
        <p className={cn(overline, "text-orbit-blue")}>{page.overline}</p>
        <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">{page.headline}</h1>
      </div>

      <nav aria-label={`${ORBIT_LABELS.landscape} views`} className="mt-3.5 flex flex-wrap gap-2.5">
        {page.tabs.map((t) => (
          <Link key={t.view} href={t.href} aria-current={t.current ? "page" : undefined} className={cn(chip, t.current ? "border-orbit-blue text-orbit-ink hover:text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-text")}>
            {t.word}
          </Link>
        ))}
      </nav>

      {body.view === "community" ? <CommunityBody body={body} /> : body.view === "themes" ? <ThemesBody body={body} /> : body.view === "awards" ? <AwardsBody body={body} /> : body.view === "connections" ? <ConnectionsBody body={body} /> : <GapsBody body={body} />}
    </div>
  );
}
