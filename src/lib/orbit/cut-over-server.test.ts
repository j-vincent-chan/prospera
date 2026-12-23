import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ teamId: "team-1" as string | null, teamInterface: "orbit" as string, cookie: false, reads: 0 }));

vi.mock("next/headers", () => ({ cookies: () => ({ get: (name: string) => (world.cookie && name === "prospera_classic" ? { name, value: "1" } : undefined) }) }));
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

import { leadToOrbit } from "@/lib/orbit/cut-over-server";

const PERSON = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  world.teamId = "team-1";
  world.teamInterface = "orbit";
  world.cookie = false;
  world.reads = 0;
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
