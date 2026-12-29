/**
 * "Your record", end to end through its two actions and its loader, with a
 * stand-in database. The question most tests ask is the one the plan sets:
 * a link for one person can never read or change another person's record.
 * Nobody here is real.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveCorrectionAction, undoCorrectionAction } from "@/app/actions/orbit-record-actions";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { ELI, EXPIRED_TOKEN, MAYA, OTHER_TEAM, OTHER_TEAM_TOKEN, seed, TEAM, TOKEN, WITHDRAWN_TOKEN } from "@/lib/orbit/investigator/__support__/world";
import { OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import { hashToken } from "@/lib/orbit/links/token";
import { loadRecordFacts } from "@/lib/orbit/record/load";
import { buildRecordPage } from "@/lib/orbit/record/model";
import { NOT_YOUR_RECORD, SAME_VALUE } from "@/lib/orbit/record/rules";
import { readTeamCorrections } from "@/lib/orbit/record/store";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const ELI_TOKEN = "f".repeat(43);
const ME = "00000000-0000-4000-8000-0000000000d1";
const world = vi.hoisted(() => ({ db: null as unknown, user: null as string | null, team: "", on: true, atlasReads: 0 }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => world.db }));
vi.mock("next/headers", () => ({ headers: () => ({ get: () => null }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/orbit/require-orbit", () => ({ requireOrbit: async () => (world.user ? { ok: true, actor: { userId: world.user, teamId: world.team }, admin: world.db, session: world.db } : { ok: false, error: "Sign in to continue." }) }));
vi.mock("@/lib/orbit/record/on", () => ({ recordOn: () => world.on, recordSendOn: () => false }));
// Prospera's copy of Atlas, standing in: each of the two people has their own invented record, and nobody else has one.
vi.mock("@/lib/orbit/people/atlas-source", async () => {
  const { fixtureResearch: record } = await import("@/lib/orbit/fixtures/research");
  const { MAYA: maya, ELI: eli } = await import("@/lib/orbit/investigator/__support__/world");
  const of: Record<string, string> = { [maya]: "00000000-0000-4000-8000-000000000001", [eli]: "00000000-0000-4000-8000-000000000002" };
  return {
    readAtlasRecord: async (_db: unknown, id: string) => {
      world.atlasReads += 1;
      const found = of[id] ? record(of[id]!) : null;
      return found ? { state: "ready", name: "An invented person", record: found } : { state: "not_in_atlas" };
    },
  };
});

const INVALID = { ok: false, error: "This link is not valid any more. Nothing was saved." };
const MAYA_AWARD = "fixture-award-maya";
const ELI_AWARD = "fixture-award-eli";
const fix = (over: Record<string, unknown> = {}) => ({ token: TOKEN, kind: "grant" as const, key: MAYA_AWARD, field: "end_date" as const, value: "2028-08-31", note: null, ...over });
let db: MemoryDb;
const rows = () => db.tables.record_corrections ?? [];
const link = (investigatorId: string, teamId = TEAM) => ({ investigatorId, teamId });

beforeEach(() => {
  const base = seed();
  db = memoryDb({
    ...base,
    investigator_links: [...base.investigator_links!, { id: "link-eli", investigator_id: ELI, team_id: TEAM, token_hash: hashToken(ELI_TOKEN), created_by: "user-1", created_at: "2026-12-01T00:00:00Z", expires_at: "2099-01-01T00:00:00Z", revoked_at: null }],
    investigator_accounts: [{ user_id: ME, investigator_id: MAYA, team_id: TEAM }],
    record_corrections: [],
  });
  world.db = db;
  world.user = null;
  world.team = TEAM;
  world.on = true;
  world.atlasReads = 0;
});

describe("saving a correction", () => {
  it("is kept under the person and the office the link resolves to, with the source's value read on the server", async () => {
    const res = await saveCorrectionAction(fix({ note: "An approved extension." }));
    expect(res.ok).toBe(true);
    expect(rows()).toEqual([expect.objectContaining({ investigator_id: MAYA, team_id: TEAM, record_kind: "grant", record_key: MAYA_AWARD, record_label: "Regulatory T cells and beta cell survival", field: "end_date", old_value: "2027-08-31", new_value: "2028-08-31", note: "An approved extension." })]);
  });

  it("takes the person from the link and from nothing in the request", async () => {
    const sneaky = { ...fix(), investigatorId: ELI, investigator_id: ELI, teamId: OTHER_TEAM, oldValue: "1999-01-01", label: "Not the title" } as unknown as Parameters<typeof saveCorrectionAction>[0];
    expect((await saveCorrectionAction(sneaky)).ok).toBe(true);
    expect(rows()).toEqual([expect.objectContaining({ investigator_id: MAYA, team_id: TEAM, old_value: "2027-08-31", record_label: "Regulatory T cells and beta cell survival" })]);
  });

  it("refuses a record that belongs to someone else, whichever way it is asked", async () => {
    // Maya's link, Eli's award, paper and (a made-up) study.
    expect(await saveCorrectionAction(fix({ key: ELI_AWARD }))).toEqual({ ok: false, error: NOT_YOUR_RECORD });
    expect(await saveCorrectionAction(fix({ key: ELI_AWARD, field: "not_mine", value: null }))).toEqual({ ok: false, error: NOT_YOUR_RECORD });
    expect(await saveCorrectionAction(fix({ kind: "paper", key: "fixture-eli-0-00", field: "not_mine", value: null }))).toEqual({ ok: false, error: NOT_YOUR_RECORD });
    expect(await saveCorrectionAction(fix({ kind: "trial", key: "NCT00000005", field: "status", value: "COMPLETED" }))).toEqual({ ok: false, error: NOT_YOUR_RECORD });
    // Eli's link, Maya's award.
    expect(await saveCorrectionAction(fix({ token: ELI_TOKEN }))).toEqual({ ok: false, error: NOT_YOUR_RECORD });
    expect(rows()).toEqual([]);
  });

  it("refuses the value the record already holds, and the same answer twice", async () => {
    expect(await saveCorrectionAction(fix({ value: "2027-08-31" }))).toEqual({ ok: false, error: SAME_VALUE });
    expect((await saveCorrectionAction(fix())).ok).toBe(true);
    expect(await saveCorrectionAction(fix())).toEqual({ ok: false, error: SAME_VALUE });
    expect(rows()).toHaveLength(1);
  });

  it("a later answer replaces the earlier one, so one stands for each field", async () => {
    await saveCorrectionAction(fix());
    expect((await saveCorrectionAction(fix({ value: "2029-01-31" }))).ok).toBe(true);
    expect(rows().filter((r) => !r.undone_at).map((r) => r.new_value)).toEqual(["2029-01-31"]);
    expect(rows().filter((r) => r.undone_at).map((r) => [r.new_value, r.replaced_by != null])).toEqual([["2028-08-31", true]]);
  });

  it("opens nothing for a link that is wrong, expired or withdrawn, and writes nothing", async () => {
    for (const token of ["x".repeat(43), EXPIRED_TOKEN, WITHDRAWN_TOKEN]) expect(await saveCorrectionAction(fix({ token }))).toEqual(INVALID);
    expect(await saveCorrectionAction(fix({ token: "short" }))).toMatchObject({ ok: false });
    expect(db.writes).toEqual([]);
  });

  it("refuses everything, and reads nothing, while the page's setting is off", async () => {
    world.on = false;
    expect(await saveCorrectionAction(fix())).toMatchObject({ ok: false });
    expect(await undoCorrectionAction({ token: TOKEN, id: "11111111-1111-4111-8111-111111111111" })).toMatchObject({ ok: false });
    expect(world.atlasReads).toBe(0);
    expect(db.writes).toEqual([]);
  });

  it("says so plainly where the table is not there yet", async () => {
    const without = memoryDb({ ...seed() });
    // A database that answers every read of the table with an error, as one without the migration does.
    const from = without.from;
    without.from = (table: string) => (table === "record_corrections" ? { select: () => ({ eq: () => ({ order: () => ({ limit: async () => ({ data: null, error: { message: 'relation "record_corrections" does not exist' } }) }) }) }) } : from(table));
    world.db = without;
    expect(await saveCorrectionAction(fix())).toEqual({ ok: false, error: "Changes cannot be saved just now. Nothing was saved." });
  });

  it("works the same for an account that is also an investigator, and only for that account", async () => {
    world.user = ME;
    expect((await saveCorrectionAction(fix({ token: OWN_ACCOUNT }))).ok).toBe(true);
    expect(rows()).toEqual([expect.objectContaining({ investigator_id: MAYA, team_id: TEAM })]);
    world.user = "00000000-0000-4000-8000-0000000000d2";
    expect(await saveCorrectionAction(fix({ token: OWN_ACCOUNT, value: "2030-01-31" }))).toEqual(INVALID);
    world.user = null;
    expect(await saveCorrectionAction(fix({ token: OWN_ACCOUNT, value: "2030-01-31" }))).toEqual(INVALID);
    expect(rows()).toHaveLength(1);
  });
});

describe("undoing", () => {
  it("undoes the person's own change", async () => {
    const saved = await saveCorrectionAction(fix());
    const id = saved.ok ? saved.id : "";
    expect(await undoCorrectionAction({ token: TOKEN, id })).toEqual({ ok: true });
    expect(rows()[0]!.undone_at).toBeTruthy();
    expect(await undoCorrectionAction({ token: TOKEN, id })).toMatchObject({ ok: false });
  });

  it("cannot undo another person's change, even with its id", async () => {
    const saved = await saveCorrectionAction(fix());
    const id = saved.ok ? saved.id : "";
    expect(await undoCorrectionAction({ token: ELI_TOKEN, id })).toMatchObject({ ok: false });
    expect(await undoCorrectionAction({ token: "x".repeat(43), id })).toMatchObject({ ok: false });
    expect(rows()[0]!.undone_at ?? null).toBeNull();
  });
});

describe("reading", () => {
  it("a person's page holds their own record and their own changes, and nothing of anyone else's", async () => {
    await saveCorrectionAction(fix({ note: "MAYA-ONLY-NOTE" }));
    await saveCorrectionAction(fix({ token: ELI_TOKEN, key: ELI_AWARD, value: "2027-06-30", note: "ELI-ONLY-NOTE" }));
    const mine = JSON.stringify(buildRecordPage((await loadRecordFacts(db as never, link(MAYA), "2026-12-21"))!));
    const theirs = JSON.stringify(buildRecordPage((await loadRecordFacts(db as never, link(ELI), "2026-12-21"))!));
    expect(mine).toContain("MAYA-ONLY-NOTE");
    expect(mine).toContain("Regulatory T cells and beta cell survival");
    expect(mine).not.toContain("ELI-ONLY-NOTE");
    expect(mine).not.toContain(fixtureResearch("00000000-0000-4000-8000-000000000002")!.grants![0]!.title);
    expect(theirs).toContain("ELI-ONLY-NOTE");
    expect(theirs).not.toContain("MAYA-ONLY-NOTE");
    expect(theirs).not.toContain("Regulatory T cells and beta cell survival");
  });

  it("the office that gave the link sees the change; another office does not", async () => {
    await saveCorrectionAction(fix());
    expect((await readTeamCorrections(db as never, TEAM, MAYA)).map((c) => c.newValue)).toEqual(["2028-08-31"]);
    expect(await readTeamCorrections(db as never, OTHER_TEAM, MAYA)).toEqual([]);
    expect(await readTeamCorrections(db as never, TEAM, ELI)).toEqual([]);
  });

  it("a change made under another office's link is that office's to see", async () => {
    expect((await saveCorrectionAction(fix({ token: OTHER_TEAM_TOKEN }))).ok).toBe(true);
    expect(await readTeamCorrections(db as never, TEAM, MAYA)).toEqual([]);
    expect((await readTeamCorrections(db as never, OTHER_TEAM, MAYA)).length).toBe(1);
  });
});
