"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { OwnConnections } from "@/components/orbit/investigator/me-connections";
import { BriefCadence } from "@/components/orbit/investigator/brief-cadence";
import { DirectionsPart, LearnedPart } from "@/components/orbit/investigator/research-parts";
import { WaitingPapers } from "@/components/orbit/investigator/waiting-papers";
import { overline, quiet } from "@/components/orbit/opportunity/styles";
import { CareerDrawing, CareerList, type CareerWords } from "@/components/orbit/people/career-drawing";
import type { PaperWords } from "@/components/orbit/people/paper-list";
import { PersonFunding } from "@/components/orbit/people/person-funding";
import { body, h2 as title, small as note, SupportsLine } from "@/components/orbit/people/profile-parts";
import { PersonBackground, PersonDirection } from "@/components/orbit/people/profile-sections";
import { glyph } from "@/lib/orbit/atlas/geometry";
import type { CoAuthorsView } from "@/lib/orbit/coauthors/model";
import type { PersonConnections } from "@/lib/orbit/connections/load";
import type { MeFact, MeResearch } from "@/lib/orbit/investigator/me-research";
import { ME_TAB_PARAM, ME_TABS, type MeTab } from "@/lib/orbit/investigator/me-tabs";
import { investigatorPath, isViewAs } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";

/**
 * My research in the Investigator view: the person's own record, laid out
 * as the office's profile of them is (owner's request, 2026-12-30). Four
 * sections: Overview, Research, Funding and trials, and Connections. The
 * profile's fifth, Opportunities, is their own Opportunities page.
 *
 * The server decides every count and word about the record
 * (`buildMeResearch`). The drawings, the lists and the tables are the ones
 * the office's profile shows, with words that speak to the person. What that
 * profile says to the office alone is not here: its reading of the person,
 * what to ask them, and who else is in range for the same opportunities.
 *
 * Choosing a section, an opportunity or a theme writes nothing and leaves
 * nothing. The Connections map is read only when its section is opened.
 */
const Research = lazy(() => import("@/components/orbit/people/person-research").then((m) => ({ default: m.PersonResearch })));

const WORDS: CareerWords = { led: "You led it.", cited: "It connected you with the chosen opportunity.", gold: "A grant of your own that ends within a year" };
const PAPER_WORDS: PaperWords = { first: "Behind your opportunities", led: "Papers you led", part: "Your part", supports: "Helped find", noneFirst: (theme) => `None of the papers behind your opportunities is in ${theme}.` };
const TAB_WORD = new Map<MeTab, string>(ME_TABS);
const gap = "flex flex-col gap-[clamp(28px,3.6vw,44px)]";

type Rec = NonNullable<MeResearch["record"]>;

/** The key facts. Each opens the section it was counted from. */
function Facts({ facts, go }: { facts: MeFact[]; go: (tab: MeTab) => void }) {
  return (
    <ul aria-label="Key facts" className="grid grid-cols-2 gap-x-6 gap-y-2 min-[701px]:grid-cols-3 min-[1000px]:grid-cols-5">
      {facts.map((f) => (
        <li key={f.id} className="flex">
          <button type="button" data-fact={f.id} onClick={() => go(f.tab)} className="flex min-h-[44px] w-full flex-col items-start gap-1 border-t border-orbit-rule pb-2 pt-3 text-left hover:bg-orbit-raised">
            <span className={cn(overline, "text-orbit-muted")}>{f.label}</span>
            <span data-gold={f.gold || undefined} className={cn("font-orbit-serif leading-tight", f.big ? "text-[27px]" : "text-[18px]", f.gold ? "text-orbit-gold" : f.big ? "text-orbit-ink" : "text-orbit-text")}>
              {f.value}
            </span>
            {f.sub ? <span className={note}>{f.sub}</span> : null}
            <span className="sr-only">{`Opens ${TAB_WORD.get(f.tab)}.`}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The career line, and "Read it against" an opportunity of their own. */
function Career({ page, record, recordHref }: { page: MeResearch; record: Rec; recordHref: string | null }) {
  const { career, papers, against } = record;
  const [notice, setNotice] = useState<string | null>(null);
  const chosen = against.find((a) => a.id === notice) ?? null;
  const lit = useMemo(() => (chosen ? new Set(career.lit[chosen.id] ?? []) : null), [chosen, career.lit]);
  const supports = useMemo(() => new Map(papers.rows.filter((p) => p.supports.length).map((p) => [`p:${p.pmid}`, p] as [string, typeof p])), [papers.rows]);
  const drawing = career.mode === "drawing" && career.axis != null;

  return (
    <section aria-labelledby="me-career" data-career={career.mode} data-lit={chosen?.id} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <h2 id="me-career" className={title}>
          {career.heading}
        </h2>
        {against.length ? (
          <label className="flex w-[min(100%,380px)] flex-none flex-col gap-1 text-[14px] text-orbit-muted">
            <span>Read it against</span>
            <select data-against value={chosen?.id ?? ""} onChange={(e) => setNotice(e.target.value || null)} className="min-h-[44px] w-full min-w-0 cursor-pointer rounded-[7px] border border-orbit-line bg-orbit-ground px-3 py-2 text-[15px] font-medium text-orbit-ink">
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

      <div className="flex min-h-[44px] flex-wrap items-center gap-x-5">
        <p role="status" data-against-said className={cn(body, "max-w-[80ch]")}>
          {chosen ? chosen.said : career.sentence}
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
          said={null}
          words={WORDS}
          about={(key) => {
            const p = supports.get(key);
            return p ? <SupportsLine row={p} lead="Helped find" /> : null;
          }}
        />
      ) : null}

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
        <CareerList list={career.list} alone rest="under Research" />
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
  );
}

/**
 * `record` is true where "My record" is a page here (`record/on.ts`); the line about a wrong record then links to it.
 * `connections` is what the map is drawn from: undefined until the page is asked for with that section open, and null where it could not be read.
 */
export function MeResearchScreen({ token, page, record = false, tab: first = "overview", connections, coAuthors }: { token: string; page: MeResearch; record?: boolean; tab?: MeTab; coAuthors?: CoAuthorsView; connections?: PersonConnections | null }) {
  const router = useRouter();
  const after = () => router.refresh();
  const [tab, setTab] = useState<MeTab>(first);
  const tabs = useRef(new Map<MeTab, HTMLButtonElement>());
  const r = page.record;

  // The map is read by the server, and only once its section is opened: the page is asked for again with the section named.
  const wantsMap = tab === "connections" && r != null && connections === undefined;
  useEffect(() => {
    if (!wantsMap) return;
    const url = new URL(window.location.href);
    url.searchParams.set(ME_TAB_PARAM, "connections");
    router.replace(`${url.pathname}${url.search}`, { scroll: false });
  }, [wantsMap, router]);

  const go = (next: MeTab) => {
    setTab(next);
    const url = new URL(window.location.href);
    if (next === "overview") url.searchParams.delete(ME_TAB_PARAM);
    else url.searchParams.set(ME_TAB_PARAM, next);
    window.history.replaceState(null, "", url);
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const at = ME_TABS.findIndex(([id]) => id === tab);
    const to = e.key === "ArrowRight" ? at + 1 : e.key === "ArrowLeft" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? ME_TABS.length - 1 : null;
    if (to == null) return;
    e.preventDefault();
    const next = ME_TABS[(to + ME_TABS.length) % ME_TABS.length]![0];
    go(next);
    tabs.current.get(next)?.focus();
  };

  const ring = useMemo(() => (r ? glyph(r.fingerprint) : null), [r]);
  const own = (
    <div className="grid gap-x-14 gap-y-12 min-[1001px]:grid-cols-2">
      <DirectionsPart token={token} page={page.own} after={after} className="min-w-0" title={title} />
      <div className="flex min-w-0 flex-col gap-12">
        {/* Learned from private answers, so it is left out where someone else is looking. */}
        {isViewAs(token) ? null : <LearnedPart token={token} page={page.own} after={after} className="min-w-0" title={title} />}
        <BriefCadence token={token} cadence={page.own.cadence} office={page.own.office} title={title} />
      </div>
    </div>
  );
  const waiting = <WaitingPapers token={token} list={page.own.waiting} office={page.office} fromAtlas={r != null} className="" title={title} />;

  if (!r)
    return (
      <div className="flex flex-col" data-record="none">
        <header className="flex flex-col gap-2.5 pb-7 pt-[clamp(18px,2.4vw,34px)]">
          <p className={cn(overline, "text-orbit-blue")}>My research</p>
          <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">What Prospera knows about you.</h1>
          <p className="max-w-[900px] text-orbit-lead text-orbit-text">{page.lead}</p>
        </header>
        <div className={gap}>
          {waiting}
          <p className="max-w-[760px] border-t border-orbit-rule pt-5 text-[15px] text-orbit-text">{page.none}</p>
          {own}
        </div>
      </div>
    );

  const overview = tab === "overview";
  const name = (
    <>
      {page.name}
      {r.who.degrees ? <small className="pl-3 text-[0.5em] font-normal tracking-normal text-orbit-muted">{r.who.degrees}</small> : null}
    </>
  );
  return (
    <div className="flex flex-col" data-record="ready">
      <p className={cn(overline, "pt-[clamp(18px,2.4vw,34px)] text-orbit-blue")}>My research</p>
      {overview ? (
        <header data-header="full" className="flex flex-col gap-x-8 gap-y-4 pb-1 pt-3 min-[701px]:flex-row min-[701px]:items-start">
          <span aria-hidden="true" data-glyph className="mt-1 h-[88px] w-[88px] flex-none rounded-full" style={{ background: ring ?? undefined }} />
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">{name}</h1>
            {r.who.roleLine || r.who.profileUrl ? (
              <p className="text-[15px] text-orbit-text">
                {r.who.roleLine}
                {r.who.roleLine && r.who.profileUrl ? " · " : null}
                {r.who.profileUrl ? (
                  <a href={r.who.profileUrl} target="_blank" rel="noopener noreferrer" className="text-orbit-blue hover:underline hover:underline-offset-4">
                    UCSF profile
                  </a>
                ) : null}
              </p>
            ) : null}
            {r.who.brief ? (
              <div data-brief className="flex flex-col gap-1">
                <p className="max-w-[76ch] font-orbit-serif text-orbit-lead text-orbit-text">{r.who.brief.text}</p>
                <p className={note}>{r.who.brief.from}</p>
              </div>
            ) : null}
            <p className={cn(body, "max-w-[76ch]")}>What Prospera knows about you: {page.lead.charAt(0).toLowerCase() + page.lead.slice(1)}</p>
          </div>
        </header>
      ) : (
        <header data-header="compact" className="flex items-start gap-4 pb-1 pt-3">
          <span aria-hidden="true" data-glyph className="mt-1 h-11 w-11 flex-none rounded-full" style={{ background: ring ?? undefined }} />
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="font-orbit-serif text-[clamp(22px,2.6vw,27px)] font-[450] leading-[1.2] text-orbit-ink">{name}</h1>
            {r.who.roleLine ? <p className="text-[14px] text-orbit-muted">{r.who.roleLine}</p> : null}
          </div>
        </header>
      )}

      {/* The tabs wrap onto a second line on a narrow screen: none is hidden, and none is scrolled out of sight. */}
      <div role="tablist" aria-label="My research sections" className="mt-4 flex flex-wrap gap-x-7 border-b border-orbit-rule">
        {ME_TABS.map(([id, word]) => (
          <button
            key={id}
            ref={(el) => {
              if (el) tabs.current.set(id, el);
              else tabs.current.delete(id);
            }}
            type="button"
            role="tab"
            id={`me-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="me-panel"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => go(id)}
            onKeyDown={onKey}
            className={cn("-mb-px inline-flex min-h-[44px] flex-none items-center border-b-2 text-[16px]", tab === id ? "border-orbit-blue font-semibold text-white" : "border-transparent text-orbit-muted hover:text-orbit-ink")}
          >
            {word}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="me-panel" aria-labelledby={`me-tab-${tab}`} data-tab={tab} className="pt-[clamp(20px,3vw,36px)]">
        {tab === "overview" ? (
          <div className={gap}>
            {waiting}
            <Facts facts={r.facts} go={go} />
            <Career page={page} record={r} recordHref={record ? investigatorPath(token, "record") : null} />
            {r.direction ? <PersonDirection direction={r.direction} /> : null}
            <PersonBackground research={{ summary: r.background }} />
            <div className="border-t border-orbit-rule pt-[clamp(24px,3.4vw,40px)]">{own}</div>
          </div>
        ) : null}
        {tab === "research" ? (
          <Suspense
            fallback={
              <p role="status" className={body}>
                Drawing your themes…
              </p>
            }
          >
            <Research research={{ research: r.themes, fingerprint: r.fingerprint }} papers={r.papers} firstName="You" own={PAPER_WORDS} />
          </Suspense>
        ) : null}
        {tab === "funding" ? <PersonFunding funding={r.funding} firstName="You" you /> : null}
        {tab === "connections" ? <OwnConnections token={token} fingerprint={r.fingerprint} map={connections} coAuthors={coAuthors} papers={r.papers.rows} /> : null}
      </div>
    </div>
  );
}
