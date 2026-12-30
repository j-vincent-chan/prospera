import type { Metadata } from "next";
import { Suspense } from "react";
import { ActivityScreen } from "@/components/orbit/morning/activity-screen";
import { AllTotal, TodayTabs } from "@/components/orbit/today/today-tabs";
import { getOrbitContext, type OrbitContext } from "@/lib/orbit/context";
import { buildActivity } from "@/lib/orbit/morning/activity";
import { loadActivityFacts } from "@/lib/orbit/morning/load";
import { COMMUNITY_PARAM, chosenCommunity } from "@/lib/orbit/paths";
import { loadToday } from "@/lib/orbit/today-load";
import { totalOf } from "@/lib/orbit/today-words";
import type { OrbitPageProps } from "../section-page";

export const metadata: Metadata = { title: "Activity" };

/** The full list's total. It takes the whole list's records, which this page has no other use for, so it arrives after the page. */
async function ListTotal({ context, community }: { context: OrbitContext; community: string | null }) {
  const total = await loadToday(context, community)
    .then((page) => totalOf(page.counts))
    .catch(() => undefined);
  return <AllTotal community={community} total={total} />;
}

/**
 * Activity: the signed-in person's own record. The gate comes first, as on
 * every Orbit page. The chosen community follows the links and does not
 * narrow the record.
 *
 * In fixtures mode `?day=worked`, `returned` or `clear` shows another
 * invented morning, as on Today.
 */
export default async function OrbitActivityPage({ searchParams }: OrbitPageProps) {
  const context = await getOrbitContext();
  const community = chosenCommunity(context.communities, searchParams?.[COMMUNITY_PARAM])?.slug ?? null;
  const day = context.fixtures && typeof searchParams?.day === "string" ? searchParams.day : null;
  const page = buildActivity(await loadActivityFacts(context, { day: day ?? undefined }), community);
  // A new key each time: a save here then shows at once, and does not wait for the total to be counted again.
  const total = (
    <Suspense key={crypto.randomUUID()} fallback={<AllTotal community={community} />}>
      <ListTotal context={context} community={community} />
    </Suspense>
  );
  return (
    <>
      <TodayTabs current="activity" community={community} day={day} all={total} open={page.open} />
      <ActivityScreen page={page} today={context.today} calendar={context.calendar} />
    </>
  );
}
