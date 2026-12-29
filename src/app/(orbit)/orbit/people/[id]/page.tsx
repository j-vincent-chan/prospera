import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { PersonAtlasScreen } from "@/components/orbit/people/person-atlas-screen";
import { PersonLinkSection } from "@/components/orbit/people/person-link";
import { PersonProfileScreen } from "@/components/orbit/people/person-profile-screen";
import { PersonScreen } from "@/components/orbit/people/person-screen";
import { loadPersonConnections } from "@/lib/orbit/connections/load";
import { getOrbitContext } from "@/lib/orbit/context";
import { classicOnce } from "@/lib/orbit/cut-over";
import { loadPersonLink } from "@/lib/orbit/investigator/strategist";
import { chosenCommunity, COMMUNITY_PARAM } from "@/lib/orbit/paths";
import { buildCareer, offeredNotices } from "@/lib/orbit/people/career";
import { buildDirection } from "@/lib/orbit/people/direction";
import { buildFunding } from "@/lib/orbit/people/funding";
import { loadPerson } from "@/lib/orbit/people/load";
import { buildPapers, listedNotices } from "@/lib/orbit/people/papers";
import { buildProfile, ownFunding, profileTabOf } from "@/lib/orbit/people/profile";
import { loadProfileExtras, loadRaiseFacts, profileV2On } from "@/lib/orbit/people/profile-load";
import { groupToRaise } from "@/lib/orbit/people/raise";
import { personTabOf } from "@/lib/orbit/people/research";
import { loadResearch, peopleAtlasOn } from "@/lib/orbit/people/research-load";
import type { OrbitPageProps } from "../../section-page";

export const metadata: Metadata = { title: "Person" };

/** Fixtures mode only: `?papers=5` trims the invented publication record, and `?papers=600` makes it up to that many, to look at the page of someone with very few papers and of someone with very many. */
function papersOf(value: string | string[] | undefined): number | null {
  if (typeof value !== "string" || !/^\d{1,3}$/.test(value)) return null;
  return Number(value);
}

/** Fixtures mode only: `?as=<an Atlas id>` puts someone from the file named by `ORBIT_FIXTURES_NET_FILE` at the centre of the Connections map, to look at a map at full size. */
function standInOf(value: string | string[] | undefined): string | null {
  return typeof value === "string" && /^[\w.:-]{1,120}$/.test(value) ? value : null;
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
    const standIn = context.fixtures ? standInOf(searchParams?.as) : null;
    // The redesigned profile (profile plan, step 1) shows only where its own setting is on as well. Off, the page below is exactly as it was.
    if (profileV2On(context)) {
      const tab = profileTabOf(searchParams?.tab);
      const [research, extras, raiseFacts, connections] = await Promise.all([
        loadResearch(context, params.id, page.name, { colors: "profile", papers: context.fixtures ? papersOf(searchParams?.papers) : null, correctedBy: page.firstName, changes: context.fixtures && searchParams?.changes === "1" }),
        loadProfileExtras(context, page),
        loadRaiseFacts(context, page, community?.slug ?? null),
        tab === "connections" || standIn ? loadPersonConnections(context, params.id, community?.slug ?? null, standIn) : undefined,
      ]);
      const view = research.state === "ready" ? research.view : null;
      const profile = buildProfile({ page, research: view, missing: research.state === "ready" ? undefined : research.state, today: context.today, calendar: context.calendar, readings: extras.readings, read: extras.read });
      // What to raise: the open notices in groups by need, with the general NIH notices in their own group.
      const grants = view ? view.grants.rows : null;
      const own = ownFunding(grants, context.today);
      const raise = groupToRaise({ firstName: page.firstName, today: context.today, rows: page.open.rows, general: raiseFacts.general, funding: own, grants });
      // The notices in the list, with the papers, awards and trials each one's stored answer cites.
      const listed = listedNotices(raise, raiseFacts.cites, raiseFacts.citedRecords);
      // The Research section's papers: which of them those answers cite, and which to read first.
      const papers = view ? buildPapers({ research: view, listed, firstName: page.firstName }) : null;
      // Funding and trials: the person's own grants apart from the programs they help run, from the same reading of the awards as the header.
      const funding = view ? buildFunding({ research: view, listed, firstName: page.firstName, today: context.today, funding: own }) : null;
      // The career line on Overview, and the notice the address asks the record to be read against: one in this person's list, or none.
      const asked = typeof searchParams?.notice === "string" && listed.some((n) => n.opportunityId === searchParams.notice) ? searchParams.notice : null;
      const career = view ? buildCareer({ research: view, listed, offered: offeredNotices(raise), chosen: asked, firstName: page.firstName, today: context.today, funding: own }) : null;
      const direction = view ? buildDirection({ research: view, firstName: page.firstName, today: context.today }) : null;
      // An older address that named papers or trials lands on that part of its new section.
      const named = searchParams?.tab;
      return (
        <PersonProfileScreen key={params.id} page={page} research={view} profile={profile} tab={tab} anchor={named === "papers" || named === "trials" ? named : null} community={community?.slug ?? null} connections={connections} mapFingerprint={research.state === "ready" ? research.atlasFingerprint : undefined} raise={raise} made={raiseFacts.made} leftOut={raiseFacts.leftOut} leftOutMore={raiseFacts.leftOutMore} papers={papers} funding={funding} career={career} direction={direction} notice={asked} corrected={research.state === "ready" ? (research.corrected ?? []) : []}>
          <PersonLinkSection investigatorId={params.id} firstName={page.firstName} link={link} />
        </PersonProfileScreen>
      );
    }
    const tab = personTabOf(searchParams?.tab);
    // The Connections map is read only where the page opens on its tab. Opened later, the screen asks for it then.
    const [research, connections] = await Promise.all([
      loadResearch(context, params.id, page.name),
      tab === "connections" || standIn ? loadPersonConnections(context, params.id, community?.slug ?? null, standIn) : undefined,
    ]);
    return (
      <PersonAtlasScreen key={params.id} page={page} research={research.state === "ready" ? research.view : null} missing={research.state === "ready" ? undefined : research.state} tab={tab} community={community?.slug ?? null} connections={connections}>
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
