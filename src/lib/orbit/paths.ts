/**
 * Orbit's addresses. Pure, so the lists are testable and the navigation, the
 * layout and the session middleware read one definition. Client components
 * import this file, so it reads no environment.
 */
export const ORBIT_ROOT = "/orbit";

/** Where "Back to classic Prospera" goes: Discover, where the classic app opens. */
export const CLASSIC_HOME = "/review";

/** Pure. Whether a path is an Orbit address: `/orbit` or anything under it, and nothing that merely starts with the same letters. */
export function isOrbitPath(path: string): boolean {
  return path === ORBIT_ROOT || path.startsWith(`${ORBIT_ROOT}/`);
}

/** Strategist navigation, page titles, and back links share these labels. Section IDs stay stable for existing URLs. */
export const ORBIT_LABELS = {
  today: "Today",
  opportunities: "Funding",
  people: "Investigators",
  pipeline: "Outreach",
  landscape: "Insights",
} as const;

export type OrbitSectionId = keyof typeof ORBIT_LABELS;

export type OrbitSection = { id: OrbitSectionId; label: string; href: string };

/** The five sections, in the order the header and the phone tab bar show them (Decisions: this replaces N2 inside Orbit only). */
export const ORBIT_SECTIONS: readonly OrbitSection[] = [
  { id: "today", label: ORBIT_LABELS.today, href: ORBIT_ROOT },
  { id: "opportunities", label: ORBIT_LABELS.opportunities, href: `${ORBIT_ROOT}/opportunities` },
  { id: "people", label: ORBIT_LABELS.people, href: `${ORBIT_ROOT}/people` },
  { id: "pipeline", label: ORBIT_LABELS.pipeline, href: `${ORBIT_ROOT}/pipeline` },
  { id: "landscape", label: ORBIT_LABELS.landscape, href: `${ORBIT_ROOT}/landscape` },
];

/** Today's other two views: the entire list of what needs someone, and the person's own record. */
export const ORBIT_ALL = `${ORBIT_ROOT}/all`;
export const ORBIT_ACTIVITY = `${ORBIT_ROOT}/activity`;

/** Every page of the Today section. What changes one of them can change the others' rows or counts, so an action that revalidates Today revalidates these. */
export const TODAY_PATHS: readonly string[] = [ORBIT_ROOT, ORBIT_ALL, ORBIT_ACTIVITY];

/** Pure. The section a path belongs to: Today for its own three pages, otherwise the section whose address the path sits under. Null outside Orbit. */
export function orbitSectionOf(path: string): OrbitSectionId | null {
  if (!isOrbitPath(path)) return null;
  const clean = path.replace(/\/+$/, "") || ORBIT_ROOT;
  if (TODAY_PATHS.includes(clean)) return "today";
  const found = ORBIT_SECTIONS.find((s) => s.id !== "today" && (clean === s.href || clean.startsWith(`${s.href}/`)));
  return found?.id ?? null;
}

/** The address parameter that carries the community picker's choice, so a filtered page can be shared and survives reload. */
export const COMMUNITY_PARAM = "community";

/** Where a team's owner and admins choose which communities each member serves. */
export const SERVED_HREF = `${ORBIT_ROOT}/team/communities`;

/** Pure. `href` with the chosen community carried along; unchanged for "all communities". */
export function withCommunity(href: string, slug: string | null | undefined): string {
  if (!slug) return href;
  const [path, query = ""] = href.split("?");
  const params = new URLSearchParams(query);
  params.set(COMMUNITY_PARAM, slug);
  return `${path}?${params.toString()}`;
}

export type TodayTab = "today" | "all" | "activity";

/** Pure. Today's three views in order, with the chosen community carried along. `day` is fixtures mode's invented morning. */
export function todayTabs(slug?: string | null, day?: string | null): Array<{ id: TodayTab; label: string; href: string }> {
  const to = (href: string) => withCommunity(day ? `${href}?day=${encodeURIComponent(day)}` : href, slug);
  return [
    { id: "today", label: "Morning brief", href: to(ORBIT_ROOT) },
    { id: "all", label: "Entire list", href: to(ORBIT_ALL) },
    { id: "activity", label: "Activity", href: to(ORBIT_ACTIVITY) },
  ];
}

/** Pure. Where a page that moved now is, with everything the old address carried. */
export function movedTo(path: string, params?: Record<string, string | string[] | undefined>): string {
  const query = new URLSearchParams(Object.entries(params ?? {}).flatMap(([k, v]) => (v === undefined ? [] : [v].flat().map((one) => [k, one])))).toString();
  return query ? `${path}?${query}` : path;
}

/** The address parameter that names whose evidence is open on an opportunity's page. */
export const EVIDENCE_PARAM = "evidence";

/** Pure. One opportunity's page in Orbit, with the chosen community carried along. */
export function opportunityHref(id: string, slug?: string | null): string {
  return withCommunity(`${ORBIT_ROOT}/opportunities/${id}`, slug);
}

/** Pure. One person's page in Orbit, with the chosen community carried along. */
export function personHref(id: string, slug?: string | null): string {
  return withCommunity(`${ORBIT_ROOT}/people/${id}`, slug);
}

/** Pure. The address of a person's Connections tab, keeping the chosen community. */
export const connectionsHref = (communitySlug: string | null) => (investigatorId: string): string => `${personHref(investigatorId, communitySlug)}${communitySlug ? "&" : "?"}tab=connections`;

/** Pure. The community an address names, from the list on offer; null for "all communities" and for a slug that is not on the list. */
export function chosenCommunity<C extends { slug: string }>(communities: readonly C[], param: string | string[] | null | undefined): C | null {
  const slug = Array.isArray(param) ? param[0] : param;
  if (!slug) return null;
  return communities.find((c) => c.slug === slug) ?? null;
}
