import type { Metadata } from "next";
import { LandscapeScreen } from "@/components/orbit/landscape/landscape-screen";
import { getOrbitContext } from "@/lib/orbit/context";
import { loadLandscape } from "@/lib/orbit/landscape/load";
import { landscapeViewOf } from "@/lib/orbit/landscape/model";
import { COMMUNITY_PARAM, ORBIT_LABELS, chosenCommunity } from "@/lib/orbit/paths";
import type { OrbitPageProps } from "../section-page";

export const metadata: Metadata = { title: ORBIT_LABELS.landscape };

/**
 * Landscape (spec section 9). The gate comes first, as on every Orbit page:
 * `getOrbitContext` answers 404 for a team without the switch before any
 * record is read.
 *
 * Only the view the address names is read. Nothing on this page writes.
 */
export default async function OrbitLandscapePage({ searchParams }: OrbitPageProps) {
  const context = await getOrbitContext();
  const community = chosenCommunity(context.communities, searchParams?.[COMMUNITY_PARAM]);
  return <LandscapeScreen page={await loadLandscape(context, community?.slug ?? null, landscapeViewOf(searchParams?.view))} />;
}
