"use client";

import { useRouter } from "next/navigation";
import { lazy, Suspense, useMemo } from "react";
import { OwnConnections } from "@/components/orbit/investigator/me-connections";
import { MeOverviewScreen, type OverviewStart } from "@/components/orbit/investigator/me-overview";
import { MePhoto } from "@/components/orbit/investigator/me-photo";
import { RecordEditor } from "@/components/orbit/investigator/me-record-edit";
import { BriefCadence } from "@/components/orbit/investigator/brief-cadence";
import { DirectionsPart, LearnedPart } from "@/components/orbit/investigator/research-parts";
import { WaitingPapers } from "@/components/orbit/investigator/waiting-papers";
import { overline } from "@/components/orbit/opportunity/styles";
import type { PaperWords } from "@/components/orbit/people/paper-list";
import { PersonFunding } from "@/components/orbit/people/person-funding";
import { body, h2 as title } from "@/components/orbit/people/profile-parts";
import { glyph } from "@/lib/orbit/atlas/geometry";
import type { CoAuthorsView } from "@/lib/orbit/coauthors/model";
import type { PersonConnections } from "@/lib/orbit/connections/load";
import type { MeRecord } from "@/lib/orbit/investigator/me-record";
import { awardAnchor } from "@/lib/orbit/investigator/me-overview";
import type { MeResearch } from "@/lib/orbit/investigator/me-research";
import { ME_TABS, TRIALS_ANCHOR, type MeTab } from "@/lib/orbit/investigator/me-tabs";
import { isViewAs } from "@/lib/orbit/links/paths";
import type { PersonPhoto } from "@/lib/orbit/photos";
import { cn } from "@/lib/utils/cn";

/**
 * My research in the Investigator view: the person's own record, laid out
 * as the office's profile of them is (owner's request, 2026-12-30). Four
 * sections: Overview, Research (papers and clinical trials), Funding, and Collaborators. The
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

const PAPER_WORDS: PaperWords = { first: "Behind your opportunities", led: "Papers you led", part: "Your part", supports: "Helped find" };
const TAB_WORD = new Map<MeTab, string>(ME_TABS);
const gap = "flex flex-col gap-[clamp(28px,3.6vw,44px)]";
const NO_START: OverviewStart = { against: null, rec: null };

/**
 * `record` is true where a person can correct their record here (`record/on.ts`); the line about a wrong record then says where.
 * `editing` is what the open section's records are corrected from: their papers and studies under Research, grants under Funding. Null on the other sections, and where correcting is not on.
 * `connections` is what the map is drawn from: undefined until the page is asked for with that section open, and null where it could not be read.
 * `photo` is the person's picture beside their name: null where they have none, and the drawing of their themes stands in. On Overview it is theirs to change.
 * Overview with a record is a screen of its own (`me-overview.tsx`).
 */
export function MeResearchScreen({ token, page, record = false, tab = "overview", connections, coAuthors, editing = null, photo = null, start = NO_START }: { /** On Overview: the opportunity and the record the address names. */ start?: OverviewStart; photo?: PersonPhoto | null; editing?: MeRecord | null; token: string; page: MeResearch; record?: boolean; tab?: MeTab; coAuthors?: CoAuthorsView; connections?: PersonConnections | null }) {
  const router = useRouter();
  const after = () => router.refresh();
  const r = page.record;
  const word = TAB_WORD.get(tab) ?? "Overview";

  const studies = r?.funding.trials.rows?.length ?? 0;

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

  if (tab === "overview") return <MeOverviewScreen token={token} page={page} record={r} fix={record} photo={photo} ring={ring} start={start} />;
  const name = (
    <>
      {page.name}
      {r.who.degrees ? <small className="pl-3 text-[0.5em] font-normal tracking-normal text-orbit-muted">{r.who.degrees}</small> : null}
    </>
  );
  return (
    <div className="flex flex-col" data-record="ready">
      <p className={cn(overline, "pt-[clamp(18px,2.4vw,34px)] text-orbit-blue")}>{word}</p>
      {/* The circle is taller than the name's line and centred on it, so the header leaves it room above. */}
      <header data-header="compact" className="flex items-start gap-4 pb-1 pt-5">
        <MePhoto token={token} photo={photo} ring={ring} size={56} beside="text-[clamp(26px,3vw,31px)] leading-[1.2]" />
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="font-orbit-serif text-[clamp(26px,3vw,31px)] font-[450] leading-[1.2] text-orbit-ink">{name}</h1>
          {r.who.roleLine ? <p className="text-[16px] leading-[1.4] text-orbit-muted">{r.who.roleLine}</p> : null}
        </div>
      </header>

      <div id="me-panel" data-tab={tab} className="mt-4 border-t border-orbit-rule pt-[clamp(20px,3vw,36px)]">
        {tab === "research" ? (
          <div className="flex flex-col gap-[clamp(40px,5vw,64px)]">
            {/* The papers can run long, so someone with a study is shown the way past them. */}
            {studies ? (
              <p data-jump className="-mt-3 mb-[-28px] text-[15px]">
                <a href={`#${TRIALS_ANCHOR}`} className="inline-flex min-h-[44px] items-center text-orbit-ink underline decoration-orbit-muted underline-offset-4 hover:decoration-orbit-ink">
                  {studies === 1 ? "Your clinical trial is below your papers" : `Your ${studies} clinical trials are below your papers`}&nbsp;<span aria-hidden="true">↓</span>
                </a>
              </p>
            ) : null}
            <Suspense
              fallback={
                <p role="status" className={body}>
                  Drawing your themes…
                </p>
              }
            >
              <RecordEditor token={token} page={editing} kind="paper" steps={false}>
                {(edit, below) => (
                  <div className="flex flex-col gap-6">
                    <Research research={{ research: r.themes, fingerprint: r.fingerprint }} papers={r.papers} firstName="You" own={PAPER_WORDS} edit={edit} />
                    {below}
                  </div>
                )}
              </RecordEditor>
            </Suspense>
            {/* On the same page since 2027-01-01 (owner's request): few people have a study. The one account of what a change does ends the page. */}
            <RecordEditor token={token} page={editing} kind="trial">
              {(edit, below) => <PersonFunding funding={r.funding} firstName="You" you show="trials" edit={{ trials: edit }} after={{ trials: below }} />}
            </RecordEditor>
          </div>
        ) : null}
        {tab === "grants" ? (
          <RecordEditor token={token} page={editing} kind="grant">
            {(edit, below) => <PersonFunding funding={r.funding} firstName="You" you show="grants" edit={{ awards: edit }} after={{ awards: below }} anchor={awardAnchor} />}
          </RecordEditor>
        ) : null}
        {tab === "collaborators" ? <OwnConnections token={token} fingerprint={r.fingerprint} map={connections} coAuthors={coAuthors} papers={r.papers.rows} /> : null}
      </div>
    </div>
  );
}
