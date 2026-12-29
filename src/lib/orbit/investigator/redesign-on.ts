import { orbitFixtures } from "@/lib/orbit/fixtures/mode";

/**
 * Whether an account's own pages (`/orbit/me`) are the redesigned
 * Investigator view (investigator plan, step 1).
 *
 *   - unset, or anything else: the pages as they were;
 *   - `ORBIT_INVESTIGATOR_V2=me`: accounts with an Investigator view;
 *   - `ORBIT_INVESTIGATOR_V2=all`: personal links too. The last step of the
 *     plan makes that true. Until then it means the same as `me`, and a
 *     personal link never asks.
 *
 * Fixtures mode shows the redesign, so that it can be looked at, unless the
 * setting is `0`.
 */
export const INVESTIGATOR_V2_ENV = "ORBIT_INVESTIGATOR_V2";

export function investigatorV2On(env: Record<string, string | undefined> = process.env, fixtures: boolean = orbitFixtures()): boolean {
  const value = env[INVESTIGATOR_V2_ENV];
  return fixtures ? value !== "0" : value === "me" || value === "all";
}
