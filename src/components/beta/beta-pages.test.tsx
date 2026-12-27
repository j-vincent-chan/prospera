/**
 * The private beta's pages: what they say, that the form is usable with a
 * keyboard and a screen reader, and that none of them depends on a server
 * action (an account without access may run none).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AccessPending, pendingNote } from "@/components/beta/access-pending";
import { WaitlistLanding } from "@/components/beta/waitlist-landing";

vi.mock("@/app/(orbit)/orbit/fonts", () => ({ orbitFontVariables: "fonts" }));

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&rsquo;|’/g, "'").replace(/\s+/g, " ");

describe("the waitlist page", () => {
  const html = renderToStaticMarkup(<WaitlistLanding />);
  const words = text(html);

  it("says what it was asked to say", () => {
    for (const phrase of ["Private beta", "Welcome to Prospera.", "Prospera is currently invite-only.", "Join the waitlist to request access.", "Join the waitlist", "Already have access?", "Sign in"]) expect(words, phrase).toContain(phrase);
    expect(html).toContain('placeholder="Enter your institutional email"');
  });

  it("holds the confirmation in the same page, ready to take the form's place", () => {
    expect(words).toContain("You're on the list.");
    expect(words).toContain("Thank you for your interest in Prospera.");
    expect(words).toContain("We'll be in touch when an invitation becomes available.");
  });

  it("has one field, with a name a screen reader can read and the hints a phone keyboard uses", () => {
    const input = html.match(/<input[^>]*type="email"[^>]*>/)?.[0] ?? "";
    expect(input).not.toBe("");
    expect(input).toMatch(/autoComplete="email"|autocomplete="email"/);
    expect(input).toMatch(/inputMode="email"|inputmode="email"/);
    const id = input.match(/ id="([^"]+)"/)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`for="${id}"`);
    expect(html.match(/type="email"/g)?.length).toBe(1);
    expect(html.match(/type="submit"/g)?.length).toBe(1);
  });

  it("has one headline per state, the hidden state out of reach, and an error line that is announced", () => {
    // Two states, one headline each; the one not showing is inert, so a keyboard and a screen reader meet only one.
    expect(html.match(/<h1/g)?.length).toBe(2);
    expect(html.match(/ inert=""/g)?.length).toBe(1);
    expect(html.indexOf(' inert=""')).toBeGreaterThan(html.indexOf("Welcome to Prospera."));
    expect(html).toMatch(/role="alert"/);
  });

  it("offers sign-in as a small link to the existing page, not as a button", () => {
    const link = html.match(/<a[^>]*href="\/login"[^>]*>/)?.[0] ?? "";
    expect(link).not.toBe("");
    expect(link).toContain("hover:underline");
    expect(link).not.toMatch(/bg-orbit-act|h-\[5\dpx\]/);
    // Sign-in appears once: nothing in a header.
    expect(html.match(/href="\/login"/g)?.length).toBe(1);
    expect(html).not.toContain("<header");
    expect(html).not.toContain("<nav");
  });

  it("hides the trap field from people and keeps it out of the tab order", () => {
    const trap = html.match(/<input[^>]*name="company"[^>]*>/)?.[0] ?? "";
    expect(trap).not.toBe("");
    expect(trap).toMatch(/tabindex="-1"/i);
    expect(trap).toMatch(/autocomplete="off"/i);
  });

  it("says whose it is at the foot, and nothing about compliance or terms", () => {
    expect(words).toContain("Office of Collaborative Research, UCSF");
    expect(words).not.toMatch(/HIPAA|compliant|terms of|privacy policy|certified/i);
  });

  it("loads nothing from another site", () => {
    expect(html).not.toMatch(/<script[^>]+src="https?:/);
    expect(html).not.toMatch(/googletagmanager|google-analytics|segment|mixpanel|hotjar/i);
  });

  it("for someone signed in without access, says who they are and offers a way to change account", () => {
    const signedIn = text(renderToStaticMarkup(<WaitlistLanding signedInAs="ada@ucsf.edu" />));
    expect(signedIn).toContain("Signed in as ada@ucsf.edu");
    expect(signedIn).toContain("Use another account");
    expect(signedIn).not.toContain("Already have access?");
  });
});

describe("the pages an account without access can reach", () => {
  const SOURCES = [
    "src/app/page.tsx",
    "src/app/access-pending/page.tsx",
    "src/app/invited/page.tsx",
    "src/components/beta/access-pending.tsx",
    "src/components/beta/beta-frame.tsx",
    "src/components/beta/email-panel.tsx",
    "src/components/beta/account-line.tsx",
    "src/components/beta/waitlist-landing.tsx",
    "src/components/entry/entry-frame.tsx",
  ];

  it("use no server action: signing out is a plain form post", () => {
    for (const path of SOURCES) {
      const source = read(path);
      expect(source, path).not.toMatch(/from "@\/app\/actions\//);
      expect(source, path).not.toContain('"use server"');
    }
    expect(read("src/components/beta/access-pending.tsx")).toContain('<form method="post" action={SIGN_OUT_PATH}>');
    expect(read("src/components/entry/entry-frame.tsx")).toContain("action={SIGN_OUT_PATH}");
  });

  it("the pending page says what it was asked to say and offers the waitlist, sign out and another account", () => {
    const html = renderToStaticMarkup(<AccessPending email="ada@ucsf.edu" state="none" />);
    const words = text(html);
    for (const phrase of ["Access is currently invite-only.", "Prospera is available to approved participants during our private beta. Join the waitlist to request access.", "Join the waitlist", "Signed in as ada@ucsf.edu", "Sign out", "Sign in with another account"]) expect(words, phrase).toContain(phrase);
    expect(html).toMatch(/<a[^>]*href="\/"/);
    // Both ways out are plain posts to the sign-out route; one lands on the waitlist, one on sign-in.
    expect(html.match(/<form method="post" action="\/auth\/sign-out"/g)?.length).toBe(2);
    expect(html).toContain('name="next" value="/"');
    expect(html).toContain('name="next" value="/login"');
    expect(html.match(/<h1/g)?.length).toBe(1);
  });

  it("adds a sentence only where the person can do something about it", () => {
    expect(pendingNote("expired")).toContain("expired");
    expect(pendingNote("unverified")).toContain("confirmed");
    expect(pendingNote("pending")).toContain("on the waitlist");
    for (const state of ["none", "rejected", "revoked", "error"] as const) expect(pendingNote(state), state).toBeNull();
  });

  it("the pending page asks the database itself, so someone just approved is let in", () => {
    const source = read("src/app/access-pending/page.tsx");
    expect(source).toContain("readAccessState(supabase)");
    expect(source).toContain('if (state === "granted") redirect("/review")');
  });

  it("are decided on each request, never built once with the switch as it was at build time", () => {
    for (const path of ["src/app/access-pending/page.tsx", "src/app/invited/page.tsx"]) expect(read(path), path).toContain('export const dynamic = "force-dynamic";');
    // The front page reads the session before anything else, which makes it per-request too.
    const home = read("src/app/page.tsx");
    expect(home.indexOf("auth.getUser()")).toBeLessThan(home.indexOf("inviteOnlyMode()"));
  });

  it("keep out of search engines", () => {
    for (const path of ["src/app/access-pending/page.tsx", "src/app/invited/page.tsx"]) expect(read(path), path).toContain("index: false");
  });

  it("respect a preference for less motion", () => {
    // One rule in Orbit's stylesheet stops every animation and transition inside an Orbit page; these pages are that.
    expect(read("src/app/(orbit)/orbit/orbit.css")).toMatch(/prefers-reduced-motion: reduce\) \{\s*\[data-interface="orbit"\],\s*\[data-interface="orbit"\] \* \{\s*animation: none !important;\s*transition: none !important;/);
    // That rule cannot reach a ::before, which is where the background's drift lives, so these pages stop it themselves.
    const reduced = read("src/components/beta/beta.css").split("@media (prefers-reduced-motion: reduce)")[1] ?? "";
    expect(reduced).toMatch(/\.beta-ambient::before \{\s*animation: none;/);
    const frame = read("src/components/beta/beta-frame.tsx");
    expect(frame).toContain("data-interface={ORBIT_INTERFACE}");
    expect(frame).toContain('import "@/app/(orbit)/orbit/orbit.css";');
  });
});

describe("the front page", () => {
  const source = read("src/app/page.tsx");
  it("shows the waitlist only while Prospera is invite-only, and never to an account with access", () => {
    expect(source).toContain("inviteOnlyMode()");
    expect(source).toContain('"granted"');
    // Off: exactly what the front page did before.
    expect(source).toContain('if (!inviteOnlyMode()) redirect(user ? "/review" : "/login");');
    // On: in for an account with access, the waitlist for everyone else.
    expect(source).toContain('=== "granted") redirect("/review")');
  });
});
