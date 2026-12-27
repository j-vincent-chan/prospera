import { describe, expect, it } from "vitest";
import { isPublicPath } from "@/lib/auth/public-paths";
import { isBetaPublicPath, isOpenPost, isOpenWithoutAccess, isStaticAssetRequest, mustHaveAccess, posts, refusal, toAccessState, waitsForPassword } from "@/lib/beta/gate";

const signedIn = { inviteOnly: true, signedIn: true, serverAction: false };

describe("which requests must have access", () => {
  it("none, while Prospera is not invite-only", () => {
    for (const path of ["/review", "/orbit", "/api/investigators/search", "/admin/waitlist"]) expect(mustHaveAccess({ ...signedIn, inviteOnly: false, path }), path).toBe(false);
  });

  it("none from someone who is not signed in: the middleware already sends them to sign in", () => {
    expect(mustHaveAccess({ ...signedIn, signedIn: false, path: "/review" })).toBe(false);
  });

  it("every page of the app, every API route and the admin pages, typed in by hand or not", () => {
    for (const path of ["/review", "/orbit", "/orbit/people/abc", "/opportunities/123", "/investigators", "/team", "/settings", "/onboarding", "/admin/waitlist", "/admin/waitlist/export", "/api/investigators/search", "/api/funding-chat", "/invite/sometoken", "/join/ocr/sometoken", "/anything-new"]) {
      expect(mustHaveAccess({ ...signedIn, path }), path).toBe(true);
    }
  });

  it("not the waitlist, the pending page, or signing in and out, so nobody is sent in a circle", () => {
    for (const path of ["/", "/access-pending", "/invited", "/login", "/auth/callback", "/auth/confirm", "/auth/continue", "/auth/sign-out", "/api/waitlist", "/api/waitlist/sign-in-link"]) {
      expect(mustHaveAccess({ ...signedIn, path }), path).toBe(false);
    }
  });

  it("choosing a first password is for people with access: the page is checked like any other", () => {
    expect(mustHaveAccess({ ...signedIn, path: "/set-password" })).toBe(true);
    expect(isOpenWithoutAccess("/set-password")).toBe(false);
  });

  it("not the pages made for people with no account, nor the feeds that carry their own secret", () => {
    for (const path of ["/r/abc", "/i/abc", "/biosketch/abc", "/api/calendar/abc.ics", "/api/cron/sync"]) expect(mustHaveAccess({ ...signedIn, path }), path).toBe(false);
  });

  it("is not fooled by an address that only starts like an open one", () => {
    for (const path of ["/invited-elsewhere", "/access-pending-2", "/login-as", "/authx", "/api/waitlistx", "/r", "/i", "/investigators"]) expect(isOpenWithoutAccess(path), path).toBe(false);
  });

  it("an open page may be looked at but not posted to: a POST there could run any action in the app", () => {
    for (const path of ["/login", "/", "/access-pending", "/auth/continue", "/invited", "/auth", "/login/anything"]) expect(mustHaveAccess({ ...signedIn, serverAction: true, path }), path).toBe(true);
    for (const path of ["/review", "/set-password", "/opportunities/x.png"]) expect(mustHaveAccess({ ...signedIn, serverAction: true, path }), path).toBe(true);
  });

  it("except the few plain endpoints, which answer the request themselves and run no action", () => {
    for (const path of ["/auth/sign-out", "/auth/confirm", "/auth/callback", "/api/waitlist", "/api/waitlist/sign-in-link", "/api/cron/sync", "/api/calendar/abc.ics"]) {
      expect(isOpenPost(path), path).toBe(true);
      expect(mustHaveAccess({ ...signedIn, serverAction: true, path }), path).toBe(false);
    }
    for (const path of ["/auth/continue", "/auth", "/auth/sign-outx", "/login", "/", "/access-pending", "/api/waitlistx", "/api/investigators/search"]) expect(isOpenPost(path), path).toBe(false);
  });

  it("and the pages for people with no account, whose actions are already open to anyone", () => {
    for (const path of ["/r/abc", "/i/abc", "/biosketch/abc"]) expect(mustHaveAccess({ ...signedIn, serverAction: true, path }), path).toBe(false);
  });

  it("every POST counts as one that could run an action, whether or not it says so", () => {
    expect(posts("POST", false)).toBe(true);
    expect(posts("post", false)).toBe(true);
    expect(posts("GET", true)).toBe(true);
    expect(posts("GET", false)).toBe(false);
    expect(posts("HEAD", false)).toBe(false);
  });
});

describe("the requests the middleware lets pass unseen", () => {
  it("are a GET for an image at the top of the site or under /brand, and nothing else", () => {
    for (const path of ["/icon.png", "/apple-icon.png", "/icon1.svg", "/favicon.ico", "/brand/prospera-wordmark.svg", "/brand/prospera-app-icon.png"]) {
      expect(isStaticAssetRequest("GET", path), path).toBe(true);
      expect(isStaticAssetRequest("HEAD", path), path).toBe(true);
    }
  });
  it("never a page of the app that happens to end like an image", () => {
    for (const path of ["/opportunities/x.png", "/investigators/x.png", "/orbit/people/x.png", "/invite/x.png", "/admin/waitlist/x.svg", "/api/investigators/x.png", "/brand/sub/x.png", "/review", "/"]) {
      expect(isStaticAssetRequest("GET", path), path).toBe(false);
    }
  });
  it("never a POST, which could run an action, whatever the address looks like", () => {
    for (const path of ["/icon.png", "/brand/prospera-wordmark.svg", "/favicon.ico", "/opportunities/x.png"]) expect(isStaticAssetRequest("POST", path), path).toBe(false);
  });
});

describe("an account that still has to choose a password", () => {
  it("is left alone on the pages that say where it stands, and nowhere else", () => {
    for (const path of ["/", "/access-pending", "/invited"]) expect(waitsForPassword(path), path).toBe(true);
    for (const path of ["/review", "/orbit", "/login", "/set-password", "/access-pending-2"]) expect(waitsForPassword(path), path).toBe(false);
  });
});

describe("what a refused request gets", () => {
  it("a page view is sent to the pending page; an API call or an action is refused outright", () => {
    expect(refusal({ path: "/review", serverAction: false })).toBe("redirect");
    expect(refusal({ path: "/api/investigators/search", serverAction: false })).toBe("forbid");
    expect(refusal({ path: "/review", serverAction: true })).toBe("forbid");
  });
});

describe("the database's answer", () => {
  it("is read as given, and anything unexpected is an error, which is refused", () => {
    expect(toAccessState("granted")).toBe("granted");
    expect(toAccessState("revoked")).toBe("revoked");
    for (const odd of [null, undefined, true, "GRANTED", "yes", { state: "granted" }, ""]) expect(toAccessState(odd), JSON.stringify(odd)).toBe("error");
  });
});

describe("what a signed-out visitor can reach", () => {
  it("the waitlist, its endpoints and the invitation page, only while Prospera is invite-only", () => {
    for (const path of ["/", "/invited", "/api/waitlist", "/api/waitlist/sign-in-link"]) {
      expect(isBetaPublicPath(path), path).toBe(true);
      expect(isPublicPath(path, { inviteOnly: true }), path).toBe(true);
      expect(isPublicPath(path, { inviteOnly: false }), path).toBe(false);
      expect(isPublicPath(path), path).toBe(false);
    }
  });
  it("never the app, the pending page or the admin pages", () => {
    for (const path of ["/review", "/orbit", "/access-pending", "/admin/waitlist", "/api/investigators/search"]) expect(isPublicPath(path, { inviteOnly: true }), path).toBe(false);
  });
  it("and what was public before still is, either way", () => {
    for (const path of ["/login", "/auth/confirm", "/invite/abc", "/r/abc", "/i/abc", "/biosketch/abc", "/api/cron/sync"]) {
      expect(isPublicPath(path, { inviteOnly: true }), path).toBe(true);
      expect(isPublicPath(path), path).toBe(true);
    }
  });
});
