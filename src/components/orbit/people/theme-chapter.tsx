"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { button, quiet } from "@/components/orbit/opportunity/styles";
import { body, partHead, small, SupportsLine } from "@/components/orbit/people/profile-parts";
import { hexOf } from "@/lib/orbit/atlas/geometry";
import { chapterPapers, dishOf, DISH_SIZE, type ChapterPapers, type ThemeChapter as Chapter } from "@/lib/orbit/people/chapters";
import type { PaperRow, PapersView } from "@/lib/orbit/people/papers";
import type { ThemeRow } from "@/lib/orbit/people/research";
import { shortDate } from "@/lib/orbit/dates";
import { cn } from "@/lib/utils/cn";

/** The words that name the person, or speak to them on their own page. */
export type ChapterWords = { /** "Maya led", "you led". */ led: string; /** "Maya’s list", "your list". */ list: string; supports: string; /** "Maya has not reviewed them.", "You have not reviewed them." */ unreviewed: string };

const GROUP_PART = "Named in the study group";
const h3 = "font-orbit-serif text-[19px] font-[500] leading-[1.3] tracking-[-0.012em] text-orbit-ink";
const tint = "text-[rgb(var(--chapter))]";
const cap = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/**
 * One theme opened as a chapter, under the theme list (owner's request,
 * 2026-12-30). It is shown while a theme is selected, and the theme is the
 * same one choice the fingerprint, the list and the papers below share.
 *
 *   - The row of themes at its top stays in view while the chapter is read,
 *     so another theme is one press away.
 *   - The picture is the theme's dated papers, the oldest at the centre.
 *   - A sub-theme lights its papers in the picture and lists them.
 *
 * Everything said here is on the record (`lib/orbit/people/chapters.ts`),
 * but for the research questions and the findings: the record holds neither,
 * so those were written apart, each sentence names the papers it rests on,
 * and the page says who wrote them (`lib/orbit/people/theme-writeups.ts`).
 * The chapter takes the theme's own colour.
 */
export function ThemeChapter({ row, chapter, rows, papers, words, onTheme, onAll }: { row: ThemeRow; chapter: Chapter; /** Every theme, for the row at the top and the related themes. */ rows: readonly ThemeRow[]; papers: PapersView; words: ChapterWords; onTheme: (k: number | null) => void; /** Show every paper of this theme in the list below. */ onAll: () => void }) {
  const [subject, setSubject] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  // Another theme starts with no sub-theme chosen and its short list.
  useEffect(() => (setSubject(null), setOpen(false)), [chapter.k]);
  // The state above is one render behind a new theme: a sub-theme the new theme has not got is no choice.
  const chosen = subject != null && chapter.subjects[subject] ? subject : null;

  const hex = hexOf(row.rgb);
  const mine = useMemo(() => papers.rows.filter((r) => r.themeK === chapter.k && !r.note), [papers.rows, chapter.k]);
  const dish = useMemo(() => dishOf(mine.flatMap((r) => (r.year != null ? [{ pmid: r.pmid, year: r.year, led: r.led, group: r.part === GROUP_PART }] : []))), [mine]);
  const byId = useMemo(() => new Map(mine.map((r) => [r.pmid, r] as const)), [mine]);
  const shown: ChapterPapers = useMemo(() => chapterPapers(chapter, papers.rows, chosen), [chapter, papers.rows, chosen]);
  const sub = chosen != null ? chapter.subjects[chosen]! : null;
  const undated = mine.length - dish.dots.length;
  const kinds = new Set(dish.dots.map((d) => d.kind));
  const lit = (pmid: string) => chosen == null || (chapter.tags[pmid] ?? []).includes(chosen);
  const cards = chosen != null && open ? shown.all : shown.first;
  const written = chapter.written;
  const wrote = written ? `${written.model}${written.on ? `, ${shortDate(written.on)}, ${written.on.slice(0, 4)}` : ""}` : "";

  const whyWords: Record<ChapterPapers["why"][number], string> = { behind: `the papers behind the notices in ${words.list}`, typical: "the papers Atlas marks as typical of this theme", led: `the newest ${words.led}` };
  const why = shown.why.map((w) => whyWords[w]).join(", then ");
  const papersLine = sub
    ? `${shown.all.length > cards.length ? `Showing ${cards.length} of ${shown.all.length}` : `${shown.all.length} ${shown.all.length === 1 ? "paper" : "papers"}`} in this theme. The ones ${words.led} come first.`
    : why
      ? `${cap(why)}.`
      : "";

  return (
    <section id="profile-chapter" data-chapter={chapter.k} aria-labelledby="profile-chapter-head" style={{ "--chapter": row.rgb.join(" ") } as CSSProperties} className="flex scroll-mt-6 flex-col">
      <div role="group" aria-label="Open another theme" className="sticky top-0 z-10 flex items-stretch gap-1 overflow-x-auto border-b border-orbit-rule bg-orbit-ground [scrollbar-width:none]">
        {rows.map((t) => (
          <button
            key={t.k}
            type="button"
            data-chapter-tab={t.k}
            aria-pressed={t.k === chapter.k}
            onClick={() => (t.k === chapter.k ? undefined : onTheme(t.k))}
            className={cn("-mb-px inline-flex min-h-[48px] flex-none items-center gap-2 whitespace-nowrap rounded-t-[7px] border-b-2 px-3.5 text-[15px] transition-colors", t.k === chapter.k ? "border-[rgb(var(--chapter))] bg-[rgb(var(--chapter)/0.12)] font-semibold text-white" : "border-transparent text-orbit-muted hover:text-orbit-ink")}
          >
            <span aria-hidden="true" style={{ background: hexOf(t.rgb) }} className="size-2.5 flex-none rounded-full" />
            {t.name}
            <span className="font-orbit-mono text-[13px] font-normal text-orbit-muted">{t.papers}</span>
          </button>
        ))}
        <button type="button" data-chapter-close className={cn(quiet, "ml-auto flex-none whitespace-nowrap pl-3")} onClick={() => onTheme(null)}>
          Close
        </button>
      </div>

      {/* Keyed by theme, so a new theme's chapter fades in and rises where the last one stood. */}
      <div key={chapter.k} className="flex animate-orbit-rise flex-col gap-[clamp(32px,4.4vw,52px)] pt-[clamp(24px,3.4vw,40px)]">
        <div className="flex max-w-[76ch] flex-col gap-2">
          <p className={cn(partHead, tint)}>Theme</p>
          <h3 id="profile-chapter-head" className="font-orbit-serif text-[clamp(27px,3.2vw,38px)] font-[450] leading-[1.1] tracking-[-0.028em] text-orbit-ink">
            {row.name}
          </h3>
          <p className="font-orbit-mono text-[13px] text-orbit-muted">
            {row.papers} {row.papers === 1 ? "paper" : "papers"}
            {chapter.span ? `, ${chapter.span}` : ""}. {cap(words.led)} {row.led || "none"}.
          </p>
        </div>

        <div className="grid gap-x-[clamp(32px,5vw,64px)] gap-y-8 min-[901px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          {dish.dots.length ? (
            <figure className="flex flex-col gap-3">
              <svg viewBox={`0 0 ${DISH_SIZE} ${DISH_SIZE}`} role="img" aria-label={`${dish.dots.length} dots, one for each dated paper in ${row.name}, from ${dish.from} at the centre to ${dish.to} at the rim. The papers below give the same information in text.`} className="mx-auto block w-[min(100%,420px)]">
                <circle cx={DISH_SIZE / 2} cy={DISH_SIZE / 2} r={DISH_SIZE / 2 - 8} className="fill-orbit-panel/60 stroke-orbit-rule" />
                {dish.rings.map((g) => (
                  <circle key={g.year} cx={DISH_SIZE / 2} cy={DISH_SIZE / 2} r={g.r} fill="none" strokeDasharray="2 6" className="stroke-orbit-line" />
                ))}
                {dish.dots.map((d) => {
                  const r = byId.get(d.pmid);
                  return (
                    <circle key={d.pmid} data-dot={d.pmid} data-lit={lit(d.pmid)} cx={d.x} cy={d.y} r={d.r} fill={d.kind === "group" ? "none" : hex} fillOpacity={d.kind === "led" ? 1 : 0.5} stroke={d.kind === "other" ? "none" : hex} strokeWidth={d.kind === "led" ? d.r * 1.5 : 1.4} strokeOpacity={d.kind === "led" ? 0.16 : 0.9} opacity={lit(d.pmid) ? 1 : 0.1} className="transition-opacity duration-300">
                      {r ? <title>{`${r.year} · ${r.journal ? `${r.journal} · ` : ""}${r.title} (${r.part})`}</title> : null}
                    </circle>
                  );
                })}
                {dish.rings.map((g) => (
                  <text key={g.year} x={DISH_SIZE / 2} y={DISH_SIZE / 2 - g.r + 4} textAnchor="middle" paintOrder="stroke" strokeWidth={5} className="fill-orbit-text stroke-orbit-ground font-orbit-mono text-[11px]">
                    {g.year}
                  </text>
                ))}
              </svg>
              <figcaption className={cn(small, "flex flex-col gap-2")}>
                <span>
                  Each dot is one paper. {dish.from === dish.to ? `All are from ${dish.from}.` : `The oldest, from ${dish.from}, are at the centre and the newest, from ${dish.to}, at the rim.`} Point at a dot to read its title.{undated ? ` ${undated} with no year ${undated === 1 ? "is" : "are"} not drawn.` : ""}
                </span>
                <span className="flex flex-wrap gap-x-4 gap-y-1">
                  {kinds.has("led") ? <Key hex={hex} kind="led" text={cap(words.led)} /> : null}
                  {kinds.has("other") ? <Key hex={hex} kind="other" text="Co-author" /> : null}
                  {kinds.has("group") ? <Key hex={hex} kind="group" text={GROUP_PART} /> : null}
                </span>
              </figcaption>
            </figure>
          ) : null}

          <div className="flex min-w-0 flex-col gap-4">
            <h4 className={h3}>Research overview</h4>
            {chapter.overview ? (
              <>
                <p data-chapter-overview className="text-[16px] leading-[1.6] text-orbit-text">
                  {chapter.overview}
                </p>
                <p className={small}>Atlas wrote this from the subjects of these papers.</p>
              </>
            ) : (
              <p className={body}>{row.line || "Atlas has not written a paragraph on this theme."}</p>
            )}
            {chapter.methods.length ? <p className={body}>Methods: {chapter.methods.join(", ")}.</p> : null}
            {row.places ? <p className={cn(body, "text-orbit-muted")}>{row.places}</p> : null}
            {chapter.subjects.length ? (
              <div className="flex flex-col gap-2.5 pt-2">
                <p className={partHead}>Sub-themes</p>
                <div role="group" aria-label="Sub-themes" className="flex flex-wrap gap-2">
                  {chapter.subjects.map((s, i) => (
                    <button
                      key={s.name}
                      type="button"
                      data-subtheme={i}
                      aria-pressed={chosen === i}
                      onClick={() => (setSubject(chosen === i ? null : i), setOpen(false))}
                      className={cn("inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-[15px] transition-colors", chosen === i ? "border-[rgb(var(--chapter))] bg-[rgb(var(--chapter))] font-semibold text-orbit-ground" : "border-orbit-line text-orbit-text hover:border-[rgb(var(--chapter))] hover:text-orbit-ink")}
                    >
                      {s.name}
                      <span className={cn("font-orbit-mono text-[13px] font-normal", chosen === i ? "text-orbit-ground" : "text-orbit-muted")}>{s.papers}</span>
                    </button>
                  ))}
                </div>
                <p aria-live="polite" data-subtheme-readout className={cn("min-h-[3em] text-[14px] leading-[1.5]", sub ? "text-orbit-ink" : "text-orbit-muted")}>
                  {sub ? `${sub.note ? `${sub.note} ` : ""}${sub.papers} of the ${row.papers} ${row.papers === 1 ? "paper" : "papers"} in this theme. They are lit in the picture and listed below.` : "Select a sub-theme to light its papers in the picture and list them below."}
                </p>
              </div>
            ) : null}
          </div>
        </div>

        {written?.questions.length ? (
          <div data-chapter-questions className="flex flex-col gap-4">
            <div className="flex max-w-[76ch] flex-col gap-1.5">
              <h4 className={h3}>Key research questions</h4>
              <p className={small}>
                Written by {wrote}, from the titles and abstracts of this theme’s papers. {words.unreviewed}
              </p>
            </div>
            <ol className="grid gap-x-[clamp(24px,4vw,48px)] gap-y-5 min-[901px]:grid-cols-3">
              {written.questions.map((q, i) => (
                <li key={q.text} className="flex flex-col gap-2 border-t border-orbit-rule pt-4">
                  <span aria-hidden="true" className={cn("font-orbit-mono text-[13px]", tint)}>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <p className="font-orbit-serif text-[19px] leading-[1.35] tracking-[-0.012em] text-orbit-ink [text-wrap:pretty]">{q.text}</p>
                  <p className={small}>
                    Rests on{" "}
                    {q.pmids.flatMap((id, n) => {
                      const r = byId.get(id);
                      return r ? [<span key={id}>{n ? ", " : ""}<Source row={r} /></span>] : [];
                    })}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="flex max-w-[76ch] flex-col gap-1.5">
              <h4 className={h3}>{sub ? `Papers on ${sub.name}` : "Selected papers"}</h4>
              {papersLine ? (
                <p aria-live="polite" className={small}>
                  {papersLine}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {sub ? (
                <button type="button" data-subtheme-clear className={button} onClick={() => (setSubject(null), setOpen(false))}>
                  Show the whole theme
                </button>
              ) : null}
              {sub && shown.all.length > shown.first.length ? (
                <button type="button" data-chapter-more className={button} onClick={() => setOpen((o) => !o)}>
                  {open ? "Show fewer" : `Show all ${shown.all.length}`}
                </button>
              ) : null}
              {!sub && mine.length > shown.first.length ? (
                <button type="button" data-chapter-all className={button} onClick={onAll}>
                  {`See all ${mine.length} in the list`}
                </button>
              ) : null}
            </div>
          </div>
          {cards.length ? (
            <ul aria-label={sub ? `Papers on ${sub.name}` : "Selected papers"} className="grid gap-4 min-[641px]:grid-cols-2 min-[1101px]:grid-cols-3">
              {cards.map((r) => (
                <Card key={r.pmid} row={r} supports={words.supports} />
              ))}
            </ul>
          ) : (
            <p className={body}>No paper of this theme is counted yet.</p>
          )}
        </div>

        {written?.findings.length ? (
          <div data-chapter-findings className="flex flex-col gap-4">
            <div className="flex max-w-[76ch] flex-col gap-1.5">
              <h4 className={h3}>Key findings</h4>
              <p className={small}>
                Each is what one paper {words.led} reported. Written by {wrote}, from that paper’s abstract. {words.unreviewed}
              </p>
            </div>
            <ul aria-label="Key findings" className="grid gap-4 min-[641px]:grid-cols-2 min-[1101px]:grid-cols-3">
              {written.findings.flatMap((f) => {
                const r = byId.get(f.pmid);
                if (!r) return [];
                return [
                  <li key={f.pmid} data-chapter-finding={f.pmid} className="flex flex-col gap-2.5 rounded-[10px] border border-orbit-rule border-l-2 border-l-[rgb(var(--chapter))] bg-orbit-panel/60 px-5 pb-4 pt-4">
                    <p className="font-orbit-serif text-[18px] leading-[1.35] tracking-[-0.01em] text-orbit-ink [text-wrap:pretty]">{f.text}</p>
                    {f.matters ? (
                      <p className="text-[14px] leading-[1.5] text-orbit-text">
                        <span className="text-orbit-muted">Why it matters: </span>
                        {f.matters}
                      </p>
                    ) : null}
                    <p className={cn(small, "mt-auto pt-1")}>
                      <Source row={r} />
                    </p>
                  </li>,
                ];
              })}
            </ul>
          </div>
        ) : null}

        {chapter.related.length ? (
          <nav aria-label="Related themes" className="flex flex-col gap-3 border-t border-orbit-rule pt-6">
            <p className={partHead}>Related themes</p>
            <div className="grid gap-4 min-[641px]:grid-cols-2 min-[1101px]:grid-cols-3">
              {chapter.related.flatMap((rel) => {
                const to = rows.find((t) => t.k === rel.k);
                if (!to) return [];
                return [
                  <button key={rel.k} type="button" data-related={rel.k} onClick={() => onTheme(rel.k)} className="group flex flex-col gap-1.5 rounded-[10px] border border-orbit-rule px-5 py-4 text-left transition-colors hover:border-orbit-line hover:bg-orbit-raised">
                    <span className="flex items-center gap-2.5 text-orbit-ink">
                      <span aria-hidden="true" style={{ background: hexOf(to.rgb) }} className="size-2.5 flex-none rounded-full" />
                      <span className="font-orbit-serif text-[19px] leading-[1.25] tracking-[-0.012em]">{to.name}</span>
                      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke={hexOf(to.rgb)} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="ml-auto flex-none transition-transform group-hover:translate-x-0.5">
                        <path d="M2 7h10M8 3l4 4-4 4" />
                      </svg>
                    </span>
                    <span className="text-[14px] leading-[1.45] text-orbit-muted">{rel.shared}</span>
                  </button>,
                ];
              })}
            </div>
          </nav>
        ) : null}
      </div>
    </section>
  );
}

/** A paper named as the source of a sentence: its journal and year, linked to PubMed where it has a number. */
function Source({ row }: { row: PaperRow }) {
  const label = [row.journal, row.year ?? "no year"].filter(Boolean).join(" · ");
  if (!/^\d+$/.test(row.pmid)) return <span title={row.title}>{label}</span>;
  return (
    <a href={`https://pubmed.ncbi.nlm.nih.gov/${row.pmid}/`} target="_blank" rel="noopener noreferrer" title={row.title} aria-label={`${label}: ${row.title}`} className={cn("underline decoration-[rgb(var(--chapter)/0.5)] underline-offset-4 hover:decoration-[rgb(var(--chapter))]", tint)}>
      {label}
    </a>
  );
}

function Key({ hex, kind, text }: { hex: string; kind: "led" | "other" | "group"; text: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i aria-hidden="true" style={kind === "group" ? { border: `1.5px solid ${hex}` } : { background: hex, opacity: kind === "led" ? 1 : 0.5 }} className={cn("box-border flex-none rounded-full", kind === "led" ? "size-2.5" : "size-2")} />
      {text}
    </span>
  );
}

function Card({ row, supports }: { row: PaperRow; supports: string }) {
  const numbered = /^\d+$/.test(row.pmid);
  return (
    <li data-chapter-paper={row.pmid} className="flex flex-col gap-2.5 rounded-[10px] border border-orbit-rule bg-orbit-panel/60 px-5 pb-3 pt-4 transition-[border-color,background-color,transform] duration-200 hover:-translate-y-0.5 hover:border-[rgb(var(--chapter))] hover:bg-orbit-panel">
      <p className="font-orbit-mono text-[13px] leading-[1.45] text-orbit-muted">{[row.journal, row.year ?? "No year"].filter(Boolean).join(" · ")}</p>
      <p className="font-orbit-serif text-[18px] leading-[1.3] tracking-[-0.01em] text-orbit-ink [text-wrap:pretty]">{row.title}</p>
      <SupportsLine row={row} lead={supports} />
      <p className="mt-auto flex items-center justify-between gap-3 pt-1 text-[14px] text-orbit-muted">
        <span>{row.part}</span>
        {numbered ? (
          <a href={`https://pubmed.ncbi.nlm.nih.gov/${row.pmid}/`} target="_blank" rel="noopener noreferrer" aria-label={`Read paper: ${row.title}`} className={cn("inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap text-[15px] font-semibold hover:underline hover:underline-offset-4", tint)}>
            Read paper
            <svg aria-hidden="true" width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 9l6-6M4 3h5v5" />
            </svg>
          </a>
        ) : null}
      </p>
    </li>
  );
}
