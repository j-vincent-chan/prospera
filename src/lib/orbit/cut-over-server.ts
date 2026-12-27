/**
 * The cut-over, on the server: a classic page calls `leadToOrbit` before it
 * loads anything, and a team whose default is Orbit is sent to Orbit's page
 * for the same address. The rule itself is `lib/orbit/cut-over.ts`.
 *
 * For every other team this returns without redirecting, so the classic
 * screens are exactly what they were. The team's value comes from the
 * same one-minute cache the classic navigation reads, so the call costs no
 * database read on most requests.
 *
 * The classic layout asks the same question first (`leadToOrbitBeforeTheFrame`).
 * A page sits inside the layout's loading state, so when only the page asks,
 * a full page load has already sent the classic navigation to the browser by
 * the time the answer is "Orbit": the person sees the classic frame with an
 * empty page, then Orbit. The layout is above that loading state, so its
 * answer goes out as a plain redirect before anything is drawn. The pages
 * still ask, because moving between classic pages does not run the layout
 * again.
 */
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionWorkspace } from "@/lib/auth/session";
import { CLASSIC_COOKIE, SEARCH_HEADER, addressParamsOf, asksForClassic, orbitAddressFor, type AddressParams } from "@/lib/orbit/cut-over";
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

/**
 * For the classic layout: the same rule, from the address the session
 * middleware put in the request headers (`x-pathname`, `x-search`). With
 * either header missing this does nothing and the pages decide, as before.
 */
export async function leadToOrbitBeforeTheFrame(): Promise<void> {
  const h = headers();
  const path = h.get("x-pathname");
  const params = addressParamsOf(h.get(SEARCH_HEADER));
  if (!path || !params) return;
  await leadToOrbit(path, params);
}
