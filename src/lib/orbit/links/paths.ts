/**
 * The addresses behind a personal link. Pure, and apart from `token.ts`
 * (which makes and hashes tokens on the server) so a browser component can
 * build a link without it.
 */

/**
 * What stands in a token's place on a signed-in investigator's own pages.
 * It is not a credential: the server then takes the person from the session
 * (`links/account.ts`). No token has this shape, so `/i/me` opens nothing.
 */
export const OWN_ACCOUNT = "me";

/** Where an account that is also an investigator finds its own pages. */
export const OWN_PAGES_HREF = "/orbit/me";

/** Where an account allowed to looks at any investigator's pages (`investigator/view-as.ts`). */
export const VIEW_AS_HREF = "/orbit/as";
/** What stands in a token's place there. It opens nothing: no action accepts this shape, so nothing can be answered from those pages. */
const VIEW_AS_PREFIX = "as/";
export const viewAsToken = (investigatorId: string): string => `${VIEW_AS_PREFIX}${investigatorId}`;
export const isViewAs = (token: string): boolean => token.startsWith(VIEW_AS_PREFIX);
export const VIEW_AS_PAGES = ["for-you", "pursuits", "research"] as const;

/** The address a token opens, or the signed-in person's own pages, or the pages of the person being looked at. */
export const linkPath = (token: string): string => (token === OWN_ACCOUNT ? OWN_PAGES_HREF : isViewAs(token) ? `/orbit/${token}` : `/i/${token}`);

/** The investigator's pages behind a link. "for-you" is the link's own address. */
export const INVESTIGATOR_PAGES = ["for-you", "pursuits", "search", "research"] as const;
export type InvestigatorPageKey = (typeof INVESTIGATOR_PAGES)[number];
/** "Your record" (profile redesign, step 7). It is a page only where its setting is on (`record/on.ts`), so it is kept apart from the four that always are. */
export const RECORD_PAGE = "record" as const;
export type InvestigatorNavKey = InvestigatorPageKey | typeof RECORD_PAGE;
/** Pure. */
export const investigatorPath = (token: string, page: InvestigatorNavKey = "for-you"): string => (page === "for-you" ? linkPath(token) : `${linkPath(token)}/${page}`);

/**
 * The redesigned view's other addresses. Each takes whose pages they are
 * first: a person on a personal link stays on that link, and one signed in
 * stays on `/orbit/me`.
 */
export const OPPORTUNITY_PAGES = "opportunities" as const;
/** Opportunities: matches and search on one page. */
export const opportunitiesPath = (token: string): string => `${linkPath(token)}/${OPPORTUNITY_PAGES}`;
/** One opportunity's own page, with an answer chosen on it where a link carries one. It is chosen, never sent. */
export const opportunityPath = (token: string, id: string, answer?: string | null): string => `${opportunitiesPath(token)}/${encodeURIComponent(id)}${answer ? `?a=${answer}` : ""}`;
/** An opportunity opened from that list, so its way back leads there. */
export const FROM_LIST = "list" as const;
export const opportunityFromList = (token: string, id: string): string => `${opportunityPath(token, id)}?from=${FROM_LIST}`;
/** Pursuits, open on one of them. */
export const PURSUIT_PARAM = "p";
export const pursuitPath = (token: string, id: string): string => `${investigatorPath(token, "pursuits")}?${PURSUIT_PARAM}=${encodeURIComponent(id)}`;
/** The opportunity page, opened from Pursuits. */
export const FROM_PURSUITS = "pursuits" as const;
export const opportunityFromPursuits = (token: string, id: string): string => `${opportunityPath(token, id)}?from=${FROM_PURSUITS}`;
