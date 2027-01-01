"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { quiet } from "@/components/orbit/opportunity/styles";
import { body, small } from "@/components/orbit/people/profile-parts";
import { hexOf } from "@/lib/orbit/atlas/geometry";
import { STRIP_W, yearStrip, type ThemeChapter as Chapter } from "@/lib/orbit/people/chapters";
import type { PaperRow, PapersView } from "@/lib/orbit/people/papers";
import type { ThemeRow } from "@/lib/orbit/people/research";
import { shortDate } from "@/lib/orbit/dates";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/** The words that name the person, or speak to them on their own page. */
export type ChapterWords = { /** "Maya led", "you led". */ led: string; /** "Maya’s list", "your list". */ list: string; /** "Maya", "you". */ person: string };

const GROUP_PART = "Named in the study group";
const h4 = "font-orbit-serif text-[18px] font-[500] leading-[1.3] tracking-[-0.012em] text-orbit-ink";
const cap = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
/** A link in running text: a full-height target where the page is read by touch. */
const touch = "max-[900px]:inline-flex max-[900px]:min-h-[44px] max-[900px]:items-center";

/**
 * One theme opened as a chapter, under the theme list (owner's requests,
 * 2026-12-30 and 2026-12-31). It is shown while a theme is selected, and the
 * theme is the same one choice the fingerprint, the list and the papers
 * below share.
 *
 *   - The theme is named once, as the chapter's headline. A slim row of the
 *     themes comes into view only once that headline has scrolled away, so
 *     another theme is still one press away while the chapter is read.
 *   - The picture is the theme's dated papers stacked by year.
 *   - A sub-theme lights its papers in the picture, and the list of papers
 *     under the chapter narrows to it (`person-research.tsx` keeps it).
 *
 * Everything said here is on the record (`lib/orbit/people/chapters.ts`),
 * but for the research questions and the findings: the record holds neither,
 * so those were written apart, each sentence names the papers it rests on,
 * and the page says a model wrote them (`lib/orbit/people/theme-writeups.ts`).
 * The chapter takes the theme's own colour.
 */
export function ThemeChapter({ row, chapter, rows, papers, words, subject, onSubject, onTheme, children }: { /** The list of the theme's papers, shown under the chapter and inside it. */ children?: ReactNode; row: ThemeRow; chapter: Chapter; /** Every theme, for the pinned row and the themes it overlaps with. */ rows: readonly ThemeRow[]; papers: PapersView; words: ChapterWords; /** The sub-theme chosen, by its place in `chapter.subjects`. */ subject: number | null; onSubject: (i: number | null) => void; onTheme: (k: number | null) => void }) {
  const hex = hexOf(row.rgb);
  const mine = useMemo(() => papers.rows.filter((r) => r.themeK === chapter.k && !r.note), [papers.rows, chapter.k]);
  const strip = useMemo(() => yearStrip(mine.flatMap((r) => (r.year != null ? [{ pmid: r.pmid, year: r.year, led: r.led, group: r.part === GROUP_PART }] : []))), [mine]);
  const byId = useMemo(() => new Map(mine.map((r) => [r.pmid, r] as const)), [mine]);
  const sub = subject != null ? (chapter.subjects[subject] ?? null) : null;
  const undated = mine.length - strip.dots.length;
  const kinds = new Set(strip.dots.map((d) => d.kind));
  const lit = (pmid: string) => subject == null || (chapter.tags[pmid] ?? []).includes(subject);
  const written = chapter.written;
  const wrote = written ? `Written by ${written.model}${written.on ? ` on ${shortDate(written.on)}, ${written.on.slice(0, 4)}` : ""}, from the titles and abstracts of this theme’s papers. ${cap(words.person)} ${words.person === "you" ? "have" : "has"} not reviewed them.` : undefined;
  const writtenParts = [written?.questions.length ? "questions" : null, written?.findings.length ? "findings" : null].filter(Boolean);

  // The slim row of themes shows only while the headline is out of view above.
  const head = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    const el = head.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const seen = new IntersectionObserver(([e]) => (e ? setPinned(!e.isIntersecting && e.boundingClientRect.top < 0) : undefined));
    seen.observe(el);
    return () => seen.disconnect();
  }, [chapter.k]);

  return (
    <section id="profile-chapter" data-chapter={chapter.k} aria-labelledby="profile-chapter-head" style={{ "--chapter": row.rgb.join(" ") } as CSSProperties} className="flex scroll-mt-6 flex-col border-t border-orbit-rule">
      <div className="sticky top-0 z-10 h-0">
        {pinned ? (
          <div role="group" aria-label="Open another theme" data-chapter-bar className="absolute inset-x-0 top-0 flex items-stretch gap-1 overflow-x-auto border-b border-orbit-rule bg-orbit-ground [scrollbar-width:none]">
            {rows.map((t) => (
              <button key={t.k} type="button" data-chapter-tab={t.k} aria-pressed={t.k === chapter.k} onClick={() => (t.k === chapter.k ? undefined : onTheme(t.k))} className={cn("-mb-px inline-flex min-h-[44px] flex-none items-center gap-2 whitespace-nowrap border-b-2 px-3 text-[14px] transition-colors", t.k === chapter.k ? "border-[rgb(var(--chapter))] font-semibold text-white" : "border-transparent text-orbit-muted hover:text-orbit-ink")}>
                <span aria-hidden="true" style={{ background: hexOf(t.rgb) }} className="size-2 flex-none rounded-[2px]" />
                {t.name}
                <span className="font-orbit-mono text-[13px] font-normal text-orbit-muted">{t.papers}</span>
              </button>
            ))}
            <button type="button" className={cn(quiet, "ml-auto flex-none whitespace-nowrap pl-3")} onClick={() => onTheme(null)}>
              Close
            </button>
          </div>
        ) : null}
      </div>

      {/* Keyed by theme, so a new theme's chapter fades in and rises where the last one stood. */}
      <div key={chapter.k} className="flex animate-orbit-rise flex-col gap-[clamp(28px,3.8vw,44px)] pt-[clamp(24px,3.4vw,40px)]">
        <div ref={head} className="flex items-start justify-between gap-x-6">
          <div className="flex min-w-0 flex-col gap-1.5">
            <h3 id="profile-chapter-head" className="flex items-baseline gap-3 font-orbit-serif text-[clamp(21px,2.3vw,24px)] font-[450] leading-[1.2] tracking-[-0.02em] text-orbit-ink">
              <span aria-hidden="true" style={{ background: hex }} className="size-2.5 flex-none translate-y-[-2px] rounded-[2px]" />
              {row.name}
            </h3>
            <p data-chapter-facts className="text-[14px] text-orbit-muted">
              {row.papers} {row.papers === 1 ? "paper" : "papers"}
              {chapter.span ? `, ${chapter.span}` : ""}. {cap(words.led)} {row.led || "none"}.
            </p>
          </div>
          <button type="button" data-chapter-close className={cn(quiet, "flex-none text-orbit-muted hover:text-orbit-ink")} onClick={() => onTheme(null)}>
            Close
            <svg aria-hidden="true" width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
              <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
            </svg>
          </button>
        </div>

        <div className="grid items-start gap-x-[clamp(32px,5vw,64px)] gap-y-8 min-[901px]:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-3">
            {chapter.overview ? (
              <>
                <p data-chapter-overview className="font-orbit-serif text-[clamp(17px,1.4vw,19px)] leading-[1.5] tracking-[-0.005em] text-orbit-ink [text-wrap:pretty]">
                  {chapter.overview}
                </p>
                <p className={cn(small, "flex items-center gap-2")}>
                  <HelpMark about="Where this paragraph comes from">Atlas wrote this from the subjects of these papers.</HelpMark>
                </p>
              </>
            ) : (
              <p className={body}>{row.line || "Atlas has not written a paragraph on this theme."}</p>
            )}
            {chapter.methods.length ? <p className={cn(body, "text-orbit-muted")}>Methods: {chapter.methods.join(", ")}.</p> : null}
            {row.places ? <p className={cn(body, "text-orbit-muted")}>{row.places}</p> : null}
            {chapter.related.length ? (
              <nav aria-label="Related themes" className="flex flex-col gap-1 pt-2">
                <p className={small}>Overlaps with</p>
                <ul className="flex flex-col gap-1">
                  {chapter.related.flatMap((rel) => {
                    const to = rows.find((t) => t.k === rel.k);
                    if (!to) return [];
                    return [
                      <li key={rel.k} className="text-[14px] leading-[1.5] text-orbit-muted">
                        <button type="button" data-related={rel.k} onClick={() => onTheme(rel.k)} className={cn("mr-2 inline-flex items-baseline gap-2 text-left text-orbit-ink underline decoration-orbit-line underline-offset-4 hover:decoration-orbit-ink", touch)}>
                          <span aria-hidden="true" style={{ background: hexOf(to.rgb) }} className="size-2 flex-none translate-y-[-1px] rounded-[2px]" />
                          {to.name}
                        </button>
                        {rel.shared}
                      </li>,
                    ];
                  })}
                </ul>
              </nav>
            ) : null}
          </div>

          <div className="flex min-w-0 flex-col gap-5">
            {chapter.subjects.length ? (
              <div className="flex flex-col gap-2">
                <p className={small}>Sub-themes</p>
                <div role="group" aria-label="Sub-themes" className="flex flex-wrap gap-2">
                  {chapter.subjects.map((s, i) => (
                    <button
                      key={s.name}
                      type="button"
                      data-subtheme={i}
                      aria-pressed={subject === i}
                      onClick={() => onSubject(subject === i ? null : i)}
                      className={cn("inline-flex min-h-[34px] items-center gap-2 rounded-full border px-3.5 text-[14px] transition-colors max-[900px]:min-h-[44px]", subject === i ? "border-[rgb(var(--chapter))] bg-[rgb(var(--chapter))] font-semibold text-orbit-ground" : "border-orbit-line text-orbit-text hover:border-[rgb(var(--chapter))] hover:text-orbit-ink")}
                    >
                      {s.name}
                      <span className={cn("font-orbit-mono text-[13px] font-normal", subject === i ? "text-orbit-ground" : "text-orbit-muted")}>{s.papers}</span>
                    </button>
                  ))}
                </div>
                <p aria-live="polite" data-subtheme-readout className={cn(small, sub ? "text-orbit-ink" : null)}>
                  {sub ? `${sub.note ? `${sub.note} ` : ""}${sub.papers} of the ${row.papers} ${row.papers === 1 ? "paper" : "papers"} in this theme, lit below and listed under the chapter.` : ""}
                </p>
              </div>
            ) : null}

            {strip.dots.length ? (
              <figure className="flex flex-col gap-2">
                {/* Narrower than this the years could not be read, so a phone scrolls it sideways. */}
                <div className="overflow-x-auto [scrollbar-width:none]">
                  <svg viewBox={`0 0 ${STRIP_W} ${strip.h}`} role="img" aria-label={`${strip.dots.length} dots, one for each dated paper in ${row.name}, stacked by year from ${strip.from} to ${strip.to}. The papers below give the same information in text.`} className="block w-full min-w-[540px]">
                    <line x1="0" y1={strip.base} x2={STRIP_W} y2={strip.base} className="stroke-orbit-rule" />
                    {strip.dots.map((d) => {
                      const r = byId.get(d.pmid);
                      return (
                        <circle key={d.pmid} data-dot={d.pmid} data-lit={lit(d.pmid)} cx={d.x} cy={d.y} r={d.kind === "group" ? d.r - 0.5 : d.r} fill={d.kind === "group" ? "none" : hex} fillOpacity={d.kind === "led" ? 1 : 0.45} stroke={d.kind === "group" ? hex : "none"} strokeWidth={1} opacity={lit(d.pmid) ? 1 : 0.12} className="transition-opacity duration-300">
                          {r ? <title>{`${r.year} · ${r.journal ? `${r.journal} · ` : ""}${r.title} (${r.part})`}</title> : null}
                        </circle>
                      );
                    })}
                    {strip.ticks.map((t) => (
                      <text key={t.year} x={t.x} y={strip.base + 18} textAnchor="middle" className="fill-orbit-muted font-orbit-mono text-[13px]">
                        {t.year}
                      </text>
                    ))}
                  </svg>
                </div>
                <figcaption className={cn(small, "flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1")}>
                  <span>
                    Each dot is one paper, stacked by year.{undated ? ` ${undated} with no year ${undated === 1 ? "is" : "are"} not drawn.` : ""}
                  </span>
                  <span className="flex flex-wrap gap-x-4 gap-y-1">
                    {kinds.has("led") ? <Key hex={hex} kind="led" text={cap(words.led)} /> : null}
                    {kinds.has("other") ? <Key hex={hex} kind="other" text="Co-author" /> : null}
                    {kinds.has("group") ? <Key hex={hex} kind="group" text="Study group" /> : null}
                  </span>
                </figcaption>
              </figure>
            ) : null}
          </div>
        </div>

        {written && writtenParts.length ? (
          <div className="flex flex-col gap-4">
            <div className={cn("grid items-start gap-x-[clamp(32px,5vw,64px)] gap-y-8", writtenParts.length === 2 ? "min-[901px]:grid-cols-2" : "max-w-[76ch]")}>
              {written.questions.length ? (
                <div data-chapter-questions className="flex flex-col gap-3">
                  <h4 className={h4}>Questions the work asks</h4>
                  <ol className="flex flex-col">
                    {written.questions.map((q, i) => (
                      <li key={q.text} className="flex items-baseline gap-3 border-t border-orbit-rule py-4">
                        <span aria-hidden="true" className="w-5 flex-none font-orbit-mono text-[13px] text-orbit-muted">
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        <div className="flex min-w-0 flex-col gap-1.5">
                          <p className="font-orbit-serif text-[18px] leading-[1.4] tracking-[-0.01em] text-orbit-ink [text-wrap:pretty]">{q.text}</p>
                          <p className={cn(small, "flex flex-wrap items-baseline gap-x-2.5")}>
                            Rests on
                            {q.pmids.flatMap((id) => {
                              const r = byId.get(id);
                              return r ? [<Source key={id} row={r} short />] : [];
                            })}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}
              {written.findings.length ? (
                <div data-chapter-findings className="flex flex-col gap-3">
                  <h4 className={h4}>What it has found</h4>
                  <ul aria-label="Findings" className="flex flex-col">
                    {written.findings.flatMap((f) => {
                      const r = byId.get(f.pmid);
                      if (!r) return [];
                      return [
                        <li key={f.pmid} data-chapter-finding={f.pmid} className="flex flex-col gap-1.5 border-t border-orbit-rule py-4">
                          <p className="text-[15px] leading-[1.55] text-orbit-ink [text-wrap:pretty]">{f.text}</p>
                          {f.matters ? <p className="text-[14px] leading-[1.5] text-orbit-muted">Why it matters: {f.matters}</p> : null}
                          <p className={small}>
                            <Source row={r} />
                          </p>
                        </li>,
                      ];
                    })}
                  </ul>
                </div>
              ) : null}
            </div>
            <p data-chapter-written className={cn(small, "flex items-center gap-2")}>
              AI-generated {writtenParts.join(" and ")}, based on the papers named.
              <HelpMark about="Who wrote these, and when">{wrote}</HelpMark>
            </p>
          </div>
        ) : null}
      </div>
      {children ? <div className="pt-[clamp(32px,4.4vw,52px)]">{children}</div> : null}
    </section>
  );
}

/** A paper named as the source of a sentence, linked to PubMed where it has a number: its journal and year, or the year alone where several stand in a row. */
function Source({ row, short = false }: { row: PaperRow; short?: boolean }) {
  const full = [row.journal, row.year ?? "no year"].filter(Boolean).join(", ");
  const label = short ? String(row.year ?? "no year") : full;
  if (!/^\d+$/.test(row.pmid)) return <span title={`${full}: ${row.title}`}>{label}</span>;
  return (
    <a href={`https://pubmed.ncbi.nlm.nih.gov/${row.pmid}/`} target="_blank" rel="noopener noreferrer" title={`${full}: ${row.title}`} aria-label={`${full}: ${row.title}`} className={cn("text-orbit-text underline decoration-orbit-line underline-offset-4 hover:text-orbit-ink hover:decoration-[rgb(var(--chapter))]", touch)}>
      {label}
    </a>
  );
}

function Key({ hex, kind, text }: { hex: string; kind: "led" | "other" | "group"; text: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i aria-hidden="true" style={kind === "group" ? { border: `1px solid ${hex}` } : { background: hex, opacity: kind === "led" ? 1 : 0.45 }} className="box-border size-2 flex-none rounded-full" />
      {text}
    </span>
  );
}
