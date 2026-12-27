/**
 * The private beta's two emails: the invitation an administrator sends, and
 * the one-time sign-in link a person asks for from the page the invitation
 * opens. Prospera's transactional layout (`lib/email/team-email-html.ts`),
 * with a plain-text version of each.
 *
 * Neither email carries anything that gives access by itself. The
 * invitation's button opens `/invited`; access is given to the account that
 * signs in with the approved address, and only to that one.
 *
 * Real delivery happens on the production deployment only
 * (`betaEmailDelivery`). Anywhere else the message is built and not sent, so
 * a laptop or a preview build never writes to a real person.
 *
 * Server only: the layout reads the brand icon from disk.
 */
import { sendTransactionalTextEmail } from "@/lib/email/send-transactional-text";
import { brandAttachments, button, escapeHtml, paragraph, renderEmail, section, EMAIL } from "@/lib/email/team-email-html";
import { INVITED_PATH } from "@/lib/beta/gate";
import { betaEmailDelivery } from "@/lib/beta/mode";
import { siteUrl } from "@/lib/team/urls";

export const INVITATION_SUBJECT = "You're invited to Prospera";
/** How long an approval can wait to be used. Sending the invitation again starts it over. */
export const INVITATION_DAYS = 30;

const SIGN_OFF = "The Prospera Team";
const FOOT = "Prospera · Office of Collaborative Research, UCSF";

const heading = (text: string) =>
  `<h1 class="em-ink" style="margin:0 0 14px;font-family:${EMAIL.font};font-size:24px;font-weight:600;line-height:1.25;letter-spacing:-0.02em;color:${EMAIL.ink}">${escapeHtml(text)}</h1>`;

export type BuiltEmail = { subject: string; html: string; text: string };

/** Where the invitation's button leads. */
export function invitedUrl(): string {
  return `${siteUrl()}${INVITED_PATH}`;
}

/** The invitation. `iconSrc` lets the on-screen preview show the icon without an attachment. */
export function buildInvitationEmail(opts: { url?: string; iconSrc?: string } = {}): BuiltEmail {
  const url = opts.url ?? invitedUrl();
  const html = renderEmail({
    preheader: "You've been granted early access to Prospera.",
    headerMeta: "Private beta",
    iconSrc: opts.iconSrc,
    rows: [
      section(
        heading("You're invited.") +
          paragraph("You&rsquo;ve been granted early access to Prospera.") +
          `<div style="margin-top:10px">${paragraph("Sign in using your approved email address to get started.")}</div>` +
          `<div style="margin-top:22px">${button({ href: escapeHtml(url), label: "Access Prospera →" })}</div>` +
          `<div style="margin-top:22px">${paragraph(escapeHtml(SIGN_OFF), { muted: true, size: 14 })}</div>`,
      ),
    ],
  });
  const text = ["You're invited.", "", "You've been granted early access to Prospera.", "", "Sign in using your approved email address to get started.", "", `Access Prospera: ${url}`, "", SIGN_OFF, "", FOOT].join("\n");
  return { subject: INVITATION_SUBJECT, html, text };
}

/** The one-time sign-in link, asked for from `/invited`. */
export function buildSignInLinkEmail(opts: { url: string; iconSrc?: string }): BuiltEmail {
  const html = renderEmail({
    preheader: "Your one-time sign-in link for Prospera.",
    headerMeta: "Sign-in link · valid for one hour",
    iconSrc: opts.iconSrc,
    rows: [
      section(
        heading("Your sign-in link") +
          paragraph("Here is your one-time link to sign in to Prospera.") +
          `<div style="margin-top:20px">${button({ href: escapeHtml(opts.url), label: "Sign in to Prospera →" })}</div>` +
          `<div style="margin-top:14px">${paragraph(
            "The link works once and expires in an hour. If this is your first time, you will choose a password right after signing in. If you did not ask for this, you can ignore it.",
            { muted: true, size: 13 },
          )}</div>`,
      ),
    ],
  });
  const text = [
    "Here is your one-time link to sign in to Prospera:",
    opts.url,
    "",
    "The link works once and expires in an hour. If this is your first time, you will choose a password right after signing in. If you did not ask for this, you can ignore it.",
    "",
    FOOT,
  ].join("\n");
  return { subject: "Your sign-in link for Prospera", html, text };
}

export type Delivery = { ok: true; delivered: boolean } | { ok: false; error: string };

type Env = Record<string, string | undefined>;
type Send = typeof sendTransactionalTextEmail;

/**
 * Sends a built email, or, anywhere but production, does not. `delivered`
 * says which. `idempotencyKey` makes a repeat of the same send (a retry, a
 * double click) arrive once.
 */
export async function deliverBetaEmail(
  input: { to: string; email: BuiltEmail; idempotencyKey?: string },
  deps: { env?: Env; send?: Send } = {},
): Promise<Delivery> {
  if (betaEmailDelivery(deps.env ?? process.env) !== "send") return { ok: true, delivered: false };
  const send = deps.send ?? sendTransactionalTextEmail;
  try {
    const result = await send({ to: input.to, subject: input.email.subject, text: input.email.text, html: input.email.html, attachments: brandAttachments(), idempotencyKey: input.idempotencyKey });
    return result.ok ? { ok: true, delivered: true } : { ok: false, error: result.error };
  } catch (error) {
    // The provider could not be reached at all. The caller treats this like any failed send.
    return { ok: false, error: error instanceof Error ? error.message : "The email provider could not be reached." };
  }
}
