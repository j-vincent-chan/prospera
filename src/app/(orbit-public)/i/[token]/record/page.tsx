import type { Metadata } from "next";
import { linkPage } from "@/components/orbit/investigator/link-page";
import { InvalidLink, InvestigatorNav } from "@/components/orbit/investigator/investigator-nav";
import { RecordScreen } from "@/components/orbit/investigator/record-screen";
import { FIXTURES_BANNER } from "@/lib/orbit/fixtures/mode";
import { fixtureRecordFacts } from "@/lib/orbit/fixtures/record";
import { linksV2On } from "@/lib/orbit/investigator/redesign-on";
import { openInvestigatorPage } from "@/lib/orbit/investigator/open-page";
import { loadRecordFacts } from "@/lib/orbit/record/load";
import { buildRecordPage } from "@/lib/orbit/record/model";
import { recordOn } from "@/lib/orbit/record/on";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
export const generateMetadata = (): Metadata => ({ title: linksV2On() ? "My record · Prospera" : "Your record · Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" });

/**
 * /i/<token>/record: the person's own papers, grants and studies, and a way
 * to say what is wrong with one (profile spec, section 12). With the page's
 * setting off this address opens nothing, like any link that does not open.
 */
export default async function RecordPage({ params, searchParams }: { params: { token: string }; searchParams?: Record<string, string | string[] | undefined> }) {
  if (linksV2On()) return linkPage(params.token, ["record"], searchParams);
  if (!recordOn()) return <InvalidLink />;
  const opened = await openInvestigatorPage(params.token);
  if (!opened) return <InvalidLink />;
  // `changes=1` is a looking aid for fixtures mode only, where no write can be made: the page after a few invented changes.
  const facts = opened.fixtures ? fixtureRecordFacts({ changes: searchParams?.changes === "1" }) : await loadRecordFacts(opened.admin, opened.link, opened.today).catch(() => null);
  if (!facts) return <InvalidLink />;
  return (
    <>
      <InvestigatorNav token={params.token} active="record" fixturesNote={opened.fixtures ? FIXTURES_BANNER : null} />
      <RecordScreen token={params.token} page={buildRecordPage(facts)} />
    </>
  );
}
