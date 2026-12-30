/**
 * A person's own note, reminder, actions and questions: who may write them,
 * that a teammate's are never read or touched, that a reminder is held to
 * each notice's own dates with none saved if one refuses, and that Undo puts
 * back exactly what was there or refuses.
 *
 * Every person and notice here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const world = vi.hoisted(() => ({ guard: null as unknown, guardAsks: [] as string[], teamInterface: "orbit_preview" as string, overlays: {} as Record<string, unknown>, missing: false, paths: [] as string[] }));

vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn, revalidatePath: (p: string) => void world.paths.push(p), revalidateTag: vi.fn() }));
vi.mock("@/lib/team/require-team", () => ({
  requireTeamRole: async (minRole: string) => {
    world.guardAsks.push(minRole);
    return world.guard;
  },
}));
vi.mock("@/lib/orbit/interface", async (orig) => ({ ...(await orig<Record<string, unknown>>()), loadTeamInterface: async () => world.teamInterface }));
vi.mock("@/lib/institution/curated", () => ({ overlayForOpportunity: async (_db: unknown, id: string) => world.overlays[id] ?? null }));

import { addMorningAction, changeMorningAction, remindMorningAction, saveMorningQuestionAction, saveMorningRecordAction, undoMorningAction, undoMorningRecordAction, type MorningActionChange, type MorningRecordChange } from "@/app/actions/orbit-morning-actions";
import { CATALOG_SOURCE } from "@/lib/orbit/opportunities/catalog";

const uid = (n: number) => `00000000-0000-4000-8000-000000000${n}`;
const [A, B, C] = [uid(101), uid(102), uid(103)];
const PERSON = uid(201);
const ACTION = uid(301);
const EARLIER = "2026-12-17T18:00:00.000Z";
const NOW = "2026-12-21T18:00:00.000Z";
const mine = { team_id: "team-1", user_id: "user-1" };
const theirs = { team_id: "team-1", user_id: "user-2" };

let db: MemoryDb;
const records = () => db.tables.orbit_morning_records ?? [];
const actions = () => db.tables.orbit_morning_actions ?? [];
const recordOf = (id: string, who = mine) => records().find((r) => r.opportunity_id === id && r.user_id === who.user_id);
const seedRecord = (id: string, over: Record<string, unknown> = {}, who = mine) => (db.tables.orbit_morning_records ??= []).push({ ...who, opportunity_id: id, note: null, note_at: null, remind_on: null, remind_set_on: null, updated_at: EARLIER, ...over });
const seedAction = (over: Record<string, unknown> = {}, who = mine) => (db.tables.orbit_morning_actions ??= []).push({ ...who, id: ACTION, opportunity_id: A, label: "Call the office", done_at: null, investigator_id: null, question: null, question_internal_due: null, created_at: EARLIER, updated_at: EARLIER, removed_at: null, ...over });
const notice = (id: string, title: string, due: string) => ({ id, title, status: "posted", close_date: due, next_due: due });
const check = (id: string, state: string, due: string | null = null) => (db.tables.limited_submission_checks ??= []).push({ team_id: "team-1", opportunity_id: id, state, reported_due: due, note: null, updated_by: "user-2", updated_at: EARLIER });
const change = (r: unknown) => (r as { change: MorningRecordChange }).change;
const actionChange = (r: unknown) => (r as { change: MorningActionChange }).change;

const NOT_APPLIED = { ok: false, error: "This needs a database change that has not been applied yet (orbit_morning_records). Nothing was saved." };

beforeEach(() => {
  db = memoryDb({
    [CATALOG_SOURCE]: [notice(A, "Alpha call", "2027-02-16"), notice(B, "Beta call", "2027-03-12"), notice(C, "Gamma call", "2027-03-30")],
    teams: [{ id: "team-1", routing_days: 5, routing_day_type: "business", routing_holiday_calendar: "ucsf" }],
    investigators: [{ id: PERSON, full_name: "Maya Chen", archived_at: null }],
  });
  const real = db.from;
  const admin = {
    from(table: string) {
      if (!world.missing || !table.startsWith("orbit_morning")) return real(table);
      const answer = { data: null, error: { message: `Could not find the table 'public.${table}' in the schema cache` } };
      const q: Record<string, unknown> = { maybeSingle: async () => answer, then: (resolve: (v: unknown) => unknown) => Promise.resolve(answer).then(resolve) };
      for (const k of ["select", "eq", "in", "is", "insert", "update", "upsert", "delete"]) q[k] = () => q;
      return q;
    },
  };
  Object.assign(world, { guard: { ok: true, actor: { userId: "user-1", teamId: "team-1", role: "member", email: null, authEmail: null, fullName: null }, admin, session: {} }, guardAsks: [], teamInterface: "orbit_preview", overlays: {}, missing: false, paths: [] });
  vi.stubEnv("ORBIT_FIXTURES", "");
  vi.useFakeTimers({ now: new Date(NOW) });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const every = [
  ["save", () => saveMorningRecordAction({ opportunityId: A, note: "Mine" })],
  ["remind", () => remindMorningAction({ opportunityIds: [A], remindOn: "2027-01-04" })],
  ["undo a record", () => undoMorningRecordAction({ changes: [{ opportunityId: A, stamp: EARLIER, previous: null }] })],
  ["add", () => addMorningAction({ opportunityId: A, label: "Call" })],
  ["change", () => changeMorningAction({ do: "remove", id: ACTION })],
  ["question", () => saveMorningQuestionAction({ opportunityId: A, investigatorId: PERSON, question: "Is a team forming?" })],
  ["undo an action", () => undoMorningAction({ id: ACTION, stamp: EARLIER, previous: null })],
] as const;

describe("who may write", () => {
  it.each(every)("fixtures mode answers and stops before anyone is asked who they are: %s", async (_n, run) => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect(await run()).toEqual({ ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." });
    expect(world.guardAsks).toEqual([]);
    expect(db.writes).toEqual([]);
  });
  it.each(every)("someone not on the team, or on a team with Orbit off, is refused: %s", async (_n, run) => {
    const guard = world.guard;
    world.guard = { ok: false, error: "Sign in to continue." };
    expect(await run()).toEqual({ ok: false, error: "Sign in to continue." });
    world.guard = guard;
    world.teamInterface = "classic";
    expect(await run()).toEqual({ ok: false, error: "Orbit is not turned on for this team." });
    expect(db.writes).toEqual([]);
  });
  it.each(every)("a teammate's rows on the same notice are never touched: %s", async (_n, run) => {
    seedRecord(A, { note: "Theirs" }, theirs);
    seedAction({}, theirs);
    const before = JSON.stringify([recordOf(A, theirs), actions()[0]]);
    await run();
    expect(JSON.stringify([recordOf(A, theirs), actions().find((a) => a.user_id === "user-2")])).toBe(before);
    for (const w of db.writes) for (const r of w.rows) expect([r.team_id, r.user_id]).toEqual(["team-1", "user-1"]);
  });
  it.each(every)("before the migration is applied it says so plainly: %s", async (_n, run) => {
    world.missing = true;
    expect(await run()).toEqual(NOT_APPLIED);
    expect(db.writes).toEqual([]);
  });
});

describe("the note and the reminder", () => {
  it("saves a note alone, trimmed", async () => {
    const res = await saveMorningRecordAction({ opportunityId: A, note: "  Called the office.  " });
    expect(res).toEqual({ ok: true, change: { opportunityId: A, stamp: NOW, previous: null } });
    expect(recordOf(A)).toMatchObject({ note: "Called the office.", note_at: NOW, remind_on: null, remind_set_on: null });
    expect(world.paths).toEqual(["/orbit", "/orbit/morning", "/orbit/activity"]);
  });
  it("saves both at once, and one Undo takes both back", async () => {
    const res = await saveMorningRecordAction({ opportunityId: A, note: "Called.", remindOn: "2027-01-04" });
    expect(recordOf(A)).toMatchObject({ note: "Called.", remind_on: "2027-01-04", remind_set_on: "2026-12-21" });
    expect(await undoMorningRecordAction({ changes: [change(res)] })).toEqual({ ok: true });
    expect(records()).toEqual([]);
  });
  it("leaves the reminder alone when only the note changes, and the note when only the reminder does", async () => {
    seedRecord(A, { note: "Old", note_at: EARLIER, remind_on: "2027-01-04", remind_set_on: "2026-12-17" });
    await saveMorningRecordAction({ opportunityId: A, note: "New" });
    expect(recordOf(A)).toMatchObject({ note: "New", note_at: NOW, remind_on: "2027-01-04", remind_set_on: "2026-12-17" });
    await saveMorningRecordAction({ opportunityId: A, remindOn: "2027-01-05" });
    expect(recordOf(A)).toMatchObject({ note: "New", remind_on: "2027-01-05", remind_set_on: "2026-12-21" });
  });
  it("lets a note be saved while the reminder is due, without a new day", async () => {
    seedRecord(A, { remind_on: "2026-12-21", remind_set_on: "2026-12-17" });
    expect(await saveMorningRecordAction({ opportunityId: A, note: "Followed up.", remindOn: "2026-12-21" })).toMatchObject({ ok: true });
    expect(recordOf(A)).toMatchObject({ remind_on: "2026-12-21", remind_set_on: "2026-12-17" });
  });
  it("writes nothing when nothing changed", async () => {
    seedRecord(A, { note: "Same" });
    expect(await saveMorningRecordAction({ opportunityId: A, note: "Same " })).toMatchObject({ ok: true, change: { stamp: EARLIER } });
    expect(db.writes).toEqual([]);
  });
  it("removes the record once it holds nothing, and Undo brings it back with its own time", async () => {
    seedRecord(A, { note: "Old", note_at: EARLIER });
    const res = await saveMorningRecordAction({ opportunityId: A, note: "" });
    expect(records()).toEqual([]);
    expect(await undoMorningRecordAction({ changes: [change(res)] })).toEqual({ ok: true });
    expect(recordOf(A)).toMatchObject({ note: "Old", note_at: EARLIER, updated_at: EARLIER });
  });
  it("refuses Undo once the record has changed", async () => {
    const res = await saveMorningRecordAction({ opportunityId: A, note: "First" });
    vi.setSystemTime(new Date("2026-12-21T19:00:00.000Z"));
    await saveMorningRecordAction({ opportunityId: A, note: "Second" });
    expect(await undoMorningRecordAction({ changes: [change(res)] })).toEqual({ ok: false, error: "This has changed since. Nothing was undone." });
    expect(recordOf(A)).toMatchObject({ note: "Second" });
  });
  it("refuses a note that is too long, a save of nothing, and an unknown notice", async () => {
    expect(await saveMorningRecordAction({ opportunityId: A, note: "x".repeat(2001) })).toEqual({ ok: false, error: "Invalid request." });
    expect(await saveMorningRecordAction({ opportunityId: A })).toEqual({ ok: false, error: "Invalid request." });
    expect(await saveMorningRecordAction({ opportunityId: uid(999), note: "x" })).toEqual({ ok: false, error: "Opportunity not found." });
    expect(db.writes).toEqual([]);
  });
});

describe("the last day a reminder can fall on", () => {
  const remindA = async (remindOn: string) => {
    const r = await remindMorningAction({ opportunityIds: [A], remindOn });
    return r.ok ? null : r.error;
  };
  it("is after today, and no later than OSR routing where no deadline is on file", async () => {
    expect(await remindA("2026-12-21")).toBe("Choose a date after today (Dec 21).");
    expect(await remindA("2027-02-31")).toContain("Choose the date");
    expect(await remindA("2027-02-15")).toMatch(/after the OSR routing date/);
    expect(db.writes).toEqual([]);
    expect(await remindA("2027-01-29")).toBeNull();
  });
  it("is the internal deadline the team recorded, or the published one over it", async () => {
    check(A, "known", "2027-01-08");
    expect(await remindA("2027-01-09")).toBe("A reminder on Jan 9 would arrive after the internal deadline (Jan 8). Choose Jan 8 or earlier.");
    world.overlays[A] = { status: "published", internalIso: "2027-01-06", overlay: { cap: 1 } };
    expect(await remindA("2027-01-07")).toContain("internal deadline (Jan 6)");
    world.overlays[A] = { status: "draft", internalIso: "2027-01-06", overlay: { cap: 1 } };
    expect(await remindA("2027-01-07")).toBeNull();
  });
  it("is none at all once the call has left Today", async () => {
    check(A, "selected");
    expect(await remindA("2027-01-04")).toBe("Alpha call has left Today, so it cannot have a reminder.");
  });
});

describe("one reminder for several calls", () => {
  it("sets the same day on each, and each keeps its own note", async () => {
    seedRecord(B, { note: "Beta note", note_at: EARLIER });
    expect(await remindMorningAction({ opportunityIds: [A, B, A], remindOn: "2026-12-29" })).toMatchObject({ ok: true, changes: [{ opportunityId: A, previous: null }, { opportunityId: B, previous: { note: "Beta note" } }] });
    expect(recordOf(A)).toMatchObject({ note: null, remind_on: "2026-12-29", remind_set_on: "2026-12-21" });
    expect(recordOf(B)).toMatchObject({ note: "Beta note", note_at: EARLIER, remind_on: "2026-12-29" });
    expect(recordOf(C)).toBeUndefined();
    expect(db.writes.map((w) => w.op)).toEqual(["upsert"]);
  });
  it("saves none when one of them refuses, and names it", async () => {
    check(B, "known", "2027-01-05");
    expect(await remindMorningAction({ opportunityIds: [A, B, C], remindOn: "2027-01-08" })).toEqual({ ok: false, error: "Jan 8 is after the earliest cutoff among the selected calls: Beta call, internal deadline Jan 5. Choose Jan 5 or earlier." });
    expect(await remindMorningAction({ opportunityIds: [A, uid(999)], remindOn: "2026-12-29" })).toEqual({ ok: false, error: "Opportunity not found." });
    expect(db.writes).toEqual([]);
  });
  it("is undone on all of them, or on none once one has changed", async () => {
    seedRecord(B, { note: "Beta note", note_at: EARLIER });
    const { changes } = (await remindMorningAction({ opportunityIds: [A, B], remindOn: "2026-12-29" })) as { changes: MorningRecordChange[] };
    const held = recordOf(B)!;
    held.updated_at = "2026-12-21T20:00:00.000Z";
    expect(await undoMorningRecordAction({ changes })).toMatchObject({ ok: false });
    expect(recordOf(A)).toBeDefined();
    held.updated_at = NOW;
    expect(await undoMorningRecordAction({ changes })).toEqual({ ok: true });
    expect(recordOf(A)).toBeUndefined();
    expect(recordOf(B)).toMatchObject({ note: "Beta note", remind_on: null, remind_set_on: null, updated_at: EARLIER });
  });
});

describe("actions", () => {
  it("adds one, and Undo takes it off the list without deleting it", async () => {
    const res = await addMorningAction({ opportunityId: A, label: " Call the office " });
    // The stand-in gives its own ids, which are not the database's.
    actions()[0]!.id = ACTION;
    expect(actions()[0]).toMatchObject({ ...mine, label: "Call the office", created_at: NOW });
    expect(await undoMorningAction({ ...actionChange(res), id: ACTION })).toEqual({ ok: true });
    expect(actions()[0]).toMatchObject({ removed_at: NOW });
  });
  it.each([
    [{ do: "edit", label: "Email the office" }, { label: "Email the office" }],
    [{ do: "check" }, { done_at: NOW }],
    [{ do: "remove" }, { removed_at: NOW }],
  ] as const)("%j, and Undo puts it back as it was", async (what, expected) => {
    seedAction();
    const was = { ...actions()[0] };
    const res = await changeMorningAction({ id: ACTION, ...what } as Parameters<typeof changeMorningAction>[0]);
    expect(actions()[0]).toMatchObject({ ...expected, updated_at: NOW });
    expect(await undoMorningAction(actionChange(res))).toEqual({ ok: true });
    expect(actions()[0]).toEqual(was);
  });
  it("reopens a finished one", async () => {
    seedAction({ done_at: EARLIER });
    await changeMorningAction({ do: "reopen", id: ACTION });
    expect(actions()[0]).toMatchObject({ done_at: null });
  });
  it("writes nothing for a change that is already so", async () => {
    seedAction({ done_at: EARLIER });
    expect(await changeMorningAction({ do: "check", id: ACTION })).toMatchObject({ ok: true, change: { stamp: EARLIER } });
    expect(db.writes).toEqual([]);
  });
  it("refuses one that was removed, or was never this person's", async () => {
    seedAction({ removed_at: EARLIER });
    expect(await changeMorningAction({ do: "check", id: ACTION })).toMatchObject({ ok: false, error: expect.stringContaining("no longer on your list") });
    expect(await changeMorningAction({ do: "check", id: uid(399) })).toMatchObject({ ok: false });
  });
  it("refuses Undo once it has changed", async () => {
    seedAction({ updated_at: NOW });
    expect(await undoMorningAction({ id: ACTION, stamp: EARLIER, previous: null })).toEqual({ ok: false, error: "This has changed since. Nothing was undone." });
  });
});

describe("a private question", () => {
  const ask = (question: string) => saveMorningQuestionAction({ opportunityId: A, investigatorId: PERSON, question });
  it("is saved as an action, with the internal deadline on file at the time", async () => {
    check(A, "known", "2027-01-08");
    expect(await ask("Is a team forming?")).toMatchObject({ ok: true, change: { previous: null } });
    expect(actions()[0]).toMatchObject({ ...mine, label: "Question for Maya Chen", investigator_id: PERSON, question: "Is a team forming?", question_internal_due: "2027-01-08" });
  });
  it("is one for each person and notice: saving again replaces its words, and Undo brings the old ones back", async () => {
    seedAction({ investigator_id: PERSON, question: "Old words", done_at: EARLIER });
    const res = await ask("New words");
    expect(actions()).toHaveLength(1);
    expect(actions()[0]).toMatchObject({ question: "New words", done_at: null });
    expect(await undoMorningAction(actionChange(res))).toEqual({ ok: true });
    expect(actions()[0]).toMatchObject({ question: "Old words", done_at: EARLIER, updated_at: EARLIER });
  });
  it("needs someone in the directory", async () => {
    db.tables.investigators = [];
    expect(await ask("Hello?")).toEqual({ ok: false, error: "This person is not in the directory." });
    expect(db.writes).toEqual([]);
  });
  it("cannot be turned into a plain action by Undo", async () => {
    seedAction({ investigator_id: PERSON, question: "Q" });
    expect(await undoMorningAction({ id: ACTION, stamp: EARLIER, previous: { label: "x", doneAt: null, question: null, internalDue: null, updatedAt: EARLIER } })).toEqual({ ok: false, error: "Invalid request." });
  });
});
