import { describe, expect, it } from "vitest";
import { betaAdminEmails, betaEmailDelivery, inviteOnlyMode, isBetaAdmin } from "@/lib/beta/mode";

describe("INVITE_ONLY_MODE", () => {
  it("is off unless it is turned on in as many words", () => {
    for (const value of [undefined, "", "false", "0", "off", "no", "maybe", "tru"]) expect(inviteOnlyMode({ INVITE_ONLY_MODE: value }), String(value)).toBe(false);
  });
  it("is on for the usual ways of writing yes, whatever the capitals or spaces", () => {
    for (const value of ["true", "TRUE", " true ", "1", "on", "Yes"]) expect(inviteOnlyMode({ INVITE_ONLY_MODE: value }), value).toBe(true);
  });
});

describe("BETA_ADMIN_EMAILS", () => {
  it("reads a list however it is separated, lower-cased and without repeats", () => {
    expect(betaAdminEmails({ BETA_ADMIN_EMAILS: " Ada@UCSF.edu, grace@ucsf.edu;ada@ucsf.edu\nnot-an-address " })).toEqual(["ada@ucsf.edu", "grace@ucsf.edu"]);
    expect(betaAdminEmails({})).toEqual([]);
  });

  it("makes an administrator of a listed, confirmed sign-in address and of nobody else", () => {
    const env = { BETA_ADMIN_EMAILS: "ada@ucsf.edu" };
    expect(isBetaAdmin({ email: "Ada@ucsf.edu", email_confirmed_at: "2026-12-01T00:00:00Z" }, env)).toBe(true);
    // Listed, but the sign-in service has not seen them confirm the address.
    expect(isBetaAdmin({ email: "ada@ucsf.edu", email_confirmed_at: null }, env)).toBe(false);
    expect(isBetaAdmin({ email: "grace@ucsf.edu", email_confirmed_at: "2026-12-01T00:00:00Z" }, env)).toBe(false);
    expect(isBetaAdmin(null, env)).toBe(false);
    // With no list there are no administrators, rather than everyone being one.
    expect(isBetaAdmin({ email: "ada@ucsf.edu", email_confirmed_at: "2026-12-01T00:00:00Z" }, {})).toBe(false);
  });
});

describe("whether invitation emails are really sent", () => {
  it("only on the production deployment, unless told otherwise", () => {
    expect(betaEmailDelivery({ VERCEL_ENV: "production" })).toBe("send");
    expect(betaEmailDelivery({ VERCEL_ENV: "preview" })).toBe("preview");
    expect(betaEmailDelivery({ NODE_ENV: "development" })).toBe("preview");
    expect(betaEmailDelivery({ NODE_ENV: "production" })).toBe("preview");
    expect(betaEmailDelivery({ VERCEL_ENV: "production", BETA_EMAIL_DELIVERY: "preview" })).toBe("preview");
    expect(betaEmailDelivery({ BETA_EMAIL_DELIVERY: "send" })).toBe("send");
  });
});
