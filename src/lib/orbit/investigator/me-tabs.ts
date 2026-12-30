/**
 * The sections of a person's own record in the Investigator view (owner's
 * request, 2026-12-30): each is a page of its own in the menu. Pure, and
 * apart from `me-research.ts` (which reads on the server) so the screen in
 * the browser can name them.
 */

/** In the menu's order. The id is the page's address under the person's own. */
export const ME_TABS = [
  ["overview", "Overview"],
  ["research", "Research"],
  ["grants", "Grants"],
  ["trials", "Clinical Trials"],
  ["collaborators", "Collaborators"],
] as const;
export type MeTab = (typeof ME_TABS)[number][0];
/** Pure. Whether an address names one of the sections. */
export const isMeTab = (value: string | undefined): value is MeTab => ME_TABS.some(([id]) => id === value);
/** How the sections were named when they were tabs of one page (`research?tab=`), for addresses already sent out. Pure. */
export const ME_TAB_PARAM = "tab";
const OLD: Record<string, MeTab> = { overview: "overview", research: "research", funding: "grants", connections: "collaborators" };
export const meTabOf = (value: string | string[] | undefined): MeTab | null => (typeof value === "string" ? (OLD[value] ?? null) : null);
