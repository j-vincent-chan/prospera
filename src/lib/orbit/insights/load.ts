/**
 * Reads Insights, rebuilt (Insights plan). Server only.
 *
 * Only the chosen view is read. Connections is read through the loader the
 * page has today, so the map is the same map, in fixtures mode and on a live
 * site alike. The Briefing has a loader of its own (`briefing-load.ts`).
 * Ahead and the Field read the same facts, so a count or a sentence is the
 * same on all three.
 *
 * Nothing here writes, sends, or calls a model.
 */
import type { OrbitContext } from "@/lib/orbit/context";
import { DEFAULT_AHEAD, type AheadRequest } from "@/lib/orbit/insights/ahead";
import { DEFAULT_BRIEFING, type BriefingRequest } from "@/lib/orbit/insights/briefing";
import { loadBriefingFacts } from "@/lib/orbit/insights/briefing-load";
import { DEFAULT_FIELD, type FieldRequest } from "@/lib/orbit/insights/field";
import { buildInsights, type InsightsPage, type InsightsView } from "@/lib/orbit/insights/model";
import { loadLandscapeFacts } from "@/lib/orbit/landscape/load";
import { buildConnections, type ConnectionsFacts } from "@/lib/orbit/landscape/model";
import { scopeCommunity } from "@/lib/orbit/served";

/** Insights, for one view. The caller has already passed the gate (`getOrbitContext`). */
export async function loadInsights(context: OrbitContext, communitySlug: string | null, view: InsightsView, opts: { request?: BriefingRequest; ahead?: AheadRequest; field?: FieldRequest; show?: string | null } = {}): Promise<InsightsPage> {
  const community = scopeCommunity(context, communitySlug);
  const scope = { today: context.today, community: community ? { label: community.label, slug: community.slug } : null };
  if (view === "briefing") return buildInsights({ ...scope, view, briefing: await loadBriefingFacts(context, communitySlug, opts.show ?? null), request: opts.request ?? DEFAULT_BRIEFING });
  if (view === "ahead") return buildInsights({ ...scope, view, ahead: await loadBriefingFacts(context, communitySlug, opts.show ?? null), request: opts.ahead ?? DEFAULT_AHEAD });
  if (view === "field") return buildInsights({ ...scope, view, field: await loadBriefingFacts(context, communitySlug, opts.show ?? null), request: opts.field ?? DEFAULT_FIELD });
  const facts = (await loadLandscapeFacts(context, communitySlug, "connections")) as ConnectionsFacts;
  return buildInsights({ ...scope, view, connections: buildConnections(facts) });
}
