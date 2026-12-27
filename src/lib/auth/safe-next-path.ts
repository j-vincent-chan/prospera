/**
 * Where to go after signing in, signing out or choosing a password: the
 * `next` that arrived with the request if it is an address inside Prospera,
 * otherwise `fallback`.
 *
 * `next` is whatever the link said, so it is checked rather than trusted. An
 * address inside Prospera starts with one `/`. Starting with `/` is not
 * enough: a browser reads `//host` as another site, reads `\` as `/`, and
 * drops a tab or a line break before it reads anything, so `/\host` and
 * `/<tab>/host` leave the site too. Those are refused, and what is left is
 * resolved the way a browser would to confirm it stays on the same site.
 *
 * Pure, and safe to import from a client component: the login page uses it
 * in the browser and the routes use it on the server.
 */

/** Any site would do: the question is only whether `next` stays on it. */
const SITE = "https://prospera.invalid";

/** Longer than any address in the app, and short enough to sit in a query string. */
const MAX_LENGTH = 2048;

export function safeNextPath(raw: unknown, fallback = "/review"): string {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_LENGTH) return fallback;
  if (raw[0] !== "/" || raw[1] === "/") return fallback;
  if (raw.includes("\\")) return fallback;
  // Control characters (tab, line breaks and the rest) and DEL.
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return fallback;
  }
  try {
    if (new URL(raw, SITE).origin !== SITE) return fallback;
  } catch {
    return fallback;
  }
  return raw;
}
