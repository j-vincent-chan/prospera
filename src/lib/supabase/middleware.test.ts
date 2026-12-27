/**
 * The private beta's gate, as the middleware applies it: who is let through,
 * who is sent where, and that nobody is sent in a circle. The database's
 * answer (`beta_access_check`) is stood in for here; the function itself is
 * tested in `supabase/tests/beta_access.test.sql`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

const world = vi.hoisted(() => ({ user: null as null | { id: string; email: string; user_metadata?: Record<string, unknown> }, access: "granted" as unknown, rpcError: false, rpcCalls: 0 }));

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: world.user } }) },
    rpc: async (name: string) => {
      if (name !== "beta_access_check") throw new Error(`unexpected rpc ${name}`);
      world.rpcCalls += 1;
      return world.rpcError ? { data: null, error: { message: "down" } } : { data: world.access, error: null };
    },
  }),
}));

const ADA = { id: "user-ada", email: "ada@ucsf.edu" };

function request(path: string, init: { method?: string; headers?: Record<string, string> } = {}) {
  return new NextRequest(`https://prospera.ucsf.edu${path}`, { method: init.method ?? "GET", headers: init.headers });
}

/** Where a response goes: "through" for a request that carries on, a path for a redirect, a status for a refusal. */
async function outcome(path: string, init?: Parameters<typeof request>[1]): Promise<string | number> {
  const res = await updateSession(request(path, init));
  const location = res.headers.get("location");
  if (location) {
    const url = new URL(location);
    return url.pathname + url.search;
  }
  return res.status === 200 ? "through" : res.status;
}

beforeEach(() => {
  world.user = null;
  world.access = "granted";
  world.rpcError = false;
  world.rpcCalls = 0;
  vi.stubEnv("INVITE_ONLY_MODE", "true");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:59999");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test");
  vi.stubEnv("ORBIT_FIXTURES", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("a visitor who is not signed in", () => {
  it("sees the waitlist, the invitation page and the sign-in page, and can post to the waitlist", async () => {
    for (const path of ["/", "/invited", "/login", "/api/waitlist", "/api/waitlist/sign-in-link"]) expect(await outcome(path), path).toBe("through");
    expect(world.rpcCalls).toBe(0);
  });
  it("is sent to sign in from any page of the app, with the page remembered", async () => {
    expect(await outcome("/review")).toBe("/login?next=%2Freview");
    expect(await outcome("/admin/waitlist")).toBe("/login?next=%2Fadmin%2Fwaitlist");
    expect(await outcome("/access-pending")).toBe("/login?next=%2Faccess-pending");
    expect(await outcome("/orbit/people/abc")).toBe("/login?next=%2Forbit%2Fpeople%2Fabc");
  });
});

describe("a signed-in account with access", () => {
  beforeEach(() => void (world.user = ADA));
  it("goes straight through to the app, deep links included", async () => {
    for (const path of ["/review", "/orbit", "/opportunities/123", "/api/investigators/search", "/admin/waitlist"]) expect(await outcome(path), path).toBe("through");
  });
  it("is sent on from the sign-in page to where it was going", async () => {
    expect(await outcome("/login")).toBe("/review");
    expect(await outcome("/login?next=/orbit/people/abc")).toBe("/orbit/people/abc");
  });
  it("is asked once per gated request, so access taken away stops on the next one", async () => {
    expect(await outcome("/review")).toBe("through");
    world.access = "revoked";
    expect(await outcome("/review")).toBe("/access-pending");
    expect(world.rpcCalls).toBe(2);
  });
});

describe("a signed-in account without access", () => {
  beforeEach(() => void (world.user = ADA));

  it("is sent to the pending page from every page of the app, whatever the reason", async () => {
    for (const state of ["pending", "none", "rejected", "revoked", "expired", "unverified"]) {
      world.access = state;
      for (const path of ["/review", "/orbit", "/opportunities/123?tab=fit", "/team", "/onboarding", "/admin/waitlist", "/invite/sometoken"]) expect(await outcome(path), `${state} ${path}`).toBe("/access-pending");
    }
  });

  it("gets a refusal, not a page, from an API route or a server action", async () => {
    world.access = "pending";
    expect(await outcome("/api/investigators/search")).toBe(403);
    expect(await outcome("/api/funding-chat", { method: "POST" })).toBe(403);
    expect(await outcome("/review", { method: "POST", headers: { "next-action": "abc123" } })).toBe(403);
    // An action is chosen by its id, so posting it to an open address changes nothing.
    for (const path of ["/", "/login", "/access-pending", "/set-password", "/auth/continue", "/invited"]) expect(await outcome(path, { method: "POST", headers: { "next-action": "abc123" } }), path).toBe(403);
    const res = await updateSession(request("/api/investigators/search"));
    expect(await res.json()).toEqual({ error: expect.any(String) });
    expect(res.headers.get("cache-control")).toContain("no-store");
  });

  it("is refused any POST to an open page, with or without the header that names an action", async () => {
    // A form sent without JavaScript runs an action and carries no such header.
    world.access = "none";
    for (const path of ["/", "/login", "/access-pending", "/invited", "/auth/continue"]) expect(await outcome(path, { method: "POST" }), path).toBe(403);
  });

  it("can still see the waitlist and the pending page, join the waitlist and sign out, without being asked again or sent round", async () => {
    world.access = "pending";
    for (const path of ["/", "/access-pending", "/invited", "/auth/callback"]) expect(await outcome(path), path).toBe("through");
    for (const path of ["/auth/sign-out", "/auth/confirm", "/api/waitlist", "/api/waitlist/sign-in-link"]) expect(await outcome(path, { method: "POST" }), path).toBe("through");
    expect(world.rpcCalls).toBe(0);
  });

  it("following every redirect from any start ends on a page, in at most two hops", async () => {
    world.access = "none";
    for (const start of ["/login", "/review", "/login?next=/orbit", "/", "/admin/waitlist"]) {
      let at: string | number = start;
      let hops = 0;
      for (; hops < 6; hops++) {
        const next = await outcome(at as string);
        if (next === "through") break;
        at = next;
      }
      expect(hops, start).toBeLessThanOrEqual(2);
      expect(["/access-pending", "/"], start).toContain(at);
    }
  });

  it("is refused when the check itself fails or answers something unexpected", async () => {
    world.rpcError = true;
    expect(await outcome("/review")).toBe("/access-pending");
    world.rpcError = false;
    for (const odd of [null, true, "GRANTED", { state: "granted" }]) {
      world.access = odd;
      expect(await outcome("/review"), JSON.stringify(odd)).toBe("/access-pending");
    }
  });

  it("the pages for people with no account still work in a browser that happens to be signed in", async () => {
    world.access = "none";
    for (const path of ["/r/sometoken", "/i/sometoken", "/biosketch/sometoken"]) {
      expect(await outcome(path), path).toBe("through");
      expect(await outcome(path, { method: "POST", headers: { "next-action": "abc123" } }), path).toBe("through");
    }
  });
});

describe("with INVITE_ONLY_MODE off", () => {
  beforeEach(() => vi.stubEnv("INVITE_ONLY_MODE", "false"));

  it("the database is never asked, and a signed-in account goes where it always did", async () => {
    world.user = ADA;
    world.access = "none";
    for (const path of ["/review", "/orbit", "/api/investigators/search", "/admin/waitlist"]) expect(await outcome(path), path).toBe("through");
    expect(await outcome("/login")).toBe("/review");
    expect(world.rpcCalls).toBe(0);
  });

  it("a visitor is sent to sign in from the front page, as before, and the waitlist endpoints are not public", async () => {
    expect(await outcome("/")).toBe("/login");
    expect(await outcome("/invited")).toBe("/login?next=%2Finvited");
    expect(await outcome("/api/waitlist", { method: "POST" })).toBe("/login?next=%2Fapi%2Fwaitlist");
    expect(await outcome("/review")).toBe("/login?next=%2Freview");
  });
});

describe("an account that has not chosen its password yet", () => {
  beforeEach(() => void (world.user = { ...ADA, user_metadata: { password_pending: true } }));

  it("with access, is sent to choose one, and can", async () => {
    expect(await outcome("/review")).toBe("/set-password?next=%2Freview");
    expect(await outcome("/set-password")).toBe("through");
    expect(await outcome("/set-password", { method: "POST", headers: { "next-action": "abc123" } })).toBe("through");
  });

  it("without access, is shown where it stands instead of a password form it could never submit", async () => {
    world.access = "none";
    expect(await outcome("/review")).toBe("/access-pending");
    expect(await outcome("/set-password")).toBe("/access-pending");
    expect(await outcome("/set-password?next=/review")).toBe("/access-pending");
    // The pages that say where it stands are not themselves sent to the password form.
    expect(await outcome("/access-pending")).toBe("through");
    expect(await outcome("/")).toBe("through");
    expect(await outcome("/invited")).toBe("through");
    expect(await outcome("/auth/sign-out", { method: "POST" })).toBe("through");
  });

  it("with the private beta off, is sent to choose a password from everywhere, as before", async () => {
    vi.stubEnv("INVITE_ONLY_MODE", "false");
    expect(await outcome("/review")).toBe("/set-password?next=%2Freview");
    expect(await outcome("/access-pending")).toBe("/set-password?next=%2Faccess-pending");
    expect(await outcome("/")).toBe("/set-password");
    expect(await outcome("/set-password")).toBe("through");
  });
});

describe("what the middleware is shown", () => {
  it("is every request but Next's own static files: no address is left out for how it ends", async () => {
    const { config, middleware } = await import("@/middleware");
    expect(config.matcher).toEqual(["/((?!_next/static|_next/image).*)"]);
    const matches = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);
    for (const path of ["/opportunities/x.png", "/orbit/people/x.png", "/invite/x.png", "/favicon.ico", "/review", "/"]) expect(matches(path), path).toBe(true);
    for (const path of ["/_next/static/chunks/main.js", "/_next/image"]) expect(matches(path), path).toBe(false);

    // The hole this closes: an account without access posting a server action to a page whose address ends like an image.
    world.user = ADA;
    world.access = "revoked";
    const refused = await middleware(request("/opportunities/x.png", { method: "POST", headers: { "next-action": "abc123" } }));
    expect(refused.status).toBe(403);
    expect((await middleware(request("/opportunities/x.png"))).headers.get("location")).toContain("/access-pending");

    // A real image is let through without the database being asked.
    world.rpcCalls = 0;
    const image = await middleware(request("/brand/prospera-wordmark.svg"));
    expect(image.status).toBe(200);
    expect(image.headers.get("location")).toBeNull();
    expect(world.rpcCalls).toBe(0);
  });
});
