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
/** What stands in a token's place there. It opens nothing: no action that saves anything accepts this shape, so nothing can be answered from those pages. */
const VIEW_AS_PREFIX = "as/";
export const viewAsToken = (investigatorId: string): string => `${VIEW_AS_PREFIX}${investigatorId}`;
export const isViewAs = (token: string): boolean => token.startsWith(VIEW_AS_PREFIX);
/** Whose pages are being looked at, or null where the token is not of that kind. It says who, and proves nothing: the server checks who is asking. */
export const viewAsId = (token: string): string | null => (isViewAs(token) ? token.slice(VIEW_AS_PREFIX.length) : null);

/** The address a token opens, or the signed-in person's own pages, or the pages of the person being looked at. */
export const linkPath = (token: string): string => (token === OWN_ACCOUNT ? OWN_PAGES_HREF : isViewAs(token) ? `/orbit/${token}` : `/i/${token}`);

/**
 * The investigator's pages. "for-you" is Opportunities. The link's own
 * address opens on Overview (owner's request, 2026-12-30), so Opportunities
 * has an address of its own, the one its single opportunities sit under.
 */
export type InvestigatorNavKey = "for-you" | "overview" | "research" | "grants" | "trials" | "collaborators";
/** Pure. Overview where no page is named: it is where the pages open. */
export const investigatorPath = (token: string, page: InvestigatorNavKey = "overview"): string => `${linkPath(token)}/${page === "for-you" ? "opportunities" : page}`;

/**
 * The other addresses. Each takes whose pages they are
 * first: a person on a personal link stays on that link, and one signed in
 * stays on `/orbit/me`.
 */
export const OPPORTUNITY_PAGES = "opportunities" as const;
/**
 * Opportunities is one page with three lists (owner's request,
 * 2026-12-30): what needs the person, every match with search, and what
 * they are pursuing. The address names the list, so each can be linked to.
 */
export const VIEW_PARAM = "view";
export const ME_VIEWS = ["today", "all", "pursuing"] as const;
export type MeView = (typeof ME_VIEWS)[number];
/** Pure. The list an address names, or the first. */
export const meViewOf = (value: string | string[] | undefined): MeView => ME_VIEWS.find((v) => v === value) ?? "today";
/** Every match, with search. */
export const opportunitiesPath = (token: string): string => `${investigatorPath(token, "for-you")}?${VIEW_PARAM}=all`;
/** Every match, opened on NIH's general announcements: the list the line of their next dates leads to. */
export const LIST_PARAM = "list";
export const GENERAL_LIST = "general" as const;
export const generalPath = (token: string): string => `${opportunitiesPath(token)}&${LIST_PARAM}=${GENERAL_LIST}`;
/**
 * Every match, opened on what is open for one of the person's own interests
 * ("What I want to explore next"). The address names the interest by its
 * id and never by its words: what a person looks for is not put in an
 * address, and the words go to the server in a request's body as any other
 * search does.
 */
export const INTEREST_PARAM = "interest";
export const interestPath = (token: string, id: string): string => `${opportunitiesPath(token)}&${INTEREST_PARAM}=${encodeURIComponent(id)}`;
/** What they are pursuing. */
export const pursuitsPath = (token: string): string => `${investigatorPath(token, "for-you")}?${VIEW_PARAM}=pursuing`;
/** One opportunity's own page, with an answer chosen on it where a link carries one. It is chosen, never sent. */
export const opportunityPath = (token: string, id: string, answer?: string | null): string => `${linkPath(token)}/${OPPORTUNITY_PAGES}/${encodeURIComponent(id)}${answer ? `?a=${answer}` : ""}`;
/** An opportunity opened from that list, so its way back leads there. */
export const FROM_LIST = "list" as const;
export const opportunityFromList = (token: string, id: string): string => `${opportunityPath(token, id)}?from=${FROM_LIST}`;
/** Pursuits, open on one of them. */
export const PURSUIT_PARAM = "p";
export const pursuitPath = (token: string, id: string): string => `${pursuitsPath(token)}&${PURSUIT_PARAM}=${encodeURIComponent(id)}`;
/** The opportunity page, opened from Pursuits. */
export const FROM_PURSUITS = "pursuits" as const;
export const opportunityFromPursuits = (token: string, id: string): string => `${opportunityPath(token, id)}?from=${FROM_PURSUITS}`;
