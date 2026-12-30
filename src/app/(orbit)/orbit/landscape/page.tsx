import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { InsightsScreen } from "@/components/orbit/insights/insights-screen";
import { LandscapeScreen } from "@/components/orbit/landscape/landscape-screen";
import { getOrbitContext } from "@/lib/orbit/context";
import { readAheadRequest } from "@/lib/orbit/insights/ahead";
import { readBriefingRequest } from "@/lib/orbit/insights/briefing";
import { readFieldRequest } from "@/lib/orbit/insights/field";
import { insightsV2On } from "@/lib/orbit/insights/insights-on";
import { loadInsights } from "@/lib/orbit/insights/load";
import { insightsViewOf, movedTo } from "@/lib/orbit/insights/model";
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
 * Only the view the address names is read, and drawing the page writes
 * nothing. What writes is a press in the Briefing or Ahead, and the note of
 * what the Briefing showed, which the browser sends once it is on screen.
 *
 * With `ORBIT_INSIGHTS_V2` on, the section is the rebuilt Insights, and an
 * address of one of the earlier views leads to the view that took its place.
 */
export default async function OrbitLandscapePage({ searchParams }: OrbitPageProps) {
  const context = await getOrbitContext();
  const community = chosenCommunity(context.communities, searchParams?.[COMMUNITY_PARAM]);
  const slug = community?.slug ?? null;
  if (insightsV2On(context)) {
    const moved = movedTo(searchParams?.view, slug);
    if (moved) redirect(moved);
    const show = searchParams?.show;
    return <InsightsScreen page={await loadInsights(context, slug, insightsViewOf(searchParams?.view), { request: readBriefingRequest(searchParams), ahead: readAheadRequest(searchParams), field: readFieldRequest(searchParams), show: typeof show === "string" ? show : null })} />;
  }
  return <LandscapeScreen page={await loadLandscape(context, slug, landscapeViewOf(searchParams?.view))} />;
}
