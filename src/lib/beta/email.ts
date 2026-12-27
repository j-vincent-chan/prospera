/**
 * One way to read an email address, used by the public form, the
 * administrators' screen and the tests. The database applies the same rule
 * (`lower(btrim(...))`) in `beta_waitlist_join`.
 */
import { z } from "zod";

/** The longest address the mail standards allow. */
export const EMAIL_MAX = 254;

const shape = z.string().email();

/** Trimmed and lower-cased: the form an address is stored and compared in. */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export type ParsedEmail = { ok: true; email: string; normalized: string } | { ok: false };

/**
 * Reads what someone typed. `email` keeps their capitals for display;
 * `normalized` is the key. Anything that is not one plain address is refused,
 * including one with a line break or a comma in it, which could otherwise
 * carry a second recipient into a mail header.
 */
export function parseEmail(raw: unknown): ParsedEmail {
  if (typeof raw !== "string") return { ok: false };
  const email = raw.trim();
  if (!email || email.length > EMAIL_MAX || /[\s,;<>"]/.test(email)) return { ok: false };
  if (!shape.safeParse(email).success) return { ok: false };
  return { ok: true, email, normalized: normalizeEmail(email) };
}

/** Splits a pasted list (commas, semicolons, spaces or lines) into addresses, good and bad apart, without repeats. */
export function parseEmailList(raw: string): { emails: Array<{ email: string; normalized: string }>; invalid: string[] } {
  const emails = new Map<string, { email: string; normalized: string }>();
  const invalid: string[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    if (!part) continue;
    const parsed = parseEmail(part);
    if (parsed.ok) {
      if (!emails.has(parsed.normalized)) emails.set(parsed.normalized, { email: parsed.email, normalized: parsed.normalized });
    } else invalid.push(part.slice(0, 80));
  }
  return { emails: Array.from(emails.values()), invalid };
}
