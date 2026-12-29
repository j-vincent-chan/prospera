/**
 * The store of corrections, through a stand-in database, and the promise
 * that one person's corrections can never be read or changed through
 * another person's link.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { keepAtlasAnswer, keepCorrection, markNotSent, markSent, readAwaitingAnswer, readOutbox, readOwnCorrections, readTeamCorrections, undoCorrection } from "@/lib/orbit/record/store";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";

const MAYA = "00000000-0000-4000-8000-000000000001";
const ELI = "00000000-0000-4000-8000-000000000002";
const OFFICE = "team-one";
const OTHER_OFFICE = "team-two";
const NOW = new Date("2026-12-21T18:00:00.000Z");

const row = (over: Record<string, unknown> = {}) => ({ kind: "grant" as const, key: "fixture-award-maya", label: "An invented award", field: "end_date" as const, oldValue: "2027-08-31", newValue: "2028-08-31", note: null, ...over });
const open = (seed: Record<string, unknown>[] = []) => {
  const db = memoryDb({ record_corrections: seed });
  return { db, admin: db as unknown as SupabaseClient };
};

describe("keeping and undoing", () => {
  it("keeps a correction under the person and the office the link resolved to", async () => {
    const { db, admin } = open();
    const res = await keepCorrection(admin, { investigatorId: MAYA, teamId: OFFICE, row: row(), replaces: [], now: NOW });
    expect(res.ok).toBe(true);
    expect(db.tables.record_corrections).toEqual([expect.objectContaining({ investigator_id: MAYA, team_id: OFFICE, record_kind: "grant", record_key: "fixture-award-maya", field: "end_date", old_value: "2027-08-31", new_value: "2028-08-31", created_at: NOW.toISOString() })]);
  });

  it("a later answer takes the earlier one's place, and points back at it", async () => {
    const { db, admin } = open();
    const first = await keepCorrection(admin, { investigatorId: MAYA, teamId: OFFICE, row: row(), replaces: [], now: NOW });
    const second = await keepCorrection(admin, { investigatorId: MAYA, teamId: OFFICE, row: row({ newValue: "2029-01-31" }), replaces: first.ok ? [first.id] : [], now: new Date(NOW.getTime() + 60_000) });
    const [a, b] = db.tables.record_corrections!;
    expect(a).toMatchObject({ undone_at: expect.any(String), replaced_by: second.ok ? second.id : "" });
    expect(b!.undone_at ?? null).toBeNull();
    const mine = await readOwnCorrections(admin, MAYA);
    expect(mine!.map((c) => [c.newValue, c.replaced, c.undoneAt != null])).toEqual([["2028-08-31", true, true], ["2029-01-31", false, false]]);
  });

  it("undoes a person's own correction, once", async () => {
    const { db, admin } = open();
    const kept = await keepCorrection(admin, { investigatorId: MAYA, teamId: OFFICE, row: row(), replaces: [], now: NOW });
    const id = kept.ok ? kept.id : "";
    expect(await undoCorrection(admin, { investigatorId: MAYA, id, now: NOW })).toBe(true);
    expect(db.tables.record_corrections![0]!.undone_at).toBe(NOW.toISOString());
    expect(await undoCorrection(admin, { investigatorId: MAYA, id, now: NOW })).toBe(false);
  });
});

describe("one person's link can never read or change another person's record", () => {
  const seeded = async () => {
    const ctx = open();
    const mine = await keepCorrection(ctx.admin, { investigatorId: MAYA, teamId: OFFICE, row: row({ note: "Private to this person and their office." }), replaces: [], now: NOW });
    const theirs = await keepCorrection(ctx.admin, { investigatorId: ELI, teamId: OFFICE, row: row({ key: "fixture-award-eli", label: "Another invented award" }), replaces: [], now: NOW });
    return { ...ctx, mine: mine.ok ? mine.id : "", theirs: theirs.ok ? theirs.id : "" };
  };

  it("reads only the corrections of the person asked for", async () => {
    const { admin, mine, theirs } = await seeded();
    expect((await readOwnCorrections(admin, MAYA))!.map((c) => c.id)).toEqual([mine]);
    expect((await readOwnCorrections(admin, ELI))!.map((c) => c.id)).toEqual([theirs]);
    expect(await readOwnCorrections(admin, "00000000-0000-4000-8000-000000000003")).toEqual([]);
  });

  it("cannot undo another person's correction, even knowing its id", async () => {
    const { db, admin, mine } = await seeded();
    expect(await undoCorrection(admin, { investigatorId: ELI, id: mine, now: NOW })).toBe(false);
    expect(db.tables.record_corrections!.find((r) => r.id === mine)!.undone_at ?? null).toBeNull();
  });

  it("cannot replace another person's correction by naming it", async () => {
    const { db, admin, mine } = await seeded();
    await keepCorrection(admin, { investigatorId: ELI, teamId: OFFICE, row: row({ key: "fixture-award-eli", newValue: "2030-01-31" }), replaces: [mine], now: NOW });
    const untouched = db.tables.record_corrections!.find((r) => r.id === mine)!;
    expect(untouched.undone_at ?? null).toBeNull();
    expect(untouched.replaced_by ?? null).toBeNull();
  });

  it("an office sees the corrections made under its own link, in force, and no other office's", async () => {
    const { admin, mine } = await seeded();
    expect((await readTeamCorrections(admin, OFFICE, MAYA)).map((c) => c.id)).toEqual([mine]);
    expect(await readTeamCorrections(admin, OTHER_OFFICE, MAYA)).toEqual([]);
    await undoCorrection(admin, { investigatorId: MAYA, id: mine, now: NOW });
    expect(await readTeamCorrections(admin, OFFICE, MAYA)).toEqual([]);
  });
});

describe("the outbox to Atlas", () => {
  it("holds what has not been sent, and what was sent and then undone", async () => {
    const { admin } = open();
    const a = await keepCorrection(admin, { investigatorId: MAYA, teamId: OFFICE, row: row(), replaces: [], now: NOW });
    const b = await keepCorrection(admin, { investigatorId: ELI, teamId: OFFICE, row: row({ key: "fixture-award-eli" }), replaces: [], now: NOW });
    const idA = a.ok ? a.id : "";
    const idB = b.ok ? b.id : "";
    expect((await readOutbox(admin, { now: NOW, limit: 10 }))!.map((o) => [o.id, o.withdraw])).toEqual([[idA, false], [idB, false]]);

    await markSent(admin, { id: idA, withdraw: false, now: NOW });
    expect((await readOutbox(admin, { now: NOW, limit: 10 }))!.map((o) => o.id)).toEqual([idB]);

    // Undone after it was sent: Atlas is told. Undone before it was ever sent: there is nothing to tell.
    await undoCorrection(admin, { investigatorId: MAYA, id: idA, now: NOW });
    await undoCorrection(admin, { investigatorId: ELI, id: idB, now: NOW });
    expect((await readOutbox(admin, { now: NOW, limit: 10 }))!.map((o) => [o.id, o.withdraw])).toEqual([[idA, true]]);
    await markSent(admin, { id: idA, withdraw: true, now: NOW });
    expect(await readOutbox(admin, { now: NOW, limit: 10 })).toEqual([]);
  });

  it("keeps a correction that could not be sent, and waits before trying it again", async () => {
    const { db, admin } = open();
    const a = await keepCorrection(admin, { investigatorId: MAYA, teamId: OFFICE, row: row(), replaces: [], now: NOW });
    const id = a.ok ? a.id : "";
    const later = new Date(NOW.getTime() + 60 * 60_000);
    await markNotSent(admin, { id, attempts: 1, why: "Atlas could not be reached.", after: later });
    expect(db.tables.record_corrections![0]).toMatchObject({ send_attempts: 1, send_error: "Atlas could not be reached." });
    expect(db.tables.record_corrections![0]!.sent_at ?? null).toBeNull();
    expect(await readOutbox(admin, { now: NOW, limit: 10 })).toEqual([]);
    expect((await readOutbox(admin, { now: later, limit: 10 }))!.map((o) => [o.id, o.attempts])).toEqual([[id, 1]]);
  });

  it("writes down what Atlas decided, only for a correction that was sent", async () => {
    const { db, admin } = open();
    const a = await keepCorrection(admin, { investigatorId: MAYA, teamId: OFFICE, row: row(), replaces: [], now: NOW });
    const id = a.ok ? a.id : "";
    await keepAtlasAnswer(admin, { id, answer: { status: "accepted", reason: null, decidedAt: NOW.toISOString() } });
    expect(db.tables.record_corrections![0]!.atlas_status ?? null).toBeNull();
    await markSent(admin, { id, withdraw: false, now: NOW });
    expect(await readAwaitingAnswer(admin, 10)).toEqual([id]);
    await keepAtlasAnswer(admin, { id, answer: { status: "declined", reason: "NIH lists no extension.", decidedAt: NOW.toISOString() } });
    expect((await readOwnCorrections(admin, MAYA))![0]!.atlas).toEqual({ status: "declined", reason: "NIH lists no extension.", decidedAt: NOW.toISOString() });
    expect(await readAwaitingAnswer(admin, 10)).toEqual([]);
  });
});

describe("who can reach the table", () => {
  const ROOT = join(__dirname, "../../../..");
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return name === "node_modules" || name.startsWith(".next") ? [] : files(path);
      return /\.(ts|tsx|mjs|js)$/.test(name) ? [path] : [];
    });
  const sources = [...files(join(ROOT, "src")), ...files(join(ROOT, "scripts"))].map((path) => ({ path: relative(ROOT, path), text: readFileSync(path, "utf8") }));
  const isTest = (path: string) => /\.test\.tsx?$/.test(path) || path.includes("__support__");
  const naming = (needle: string) => sources.filter((f) => !isTest(f.path) && f.text.includes(needle)).map((f) => f.path).sort();

  it("one file names the table", () => {
    expect(naming('"record_corrections"')).toEqual(["src/lib/orbit/record/store.ts"]);
  });

  it("matching never reads a correction", () => {
    const fit = sources.filter((f) => f.path.startsWith("src/lib/fit/") || f.path.startsWith("src/app/api/cron/"));
    expect(fit.filter((f) => /orbit\/record\/(store|rules|model|load)/.test(f.text)).map((f) => f.path)).toEqual([]);
  });

  it("no file in the store takes a person from a request", () => {
    const store = readFileSync(join(ROOT, "src/lib/orbit/record/store.ts"), "utf8");
    expect(store).not.toMatch(/console\.|cookies\(|headers\(|searchParams|formData/);
  });
});
