import type { Metadata } from "next";
import Link from "next/link";
import { PeopleAtlasScreen } from "@/components/orbit/people/people-atlas-screen";
import { PeopleScreen } from "@/components/orbit/people/people-screen";
import { getOrbitContext } from "@/lib/orbit/context";
import { COMMUNITY_PARAM, ORBIT_LABELS, chosenCommunity, withCommunity } from "@/lib/orbit/paths";
import { loadPeople } from "@/lib/orbit/people/load";
import { withResearch } from "@/lib/orbit/people/research";
import { loadPeopleResearch, peopleAtlasOn } from "@/lib/orbit/people/research-load";
import type { OrbitPageProps } from "../section-page";

export const metadata: Metadata = { title: ORBIT_LABELS.people };

/**
 * People (spec section 7). The gate comes first, as on every Orbit page:
 * `getOrbitContext` answers 404 for a team without the switch before any
 * record is read.
 *
 * The page is rendered for each request. It reads the directory and the
 * team's own records through the loaders the classic screens use.
 */
export default async function OrbitPeoplePage({ searchParams }: OrbitPageProps) {
  const context = await getOrbitContext();
  const community = chosenCommunity(context.communities, searchParams?.[COMMUNITY_PARAM]);
  // The Atlas-style list (owner's request, 2026-12-24) shows only where its switch is on. Everywhere else the list is as it was.
  const atlas = peopleAtlasOn(context);
  const [page, research] = await Promise.all([loadPeople(context, community?.slug ?? null), atlas ? loadPeopleResearch(context) : null]);
  return (
    <>
      {atlas ? <PeopleAtlasScreen page={page} rows={withResearch(page.rows, research!.research)} atlasRead={research!.read} /> : <PeopleScreen page={page} />}
      <p className="mx-auto mb-0 mt-8 w-full max-w-[1380px] border-t border-orbit-rule pt-4 text-[14.5px] text-orbit-text">
        <Link href={withCommunity("/orbit/brief", community?.slug)} className="inline-flex min-h-[44px] items-center font-semibold text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4">
          The brief: who would get what, and why
        </Link>
      </p>
    </>
  );
}
