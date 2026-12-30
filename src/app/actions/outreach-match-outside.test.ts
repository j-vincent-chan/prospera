/**
 * A first contact made outside Prospera, and its Undo, against an in-memory
 * database: what is written, what is left alone, and when each is refused.
 * Nothing here can send: there is no sender on this path at all.
 *
 * Everyone is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ db: null as unknown as { tables: Record<string, Array<Record<string, unknown>>>; writes: Array<{ table: string; op: string }>; from: (t: string) => unknown }, guard: null as unknown }));

vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn, revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/team/require-team", () => ({ requireTeamRole: async () => world.guard ?? { ok: true, actor: { userId: USER, teamId: TEAM, role: "member", email: null, authEmail: null, fullName: "Alex Rivera" }, admin: world.db, session: {} } }));

import { markContactedOutsideAction, undoContactedOutsideAction } from "@/app/actions/outreach-match-actions";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";

const TEAM = "00000000-0000-4000-8000-000000000300";
const USER = "00000000-0000-4000-8000-000000000400";
const ITEM = "00000000-0000-4000-8000-0000000000a1";
const MAYA = "00000000-0000-4000-8000-000000000001";
const THEO = "00000000-0000-4000-8000-000000000002";
const REC = "00000000-0000-4000-8000-0000000000b1";
const REC_2 = "00000000-0000-4000-8000-0000000000b2";
const NOW = "2026-12-21T18:30:00.000Z";

/** Someone's place on the notice, with the person and the item as the guard's read joins them. */
const place = (id: string, investigatorId: string, name: string, over: Record<string, unknown> = {}) => ({ id, item_id: ITEM, kind: "person", investigator_id: investigatorId, status: "selected", removed_at: null, contact_count: 0, contacted_at: null, replied_at: null, pursuit_stage: null, investigators: { full_name: name }, outreach_items: world.db.tables.outreach_items![0], ...over });
const maya = () => world.db.tables.outreach_recipients!.find((r) => r.id === REC)!;
const item = () => world.db.tables.outreach_items![0]!;
const notes = () => world.db.tables.outreach_activity ?? [];
const seed = (...places: Array<(db: typeof world.db) => Record<string, unknown>>) => {
  world.db = memoryDb({ outreach_items: [{ id: ITEM, team_id: TEAM, stage: "triage", opportunity_id: "00000000-0000-4000-8000-000000000107" }], outreach_recipients: [] });
  for (const p of places) world.db.tables.outreach_recipients!.push(p(world.db));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(NOW));
  world.guard = null;
  seed(() => place(REC, MAYA, "Maya Chen"));
});
afterEach(() => vi.useRealTimers());

describe("recording a contact made outside Prospera", () => {
  it("moves the person from queued to Contacted today, notes how on the notice's activity, and counts no message", async () => {
    expect(await markContactedOutsideAction({ recipientId: REC, how: "email", on: "2026-12-21", note: "Sent her the notice from my own inbox." })).toEqual({ ok: true });
    expect(maya()).toMatchObject({ status: "contacted", contacted_at: NOW, contact_count: 0, replied_at: null });
    expect(notes()).toHaveLength(1);
    expect(notes()[0]).toMatchObject({ item_id: ITEM, team_id: TEAM, actor_id: USER, actor_name: "Alex Rivera", kind: "note", text: "contacted Maya Chen outside Prospera, by email — Sent her the notice from my own inbox.", payload: { investigator_id: MAYA, outside: true, how: "email", on: "2026-12-21" } });
    // No message and no per-recipient send is recorded anywhere: Prospera sent nothing.
    expect(world.db.tables.outreach_messages ?? []).toEqual([]);
    expect(world.db.tables.outreach_message_recipients ?? []).toEqual([]);
  });
  it("moves a notice nobody had been asked about on to Contacting, as a first message does", async () => {
    await markContactedOutsideAction({ recipientId: REC, how: "conversation", on: "2026-12-21" });
    expect(item().stage).toBe("contacting");
    expect(notes()[0]!.text).toBe("contacted Maya Chen outside Prospera, by phone or in person");
  });
  it("leaves a notice that is further on where it is", async () => {
    item().stage = "developing";
    await markContactedOutsideAction({ recipientId: REC, how: "other", on: "2026-12-21" });
    expect(item().stage).toBe("developing");
    expect(notes()[0]!.text).toBe("contacted Maya Chen outside Prospera");
  });
  it("keeps an earlier day as the day of contact, so the wait is counted from then", async () => {
    await markContactedOutsideAction({ recipientId: REC, how: "email", on: "2026-12-14" });
    expect(maya().contacted_at).toBe("2026-12-14T20:00:00.000Z");
    expect((notes()[0]!.payload as { on: string }).on).toBe("2026-12-14");
  });
  it("refuses a day that has not come, and a request it cannot read", async () => {
    expect(await markContactedOutsideAction({ recipientId: REC, how: "email", on: "2026-12-22" })).toEqual({ ok: false, error: "That day has not come yet. Choose today or an earlier day." });
    expect(await markContactedOutsideAction({ recipientId: REC, how: "fax" as never, on: "2026-12-21" })).toEqual({ ok: false, error: "Choose how and when you contacted them." });
    expect(await markContactedOutsideAction({ recipientId: "x", how: "email", on: "2026-12-21" })).toEqual({ ok: false, error: "Choose how and when you contacted them." });
    expect(world.db.writes).toEqual([]);
  });
  it.each([
    ["already written to", { status: "contacted", contact_count: 1 }],
    ["has answered", { status: "replied_interested" }],
    ["a pursuit is under way", { pursuit_stage: "pursuing" }],
  ])("refuses someone with a conversation on file: %s", async (_n, over) => {
    Object.assign(maya(), over);
    expect(await markContactedOutsideAction({ recipientId: REC, how: "email", on: "2026-12-21" })).toEqual({ ok: false, error: "A conversation with Maya Chen is already on file for this notice. Nothing was changed." });
    expect(world.db.writes).toEqual([]);
  });
  it("refuses a match that is not on the team's board, and someone not on the team", async () => {
    maya().removed_at = NOW;
    expect(await markContactedOutsideAction({ recipientId: REC, how: "email", on: "2026-12-21" })).toEqual({ ok: false, error: "That match is not on your team's board." });
    world.guard = { ok: false, error: "Sign in to continue." };
    expect(await markContactedOutsideAction({ recipientId: REC, how: "email", on: "2026-12-21" })).toEqual({ ok: false, error: "Sign in to continue." });
    expect(world.db.writes).toEqual([]);
  });
});

describe("taking it back", () => {
  const recorded = () => markContactedOutsideAction({ recipientId: REC, how: "email", on: "2026-12-21", note: "From my inbox." });

  it("puts the person back in the queue with nothing sent, removes the note, and returns the notice to its first stage", async () => {
    await recorded();
    expect(await undoContactedOutsideAction({ recipientId: REC })).toEqual({ ok: true });
    expect(maya()).toMatchObject({ status: "selected", contacted_at: null, contact_count: 0 });
    expect(notes()).toEqual([]);
    expect(item().stage).toBe("triage");
  });
  it("leaves the notice at Contacting while anyone else on it has been asked, and leaves their notes alone", async () => {
    seed(() => place(REC, MAYA, "Maya Chen"), () => place(REC_2, THEO, "Theo Marsh"));
    await recorded();
    await markContactedOutsideAction({ recipientId: REC_2, how: "conversation", on: "2026-12-21" });
    expect(await undoContactedOutsideAction({ recipientId: REC })).toEqual({ ok: true });
    expect(item().stage).toBe("contacting");
    expect(notes().map((n) => (n.payload as { investigator_id: string }).investigator_id)).toEqual([THEO]);
    expect(world.db.tables.outreach_recipients!.find((r) => r.id === REC_2)).toMatchObject({ status: "contacted" });
  });
  it("leaves any other note about the person where it is", async () => {
    await recorded();
    world.db.tables.outreach_activity!.push({ id: "call-1", item_id: ITEM, team_id: TEAM, kind: "note", text: "call with Maya Chen — she is away until January", payload: { investigator_id: MAYA, call: true } });
    await undoContactedOutsideAction({ recipientId: REC });
    expect(notes().map((n) => n.id)).toEqual(["call-1"]);
  });
  it("refuses someone Prospera wrote to: there is no such record to take back", async () => {
    Object.assign(maya(), { status: "contacted", contacted_at: NOW, contact_count: 1 });
    expect(await undoContactedOutsideAction({ recipientId: REC })).toEqual({ ok: false, error: "Maya Chen was written to from Prospera, so there is nothing to undo here." });
    expect(maya().status).toBe("contacted");
  });
  it.each([
    ["a message from Prospera followed", { contact_count: 1 }],
    ["they answered", { status: "replied_interested", replied_at: NOW }],
    ["an answer was recorded and the status kept", { replied_at: NOW }],
    ["a pursuit started", { pursuit_stage: "pursuing" }],
    ["they are queued again already", { status: "selected", contacted_at: null }],
  ])("refuses once something has followed from the contact: %s", async (_n, over) => {
    await recorded();
    Object.assign(maya(), over);
    const before = { ...maya() };
    expect(await undoContactedOutsideAction({ recipientId: REC })).toEqual({ ok: false, error: "Something has been recorded with Maya Chen on this notice since. Nothing was undone." });
    expect(maya()).toEqual(before);
    expect(notes()).toHaveLength(1);
  });
});
