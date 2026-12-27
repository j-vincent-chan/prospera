/**
 * The private beta's switches, read from the server's environment.
 *
 * Pure, and read by the session middleware, so this file imports nothing
 * that needs a request or Node.
 *
 *   INVITE_ONLY_MODE   `true` puts the waitlist page at `/` and lets only
 *                      approved accounts into the app. Anything else, or
 *                      nothing, leaves Prospera exactly as it was: `/`
 *                      leads to sign-in and every account is let in.
 *   BETA_ADMIN_EMAILS  The sign-in addresses of the people who may open
 *                      `/admin/waitlist` and decide who gets in, separated
 *                      by commas.
 *
 * Neither name starts with NEXT_PUBLIC_, so neither value is ever sent to a
 * browser.
 */
type Env = Record<string, string | undefined>;

const ON = new Set(["true", "1", "on", "yes"]);

/** Whether Prospera is invite-only. Off unless the variable says so in as many words. */
export function inviteOnlyMode(env: Env = process.env): boolean {
  return ON.has((env.INVITE_ONLY_MODE ?? "").trim().toLowerCase());
}

/** The administrators' addresses, trimmed and lower-cased, without repeats. */
export function betaAdminEmails(env: Env = process.env): string[] {
  const seen = new Set<string>();
  for (const part of (env.BETA_ADMIN_EMAILS ?? "").split(/[,;\s]+/)) {
    const email = part.trim().toLowerCase();
    if (email.includes("@")) seen.add(email);
  }
  return Array.from(seen);
}

/**
 * Whether a signed-in person is a beta administrator: their sign-in address
 * is on the list and the sign-in service says they have confirmed it. The
 * address comes from the session (`auth.getUser()`), never from a profile a
 * person can edit or from anything the browser sends.
 */
export function isBetaAdmin(user: { email?: string | null; email_confirmed_at?: string | null } | null | undefined, env: Env = process.env): boolean {
  const email = user?.email?.trim().toLowerCase();
  if (!email || !user?.email_confirmed_at) return false;
  return betaAdminEmails(env).includes(email);
}

/**
 * Whether invitation emails really go out. They do on the production
 * deployment and nowhere else, so a laptop or a preview build never writes to
 * a real person. `BETA_EMAIL_DELIVERY=send` or `=preview` overrides that.
 */
export function betaEmailDelivery(env: Env = process.env): "send" | "preview" {
  const explicit = (env.BETA_EMAIL_DELIVERY ?? "").trim().toLowerCase();
  if (explicit === "send" || explicit === "preview") return explicit;
  return env.VERCEL_ENV === "production" ? "send" : "preview";
}
