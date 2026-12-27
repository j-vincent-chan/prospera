/**
 * The cut-over (Orbit plan, PR 11): what happens to the classic addresses for
 * a team whose `teams.interface` is `orbit`.
 *
 * Pure, and read by the session middleware, so this file imports nothing that
 * needs a request.
 *
 * The rule, in one place:
 *
 *   - An old address that Orbit can show leads to Orbit: the five screens and
 *     the pages for one opportunity and one person.
 *   - An old address that carries a filter, a saved search or anything else
 *     Orbit's page would not understand stays on the classic screen. A link in
 *     a digest or a bookmark never opens the wrong list.
 *   - Everything Orbit has no screen for (Calendar, the Proposal Library,
 *     Reports, Settings, Team, the audit pages) stays where it is.
 *   - `/r/`, `/biosketch/`, `/i/`, the calendar feed and every `/api/` address
 *     are not classic screens at all, and are never touched.
 *
 * Classic stays available for one release. Two ways in:
 *
 *   - `?classic=1` shows that one classic page and changes nothing else. Orbit
 *     uses it wherever it sends someone to a classic page on purpose, and when
 *     it cannot show what an old address named.
 *   - `?classic=stay` is "use the classic screens": the middleware keeps the
 *     choice in a cookie, and old addresses stop leading to Orbit until the
 *     person opens an Orbit address again.
 */
import { ORBIT_ROOT, isOrbitPath } from "@/lib/orbit/paths";

export const CLASSIC_PARAM = "classic";
export const CLASSIC_ONCE = "1";
export const CLASSIC_STAY = "stay";

/** Holds "I am using the classic screens for now". It carries no identity and nothing private. */
export const CLASSIC_COOKIE = "prospera_classic";
/** Thirty days. Opening any Orbit address ends it sooner. */
export const CLASSIC_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

export type AddressParams = Record<string, string | string[] | undefined>;

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const named = (params: AddressParams | null | undefined): string[] => Object.entries(params ?? {}).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== "")).map(([k]) => k);

/** Pure. Whether the address asks for the classic screen by name, once or to stay. */
export function asksForClassic(params: AddressParams | null | undefined): boolean {
  const v = params?.[CLASSIC_PARAM];
  return v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0);
}

/** The request header the session middleware puts an address's query in, for the classic layout (`app/(app)/layout.tsx`), which is handed no `searchParams`. */
export const SEARCH_HEADER = "x-search";

/**
 * Pure. The query the middleware passed along, as a page's `searchParams`
 * would give it. Null when the header is missing: without it nobody can tell
 * a plain address from one that carries a filter, so the caller leaves the
 * classic screen where it is. The framework's own marker on a navigation
 * request (`_rsc`) is not part of the address.
 */
export function addressParamsOf(search: string | null | undefined): AddressParams | null {
  if (search === null || search === undefined) return null;
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of new URLSearchParams(search)) {
    if (k === "_rsc") continue;
    const had = out[k];
    out[k] = had === undefined ? v : Array.isArray(had) ? [...had, v] : [had, v];
  }
  return out;
}

/** The whole-screen moves: a classic screen with nothing else in its address, and Orbit's screen for the same work. */
const SCREENS: Record<string, string> = {
  "/review": ORBIT_ROOT,
  "/opportunities": `${ORBIT_ROOT}/opportunities`,
  "/investigators": `${ORBIT_ROOT}/people`,
  "/outreach": `${ORBIT_ROOT}/pipeline`,
};

/**
 * Pure. Orbit's address for a classic one, or null where the classic screen
 * should show: an address Orbit has no page for, one that carries anything in
 * its query, or one that asks for classic.
 */
export function orbitAddressFor(path: string, params?: AddressParams | null): string | null {
  if (isOrbitPath(path)) return null;
  if (named(params).length > 0) return null;
  const clean = path.replace(/\/+$/, "") || "/";
  const screen = SCREENS[clean];
  if (screen) return screen;
  const parts = clean.split("/");
  // Exactly `/opportunities/<id>` and `/investigators/<id>`: the audit pages under them (`/fit`) and `/investigators/import` stay classic.
  if (parts.length === 3 && ID.test(parts[2])) {
    if (parts[1] === "opportunities") return `${ORBIT_ROOT}/opportunities/${parts[2]}`;
    if (parts[1] === "investigators") return `${ORBIT_ROOT}/people/${parts[2]}`;
  }
  return null;
}

function withClassic(href: string, value: string): string {
  const [beforeHash, hash] = href.split("#");
  const [path, query = ""] = beforeHash.split("?");
  const params = new URLSearchParams(query);
  params.set(CLASSIC_PARAM, value);
  return `${path}?${params.toString()}${hash ? `#${hash}` : ""}`;
}

/** Pure. A classic address that shows that one classic page, whatever the team's default. */
export const classicOnce = (href: string): string => withClassic(href, CLASSIC_ONCE);

/** Pure. A classic address that also means "use the classic screens from here on". */
export const classicStay = (href: string): string => withClassic(href, CLASSIC_STAY);

export type ClassicChoice = "stay" | "leave" | null;

/**
 * Pure. What a request says about the choice the cookie holds: `stay` when
 * a classic address carries `?classic=stay`, `leave` when someone who had
 * chosen classic opens an Orbit address, null otherwise.
 *
 * A prefetch is the browser looking ahead, not the person choosing, so it
 * never changes the choice. The framework does not always let the middleware
 * see that a request is a prefetch, so this is the second guard, not the
 * first: every link that carries `?classic=stay`, and the classic link to
 * Orbit, is rendered with prefetching off (`cut-over.test.ts` holds that).
 */
export function classicChoice(request: { path: string; param: string | null; hasCookie: boolean; prefetch: boolean }): ClassicChoice {
  if (request.prefetch) return null;
  if (isOrbitPath(request.path)) return request.hasCookie ? "leave" : null;
  if (request.path.startsWith("/api/") || request.path.startsWith("/_next/")) return null;
  return request.param === CLASSIC_STAY && !request.hasCookie ? "stay" : null;
}
