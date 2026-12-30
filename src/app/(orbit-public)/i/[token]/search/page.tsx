import type { Metadata } from "next";
import { linkPage } from "@/components/orbit/investigator/link-page";
import { InvalidLink, InvestigatorNav } from "@/components/orbit/investigator/investigator-nav";
import { SearchScreen } from "@/components/orbit/investigator/search-screen";
import { fixtureInvestigatorFacts } from "@/lib/orbit/fixtures/investigator";
import { FIXTURES_BANNER } from "@/lib/orbit/fixtures/mode";
import { linksV2On } from "@/lib/orbit/investigator/redesign-on";
import { openInvestigatorPage } from "@/lib/orbit/investigator/open-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Search · Prospera", robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer" };

/**
 * /i/<token>/search: everything open, matched to the person or not (spec
 * section 11). The page itself reads only the office's name. A search is a
 * request the person makes from it, with the words in the request's body.
 */
export default async function SearchPage({ params }: { params: { token: string } }) {
  if (linksV2On()) return linkPage(params.token, ["search"], undefined);
  const opened = await openInvestigatorPage(params.token);
  if (!opened) return <InvalidLink />;
  let office: string | null;
  if (opened.fixtures) office = fixtureInvestigatorFacts().office;
  else {
    const { data } = await opened.admin.from("teams").select("name").eq("id", opened.link.teamId).maybeSingle();
    office = (data as { name: string } | null)?.name ?? null;
  }
  if (!office) return <InvalidLink />;
  return (
    <>
      <InvestigatorNav token={params.token} active="search" fixturesNote={opened.fixtures ? FIXTURES_BANNER : null} />
      <SearchScreen token={params.token} office={office} />
    </>
  );
}
