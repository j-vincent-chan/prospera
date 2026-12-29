import type { Metadata } from "next";
import { OpportunitiesScreen } from "@/components/orbit/opportunities/opportunities-screen";
import { getOrbitContext } from "@/lib/orbit/context";
import { readOppRequest } from "@/lib/orbit/opportunities/address";
import { loadOpportunities } from "@/lib/orbit/opportunities/load";
import { COMMUNITY_PARAM, ORBIT_LABELS, chosenCommunity } from "@/lib/orbit/paths";
import type { OrbitPageProps } from "../section-page";

export const metadata: Metadata = { title: ORBIT_LABELS.opportunities };

/**
 * Orbit's Opportunities (spec §3). The gate comes first, as on every Orbit
 * page. Then one load answers the address: the view, the order, the search
 * and how many rows, so a reload or a shared link opens what was on screen.
 *
 * After this first render the screen asks `./search` for each change. Both
 * go through `loadOpportunities`, so they can never disagree.
 */
export default async function OrbitOpportunitiesPage({ searchParams }: OrbitPageProps) {
  const context = await getOrbitContext();
  const community = chosenCommunity(context.communities, searchParams?.[COMMUNITY_PARAM]);
  const payload = await loadOpportunities(context, readOppRequest(searchParams ?? {}), community?.slug ?? null);
  return (
    <OpportunitiesScreen
      initial={payload}
      community={community ? { slug: community.slug, label: community.label } : null}
      // An invented notice has no classic page to open.
      noticeLinks={context.classicAvailable && !context.fixtures}
    />
  );
}
