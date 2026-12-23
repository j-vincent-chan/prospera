import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { PersonLinkSection } from "@/components/orbit/people/person-link";
import { PersonScreen } from "@/components/orbit/people/person-screen";
import { getOrbitContext } from "@/lib/orbit/context";
import { classicOnce } from "@/lib/orbit/cut-over";
import { loadPersonLink } from "@/lib/orbit/investigator/strategist";
import { chosenCommunity, COMMUNITY_PARAM } from "@/lib/orbit/paths";
import { loadPerson } from "@/lib/orbit/people/load";
import type { OrbitPageProps } from "../../section-page";

export const metadata: Metadata = { title: "Person" };

/** Fixtures mode only: `?papers=5` trims the invented publication record, to look at the page of someone with too few papers to draw. */
function papersOf(value: string | string[] | undefined): number | null {
  if (typeof value !== "string" || !/^\d{1,3}$/.test(value)) return null;
  return Number(value);
}

/**
 * One person in Orbit (spec sections 7 and 8). The gate comes first, as on
 * every Orbit page: `getOrbitContext` answers 404 for a team without the
 * switch before anything about the person is read.
 *
 * The page is rendered for each request. It reads the person's records and
 * the team's own, and after a note is saved the screen asks for it again.
 */
export default async function OrbitPersonPage({ params, searchParams }: OrbitPageProps & { params: { id: string } }) {
  const context = await getOrbitContext();
  if (!z.string().uuid().safeParse(params.id).success) notFound();
  const community = chosenCommunity(context.communities, searchParams?.[COMMUNITY_PARAM]);
  const page = await loadPerson(context, params.id, community?.slug ?? null, { papers: context.fixtures ? papersOf(searchParams?.papers) : null });
  if (!page) {
    // Plan PR 11: an old address led here, and Orbit cannot show this person. The classic profile may still hold them, and it answers "not found" itself if not.
    if (context.isDefault && context.classicAvailable) redirect(classicOnce(`/investigators/${params.id}`));
    notFound();
  }
  const link = await loadPersonLink(context, params.id, community?.slug ?? null);
  return (
    <>
      <PersonScreen page={page} community={community?.slug ?? null} />
      <PersonLinkSection investigatorId={params.id} firstName={page.firstName} link={link} />
    </>
  );
}
