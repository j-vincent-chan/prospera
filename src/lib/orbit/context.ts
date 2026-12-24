/**
 * Who is looking at Orbit, and whether they may. One answer per request,
 * shared by the Orbit layout and the page under it.
 *
 * The checks are the classic layout's (`app/(app)/layout.tsx`): signed in,
 * has a profile, has a team. Then the switch: a team that is not on
 * `orbit_preview` gets a 404 on every `/orbit` address, as if Orbit were not
 * there. The switch is read fresh on every request, so turning it off closes
 * Orbit at once.
 *
 * Every Orbit page calls this before it loads anything, and so will every
 * Orbit loader: a layout alone is not a gate, because a page's data is
 * fetched whether or not its layout would have shown it.
 *
 * In fixtures mode there is no session and no database: the answer is the
 * invented team (`lib/orbit/fixtures/`).
 */
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { getSessionUser, getSessionWorkspace } from "@/lib/auth/session";
import { loadCommunityOptions } from "@/lib/communities/queries";
import { FIXTURE_COMMUNITIES, FIXTURE_TEAM, FIXTURE_TODAY, FIXTURE_VIEWER } from "@/lib/orbit/fixtures/data";
import { orbitFixtures } from "@/lib/orbit/fixtures/mode";
import { loadTeamInterface, orbitIsDefault, orbitIsOn } from "@/lib/orbit/interface";
import { loadServedIds, servedOf } from "@/lib/orbit/served";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { createClient } from "@/lib/supabase/server";
import type { RoutingRule } from "@/lib/funding-opportunities/receipt-cycles";
import type { HolidayCalendar } from "@/lib/team/types";

export type OrbitCommunity = { id: string; slug: string; label: string };

export type OrbitContext = {
  /** Fixtures mode: invented people, no database, nothing saved or sent. */
  fixtures: boolean;
  team: { id: string; name: string; archived: boolean };
  /** Who is looking. `isAdmin` is the classic screens' own rule: an owner or an admin of the team. */
  viewer: { id: string; isAdmin: boolean };
  /** The holiday list working days are counted on: the team's own routing setting. */
  calendar: HolidayCalendar;
  /** The team's own rule for the day an application is routed to OSR. Null where the team has none. Orbit calls that day "OSR routing", never "internal". */
  routing: RoutingRule | null;
  /** The communities the picker offers, in the order the classic screens list them. For a person with a list of their own, only theirs. */
  communities: OrbitCommunity[];
  /** An owner or admin has chosen which communities this person serves (`lib/orbit/served.ts`). Then `communities` is that list, and a view with none chosen is about those together. */
  ownCommunities?: boolean;
  /** The day the screens count from. The invented world has its own. */
  today: string;
  /** Whether a link to a classic screen can work. False only in fixtures mode with no database configured, where a classic address has nothing to read. */
  classicAvailable: boolean;
  /** Orbit is the team's default (`teams.interface = 'orbit'`), not a preview beside the classic screens. In fixtures mode, set with `ORBIT_FIXTURES_INTERFACE=orbit`. */
  isDefault: boolean;
};

export const getOrbitContext = cache(async (): Promise<OrbitContext> => {
  if (orbitFixtures()) {
    return { fixtures: true, team: { id: FIXTURE_TEAM.id, name: FIXTURE_TEAM.name, archived: false }, viewer: { id: FIXTURE_VIEWER.id, isAdmin: false }, calendar: "ucsf", routing: { days: 5, dayType: "business", holidayCalendar: "ucsf" }, communities: FIXTURE_COMMUNITIES.map((c) => ({ ...c })), today: FIXTURE_TODAY, classicAvailable: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY), isDefault: process.env.ORBIT_FIXTURES_INTERFACE === "orbit" };
  }

  const user = await getSessionUser();
  if (!user) redirect("/login");
  const session = await getSessionWorkspace();
  if (!session) redirect("/login");
  const workspace = session.workspace;
  if (!workspace) redirect("/onboarding");

  const db = createClient();
  const teamInterface = await loadTeamInterface(db, workspace.id);
  if (!orbitIsOn(teamInterface)) notFound();

  const [every, servedIds] = await Promise.all([loadCommunityOptions(db).catch(() => []), loadServedIds(db, workspace.id, user.id).catch(() => null)]);
  const { communities, own } = servedOf(every, servedIds);
  return {
    fixtures: false,
    team: { id: workspace.id, name: workspace.name, archived: workspace.archived },
    viewer: { id: user.id, isAdmin: session.current ? session.current.role !== "member" : false },
    calendar: session.current?.team.routingHolidayCalendar ?? "ucsf",
    routing: session.current ? { days: session.current.team.routingDays, dayType: session.current.team.routingDayType, holidayCalendar: session.current.team.routingHolidayCalendar } : null,
    communities: communities.map((c) => ({ id: c.id, slug: c.slug, label: c.label })),
    ownCommunities: own,
    today: isoToday(),
    classicAvailable: true,
    isDefault: orbitIsDefault(teamInterface),
  };
});
