"use client";

import { useMemo, useState } from "react";
import { AtlasCanvas } from "@/components/orbit/people/atlas-canvas";
import type { EngineInput } from "@/components/orbit/people/atlas-engine";
import { Papers, profilePaperWords, type PaperScope, type PaperWords } from "@/components/orbit/people/paper-list";
import { body, h2, small } from "@/components/orbit/people/profile-parts";
import { ThemeChapter, type ChapterWords } from "@/components/orbit/people/theme-chapter";
import { fingerprintLabels, fingerprintReadout, geo, hexOf } from "@/lib/orbit/atlas/geometry";
import type { RowEdit } from "@/components/orbit/people/row-edit";
import { chapterPapers, type ChapterPapers } from "@/lib/orbit/people/chapters";
import type { PapersView } from "@/lib/orbit/people/papers";
import type { ResearchOverview, ResearchView } from "@/lib/orbit/people/research";
import { shortDate } from "@/lib/orbit/dates";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

const cap = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/**
 * The Research section of the redesigned profile (profile spec, section 7):
 * a short overview, the fingerprint beside the theme list, and the papers.
 *
 * One theme can be opened, from the list or from the fingerprint. It is one
 * choice, kept here: the fingerprint draws that theme alone, its row in the
 * list is marked, its chapter opens under the list (`theme-chapter.tsx`) and
 * the papers under the chapter are that theme's. A sub-theme chosen in the
 * chapter is kept here too, since it narrows the same papers. The
 * fingerprint itself is drawn exactly as before.
 *
 * Nothing here is written for the page but what the page says a model wrote
 * (`research-overview.ts`, `theme-writeups.ts`). A paper says "Supports"
 * only where the stored answer for a notice in the person's list cites it by
 * PubMed number (`lib/orbit/people/papers.ts`).
 */
export function PersonResearch({ research, papers, firstName, own, edit }: { /** The person's own page: each paper can be corrected in place. */ edit?: RowEdit; research: Pick<ResearchView, "research" | "fingerprint">; papers: PapersView; firstName: string; /** The page is the person's own: the words that speak to them. `firstName` is then not used. */ own?: PaperWords }) {
  const [theme, setTheme] = useState<number | null>(null);
  const [subject, setSubject] = useState<number | null>(null);
  // Another theme starts with no sub-theme chosen.
  const open = (k: number | null) => (setTheme(k), setSubject(null));
  const toggle = (k: number) => open(theme === k ? null : k);
  const words = useMemo(() => own ?? profilePaperWords(firstName), [own, firstName]);
  const chapterWords = useMemo<ChapterWords>(() => (own ? { led: "you led", list: "your list", person: "you" } : { led: `${firstName} led`, list: `${firstName}’s list`, person: firstName }), [own, firstName]);
  const row = theme != null ? research.research.rows.find((x) => x.k === theme) : undefined;
  const chapter = theme != null ? research.research.chapters.find((c) => c.k === theme) : undefined;
  const chosen = chapter && subject != null && chapter.subjects[subject] ? subject : null;

  // What the list under an open chapter holds: the theme's papers, or one sub-theme's.
  const scope = useMemo<PaperScope | undefined>(() => {
    if (!row || !chapter) return undefined;
    const shown = chapterPapers(chapter, papers.rows, chosen);
    const whyWords: Record<ChapterPapers["why"][number], string> = { behind: `the papers behind the notices in ${chapterWords.list}`, typical: "the papers Atlas marks as typical of this theme", led: `the newest ${chapterWords.led}` };
    const why = shown.why.map((w) => whyWords[w]).join(", then ");
    return {
      theme: row.name,
      total: row.papers,
      subject: chosen != null ? chapter.subjects[chosen]!.name : null,
      rows: chosen == null ? papers.rows.filter((r) => r.themeK === chapter.k) : papers.rows.filter((r) => r.themeK === chapter.k && !r.note && (chapter.tags[r.pmid] ?? []).includes(chosen)),
      first: chosen == null ? shown.first : [],
      firstLine: why ? `${cap(why)}.` : "",
      whole: () => setSubject(null),
    };
  }, [row, chapter, chosen, papers.rows, chapterWords]);

  const overview = research.research.overview;
  const list = (
    <div id="profile-papers" className="scroll-mt-6">
      <Papers themes={research.research.rows} papers={papers} words={words} scope={scope} edit={edit} />
    </div>
  );
  return (
    <div className="flex flex-col gap-[clamp(32px,4.4vw,52px)]">
      {overview ? <Overview overview={overview} name={own ? null : firstName} /> : null}
      <Themes research={research} theme={theme} toggle={toggle} led={chapterWords.led} />
      {/* An open theme's papers are part of its chapter: the chapter's pinned row of themes stays through them. */}
      {row && chapter ? (
        <ThemeChapter row={row} chapter={chapter} rows={research.research.rows} papers={papers} words={chapterWords} subject={chosen} onSubject={setSubject} onTheme={open}>
          {list}
        </ThemeChapter>
      ) : (
        list
      )}
    </div>
  );
}

/** The paragraph over the themes, and one quiet line saying where its words are from. */
function Overview({ overview, name }: { overview: ResearchOverview; /** Null on the person's own page. */ name: string | null }) {
  const whose = name ? "their" : "your";
  const from =
    overview.source === "ai"
      ? `AI-generated summary, based on ${name ? `${name}’s` : "your"} publications.`
      : overview.source === "profile"
        ? `From ${whose} UCSF profile.`
        : overview.source === "publications"
          ? `Written by Atlas from ${whose} accepted papers.`
          : "From Atlas.";
  const wrote = overview.source === "ai" && overview.model ? `Written by ${overview.model}${overview.on ? ` on ${shortDate(overview.on)}, ${overview.on.slice(0, 4)}` : ""}. ${name ?? "You"} ${name ? "has" : "have"} not reviewed it.` : undefined;
  return (
    <section aria-labelledby="profile-overview" data-research-overview={overview.source} className="flex flex-col gap-3">
      <h2 id="profile-overview" className={h2}>
        Research overview
      </h2>
      <p className="max-w-[76ch] font-orbit-serif text-[clamp(17px,1.45vw,20px)] leading-[1.5] tracking-[-0.005em] text-orbit-ink [text-wrap:pretty]">{overview.text}</p>
      <p data-overview-from className={cn(small, "flex items-center gap-2")}>
        {from}
        <HelpMark about="Who wrote this, and when">{wrote}</HelpMark>
      </p>
    </section>
  );
}

function Themes({ research, theme, toggle, led }: { research: Pick<ResearchView, "research" | "fingerprint">; theme: number | null; toggle: (k: number) => void; /** "Maya led", "you led". */ led: string }) {
  const r = research.research;
  const [who, setWho] = useState<0 | 1 | 2>(0);
  const [hover, setHover] = useState<string | null>(null);
  const G = useMemo(() => geo(research.fingerprint), [research.fingerprint]);
  const labels = useMemo(() => fingerprintLabels(G), [G]);
  // The fingerprint has a slice only for a theme in the list.
  const drawn = theme != null && r.rows.some((x) => x.k === theme) ? theme : null;
  const input = useMemo<EngineInput>(() => ({ mode: "print", person: research.fingerprint, theme: drawn, who }), [research.fingerprint, drawn, who]);

  const heading = (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <h2 id="profile-themes" className={h2}>
        Research themes
      </h2>
      {r.count ? (
        <p data-themes-count className="text-[14px] text-orbit-muted">
          {r.count}
        </p>
      ) : null}
    </div>
  );
  if (!r.rows.length)
    return (
      <section aria-labelledby="profile-themes" className="flex flex-col gap-2">
        {heading}
        <p className={cn(body, "max-w-[76ch]")}>{r.sentence}</p>
      </section>
    );

  return (
    <section aria-labelledby="profile-themes" className="flex flex-col gap-5">
      {heading}
      <div className="grid items-start gap-x-12 gap-y-8 min-[901px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col items-center gap-2">
          <div className="relative my-2 aspect-square w-[min(100%,320px)] min-[561px]:my-9 min-[561px]:w-[clamp(220px,calc(100%-200px),380px)]">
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
                className={cn("absolute z-10 hidden max-w-[128px] px-1 py-1 text-[13px] leading-tight transition-colors min-[561px]:block", l.side < 0 ? "text-right" : l.side > 0 ? "text-left" : "text-center", theme === l.k ? "font-semibold text-white" : "text-orbit-muted hover:text-orbit-ink")}
              >
                {l.name}
              </button>
            ))}
          </div>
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
                <span className="font-orbit-mono text-[13px] font-normal text-orbit-muted">{n}</span>
              </button>
            ))}
          </div>
          {/* One line: what the drawing shows, or the year being pointed at. */}
          <p aria-live="polite" data-readout className={cn("min-h-[3em] max-w-[44ch] text-center text-[13px] leading-[1.5]", hover ? "text-orbit-ink" : "text-orbit-muted")}>
            {hover ?? `Rings are years, the oldest at the centre. Brighter dashes are papers ${led}.`}
          </p>
        </div>

        <div className="flex flex-col gap-1">
          {r.years.length ? (
            <p aria-hidden="true" className="hidden items-center gap-4 px-3 font-orbit-mono text-[13px] text-orbit-muted min-[621px]:flex">
              <span className="flex-1" />
              <span className="flex w-[200px] flex-none justify-between">
                <span>{r.years[0]}</span>
                <span>{r.years[r.years.length - 1]}</span>
              </span>
              <span className="w-[60px] flex-none text-right">Papers</span>
              <span className="w-3 flex-none" />
            </p>
          ) : null}
          <ul aria-label="Themes" className="flex flex-col gap-1">
            {r.rows.map((row) => {
              const on = theme === row.k;
              return (
                <li key={row.k} data-theme-row={row.k}>
                  <button type="button" aria-pressed={on} aria-expanded={on} onClick={() => toggle(row.k)} className={cn("flex w-full items-center gap-4 rounded-[10px] px-3 py-3 text-left transition-colors", on ? "bg-orbit-raised" : "hover:bg-white/[0.04]")}>
                    <span className="flex min-w-0 flex-1 items-baseline gap-2.5">
                      <span aria-hidden="true" style={{ background: hexOf(row.rgb) }} className="size-2.5 flex-none translate-y-[-2px] rounded-[2px]" />
                      <span className="flex min-w-0 flex-col gap-1">
                        <span className={cn("font-orbit-serif text-[19px] leading-[1.25] tracking-[-0.012em]", on ? "text-white" : "text-orbit-ink")}>{row.name}</span>
                        {row.line ? <span className="text-[14px] leading-[1.45] text-orbit-muted">{row.line}</span> : null}
                        {row.places ? <span className="text-[14px] leading-[1.45] text-orbit-muted">{row.places}</span> : null}
                      </span>
                    </span>
                    <Bars strip={row.strip} rgb={row.rgb} />
                    <span className="flex w-[60px] flex-none flex-col items-end gap-0.5">
                      <span className="font-orbit-mono text-[15px] text-orbit-ink">
                        {row.papers}
                        <span className="sr-only"> {row.papers === 1 ? "paper" : "papers"},</span>
                      </span>
                      <span className="whitespace-nowrap text-[13px] text-orbit-muted">{row.led ? `${row.led} led` : "none led"}</span>
                    </span>
                    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={cn("hidden flex-none text-orbit-muted transition-transform min-[621px]:block", on ? "rotate-180" : null)}>
                      <path d="M2.5 4.5 6 8l3.5-3.5" />
                    </svg>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** A theme's papers by year as small bars, every theme on the same scale. Drawn for the eye: the counts beside it say the same. */
function Bars({ strip, rgb }: { strip: readonly number[]; rgb: readonly number[] }) {
  const W = 200;
  const H = 28;
  const step = W / Math.max(1, strip.length);
  return (
    <svg aria-hidden="true" data-theme-bars viewBox={`0 0 ${W} ${H}`} className="hidden h-7 w-[200px] flex-none min-[621px]:block">
      <line x1="0" y1={H - 0.5} x2={W} y2={H - 0.5} className="stroke-orbit-rule" />
      {strip.map((c, i) => {
        if (!c) return null;
        const h = Math.max(1.5, c * (H - 3));
        return <rect key={i} x={(i * step + 0.5).toFixed(2)} y={(H - 1 - h).toFixed(2)} width={Math.max(1, step - 1).toFixed(2)} height={h.toFixed(2)} fill={`rgb(${rgb.join(",")})`} opacity="0.9" />;
      })}
    </svg>
  );
}
