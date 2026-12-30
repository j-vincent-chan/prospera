import type { Metadata } from "next";
import { cookies } from "next/headers";
import { TodayScreen } from "@/components/orbit/today/today-screen";
import { OfficeMessagesStrip } from "@/components/orbit/talk/office-messages";
import { loadOfficeDesk } from "@/lib/orbit/talk/load";
import { getOrbitContext } from "@/lib/orbit/context";
import { TodayTabs } from "@/components/orbit/today/today-tabs";
import { countOpenActions } from "@/lib/orbit/morning/load";
import { COMMUNITY_PARAM, ORBIT_LABELS, chosenCommunity } from "@/lib/orbit/paths";
import { loadToday } from "@/lib/orbit/today-load";
import { STRIP_VIEW_COOKIE, stripViewOf } from "@/lib/orbit/today-strip";
import { totalOf } from "@/lib/orbit/today-words";
import type { OrbitPageProps } from "../section-page";

export const metadata: Metadata = { title: `All · ${ORBIT_LABELS.today}` };

/** Fixtures mode only: `?dates=25` draws the strip with that many invented dates, to look at it with none, one or many (`?dates=160` for a day that holds dozens). */
function stripDatesOf(value: string | string[] | undefined): number | null {
  if (typeof value !== "string" || !/^\d{1,3}$/.test(value)) return null;
  return Number(value);
}

/**
 * All: the full list of what needs this person, in order (spec section 2). It
 * was the Today page until the morning brief took that address. The gate comes
 * first, as on every Orbit page: `getOrbitContext` answers 404 for a team
 * without the switch before any record is read.
 *
 * The page is rendered for each request. It reads the team's own records
 * through the loaders Discover and Outreach use, and after a change the
 * screen asks for it again.
 */
export default async function OrbitAllPage({ searchParams }: OrbitPageProps) {
  const context = await getOrbitContext();
  const community = chosenCommunity(context.communities, searchParams?.[COMMUNITY_PARAM]);
  const slug = community?.slug ?? null;
  const day = context.fixtures && typeof searchParams?.day === "string" ? searchParams.day : null;
  const [page, desk, open] = await Promise.all([loadToday(context, slug, { stripDates: context.fixtures ? stripDatesOf(searchParams?.dates) : null, searched: context.fixtures && searchParams?.searched === "1" }), loadOfficeDesk(context, searchParams?.talk), countOpenActions(context, { day })]);
  // The approach opens on the picture this browser last chose: the line, until someone chooses the rings.
  const strip = { today: context.today, view: stripViewOf(cookies().get(STRIP_VIEW_COOKIE)?.value) };
  return (
    <>
      <TodayTabs current="all" community={slug} day={day} all={totalOf(page.counts)} open={open} />
      <TodayScreen page={page} strip={strip} community={slug} messages={<OfficeMessagesStrip talks={desk.talks} unread={desk.state === "unread"} />} showSettled={context.fixtures && searchParams?.settled === "1"} />
    </>
  );
}
