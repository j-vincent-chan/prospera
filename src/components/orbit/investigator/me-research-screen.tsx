"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { lazy, Suspense, useMemo, useState } from "react";
import { BriefCadence } from "@/components/orbit/investigator/brief-cadence";
import { DirectionsPart, LearnedPart } from "@/components/orbit/investigator/research-parts";
import { WaitingPapers } from "@/components/orbit/investigator/waiting-papers";
import { overline, quiet } from "@/components/orbit/opportunity/styles";
import { CareerDrawing, CareerList, type CareerWords } from "@/components/orbit/people/career-drawing";
import { Papers, type PaperWords } from "@/components/orbit/people/paper-list";
import { SupportsLine } from "@/components/orbit/people/profile-parts";
import type { MeResearch, MeTheme } from "@/lib/orbit/investigator/me-research";
import { investigatorPath, isViewAs } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";

/**
 * My research in the Investigator view (investigator plan, step 6): the
 * person's career on one line, their themes and their papers, read against
 * their own opportunities, then where they say they are headed.
 *
 * The server decides every count and word about the record
 * (`buildMeResearch`). The drawing and the list of papers are the ones the
 * office's profile shows, with words that speak to the person. Choosing an
 * opportunity or a theme writes nothing and leaves nothing.
 */
const MeRing = lazy(() => import("@/components/orbit/investigator/me-ring").then((m) => ({ default: m.MeRing })));

const title = "font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink";
const note = "text-[14px] leading-[1.5] text-orbit-muted";
const WORDS: CareerWords = { led: "You led it.", cited: "It connected you with the chosen opportunity.", gold: "A grant of your own that ends within a year" };
const PAPER_WORDS: PaperWords = { first: "Behind your opportunities", led: "Papers you led", part: "Your part", supports: "Helped find", noneFirst: (theme) => `None of the papers behind your opportunities is in ${theme}.` };
const rgb = (t: MeTheme): string => `rgb(${t.rgb.join(",")})`;

function ThemeCard({ theme, years, on, onToggle }: { theme: MeTheme; years: [number, number] | null; on: boolean; onToggle: () => void }) {
  const max = Math.max(1, ...theme.bars);
  return (
    <li data-theme={theme.k} className={cn("flex flex-col rounded-[10px] border px-[18px] pb-3 pt-4", on ? "border-orbit-ink bg-orbit-raised" : "border-orbit-line")}>
      <button type="button" aria-pressed={on} onClick={onToggle} className="group block w-full text-left">
        <span className="flex items-baseline justify-between gap-3">
          <span className="break-words text-[16px] font-semibold leading-snug text-orbit-ink group-hover:underline group-hover:underline-offset-4">{theme.name}</span>
          <span className="font-orbit-mono text-[13px] text-orbit-muted">
            {theme.papers}
            <span className="sr-only"> {theme.papers === 1 ? "paper" : "papers"}</span>
          </span>
        </span>
        <span aria-hidden="true" className="mb-1 mt-3.5 flex h-[42px] items-end gap-[2px] border-b border-orbit-rule">
          {theme.bars.map((v, i) => (
            <span key={i} className="min-w-0 flex-1 rounded-t-[1px]" style={{ height: v ? `max(3px, ${((v / max) * 100).toFixed(1)}%)` : 0, background: rgb(theme) }} />
          ))}
        </span>
        {years ? (
          <span aria-hidden="true" className="flex justify-between font-orbit-mono text-[12px] text-orbit-muted">
            <span>{years[0]}</span>
            <span>{years[1]}</span>
          </span>
        ) : null}
        <span className="mt-2 block text-[13.5px] text-orbit-text">{theme.line}</span>
      </button>
      <div className="mt-2.5 border-t border-orbit-rule pt-2.5">
        {theme.open.length ? <SupportsLine row={{ supports: theme.open, supportsMore: theme.more }} lead="Helped find" /> : <span className="text-[13px] text-orbit-muted">Nothing on your page rests on these papers.</span>}
      </div>
    </li>
  );
}

function Record({ page, record, recordHref }: { page: MeResearch; record: NonNullable<MeResearch["record"]>; recordHref: string | null }) {
  const { career, papers, themes, against, years } = record;
  const [look, setLook] = useState<"line" | "ring">("line");
  const [notice, setNotice] = useState<string | null>(null);
  const [theme, setTheme] = useState<number | null>(null);
  const chosen = against.find((a) => a.id === notice) ?? null;
  const lit = useMemo(() => (chosen ? new Set(career.lit[chosen.id] ?? []) : null), [chosen, career.lit]);
  const supports = useMemo(() => new Map(papers.rows.filter((p) => p.supports.length).map((p) => [`p:${p.pmid}`, p] as [string, typeof p])), [papers.rows]);
  const drawing = career.mode === "drawing" && career.axis != null;
  const named = theme != null ? papers.themes.find((t) => t.k === theme) : null;

  // The two ways to pick records out are one choice: the drawing shows one at a time.
  const pickNotice = (id: string | null) => {
    setNotice(id);
    if (id) setTheme(null);
  };
  const pickTheme = (k: number | null) => {
    setTheme(k);
    if (k != null) setNotice(null);
  };

  return (
    <>
      <section aria-labelledby="me-career" data-career={career.mode} data-lit={chosen?.id} className="flex flex-col gap-4 border-t border-orbit-rule pt-5">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <h2 id="me-career" className={title}>
            {career.heading}
          </h2>
          {drawing && themes.length ? (
            <div role="group" aria-label="Drawing" className="inline-flex rounded-[8px] border border-orbit-line p-[3px]">
              {(["line", "ring"] as const).map((l) => (
                <button key={l} type="button" aria-pressed={look === l} onClick={() => setLook(l)} className={cn("min-h-[38px] rounded-[5px] px-3.5 text-[14px]", look === l ? "bg-orbit-raised font-semibold text-orbit-ink" : "text-orbit-text hover:text-orbit-ink")}>
                  {l === "line" ? "Line" : "Ring"}
                </button>
              ))}
            </div>
          ) : null}
          {against.length && look === "line" ? (
            <label className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-orbit-text min-[901px]:ml-auto min-[901px]:w-auto">
              Read it against
              <select data-against value={chosen?.id ?? ""} onChange={(e) => pickNotice(e.target.value || null)} className="min-h-[44px] w-full min-w-0 cursor-pointer rounded-[7px] border border-orbit-line bg-orbit-ground px-3 py-2 text-[15px] font-medium text-orbit-ink min-[901px]:w-[340px]">
                <option value="">Everything</option>
                {against.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>

        {look === "line" ? (
          <>
            <div className="flex min-h-[44px] flex-wrap items-center gap-x-5">
              <p role="status" data-against-said className="text-[15px] text-orbit-text">
                {chosen ? chosen.said : named ? `Only the papers on ${named.name} stand out.` : career.sentence}
              </p>
              {chosen ? (
                <Link href={chosen.href} prefetch={false} className={quiet}>
                  Open this opportunity<span className="sr-only">: {chosen.title}</span>
                </Link>
              ) : null}
            </div>
            {drawing ? (
              <CareerDrawing
                career={career}
                papers={papers}
                lit={lit}
                theme={theme}
                said={null}
                words={WORDS}
                about={(key) => {
                  const p = supports.get(key);
                  return p ? <SupportsLine row={p} lead="Helped find" /> : null;
                }}
              />
            ) : null}
          </>
        ) : (
          <Suspense
            fallback={
              <p role="status" className={note}>
                Drawing the ring…
              </p>
            }
          >
            <MeRing ring={record.ring} papers={papers} theme={theme} onTheme={(k) => pickTheme(k === theme ? null : k)} />
          </Suspense>
        )}

        {career.notes.map((n) => (
          <p key={n} data-career-note className={note}>
            {n}
          </p>
        ))}
        {drawing ? (
          <details data-career-list className="border-y border-orbit-rule">
            <summary className="flex min-h-[48px] cursor-pointer list-none items-center gap-2 text-[15px] font-semibold text-orbit-ink marker:hidden [&::-webkit-details-marker]:hidden">Read the same record as a list</summary>
            <CareerList list={career.list} alone={false} />
          </details>
        ) : career.list.items.length ? (
          <CareerList list={career.list} alone rest="in the list below" />
        ) : null}
        <p className={note}>
          Papers are counted only where it has been checked that they are yours. {page.office} sees the same record.{page.asOf ? ` It was last updated ${page.asOf}.` : ""}{" "}
          {recordHref ? (
            <>
              If something is wrong,{" "}
              <Link href={recordHref} prefetch={false} className="text-orbit-blue underline underline-offset-4">
                fix it in My record
              </Link>
              .
            </>
          ) : (
            <>If something is wrong, tell {page.office}.</>
          )}
        </p>
      </section>

      {themes.length ? (
        <section aria-labelledby="me-themes" className="flex flex-col pt-12">
          <h2 id="me-themes" className={title}>
            Your themes, and what each helped find
          </h2>
          <p className={cn(note, "pb-4 pt-1")}>{drawing ? "Select a theme to pick out its papers above, and to list only those below." : "Select a theme to list only its papers below."}</p>
          <ul className="grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr))]">
            {themes.map((t) => (
              <ThemeCard key={t.k} theme={t} years={years} on={theme === t.k} onToggle={() => pickTheme(theme === t.k ? null : t.k)} />
            ))}
          </ul>
        </section>
      ) : null}

      {papers.rows.length ? (
        <div className="pt-12">
          <Papers themes={themes} papers={papers} words={PAPER_WORDS} theme={theme} setTheme={pickTheme} headClass={title} />
        </div>
      ) : null}
    </>
  );
}

/** `record` is true where "My record" is a page here (`record/on.ts`); the line about a wrong record then links to it. */
export function MeResearchScreen({ token, page, record = false }: { token: string; page: MeResearch; record?: boolean }) {
  const router = useRouter();
  const after = () => router.refresh();
  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-2.5 pb-7 pt-[clamp(18px,2.4vw,34px)]">
        <p className={cn(overline, "text-orbit-blue")}>My research</p>
        <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">What Prospera knows about you.</h1>
        <p className="max-w-[900px] text-orbit-lead text-orbit-text">{page.lead}</p>
      </header>

      <WaitingPapers token={token} list={page.own.waiting} office={page.office} fromAtlas={page.record != null} className="border-t border-orbit-rule pb-12 pt-5" title={title} />

      {page.record ? <Record page={page} record={page.record} recordHref={record ? investigatorPath(token, "record") : null} /> : (
        <div className="border-t border-orbit-rule pt-5">
          <p className="max-w-[760px] text-[15px] text-orbit-text">{page.none}</p>
        </div>
      )}

      <div className="grid gap-x-14 gap-y-12 pt-14 min-[1001px]:grid-cols-2">
        <DirectionsPart token={token} page={page.own} after={after} className="min-w-0" title={title} />
        <div className="flex min-w-0 flex-col gap-12">
          {/* Learned from private answers, so it is left out where someone else is looking. */}
          {isViewAs(token) ? null : <LearnedPart token={token} page={page.own} after={after} className="min-w-0" title={title} />}
          <BriefCadence token={token} cadence={page.own.cadence} office={page.own.office} title={title} />
        </div>
      </div>
    </div>
  );
}
