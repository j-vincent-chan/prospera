"use client";

import { useCallback, useMemo, useState } from "react";
import { AtlasCanvas } from "@/components/orbit/people/atlas-canvas";
import type { EngineInput } from "@/components/orbit/people/atlas-engine";
import { Papers, profilePaperWords, type PaperWords } from "@/components/orbit/people/paper-list";
import { body, h2, small } from "@/components/orbit/people/profile-parts";
import { ThemeChapter, type ChapterWords } from "@/components/orbit/people/theme-chapter";
import { fingerprintLabels, fingerprintReadout, geo, hexOf } from "@/lib/orbit/atlas/geometry";
import type { RowEdit } from "@/components/orbit/people/row-edit";
import type { PapersView } from "@/lib/orbit/people/papers";
import type { ResearchView } from "@/lib/orbit/people/research";
import { cn } from "@/lib/utils/cn";

/**
 * The Research section of the redesigned profile (profile spec, section 7):
 * the fingerprint beside the theme list, and the papers below them.
 *
 * One theme can be selected, from the list or from the fingerprint. It is
 * one choice, kept here: the fingerprint draws that theme alone, its row in
 * the list is marked, its chapter opens under the list (`theme-chapter.tsx`)
 * and the papers below show only it. The fingerprint itself is drawn exactly
 * as before.
 *
 * Nothing here is written for the page. A paper says "Supports" only where
 * the stored answer for a notice in the person's list cites it by PubMed
 * number (`lib/orbit/people/papers.ts`).
 */
export function PersonResearch({ research, papers, firstName, own, edit }: { /** The person's own page: each paper can be corrected in place. */ edit?: RowEdit; research: Pick<ResearchView, "research" | "fingerprint">; papers: PapersView; firstName: string; /** The page is the person's own: the words that speak to them. `firstName` is then not used. */ own?: PaperWords }) {
  const [theme, setTheme] = useState<number | null>(null);
  const toggle = (k: number) => setTheme((t) => (t === k ? null : k));
  const words = useMemo(() => own ?? profilePaperWords(firstName), [own, firstName]);
  const chapterWords = useMemo<ChapterWords>(() => (own ? { led: "you led", list: "your list", supports: own.supports, unreviewed: "You have not reviewed them." } : { led: `${firstName} led`, list: `${firstName}’s list`, supports: words.supports, unreviewed: `${firstName} has not reviewed them.` }), [own, firstName, words.supports]);
  const row = theme != null ? research.research.rows.find((x) => x.k === theme) : undefined;
  const chapter = theme != null ? research.research.chapters.find((c) => c.k === theme) : undefined;
  // Asked for from a chapter: every paper of its theme in the list below, and the list brought into view.
  const [all, setAll] = useState(0);
  const seeAll = useCallback(() => {
    setAll((n) => n + 1);
    const still = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById("profile-papers")?.scrollIntoView?.({ behavior: still ? "auto" : "smooth", block: "start" });
  }, []);
  return (
    <div className="flex flex-col gap-[clamp(32px,4.4vw,56px)]">
      <Themes research={research} theme={theme} toggle={toggle} you={own != null} />
      {row && chapter ? <ThemeChapter row={row} chapter={chapter} rows={research.research.rows} papers={papers} words={chapterWords} onTheme={setTheme} onAll={seeAll} /> : null}
      <div id="profile-papers" className="scroll-mt-6">
        <Papers themes={research.research.rows} papers={papers} words={words} theme={theme} setTheme={setTheme} edit={edit} all={all} />
      </div>
    </div>
  );
}

function Themes({ research, theme, toggle, you }: { research: Pick<ResearchView, "research" | "fingerprint">; theme: number | null; toggle: (k: number) => void; you: boolean }) {
  const r = research.research;
  const [who, setWho] = useState<0 | 1 | 2>(0);
  const [hover, setHover] = useState<string | null>(null);
  const G = useMemo(() => geo(research.fingerprint), [research.fingerprint]);
  const labels = useMemo(() => fingerprintLabels(G), [G]);
  // A paper in no theme can be chosen from the filter below. The fingerprint has no slice for it, so it draws every theme.
  const drawn = theme != null && r.rows.some((x) => x.k === theme) ? theme : null;
  const input = useMemo<EngineInput>(() => ({ mode: "print", person: research.fingerprint, theme: drawn, who }), [research.fingerprint, drawn, who]);
  const picked = drawn != null ? r.rows.find((x) => x.k === drawn) : null;
  const readout = hover ?? (picked ? `${picked.name} is selected. Its chapter is open below, and the papers show only this theme. Select it again to show every theme.` : "Point at the fingerprint to read a year. Select a theme to open its chapter and see its papers.");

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
          <p className={cn(small, "max-w-[52ch] text-center")}>Angle is theme. Rings are years, with the oldest at the centre. The brightest dashes are papers {you ? "you" : "they"} led, as first, senior or only author.</p>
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
                {row.places ? <p className="text-[14px] leading-[1.5] text-orbit-muted">{row.places}</p> : null}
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
          <p className={small}>In each strip a cell is a year, left to right, and stronger colour means more accepted papers. Select a theme to open its chapter and see only its papers below.</p>
        </div>
      </div>
    </section>
  );
}
