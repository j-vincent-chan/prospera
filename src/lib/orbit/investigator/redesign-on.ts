import { orbitFixtures } from "@/lib/orbit/fixtures/mode";
import { OWN_ACCOUNT } from "@/lib/orbit/links/paths";

/**
 * Whether an investigator's pages are the redesigned Investigator view
 * (investigator plan, steps 1 and 10).
 *
 *   - unset, or anything else: the pages as they were;
 *   - `ORBIT_INVESTIGATOR_V2=me`: accounts with an Investigator view;
 *   - `ORBIT_INVESTIGATOR_V2=all`: personal links (`/i/<token>`) too.
 *
 * Fixtures mode shows the redesign everywhere, so that it can be looked at,
 * unless the setting is `0` (nowhere) or `me` (not on a personal link).
 */
export const INVESTIGATOR_V2_ENV = "ORBIT_INVESTIGATOR_V2";

export function investigatorV2On(env: Record<string, string | undefined> = process.env, fixtures: boolean = orbitFixtures()): boolean {
  const value = env[INVESTIGATOR_V2_ENV];
  return fixtures ? value !== "0" : value === "me" || value === "all";
}

/** The same for the pages behind a personal link. */
export function linksV2On(env: Record<string, string | undefined> = process.env, fixtures: boolean = orbitFixtures()): boolean {
  const value = env[INVESTIGATOR_V2_ENV];
  return fixtures ? value !== "0" && value !== "me" : value === "all";
}

/** For an action, which is told whose pages it was pressed on: the signed-in person's own, or a personal link's. */
export const redesignedFor = (token: string): boolean => (token === OWN_ACCOUNT ? investigatorV2On() : linksV2On());
