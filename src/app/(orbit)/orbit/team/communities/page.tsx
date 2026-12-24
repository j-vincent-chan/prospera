import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ServedScreen } from "@/components/orbit/team/served-screen";
import { getOrbitContext } from "@/lib/orbit/context";
import { loadServedPage } from "@/lib/orbit/served-load";

export const metadata: Metadata = { title: "Communities each person serves" };

/**
 * Where a team's owner and admins choose which communities each member
 * serves. A member who is neither gets a 404, as if the page were not there.
 * In fixtures mode the page shows invented members, and saves nothing.
 */
export default async function ServedCommunitiesPage() {
  const context = await getOrbitContext();
  if (!context.fixtures && !context.viewer.isAdmin) notFound();
  return <ServedScreen page={await loadServedPage(context)} />;
}
