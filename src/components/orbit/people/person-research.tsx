"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import { button, field, quiet, td } from "@/components/orbit/opportunity/styles";
import { AtlasCanvas } from "@/components/orbit/people/atlas-canvas";
import type { EngineInput } from "@/components/orbit/people/atlas-engine";
import { fingerprintLabels, fingerprintReadout, geo, hexOf } from "@/lib/orbit/atlas/geometry";
import type { PaperRow, PapersView } from "@/lib/orbit/people/papers";
import type { ResearchView } from "@/lib/orbit/people/research";
import { cn } from "@/lib/utils/cn";

const h2 = "font-orbit-serif text-[21px] font-[500] leading-[1.3] tracking-[-0.012em] text-orbit-ink";
const body = "text-[15px] leading-[1.55] text-orbit-text";
const small = "text-[13px] leading-[1.5] text-orbit-muted";
const PAPERS_STEP = 50;
/** The table's small labels, as Orbit's tables set them (`opportunity/styles.ts`), at the smallest size the profile sets text in. */
const columnHead = "border-b border-orbit-line pb-[9px] pr-4 text-left align-bottom font-orbit-mono text-[13px] font-medium uppercase leading-normal tracking-[0.04em] text-orbit-muted";
const cellLabel = "max-[900px]:before:mr-2 max-[900px]:before:font-orbit-mono max-[900px]:before:text-[13px] max-[900px]:before:font-medium max-[900px]:before:uppercase max-[900px]:before:text-orbit-muted max-[900px]:before:content-[attr(data-l)]";

type PaperSet = "first" | "led" | "all";

/**
 * The Research section of the redesigned profile (profile spec, section 7):
 * the fingerprint beside the theme list, and the papers below them.
 *
 * One theme can be selected, from the list or from the fingerprint. It is
 * one choice, kept here: the fingerprint draws that theme alone, its row in
 * the list is marked, and the papers below show only it. The fingerprint
 * itself is drawn exactly as before.
 *
 * Nothing here is written for the page. A paper says "Supports" only where
 * the stored answer for a notice in the person's list cites it by PubMed
 * number (`lib/orbit/people/papers.ts`).
 */
export function PersonResearch({ research, papers, firstName }: { research: ResearchView; papers: PapersView; firstName: string }) {
  const [theme, setTheme] = useState<number | null>(null);
  const toggle = (k: number) => setTheme((t) => (t === k ? null : k));
  return (
    <div className="flex flex-col gap-[clamp(32px,4.4vw,56px)]">
      <Themes research={research} theme={theme} toggle={toggle} />
      <div id="profile-papers" className="scroll-mt-6">
        <Papers research={research} papers={papers} firstName={firstName} theme={theme} setTheme={setTheme} />
      </div>
    </div>
  );
}

function Themes({ research, theme, toggle }: { research: ResearchView; theme: number | null; toggle: (k: number) => void }) {
  const r = research.research;
  const [who, setWho] = useState<0 | 1 | 2>(0);
  const [hover, setHover] = useState<string | null>(null);
  const G = useMemo(() => geo(research.fingerprint), [research.fingerprint]);
  const labels = useMemo(() => fingerprintLabels(G), [G]);
  // A paper in no theme can be chosen from the filter below. The fingerprint has no slice for it, so it draws every theme.
  const drawn = theme != null && r.rows.some((x) => x.k === theme) ? theme : null;
  const input = useMemo<EngineInput>(() => ({ mode: "print", person: research.fingerprint, theme: drawn, who }), [research.fingerprint, drawn, who]);
  const picked = drawn != null ? r.rows.find((x) => x.k === drawn) : null;
  const readout = hover ?? (picked ? `${picked.name} is selected. The papers below show only this theme. Select it again to show every theme.` : "Point at the fingerprint to read a year. Select a theme to see its papers.");

  const heading = (
    <div className="flex max-w-[76ch] flex-col gap-2">
      <h2 id="profile-themes" className={h2}>
        Themes over time
      </h2>
      <p className={body}>{r.sentence}</p>
    </div>
  );
  if (!r.rows.length) return <section aria-labelledby="profile-themes">{heading}</section>;

  return (
    <section aria-labelledby="profile-themes" className="flex flex-col gap-6">
      {heading}
      <div className="grid gap-x-12 gap-y-8 min-[901px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex flex-col items-center gap-3">
          <div className="relative my-4 aspect-square w-[min(100%,340px)] min-[561px]:my-12 min-[561px]:w-[clamp(240px,calc(100%-220px),440px)]">
            <AtlasCanvas
              input={input}
              label={r.alt}
              className="size-full cursor-crosshair"
              onHover={(at) => setHover(at?.kind === "theme" ? fingerprintReadout(G, at) : null)}
              onPick={(at) => {
                if (at.kind === "theme") toggle(at.k);
              }}
            />
            {labels.map((l) => (
              <button
                key={l.k}
                type="button"
                data-fingerprint-theme={l.k}
                aria-pressed={theme === l.k}
                onClick={() => toggle(l.k)}
                style={{ left: `${l.x}%`, top: `${l.y}%`, transform: `translate(${l.side > 0 ? "0" : l.side < 0 ? "-100%" : "-50%"},${l.side ? "-50%" : l.vs > 0 ? "0" : "-100%"})` }}
                className={cn("absolute z-10 hidden max-w-[136px] items-center gap-1.5 border bg-orbit-ground/80 px-2 py-1 text-left text-[13px] font-semibold leading-tight min-[561px]:inline-flex", theme === l.k ? "border-white/60 text-white" : "border-white/15 text-orbit-ink hover:border-white/40")}
              >
                <span aria-hidden="true" style={{ background: hexOf(l.rgb) }} className="size-3 flex-none" />
                {l.name}
              </button>
            ))}
          </div>
          <p aria-live="polite" data-readout className="min-h-[1.5em] text-center text-[14px] text-orbit-ink">
            {readout}
          </p>
          <p className={cn(small, "max-w-[52ch] text-center")}>Angle is theme. Rings are years, with the oldest at the centre. The brightest dashes are papers they led, as first, senior or only author.</p>
          <div role="group" aria-label="Show papers in the fingerprint by authorship" className="flex flex-wrap justify-center gap-x-5">
            {(
              [
                [0, "All papers", r.who.all],
                [1, "Led", r.who.led],
                [2, "Other contributions", r.who.other],
              ] as const
            ).map(([id, text, n]) => (
              <button key={id} type="button" aria-pressed={who === id} onClick={() => setWho(id)} className={cn("inline-flex min-h-[44px] items-center gap-1.5 border-b-2 text-[14px]", who === id ? "border-orbit-blue font-semibold text-white" : "border-transparent text-orbit-muted hover:text-orbit-ink")}>
                {text}
                <span className="font-orbit-mono text-[13px] text-orbit-muted">{n}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <ul aria-label="Themes" className="flex flex-col border-b border-orbit-rule">
            {r.rows.map((row) => (
              <li key={row.k} data-theme-row={row.k} className={cn("flex flex-col gap-1.5 border-t border-orbit-rule py-3", theme === row.k ? "bg-orbit-raised" : null)}>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <button type="button" aria-pressed={theme === row.k} onClick={() => toggle(row.k)} className={cn("inline-flex min-h-[44px] items-center gap-2.5 text-left text-[16px] font-semibold hover:underline hover:underline-offset-4", theme === row.k ? "text-white" : "text-orbit-ink")}>
                    <span aria-hidden="true" style={{ background: hexOf(row.rgb) }} className="size-3 flex-none" />
                    {row.name}
                  </button>
                  <span className="text-[14px] text-orbit-muted">
                    {row.papers} {row.papers === 1 ? "paper" : "papers"}, {row.led ? `${row.led} led` : "none led"}
                  </span>
                </div>
                {row.line ? <p className="text-[14px] leading-[1.5] text-orbit-text">{row.line}</p> : null}
                <div aria-hidden="true" className="flex h-3 gap-[2px]">
                  {row.strip.map((c, i) => (
                    <span key={i} style={{ background: c ? `rgba(${row.rgb.join(",")},${(0.3 + 0.7 * c).toFixed(2)})` : "rgba(255,255,255,.05)" }} className="min-w-0 flex-1" />
                  ))}
                </div>
              </li>
            ))}
          </ul>
          {r.years.length ? (
            <p aria-hidden="true" className="flex justify-between font-orbit-mono text-[13px] text-orbit-muted">
              <span>{r.years[0]}</span>
              <span>{r.years[r.years.length - 1]}</span>
            </p>
          ) : null}
          <p className={small}>In each strip a cell is a year, left to right, and stronger colour means more accepted papers. Select a theme to see only its papers below.</p>
        </div>
      </div>
    </section>
  );
}

const SET_WORD: Record<PaperSet, string> = { first: "Read these first", led: "Led", all: "All" };

function Supports({ row }: { row: PaperRow }) {
  if (!row.supports.length) return null;
  return (
    // Written as one sentence, with its spaces, so it reads the same aloud and when copied.
    <span data-supports className="text-[13px] leading-[1.5] text-orbit-mint">
      {"Supports: "}
      {row.supports.map((s, i) => (
        <Fragment key={s.opportunityId}>
          <Link href={s.href} title={s.title} className="underline decoration-orbit-mint/40 underline-offset-4 hover:decoration-orbit-mint max-[900px]:inline-flex max-[900px]:min-h-[44px] max-[900px]:items-center">
            {s.short}
          </Link>
          {i < row.supports.length - 1 ? ", " : ""}
        </Fragment>
      ))}
      {row.supportsMore ? ` and ${row.supportsMore} more` : null}
    </span>
  );
}

function Papers({ research, papers, firstName, theme, setTheme }: { research: ResearchView; papers: PapersView; firstName: string; theme: number | null; setTheme: (k: number | null) => void }) {
  const [set, setSet] = useState<PaperSet>(papers.first.length ? "first" : "all");
  const [q, setQ] = useState("");
  const [part, setPart] = useState("all");
  const [shown, setShown] = useState(PAPERS_STEP);
  // A new choice starts from the top of its list.
  useEffect(() => setShown(PAPERS_STEP), [set, q, part, theme]);

  const swatch = useMemo(() => new Map(research.research.rows.map((t) => [t.k, hexOf(t.rgb)] as const)), [research.research.rows]);
  const themeName = theme != null ? (papers.themes.find((t) => t.k === theme)?.name ?? null) : null;
  const base = set === "first" ? papers.first : papers.rows;
  const found = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return base.filter((r) => (set !== "led" || r.led) && (theme == null || r.themeK === theme) && (part === "all" || r.part === part) && words.every((w) => `${r.title} ${r.journal ?? ""} ${r.year ?? ""} ${r.pmid}`.toLowerCase().includes(w)));
  }, [base, set, q, part, theme]);
  /** Every paper of the selected theme, for the way out of a short list. */
  const inTheme = theme != null ? papers.rows.filter((r) => r.themeK === theme).length : 0;

  const head = set === "first" ? "Read these first" : set === "led" ? `Papers ${firstName} led` : "All papers";
  const sets: Array<[PaperSet, number]> = [...(papers.first.length ? ([["first", papers.counts.first]] as Array<[PaperSet, number]>) : []), ["led", papers.counts.led], ["all", papers.counts.all]];

  return (
    <section aria-labelledby="profile-papers-head" className="flex flex-col gap-4">
      <div className="flex max-w-[76ch] flex-col gap-2">
        <h2 id="profile-papers-head" className={h2}>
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
                  {SET_WORD[id]}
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
              <select data-filter="theme" value={theme == null ? "all" : String(theme)} onChange={(e) => setTheme(e.target.value === "all" ? null : Number(e.target.value))} className={cn(field, "pr-8")}>
                <option value="all">All themes</option>
                {papers.themes.map((t) => (
                  <option key={t.k} value={t.k}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] text-orbit-muted">
              Their part
              <select data-filter="part" value={part} onChange={(e) => setPart(e.target.value)} className={cn(field, "pr-8")}>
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
                  {["Year", "Paper", "Theme", "Their part"].map((h) => (
                    <th key={h} role="columnheader" scope="col" className={columnHead}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody role="rowgroup" className="max-[900px]:block">
                {found.slice(0, shown).map((r) => (
                  <tr key={r.pmid} role="row" data-paper={r.pmid} className="max-[900px]:block max-[900px]:border-b max-[900px]:border-orbit-rule max-[900px]:py-2.5">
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
                        <Supports row={r} />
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
                    <td role="cell" data-l="Their part" className={cn(td, cellLabel, r.led ? "text-orbit-ink" : "text-orbit-text")}>
                      {r.part}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p data-papers-none className={body}>
              {set === "first" && themeName && !q && part === "all" ? `None of the papers to read first is in ${themeName}.` : "No paper matches these choices."}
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
