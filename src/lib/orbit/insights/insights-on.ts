import type { OrbitContext } from "@/lib/orbit/context";

/**
 * Whether Insights is the rebuilt section (Insights plan, step 1). Read the
 * way `profileV2On` reads its setting: off on a live site unless
 * `ORBIT_INSIGHTS_V2=1` is there, on in fixtures mode unless it is `0`.
 *
 * Off means the page as it was, unchanged: five views at the same addresses.
 */
export function insightsV2On(context: Pick<OrbitContext, "fixtures">, env: Record<string, string | undefined> = process.env): boolean {
  return context.fixtures ? env.ORBIT_INSIGHTS_V2 !== "0" : env.ORBIT_INSIGHTS_V2 === "1";
}
