/**
 * What the office's profile of a person shows of that person's corrections
 * (profile spec, section 12; decision Q6): the change at once, marked
 * "Corrected by {first}, {date}", read for this office only, and only where
 * the page is on. Everyone here is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ on: true, db: null as unknown, asked: [] as string[], unread: false }));
vi.mock("server-only", () => ({}));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => world.db }));
vi.mock("@/lib/orbit/record/on", () => ({ recordOn: () => world.on, recordSendOn: () => false }));
// Prospera's copy of Atlas, standing in.
vi.mock("@/lib/orbit/people/atlas-source", async () => {
  const { fixtureResearch: record } = await import("@/lib/orbit/fixtures/research");
  return { readAtlasRecord: async (_db: unknown, id: string) => (world.asked.push(id), world.unread ? { state: "unavailable" } : { state: "ready", name: "An invented person", record: record(id)! }), readAtlasList: async () => new Map(),
    readAtlasRunning: async () => new Map(["maya", "eli"].map((key, i) => { const id = `00000000-0000-4000-8000-00000000000${i + 1}`; return [id, record(id)!.grants]; })) };
});

import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { buildFunding } from "@/lib/orbit/people/funding";
import { buildPapers } from "@/lib/orbit/people/papers";
import { ownFunding } from "@/lib/orbit/people/profile";
import { loadResearch, loadRunningAwards } from "@/lib/orbit/people/research-load";
import { keepCorrection } from "@/lib/orbit/record/store";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";

const MAYA = FIXTURE_PEOPLE.find((p) => p.key === "maya")!;
const ELI = FIXTURE_PEOPLE.find((p) => p.key === "eli")!;
const OFFICE = "00000000-0000-4000-8000-0000000000a1";
const OTHER_OFFICE = "00000000-0000-4000-8000-0000000000a2";
const AWARD = "fixture-award-maya";
const live = (team = OFFICE) => ({ fixtures: false, today: FIXTURE_TODAY, team: { id: team, name: "Office" } }) as never;
const fixtures = { fixtures: true, today: FIXTURE_TODAY, team: { id: OFFICE, name: "Fixtures team" } } as never;
const ready = async (answer: ReturnType<typeof loadResearch>) => {
  const a = await answer;
  if (a.state !== "ready") throw new Error(a.state);
  return a;
};

beforeEach(async () => {
  const db = memoryDb({ record_corrections: [] });
  world.db = db;
  world.on = true;
  world.asked = [];
  world.unread = false;
  const admin = db as never;
  const now = new Date(`${FIXTURE_TODAY}T18:00:00Z`);
  await keepCorrection(admin, { investigatorId: MAYA.id, teamId: OFFICE, row: { kind: "grant", key: AWARD, label: "Regulatory T cells and beta cell survival", field: "end_date", oldValue: "2027-08-31", newValue: "2028-08-31", note: "A NOTE-FOR-THE-REVIEWER" }, replaces: [], now });
  await keepCorrection(admin, { investigatorId: MAYA.id, teamId: OFFICE, row: { kind: "paper", key: "fixture-maya-0-00", label: "Mechanisms of T cell regulation", field: "not_mine", oldValue: "mine", newValue: "not_mine", note: null }, replaces: [], now });
  await keepCorrection(admin, { investigatorId: MAYA.id, teamId: OFFICE, row: { kind: "grant", key: AWARD, label: "Regulatory T cells and beta cell survival", field: "other", oldValue: null, newValue: null, note: "SOMETHING-ELSE-NOTE" }, replaces: [], now });
});

describe("the office's profile", () => {
  it("shows the change at once, marked with the person's first name and the day", async () => {
    const a = await ready(loadResearch(live(), MAYA.id, MAYA.name, { colors: "profile", correctedBy: "Maya" }));
    const award = a.view.grants.rows!.find((g) => g.key === AWARD)!;
    expect(award).toMatchObject({ end: "2028-08-31", corrected: "Corrected by Maya, Dec 21" });
    expect(a.corrected!.map((c) => [c.kind, c.field, c.mark])).toEqual([["grant", "end_date", "Corrected by Maya, Dec 21"], ["paper", "not_mine", "Corrected by Maya, Dec 21"]]);
    // The funding the page works out follows the corrected date, and the row carries the mark.
    const funding = buildFunding({ research: a.view, listed: [], firstName: "Maya", today: FIXTURE_TODAY, funding: ownFunding(a.view.grants.rows, FIXTURE_TODAY) });
    expect(funding.awards.rows!.find((r) => r.key === AWARD)).toMatchObject({ ends: "Ends August 31, 2028", corrected: "Corrected by Maya, Dec 21" });
    // The paper that is not theirs is out of the list and out of the counts.
    expect(a.view.papers.rows.some((p) => p.pmid === "fixture-maya-0-00")).toBe(false);
    expect(buildPapers({ research: a.view, listed: [], firstName: "Maya" }).counts.all).toBe(85);
  });

  it("carries no note: what the person wrote for the reviewer stays with the reviewer", async () => {
    const a = await ready(loadResearch(live(), MAYA.id, MAYA.name, { colors: "profile", correctedBy: "Maya" }));
    expect(JSON.stringify(a)).not.toMatch(/NOTE-FOR-THE-REVIEWER|SOMETHING-ELSE-NOTE/);
  });

  it("shows another office the source's record, unmarked", async () => {
    const a = await ready(loadResearch(live(OTHER_OFFICE), MAYA.id, MAYA.name, { colors: "profile", correctedBy: "Maya" }));
    expect(a.corrected).toEqual([]);
    expect(a.view.grants.rows!.find((g) => g.key === AWARD)).toMatchObject({ end: "2027-08-31" });
    expect(a.view.grants.rows!.find((g) => g.key === AWARD)!.corrected).toBeUndefined();
  });

  it("never lays one person's changes over another person's profile", async () => {
    const a = await ready(loadResearch(live(), ELI.id, ELI.name, { colors: "profile", correctedBy: "Eli" }));
    expect(a.corrected).toEqual([]);
    expect(JSON.stringify(a.view)).not.toContain("Corrected by");
  });

  it("is exactly as it was while the page is off, and where the older page asks", async () => {
    const before = await ready(loadResearch(live(), MAYA.id, MAYA.name, { colors: "profile" }));
    world.on = false;
    const off = await ready(loadResearch(live(), MAYA.id, MAYA.name, { colors: "profile", correctedBy: "Maya" }));
    expect(off.corrected).toBeUndefined();
    expect(off.view).toEqual(before.view);
    expect(before.view.grants.rows!.find((g) => g.key === AWARD)!.end).toBe("2027-08-31");
  });

  it("shows the source's record when the corrections cannot be read", async () => {
    world.db = null;
    const a = await ready(loadResearch(live(), MAYA.id, MAYA.name, { colors: "profile", correctedBy: "Maya" }));
    expect(a.corrected).toEqual([]);
    expect(a.view.grants.rows!.find((g) => g.key === AWARD)!.end).toBe("2027-08-31");
  });

  it("in fixtures mode, shows the invented changes only when asked to", async () => {
    const plain = await ready(loadResearch(fixtures, MAYA.id, MAYA.name, { colors: "profile", correctedBy: "Maya" }));
    expect(plain.corrected).toEqual([]);
    const looked = await ready(loadResearch(fixtures, MAYA.id, MAYA.name, { colors: "profile", correctedBy: "Maya", changes: true }));
    expect(looked.corrected!.map((c) => c.field)).toEqual(["not_mine", "end_date"]);
  });
});

describe("everyone's running awards, for Insights", () => {
  const end = async (team?: string) => (await loadRunningAwards(live(team)))!.get(MAYA.id)?.find((g) => g.key === AWARD)?.end;
  it("have the end date the person's own page shows, for this office alone", async () => {
    expect(await end()).toBe("2028-08-31");
    expect(world.asked).toEqual([MAYA.id]);
    expect(await end(OTHER_OFFICE)).toBe("2027-08-31");
    world.on = false;
    expect(await end()).toBe("2027-08-31");
  });
  it("leave out someone whose corrected awards cannot be read, and nobody else", async () => {
    world.unread = true;
    const running = (await loadRunningAwards(live()))!;
    expect([running.get(MAYA.id), running.get(ELI.id)!.length > 0]).toEqual([null, true]);
  });
});
