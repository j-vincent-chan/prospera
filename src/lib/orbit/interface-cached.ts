/**
 * `teams.interface` for the classic shell, which renders on every navigation
 * and so cannot pay a read each time. Next's data cache keeps each team's
 * answer for a minute, the way `lib/review/badges.ts` keeps the nav counts.
 * The switch is flipped by hand in SQL, outside any request, so nothing
 * revalidates it: the link to Orbit appears within a minute of the flip.
 *
 * This decides only whether the link shows. Whether `/orbit` opens is decided
 * by an uncached read on every Orbit request (`lib/orbit/context.ts`), so
 * switching a team back to classic closes Orbit at once.
 *
 * The cached read uses the service-role client, because a cached function
 * cannot read request cookies, and returns one of two words.
 */
import { unstable_cache } from "next/cache";
import { DEFAULT_TEAM_INTERFACE, loadTeamInterface, type TeamInterface } from "@/lib/orbit/interface";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

export const TEAM_INTERFACE_TAG = "team-interface";

const TTL_SECONDS = 60;

const cachedInterface = unstable_cache(
  async (teamId: string): Promise<TeamInterface> => {
    const admin = createServiceRoleClient();
    if (!admin) return DEFAULT_TEAM_INTERFACE;
    return loadTeamInterface(admin, teamId);
  },
  ["team-interface"],
  { tags: [TEAM_INTERFACE_TAG], revalidate: TTL_SECONDS },
);

/** The switch for a team, for the classic navigation; `classic` for no team or on any failure. Never throws. */
export async function getTeamInterface(teamId: string | null | undefined): Promise<TeamInterface> {
  if (!teamId) return DEFAULT_TEAM_INTERFACE;
  try {
    return await cachedInterface(teamId);
  } catch (e) {
    console.warn(`[orbit] interface: ${e instanceof Error ? e.message : String(e)}`);
    return DEFAULT_TEAM_INTERFACE;
  }
}
