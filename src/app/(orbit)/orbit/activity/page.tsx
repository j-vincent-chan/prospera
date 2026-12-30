import type { Metadata } from "next";
import { ActivityScreen } from "@/components/orbit/morning/activity-screen";
import { getOrbitContext } from "@/lib/orbit/context";
import { buildActivity } from "@/lib/orbit/morning/activity";
import { loadActivityFacts } from "@/lib/orbit/morning/load";
import { COMMUNITY_PARAM, chosenCommunity } from "@/lib/orbit/paths";
import type { OrbitPageProps } from "../section-page";

export const metadata: Metadata = { title: "Activity" };

/**
 * Activity: the signed-in person's own record, at an address nothing links to
 * yet. The gate comes first, as on every Orbit page. The chosen community
 * follows the links and does not narrow the record.
 *
 * In fixtures mode it follows `?day=worked`; `returned`, `start` and `clear`
 * show the other invented mornings.
 */
export default async function OrbitActivityPage({ searchParams }: OrbitPageProps) {
  const context = await getOrbitContext();
  const community = chosenCommunity(context.communities, searchParams?.[COMMUNITY_PARAM]);
  const day = searchParams?.day;
  const facts = await loadActivityFacts(context, { day: typeof day === "string" ? day : undefined });
  return <ActivityScreen page={buildActivity(facts, community?.slug ?? null)} today={context.today} calendar={context.calendar} />;
}
