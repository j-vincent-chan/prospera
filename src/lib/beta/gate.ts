/**
 * The private beta's gate, as the session middleware applies it.
 *
 * Pure, so the rule is testable and the middleware stays a few lines. The
 * answer to "does this account have access" comes from the database
 * (`beta_access_check()`, see the migration); this file only says which
 * requests must ask, and what happens to one that is refused.
 *
 * The rule, in one place:
 *
 *   - With `INVITE_ONLY_MODE` off, nothing here applies.
 *   - Someone who is not signed in is not this file's business: the
 *     middleware already sends them to sign in, or lets them see a page that
 *     is public.
 *   - Someone who is signed in must have access for every address except the
 *     few in `isOpenWithoutAccess`: the waitlist, the page that says access
 *     is pending, signing in and out, and the pages people without an
 *     account open from an email.
 *   - Those few are open to be looked at, not to be posted to. A server
 *     action is chosen by its id, not by the page, so a POST to an open page
 *     could run any action in the app. Every POST is therefore checked,
 *     whether or not it says it is an action (a form sent without JavaScript
 *     does not say), except to the handful of plain endpoints in
 *     `isOpenPost`, which are route handlers and cannot run an action, and
 *     to the pages made for people with no account, whose actions anyone may
 *     already call.
 *   - A refused page view is sent to `/access-pending`. A refused API call
 *     or POST gets a 403: there is no page to send it to.
 *
 * The middleware must see every request for any of this to hold; see
 * `isStaticAssetRequest` and the matcher in `src/middleware.ts`.
 */

export const ACCESS_PENDING_PATH = "/access-pending";
export const WAITLIST_PATH = "/";
export const INVITED_PATH = "/invited";
export const WAITLIST_API_PREFIX = "/api/waitlist";
export const SIGN_OUT_PATH = "/auth/sign-out";

/** What `beta_access_check()` answers, plus `error` when it could not be asked. Only `granted` lets a request through. */
export const ACCESS_STATES = ["granted", "pending", "expired", "unverified", "rejected", "revoked", "none", "signed_out", "error"] as const;
export type AccessState = (typeof ACCESS_STATES)[number];

/** Reads the database's answer. Anything unexpected is `error`, which is refused: the gate fails closed. */
export function toAccessState(value: unknown): AccessState {
  return typeof value === "string" && (ACCESS_STATES as readonly string[]).includes(value) ? (value as AccessState) : "error";
}

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** Pages made for people with no Prospera account. The token in the address is the credential. */
function isNoAccountPage(path: string): boolean {
  return path.startsWith("/r/") || path.startsWith("/i/") || path.startsWith("/biosketch/");
}

/** Addresses the middleware lets a signed-out visitor reach only while Prospera is invite-only. */
export function isBetaPublicPath(path: string): boolean {
  return path === WAITLIST_PATH || under(path, INVITED_PATH) || under(path, WAITLIST_API_PREFIX);
}

/** Addresses a signed-in person may open without access. */
export function isOpenWithoutAccess(path: string): boolean {
  return (
    isBetaPublicPath(path) ||
    under(path, ACCESS_PENDING_PATH) ||
    under(path, "/login") ||
    under(path, "/auth") ||
    isNoAccountPage(path) ||
    // Authenticate by a token in the address or a secret in a header, not by a session.
    path.startsWith("/api/calendar/") ||
    path.startsWith("/api/cron")
  );
}

/**
 * The endpoints an account without access may POST to. Each is a route
 * handler (a `route.ts`), which answers the request itself and never runs a
 * server action: signing out, finishing a sign-in link, and the waitlist's
 * two forms. The cron and calendar addresses check a secret of their own.
 */
export function isOpenPost(path: string): boolean {
  return (
    under(path, SIGN_OUT_PATH) ||
    under(path, "/auth/confirm") ||
    under(path, "/auth/callback") ||
    under(path, WAITLIST_API_PREFIX) ||
    path.startsWith("/api/calendar/") ||
    path.startsWith("/api/cron")
  );
}

/**
 * The files in `public/` and the app's icons: a GET for an image that sits
 * at the top of the site or under `/brand/`. These need no session and are
 * the only requests the middleware lets pass unseen.
 *
 * It is this narrow on purpose. "Any address ending in .png" would also
 * match `/opportunities/x.png`, which is a page of the app, and a POST there
 * can run a server action.
 */
export function isStaticAssetRequest(method: string, path: string): boolean {
  if (method !== "GET" && method !== "HEAD") return false;
  return /^\/(?:brand\/)?[^/]+\.(?:svg|png|jpg|jpeg|gif|webp|ico)$/i.test(path);
}

export type GateRequest = {
  inviteOnly: boolean;
  signedIn: boolean;
  path: string;
  /**
   * The request could run a server action: it is a POST, or carries a
   * `next-action` header. (`posts` below works this out.)
   */
  serverAction: boolean;
};

/** Whether a request could run a server action. Actions are only ever dispatched from a POST. */
export function posts(method: string, hasActionHeader: boolean): boolean {
  return hasActionHeader || method.toUpperCase() === "POST";
}

/** Whether this request must have access before it goes any further. */
export function mustHaveAccess(request: GateRequest): boolean {
  if (!request.inviteOnly || !request.signedIn) return false;
  if (!isOpenWithoutAccess(request.path)) return true;
  // An open address. Looking at it is fine; posting to it is not, unless it is one of the plain endpoints.
  return request.serverAction && !isNoAccountPage(request.path) && !isOpenPost(request.path);
}

/** What a refused request gets: a page to land on, or a plain refusal where there is no page. */
export function refusal(request: Pick<GateRequest, "path" | "serverAction">): "redirect" | "forbid" {
  return request.serverAction || request.path.startsWith("/api/") ? "forbid" : "redirect";
}

/**
 * Pages where an account that still has to choose its first password is left alone instead of being sent to choose
 * it: the ones that tell a person without access where they stand. Someone with access is sent on from each of them
 * into the app, where the password comes first as always.
 */
export function waitsForPassword(path: string): boolean {
  return path === WAITLIST_PATH || under(path, INVITED_PATH) || under(path, ACCESS_PENDING_PATH);
}

export const FORBIDDEN_MESSAGE = "Prospera is invite-only. This account does not have access.";
