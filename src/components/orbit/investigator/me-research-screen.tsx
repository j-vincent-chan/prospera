"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { lazy, Suspense, useMemo, useState } from "react";
import { OwnConnections } from "@/components/orbit/investigator/me-connections";
import { MePhoto } from "@/components/orbit/investigator/me-photo";
import { RecordEditor } from "@/components/orbit/investigator/me-record-edit";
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
import type { MeRecord } from "@/lib/orbit/investigator/me-record";
import type { MeFact, MeResearch } from "@/lib/orbit/investigator/me-research";
import { ME_TABS, type MeTab } from "@/lib/orbit/investigator/me-tabs";
import { investigatorPath, isViewAs } from "@/lib/orbit/links/paths";
import type { PersonPhoto } from "@/lib/orbit/photos";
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

/** The key facts. Each opens the page it was counted from. */
function Facts({ facts, token }: { facts: MeFact[]; token: string }) {
  return (
    <ul aria-label="Key facts" className="grid grid-cols-2 gap-x-6 gap-y-2 min-[701px]:grid-cols-3 min-[1000px]:grid-cols-5">
      {facts.map((f) => (
        <li key={f.id} className="flex">
          <Link href={investigatorPath(token, f.tab)} prefetch={false} data-fact={f.id} className="flex min-h-[44px] w-full flex-col items-start gap-1 border-t border-orbit-rule pb-2 pt-3 text-left hover:bg-orbit-raised">
            <span className={cn(overline, "text-orbit-muted")}>{f.label}</span>
            <span data-gold={f.gold || undefined} className={cn("font-orbit-serif leading-tight", f.big ? "text-[27px]" : "text-[18px]", f.gold ? "text-orbit-gold" : f.big ? "text-orbit-ink" : "text-orbit-text")}>
              {f.value}
            </span>
            {f.sub ? <span className={note}>{f.sub}</span> : null}
            <span className="sr-only">{`Opens ${TAB_WORD.get(f.tab)}.`}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The career line, and "Read it against" an opportunity of their own. */
function Career({ page, record, fix }: { page: MeResearch; record: Rec; /** Where each kind of record is corrected. Null where correcting is not on. */ fix: Array<[string, string]> | null }) {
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
        {fix ? (
          <span data-fix-where>
            If something is wrong, fix it where it is listed:{" "}
            {fix.map(([word, href], i) => (
              <span key={href}>
                {i ? (i === fix.length - 1 ? " or " : ", ") : null}
                <Link href={href} prefetch={false} className="text-orbit-blue underline underline-offset-4">
                  {word}
                </Link>
              </span>
            ))}
            .
          </span>
        ) : (
          <>If something is wrong, tell {page.office}.</>
        )}
      </p>
    </section>
  );
}

/**
 * `record` is true where a person can correct their record here (`record/on.ts`); the line about a wrong record then says where.
 * `editing` is what the open section's records are corrected from: their papers under Research, grants under Grants, studies under Trials. Null on the other sections, and where correcting is not on.
 * `connections` is what the map is drawn from: undefined until the page is asked for with that section open, and null where it could not be read.
 * `photo` is the person's picture beside their name: null where they have none, and the drawing of their themes stands in. On Overview it is theirs to change.
 */
export function MeResearchScreen({ token, page, record = false, tab = "overview", connections, coAuthors, editing = null, photo = null }: { photo?: PersonPhoto | null; editing?: MeRecord | null; token: string; page: MeResearch; record?: boolean; tab?: MeTab; coAuthors?: CoAuthorsView; connections?: PersonConnections | null }) {
  const router = useRouter();
  const after = () => router.refresh();
  const r = page.record;
  const word = TAB_WORD.get(tab) ?? "Overview";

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
          <p className={cn(overline, "text-orbit-blue")}>{word}</p>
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
      <p className={cn(overline, "pt-[clamp(18px,2.4vw,34px)] text-orbit-blue")}>{word}</p>
      {overview ? (
        <header data-header="full" className="flex flex-col gap-x-8 gap-y-4 pb-1 pt-3 min-[701px]:flex-row min-[701px]:items-start">
          <MePhoto token={token} photo={photo} ring={ring} size={88} edit={!isViewAs(token)} className="mt-1" />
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
          <MePhoto token={token} photo={photo} ring={ring} size={44} className="mt-1" />
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="font-orbit-serif text-[clamp(22px,2.6vw,27px)] font-[450] leading-[1.2] text-orbit-ink">{name}</h1>
            {r.who.roleLine ? <p className="text-[14px] text-orbit-muted">{r.who.roleLine}</p> : null}
          </div>
        </header>
      )}

      <div id="me-panel" data-tab={tab} className="mt-4 border-t border-orbit-rule pt-[clamp(20px,3vw,36px)]">
        {tab === "overview" ? (
          <div className={gap}>
            {waiting}
            <Facts facts={r.facts} token={token} />
            <Career page={page} record={r} fix={record ? [["Research", investigatorPath(token, "research")], ["Grants", investigatorPath(token, "grants")], ["Trials", investigatorPath(token, "trials")]] : null} />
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
            <RecordEditor token={token} page={editing} kind="paper">
              {(edit, below) => (
                <div className="flex flex-col gap-6">
                  <Research research={{ research: r.themes, fingerprint: r.fingerprint }} papers={r.papers} firstName="You" own={PAPER_WORDS} edit={edit} />
                  {below}
                </div>
              )}
            </RecordEditor>
          </Suspense>
        ) : null}
        {tab === "grants" ? (
          <RecordEditor token={token} page={editing} kind="grant">
            {(edit, below) => <PersonFunding funding={r.funding} firstName="You" you show="grants" edit={{ awards: edit }} after={{ awards: below }} />}
          </RecordEditor>
        ) : null}
        {tab === "trials" ? (
          <RecordEditor token={token} page={editing} kind="trial">
            {(edit, below) => <PersonFunding funding={r.funding} firstName="You" you show="trials" edit={{ trials: edit }} after={{ trials: below }} />}
          </RecordEditor>
        ) : null}
        {tab === "collaborators" ? <OwnConnections token={token} fingerprint={r.fingerprint} map={connections} coAuthors={coAuthors} papers={r.papers.rows} /> : null}
      </div>
    </div>
  );
}
