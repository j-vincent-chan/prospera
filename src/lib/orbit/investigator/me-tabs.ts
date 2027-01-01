/**
 * The sections of a person's own record in the Investigator view (owner's
 * request, 2026-12-30): each is a page of its own in the menu. Pure, and
 * apart from `me-research.ts` (which reads on the server) so the screen in
 * the browser can name them.
 */

/**
 * In the menu's order; Opportunities comes after Overview there
 * (`me-nav.tsx`). The id is the page's address under the person's own.
 * Owner's request, 2027-01-01: clinical trials are part of Research, since
 * few people have one, and Grants is called Funding. Its address is still
 * /grants, so links sent before keep working.
 */
export const ME_TABS = [
  ["overview", "Overview"],
  ["research", "Research"],
  ["grants", "Funding"],
  ["collaborators", "Collaborators"],
] as const;
/** Where the clinical trials are on Research. */
export const TRIALS_ANCHOR = "profile-trials";
export type MeTab = (typeof ME_TABS)[number][0];
/** Pure. Whether an address names one of the sections. */
export const isMeTab = (value: string | undefined): value is MeTab => ME_TABS.some(([id]) => id === value);
