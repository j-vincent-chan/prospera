/**
 * The cut-over, on the server: a classic page calls `leadToOrbit` before it
 * loads anything, and a team whose default is Orbit is sent to Orbit's page
 * for the same address. The rule itself is `lib/orbit/cut-over.ts`.
 *
 * For every other team this returns without redirecting, so the classic
 * screens are exactly what they were. The team's value comes from the
 * same one-minute cache the classic navigation reads, so the call costs no
 * database read on most requests.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionWorkspace } from "@/lib/auth/session";
import { CLASSIC_COOKIE, asksForClassic, orbitAddressFor, type AddressParams } from "@/lib/orbit/cut-over";
import { orbitIsDefault } from "@/lib/orbit/interface";
import { getTeamInterface } from "@/lib/orbit/interface-cached";

export async function leadToOrbit(path: string, params?: AddressParams | null): Promise<void> {
  if (asksForClassic(params)) return;
  const target = orbitAddressFor(path, params);
  if (!target) return;
  if (cookies().get(CLASSIC_COOKIE)) return;
  const session = await getSessionWorkspace();
  const teamId = session?.workspace?.id;
  if (!teamId) return;
  if (!orbitIsDefault(await getTeamInterface(teamId))) return;
  redirect(target);
}
