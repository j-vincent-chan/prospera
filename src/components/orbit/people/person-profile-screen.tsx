"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { loadPersonConnectionsAction } from "@/app/actions/orbit-connections-actions";
import { button, overline, primary, quiet } from "@/components/orbit/opportunity/styles";
import { Connections } from "@/components/orbit/people/person-atlas-screen";
import { PersonCareer } from "@/components/orbit/people/person-career";
import { PersonBackground, PersonDirection } from "@/components/orbit/people/profile-sections";
import { CorrectionsNote, FUNDING_KINDS, PAPER_KIND, PersonCorrections } from "@/components/orbit/people/person-corrections";
import { PersonFunding } from "@/components/orbit/people/person-funding";
import { PersonPhotoControl } from "@/components/orbit/people/person-photo";
import type { LeftOut, MadeView, RaiseView } from "@/lib/orbit/people/raise";
import { PersonAlso } from "@/components/orbit/people/person-also";
import { PersonRaise } from "@/components/orbit/people/person-raise";
import { PersonResearch } from "@/components/orbit/people/person-research";
import { PersonScreen } from "@/components/orbit/people/person-screen";
import { WriteComposer, type WriteRequest } from "@/components/orbit/write/composer";
import { glyph, PLAIN_GLYPH, type FingerprintPerson } from "@/lib/orbit/atlas/geometry";
import type { PersonConnections } from "@/lib/orbit/connections/load";
import type { CareerView } from "@/lib/orbit/people/career";
import type { DirectionView } from "@/lib/orbit/people/direction";
import type { FundingView } from "@/lib/orbit/people/funding";
import { ORBIT_LABELS, ORBIT_ROOT, withCommunity } from "@/lib/orbit/paths";
import type { PersonPage } from "@/lib/orbit/people/model";
import type { PapersView } from "@/lib/orbit/people/papers";
import { PROFILE_TABS, profileTabParam, tabAfterKey, type KeyFact, type ProfileTab, type ProfileView } from "@/lib/orbit/people/profile";
import type { ResearchView } from "@/lib/orbit/people/research";
import type { Applied } from "@/lib/orbit/record/rules";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

const small = "text-[13px] leading-[1.5] text-orbit-muted";
const TAB_WORD = new Map<ProfileTab, string>(PROFILE_TABS);

/** A part of a section that an older address, or a link on the page, leads straight to. */
export type ProfileAnchor = "papers" | "trials";

/**
 * "Prospera's reading" (profile spec, section 3): what matters most about
 * this person now, what they bring, and what to ask first. Every line was
 * worked out from stored records by a rule in `lib/orbit/people/profile.ts`,
 * or is stored text shown as it is. Nothing is written here.
 */
function ReadingPanel({ reading }: { reading: ProfileView["reading"] }) {
  const parts: Array<[label: string, text: string | null, id: string]> = [
    ["Why now", reading.why, "why"],
    [reading.bringsLabel, reading.brings, "brings"],
    ["Ask first", reading.ask, "ask"],
  ];
  return (
    <section aria-labelledby="profile-reading" data-reading={reading.rule} className="flex flex-col gap-5 rounded-[12px] bg-orbit-raised px-[clamp(18px,3vw,32px)] py-[clamp(18px,2.6vw,28px)]">
      <div className="flex flex-col gap-2">
        <p className={cn(overline, "text-orbit-muted")}>Prospera’s reading</p>
        <h2 id="profile-reading" className="text-balance font-orbit-serif text-[clamp(24px,3.2vw,32px)] font-[450] leading-[1.2] tracking-[-0.014em] text-orbit-ink">
          {reading.headline}
        </h2>
      </div>
      <dl className="grid gap-x-10 gap-y-5 min-[901px]:grid-cols-3">
        {parts.map(([label, text, id]) =>
          text ? (
            <div key={id} data-reading-part={id} className="flex flex-col gap-1.5">
              <dt className={cn(overline, "text-orbit-muted")}>{label}</dt>
              <dd className="max-w-[60ch] text-[16px] leading-[1.55] text-orbit-text">{text}</dd>
            </div>
          ) : null,
        )}
      </dl>
    </section>
  );
}

/** The key facts (profile spec, section 4). Each opens the section it was counted from. */
function KeyFacts({ facts, go }: { facts: KeyFact[]; go: (tab: ProfileTab) => void }) {
  return (
    <ul aria-label="Key facts" className="grid grid-cols-2 gap-x-6 gap-y-2 min-[701px]:grid-cols-3 min-[1000px]:grid-cols-5">
      {facts.map((f) => (
        <li key={f.id} className="flex">
          <button type="button" data-fact={f.id} onClick={() => go(f.tab)} className="flex min-h-[44px] w-full flex-col items-start gap-1 border-t border-orbit-rule pb-2 pt-3 text-left hover:bg-orbit-raised">
            <span className={cn(overline, "text-orbit-muted")}>{f.label}</span>
            <span data-gold={f.gold || undefined} className={cn("font-orbit-serif leading-tight", f.big ? "text-[27px]" : "text-[18px]", f.gold ? "text-orbit-gold" : f.big ? "text-orbit-ink" : "text-orbit-text")}>
              {f.value}
            </span>
            {f.sub ? <span className={small}>{f.sub}</span> : null}
            <span className="sr-only">{`Opens ${TAB_WORD.get(f.tab)}.`}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * One person's profile, redesigned (profile plan, step 1): a header, five
 * sections, and on Overview "Prospera's reading" and the key facts.
 *
 * Step 1 is the frame. What each section holds is today's content, moved
 * here as it is: later steps restyle it. The person's opportunities, history,
 * notes and call log are the same component the older page shows, with the
 * same server actions behind it, so a decision made here is the one every
 * other screen reads.
 *
 * A person with no research record gets the same frame. Their opportunities
 * and history are intact, and the sections Atlas would fill say why they are
 * empty.
 */
export function PersonProfileScreen({
  page,
  research,
  profile,
  tab: first,
  anchor: firstAnchor = null,
  community,
  connections,
  mapFingerprint,
  raise,
  made = null,
  leftOut = [],
  leftOutMore = 0,
  papers,
  funding,
  career = null,
  direction = null,
  notice: firstNotice = null,
  corrected = [],
  children,
}: {
  /** What the person changed on their own record page and Atlas has not taken in yet. Each is already laid over `research`. */
  corrected?: readonly Applied[];
  page: PersonPage;
  /** Null: no research record, and `profile.noRecord` says why. Its themes are in the profile's own colours. */
  research: ResearchView | null;
  profile: ProfileView;
  tab: ProfileTab;
  /** Where in the section to land, for an older address that named papers or trials. */
  anchor?: ProfileAnchor | null;
  community: string | null;
  /** What the Connections map is drawn from, where the page opened on that section. Left out otherwise, and asked for when the section is first opened. Null: it could not be read. */
  connections?: PersonConnections | null;
  /** The person's ring in Atlas's colours, for the Connections map: where people are compared, each field keeps Atlas's colour. */
  mapFingerprint?: FingerprintPerson;
  /** What to raise: the open notices in groups by need. */
  raise: RaiseView;
  /** How the list was made. Null where there are no stored results to count, and the part is left out. */
  made?: MadeView | null;
  /** The notices in range that were held back, and how many more there are than are named. */
  leftOut?: readonly LeftOut[];
  leftOutMore?: number;
  /** The papers of the Research section, with the notices each supports. Null with no research record. */
  papers: PapersView | null;
  /** The Funding and trials section: the chart, its notes and the two tables. Null with no research record. */
  funding: FundingView | null;
  /** The career line on Overview. Null with no research record. */
  career?: CareerView | null;
  /** "Where the work is heading". Null where there is too little to compare. */
  direction?: DirectionView | null;
  /** The notice the address asks the record to be read against. */
  notice?: string | null;
  /** Shown under Opportunities, after the history: the person's own link. */
  children?: ReactNode;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<ProfileTab>(first);
  const [anchor, setAnchor] = useState<ProfileAnchor | null>(firstAnchor);
  const [composing, setComposing] = useState<WriteRequest | null>(null);
  const [notice, setNotice] = useState<string | null>(firstNotice);
  const tabs = useRef(new Map<ProfileTab, HTMLButtonElement>());

  // The person's map is read once, when its section is first opened: by the server where the page opens on it, and from here otherwise.
  // What was asked for is kept with the community it was asked under, since the links on the map carry the community.
  const [asked, setAsked] = useState<{ community: string | null; data: PersonConnections | null } | null>(null);
  const map = connections !== undefined ? connections : asked && asked.community === community ? asked.data : undefined;
  const wantsMap = tab === "connections" && research != null;
  useEffect(() => {
    if (!wantsMap || map !== undefined) return;
    let live = true;
    const keep = (data: PersonConnections | null) => {
      if (live) setAsked({ community, data });
    };
    loadPersonConnectionsAction({ investigatorId: page.id, community }).then(
      (r) => keep(r.ok ? r.data : null),
      () => keep(null),
    );
    return () => {
      live = false;
    };
  }, [wantsMap, map, page.id, community]);

  // An older address for papers or trials, and "Open the papers" on Overview, land on that part of the section.
  useEffect(() => {
    if (!anchor) return;
    const el = document.getElementById(`profile-${anchor}`);
    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "start" });
  }, [anchor, tab]);

  const ring = useMemo(() => (research ? glyph(research.fingerprint) : PLAIN_GLYPH), [research]);

  const go = (next: ProfileTab, part: ProfileAnchor | null = null) => {
    setTab(next);
    setAnchor(part);
    const url = new URL(window.location.href);
    const value = profileTabParam(next);
    if (value) url.searchParams.set("tab", value);
    else url.searchParams.delete("tab");
    window.history.replaceState(null, "", url);
  };
  /** "Read the record against" a notice. The choice is kept in the address, so the page can be sent to someone as it stands. */
  const readAgainst = (id: string | null) => {
    setNotice(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("notice", id);
    else url.searchParams.delete("notice");
    window.history.replaceState(null, "", url);
  };

  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const next = tabAfterKey(tab, e.key);
    if (!next) return;
    e.preventDefault();
    go(next);
    tabs.current.get(next)?.focus();
  };

  const h = profile.header;
  const overview = tab === "overview";
  const noRecord = profile.noRecord ? (
    <p data-no-record className="max-w-[76ch] border-l-2 border-orbit-rule py-1 pl-4 font-orbit-serif text-orbit-lead text-orbit-text">
      {profile.noRecord}
    </p>
  ) : null;
  const doNotContact = h.doNotContact ? <p className="max-w-[640px] border-l-2 border-orbit-amber py-1 pl-4 text-[14px] text-orbit-amber">Marked do not contact on the profile. Nothing can be written to {page.firstName} from here.</p> : null;
  const name = (
    <>
      {page.name}
      {h.degrees ? <small className="pl-3 text-[0.5em] font-normal tracking-normal text-orbit-muted">{h.degrees}</small> : null}
    </>
  );

  return (
    <div className="flex flex-col" data-person="profile" data-record={research ? "ready" : "none"}>
      <p className="pt-[clamp(14px,2vw,26px)]">
        <Link href={withCommunity(`${ORBIT_ROOT}/people`, community)} className={quiet}>
          <span aria-hidden="true">←</span> {ORBIT_LABELS.people}
        </Link>
      </p>

      {overview ? (
        <header data-header="full" className="flex flex-col gap-x-8 gap-y-4 pb-1 pt-2 min-[701px]:flex-row min-[701px]:items-start">
          <div className="flex-none">
            <PersonPhotoControl id={page.id} name={page.name} photo={page.photo} mini={null} glyph={ring} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <h1 className="text-balance font-orbit-serif text-orbit-h1 font-[450] text-orbit-ink">{name}</h1>
            <p className="text-[15px] text-orbit-text">
              {h.roleLine}
              {h.profileUrl ? (
                <>
                  {" · "}
                  <a href={h.profileUrl} target="_blank" rel="noopener noreferrer" className="text-orbit-blue hover:underline hover:underline-offset-4">
                    UCSF profile
                  </a>
                </>
              ) : null}
            </p>
            {h.communities.length ? <p className="text-[14px] text-orbit-muted">{h.communities.join(" · ")}</p> : null}
            {h.brief ? (
              <div data-brief className="flex flex-col gap-1">
                <p className="max-w-[76ch] font-orbit-serif text-orbit-lead text-orbit-text">{h.brief.text}</p>
                <p className={small}>{h.brief.from}</p>
              </div>
            ) : null}
            {noRecord}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1">
              {h.write ? (
                <button type="button" data-write={h.write.opportunityId} className={primary} onClick={() => setComposing({ opportunityId: h.write!.opportunityId, people: [page.id] })}>
                  {h.write.label}
                </button>
              ) : null}
              <button type="button" className={button} onClick={() => go("opportunities")}>
                {h.raise}
              </button>
            </div>
            {h.write ? (
              <p className={cn(small, "flex items-center gap-2")}>
                {`${h.write.label} opens a message about “${h.write.about}”.`}
                <HelpMark about="When it is sent">Nothing is sent until you press Send.</HelpMark>
              </p>
            ) : null}
            {doNotContact}
            {research ? <p className={small}>{research.sourceLine}</p> : null}
          </div>
        </header>
      ) : (
        <header data-header="compact" className="flex items-start gap-4 pb-1 pt-2">
          <span aria-hidden="true" data-glyph className="mt-1 h-11 w-11 flex-none rounded-full" style={{ background: ring }} />
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="font-orbit-serif text-[clamp(22px,2.6vw,27px)] font-[450] leading-[1.2] text-orbit-ink">{name}</h1>
            <p className="text-[14px] text-orbit-muted">{h.roleLine}</p>
            {h.compact ? (
              <p data-compact className="flex items-baseline gap-2 text-[15px] text-orbit-text">
                <span aria-hidden="true" className={cn("h-2 w-2 flex-none translate-y-[-1px] rounded-full", h.compactGold ? "bg-orbit-gold" : "bg-orbit-blue")} />
                {h.compact}
              </p>
            ) : null}
            {doNotContact}
          </div>
        </header>
      )}

      {/* The tabs wrap onto a second line on a narrow screen: none is hidden, and none is scrolled out of sight. */}
      <div role="tablist" aria-label="Profile sections" className="mt-4 flex flex-wrap gap-x-7 border-b border-orbit-rule">
        {PROFILE_TABS.map(([id, word]) => (
          <button
            key={id}
            ref={(el) => {
              if (el) tabs.current.set(id, el);
              else tabs.current.delete(id);
            }}
            type="button"
            role="tab"
            id={`profile-tab-${id}`}
            aria-selected={tab === id}
            aria-controls="profile-panel"
            tabIndex={tab === id ? 0 : -1}
            onClick={() => go(id)}
            onKeyDown={onKey}
            className={cn("-mb-px inline-flex min-h-[44px] flex-none items-center border-b-2 text-[16px]", tab === id ? "border-orbit-blue font-semibold text-white" : "border-transparent text-orbit-muted hover:text-orbit-ink")}
          >
            {word}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="profile-panel" aria-labelledby={`profile-tab-${tab}`} data-tab={tab} className="pt-[clamp(20px,3vw,36px)]">
        {tab === "overview" ? (
          <div className="flex flex-col gap-[clamp(24px,3.4vw,40px)]">
            <ReadingPanel reading={profile.reading} />
            <KeyFacts facts={profile.facts} go={go} />
            <CorrectionsNote applied={corrected} firstName={page.firstName} go={go} />
            {research && career && papers ? <PersonCareer career={career} papers={papers} raise={raise} personId={page.id} personName={page.name} firstName={page.firstName} community={community} notice={notice} onNotice={readAgainst} onCompare={() => go("opportunities")} /> : null}
            {direction ? <PersonDirection direction={direction} /> : null}
            {research ? <PersonBackground research={research} /> : null}
          </div>
        ) : null}
        {tab === "opportunities" ? (
          <>
            <PersonRaise page={page} raise={raise} made={made} leftOut={leftOut} leftOutMore={leftOutMore} />
            <PersonScreen page={page} community={community} part="history" />
            {children}
          </>
        ) : null}
        {tab === "research" ? (
          research && papers ? (
            <>
              <PersonCorrections applied={corrected} firstName={page.firstName} kinds={PAPER_KIND} />
              <PersonResearch research={research} papers={papers} firstName={page.firstName} />
            </>
          ) : (
            noRecord
          )
        ) : null}
        {tab === "funding" ? (
          research && funding ? (
            <>
              <PersonCorrections applied={corrected} firstName={page.firstName} kinds={FUNDING_KINDS} />
              <PersonFunding funding={funding} firstName={page.firstName} />
            </>
          ) : (
            noRecord
          )
        ) : null}
        {tab === "connections" ? (
          <>
            {research ? <Connections research={research} map={map} firstName={page.firstName} fingerprint={mapFingerprint} /> : noRecord}
            {/* Who else the person's listed notices were matched to. It does not need the person to be in Atlas, and it is left out where matching has nothing to read. */}
            {page.matching === "ready" ? <PersonAlso personId={page.id} firstName={page.firstName} community={community} raise={raise} /> : null}
          </>
        ) : null}
      </div>

      {page.classicHref ? (
        <p className="pt-8">
          <Link href={page.classicHref} prefetch={false} className={quiet}>
            Open the classic profile
          </Link>
        </p>
      ) : null}

      <WriteComposer request={composing} onClose={() => setComposing(null)} onSent={() => router.refresh()} />
    </div>
  );
}
