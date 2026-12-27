import { describe, expect, it, vi } from "vitest";
import { buildInvitationEmail, buildSignInLinkEmail, deliverBetaEmail, INVITATION_SUBJECT } from "@/lib/beta/invitation-email";

const URL = "https://prospera.ucsf.edu/invited";

describe("the invitation email", () => {
  const email = buildInvitationEmail({ url: URL });

  it("says what it was asked to say, in plain text and in HTML", () => {
    expect(email.subject).toBe("You're invited to Prospera");
    expect(INVITATION_SUBJECT).toBe(email.subject);
    for (const line of ["You're invited.", "You've been granted early access to Prospera.", "Sign in using your approved email address to get started.", "The Prospera Team"]) expect(email.text, line).toContain(line);
    expect(email.text).toContain(`Access Prospera: ${URL}`);
    expect(email.html).toContain("Access Prospera →");
    expect(email.html).toContain(`href="${URL}"`);
    expect(email.html).toContain("The Prospera Team");
  });

  it("carries no key, code or address of its own: the link is the same for everyone", () => {
    const links = Array.from(email.html.matchAll(/href="([^"]+)"/g)).map((m) => m[1]);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link.includes("?") || link.includes("token"), link).toBe(false);
    expect(email.text).not.toMatch(/token|code=|\?/i);
  });

  it("loads nothing from another site: no tracking pixel, no remote image", () => {
    expect(email.html).not.toMatch(/<img[^>]+src="https?:/i);
    expect(email.html).not.toMatch(/<script|<link /i);
  });
});

describe("the sign-in link email", () => {
  it("carries the link it was given and says it works once", () => {
    const email = buildSignInLinkEmail({ url: "https://prospera.ucsf.edu/auth/confirm?token_hash=abc&type=magiclink" });
    expect(email.text).toContain("https://prospera.ucsf.edu/auth/confirm?token_hash=abc&type=magiclink");
    expect(email.html).toContain("token_hash=abc&amp;type=magiclink");
    expect(email.text).toContain("works once");
  });
});

describe("whether it is really sent", () => {
  const input = { to: "ada@ucsf.edu", email: buildInvitationEmail({ url: URL }), idempotencyKey: "prospera-beta-invitation/1/1" };

  it("not in development or on a preview build: built, reported as not delivered, and the provider never called", async () => {
    for (const env of [{ NODE_ENV: "development" }, { VERCEL_ENV: "preview", RESEND_API_KEY: "re_live" }, {}]) {
      const send = vi.fn();
      expect(await deliverBetaEmail(input, { env, send })).toEqual({ ok: true, delivered: false });
      expect(send).not.toHaveBeenCalled();
    }
  });

  it("on production, once, to the one address, with the key that makes a retry arrive once", async () => {
    const send = vi.fn(async () => ({ ok: true as const }));
    expect(await deliverBetaEmail(input, { env: { VERCEL_ENV: "production" }, send: send as never })).toEqual({ ok: true, delivered: true });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]).toMatchObject([{ to: "ada@ucsf.edu", subject: "You're invited to Prospera", idempotencyKey: "prospera-beta-invitation/1/1" }]);
  });

  it("a provider that cannot be reached at all is a failure too, not a crash", async () => {
    const send = vi.fn(async () => {
      throw new Error("fetch failed");
    });
    expect(await deliverBetaEmail(input, { env: { VERCEL_ENV: "production" }, send: send as never })).toEqual({ ok: false, error: "fetch failed" });
  });

  it("passes a provider failure back instead of calling it sent", async () => {
    const send = vi.fn(async () => ({ ok: false as const, error: "bounced" }));
    expect(await deliverBetaEmail(input, { env: { VERCEL_ENV: "production" }, send: send as never })).toEqual({ ok: false, error: "bounced" });
  });
});
