/**
 * Reads Insights, rebuilt (Insights plan, step 1). Server only.
 *
 * Only the chosen view is read. Connections is read through the loader the
 * page has today, so the map is the same map, in fixtures mode and on a live
 * site alike. The Briefing and Ahead read nothing yet: their facts come with
 * steps 2 and 3.
 *
 * Nothing here writes, sends, or calls a model.
 */
import type { OrbitContext } from "@/lib/orbit/context";
import { buildInsights, type InsightsPage, type InsightsView } from "@/lib/orbit/insights/model";
import { loadLandscapeFacts } from "@/lib/orbit/landscape/load";
import { buildConnections, type ConnectionsFacts } from "@/lib/orbit/landscape/model";
import { scopeCommunity } from "@/lib/orbit/served";

/** Insights, for one view. The caller has already passed the gate (`getOrbitContext`). */
export async function loadInsights(context: OrbitContext, communitySlug: string | null, view: InsightsView): Promise<InsightsPage> {
  const community = scopeCommunity(context, communitySlug);
  const scope = { today: context.today, community: community ? { label: community.label, slug: community.slug } : null };
  if (view !== "connections") return buildInsights({ ...scope, view });
  const facts = (await loadLandscapeFacts(context, communitySlug, "connections")) as ConnectionsFacts;
  return buildInsights({ ...scope, view, connections: buildConnections(facts) });
}
