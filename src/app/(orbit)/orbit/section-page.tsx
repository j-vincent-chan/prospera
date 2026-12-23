import { OrbitEmptySection } from "@/components/orbit/orbit-empty-section";
import { getOrbitContext } from "@/lib/orbit/context";
import { chosenCommunity, COMMUNITY_PARAM, type OrbitSectionId } from "@/lib/orbit/paths";

export type OrbitPageProps = { searchParams?: Record<string, string | string[] | undefined> };

/**
 * A section's page while the section is not built: the gate, then the empty
 * state. The gate comes first on every Orbit page. The layout asks the same
 * question, but a page is rendered alongside its layout, not after it, so a
 * page that loaded data without asking would load it for a team that is about
 * to get a 404.
 */
export async function OrbitSectionPage({ section, searchParams }: OrbitPageProps & { section: OrbitSectionId }) {
  const context = await getOrbitContext();
  const community = chosenCommunity(context.communities, searchParams?.[COMMUNITY_PARAM]);
  return <OrbitEmptySection section={section} community={community?.label ?? null} classicAvailable={context.classicAvailable} />;
}
