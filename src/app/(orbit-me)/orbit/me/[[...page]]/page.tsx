import { notFound, redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { DecisionScreen, type DecisionStart } from "@/components/orbit/investigator/decision-screen";
import { InvestigatorNav } from "@/components/orbit/investigator/investigator-nav";
import { MeOpportunitiesScreen } from "@/components/orbit/investigator/me-opportunities-screen";
import { MeOpportunityScreen } from "@/components/orbit/investigator/me-opportunity-screen";
import { AwayWeeks } from "@/components/orbit/investigator/me-plan";
import { MePursuitsScreen } from "@/components/orbit/investigator/me-pursuits-screen";
import { MeRecordScreen } from "@/components/orbit/investigator/me-record-screen";
import { MeResearchScreen } from "@/components/orbit/investigator/me-research-screen";
import { MeTimeChart } from "@/components/orbit/investigator/me-time-chart";
import { MeTodayScreen } from "@/components/orbit/investigator/me-today-screen";
import { PursuitsScreen } from "@/components/orbit/investigator/pursuits-screen";
import { RecordScreen } from "@/components/orbit/investigator/record-screen";
import { ResearchScreen } from "@/components/orbit/investigator/research-screen";
import { SearchScreen } from "@/components/orbit/investigator/search-screen";
import { getOrbitContext } from "@/lib/orbit/context";
import { fixtureGrants, fixtureInvestigatorFacts, fixtureMeRecord, fixtureNoticeDetail, fixturePlan, fixturePlanned, fixturePursuitFacts, fixtureSaved, fixtureResearchFacts } from "@/lib/orbit/fixtures/investigator";
import { FIXTURES_BANNER } from "@/lib/orbit/fixtures/mode";
import { fixtureRecordFacts } from "@/lib/orbit/fixtures/record";
import { loadInvestigatorFacts, loadSavedNotices } from "@/lib/orbit/investigator/load";
import { buildMePursuits } from "@/lib/orbit/investigator/me-pursuits";
import { buildMeRecord } from "@/lib/orbit/investigator/me-record";
import { buildMeResearch } from "@/lib/orbit/investigator/me-research";
import { loadMeRecord } from "@/lib/orbit/investigator/me-research-load";
import { buildInvestigatorPage, isAnswer } from "@/lib/orbit/investigator/model";
import { buildMeOpportunities } from "@/lib/orbit/investigator/opportunities";
import { buildMeOpportunity, NO_DETAIL } from "@/lib/orbit/investigator/opportunity";
import { loadNoticeDetail, routingFor } from "@/lib/orbit/investigator/opportunity-load";
import { buildPursuits } from "@/lib/orbit/investigator/pursuits";
import { investigatorV2On } from "@/lib/orbit/investigator/redesign-on";
import { buildResearch, loadMyResearch } from "@/lib/orbit/investigator/research";
import { buildMeFunding, buildMeTime } from "@/lib/orbit/investigator/time";
import type { TimeOpen } from "@/lib/orbit/investigator/time-layout";
import { loadMeGrants } from "@/lib/orbit/investigator/time-load";
import { buildMeToday } from "@/lib/orbit/investigator/today";
import { openAccountPages } from "@/lib/orbit/links/account";
import { FROM_LIST, FROM_PURSUITS, INVESTIGATOR_PAGES, OPPORTUNITY_PAGES, OWN_ACCOUNT, OWN_OPPORTUNITIES_HREF, ownOpportunityPath, PURSUIT_PARAM, RECORD_PAGE, type InvestigatorNavKey } from "@/lib/orbit/links/paths";
import type { GrantsAnswer } from "@/lib/orbit/people/atlas-source";
import { loadRecordFacts } from "@/lib/orbit/record/load";
import { buildRecordPage } from "@/lib/orbit/record/model";
import { recordOn } from "@/lib/orbit/record/on";
import type { HolidayCalendar } from "@/lib/orbit/dates";
import { calendarOf, dueBack, NO_PLAN, savedIds, withPlan } from "@/lib/orbit/investigator/plan";
import { FIXTURE_ME, fixtureTalk, fixtureTalkKnown } from "@/lib/orbit/fixtures/talk";
import { titlesOf } from "@/lib/orbit/talk/load";
import { meTalkOf, meTalkRows, NO_TALK, type MeTalk, type Talk } from "@/lib/orbit/talk/model";
import { readTalk } from "@/lib/orbit/talk/store";
import { readOwnPlan } from "@/lib/orbit/investigator/plan-store";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** `/orbit/me` is For you; the other three are one word under it, and "record" where its setting is on. Anything else is not a page. */
function pageOf(parts: string[] | undefined): InvestigatorNavKey | null {
  if (!parts?.length) return "for-you";
  if (parts.length === 1 && parts[0] === RECORD_PAGE) return recordOn() ? RECORD_PAGE : null;
  const key = INVESTIGATOR_PAGES.find((k) => k !== "for-you" && k === parts[0]);
  return parts.length === 1 && key ? key : null;
}

/** `/orbit/me/opportunities/<id>`, in the redesigned view only. */
const opportunityOf = (parts: string[] | undefined): string | null => (investigatorV2On() && parts?.length === 2 && parts[0] === OPPORTUNITY_PAGES ? parts[1]! : null);

/** `/orbit/me/opportunities`: matches and search, in the redesigned view only. */
const isList = (parts: string[] | undefined): boolean => investigatorV2On() && parts?.length === 1 && parts[0] === OPPORTUNITY_PAGES;

/** The page's own navigation, or, in the redesigned view, only the space under the frame's header: the frame has the navigation. */
function Framed({ active, note, children }: { active: InvestigatorNavKey; note: string | null; children: ReactNode }) {
  if (investigatorV2On()) return <div className="pt-[clamp(20px,3vw,36px)]">{children}</div>;
  return (
    <>
      <InvestigatorNav token={OWN_ACCOUNT} active={active} fixturesNote={note} />
      {children}
    </>
  );
}

const weeksOf = (time: TimeOpen): ReactNode => (time.weeks ? <AwayWeeks weeks={time.weeks} /> : null);

/** What the person and the office wrote to each other. The redesigned pages alone ask. */
const talkFor = (opened: Awaited<ReturnType<typeof openAccountPages>>, look: string | string[] | undefined): Promise<Talk> => (opened ? readTalk(opened.admin, opened.link).catch(() => ({ ...NO_TALK, state: "unread" as const })) : Promise.resolve(fixtureTalk(look)));

/** The chart once the grants are read. Today's list does not wait for them. */
async function TimeWithGrants({ time, grants, calendar }: { time: TimeOpen; grants: Promise<GrantsAnswer>; calendar: HolidayCalendar }) {
  return <MeTimeChart time={time} funding={buildMeFunding(await grants, time.today, calendar)} fix={recordOn()} weeks={weeksOf(time)} />;
}

/**
 * /orbit/me: the Investigator view of an account that is also an
 * investigator. The same four screens a personal link opens, built by the
 * same loaders; only how the person is known differs. They come from the
 * row stored for the signed-in account (`links/account.ts`), and an account
 * without one gets a 404.
 */
export default async function OwnPages({ params, searchParams }: { params: { page?: string[] }; searchParams?: Record<string, string | string[] | undefined> }) {
  const one = opportunityOf(params.page);
  const active = pageOf(params.page);
  const list = isList(params.page);
  if (!active && !one && !list) notFound();
  const context = await getOrbitContext();
  const opened = await openAccountPages(context);
  if (!opened && !context.fixtures) notFound();
  const note = context.fixtures ? FIXTURES_BANNER : null;

  // Fixtures mode refuses every write, so `?changes=1` is how a person's own corrections are looked at there, on every page they reach.
  const changes = searchParams?.changes === "1";

  if (active === RECORD_PAGE) {
    const facts = opened ? await loadRecordFacts(opened.admin, opened.link, context.today).catch(() => null) : fixtureRecordFacts({ changes, look: searchParams?.record });
    if (!facts) notFound();
    if (investigatorV2On()) return <MeRecordScreen token={OWN_ACCOUNT} page={buildMeRecord(facts, context.calendar)} />;
    return (
      <Framed active={RECORD_PAGE} note={note}>
        <RecordScreen token={OWN_ACCOUNT} page={buildRecordPage(facts)} />
      </Framed>
    );
  }

  if (active === "research" && investigatorV2On()) {
    const [facts, answer] = opened ? await Promise.all([loadMyResearch(opened.admin, opened.link, context.today, { tables: false }), loadMeRecord(opened.admin, opened.link, context.today)]) : [fixtureResearchFacts({ learned: searchParams?.learned === "1" }), fixtureMeRecord(searchParams?.record, searchParams?.papers, changes)];
    if (!facts) notFound();
    return <MeResearchScreen token={OWN_ACCOUNT} page={buildMeResearch({ facts, answer })} record={recordOn()} />;
  }

  if (active === "research") {
    const facts = opened ? await loadMyResearch(opened.admin, opened.link, context.today) : fixtureResearchFacts();
    if (!facts) notFound();
    return (
      <Framed active="research" note={note}>
        <ResearchScreen token={OWN_ACCOUNT} page={buildResearch(facts)} record={recordOn()} />
      </Framed>
    );
  }

  if (active === "search") {
    // Search is part of Opportunities in the redesigned view.
    if (investigatorV2On()) redirect(OWN_OPPORTUNITIES_HREF);
    return (
      <Framed active="search" note={note}>
        <SearchScreen token={OWN_ACCOUNT} office={context.team.name} />
      </Framed>
    );
  }

  if (active === "pursuits" && investigatorV2On()) {
    const talking = talkFor(opened, searchParams?.talk);
    // `kept`: also what they answered on notices that have closed since. No other page asks for those.
    const plan = opened ? await readOwnPlan(opened.admin, opened.link.investigatorId, context.today) : fixturePlan(searchParams?.plan);
    const read = opened ? await loadInvestigatorFacts(opened.admin, opened.link, context.today, { kept: true, back: dueBack(plan, context.today) }) : fixturePursuitFacts();
    if (!read) notFound();
    const facts = withPlan(read, plan);
    const p = searchParams?.[PURSUIT_PARAM];
    const page = buildMePursuits(facts, calendarOf(context.calendar, plan));
    const talk = await talking;
    const me = opened?.link.investigatorId ?? FIXTURE_ME;
    const talks = Object.fromEntries(page.pursuits.flatMap((x): Array<[string, MeTalk]> => { const t = meTalkOf(talk, me, facts, x.id); return t ? [[x.id, t]] : []; }));
    return <MePursuitsScreen page={page} talks={talks} start={typeof p === "string" ? p : null} />;
  }

  const chosen = typeof searchParams?.a === "string" && isAnswer(searchParams.a) ? searchParams.a : null;
  // Fixtures mode refuses every write, so `?answered=` is how an answered card is looked at there, as on a personal link.
  const answered = typeof searchParams?.answered === "string" && isAnswer(searchParams.answered) ? searchParams.answered : null;
  const detail = one && opened ? loadNoticeDetail(opened.admin, opened.link.teamId, one).catch(() => NO_DETAIL) : null;
  // The person's own plans, on the redesigned pages alone. Read first: what they asked to have back by today is one of the cards.
  const plan = !investigatorV2On() ? NO_PLAN : opened ? await readOwnPlan(opened.admin, opened.link.investigatorId, context.today) : fixturePlan(searchParams?.plan);
  const read = opened ? await loadInvestigatorFacts(opened.admin, opened.link, context.today, { back: dueBack(plan, context.today) }) : fixturePlanned(fixtureInvestigatorFacts({ answered: active === "pursuits" ? "interested" : answered }), plan);
  if (!read) notFound();
  const facts = withPlan(read, plan);
  const calendar = calendarOf(context.calendar, plan);

  if (list) {
    const saved = plan.state !== "ready" ? null : opened ? await loadSavedNotices(opened.admin, savedIds(plan), context.today) : fixtureSaved(plan);
    return <MeOpportunitiesScreen token={OWN_ACCOUNT} page={buildMeOpportunities(facts, calendar, saved)} calendar={context.calendar} />;
  }

  if (one) {
    // Null for anything not on this person's own pages: the notice's text was read, and is not shown.
    const page = buildMeOpportunity({ facts, id: one, detail: detail ? await detail : fixtureNoticeDetail(one), calendar, routing: routingFor(facts, one, context.routing) });
    if (!page) notFound();
    const talk = meTalkOf(await talkFor(opened, searchParams?.talk), opened?.link.investigatorId ?? FIXTURE_ME, facts, one);
    return <MeOpportunityScreen key={`${one}:${chosen ?? ""}`} token={OWN_ACCOUNT} page={page} picked={chosen} talk={talk} from={searchParams?.from === FROM_LIST ? FROM_LIST : searchParams?.from === FROM_PURSUITS ? FROM_PURSUITS : null} />;
  }

  if (active === "pursuits") {
    return (
      <Framed active="pursuits" note={note}>
        <PursuitsScreen token={OWN_ACCOUNT} page={buildPursuits(facts)} />
      </Framed>
    );
  }

  const page = buildInvestigatorPage(facts);
  const o = typeof searchParams?.o === "string" ? searchParams.o : null;
  const start: DecisionStart | null = o && page.cards.some((c) => c.id === o) ? { cardId: o, answer: chosen } : null;
  if (investigatorV2On()) {
    // An answer link from the brief, or a link from another page here: the opportunity has a page of its own.
    if (start) redirect(ownOpportunityPath(start.cardId, start.answer));
    const today = { ...buildMeToday(facts, calendar), ...(plan.state === "unread" ? { unread: true } : {}) };
    const time = buildMeTime(facts, today, calendar, plan);
    // Read once the list is ready, and streamed in after it.
    const grants = opened ? loadMeGrants(opened.admin, opened.link, context.today) : fixtureGrants(searchParams?.grants, changes);
    const chart = (
      <Suspense fallback={<MeTimeChart time={time} funding={null} fix={recordOn()} weeks={weeksOf(time)} />}>
        <TimeWithGrants time={time} grants={grants} calendar={calendar} />
      </Suspense>
    );
    const talk = await talkFor(opened, searchParams?.talk);
    const titles = !opened ? fixtureTalkKnown().titles : talk.messages.length ? await titlesOf(opened.admin, talk) : new Map<string, string>();
    return <MeTodayScreen token={OWN_ACCOUNT} page={today} chart={chart} talkUnread={talk.state === "unread"} talks={meTalkRows(talk, opened?.link.investigatorId ?? FIXTURE_ME, facts, titles)} />;
  }
  return <DecisionScreen token={OWN_ACCOUNT} page={page} fixturesNote={note} start={start} />;
}
