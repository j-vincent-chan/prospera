import type { Metadata } from "next";
import { MorningScreen } from "@/components/orbit/morning/morning-screen";
import { OfficeMessagesStrip } from "@/components/orbit/talk/office-messages";
import { TodayTabs } from "@/components/orbit/today/today-tabs";
import { getOrbitContext } from "@/lib/orbit/context";
import { loadMorningFacts } from "@/lib/orbit/morning/load";
import { buildMorning } from "@/lib/orbit/morning/model";
import { COMMUNITY_PARAM, ORBIT_ALL, ORBIT_LABELS, chosenCommunity, withCommunity } from "@/lib/orbit/paths";
import { loadOfficeDesk } from "@/lib/orbit/talk/load";
import { buildToday } from "@/lib/orbit/today";
import { totalOf } from "@/lib/orbit/today-words";
import type { OrbitPageProps } from "./section-page";

export const metadata: Metadata = { title: ORBIT_LABELS.today };

/**
 * Today: the morning brief, a few decisions from the full list
 * (`/orbit/all`). The gate comes first, as on every Orbit page:
 * `getOrbitContext` answers 404 for a team without the switch before any
 * record is read.
 *
 * It does not stamp the visit that moves "New" forward: only the full list
 * shows everything that is new, so only the full list may say it was seen.
 *
 * In fixtures mode `?day=worked`, `returned` or `clear` shows another
 * invented morning.
 */
export default async function OrbitTodayPage({ searchParams }: OrbitPageProps) {
  const context = await getOrbitContext();
  const slug = chosenCommunity(context.communities, searchParams?.[COMMUNITY_PARAM])?.slug ?? null;
  const day = context.fixtures && typeof searchParams?.day === "string" ? searchParams.day : null;
  const [facts, desk] = await Promise.all([loadMorningFacts(context, slug, { day: day ?? undefined }), loadOfficeDesk(context, searchParams?.talk)]);
  const page = buildMorning(facts);
  return (
    <>
      <TodayTabs current="today" community={slug} day={day} all={totalOf(buildToday(facts.full).counts)} open={page.openActions} />
      <MorningScreen page={page} today={context.today} calendar={context.calendar} community={slug} allHref={withCommunity(ORBIT_ALL, slug)} messages={<OfficeMessagesStrip talks={desk.talks} unread={desk.state === "unread"} />} />
    </>
  );
}
