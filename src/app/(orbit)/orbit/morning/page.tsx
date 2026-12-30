import type { Metadata } from "next";
import { MorningScreen } from "@/components/orbit/morning/morning-screen";
import { getOrbitContext } from "@/lib/orbit/context";
import { loadMorningFacts } from "@/lib/orbit/morning/load";
import { buildMorning } from "@/lib/orbit/morning/model";
import { COMMUNITY_PARAM, ORBIT_LABELS, ORBIT_ROOT, chosenCommunity, withCommunity } from "@/lib/orbit/paths";
import type { OrbitPageProps } from "../section-page";

export const metadata: Metadata = { title: ORBIT_LABELS.today };

/**
 * The morning brief, at a preview address nothing links to. `/orbit` is still
 * Today's full list. The gate comes first, as on every Orbit page.
 *
 * It does not stamp the visit that moves "New" forward: only the full list
 * shows everything that is new, so only the full list may say it was seen.
 *
 * In fixtures mode `?day=worked`, `returned` or `clear` shows another
 * invented morning.
 */
export default async function OrbitMorningPage({ searchParams }: OrbitPageProps) {
  const context = await getOrbitContext();
  const community = chosenCommunity(context.communities, searchParams?.[COMMUNITY_PARAM]);
  const slug = community?.slug ?? null;
  const day = searchParams?.day;
  const facts = await loadMorningFacts(context, slug, { day: typeof day === "string" ? day : undefined });
  return <MorningScreen page={buildMorning(facts)} today={context.today} calendar={context.calendar} community={slug} allHref={withCommunity(ORBIT_ROOT, slug)} />;
}
