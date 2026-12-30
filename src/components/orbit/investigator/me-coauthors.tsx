"use client";

import { useMemo, useState } from "react";
import { body, small as note } from "@/components/orbit/people/profile-parts";
import { CO_AUTHOR_CAUTION, type CoAuthorRow, type CoAuthorsView } from "@/lib/orbit/coauthors/model";
import { cn } from "@/lib/utils/cn";

/** What the list needs of one of the person's papers, to name it under a co-author. */
export type CoAuthorPaper = { pmid: string; year: number | null; title: string; journal: string | null };

const STEP = 25;
const pubmed = (pmid: string): string => `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(pmid)}/`;
const fold = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const times = (n: number, word: string): string => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/** "12 papers together, 2014 to 2026 · 3 since 2024". */
function together(row: CoAuthorRow, since: number): string {
  return [`${times(row.papers, "paper")} together${row.years ? `, ${row.years}` : ""}`, row.recent ? `${row.recent.toLocaleString("en-US")} since ${since}` : null].filter(Boolean).join(" · ");
}

/** "First or last author on 5 · you led 4". */
function parts(row: CoAuthorRow): string | null {
  return [row.theyLed ? `first or last author on ${row.theyLed.toLocaleString("en-US")}` : null, row.youLed ? `you led ${row.youLed.toLocaleString("en-US")}` : null].filter(Boolean).join(" · ") || null;
}

/**
 * Everyone the person has written with, counted from the author lists of
 * their own papers: people outside the communities Prospera holds too.
 * A list and nothing more: no name here opens anyone's page.
 */
export function OwnCoAuthors({ view, papers }: { view: CoAuthorsView; papers: readonly CoAuthorPaper[] }) {
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(STEP);
  const [open, setOpen] = useState<string | null>(null);
  const byPmid = useMemo(() => new Map(papers.map((p) => [p.pmid, p])), [papers]);
  const q = fold(query.trim());
  const rows = useMemo(() => (q ? view.rows.filter((r) => fold(r.name).includes(q)) : view.rows), [view.rows, q]);

  if (view.state !== "ready")
    return (
      <p data-coauthors={view.state} className={cn(body, "max-w-[76ch]")}>
        {view.line}
      </p>
    );
  return (
    <div data-coauthors="ready" className="flex flex-col gap-5">
      <div className="flex max-w-[80ch] flex-col gap-2">
        <p className={body}>{view.line}</p>
        {view.notes.map((n) => (
          <p key={n} className={note}>
            {n}
          </p>
        ))}
        <p className={note}>{CO_AUTHOR_CAUTION}</p>
      </div>
      {view.rows.length ? (
        <>
          <label className="flex max-w-[360px] flex-col gap-1.5">
            <span className={note}>Find a name</span>
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setShown(STEP);
              }}
              autoComplete="off"
              className="min-h-[44px] border border-orbit-line bg-orbit-raised px-3 text-[15px] text-orbit-ink placeholder:text-orbit-muted focus:border-orbit-blue focus:outline-none"
            />
          </label>
          <p role="status" className={note}>
            {q ? `${times(rows.length, "name")} found.` : view.more ? `The ${view.rows.length.toLocaleString("en-US")} you have written with most. ${times(view.more, "more name")} not listed.` : "Most papers together first."}
          </p>
          <ol className="flex flex-col">
            {rows.slice(0, shown).map((row) => {
              const isOpen = open === row.key;
              const detail = parts(row);
              return (
                <li key={row.key} data-coauthor={row.key} className={cn("border-t border-orbit-rule", isOpen ? "bg-orbit-raised" : null)}>
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : row.key)} className="flex min-h-[52px] w-full flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 px-2 py-2.5 text-left hover:bg-orbit-raised">
                    <span className="text-[16px] font-semibold text-orbit-ink">{row.name}</span>
                    <span className={note}>{together(row, view.since)}</span>
                  </button>
                  {isOpen ? (
                    <div className="flex flex-col gap-2 px-2 pb-4">
                      {detail ? <p className={note}>{detail.charAt(0).toUpperCase() + detail.slice(1)}.</p> : null}
                      <ul className="flex flex-col gap-1.5">
                        {row.pmids.map((pmid) => {
                          const p = byPmid.get(pmid);
                          return (
                            <li key={pmid} className="flex gap-3 text-[14px] leading-[1.5]">
                              <span className="w-[4ch] flex-none font-orbit-mono text-[13px] text-orbit-muted">{p?.year ?? ""}</span>
                              <span>
                                <a href={pubmed(pmid)} target="_blank" rel="noreferrer" className="text-orbit-ink hover:underline hover:underline-offset-4">
                                  {p?.title ?? `PubMed ${pmid}`}
                                </a>
                                {p?.journal ? <span className="text-orbit-muted"> · {p.journal}</span> : null}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                      {row.pmidsMore ? <p className={note}>And {times(row.pmidsMore, "older paper")}.</p> : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
          {rows.length > shown ? (
            <button type="button" onClick={() => setShown(shown + STEP)} className="inline-flex min-h-[44px] items-center self-start border border-orbit-line px-4 text-[14px] font-semibold text-orbit-ink hover:border-white/40">
              Show {Math.min(STEP, rows.length - shown)} more
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
