"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { button, field, labelled, overline, td, th } from "@/components/orbit/opportunity/styles";
import { AtlasGlyph } from "@/components/orbit/person-avatar";
import { PLAIN_GLYPH } from "@/lib/orbit/atlas/geometry";
import { ORBIT_LABELS } from "@/lib/orbit/paths";
import { countOf } from "@/lib/orbit/dates";
import { filterPeople, type PeoplePage, type PeopleRow } from "@/lib/orbit/people/model";
import { orderPeople, PEOPLE_ORDERS, RUNWAY_CAVEAT, type ListResearch, type PeopleOrder, type Runway } from "@/lib/orbit/people/research";
import type { OrbitState } from "@/lib/orbit/state";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/** A person and what Atlas holds of their research. Null: they are not in Atlas, and there is no research record to show. */
export type AtlasPeopleRow = PeopleRow & { research: ListResearch | null };

const STEP = 60;
const NEEDS_OFFICE: ReadonlySet<OrbitState> = new Set<OrbitState>(["question", "interested", "address_failed"]);
/** The runway's colour. The words beside it say the same, so the colour is never the only sign. */
export const RUNWAY_TONE: Record<Runway["tone"], string> = { critical: "text-orbit-red", warning: "text-orbit-amber", neutral: "text-orbit-ink", unknown: "text-orbit-muted" };

const counted = (n: number | null, one: string, many: string): string => (n == null ? `${many[0]!.toUpperCase()}${many.slice(1)} not loaded yet` : n === 0 ? `No ${many}` : countOf(n, one, many));

/** Themes, the record and the runway: the three cells Atlas fills. */
function Research({ r }: { r: ListResearch }) {
  return (
    <>
      <td role="cell" data-l="Themes" className={cn(td, labelled, "min-[901px]:w-[19%]")}>
        {r.themes.length ? (
          <ul className="flex flex-col gap-0.5 max-[900px]:inline-flex max-[900px]:flex-row max-[900px]:flex-wrap max-[900px]:gap-x-3">
            {r.themes.map((t) => (
              <li key={t.name} className="flex items-baseline gap-2 text-orbit-text">
                <span aria-hidden="true" style={{ background: t.hex }} className="size-2 flex-none translate-y-[-1px]" />
                {t.name}
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-orbit-muted">{r.papers ? "Not grouped into themes" : "None on record"}</span>
        )}
      </td>
        <td role="cell" data-l="Record" className={cn(td, labelled, "text-orbit-text min-[901px]:w-[13%]")}>
        <span className="block max-[900px]:inline">
          <span className={r.papers ? "text-orbit-ink" : "text-orbit-muted"}>{counted(r.papers, "paper", "papers")}</span>
          {r.years ? <span className="font-orbit-mono text-[12px] text-orbit-muted"> {r.years}</span> : null}
        </span>
        <span className="block text-orbit-text max-[900px]:inline max-[900px]:before:content-['_·_']">{counted(r.grants, "NIH award", "NIH awards")}</span>
        <span className="block text-orbit-text max-[900px]:inline max-[900px]:before:content-['_·_']">{counted(r.trials, "trial", "trials")}</span>
      </td>
        <td role="cell" data-l="Funding runway" data-runway={r.runway.tone} className={cn(td, labelled, "min-[901px]:w-[13%]")}>
        <span className={cn("text-[16px] font-semibold", RUNWAY_TONE[r.runway.tone])}>{r.runway.value}</span>
        {r.runway.ends ? <span className="block text-[13px] text-orbit-muted">{r.runway.ends}</span> : null}
        {r.runway.shared ? <span className="block text-[13px] text-orbit-muted">{r.runway.shared}</span> : null}
        {r.runway.outreach ? <span className={cn(overline, "block pt-0.5", RUNWAY_TONE[r.runway.tone])}>Outreach recommended</span> : null}
      </td>
    </>
  );
}

/** The same three cells for a person Atlas does not hold. Prospera keeps no research record of its own. */
function NoResearch() {
  return (
    <>
      <td role="cell" data-l="Themes" className={cn(td, labelled, "text-orbit-muted min-[901px]:w-[19%]")}>
        No research record
      </td>
      <td role="cell" data-l="Record" className={cn(td, labelled, "text-orbit-muted min-[901px]:w-[13%]")}>
        No record
      </td>
      <td role="cell" data-l="Funding runway" data-runway="unknown" className={cn(td, labelled, "text-orbit-muted min-[901px]:w-[13%]")}>
        Unknown
      </td>
    </>
  );
}

function Row({ row }: { row: AtlasPeopleRow }) {
  const r = row.research;
  const under = [r?.title, r?.department].filter(Boolean).join(" · ") || row.role;
  return (
    <tr role="row" className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-3.5">
      <td role="cell" className={cn(td, "min-[901px]:w-[25%]")}>
        <div className="flex items-start gap-3.5">
          <AtlasGlyph glyph={r?.glyph ?? PLAIN_GLYPH} size={44} className="mt-0.5" />
          <div className="flex min-w-0 flex-col">
            <Link href={row.href} className="inline-flex min-h-[28px] items-center text-[16px] font-semibold text-orbit-ink underline decoration-orbit-blue/70 underline-offset-4 hover:text-orbit-ink max-[900px]:min-h-[44px]">
              {row.name}
            </Link>
            <span className="text-[13px] text-orbit-muted">{under}</span>
            {r?.communities.length ? <span className="text-[13px] text-orbit-muted">{r.communities.join(" · ")}</span> : null}
            {r ? null : <span className={cn(overline, "pt-0.5 text-orbit-muted")}>Not in Atlas yet</span>}
          </div>
        </div>
      </td>
      {r ? <Research r={r} /> : <NoResearch />}
      <td role="cell" data-l="Open for them" className={cn(td, labelled, row.open ? "text-orbit-ink" : "text-orbit-muted")}>
        {row.openWord}
      </td>
      <td role="cell" data-l="Last funded" className={cn(td, labelled, r?.lastFunded ? "text-orbit-text" : "text-orbit-muted")}>
        {r ? (r.lastFunded ?? r.lastFundedWord) : "No record"}
      </td>
      <td role="cell" data-l="With this office" className={cn(td, labelled, "min-[901px]:w-[15%]")}>
        {row.office ? (
          <>
            <Link href={row.office.href} className="text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4 max-[900px]:inline-flex max-[900px]:min-h-[44px] max-[900px]:items-center">
              {row.office.title}
            </Link>
            <span className={cn(overline, "block pt-0.5", NEEDS_OFFICE.has(row.office.state) ? "text-orbit-amber" : "text-orbit-muted")}>{row.office.stateWord}</span>
            {row.office.more ? <span className="block text-[13px] text-orbit-muted">and {countOf(row.office.more, "more", "more")}</span> : null}
          </>
        ) : (
          <span className="text-orbit-muted">{row.officeWord}</span>
        )}
      </td>
    </tr>
  );
}

/**
 * People, in the style of Atlas's People page (owner's request,
 * 2026-12-24): each person with their ring, title, department, communities
 * and themes, their papers, awards and trials, and how long their funding
 * runs. What the office needs stays beside it: open for them, last funded,
 * and what is open with this office.
 *
 * The rows come from the server whole. The box and the order above them
 * work in the browser, and nothing is read again.
 */
export function PeopleAtlasScreen({ page, rows, atlasRead = true }: { page: PeoplePage; rows: AtlasPeopleRow[]; /** False when Prospera's copy of Atlas could not be read: then nobody has a research record, and the list says why. */ atlasRead?: boolean }) {
  const [q, setQ] = useState("");
  const [order, setOrder] = useState<PeopleOrder>("office");
  const [shown, setShown] = useState(STEP);
  const found = useMemo(() => orderPeople(filterPeople(rows, q), order), [rows, q, order]);
  const visible = found.slice(0, shown);
  const total = rows.length;
  const outside = atlasRead && rows.some((r) => !r.research);

  return (
    <div className="flex flex-col" data-people="atlas">
      <div className="flex flex-col gap-4 pb-2.5 pt-[clamp(22px,2.8vw,42px)]">
        <p className={cn(overline, "text-orbit-blue")}>{page.overline}</p>
        <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">{ORBIT_LABELS.people}</h1>
      </div>

      {page.empty ? (
        <p className="max-w-[860px] pt-4 font-orbit-serif text-orbit-lead text-orbit-text">{page.empty}</p>
      ) : (
        <>
          <div className="mt-3.5 flex flex-wrap items-end gap-x-4 gap-y-3">
            <label className="flex flex-[1_1_320px] flex-col gap-1.5 text-[13px] text-orbit-muted min-[901px]:max-w-[460px]">
              Find a name, department, community or theme
              <input
                type="text"
                inputMode="search"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setShown(STEP);
                }}
                maxLength={120}
                autoComplete="off"
                spellCheck={false}
                className={field}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] text-orbit-muted">
              Order
              <select value={order} onChange={(e) => setOrder(e.target.value as PeopleOrder)} className={field}>
                {PEOPLE_ORDERS.map(([id, word]) => (
                  <option key={id} value={id}>
                    {word}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex items-center gap-2 pt-4 text-[13px] text-orbit-muted">
            <p role="status">{q.trim() ? `${found.length} of ${countOf(total, "person", "people")}` : countOf(total, "person", "people")}</p>
            <HelpMark about="What these columns hold">
              {[...page.notes, RUNWAY_CAVEAT, ...(outside ? ["Research records come from Atlas. A person marked “not in Atlas yet” has none to show."] : [])].map((n) => (
                <span key={n} className="block pt-1.5 first:pt-0">
                  {n}
                </span>
              ))}
            </HelpMark>
          </div>
          {/* A failure is not hidden behind a mark: the page is short of records and says so. */}
          {atlasRead ? null : <p className="max-w-[860px] pt-1 text-[13px] text-orbit-muted">Prospera’s copy of Atlas could not be read just now, so no research record is shown. Try again shortly.</p>}

          {found.length ? (
            <table role="table" className="mt-3 w-full border-separate border-spacing-0 max-[900px]:block">
              <thead role="rowgroup" className="max-[900px]:hidden">
                <tr role="row">
                  {["Investigator", "Themes", "Papers, awards, trials", "Funding runway", "Open for them", "Last funded", "With this office"].map((h) => (
                    <th key={h} role="columnheader" scope="col" className={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody role="rowgroup" className="max-[900px]:block">
                {visible.map((row) => (
                  <Row key={row.id} row={row} />
                ))}
              </tbody>
            </table>
          ) : (
            <p className="pt-6 text-[15px] text-orbit-text">Nobody matches that. Try fewer words.</p>
          )}

          {found.length > visible.length ? (
            <p className="pt-5">
              <button type="button" className={button} onClick={() => setShown((n) => n + STEP)}>
                Show {Math.min(STEP, found.length - visible.length)} more
              </button>
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
