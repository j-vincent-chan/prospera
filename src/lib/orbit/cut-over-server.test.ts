import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ teamId: "team-1" as string | null, teamInterface: "orbit" as string, cookie: false, reads: 0, headers: {} as Record<string, string> }));

vi.mock("next/headers", () => ({
  cookies: () => ({ get: (name: string) => (world.cookie && name === "prospera_classic" ? { name, value: "1" } : undefined) }),
  headers: () => ({ get: (name: string) => world.headers[name] ?? null }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("@/lib/auth/session", () => ({ getSessionWorkspace: async () => (world.teamId ? { workspace: { id: world.teamId } } : { workspace: null }) }));
vi.mock("@/lib/orbit/interface-cached", () => ({
  getTeamInterface: async () => {
    world.reads += 1;
    return world.teamInterface;
  },
}));

import { leadToOrbit, leadToOrbitBeforeTheFrame } from "@/lib/orbit/cut-over-server";

const PERSON = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  world.teamId = "team-1";
  world.teamInterface = "orbit";
  world.cookie = false;
  world.reads = 0;
  world.headers = {};
});

describe("leadToOrbit", () => {
  it("sends a team whose default is Orbit to Orbit's page", async () => {
    await expect(leadToOrbit("/review", {})).rejects.toThrow("REDIRECT /orbit");
    await expect(leadToOrbit(`/investigators/${PERSON}`, {})).rejects.toThrow(`REDIRECT /orbit/people/${PERSON}`);
  });

  it("does nothing for a classic team or a preview team", async () => {
    for (const value of ["classic", "orbit_preview"]) {
      world.teamInterface = value;
      await expect(leadToOrbit("/review", {})).resolves.toBeUndefined();
      await expect(leadToOrbit(`/opportunities/${PERSON}`, {})).resolves.toBeUndefined();
    }
  });

  it("does nothing for someone with no team", async () => {
    world.teamId = null;
    await expect(leadToOrbit("/opportunities", {})).resolves.toBeUndefined();
  });

  it("shows classic to someone who chose the classic screens", async () => {
    world.cookie = true;
    await expect(leadToOrbit("/review", {})).resolves.toBeUndefined();
    expect(world.reads).toBe(0);
  });

  it("shows the classic page when the address asks for it, without reading anything", async () => {
    await expect(leadToOrbit("/review", { classic: "1" })).resolves.toBeUndefined();
    await expect(leadToOrbit(`/investigators/${PERSON}`, { classic: "stay" })).resolves.toBeUndefined();
    expect(world.reads).toBe(0);
  });

  it("leaves a filtered list where it is", async () => {
    await expect(leadToOrbit("/opportunities", { saved: "abc" })).resolves.toBeUndefined();
    expect(world.reads).toBe(0);
  });
});

describe("leadToOrbitBeforeTheFrame, the classic layout's question", () => {
  it("sends a team whose default is Orbit to Orbit's page for the address the middleware passed along", async () => {
    world.headers = { "x-pathname": "/review", "x-search": "" };
    await expect(leadToOrbitBeforeTheFrame()).rejects.toThrow("REDIRECT /orbit");
    world.headers = { "x-pathname": `/opportunities/${PERSON}`, "x-search": "" };
    await expect(leadToOrbitBeforeTheFrame()).rejects.toThrow(`REDIRECT /orbit/opportunities/${PERSON}`);
  });

  it("does not count the framework's own marker on a navigation request as part of the address", async () => {
    world.headers = { "x-pathname": "/review", "x-search": "?_rsc=1a2b3" };
    await expect(leadToOrbitBeforeTheFrame()).rejects.toThrow("REDIRECT /orbit");
  });

  it("leaves an address that carries anything, or asks for classic, on the classic screen", async () => {
    for (const search of ["?notice=abc", "?classic=1", "?classic=stay", "?saved=abc&_rsc=1a2b3"]) {
      world.headers = { "x-pathname": "/review", "x-search": search };
      await expect(leadToOrbitBeforeTheFrame(), search).resolves.toBeUndefined();
    }
  });

  it("leaves the pages Orbit has no screen for where they are, without reading anything", async () => {
    for (const path of ["/calendar", "/settings", "/library", "/onboarding"]) {
      world.headers = { "x-pathname": path, "x-search": "" };
      await expect(leadToOrbitBeforeTheFrame(), path).resolves.toBeUndefined();
    }
    expect(world.reads).toBe(0);
  });

  it("does nothing when either header is missing: the pages decide, as before", async () => {
    world.headers = { "x-pathname": "/review" };
    await expect(leadToOrbitBeforeTheFrame()).resolves.toBeUndefined();
    world.headers = { "x-search": "" };
    await expect(leadToOrbitBeforeTheFrame()).resolves.toBeUndefined();
    expect(world.reads).toBe(0);
  });

  it("changes nothing for a team on classic or the preview, or for someone who chose the classic screens", async () => {
    world.headers = { "x-pathname": "/review", "x-search": "" };
    for (const v of ["classic", "orbit_preview"]) {
      world.teamInterface = v;
      await expect(leadToOrbitBeforeTheFrame(), v).resolves.toBeUndefined();
    }
    world.teamInterface = "orbit";
    world.cookie = true;
    await expect(leadToOrbitBeforeTheFrame()).resolves.toBeUndefined();
  });
});
