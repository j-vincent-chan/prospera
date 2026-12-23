/**
 * The Opportunities address (plan, PR 2: "Filters survive reload and can be
 * shared as an address"). Pure, and read by the server and the browser alike,
 * so it reads no environment.
 *
 *   /orbit/opportunities?q=R01+due+before+March&view=all&sort=date&n=50&community=immunox
 *
 * A value at its default is left out, so the plain address is the plain page.
 */
import { DEFAULT_REQUEST, MAX_SHOWN, OPP_SORTS, OPP_VIEWS, PAGE_STEP, type OppRequest, type OppSort, type OppView } from "@/lib/orbit/opportunities/request";
import { QUERY_MAX } from "@/lib/orbit/search/query";
import { COMMUNITY_PARAM, ORBIT_ROOT } from "@/lib/orbit/paths";

export const OPPORTUNITIES_PATH = `${ORBIT_ROOT}/opportunities`;
/** Where the browser asks for results while someone types. */
export const OPPORTUNITIES_SEARCH_PATH = `${OPPORTUNITIES_PATH}/search`;

export { QUERY_MAX };

type Params = Record<string, string | string[] | undefined> | URLSearchParams;

const first = (params: Params, key: string): string => {
  if (params instanceof URLSearchParams) return params.get(key) ?? "";
  const v = params[key];
  return (Array.isArray(v) ? v[0] : v) ?? "";
};

/** Pure. The request an address names. Anything outside the lists falls back to the default, so a mistyped address still opens the page. */
export function readOppRequest(params: Params): OppRequest {
  const view = first(params, "view");
  const sort = first(params, "sort");
  const n = Number.parseInt(first(params, "n"), 10);
  return {
    q: first(params, "q").replace(/\s+/g, " ").trim().slice(0, QUERY_MAX),
    view: (OPP_VIEWS as readonly string[]).includes(view) ? (view as OppView) : DEFAULT_REQUEST.view,
    sort: (OPP_SORTS as readonly string[]).includes(sort) ? (sort as OppSort) : DEFAULT_REQUEST.sort,
    shown: Number.isFinite(n) ? Math.max(PAGE_STEP, Math.min(Math.ceil(n / PAGE_STEP) * PAGE_STEP, MAX_SHOWN)) : PAGE_STEP,
    closed: first(params, "closed") === "1",
  };
}

/** Pure. The query string for a request, without the leading "?". */
export function oppQuery(request: OppRequest, community: string | null): string {
  const params = new URLSearchParams();
  if (request.q.trim()) params.set("q", request.q.trim());
  if (request.view !== DEFAULT_REQUEST.view) params.set("view", request.view);
  if (request.sort !== DEFAULT_REQUEST.sort) params.set("sort", request.sort);
  if (request.shown > PAGE_STEP) params.set("n", String(request.shown));
  if (request.closed) params.set("closed", "1");
  if (community) params.set(COMMUNITY_PARAM, community);
  return params.toString();
}

/** Pure. The address of a request. */
export function oppAddress(request: OppRequest, community: string | null, path: string = OPPORTUNITIES_PATH): string {
  const query = oppQuery(request, community);
  return query ? `${path}?${query}` : path;
}
