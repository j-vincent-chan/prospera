import type { Metadata } from "next";
import { BriefScreen } from "@/components/orbit/brief/brief-screen";
import { loadBriefPlan } from "@/lib/orbit/brief/load";
import { getOrbitContext } from "@/lib/orbit/context";
import { chosenCommunity, COMMUNITY_PARAM } from "@/lib/orbit/paths";
import type { OrbitPageProps } from "../section-page";

export const metadata: Metadata = { title: "The brief" };
export const dynamic = "force-dynamic";
/** The dry run reads each person's opportunities, a few people at a time. */
export const maxDuration = 60;

/**
 * /orbit/brief: the brief's dry run (plan PR 9). The gate comes first, as on
 * every Orbit page. The page reads and sends nothing.
 */
export default async function BriefPage({ searchParams }: OrbitPageProps) {
  const context = await getOrbitContext();
  const community = chosenCommunity(context.communities, searchParams?.[COMMUNITY_PARAM]);
  const plan = await loadBriefPlan(context);
  return <BriefScreen plan={plan} community={community?.slug ?? null} />;
}
