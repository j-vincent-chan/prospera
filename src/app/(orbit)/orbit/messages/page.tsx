import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OfficeMessagesScreen } from "@/components/orbit/talk/office-messages";
import { getOrbitContext } from "@/lib/orbit/context";
import { loadOfficeDesk } from "@/lib/orbit/talk/load";
import { ABOUT_PARAM, WITH_PARAM } from "@/lib/orbit/talk/words";
import type { OrbitPageProps } from "../section-page";

export const metadata: Metadata = { title: "Messages" };
export const dynamic = "force-dynamic";

/**
 * /orbit/messages: what investigators wrote to this office (investigator
 * plan, step 9). The gate comes first, as on every Orbit page. There is no
 * such page where messages are not kept. Opening it records nothing.
 */
export default async function OfficeMessagesPage({ searchParams }: OrbitPageProps) {
  const context = await getOrbitContext();
  const desk = await loadOfficeDesk(context, searchParams?.talk ?? "1");
  if (desk.state === "none") notFound();
  const named = desk.talks.find((t) => t.investigatorId === searchParams?.[WITH_PARAM] && t.opportunityId === searchParams?.[ABOUT_PARAM]);
  return <OfficeMessagesScreen talks={desk.talks} shown={named ?? desk.talks[0] ?? null} unread={desk.state === "unread"} />;
}
