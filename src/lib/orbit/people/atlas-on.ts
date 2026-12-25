import type { OrbitContext } from "@/lib/orbit/context";

/**
 * Whether Orbit reads people's research records from Atlas: the People pages,
 * and the award years on a notice and in Landscape. Off on a live site unless
 * the setting is there. In its own file so any loader can ask.
 */
export function peopleAtlasOn(context: Pick<OrbitContext, "fixtures">, env: Record<string, string | undefined> = process.env): boolean {
  return context.fixtures ? env.ORBIT_PEOPLE_ATLAS !== "0" : env.ORBIT_PEOPLE_ATLAS === "1";
}
