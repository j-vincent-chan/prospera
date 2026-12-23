/**
 * The gate every Orbit address goes through: the classic layout's checks,
 * then the team's switch. Session, database and navigation are stand-ins, so
 * this runs with no Supabase and asserts what each case does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  user: null as { id: string } | null,
  workspace: undefined as { workspace: { id: string; name: string; archived: boolean } | null } | null | undefined,
  teamRow: { data: null as unknown, error: null as { message: string } | null },
  communities: [] as Array<{ id: string; slug: string; label: string; active: boolean; memberCount: number }>,
  asked: [] as string[],
}));

// `cache` exists only in the server build of React; a pass-through is what one request sees.
vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@/lib/auth/session", () => ({
  getSessionUser: async () => (world.asked.push("user"), world.user),
  getSessionWorkspace: async () => (world.asked.push("workspace"), world.workspace),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({
    from: (table: string) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => (world.asked.push(`db:${table}`), world.teamRow) }) }) }),
  }),
}));
vi.mock("@/lib/communities/queries", () => ({ loadCommunityOptions: async () => (world.asked.push("communities"), world.communities) }));

import { getOrbitContext } from "@/lib/orbit/context";

const TEAM = { id: "team-1", name: "Fixtures team", archived: false };

beforeEach(() => {
  world.user = { id: "user-1" };
  world.workspace = { workspace: TEAM };
  world.teamRow = { data: { interface: "orbit_preview" }, error: null };
  world.communities = [{ id: "c-1", slug: "immunox", label: "ImmunoX", active: true, memberCount: 3 }];
  world.asked = [];
  vi.stubEnv("ORBIT_FIXTURES", "");
  vi.stubEnv("VERCEL", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("who may open Orbit", () => {
  it("sends a signed-out visitor to sign in", async () => {
    world.user = null;
    await expect(getOrbitContext()).rejects.toThrow("REDIRECT /login");
    expect(world.asked).toEqual(["user"]);
  });

  it("sends someone with no profile to sign in, and someone with no team to onboarding", async () => {
    world.workspace = null;
    await expect(getOrbitContext()).rejects.toThrow("REDIRECT /login");
    world.workspace = { workspace: null };
    await expect(getOrbitContext()).rejects.toThrow("REDIRECT /onboarding");
  });

  it("is a 404 for a team on classic, before anything else is read", async () => {
    world.teamRow = { data: { interface: "classic" }, error: null };
    await expect(getOrbitContext()).rejects.toThrow("NOT_FOUND");
    expect(world.asked).toEqual(["user", "workspace", "db:teams"]);
  });

  it("is a 404 on a database without the column, and for a value outside the list", async () => {
    world.teamRow = { data: null, error: { message: "column teams.interface does not exist" } };
    await expect(getOrbitContext()).rejects.toThrow("NOT_FOUND");
    world.teamRow = { data: { interface: "orbit_everywhere" }, error: null };
    await expect(getOrbitContext()).rejects.toThrow("NOT_FOUND");
    expect(world.asked).not.toContain("communities");
  });

  it("opens for a team on the preview, with its communities", async () => {
    const context = await getOrbitContext();
    expect(context).toMatchObject({ fixtures: false, team: TEAM, classicAvailable: true, communities: [{ id: "c-1", slug: "immunox", label: "ImmunoX" }] });
    expect(context.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("says whether Orbit is the team's default or a preview beside classic", async () => {
    expect((await getOrbitContext()).isDefault).toBe(false);
  });

  it("opens for a team whose default is Orbit, and says so", async () => {
    world.teamRow = { data: { interface: "orbit" }, error: null };
    expect((await getOrbitContext()).isDefault).toBe(true);
  });

  it("still opens when the community list cannot be read", async () => {
    world.communities = Promise.reject(new Error("timeout")) as never;
    const context = await getOrbitContext();
    expect(context.communities).toEqual([]);
  });
});

describe("fixtures mode", () => {
  it("answers with the invented team and reads no session and no database", async () => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    world.user = null;
    const context = await getOrbitContext();
    expect(context.fixtures).toBe(true);
    expect(context.communities.map((c) => c.label)).toEqual(["ImmunoX", "Diabetes Center"]);
    expect(context.today).toBe("2026-12-21");
    expect(world.asked).toEqual([]);
  });

  it("shows the preview unless asked for the default's frame", async () => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect((await getOrbitContext()).isDefault).toBe(false);
    vi.stubEnv("ORBIT_FIXTURES_INTERFACE", "orbit");
    expect((await getOrbitContext()).isDefault).toBe(true);
  });

  it("says classic screens are out of reach when no database is configured", async () => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    expect((await getOrbitContext()).classicAvailable).toBe(false);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "placeholder");
    expect((await getOrbitContext()).classicAvailable).toBe(true);
  });

  it("is ignored in production: the real checks run, and a signed-out visitor is sent to sign in", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("ORBIT_FIXTURES", "1");
    vi.stubEnv("NODE_ENV", "production");
    world.user = null;
    await expect(getOrbitContext()).rejects.toThrow("REDIRECT /login");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VERCEL", "1");
    await expect(getOrbitContext()).rejects.toThrow("REDIRECT /login");
  });
});
