"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { button, field, labelled, overline, td, th } from "@/components/orbit/opportunity/styles";
import { countOf } from "@/lib/orbit/dates";
import { filterPeople, type PeoplePage, type PeopleRow } from "@/lib/orbit/people/model";
import type { OrbitState } from "@/lib/orbit/state";
import { cn } from "@/lib/utils/cn";

/** Rows shown at first, and added by each "Show more". The directory holds hundreds of people. */
export const PEOPLE_STEP = 60;
/** The search box appears once the list is longer than a screen. */
const SEARCH_FROM = 9;

/** A conversation where the next move is the office's. The word says so too, so the color is not the only sign. */
const NEEDS_OFFICE: ReadonlySet<OrbitState> = new Set<OrbitState>(["question", "interested", "address_failed"]);

function Row({ row }: { row: PeopleRow }) {
  return (
    <tr role="row" className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-3.5">
      <td role="cell" className={cn(td, "min-[901px]:w-[30%]")}>
        <Link href={row.href} className="inline-flex min-h-[28px] items-center text-[16px] font-semibold text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4 max-[900px]:min-h-[44px]">
          {row.name}
        </Link>
        <span className="block text-[13px] text-orbit-muted">{row.role}</span>
      </td>
      <td role="cell" data-l="Works on" className={cn(td, labelled, "text-orbit-text min-[901px]:w-[26%]")}>
        {row.works}
      </td>
      <td role="cell" data-l="Open for them" className={cn(td, labelled, row.open ? "text-orbit-ink" : "text-orbit-muted")}>
        {row.openWord}
      </td>
      <td role="cell" data-l="Last funded year" className={cn(td, labelled, "text-orbit-text")}>
        {row.lastFunded}
      </td>
      <td role="cell" data-l="With this office" className={cn(td, labelled, "min-[901px]:w-[20%]")}>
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
 * People (spec section 7): everyone in the directory, with what they work
 * on, how many notices are open for them, their last funded year and what is
 * open with this office. The rows come from the server whole. The box above
 * them narrows the list in the browser, and nothing is read again.
 */
export function PeopleScreen({ page }: { page: PeoplePage }) {
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PEOPLE_STEP);
  const found = useMemo(() => filterPeople(page.rows, q), [page.rows, q]);
  const visible = found.slice(0, shown);
  const total = page.rows.length;

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-4 pb-2.5 pt-[clamp(22px,2.8vw,42px)]">
        <p className={cn(overline, "text-orbit-blue")}>{page.overline}</p>
        <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">{page.headline}</h1>
      </div>

      {page.empty ? (
        <p className="max-w-[860px] pt-4 font-orbit-serif text-orbit-lead text-orbit-text">{page.empty}</p>
      ) : (
        <>
          {total >= SEARCH_FROM ? (
            <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="flex flex-[1_1_320px] flex-col gap-1.5 text-[13px] text-orbit-muted min-[901px]:max-w-[460px]">
                Find a person by name, department or subject
                <input
                  type="text"
                  inputMode="search"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setShown(PEOPLE_STEP);
                  }}
                  maxLength={120}
                  autoComplete="off"
                  spellCheck={false}
                  className={field}
                />
              </label>
            </div>
          ) : null}

          <p role="status" className="pt-4 text-[13px] text-orbit-muted">
            {q.trim() ? `${found.length} of ${countOf(total, "person", "people")}` : countOf(total, "person", "people")}
          </p>
          {page.notes.map((n) => (
            <p key={n} className="max-w-[860px] pt-1 text-[13px] text-orbit-muted">
              {n}
            </p>
          ))}

          {found.length ? (
            <table role="table" className="mt-3 w-full border-separate border-spacing-0 max-[900px]:block">
              <thead role="rowgroup" className="max-[900px]:hidden">
                <tr role="row">
                  <th role="columnheader" scope="col" className={th}>Person</th>
                  <th role="columnheader" scope="col" className={th}>Works on</th>
                  <th role="columnheader" scope="col" className={th}>Open for them</th>
                  <th role="columnheader" scope="col" className={th}>Last funded year</th>
                  <th role="columnheader" scope="col" className={th}>With this office</th>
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
              <button type="button" className={button} onClick={() => setShown((n) => n + PEOPLE_STEP)}>
                Show {Math.min(PEOPLE_STEP, found.length - visible.length)} more
              </button>
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
