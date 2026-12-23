import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { OpportunityScreen } from "@/components/orbit/opportunity/opportunity-screen";
import { getOrbitContext } from "@/lib/orbit/context";
import { classicOnce } from "@/lib/orbit/cut-over";
import { loadOpportunity } from "@/lib/orbit/opportunity/load";
import { chosenCommunity, COMMUNITY_PARAM, EVIDENCE_PARAM, withCommunity } from "@/lib/orbit/paths";
import type { OrbitPageProps } from "../../section-page";

export const metadata: Metadata = { title: "Opportunity" };

/**
 * One opportunity in Orbit (spec §4 and §5). The gate comes first, as on
 * every Orbit page: `getOrbitContext` answers 404 for a team without the
 * switch before anything about the notice is read.
 *
 * The page is rendered for each request. It reads the team's own records,
 * and after a decision the screen asks for it again.
 */
export default async function OrbitOpportunityPage({ params, searchParams }: OrbitPageProps & { params: { id: string } }) {
  const context = await getOrbitContext();
  const community = chosenCommunity(context.communities, searchParams?.[COMMUNITY_PARAM]);
  const page = await loadOpportunity(context, params.id, community?.slug ?? null);
  if (!page) {
    // Plan PR 11: an old address led here, and Orbit cannot show this notice. The classic page may still hold it, and it answers "not found" itself if not.
    if (context.isDefault && context.classicAvailable) redirect(classicOnce(`/opportunities/${encodeURIComponent(params.id)}`));
    notFound();
  }
  const evidence = searchParams?.[EVIDENCE_PARAM];
  return <OpportunityScreen page={page} listHref={withCommunity("/orbit/opportunities", community?.slug)} initialEvidence={typeof evidence === "string" ? evidence : null} community={community?.slug ?? null} />;
}
