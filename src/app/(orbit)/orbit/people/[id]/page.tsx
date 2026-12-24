import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { PersonAtlasScreen } from "@/components/orbit/people/person-atlas-screen";
import { PersonLinkSection } from "@/components/orbit/people/person-link";
import { PersonScreen } from "@/components/orbit/people/person-screen";
import { getOrbitContext } from "@/lib/orbit/context";
import { classicOnce } from "@/lib/orbit/cut-over";
import { loadPersonLink } from "@/lib/orbit/investigator/strategist";
import { chosenCommunity, COMMUNITY_PARAM } from "@/lib/orbit/paths";
import { loadPerson } from "@/lib/orbit/people/load";
import { personTabOf } from "@/lib/orbit/people/research";
import { loadResearch, peopleAtlasOn } from "@/lib/orbit/people/research-load";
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
  // The Atlas-style page (owner's request, 2026-12-24) shows only where its switch is on. A person Atlas does not hold gets the same page with no research record.
  if (peopleAtlasOn(context)) {
    const research = await loadResearch(context, params.id, page.name, community?.slug ?? null);
    return (
      <PersonAtlasScreen key={params.id} page={page} research={research.state === "ready" ? research.view : null} missing={research.state === "ready" ? undefined : research.state} tab={personTabOf(searchParams?.tab)} community={community?.slug ?? null}>
        <PersonLinkSection investigatorId={params.id} firstName={page.firstName} link={link} />
      </PersonAtlasScreen>
    );
  }
  return (
    <>
      <PersonScreen page={page} community={community?.slug ?? null} />
      <PersonLinkSection investigatorId={params.id} firstName={page.firstName} link={link} />
    </>
  );
}
