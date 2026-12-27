/**
 * The two public endpoints and the sign-out route, at the edge: what they do
 * with the switch off, with no database, and with a post from another site.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as joinWaitlist } from "@/app/api/waitlist/route";
import { POST as askForLink } from "@/app/api/waitlist/sign-in-link/route";
import { POST as signOutRoute } from "@/app/auth/sign-out/route";

const world = vi.hoisted(() => ({ serviceRole: false, signedOut: 0, rpc: [] as string[] }));

vi.mock("@/lib/supabase/admin-service", () => ({
  createServiceRoleClient: () =>
    world.serviceRole
      ? {
          rpc: async (name: string, args: Record<string, unknown>) => {
            world.rpc.push(`${name}:${Object.keys(args).join(",")}`);
            return name === "beta_rate_limit_hit" ? { data: true, error: null } : { data: null, error: null };
          },
        }
      : null,
}));
vi.mock("next/headers", () => ({ cookies: () => ({ getAll: () => [], set: () => {} }) }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { signOut: async () => void (world.signedOut += 1) } }) }));

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`https://prospera.ucsf.edu${path}`, {
    method: "POST",
    headers: { origin: "https://prospera.ucsf.edu", host: "prospera.ucsf.edu", "content-type": "application/json", "x-forwarded-for": "203.0.113.7", ...headers },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  world.serviceRole = false;
  world.signedOut = 0;
  world.rpc = [];
  vi.stubEnv("INVITE_ONLY_MODE", "true");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role");
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/waitlist", () => {
  it("does not exist while Prospera is not invite-only", async () => {
    vi.stubEnv("INVITE_ONLY_MODE", "false");
    world.serviceRole = true;
    const res = await joinWaitlist(post("/api/waitlist", { email: "ada@ucsf.edu" }));
    expect(res.status).toBe(404);
    expect(world.rpc).toEqual([]);
    expect((await askForLink(post("/api/waitlist/sign-in-link", { email: "ada@ucsf.edu" }))).status).toBe(404);
  });

  it("stores the address through the database's own function and answers ok, uncached", async () => {
    world.serviceRole = true;
    const res = await joinWaitlist(post("/api/waitlist", { email: "Ada@UCSF.edu" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(world.rpc.at(-1)).toBe("beta_waitlist_join:p_email");
    expect(world.rpc.filter((c) => c.startsWith("beta_rate_limit_hit")).length).toBe(2);
  });

  it("says something went wrong, and no more, when the server has no database", async () => {
    const res = await joinWaitlist(post("/api/waitlist", { email: "ada@ucsf.edu" }));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false, error: "Something went wrong. Please try again." });
  });

  it("refuses a post from another site before anything is stored", async () => {
    world.serviceRole = true;
    const res = await joinWaitlist(post("/api/waitlist", { email: "ada@ucsf.edu" }, { origin: "https://evil.example" }));
    expect(res.status).toBe(403);
    expect(world.rpc).toEqual([]);
  });

  it("writes nothing to the server's log", async () => {
    world.serviceRole = true;
    const spies = (["log", "info", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    await joinWaitlist(post("/api/waitlist", { email: "ada@ucsf.edu" }));
    await joinWaitlist(post("/api/waitlist", { email: "not-an-address" }));
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    spies.forEach((s) => s.mockRestore());
  });
});

describe("POST /auth/sign-out", () => {
  const form = (next: string | null, headers: Record<string, string> = {}) => {
    const body = new URLSearchParams();
    if (next !== null) body.set("next", next);
    return new Request("https://prospera.ucsf.edu/auth/sign-out", { method: "POST", headers: { origin: "https://prospera.ucsf.edu", host: "prospera.ucsf.edu", "content-type": "application/x-www-form-urlencoded", ...headers }, body });
  };

  it("signs out and goes where the form said, on this site only", async () => {
    const res = await signOutRoute(form("/"));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://prospera.ucsf.edu/");
    expect(world.signedOut).toBe(1);
    for (const elsewhere of ["https://evil.example", "//evil.example", "evil", null]) {
      expect((await signOutRoute(form(elsewhere))).headers.get("location"), String(elsewhere)).toBe("https://prospera.ucsf.edu/login");
    }
  });

  it("does not sign anyone out for a post from another site", async () => {
    const res = await signOutRoute(form("/", { origin: "https://evil.example" }));
    expect(res.status).toBe(303);
    expect(world.signedOut).toBe(0);
  });
});
