/**
 * "Email me a sign-in link", from the page an invitation opens.
 *
 * Someone who has been approved may have no password yet, and UCSF single
 * sign-on is not connected, so this is how they get in the first time: they
 * type the address their invitation went to, and a one-time link is sent to
 * that address. Nothing is sent to an address that has not been approved,
 * and the page says the same thing either way, so it cannot be used to find
 * out who has been invited.
 *
 * The link signs the person in; it does not give access. Access is given by
 * the database when the account that signs in has the approved address
 * (`beta_access_check()`).
 *
 * Pure: the database, the sign-in service and the mail are behind `deps`.
 */
import { parseEmail } from "@/lib/beta/email";
import { MESSAGES, readPublicBody, type PublicRequest, type PublicResponse } from "@/lib/beta/public-request";

export type LinkAccess = { id: string; email: string; status: string; inviteExpiresAt: string | null };

export type SignInLinkDeps = {
  rateLimit(bucket: string, key: string, max: number, windowSeconds: number): Promise<boolean | null>;
  hash(value: string): string;
  /** The row for an address, null when there is none, or "error" when it could not be read. */
  findAccess(normalizedEmail: string): Promise<LinkAccess | null | "error">;
  /** Makes the one-time link for the address and sends it. False when either step failed. */
  sendLink(access: LinkAccess): Promise<boolean>;
  /** Writes one line to the audit log. Never throws. */
  record(accessId: string, action: string): Promise<void>;
  now(): number;
  /** Resolves after `ms`. */
  wait(ms: number): Promise<void>;
};

/**
 * The least time an answer takes once the address has been read. Sending a
 * link means several calls to the sign-in service and the mail provider;
 * sending nothing means one lookup. Without a floor, how long the answer
 * took would say which happened, and so whether the address has access.
 * Both now take this long (the sending normally finishes well inside it).
 */
export const LINK_ANSWER_MS = 2500;

export const LINK_LIMITS = {
  perCaller: { max: 6, windowSeconds: 600 },
  /** Per address, so nobody can fill another person's inbox. */
  perAddress: { max: 3, windowSeconds: 3600 },
} as const;

/** Whether a row may be sent a sign-in link: approved and not run out, or already in use. */
export function mayHaveLink(access: LinkAccess, now: number): boolean {
  if (access.status === "accepted") return true;
  if (access.status !== "approved" && access.status !== "invited") return false;
  return !access.inviteExpiresAt || new Date(access.inviteExpiresAt).getTime() > now;
}

const ok: PublicResponse = { status: 200, body: { ok: true } };

export async function handleSignInLinkRequest(request: PublicRequest, deps: SignInLinkDeps): Promise<PublicResponse> {
  const read = readPublicBody(request);
  if (!read.ok) return read.response;
  const trap = read.fields.company;
  if (typeof trap === "string" && trap.trim() !== "") return ok;

  const email = parseEmail(read.fields.email);
  if (!email.ok) return { status: 400, body: { ok: false, error: MESSAGES.invalid } };

  const withinCaller = await deps.rateLimit("sign-in-link", deps.hash(request.ip ?? "unknown"), LINK_LIMITS.perCaller.max, LINK_LIMITS.perCaller.windowSeconds);
  if (withinCaller === null) return { status: 500, body: { ok: false, error: MESSAGES.failed } };
  if (!withinCaller) return { status: 429, body: { ok: false, error: MESSAGES.busy } };

  // From here on the answer is always the same, and takes the same time. What happened is in the audit log, for
  // administrators.
  const floor = deps.wait(LINK_ANSWER_MS);
  await Promise.all([floor, sendIfAllowed(email.normalized, deps).catch(() => undefined)]);
  return ok;
}

async function sendIfAllowed(normalized: string, deps: SignInLinkDeps): Promise<void> {
  const access = await deps.findAccess(normalized);
  if (access === "error" || access === null || !mayHaveLink(access, deps.now())) return;

  const withinAddress = await deps.rateLimit("sign-in-link-address", deps.hash(normalized), LINK_LIMITS.perAddress.max, LINK_LIMITS.perAddress.windowSeconds);
  if (!withinAddress) return;

  const sent = await deps.sendLink(access).catch(() => false);
  await deps.record(access.id, sent ? "sign_in_link_sent" : "sign_in_link_failed");
}
