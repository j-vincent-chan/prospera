/**
 * The per-team switch `teams.interface` (Orbit plan, PR 1). `classic` is the
 * current interface and the default; `orbit_preview` adds the Orbit preview
 * under `/orbit` beside it and one link to it in the classic navigation.
 *
 * Read the way `loadTeamFitEngine` reads `teams.fit_engine`: anything that
 * cannot name a team, a value outside the list, or a database without the
 * column (the migration not applied yet) is `classic`. So the code deploys
 * ahead of the migration and a flip for one team changes nothing for another.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { FLAG_UNAVAILABLE } from "@/lib/fit/flag";

export const TEAM_INTERFACES = ["classic", "orbit_preview"] as const;

export type TeamInterface = (typeof TEAM_INTERFACES)[number];

export const DEFAULT_TEAM_INTERFACE: TeamInterface = "classic";

/** The migration that adds the column, for messages that name it. */
export const TEAM_INTERFACE_MIGRATION = "20261223100000_teams_interface.sql";

export const isTeamInterface = (v: unknown): v is TeamInterface => typeof v === "string" && (TEAM_INTERFACES as readonly string[]).includes(v);

/** Pure. Whether a team on this value may open `/orbit` and sees the link to it. */
export const orbitIsOn = (v: TeamInterface): boolean => v === "orbit_preview";

/** The switch for one team; `classic` for no team, an unknown team, a value outside the list, or a database without the column. Never throws. */
export async function loadTeamInterface(db: SupabaseClient, teamId: string | null | undefined): Promise<TeamInterface> {
  if (!teamId) return DEFAULT_TEAM_INTERFACE;
  const { data, error } = await db.from("teams").select("interface").eq("id", teamId).maybeSingle();
  if (error) {
    if (!FLAG_UNAVAILABLE.test(error.message)) console.warn(`[orbit] teams.interface read failed: ${error.message}`);
    return DEFAULT_TEAM_INTERFACE;
  }
  const value = (data as { interface?: unknown } | null)?.interface;
  return isTeamInterface(value) ? value : DEFAULT_TEAM_INTERFACE;
}
