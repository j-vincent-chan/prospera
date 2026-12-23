import type { Metadata } from "next";
import { InvalidLink, InvestigatorNav } from "@/components/orbit/investigator/investigator-nav";
import { PursuitsScreen } from "@/components/orbit/investigator/pursuits-screen";
import { fixtureInvestigatorFacts } from "@/lib/orbit/fixtures/investigator";
import { FIXTURES_BANNER } from "@/lib/orbit/fixtures/mode";
import { loadInvestigatorFacts } from "@/lib/orbit/investigator/load";
import { isAnswer } from "@/lib/orbit/investigator/model";
import { openInvestigatorPage } from "@/lib/orbit/investigator/open-page";
import { buildPursuits } from "@/lib/orbit/investigator/pursuits";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pursuits · Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

/** /i/<token>/pursuits: what the person said yes to, and what they put off (spec section 11). It reads only. */
export default async function PursuitsPage({ params, searchParams }: { params: { token: string }; searchParams?: Record<string, string | string[] | undefined> }) {
  const opened = await openInvestigatorPage(params.token);
  if (!opened) return <InvalidLink />;
  // `answered` is a looking aid for fixtures mode only, where no write can produce an answer.
  const answered = typeof searchParams?.answered === "string" && isAnswer(searchParams.answered) ? searchParams.answered : null;
  const facts = opened.fixtures ? fixtureInvestigatorFacts({ answered: answered ?? "interested" }) : await loadInvestigatorFacts(opened.admin, opened.link, opened.today).catch(() => null);
  if (!facts) return <InvalidLink />;
  return (
    <>
      <InvestigatorNav token={params.token} active="pursuits" fixturesNote={opened.fixtures ? FIXTURES_BANNER : null} />
      <PursuitsScreen token={params.token} page={buildPursuits(facts)} />
    </>
  );
}
