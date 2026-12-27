/**
 * What the two public endpoints of the private beta share: the waitlist
 * form (`POST /api/waitlist`) and "email me a sign-in link"
 * (`POST /api/waitlist/sign-in-link`).
 *
 * Pure. The route handlers read the request and hand the pieces in; the
 * database and the mail are behind `deps`, so every branch is tested without
 * either.
 */
import { createHmac } from "node:crypto";

export type PublicRequest = {
  /** The `Origin` header. A browser always sends it on a POST. */
  origin: string | null;
  /** The `Host` header (or `x-forwarded-host` behind the proxy). */
  host: string | null;
  contentType: string | null;
  /** The body as text, already capped by the handler. Null when it was too long or unreadable. */
  body: string | null;
  /** The caller's address as the platform reports it. Never stored: only its keyed hash is. */
  ip: string | null;
};

export type PublicResponse = { status: number; body: { ok: boolean; error?: string } };

/** The longest body either endpoint reads: one address and a little framing. */
export const BODY_MAX = 2048;

export const MESSAGES = {
  invalid: "Enter a valid email address.",
  busy: "Too many requests. Please try again in a few minutes.",
  failed: "Something went wrong. Please try again.",
  refused: "This request can't be accepted.",
} as const;

/**
 * Whether the request came from one of this site's own pages. A form on
 * another site can post here, but its `Origin` is that site's, and a request
 * with no `Origin` at all is not a browser's form post.
 */
export function sameOrigin(origin: string | null, host: string | null): boolean {
  if (!origin || !host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host.trim().toLowerCase();
  } catch {
    return false;
  }
}

/** The first address in `x-forwarded-for`, which is the caller's on Vercel; else `x-real-ip`. */
export function callerIp(headers: { get(name: string): string | null }): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || null;
}

/**
 * A keyed hash of a value, for counting requests without keeping the value.
 * Without the key nobody can turn the stored hash back into an IP address by
 * trying them all, which a plain hash would allow.
 */
export function keyedHash(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("hex").slice(0, 40);
}

export type ReadBody = { ok: true; fields: Record<string, unknown> } | { ok: false; response: PublicResponse };

/** The checks both endpoints make before they look at what was sent. */
export function readPublicBody(request: PublicRequest): ReadBody {
  if (!sameOrigin(request.origin, request.host)) return { ok: false, response: { status: 403, body: { ok: false, error: MESSAGES.refused } } };
  if (!(request.contentType ?? "").toLowerCase().startsWith("application/json")) return { ok: false, response: { status: 415, body: { ok: false, error: MESSAGES.refused } } };
  if (request.body === null) return { ok: false, response: { status: 413, body: { ok: false, error: MESSAGES.refused } } };
  let parsed: unknown;
  try {
    parsed = JSON.parse(request.body);
  } catch {
    return { ok: false, response: { status: 400, body: { ok: false, error: MESSAGES.invalid } } };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ok: false, response: { status: 400, body: { ok: false, error: MESSAGES.invalid } } };
  return { ok: true, fields: parsed as Record<string, unknown> };
}

/** Reads a request body as text, up to `BODY_MAX` bytes. Null when it is longer or cannot be read. */
export async function readCappedText(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > BODY_MAX) return null;
  try {
    const text = await request.text();
    return new TextEncoder().encode(text).length > BODY_MAX ? null : text;
  } catch {
    return null;
  }
}

/** The pieces of a request the handlers pass on. */
export async function toPublicRequest(request: Request): Promise<PublicRequest> {
  return {
    origin: request.headers.get("origin"),
    host: request.headers.get("x-forwarded-host") ?? request.headers.get("host"),
    contentType: request.headers.get("content-type"),
    body: await readCappedText(request),
    ip: callerIp(request.headers),
  };
}
