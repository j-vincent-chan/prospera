/**
 * The outbox to Atlas, with a stand-in for Atlas. Nothing here opens a
 * connection.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { ATLAS_INTAKE_USER, connectAtlasIntake, keepAtlasDecisions, retryAfter, runRecordOutbox, toAtlas, type AtlasCorrection, type Transport } from "@/lib/orbit/record/atlas-send";
import { RECORD_ENV, RECORD_SEND_ENV, RECORD_SEND_URL_ENV, recordOn, recordSendOn } from "@/lib/orbit/record/on";
import { applyCorrections } from "@/lib/orbit/record/rules";
import { keepCorrection, readOutbox, readOwnCorrections, undoCorrection } from "@/lib/orbit/record/store";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";

const MAYA = "00000000-0000-4000-8000-000000000001";
const THEO = "00000000-0000-4000-8000-000000000006";
const OFFICE = "team-one";
const NOW = new Date("2026-12-21T18:00:00.000Z");
const row = { kind: "grant" as const, key: "fixture-award-maya", label: "An invented award", field: "end_date" as const, oldValue: "2027-08-31", newValue: "2028-08-31", note: "An invented note." };

const world = async () => {
  const db = memoryDb({ record_corrections: [], atlas_people_summary: [{ person_id: 41, investigator_id: MAYA }] });
  const admin = db as unknown as SupabaseClient;
  const kept = await keepCorrection(admin, { investigatorId: MAYA, teamId: OFFICE, row, replaces: [], now: NOW });
  return { db, admin, id: kept.ok ? kept.id : "" };
};
/** Atlas, standing in: it keeps what it is sent by id, as the real function is to. */
const atlas = (fail: () => boolean = () => false) => {
  const got = new Map<string, AtlasCorrection>();
  let calls = 0;
  let closed = 0;
  const connect = async (): Promise<Transport> => ({
    send: async (c) => {
      calls += 1;
      if (fail()) throw new Error("connection reset");
      got.set(c.id, c);
    },
    close: async () => {
      closed += 1;
    },
  });
  return { got, connect, calls: () => calls, closed: () => closed };
};

describe("the switches", () => {
  it("are both off unless set, and sending needs all three settings", () => {
    expect(recordOn({}, false)).toBe(false);
    expect(recordOn({ [RECORD_ENV]: "1" }, false)).toBe(true);
    expect(recordOn({ [RECORD_ENV]: "true" }, false)).toBe(false);
    expect(recordSendOn({ [RECORD_ENV]: "1" }, false)).toBe(false);
    expect(recordSendOn({ [RECORD_ENV]: "1", [RECORD_SEND_ENV]: "1" }, false)).toBe(false);
    expect(recordSendOn({ [RECORD_SEND_ENV]: "1", [RECORD_SEND_URL_ENV]: "postgresql://x" }, false)).toBe(false);
    expect(recordSendOn({ [RECORD_ENV]: "1", [RECORD_SEND_ENV]: "1", [RECORD_SEND_URL_ENV]: "postgresql://x" }, false)).toBe(true);
    // Fixtures mode shows the page and never sends.
    expect(recordOn({}, true)).toBe(true);
    expect(recordSendOn({ [RECORD_ENV]: "1", [RECORD_SEND_ENV]: "1", [RECORD_SEND_URL_ENV]: "postgresql://x" }, true)).toBe(false);
  });
});

describe("sending", () => {
  it("does nothing at all while sending is off", async () => {
    const { db, admin } = await world();
    const a = atlas();
    const before = db.writes.length;
    expect(await runRecordOutbox(admin, { on: false, connect: a.connect, now: NOW })).toEqual({ state: "off" });
    expect(a.calls()).toBe(0);
    expect(db.writes.length).toBe(before);
  });

  it("delivers a correction with Prospera's id and Atlas's id for the person, then marks it sent", async () => {
    const { admin, id } = await world();
    const a = atlas();
    expect(await runRecordOutbox(admin, { on: true, connect: a.connect, now: NOW })).toEqual({ state: "ran", sent: 1, withdrawn: 0, kept: 0 });
    expect(a.got.get(id)).toEqual({ id, person_id: "41", record_kind: "grant", record_key: "fixture-award-maya", field: "end_date", old_value: "2027-08-31", new_value: "2028-08-31", note: "An invented note.", created_at: NOW.toISOString(), withdrawn_at: null });
    expect(a.closed()).toBe(1);
    expect((await readOwnCorrections(admin, MAYA))![0]!.sentAt).toBe(NOW.toISOString());
    // A second pass has nothing to send.
    expect(await runRecordOutbox(admin, { on: true, connect: a.connect, now: NOW })).toEqual({ state: "ran", sent: 0, withdrawn: 0, kept: 0 });
    expect(a.calls()).toBe(1);
  });

  it("never loses a correction when Atlas cannot be reached", async () => {
    const { db, admin, id } = await world();
    const before = JSON.stringify(db.tables.record_corrections);
    const res = await runRecordOutbox(admin, { on: true, connect: async () => Promise.reject(new Error("Atlas could not be reached: timeout")), now: NOW });
    expect(res).toEqual({ state: "unreachable", waiting: 1, why: "Atlas could not be reached: timeout" });
    expect(JSON.stringify(db.tables.record_corrections)).toBe(before);
    expect((await readOutbox(admin, { now: NOW, limit: 10 }))!.map((o) => o.id)).toEqual([id]);
  });

  it("keeps one that Atlas did not take, waits, tries again, and delivers it once", async () => {
    const { db, admin, id } = await world();
    let down = true;
    const a = atlas(() => down);
    expect(await runRecordOutbox(admin, { on: true, connect: a.connect, now: NOW })).toEqual({ state: "ran", sent: 0, withdrawn: 0, kept: 1 });
    expect(db.tables.record_corrections![0]).toMatchObject({ send_attempts: 1, send_error: "connection reset" });
    expect(db.tables.record_corrections![0]!.sent_at ?? null).toBeNull();
    // Too soon: it is not tried.
    expect(await runRecordOutbox(admin, { on: true, connect: a.connect, now: new Date(NOW.getTime() + 60_000) })).toEqual({ state: "ran", sent: 0, withdrawn: 0, kept: 0 });
    expect(a.calls()).toBe(1);
    // Later, with Atlas back.
    down = false;
    const later = new Date(NOW.getTime() + 20 * 60_000);
    expect(await runRecordOutbox(admin, { on: true, connect: a.connect, now: later })).toEqual({ state: "ran", sent: 1, withdrawn: 0, kept: 0 });
    expect(a.got.has(id)).toBe(true);
    expect(a.got.size).toBe(1);
  });

  it("a repeat carries the same id, so Atlas holds it once", async () => {
    const { db, admin, id } = await world();
    const a = atlas();
    await runRecordOutbox(admin, { on: true, connect: a.connect, now: NOW });
    // As if the mark was lost after delivery: it goes again, under the same id.
    db.tables.record_corrections![0]!.sent_at = null;
    await runRecordOutbox(admin, { on: true, connect: a.connect, now: NOW });
    expect(a.calls()).toBe(2);
    expect(Array.from(a.got.keys())).toEqual([id]);
  });

  it("tells Atlas when a correction it was sent is undone, and says nothing of one it never saw", async () => {
    const { admin, id } = await world();
    const unseen = await keepCorrection(admin, { investigatorId: MAYA, teamId: OFFICE, row: { ...row, field: "part", oldValue: "Contact PI", newValue: "PI (not contact)" }, replaces: [], now: NOW });
    const a = atlas();
    await undoCorrection(admin, { investigatorId: MAYA, id: unseen.ok ? unseen.id : "", now: NOW });
    await runRecordOutbox(admin, { on: true, connect: a.connect, now: NOW });
    expect(Array.from(a.got.keys())).toEqual([id]);
    await undoCorrection(admin, { investigatorId: MAYA, id, now: NOW });
    expect(await runRecordOutbox(admin, { on: true, connect: a.connect, now: NOW })).toEqual({ state: "ran", sent: 0, withdrawn: 1, kept: 0 });
    expect(a.got.get(id)!.withdrawn_at).toBe(NOW.toISOString());
  });

  it("keeps a correction from a person Atlas does not hold, and sends the others", async () => {
    const { db, admin, id } = await world();
    await keepCorrection(admin, { investigatorId: THEO, teamId: OFFICE, row: { ...row, key: "an-invented-key" }, replaces: [], now: NOW });
    const a = atlas();
    expect(await runRecordOutbox(admin, { on: true, connect: a.connect, now: NOW })).toEqual({ state: "ran", sent: 1, withdrawn: 0, kept: 1 });
    expect(Array.from(a.got.keys())).toEqual([id]);
    expect(db.tables.record_corrections![1]).toMatchObject({ send_attempts: 1, send_error: "Atlas does not hold this person." });
  });

  it("waits longer each time, and never more than a day", () => {
    const minutes = (n: number) => (retryAfter(n, NOW).getTime() - NOW.getTime()) / 60_000;
    expect([1, 2, 3, 4].map(minutes)).toEqual([15, 30, 60, 120]);
    expect(minutes(40)).toBe(24 * 60);
  });

  it("refuses the read-only login, and says nothing of the address", async () => {
    const secret = "an-invented-password";
    const tryWith = (url: string) => connectAtlasIntake({ [RECORD_SEND_URL_ENV]: url }).then(() => "connected", (e: Error) => e.message);
    const said = await tryWith(`postgresql://prospera_reader.abc:${secret}@127.0.0.1:1/postgres`);
    expect(said).toMatch(/must use the login Atlas made for corrections/);
    expect(said).not.toContain(secret);
    expect(await tryWith("")).toMatch(/is not set/);
    expect(ATLAS_INTAKE_USER).not.toBe("prospera_reader");
  });

  it("writes a correction as Atlas is to receive it", () => {
    expect(toAtlas({ id: "an-id", investigatorId: MAYA, kind: "trial", key: null, field: "add", oldValue: null, newValue: "NCT00000099", note: null, createdAt: NOW.toISOString(), undoneAt: null, attempts: 0, withdraw: false }, "41")).toEqual({ id: "an-id", person_id: "41", record_kind: "trial", record_key: null, field: "add", old_value: null, new_value: "NCT00000099", note: null, created_at: NOW.toISOString(), withdrawn_at: null });
  });
});

describe("what Atlas decided", () => {
  const ID = "11111111-1111-4111-8111-111111111111";
  const sentWorld = () => {
    const db = memoryDb({ record_corrections: [{ id: ID, investigator_id: MAYA, team_id: OFFICE, record_kind: "grant", record_key: "fixture-award-maya", record_label: "An invented award", field: "end_date", old_value: "2027-08-31", new_value: "2028-08-31", note: null, created_at: NOW.toISOString(), sent_at: NOW.toISOString() }] });
    return { db, admin: db as unknown as SupabaseClient };
  };
  const maya = fixtureResearch(MAYA)!;
  const endOf = async (admin: SupabaseClient, record = maya) => applyCorrections(record, (await readOwnCorrections(admin, MAYA))!, { who: "Maya", today: "2026-12-21" }).record.grants!.find((g) => g.key === "fixture-award-maya")!;

  it("an accepted correction stays shown and marked until the daily copy of Atlas holds it, and is then simply the record", async () => {
    const { admin } = sentWorld();
    expect(await keepAtlasDecisions(admin, [{ id: ID, status: "accepted", reason: null, decided_at: NOW.toISOString() }])).toEqual({ kept: 1, skipped: 0 });
    // The copy still holds the source's date: the correction is still laid over it.
    expect(await endOf(admin)).toMatchObject({ end: "2028-08-31", corrected: "Corrected by Maya, Dec 21" });
    // The next daily copy brings the accepted date. The correction survives it, and no mark is needed any more.
    const copied = { ...maya, grants: maya.grants!.map((g) => (g.key === "fixture-award-maya" ? { ...g, end: "2028-08-31" } : g)) };
    const after = await endOf(admin, copied);
    expect(after.end).toBe("2028-08-31");
    expect(after.corrected).toBeUndefined();
  });

  it("a correction not yet answered survives a daily copy that still holds the source's value", async () => {
    const { admin } = sentWorld();
    const copiedAgain = { ...maya, asOf: "2026-12-22" };
    expect(await endOf(admin, copiedAgain)).toMatchObject({ end: "2028-08-31", corrected: "Corrected by Maya, Dec 21" });
  });

  it("a declined correction goes back to the source's value, with Atlas's reason kept", async () => {
    const { admin } = sentWorld();
    await keepAtlasDecisions(admin, [{ id: ID, status: "declined", reason: "NIH lists no extension.", decided_at: NOW.toISOString() }]);
    expect((await endOf(admin)).end).toBe("2027-08-31");
    expect((await readOwnCorrections(admin, MAYA))![0]!.atlas).toEqual({ status: "declined", reason: "NIH lists no extension.", decidedAt: NOW.toISOString() });
  });

  it("leaves out what is not in the expected shape, and never guesses", async () => {
    const { db, admin } = sentWorld();
    expect(await keepAtlasDecisions(admin, [{ id: "not-an-id", status: "accepted" }, { id: ID, status: "approved" }, null, "accepted"])).toEqual({ kept: 0, skipped: 4 });
    expect(db.tables.record_corrections![0]!.atlas_status ?? null).toBeNull();
  });
});
