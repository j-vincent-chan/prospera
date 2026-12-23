/**
 * The vocabulary of the one-click email response, kept pure so the public
 * page's client component can import it. `response.ts` holds the reads and
 * writes (Supabase, notifications) and re-exports these; a client bundle
 * that reached `response.ts` would drag `lib/notifications/digest` — and
 * through it `fs` — into the browser, which `next build` refuses.
 */

/**
 * "interested" and "pass" are the email's two buttons. "not_for_me" is the
 * third answer an investigator can give from their own page (Orbit, plan
 * PR 8); the email does not offer it.
 */
export type OutreachResponse = "interested" | "pass" | "not_for_me";

export const TOKEN_RE = /^[a-f0-9]{48}$/;
/** The answers the email's own page takes: the two its buttons carry. */
export const isOutreachResponse = (v: unknown): v is "interested" | "pass" => v === "interested" || v === "pass";

/** The match status each answer writes (`RecipientStatus` in types.ts). "Not this time" is the product's "Not now"; "Not for me" declines, as a strategist logging it does. */
export const RESPONSE_STATUS: Record<OutreachResponse, "replied_interested" | "replied_not_now" | "declined"> = { interested: "replied_interested", pass: "replied_not_now", not_for_me: "declined" };
export const RESPONSE_LABEL: Record<OutreachResponse, string> = { interested: "Interested", pass: "Not this time", not_for_me: "Not for me" };

/** What the public page needs to render, resolved from the token. */
export type ResponseContext = {
  messageRecipientId: string;
  /** The match; null when the recipient row was removed after sending. */
  recipientId: string | null;
  itemId: string;
  teamId: string;
  investigatorName: string;
  firstName: string;
  strategistName: string;
  strategistFirstName: string;
  replyTo: string | null;
  noticeNumber: string | null;
  noticeTitle: string;
  sentAt: string | null;
  response: OutreachResponse | null;
  responseNote: string | null;
  respondedAt: string | null;
};
