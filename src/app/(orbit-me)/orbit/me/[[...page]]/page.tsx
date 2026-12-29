import { notFound } from "next/navigation";
import { DecisionScreen, type DecisionStart } from "@/components/orbit/investigator/decision-screen";
import { InvestigatorNav } from "@/components/orbit/investigator/investigator-nav";
import { PursuitsScreen } from "@/components/orbit/investigator/pursuits-screen";
import { RecordScreen } from "@/components/orbit/investigator/record-screen";
import { ResearchScreen } from "@/components/orbit/investigator/research-screen";
import { SearchScreen } from "@/components/orbit/investigator/search-screen";
import { getOrbitContext } from "@/lib/orbit/context";
import { fixtureInvestigatorFacts, fixtureResearchFacts } from "@/lib/orbit/fixtures/investigator";
import { FIXTURES_BANNER } from "@/lib/orbit/fixtures/mode";
import { fixtureRecordFacts } from "@/lib/orbit/fixtures/record";
import { loadInvestigatorFacts } from "@/lib/orbit/investigator/load";
import { buildInvestigatorPage, isAnswer } from "@/lib/orbit/investigator/model";
import { buildPursuits } from "@/lib/orbit/investigator/pursuits";
import { buildResearch, loadMyResearch } from "@/lib/orbit/investigator/research";
import { openAccountPages } from "@/lib/orbit/links/account";
import { INVESTIGATOR_PAGES, OWN_ACCOUNT, RECORD_PAGE, type InvestigatorNavKey } from "@/lib/orbit/links/paths";
import { loadRecordFacts } from "@/lib/orbit/record/load";
import { buildRecordPage } from "@/lib/orbit/record/model";
import { recordOn } from "@/lib/orbit/record/on";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** `/orbit/me` is For you; the other three are one word under it, and "record" where its setting is on. Anything else is not a page. */
function pageOf(parts: string[] | undefined): InvestigatorNavKey | null {
  if (!parts?.length) return "for-you";
  if (parts.length === 1 && parts[0] === RECORD_PAGE) return recordOn() ? RECORD_PAGE : null;
  const key = INVESTIGATOR_PAGES.find((k) => k !== "for-you" && k === parts[0]);
  return parts.length === 1 && key ? key : null;
}

/**
 * /orbit/me: the Investigator view of an account that is also an
 * investigator. The same four screens a personal link opens, built by the
 * same loaders; only how the person is known differs. They come from the
 * row stored for the signed-in account (`links/account.ts`), and an account
 * without one gets a 404.
 */
export default async function OwnPages({ params, searchParams }: { params: { page?: string[] }; searchParams?: Record<string, string | string[] | undefined> }) {
  const active = pageOf(params.page);
  if (!active) notFound();
  const context = await getOrbitContext();
  const opened = await openAccountPages(context);
  if (!opened && !context.fixtures) notFound();
  const note = context.fixtures ? FIXTURES_BANNER : null;

  if (active === RECORD_PAGE) {
    const facts = opened ? await loadRecordFacts(opened.admin, opened.link, context.today).catch(() => null) : fixtureRecordFacts({ changes: searchParams?.changes === "1" });
    if (!facts) notFound();
    return (
      <>
        <InvestigatorNav token={OWN_ACCOUNT} active={RECORD_PAGE} fixturesNote={note} />
        <RecordScreen token={OWN_ACCOUNT} page={buildRecordPage(facts)} />
      </>
    );
  }

  if (active === "research") {
    const facts = opened ? await loadMyResearch(opened.admin, opened.link, context.today) : fixtureResearchFacts();
    if (!facts) notFound();
    return (
      <>
        <InvestigatorNav token={OWN_ACCOUNT} active="research" fixturesNote={note} />
        <ResearchScreen token={OWN_ACCOUNT} page={buildResearch(facts)} record={recordOn()} />
      </>
    );
  }

  if (active === "search") {
    return (
      <>
        <InvestigatorNav token={OWN_ACCOUNT} active="search" fixturesNote={note} />
        <SearchScreen token={OWN_ACCOUNT} office={context.team.name} />
      </>
    );
  }

  const facts = opened ? await loadInvestigatorFacts(opened.admin, opened.link, context.today) : fixtureInvestigatorFacts(active === "pursuits" ? { answered: "interested" } : {});
  if (!facts) notFound();

  if (active === "pursuits") {
    return (
      <>
        <InvestigatorNav token={OWN_ACCOUNT} active="pursuits" fixturesNote={note} />
        <PursuitsScreen token={OWN_ACCOUNT} page={buildPursuits(facts)} />
      </>
    );
  }

  const page = buildInvestigatorPage(facts);
  const o = typeof searchParams?.o === "string" ? searchParams.o : null;
  const a = typeof searchParams?.a === "string" && isAnswer(searchParams.a) ? searchParams.a : null;
  const start: DecisionStart | null = o && page.cards.some((c) => c.id === o) ? { cardId: o, answer: a } : null;
  return <DecisionScreen token={OWN_ACCOUNT} page={page} fixturesNote={note} start={start} />;
}
