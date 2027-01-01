import { redirect } from "next/navigation";
import { Suspense, type ReactElement, type ReactNode } from "react";
import { MeOpportunitiesScreen } from "@/components/orbit/investigator/me-opportunities-screen";
import { MeOpportunityScreen } from "@/components/orbit/investigator/me-opportunity-screen";
import { AwayWeeks } from "@/components/orbit/investigator/me-plan";
import { MePursuitsScreen } from "@/components/orbit/investigator/me-pursuits-screen";
import { MeResearchScreen } from "@/components/orbit/investigator/me-research-screen";
import { MeTimeChart } from "@/components/orbit/investigator/me-time-chart";
import { MeTodayScreen } from "@/components/orbit/investigator/me-today-screen";
import { loadOwnCoAuthors } from "@/lib/orbit/coauthors/load";
import { EVIDENCE_PARAM } from "@/lib/orbit/investigator/evidence";
import { loadOwnEvidenceFor } from "@/lib/orbit/investigator/evidence-load";
import { loadOwnPaperGrants } from "@/lib/orbit/investigator/grant-themes-load";
import { readOwnSavedSearches } from "@/lib/orbit/investigator/saved-searches";
import { fixtureSavedSearches } from "@/lib/orbit/fixtures/saved-searches";
import { searchAlertsOn } from "@/lib/orbit/search-alerts/model";
import { alertReaches } from "@/lib/orbit/search-alerts/run";
import { loadOwnConnections } from "@/lib/orbit/connections/load";
import type { PersonPhoto } from "@/lib/orbit/photos";
import { loadPagePhotos, loadPhotos } from "@/lib/orbit/photos-load";
import type { RoutingRule } from "@/lib/funding-opportunities/receipt-cycles";
import { fixtureGrants, fixtureInvestigatorFacts, fixtureMeRecord, fixtureNoticeDetail, fixturePlan, fixturePlanned, fixturePursuitFacts, fixtureResearchFacts, fixtureComing, fixtureGeneral, fixtureGeneralDates, fixtureGeneralTime, fixtureSaved } from "@/lib/orbit/fixtures/investigator";
import { fixtureRecordFacts } from "@/lib/orbit/fixtures/record";
import { FIXTURE_ME, fixtureTalk, fixtureTalkKnown } from "@/lib/orbit/fixtures/talk";
import { buildComing } from "@/lib/orbit/investigator/coming";
import { loadComing } from "@/lib/orbit/investigator/coming-load";
import { loadGeneralDates, loadGeneralNotices, loadGeneralTime } from "@/lib/orbit/investigator/general-load";
import { loadInvestigatorFacts, loadSavedNotices } from "@/lib/orbit/investigator/load";
import { buildMePursuits } from "@/lib/orbit/investigator/me-pursuits";
import { buildMeRecord, type MeRecord } from "@/lib/orbit/investigator/me-record";
import { AGAINST_PARAM, FROM_OVERVIEW, RECORD_PARAM } from "@/lib/orbit/investigator/me-overview";
import { buildMeResearch } from "@/lib/orbit/investigator/me-research";
import { isMeTab, TRIALS_ANCHOR, type MeTab } from "@/lib/orbit/investigator/me-tabs";
import { loadMeRecord } from "@/lib/orbit/investigator/me-research-load";
import { isAnswer } from "@/lib/orbit/investigator/model";
import { buildMeOpportunities } from "@/lib/orbit/investigator/opportunities";
import { buildMeOpportunity, NO_DETAIL } from "@/lib/orbit/investigator/opportunity";
import { loadNoticeDetail, routingFor } from "@/lib/orbit/investigator/opportunity-load";
import { readOwnBookmarks } from "@/lib/orbit/investigator/bookmarks";
import { calendarOf, dueBack, NO_PLAN, savedIds, withBookmarks, withPlan } from "@/lib/orbit/investigator/plan";
import { readOwnPlan } from "@/lib/orbit/investigator/plan-store";
import { loadInterestWords, loadMyResearch } from "@/lib/orbit/investigator/research";
import { buildMeFunding, buildMeTime } from "@/lib/orbit/investigator/time";
import type { TimeOpen } from "@/lib/orbit/investigator/time-layout";
import { loadMeGrants } from "@/lib/orbit/investigator/time-load";
import { buildMeToday } from "@/lib/orbit/investigator/today";
import { loadFactsAs, loadResearchAs, researchWithoutPrivate, withoutPrivate } from "@/lib/orbit/investigator/view-as";
import type { OpenedPerson } from "@/lib/orbit/links/account";
import { FROM_LIST, FROM_PURSUITS, GENERAL_LIST, INTEREST_PARAM, investigatorPath, isViewAs, LIST_PARAM, meViewOf, OPPORTUNITY_PAGES, opportunityPath, PURSUIT_PARAM, VIEW_PARAM } from "@/lib/orbit/links/paths";
import type { GrantsAnswer } from "@/lib/orbit/people/atlas-source";
import { loadRecordFacts } from "@/lib/orbit/record/load";
import { recordOn } from "@/lib/orbit/record/on";
import type { RecordKind } from "@/lib/orbit/record/rules";
import { titlesOf } from "@/lib/orbit/talk/load";
import { meTalkOf, meTalkRows, NO_TALK, type MeTalk, type Talk } from "@/lib/orbit/talk/model";
import { readTalk } from "@/lib/orbit/talk/store";
import type { HolidayCalendar } from "@/lib/team/types";

/**
 * The Investigator view's pages (investigator plan). One builder
 * for both ways in: an account that is also an investigator (`/orbit/me`)
 * and a personal link (`/i/<token>`), and for the few accounts that may look
 * at someone else's (`/orbit/as/<id>`). What differs is only how the person is
 * known, and that is settled before this is called: `opened` holds the
 * person and the office, from the account's stored row or from the link.
 *
 * It only reads, and opening a page records nothing.
 *
 * Someone looking is known by the token, never by a flag that could be left
 * out. What the person keeps private is then not read at all
 * (`investigator/view-as.ts`): no plan, no private answer, no direction they
 * have not shared.
 */
export type MeVisit = {
  /** `OWN_ACCOUNT`, or the link's token: whose pages every address and press on the page is for. */
  token: string;
  /** Null in fixtures mode, where everything is invented. */
  opened: OpenedPerson | null;
  context: { today: string; /** The office's holidays, and its own rule for the campus date. */ calendar: HolidayCalendar; routing: RoutingRule | null };
};
export type MeQuery = Record<string, string | string[] | undefined> | undefined;

const weeksOf = (time: TimeOpen): ReactNode => (time.weeks ? <AwayWeeks weeks={time.weeks} /> : null);

/** What the person and the office wrote to each other. */
const talkFor = (opened: OpenedPerson | null, look: string | string[] | undefined): Promise<Talk> => (opened ? readTalk(opened.admin, opened.link).catch(() => ({ ...NO_TALK, state: "unread" as const })) : Promise.resolve(fixtureTalk(look)));

/** The chart once the grants are read. Today's list does not wait for them. */
async function TimeWithGrants({ time, grants, calendar }: { time: TimeOpen; grants: Promise<GrantsAnswer>; calendar: ReturnType<typeof calendarOf> }) {
  return <MeTimeChart time={time} funding={buildMeFunding(await grants, time.today, calendar)} fix={recordOn()} weeks={weeksOf(time)} />;
}

/** What the person plans for themselves. Someone looking is given none. */
const planFor = async ({ token, opened, context }: MeVisit, look: string | string[] | undefined) => {
  const plan = await (isViewAs(token) ? NO_PLAN : opened ? readOwnPlan(opened.admin, opened.link.investigatorId, context.today) : fixturePlan(look));
  // What they bookmarked is laid over it. A bookmark is not private (their office sees it), and is kept apart from the plan.
  return opened && !isViewAs(token) ? withBookmarks(plan, await readOwnBookmarks(opened.admin, opened.link.investigatorId)) : plan;
};

/**
 * The person's picture, beside their name: one uploaded, else their UCSF Profiles photo, else none. Read with the visit's own
 * client, since a personal link has no session. A photo is never what stops a page.
 * Fixtures mode refuses every write, so `?photo=0` is how the page of someone with no photo is looked at there, and `?photo=upload` one they put up themself.
 */
const photoFor = async (opened: OpenedPerson | null, look: string | string[] | undefined): Promise<PersonPhoto | null> => {
  if (opened) return (await loadPhotos(opened.admin, [opened.link.investigatorId]).catch(() => null))?.get(opened.link.investigatorId) ?? null;
  const invented = look === "0" ? null : ((await loadPagePhotos({ fixtures: true }, [FIXTURE_ME])).get(FIXTURE_ME) ?? null);
  return invented && look === "upload" ? { ...invented, source: "upload" } : invented;
};

/** Which records each section lists, and so which can be corrected there. */
const EDITED: Partial<Record<MeTab, readonly RecordKind[]>> = { research: ["paper", "trial"], grants: ["grant"] };
/** The page sends the browser only the lists its section shows. */
const onlyKinds = (page: MeRecord, kinds: readonly RecordKind[]): MeRecord => ({
  ...page,
  papers: kinds.includes("paper") ? page.papers : { ...page.papers, rows: [] },
  grants: kinds.includes("grant") ? page.grants : { ...page.grants, rows: [] },
  trials: kinds.includes("trial") ? page.trials : { ...page.trials, rows: [] },
  funding: kinds.includes("grant") ? page.funding : null,
});

/** The page at one address under the person's own, or null where there is none. */
export async function mePage(visit: MeVisit, parts: readonly string[], searchParams: MeQuery): Promise<ReactElement | null> {
  const { token, opened, context } = visit;
  const looking = isViewAs(token);
  const [name, one] = parts;
  if (parts.length > 2 || (parts.length === 2 && name !== OPPORTUNITY_PAGES)) return null;
  // Fixtures mode refuses every write, so `?changes=1` is how a person's own corrections are looked at there, on every page they reach.
  const changes = searchParams?.changes === "1";

  // Trials was a page of its own until 2027-01-01, and links to it may be in an email or a bookmark.
  if (name === "trials" && !one) redirect(`${investigatorPath(token, "research")}#${TRIALS_ANCHOR}`);

  if (isMeTab(name)) {
    if (parts.length > 1) return null;
    const tab = name;
    // The section's own records can be corrected in place, where correcting is on: papers and studies under Research, grants under Funding.
    const kinds = recordOn() ? EDITED[tab] : undefined;
    const picture = photoFor(opened, searchParams?.photo);
    const [facts, answer, source] = opened
      ? await Promise.all([looking ? loadResearchAs(opened.admin, opened.link, context.today) : loadMyResearch(opened.admin, opened.link, context.today), loadMeRecord(opened.admin, opened.link, context.today), kinds ? loadRecordFacts(opened.admin, opened.link, context.today).catch(() => null) : null])
      : [fixtureResearchFacts({ learned: searchParams?.learned === "1" }), fixtureMeRecord(searchParams?.record, searchParams?.papers, changes), kinds ? fixtureRecordFacts({ changes, look: searchParams?.record }) : null];
    if (!facts) return null;
    const editing = kinds && source && answer.state === "ready" ? onlyKinds(buildMeRecord(source, context.calendar), kinds) : null;
    // The map is read only where the page is asked for with its section open, and only for someone who has a record to stand at its centre.
    const connections = tab === "collaborators" && answer.state === "ready" ? await loadOwnConnections(opened?.admin ?? null, opened?.link.investigatorId ?? FIXTURE_ME).catch(() => null) : undefined;
    // Overview colours each grant by the theme of the papers that acknowledge it, so it alone reads which grants their papers name.
    const acknowledged = tab === "overview" && answer.state === "ready" ? await loadOwnPaperGrants(opened?.admin ?? null, answer.record.papers.map((p) => p.pmid)).catch(() => null) : null;
    const page = buildMeResearch({ facts: looking ? researchWithoutPrivate(facts) : facts, answer, token, fix: recordOn(), acknowledged });
    const text = (key: string): string | null => { const v = searchParams?.[key]; return typeof v === "string" ? v : null; };
    // Their co-authors are counted from the same papers the page lists, and read with the map.
    const coAuthors = connections !== undefined && page.record ? await loadOwnCoAuthors(opened?.admin ?? null, { name: page.name, today: context.today, papers: page.record.papers.rows.filter((p) => !p.note).map((p) => ({ pmid: p.pmid, year: p.year, led: p.led, theme: p.themeK })) }) : undefined;
    return <MeResearchScreen token={token} page={page} record={recordOn()} tab={tab} connections={connections} coAuthors={coAuthors} editing={editing} photo={await picture} start={{ against: text(AGAINST_PARAM), rec: text(RECORD_PARAM) }} />;
  }

  // The person's own address opens on Overview (owner's request, 2026-12-30). An answer link from the brief, and a link to one of Opportunities' lists from when that page was here, lead to Opportunities with what they asked for.
  if (!name) {
    const kept = new URLSearchParams();
    for (const key of ["o", "a", VIEW_PARAM, PURSUIT_PARAM, INTEREST_PARAM, LIST_PARAM]) {
      const value = searchParams?.[key];
      if (typeof value === "string") kept.set(key, value);
    }
    redirect(kept.has("o") || kept.has(VIEW_PARAM) ? `${investigatorPath(token, "for-you")}?${kept}` : investigatorPath(token));
  }
  // Besides the sections there is Opportunities, and one opportunity's own page under it. Nothing else has an address.
  if (name !== OPPORTUNITY_PAGES) return null;
  const chosen = typeof searchParams?.a === "string" && isAnswer(searchParams.a) ? searchParams.a : null;
  // Fixtures mode refuses every write, so `?answered=` is how an answered card is looked at there.
  const answered = typeof searchParams?.answered === "string" && isAnswer(searchParams.answered) ? searchParams.answered : null;
  const detail = one && opened ? loadNoticeDetail(opened.admin, opened.link.teamId, one).catch(() => NO_DETAIL) : null;
  // Fixtures mode has one invented person, who always has matches: `?matches=0` is how a day with nothing matched is looked at there.
  const none = searchParams?.matches === "0";
  // Read first: what they asked to have back by today is one of the cards.
  const plan = await planFor(visit, searchParams?.plan);
  const read = looking ? (opened ? await loadFactsAs(opened.admin, opened.link, context.today) : withoutPrivate(fixtureInvestigatorFacts({ answered, none }))) : opened ? await loadInvestigatorFacts(opened.admin, opened.link, context.today, { back: dueBack(plan, context.today) }) : fixturePlanned(fixtureInvestigatorFacts({ answered, none }), plan);
  if (!read) return null;
  const facts = withPlan(read, plan);
  const calendar = calendarOf(context.calendar, plan);
  const me = opened?.link.investigatorId ?? FIXTURE_ME;

  if (one) {
    // Null for anything not on this person's own pages: the notice's text was read, and is not shown.
    const page = buildMeOpportunity({ facts, id: one, detail: detail ? await detail : fixtureNoticeDetail(one), calendar, routing: routingFor(facts, one, context.routing) });
    if (!page) return null;
    const talk = meTalkOf(await talkFor(opened, searchParams?.talk), me, facts, one);
    // The reasons behind the match, only where records of theirs are cited for it. A failed read leaves the page as it was.
    const evidence = page.cited.length ? await loadOwnEvidenceFor(opened, one).catch(() => null) : null;
    return <MeOpportunityScreen key={`${one}:${chosen ?? ""}`} token={token} page={page} picked={chosen} talk={talk} evidence={evidence} evidenceOpen={searchParams?.[EVIDENCE_PARAM] === "1"} office={facts.office} from={searchParams?.from === FROM_LIST ? FROM_LIST : searchParams?.from === FROM_PURSUITS ? FROM_PURSUITS : searchParams?.from === FROM_OVERVIEW ? FROM_OVERVIEW : null} record={typeof searchParams?.[RECORD_PARAM] === "string" ? (searchParams[RECORD_PARAM] as string) : null} />;
  }

  // An answer link from the brief, or a link from another page here: the opportunity has a page of its own. The answer is chosen there, and not sent.
  const o = typeof searchParams?.o === "string" ? searchParams.o : null;
  if (o && facts.cards.some((c) => c.opportunityId === o)) redirect(opportunityPath(token, o, chosen));
  const today = { ...buildMeToday(facts, calendar), ...(plan.state === "unread" ? { unread: true } : {}) };
  const own = buildMeTime(facts, today, calendar, plan, token);
  // NIH's general dates are marked on the same chart, in a lane of their own (owner's request, 2026-12-31). The same for everyone.
  const time = { ...own, items: [...own.items, ...(opened ? await loadGeneralTime(context.today, token) : fixtureGeneralTime(context.today, token))] };
  // Read once the list is ready, and streamed in after it.
  const grants = opened ? loadMeGrants(opened.admin, opened.link, context.today) : fixtureGrants(searchParams?.grants, changes);
  const chart = (
    <Suspense fallback={<MeTimeChart time={time} funding={null} fix={recordOn()} weeks={weeksOf(time)} />}>
      <TimeWithGrants time={time} grants={grants} calendar={calendar} />
    </Suspense>
  );
  const talk = await talkFor(opened, searchParams?.talk);
  const titles = !opened ? fixtureTalkKnown().titles : talk.messages.length ? await titlesOf(opened.admin, talk) : new Map<string, string>();
  const view = meViewOf(searchParams?.[VIEW_PARAM]);
  let list: ReactNode = null;
  // What they bookmarked, as the catalog has it now. Null where bookmarks are not kept for them.
  const saved = view === "today" || plan.state !== "ready" || plan.noBookmarks ? null : opened ? await loadSavedNotices(opened.admin, savedIds(plan), context.today) : fixtureSaved(plan);
  // NIH's general announcements, for the list of them under All opportunities (owner's request, 2026-12-31). The same for everyone, so someone looking sees them too.
  const general = view !== "all" ? null : opened ? await loadGeneralNotices(opened.admin, context.today) : fixtureGeneral(context.today);
  // Their next dates, as a line on the front list that leads to that list: three steps in, nobody would come across it.
  const generalNext = view !== "today" ? null : opened ? await loadGeneralDates(context.today) : fixtureGeneralDates(context.today);
  // Forecasts an early look flags for them, on the front list: a notice to watch for before it opens. Theirs alone, and not a match.
  const flagged = view !== "today" ? null : opened ? await loadComing(opened.admin, me, context.today) : fixtureComing();
  const coming = flagged ? buildComing(flagged, new Set(facts.cards.map((c) => c.opportunityId)), context.today) : null;
  const listed = view === "today" ? null : buildMeOpportunities(facts, calendar, saved, general);
  if (view === "all") {
    // Opened from one of their own interests: the list starts on what is open for its words. Someone looking at their pages runs no search for them.
    const interest = searchParams?.[INTEREST_PARAM];
    const wanted = !looking && typeof interest === "string" ? interest : null;
    const words = !wanted ? null : opened ? await loadInterestWords(opened.admin, opened.link, wanted) : (fixtureResearchFacts().directions?.find((d) => d.id === wanted)?.body ?? null);
    const onGeneral = searchParams?.[LIST_PARAM] === GENERAL_LIST;
    list = <MeOpportunitiesScreen key={words ? `interest:${wanted}` : onGeneral ? GENERAL_LIST : "list"} token={token} page={listed!} calendar={context.calendar} start={words} list={onGeneral ? GENERAL_LIST : null} />;
  }
  if (view === "pursuing") {
    // `kept`: also what they answered on notices that have closed since. No other list asks for those.
    const kept = looking ? (opened ? await loadFactsAs(opened.admin, opened.link, context.today, { kept: true }) : withoutPrivate(fixturePursuitFacts())) : opened ? await loadInvestigatorFacts(opened.admin, opened.link, context.today, { kept: true, back: dueBack(plan, context.today) }) : fixturePursuitFacts();
    if (!kept) return null;
    const all = withPlan(kept, plan);
    const p = searchParams?.[PURSUIT_PARAM];
    const page = buildMePursuits(all, calendar);
    const talks = Object.fromEntries(page.pursuits.flatMap((x): Array<[string, MeTalk]> => { const t = meTalkOf(talk, me, all, x.id); return t ? [[x.id, t]] : []; }));
    list = <MePursuitsScreen page={page} talks={talks} start={typeof p === "string" ? p : null} bookmarked={listed!.saved?.map((r) => ({ id: r.id, title: r.title, line: [r.source, r.date].filter(Boolean).join(" · "), hasPage: r.card != null, noticeUrl: r.noticeUrl })) ?? null} />;
  }
  // Their saved searches: private, so someone looking is given none. Null where they are not kept.
  const searches = looking ? null : opened ? await readOwnSavedSearches(opened.admin, opened.link.investigatorId) : fixtureSavedSearches(searchParams?.searches);
  const alerts = { on: searchAlertsOn(), reaches: !opened ? true : searches?.length ? await alertReaches(opened.admin, opened.link.investigatorId) : false };
  return (
    <MeTodayScreen token={token} page={today} chart={chart} talkUnread={talk.state === "unread"} talks={meTalkRows(talk, me, facts, titles)} view={view} searches={searches} alerts={alerts} calendar={context.calendar} general={generalNext} coming={coming}>
      {list}
    </MeTodayScreen>
  );
}
