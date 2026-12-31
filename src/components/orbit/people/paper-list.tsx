"use client";

import { useEffect, useMemo, useState, Fragment } from "react";
import { button, field, quiet, td } from "@/components/orbit/opportunity/styles";
import { EditCell, EditHead, EditUnder, type RowEdit } from "@/components/orbit/people/row-edit";
import { body, cellLabel, columnHead, h2, small, SupportsLine } from "@/components/orbit/people/profile-parts";
import { hexOf } from "@/lib/orbit/atlas/geometry";
import type { PapersView } from "@/lib/orbit/people/papers";
import type { ResearchView } from "@/lib/orbit/people/research";
import { cn } from "@/lib/utils/cn";

const PAPERS_STEP = 50;
type PaperSet = "first" | "led" | "all";

/** The list's words, where they name the person or say what the first set is for. */
export type PaperWords = {
  /** The first set: its button, and the heading over it. */
  first: string;
  /** "Papers Maya led". */
  led: string;
  /** "Their part". */
  part: string;
  supports: string;
  /** What is said when the first set holds nothing in the selected theme. */
  noneFirst: (theme: string) => string;
};

export const profilePaperWords = (firstName: string): PaperWords => ({ first: "Read these first", led: `Papers ${firstName} led`, part: "Their part", supports: "Supports", noneFirst: (theme) => `None of the papers to read first is in ${theme}.` });

/**
 * Every paper on a person's record, in three sets, with a search and two
 * filters. The office's profile of a person (`person-research.tsx`) and the
 * person's own My research both show it.
 */
export function Papers({ themes, papers, words, theme, setTheme, headClass = h2, edit, all = 0 }: { /** The person's own page: each paper can be corrected in place. */ edit?: RowEdit; /** The theme list, for each theme's colour. */ themes: ReadonlyArray<Pick<ResearchView["research"]["rows"][number], "k" | "rgb">>; papers: PapersView; words: PaperWords; theme: number | null; setTheme: (k: number | null) => void; headClass?: string; /** Counts up each time every paper of the selected theme is asked for from outside the list (a theme's chapter). */ all?: number }) {
  const setWord: Record<PaperSet, string> = { first: words.first, led: "Led", all: "All" };
  const [set, setSet] = useState<PaperSet>(papers.first.length ? "first" : "all");
  const [q, setQ] = useState("");
  const [part, setPart] = useState("all");
  const [shown, setShown] = useState(PAPERS_STEP);
  // Asked for from a chapter: every set, with nothing else narrowing the theme.
  useEffect(() => {
    if (!all) return;
    setSet("all");
    setQ("");
    setPart("all");
  }, [all]);
  // A new choice starts from the top of its list.
  useEffect(() => setShown(PAPERS_STEP), [set, q, part, theme]);

  const swatch = useMemo(() => new Map(themes.map((t) => [t.k, hexOf(t.rgb)] as const)), [themes]);
  const themeName = theme != null ? (papers.themes.find((t) => t.k === theme)?.name ?? null) : null;
  const base = set === "first" ? papers.first : papers.rows;
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return base.filter((r) => (set !== "led" || r.led) && (theme == null || r.themeK === theme) && (part === "all" || r.part === part) && words.every((w) => `${r.title} ${r.journal ?? ""} ${r.year ?? ""} ${r.pmid}`.toLowerCase().includes(w)));
  }, [base, set, q, part, theme]);
  /** Every paper of the selected theme, for the way out of a short list. */
  const inTheme = theme != null ? papers.rows.filter((r) => r.themeK === theme).length : 0;

  const head = set === "first" ? words.first : set === "led" ? words.led : "All papers";
  const sets: Array<[PaperSet, number]> = [...(papers.first.length ? ([["first", papers.counts.first]] as Array<[PaperSet, number]>) : []), ["led", papers.counts.led], ["all", papers.counts.all]];

  return (
    <section aria-labelledby="profile-papers-head" className="flex flex-col gap-4">
      <div className="flex max-w-[76ch] flex-col gap-2">
        <h2 id="profile-papers-head" className={headClass}>
          {head}
        </h2>
        <p className={body}>{set === "first" ? papers.firstLine : papers.line}</p>
      </div>
      {papers.rows.length ? (
        <>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
            <div role="group" aria-label="Which papers" className="flex flex-wrap rounded-[8px] border border-orbit-line p-[3px]">
              {sets.map(([id, n]) => (
                <button key={id} type="button" data-set={id} aria-pressed={set === id} onClick={() => setSet(id)} className={cn("inline-flex min-h-[44px] items-center gap-1.5 rounded-[6px] px-3.5 text-[14px] font-semibold", set === id ? "bg-orbit-raised text-white" : "text-orbit-muted hover:text-orbit-ink")}>
                  {setWord[id]}
                  <span className="font-orbit-mono text-[13px] font-normal text-orbit-muted">{n}</span>
                </button>
              ))}
            </div>
            <label className="flex flex-[1_1_200px] flex-col gap-1.5 text-[13px] text-orbit-muted min-[901px]:max-w-[380px]">
              Find a title, journal, year or PubMed number
              <input type="text" inputMode="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={120} autoComplete="off" spellCheck={false} className={field} />
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] text-orbit-muted">
              Theme
              <select data-filter="theme" value={theme == null ? "all" : String(theme)} onChange={(e) => setTheme(e.target.value === "all" ? null : Number(e.target.value))} className={field}>
                <option value="all">All themes</option>
                {papers.themes.map((t) => (
                  <option key={t.k} value={t.k}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] text-orbit-muted">
              {words.part}
              <select data-filter="part" value={part} onChange={(e) => setPart(e.target.value)} className={field}>
                <option value="all">Any part</option>
                {papers.parts.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <p role="status" data-papers-status className={small}>
              Showing {Math.min(shown, found.length)} of {found.length} {found.length === 1 ? "paper" : "papers"}
              {themeName ? ` in ${themeName}` : ""}.
            </p>
            {theme != null && set !== "all" && inTheme > found.length ? (
              <button type="button" data-all-in-theme className={quiet} onClick={() => (setSet("all"), setQ(""), setPart("all"))}>
                {`See all ${inTheme} in this theme`}
              </button>
            ) : null}
            {theme != null ? (
              <button type="button" data-every-theme className={quiet} onClick={() => setTheme(null)}>
                Show every theme
              </button>
            ) : null}
          </div>

          {found.length ? (
            <table role="table" className="w-full border-separate border-spacing-0 max-[900px]:block">
              <thead role="rowgroup" className="max-[900px]:hidden">
                <tr role="row">
                  {["Year", "Paper", "Theme", words.part].map((h) => (
                    <th key={h} role="columnheader" scope="col" className={columnHead}>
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
                    <td role="cell" className={cn(td, "min-[901px]:w-[52%]")}>
                      <span className="flex flex-col gap-0.5">
                        {/^\d+$/.test(r.pmid) ? (
                          <a href={`https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`} target="_blank" rel="noopener noreferrer" className="text-[15px] text-orbit-ink hover:underline hover:underline-offset-4">
                            {r.title}
                          </a>
                        ) : (
                          <span className="text-[15px] text-orbit-ink">{r.title}</span>
                        )}
                        {r.journal ? <span className="text-[13px] text-orbit-muted">{r.journal}</span> : null}
                        {r.note ? <span className="text-[13px] text-orbit-amber">{r.note}</span> : null}
                        {r.corrected ? (
                          <span data-corrected className="text-[13px] font-[560] text-orbit-violet">
                            {r.corrected}
                          </span>
                        ) : null}
                        <SupportsLine row={r} lead={words.supports} />
                        {r.recent ? (
                          <span data-recent className="text-[13px] text-orbit-muted">
                            Recent work on this theme
                          </span>
                        ) : null}
                      </span>
                    </td>
                    <td role="cell" data-l="Theme" className={cn(td, cellLabel, "text-orbit-text")}>
                      <span className="inline-flex items-baseline gap-2">
                        {swatch.has(r.themeK) ? <span aria-hidden="true" style={{ background: swatch.get(r.themeK) }} className="size-2.5 flex-none translate-y-[-1px]" /> : null}
                        {r.theme}
                      </span>
                    </td>
                    <td role="cell" data-l={words.part} className={cn(td, cellLabel, r.led ? "text-orbit-ink" : "text-orbit-text")}>
                      {r.part}
                    </td>
                    <EditCell edit={edit} id={r.pmid} />
                  </tr>
                  <EditUnder edit={edit} id={r.pmid} span={5} />
                  </Fragment>
                ))}
              </tbody>
            </table>
          ) : (
            <p data-papers-none className={body}>
              {set === "first" && themeName && !q && part === "all" ? words.noneFirst(themeName) : "No paper matches these choices."}
            </p>
          )}
          {found.length > shown ? (
            <p>
              <button type="button" className={button} onClick={() => setShown((n) => n + PAPERS_STEP)}>
                Show {Math.min(PAPERS_STEP, found.length - shown)} more
              </button>
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
