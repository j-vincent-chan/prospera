/**
 * The guard every Orbit server action passes before it writes: a member of
 * the team (`requireTeamRole`, as every team action), on a team that has
 * Orbit turned on. A page behind the switch is not enough, because an action
 * can be called without its page.
 */
import { loadTeamInterface, orbitIsOn } from "@/lib/orbit/interface";
import { requireTeamRole } from "@/lib/team/require-team";
import type { TeamRole } from "@/lib/team/types";

export const ORBIT_OFF_MESSAGE = "Orbit is not turned on for this team.";

export async function requireOrbit(minRole: TeamRole = "member"): Promise<Awaited<ReturnType<typeof requireTeamRole>>> {
  const guard = await requireTeamRole(minRole);
  if (!guard.ok) return guard;
  if (!orbitIsOn(await loadTeamInterface(guard.session, guard.actor.teamId))) return { ok: false, error: ORBIT_OFF_MESSAGE };
  return guard;
}
