/**
 * The server read behind "Also in range for what you might raise": each of
 * a person's listed notices is read the way its own page reads it, and
 * nothing is written. The notice pages and Atlas are stood in for; every
 * person and notice is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  asked: [] as Array<{ id: string; community: string | null }>,
  atOnce: 0,
  most: 0,
  unavailable: new Set<string>(),
  gone: new Set<string>(),
  failing: new Set<string>(),
  together: null as Map<string, number> | null | "throw",
  togetherAsks: [] as Array<{ person: string; others: string[] }>,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", () => ({ getCatalogIndex: async () => new Map() }));
vi.mock("@/lib/orbit/opportunity/load", async () => {
  const { fixturePageFacts } = await import("@/lib/orbit/fixtures/opportunity");
  return {
    loadOpportunityFacts: async (_context: unknown, id: string, community: string | null) => {
      world.asked.push({ id, community });
      world.atOnce += 1;
      world.most = Math.max(world.most, world.atOnce);
      await new Promise((done) => setTimeout(done, 1));
      world.atOnce -= 1;
      if (world.failing.has(id)) throw new Error("the database did not answer");
      if (world.gone.has(id)) return null;
      const facts = fixturePageFacts(id, { community: null, includeLeads: false });
      return facts && world.unavailable.has(id) ? { ...facts, matching: "unavailable", people: [] } : facts;
    },
  };
});
vi.mock("@/lib/orbit/connections/load", () => ({
  loadPapersTogether: async (_context: unknown, person: string, others: string[]) => {
    world.togetherAsks.push({ person, others });
    if (world.together === "throw") throw new Error("Atlas did not answer");
    return world.together;
  },
}));

import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { loadAlsoInRange } from "@/lib/orbit/people/profile-load";
import { ALSO_NOTICES } from "@/lib/orbit/people/profile-rules";

const context = { fixtures: true } as unknown as OrbitContext;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
const MAYA = person("maya").id;
/** Two invented notices that list other people in range beside Maya, and one that lists nobody else. */
const [SHARED, ALSO_SHARED, ALONE] = ["00000000-0000-4000-8000-000000000101", "00000000-0000-4000-8000-000000000102", "00000000-0000-4000-8000-000000000103"];

beforeEach(() => {
  world.asked.length = 0;
  world.togetherAsks.length = 0;
  world.atOnce = 0;
  world.most = 0;
  world.unavailable.clear();
  world.gone.clear();
  world.failing.clear();
  world.together = null;
});

describe("who else is in range for a person's listed notices", () => {
  it("reads each notice once, for the whole team, and gives the other people its page lists in range", async () => {
    const facts = (await loadAlsoInRange(context, { investigatorId: MAYA, notices: [SHARED, ALONE, ALSO_SHARED] }))!;
    expect(world.asked).toEqual([SHARED, ALONE, ALSO_SHARED].map((id) => ({ id, community: null })));
    expect(facts.notices.map((n) => [n.opportunityId, n.people.map((p) => `${p.name}: ${p.tier}`)])).toEqual([
      [SHARED, ["Theo Shah: close_fit", "Eli Navarro: worth_checking", "Sana Ellis: worth_checking"]],
      [ALONE, []],
      [ALSO_SHARED, ["Eli Navarro: worth_checking", "Theo Shah: worth_checking"]],
    ]);
    // The person is never in their own list.
    expect(facts.notices.flatMap((n) => n.people.map((p) => p.id))).not.toContain(MAYA);
  });

  it("asks Atlas once for the papers shared with everyone found, and says nothing where Atlas cannot say", async () => {
    world.together = new Map([[person("eli").id, 6], [person("sana").id, 0]]);
    const facts = (await loadAlsoInRange(context, { investigatorId: MAYA, notices: [SHARED, ALSO_SHARED] }))!;
    expect(world.togetherAsks).toHaveLength(1);
    expect(world.togetherAsks[0]!.person).toBe(MAYA);
    expect(new Set(world.togetherAsks[0]!.others)).toEqual(new Set([person("theo").id, person("eli").id, person("sana").id]));
    expect(facts.together).toEqual({ [person("eli").id]: 6, [person("sana").id]: 0 });

    world.together = null;
    expect((await loadAlsoInRange(context, { investigatorId: MAYA, notices: [SHARED] }))!.together).toBeNull();
    world.together = "throw";
    const stillListed = (await loadAlsoInRange(context, { investigatorId: MAYA, notices: [SHARED] }))!;
    expect(stillListed.together).toBeNull();
    expect(stillListed.notices[0]!.people).toHaveLength(3);
  });

  it("does not ask Atlas when nobody else is in range, or the server when no notice is asked about", async () => {
    expect(await loadAlsoInRange(context, { investigatorId: MAYA, notices: [ALONE] })).toEqual({ notices: [{ opportunityId: ALONE, people: [] }], together: null });
    expect(world.togetherAsks).toHaveLength(0);
    expect(await loadAlsoInRange(context, { investigatorId: MAYA, notices: [] })).toEqual({ notices: [], together: null });
    expect(world.asked).toHaveLength(1);
  });

  it("reads at most seven notices, a few at a time, and the same notice only once", async () => {
    const many = FIXTURE_NOTICES.map((n) => n.id);
    expect(many.length).toBeGreaterThan(ALSO_NOTICES);
    await loadAlsoInRange(context, { investigatorId: MAYA, notices: [SHARED, SHARED, ...many] });
    expect(world.asked).toHaveLength(ALSO_NOTICES);
    expect(new Set(world.asked.map((a) => a.id)).size).toBe(ALSO_NOTICES);
    expect(world.most).toBeLessThanOrEqual(2);
  });

  it("leaves out a notice whose assessments could not be read, rather than saying nobody is in range for it", async () => {
    world.unavailable.add(SHARED);
    const facts = (await loadAlsoInRange(context, { investigatorId: MAYA, notices: [SHARED, ALSO_SHARED] }))!;
    expect(facts.notices.map((n) => n.opportunityId)).toEqual([ALSO_SHARED]);
    // Where none could be read, the answer is that it could not be read.
    world.unavailable.add(ALSO_SHARED);
    expect(await loadAlsoInRange(context, { investigatorId: MAYA, notices: [SHARED, ALSO_SHARED] })).toBeNull();
  });

  it("leaves out a notice that is no longer in the catalog, and answers null when a read fails", async () => {
    world.gone.add(SHARED);
    expect((await loadAlsoInRange(context, { investigatorId: MAYA, notices: [SHARED, ALSO_SHARED] }))!.notices.map((n) => n.opportunityId)).toEqual([ALSO_SHARED]);
    world.failing.add(ALSO_SHARED);
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await loadAlsoInRange(context, { investigatorId: MAYA, notices: [SHARED, ALSO_SHARED] })).toBeNull();
    expect(warned).toHaveBeenCalled();
    warned.mockRestore();
  });
});
