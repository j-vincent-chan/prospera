import type { Metadata } from "next";
import { InvalidLink, InvestigatorNav } from "@/components/orbit/investigator/investigator-nav";
import { ResearchScreen } from "@/components/orbit/investigator/research-screen";
import { fixtureResearchFacts } from "@/lib/orbit/fixtures/investigator";
import { FIXTURES_BANNER } from "@/lib/orbit/fixtures/mode";
import { openInvestigatorPage } from "@/lib/orbit/investigator/open-page";
import { buildResearch, loadMyResearch } from "@/lib/orbit/investigator/research";
import { recordOn } from "@/lib/orbit/record/on";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
export const metadata: Metadata = { title: "My research · Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

/** /i/<token>/research: the person's own record, their directions, what was learned, and how often the brief comes (spec section 11). */
export default async function ResearchPage({ params, searchParams }: { params: { token: string }; searchParams?: Record<string, string | string[] | undefined> }) {
  const opened = await openInvestigatorPage(params.token);
  if (!opened) return <InvalidLink />;
  // `learned` is a looking aid for fixtures mode only, where no write can mark something outside the person's work.
  const facts = opened.fixtures ? fixtureResearchFacts({ learned: searchParams?.learned === "1" }) : await loadMyResearch(opened.admin, opened.link, opened.today).catch(() => null);
  if (!facts) return <InvalidLink />;
  return (
    <>
      <InvestigatorNav token={params.token} active="research" fixturesNote={opened.fixtures ? FIXTURES_BANNER : null} />
      <ResearchScreen token={params.token} page={buildResearch(facts)} record={recordOn()} />
    </>
  );
}
