/**
 * The search endpoint: the gate comes before any load, the address is read
 * the way the page reads it, and the answer is never stored.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ order: [] as string[], gate: null as Error | null, loads: [] as Array<{ request: unknown; community: string | null }> }));

vi.mock("@/lib/orbit/context", () => ({
  getOrbitContext: async () => {
    world.order.push("gate");
    if (world.gate) throw world.gate;
    return { fixtures: true, communities: [{ id: "c1", slug: "immunox", label: "ImmunoX" }] };
  },
}));
vi.mock("@/lib/orbit/opportunities/load", () => ({
  loadOpportunities: async (_context: unknown, request: unknown, community: string | null) => {
    world.order.push("load");
    world.loads.push({ request, community });
    return { result: { status: "ok" }, searches: [], tries: [], classicSearches: 0, watchingSearchId: null };
  },
}));

import { GET } from "./route";

const get = (query: string) => GET(new Request(`http://localhost/orbit/opportunities/search${query}`));

beforeEach(() => {
  world.order = [];
  world.gate = null;
  world.loads = [];
});

describe("the search endpoint", () => {
  it("passes the gate before it loads anything", async () => {
    await get("?q=heart+failure");
    expect(world.order).toEqual(["gate", "load"]);
  });

  it("loads nothing for someone the gate turns away", async () => {
    world.gate = new Error("NEXT_NOT_FOUND");
    await expect(get("?q=heart+failure")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(world.order).toEqual(["gate"]);
  });

  it("reads the address the way the page does", async () => {
    await get("?q=R01+due+before+March&view=all&sort=date&n=50&closed=1&community=immunox");
    expect(world.loads).toEqual([{ request: { q: "R01 due before March", view: "all", sort: "date", shown: 50, closed: true }, community: "immunox" }]);
  });

  it("reads a community that is not on the list as all communities", async () => {
    await get("?community=someone-elses");
    expect(world.loads[0]?.community).toBeNull();
  });

  it("answers as data that no browser or proxy may keep", async () => {
    const res = await get("");
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toMatchObject({ result: { status: "ok" } });
  });
});
