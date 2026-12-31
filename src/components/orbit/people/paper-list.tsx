"use client";

import { useEffect, useMemo, useState, Fragment } from "react";
import { button, field, quiet, td } from "@/components/orbit/opportunity/styles";
import { EditCell, EditHead, EditUnder, type RowEdit } from "@/components/orbit/people/row-edit";
import { body, cellLabel, h2, small, SupportsLine } from "@/components/orbit/people/profile-parts";
import { hexOf } from "@/lib/orbit/atlas/geometry";
import type { PaperRow, PapersView } from "@/lib/orbit/people/papers";
import type { ResearchView } from "@/lib/orbit/people/research";
import { cn } from "@/lib/utils/cn";

const PAPERS_STEP = 50;
/** A list this short is read whole: nothing to search. */
const SEARCH_FROM = 12;
type PaperSet = "first" | "led" | "all";

/** The list's words, where they name the person or say what the first set is for. */
export type PaperWords = {
  /** The first set: its button. */
  first: string;
  /** "Papers Maya led". */
  led: string;
  /** "Their part". */
  part: string;
  supports: string;
};

export const profilePaperWords = (firstName: string): PaperWords => ({ first: "Read these first", led: `Papers ${firstName} led`, part: `${firstName}’s part`, supports: "Supports" });

/** What the list holds while a theme's chapter is open above it: that theme's papers, or one of its sub-themes'. */
export type PaperScope = {
  theme: string;
  /** How many counted papers the theme has. */
  total: number;
  /** The sub-theme chosen in the chapter, by name. */
  subject: string | null;
  /** Every paper of the theme, or of the sub-theme, the newest first. */
  rows: PaperRow[];
  /** The few to start with. Empty for a sub-theme. */
  first: PaperRow[];
  /** Why `first` holds what it does. */
  firstLine: string;
  /** Back from a sub-theme to the whole theme. */
  whole: () => void;
};

/** The column headings, set quietly: the list reads as a list, not as a grid. */
const th = "border-b border-orbit-line pb-2 pr-4 text-left align-bottom text-[13px] font-normal text-orbit-muted";
const tab = (on: boolean) => cn("inline-flex min-h-[44px] items-center gap-1.5 border-b-2 text-[14px]", on ? "border-orbit-blue font-semibold text-white" : "border-transparent text-orbit-muted hover:text-orbit-ink");

/**
 * The papers on a person's record, in three sets: a few to start with, the
 * ones the person led, and all of them. While a theme's chapter is open the
 * list is that theme's (`scope`), and the chapter's sub-theme narrows it.
 * The office's profile of a person (`person-research.tsx`) and the person's
 * own My research both show it.
 */
export function Papers({ themes, papers, words, scope, headClass = h2, edit }: { /** The person's own page: each paper can be corrected in place. */ edit?: RowEdit; /** The theme list, for each theme's colour. */ themes: ReadonlyArray<Pick<ResearchView["research"]["rows"][number], "k" | "rgb">>; papers: PapersView; words: PaperWords; /** Set while a theme's chapter is open. */ scope?: PaperScope; headClass?: string }) {
  const firstRows = scope ? scope.first : papers.first;
  const allRows = scope ? scope.rows : papers.rows;
  const start: PaperSet = firstRows.length ? "first" : "all";
  const [set, setSet] = useState<PaperSet>(start);
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAPERS_STEP);
  // Another theme, or another sub-theme, starts from its own first set with nothing typed.
  const where = scope ? `${scope.theme}\n${scope.subject ?? ""}` : "";
  useEffect(() => (setSet(start), setQ("")), [where, start]);
  // A new choice starts from the top of its list.
  useEffect(() => setShown(PAPERS_STEP), [set, q, where]);

  const swatch = useMemo(() => new Map(themes.map((t) => [t.k, hexOf(t.rgb)] as const)), [themes]);
  const current: PaperSet = set === "first" && !firstRows.length ? "all" : set;
  const base = current === "first" ? firstRows : current === "led" ? allRows.filter((r) => r.led) : allRows;
  const searching = current !== "first" && base.length >= SEARCH_FROM;
  const found = useMemo(() => {
    const typed = searching ? q.toLowerCase().split(/\s+/).filter(Boolean) : [];
    return typed.length ? base.filter((r) => typed.every((w) => `${r.title} ${r.journal ?? ""} ${r.year ?? ""} ${r.pmid}`.toLowerCase().includes(w))) : base;
  }, [base, searching, q]);

  const sets: Array<[PaperSet, string, number]> = [...(firstRows.length ? ([["first", scope ? "Start here" : words.first, firstRows.length]] as Array<[PaperSet, string, number]>) : []), ["led", "Led", scope ? allRows.filter((r) => r.led).length : papers.counts.led], ["all", "All", scope ? allRows.length : papers.counts.all]];
  const head = scope ? (scope.subject ? `Papers on ${scope.subject}` : `Papers in ${scope.theme}`) : "Papers";
  const count = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "paper" : "papers"}`;
  const line = scope
    ? scope.subject
      ? `${count(allRows.length)} of the ${scope.total.toLocaleString("en-US")} in ${scope.theme}.`
      : current === "first"
        ? scope.firstLine
        : current === "led"
          ? `${words.led}, the newest first.`
          : `${count(allRows.length)}, the newest first.`
    : current === "first"
      ? papers.firstLine
      : papers.line;

  return (
    <section aria-labelledby="profile-papers-head" data-papers-scope={scope ? (scope.subject ? "subject" : "theme") : "all"} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
        <div className="flex min-w-0 max-w-[76ch] flex-col gap-1">
          <h2 id="profile-papers-head" className={headClass}>
            {head}
          </h2>
          <p aria-live="polite" data-papers-line className={cn(small, "text-[14px]")}>
            {line}
            {scope?.subject ? (
              <>
                {" "}
                <button type="button" data-subtheme-clear className="text-orbit-blue underline-offset-4 hover:underline max-[900px]:inline-flex max-[900px]:min-h-[44px] max-[900px]:items-center" onClick={scope.whole}>
                  Show the whole theme
                </button>
              </>
            ) : null}
          </p>
        </div>
        {allRows.length ? (
          <div role="group" aria-label="Which papers" className="flex flex-wrap gap-x-5">
            {sets.map(([id, text, n]) => (
              <button key={id} type="button" data-set={id} aria-pressed={current === id} onClick={() => setSet(id)} className={tab(current === id)}>
                {text}
                <span className="font-orbit-mono text-[13px] font-normal text-orbit-muted">{n}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {searching ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex w-full max-w-[340px] flex-col">
            <span className="sr-only">Find a title, journal, year or PubMed number</span>
            <input type="text" inputMode="search" data-papers-find placeholder="Find a title, journal or year" value={q} onChange={(e) => setQ(e.target.value)} maxLength={120} autoComplete="off" spellCheck={false} className={cn(field, "text-[15px]")} />
          </label>
          {q.trim() ? (
            <>
              <p role="status" data-papers-status className={small}>
                {count(found.length)} found.
              </p>
              <button type="button" className={quiet} onClick={() => setQ("")}>
                Clear
              </button>
            </>
          ) : null}
        </div>
      ) : null}

      {found.length ? (
        <table role="table" className="w-full border-separate border-spacing-0 max-[900px]:block">
          <thead role="rowgroup" className="max-[900px]:hidden">
            <tr role="row">
              {["Year", "Paper", words.part].map((h) => (
                <th key={h} role="columnheader" scope="col" className={th}>
                  {h}
                </th>
              ))}
              <EditHead edit={edit} />
            </tr>
          </thead>
          <tbody role="rowgroup" className="max-[900px]:block">
            {found.slice(0, shown).map((r) => (
              <Fragment key={r.pmid}>
                <tr role="row" data-paper={r.pmid} className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-2.5">
                  <td role="cell" className={cn(td, "font-orbit-mono text-[13px] text-orbit-muted min-[901px]:w-[8%]")}>
                    {r.year ?? "No year"}
                  </td>
                  <td role="cell" className={cn(td, "min-[901px]:w-[70%]")}>
                    <span className="flex flex-col gap-0.5">
                      {/^\d+$/.test(r.pmid) ? (
                        <a href={`https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`} target="_blank" rel="noopener noreferrer" className="text-[15px] text-orbit-ink hover:underline hover:underline-offset-4">
                          {r.title}
                        </a>
                      ) : (
                        <span className="text-[15px] text-orbit-ink">{r.title}</span>
                      )}
                      <span className="flex flex-wrap items-baseline gap-x-2 text-[13px] text-orbit-muted">
                        {/* With no theme open, each paper says which theme it is in. */}
                        {!scope ? (
                          <span data-paper-theme className="inline-flex items-baseline gap-1.5">
                            {swatch.has(r.themeK) ? <span aria-hidden="true" style={{ background: swatch.get(r.themeK) }} className="size-2 flex-none translate-y-[-1px] rounded-[2px]" /> : null}
                            {r.theme}
                            {r.journal ? <span aria-hidden="true"> ·</span> : null}
                          </span>
                        ) : null}
                        {r.journal ? <span>{r.journal}</span> : null}
                      </span>
                      {r.note ? <span className="text-[13px] text-orbit-amber">{r.note}</span> : null}
                      {r.corrected ? (
                        <span data-corrected className="text-[13px] font-[560] text-orbit-violet">
                          {r.corrected}
                        </span>
                      ) : null}
                      <SupportsLine row={r} lead={words.supports} />
                    </span>
                  </td>
                  <td role="cell" data-l={words.part} className={cn(td, cellLabel, r.led ? "text-orbit-ink" : "text-orbit-text")}>
                    {r.part}
                  </td>
                  <EditCell edit={edit} id={r.pmid} />
                </tr>
                <EditUnder edit={edit} id={r.pmid} span={4} />
              </Fragment>
            ))}
          </tbody>
        </table>
      ) : (
        <p data-papers-none className={body}>
          {!allRows.length ? (scope ? "No paper of this theme is counted yet." : "No paper is on the record yet.") : q.trim() ? "No paper matches what you typed." : current === "led" ? "None of these papers was led as first, senior or only author." : "No paper matches these choices."}
        </p>
      )}
      {found.length > shown ? (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="button" className={button} onClick={() => setShown((n) => n + PAPERS_STEP)}>
            Show {Math.min(PAPERS_STEP, found.length - shown)} more
          </button>
          <span role="status" className={small}>
            Showing {shown} of {found.length.toLocaleString("en-US")}.
          </span>
        </p>
      ) : null}
    </section>
  );
}
