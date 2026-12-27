/**
 * The waitlist form's endpoint, without the request or the database: what a
 * submission is checked for, in order, and what it is told.
 *
 * The answer is the same whether the address is new, already waiting,
 * approved, or belongs to someone who uses Prospera today, so the form
 * cannot be used to find out who has an account.
 */
import { parseEmail } from "@/lib/beta/email";
import { MESSAGES, readPublicBody, type PublicRequest, type PublicResponse } from "@/lib/beta/public-request";

export type WaitlistDeps = {
  /** Counts one request against a limit. True: within it. False: over it. Null: the count could not be made. */
  rateLimit(bucket: string, key: string, max: number, windowSeconds: number): Promise<boolean | null>;
  /** Stores the address, or notes that it asked again. False when it could not be stored. */
  join(email: string): Promise<boolean>;
  /** Turns the caller's address into the key the limit is counted under. */
  hash(value: string): string;
};

/** Per caller: eight in ten minutes, enough for a shared office address. Overall: a ceiling on a flood from many addresses. */
export const WAITLIST_LIMITS = {
  perCaller: { max: 8, windowSeconds: 600 },
  overall: { max: 400, windowSeconds: 3600 },
} as const;

const ok: PublicResponse = { status: 200, body: { ok: true } };

export async function handleWaitlistRequest(request: PublicRequest, deps: WaitlistDeps): Promise<PublicResponse> {
  const read = readPublicBody(request);
  if (!read.ok) return read.response;

  // A field no person sees or fills in. A program that fills in every field gets the ordinary
  // answer and nothing is stored.
  const trap = read.fields.company;
  if (typeof trap === "string" && trap.trim() !== "") return ok;

  const email = parseEmail(read.fields.email);
  if (!email.ok) return { status: 400, body: { ok: false, error: MESSAGES.invalid } };

  const caller = deps.hash(request.ip ?? "unknown");
  const withinCaller = await deps.rateLimit("waitlist", caller, WAITLIST_LIMITS.perCaller.max, WAITLIST_LIMITS.perCaller.windowSeconds);
  if (withinCaller === null) return { status: 500, body: { ok: false, error: MESSAGES.failed } };
  if (!withinCaller) return { status: 429, body: { ok: false, error: MESSAGES.busy } };
  const withinOverall = await deps.rateLimit("waitlist-all", "all", WAITLIST_LIMITS.overall.max, WAITLIST_LIMITS.overall.windowSeconds);
  if (withinOverall === null) return { status: 500, body: { ok: false, error: MESSAGES.failed } };
  if (!withinOverall) return { status: 429, body: { ok: false, error: MESSAGES.busy } };

  return (await deps.join(email.email)) ? ok : { status: 500, body: { ok: false, error: MESSAGES.failed } };
}
