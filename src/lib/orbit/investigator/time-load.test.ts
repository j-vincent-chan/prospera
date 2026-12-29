/**
 * The grants on a person's Today are the ones the office's profile of them
 * shows: the same record, with the same corrections over it. Everyone here
 * is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ on: true, asked: [] as string[], fail: false }));
vi.mock("@/lib/orbit/record/on", () => ({ recordOn: () => world.on }));
vi.mock("@/lib/orbit/people/atlas-source", async () => {
  const { fixtureResearch } = await import("@/lib/orbit/fixtures/research");
  return {
    readAtlasGrants: async (_db: unknown, id: string) => {
      world.asked.push(id);
      if (world.fail) throw new Error("no answer");
      const r = fixtureResearch(id);
      return r ? { state: "ready", grants: r.grants } : { state: "not_in_atlas" };
    },
  };
});

import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { loadMeGrants } from "@/lib/orbit/investigator/time-load";
import { keepCorrection } from "@/lib/orbit/record/store";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";

const MAYA = FIXTURE_PEOPLE.find((p) => p.key === "maya")!.id;
const OFFICE = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000a2";
const AWARD = "fixture-award-maya";
let db: ReturnType<typeof memoryDb>;
const endFor = async (teamId: string) => {
  const a = await loadMeGrants(db as never, { investigatorId: MAYA, teamId }, FIXTURE_TODAY);
  return a.state === "ready" ? a.grants!.find((g) => g.key === AWARD)!.end : a.state;
};

beforeEach(async () => {
  Object.assign(world, { on: true, asked: [], fail: false });
  db = memoryDb({ record_corrections: [] });
  await keepCorrection(db as never, { investigatorId: MAYA, teamId: OFFICE, row: { kind: "grant", key: AWARD, label: "A grant", field: "end_date", oldValue: "2027-08-31", newValue: "2028-08-31", note: null }, replaces: [], now: new Date(`${FIXTURE_TODAY}T18:00:00Z`) });
});

describe("a person's own grants", () => {
  it("carry the corrections this office's profile shows, and no other office's", async () => {
    expect(await endFor(OFFICE)).toBe("2028-08-31");
    expect(await endFor(OTHER)).toBe("2027-08-31");
    expect(new Set(world.asked)).toEqual(new Set([MAYA]));
  });

  it("are the record's own where corrections are off", async () => {
    world.on = false;
    expect(await endFor(OFFICE)).toBe("2027-08-31");
  });

  it("answer that they could not be read rather than fail the page", async () => {
    world.fail = true;
    expect(await endFor(OFFICE)).toBe("unavailable");
  });
});
