import { getOrbitContext } from "@/lib/orbit/context";
import { readOppRequest } from "@/lib/orbit/opportunities/address";
import { loadOpportunities } from "@/lib/orbit/opportunities/load";
import { chosenCommunity, COMMUNITY_PARAM } from "@/lib/orbit/paths";

export const dynamic = "force-dynamic";

/**
 * Results for the Opportunities search, as data (plan, PR 2: "Typing never
 * waits on a full page load"). The screen asks here while someone types, and
 * gets exactly what the page's own first render would have shown for the
 * same address.
 *
 * The gate comes first, as on every Orbit page: signed in, on a team with
 * Orbit turned on. A team without it gets a 404 here too. Nothing is
 * written, and the answer is never stored by a browser or a proxy.
 */
export async function GET(request: Request) {
  const context = await getOrbitContext();
  const params = new URL(request.url).searchParams;
  const community = chosenCommunity(context.communities, params.get(COMMUNITY_PARAM));
  const payload = await loadOpportunities(context, readOppRequest(params), community?.slug ?? null);
  return Response.json(payload, { headers: { "Cache-Control": "private, no-store" } });
}
