import type { Metadata } from "next";
import Link from "next/link";
import { PeopleScreen } from "@/components/orbit/people/people-screen";
import { getOrbitContext } from "@/lib/orbit/context";
import { chosenCommunity, COMMUNITY_PARAM, withCommunity } from "@/lib/orbit/paths";
import { loadPeople } from "@/lib/orbit/people/load";
import type { OrbitPageProps } from "../section-page";

export const metadata: Metadata = { title: "People" };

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
  return (
    <>
      <PeopleScreen page={await loadPeople(context, community?.slug ?? null)} />
      <p className="mx-auto mb-0 mt-8 w-full max-w-[1380px] border-t border-orbit-rule pt-4 text-[14.5px] text-orbit-text">
        <Link href={withCommunity("/orbit/brief", community?.slug)} className="inline-flex min-h-[44px] items-center font-semibold text-orbit-blue hover:text-orbit-blue hover:underline hover:underline-offset-4">
          The brief: who would get what, and why
        </Link>
      </p>
    </>
  );
}
