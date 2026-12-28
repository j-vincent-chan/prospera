import type { OrbitContext } from "@/lib/orbit/context";

/**
 * Whether a person's page is the redesigned profile (profile plan, step 1).
 * Read the way `peopleAtlasOn` reads its setting: off on a live site unless
 * `ORBIT_PROFILE_V2=1` is there, on in fixtures mode unless it is `0`.
 *
 * Off means the page as it was, unchanged. The redesigned profile is the
 * Atlas-style page rearranged, so it also needs `ORBIT_PEOPLE_ATLAS` on: the
 * page asks both.
 */
export function profileV2On(context: Pick<OrbitContext, "fixtures">, env: Record<string, string | undefined> = process.env): boolean {
  return context.fixtures ? env.ORBIT_PROFILE_V2 !== "0" : env.ORBIT_PROFILE_V2 === "1";
}
