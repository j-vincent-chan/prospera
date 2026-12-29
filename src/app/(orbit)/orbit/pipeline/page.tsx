import type { Metadata } from "next";
import { PipelineScreen } from "@/components/orbit/pipeline/pipeline-screen";
import { getOrbitContext } from "@/lib/orbit/context";
import { COMMUNITY_PARAM, ORBIT_LABELS, chosenCommunity } from "@/lib/orbit/paths";
import { loadPipeline } from "@/lib/orbit/pipeline/load";
import { pipelineViewOf } from "@/lib/orbit/pipeline/model";
import type { OrbitPageProps } from "../section-page";

export const metadata: Metadata = { title: ORBIT_LABELS.pipeline };

/**
 * Pipeline (spec section 9). The gate comes first, as on every Orbit page:
 * `getOrbitContext` answers 404 for a team without the switch before any
 * record is read.
 *
 * The page is rendered for each request. It reads the Outreach board through
 * the board's own loader, so its counts are the board's.
 */
export default async function OrbitPipelinePage({ searchParams }: OrbitPageProps) {
  const context = await getOrbitContext();
  const community = chosenCommunity(context.communities, searchParams?.[COMMUNITY_PARAM]);
  // A looking aid for fixtures mode only: invented later stages, so every column can be seen.
  const later = context.fixtures && searchParams?.later != null;
  return <PipelineScreen page={await loadPipeline(context, community?.slug ?? null, pipelineViewOf(searchParams?.view), { later })} />;
}
