/**
 * The addresses behind a personal link. Pure, and apart from `token.ts`
 * (which makes and hashes tokens on the server) so a browser component can
 * build a link without it.
 */

/** The address a token opens. */
export const linkPath = (token: string): string => `/i/${token}`;

/** The investigator's pages behind a link. "for-you" is the link's own address. */
export const INVESTIGATOR_PAGES = ["for-you", "pursuits", "search", "research"] as const;
export type InvestigatorPageKey = (typeof INVESTIGATOR_PAGES)[number];
/** Pure. */
export const investigatorPath = (token: string, page: InvestigatorPageKey = "for-you"): string => (page === "for-you" ? linkPath(token) : `${linkPath(token)}/${page}`);
