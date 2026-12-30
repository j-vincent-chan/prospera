/**
 * Messages and the shared checklist, through an invented database that keeps
 * every write: each side's message reaches the other, and nobody outside
 * that person and that office can read or change one. Nobody is real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addTaskAction, removeTaskAction, sendMessageAction, settleMessageAction, tickTaskAction } from "@/app/actions/orbit-talk-actions";
import { ELI, FOUND, MAYA, OTHER_TEAM, seed, SENT, TEAM, TOKEN, UNRELATED } from "@/lib/orbit/investigator/__support__/world";
import { loadInvestigatorFacts } from "@/lib/orbit/investigator/load";
import { OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import { meTalkOf, meTalkRows, officeTalks } from "@/lib/orbit/talk/model";
import { readTalk } from "@/lib/orbit/talk/store";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const ME = "00000000-0000-4000-8000-0000000000d1";
const COLLEAGUE = "00000000-0000-4000-8000-0000000000d2";
const world = vi.hoisted(() => ({ db: null as unknown, user: null as string | null, team: "", notified: [] as Array<Record<string, unknown>> }));

vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => world.db }));
vi.mock("next/headers", () => ({ headers: () => ({ get: () => null }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", () => ({ getCatalogIndex: async () => null }));
vi.mock("@/lib/notifications/digest", () => ({ notifyImmediate: async (_db: unknown, input: Record<string, unknown>) => void world.notified.push(input) }));
vi.mock("@/lib/orbit/require-orbit", () => ({ requireOrbit: async () => (world.user ? { ok: true, actor: { userId: world.user, teamId: world.team, fullName: "Alex Rivera" }, admin: world.db, session: world.db } : { ok: false, error: "Sign in to continue." }) }));
vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => "fit-v3", FLAG_UNAVAILABLE: /never/ }));
vi.mock("@/lib/fit/investigator-fits", async () => {
  const { surface } = await import("@/lib/orbit/investigator/__support__/world");
  return { loadInvestigatorFitSurface: async () => surface() };
});
vi.mock("@/lib/review/queries", () => ({ loadTeamDecisions: async () => ({ available: true, byKey: new Map() }) }));
vi.mock("@/lib/orbit/today-load", () => ({ loadOverlays: async () => new Map() }));

const WORDS = "PRIVATE-WORDS could a second lab join?";
let db: MemoryDb;
let said: ReturnType<typeof vi.spyOn>[];
const as = (user: string | null, team = TEAM) => void Object.assign(world, { user, team });
const id = (n: number) => `00000000-0000-4000-8000-0000000009${String(n).padStart(2, "0")}`;
const messages = () => db.tables.investigator_messages!;
const row = (n: number, over: Record<string, unknown> = {}) => ({ id: id(n), team_id: TEAM, investigator_id: MAYA, opportunity_id: SENT, from_side: "investigator", author_name: "Maya Chen", to_name: null, body: "A question", created_at: `2026-12-20T1${n}:00:00Z`, settled_at: null, ...over });
const task = (n: number, over: Record<string, unknown> = {}) => ({ id: id(n), team_id: TEAM, investigator_id: MAYA, opportunity_id: SENT, from_side: "office", author_name: "Alex Rivera", body: "Send the form", created_at: `2026-12-20T1${n}:00:00Z`, done_at: null, done_by: null, ...over });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-21T20:00:00Z"));
  vi.stubEnv("ORBIT_INVESTIGATOR_V2", "me");
  db = memoryDb({ ...seed(), investigator_accounts: [{ user_id: ME, investigator_id: MAYA, team_id: TEAM }], investigator_messages: [], investigator_tasks: [] });
  Object.assign(world, { db, notified: [] });
  as(ME);
  said = (["log", "warn", "error", "info", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});
afterEach(() => {
  expect(JSON.stringify(said.map((s) => s.mock.calls))).not.toContain("PRIVATE-WORDS");
  for (const s of said) s.mockRestore();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("a message from each side reaches the other", () => {
  it("the person writes, the office reads it and answers, and the person sees the answer on Today", async () => {
    expect(await sendMessageAction({ person: OWN_ACCOUNT, opportunityId: SENT, body: `  ${WORDS} ` })).toEqual({ ok: true });
    const known = { people: new Map([[MAYA, "Maya Chen"]]), titles: new Map([[SENT, "Immune tolerance"]]), reachable: new Set([MAYA]), office: "Research Development", today: "2026-12-21" };
    const [desk] = officeTalks(await readTalk(db as never, { teamId: TEAM }), known);
    expect(desk).toMatchObject({ name: "Maya Chen", waiting: true, preview: WORDS });
    expect(messages()[0]!.to_name).toBe(db.tables.outreach_message_recipients!.find((r) => r.id === "mr-maya")!.outreach_messages && ((db.tables.outreach_message_recipients!.find((r) => r.id === "mr-maya")!.outreach_messages as { sender_name: string }).sender_name));

    vi.setSystemTime(new Date("2026-12-21T21:00:00Z"));
    as(COLLEAGUE);
    expect(await sendMessageAction({ person: MAYA, opportunityId: SENT, body: "Yes, it can." })).toEqual({ ok: true });
    const talk = await readTalk(db as never, { teamId: TEAM, investigatorId: MAYA });
    expect(officeTalks(talk, known)[0]!.waiting).toBe(false);
    const facts = (await loadInvestigatorFacts(db as never, { teamId: TEAM, investigatorId: MAYA }, "2026-12-21"))!;
    const [mine] = meTalkRows(talk, MAYA, facts, new Map());
    expect(mine).toMatchObject({ waiting: true, title: "Immune tolerance in type 1 diabetes" });
    expect(mine!.view.lines.map((l) => [l.who, l.mine])).toEqual([["You", true], ["Alex Rivera", false]]);
  });

  it("tells the office a message came, without what it says, once a day for each conversation, and never emails the person", async () => {
    await sendMessageAction({ person: OWN_ACCOUNT, opportunityId: SENT, body: WORDS });
    await sendMessageAction({ person: OWN_ACCOUNT, opportunityId: SENT, body: WORDS });
    expect(JSON.stringify(world.notified)).not.toContain("PRIVATE-WORDS");
    expect(new Set(world.notified.map((x) => x.key)).size).toBe(1);
    expect(world.notified[0]).toMatchObject({ teamId: TEAM, href: `/orbit/messages?with=${MAYA}&about=${SENT}` });
    world.notified = [];
    as(COLLEAGUE);
    await sendMessageAction({ person: MAYA, opportunityId: SENT, body: "Yes." });
    expect(world.notified).toEqual([]);
  });

  it("goes to the whole office where no strategist has written, and says so first", async () => {
    const facts = (await loadInvestigatorFacts(db as never, { teamId: TEAM, investigatorId: MAYA }, "2026-12-21"))!;
    const before = meTalkOf(await readTalk(db as never, { teamId: TEAM, investigatorId: MAYA }), MAYA, facts, FOUND)!;
    expect(before).toMatchObject({ to: "Research Development", seen: "Everyone at Research Development can read it. It tells them you are looking at this opportunity." });
    expect(await sendMessageAction({ person: OWN_ACCOUNT, opportunityId: FOUND, body: WORDS })).toEqual({ ok: true });
    expect(messages()[0]!.to_name).toBeNull();
    // It is no answer: nothing is put on the Outreach board, and nothing is written as interest.
    expect(new Set(db.writes.map((w) => w.table))).toEqual(new Set(["investigator_messages"]));
  });

  it("stays readable once the notice has left the person's pages", async () => {
    messages().push(row(1, { opportunity_id: UNRELATED }), row(2, { opportunity_id: UNRELATED, from_side: "office", author_name: "Alex Rivera", body: "An answer" }));
    const facts = (await loadInvestigatorFacts(db as never, { teamId: TEAM, investigatorId: MAYA }, "2026-12-21"))!;
    const rows = meTalkRows(await readTalk(db as never, { teamId: TEAM, investigatorId: MAYA }), MAYA, facts, new Map([[UNRELATED, "Reaching rural families"]]));
    expect(rows).toEqual([expect.objectContaining({ title: "Reaching rural families", waiting: true, onPages: false })]);
    expect(await sendMessageAction({ person: OWN_ACCOUNT, opportunityId: UNRELATED, body: "Thank you" })).toEqual({ ok: true });
  });
});

describe("who can write", () => {
  it("not a personal link, not a visitor, and nobody while the new view is off", async () => {
    const every = (person: string) => [
      sendMessageAction({ person, opportunityId: SENT, body: "x" }),
      settleMessageAction({ person, messageId: id(1) }),
      addTaskAction({ person, opportunityId: SENT, body: "x" }),
      tickTaskAction({ person, taskId: id(1), done: true }),
      removeTaskAction({ person, taskId: id(1) }),
    ];
    for (const r of await Promise.all(every(TOKEN))) expect(r.ok).toBe(false);
    as(null);
    for (const r of await Promise.all([...every(OWN_ACCOUNT), ...every(MAYA)])) expect(r.ok).toBe(false);
    as(ME);
    vi.stubEnv("ORBIT_INVESTIGATOR_V2", "");
    for (const r of await Promise.all([...every(OWN_ACCOUNT), ...every(MAYA)])) expect(r.ok).toBe(false);
    expect(db.writes).toEqual([]);
  });

  it("the person, only about something on their pages", async () => {
    expect((await sendMessageAction({ person: OWN_ACCOUNT, opportunityId: UNRELATED, body: "x" })).ok).toBe(false);
    expect(db.writes).toEqual([]);
  });

  it("the office, only to someone with pages here and a place on the notice", async () => {
    as(COLLEAGUE);
    const eli = await sendMessageAction({ person: ELI, opportunityId: SENT, body: "x" });
    expect(eli).toEqual({ ok: false, error: expect.stringContaining("by email") });
    expect((await sendMessageAction({ person: MAYA, opportunityId: FOUND, body: "x" })).ok).toBe(false);
    expect(db.writes).toEqual([]);
  });

  it("another office reaches nothing: not to read, answer, settle, tick or remove", async () => {
    messages().push(row(1));
    db.tables.investigator_tasks!.push(task(2));
    as(COLLEAGUE, OTHER_TEAM);
    expect((await readTalk(db as never, { teamId: OTHER_TEAM })).messages).toEqual([]);
    const before = structuredClone(db.tables);
    for (const r of [await sendMessageAction({ person: MAYA, opportunityId: SENT, body: "x" }), await settleMessageAction({ person: MAYA, messageId: id(1) }), await tickTaskAction({ person: MAYA, taskId: id(2), done: true }), await removeTaskAction({ person: MAYA, taskId: id(2) })]) expect(r.ok).toBe(false);
    expect(db.tables).toEqual(before);
  });

  it("another investigator's conversation is never the person's", async () => {
    messages().push(row(1, { investigator_id: ELI, from_side: "office" }));
    db.tables.investigator_tasks!.push(task(2, { investigator_id: ELI }));
    expect(await readTalk(db as never, { teamId: TEAM, investigatorId: MAYA })).toMatchObject({ messages: [], tasks: [] });
    for (const r of [await settleMessageAction({ person: OWN_ACCOUNT, messageId: id(1) }), await tickTaskAction({ person: OWN_ACCOUNT, taskId: id(2), done: true })]) expect(r.ok).toBe(false);
  });

  it("refuses an empty message and one that is too long", async () => {
    for (const body of ["   ", "a".repeat(2001)]) expect((await sendMessageAction({ person: OWN_ACCOUNT, opportunityId: SENT, body })).ok).toBe(false);
    expect(db.writes).toEqual([]);
  });
});

describe("no answer needed", () => {
  it("is said by the side that received it, and the wait is over", async () => {
    messages().push(row(1));
    expect((await settleMessageAction({ person: OWN_ACCOUNT, messageId: id(1) })).ok).toBe(false);
    as(COLLEAGUE);
    expect(await settleMessageAction({ person: MAYA, messageId: id(1) })).toEqual({ ok: true });
    expect(messages()[0]!.settled_at).toBeTruthy();
  });
});

describe("the shared checklist", () => {
  const interested = () => Object.assign(db.tables.outreach_message_recipients!.find((r) => r.id === "mr-maya")!, { response: "interested", responded_at: "2026-12-19T17:00:00Z" });

  it("is kept on what they said yes to, by either side", async () => {
    expect((await addTaskAction({ person: OWN_ACCOUNT, opportunityId: SENT, body: "Draft" })).ok).toBe(false);
    as(COLLEAGUE);
    expect((await addTaskAction({ person: MAYA, opportunityId: SENT, body: "Budget" })).ok).toBe(false);
    interested();
    expect(await addTaskAction({ person: MAYA, opportunityId: SENT, body: "Budget" })).toEqual({ ok: true });
    as(ME);
    expect(await addTaskAction({ person: OWN_ACCOUNT, opportunityId: SENT, body: "Draft" })).toEqual({ ok: true });
    expect(db.tables.investigator_tasks!.map((t) => [t.from_side, t.author_name])).toEqual([["office", "Alex Rivera"], ["investigator", "Maya Chen"]]);
  });

  it("either side ticks and unticks, and only the side that added one removes it", async () => {
    db.tables.investigator_tasks!.push(task(1));
    expect(await tickTaskAction({ person: OWN_ACCOUNT, taskId: id(1), done: true })).toEqual({ ok: true });
    expect(db.tables.investigator_tasks![0]).toMatchObject({ done_by: "Maya Chen", done_at: expect.any(String) });
    as(COLLEAGUE);
    expect(await tickTaskAction({ person: MAYA, taskId: id(1), done: false })).toEqual({ ok: true });
    expect(db.tables.investigator_tasks![0]).toMatchObject({ done_by: null, done_at: null });
    as(ME);
    expect((await removeTaskAction({ person: OWN_ACCOUNT, taskId: id(1) })).ok).toBe(false);
    as(COLLEAGUE);
    expect(await removeTaskAction({ person: MAYA, taskId: id(1) })).toEqual({ ok: true });
    expect(db.tables.investigator_tasks).toEqual([]);
  });

  it("does not tell the office of a private answer", async () => {
    db.tables.investigator_private_answers!.push({ investigator_id: MAYA, opportunity_id: FOUND, answer: "not_now", reason: "PRIVATE-WORDS", answered_at: "2026-12-19T17:00:00Z" });
    as(COLLEAGUE);
    const [found, unknown] = [await addTaskAction({ person: MAYA, opportunityId: FOUND, body: "x" }), await addTaskAction({ person: MAYA, opportunityId: UNRELATED, body: "x" })];
    expect(found).toEqual(unknown);
  });
});

describe("before the tables are there", () => {
  it("nothing is offered or written", async () => {
    const real = db.from;
    const gone = { error: { message: "Could not find the table 'public.investigator_messages' in the schema cache", code: "PGRST205" }, data: null };
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "limit"]) q[m] = () => q;
    q.then = (r: (v: unknown) => unknown) => Promise.resolve(gone).then(r);
    db.from = ((t: string) => (/investigator_(messages|tasks)/.test(t) ? q : real(t))) as never;
    const talk = await readTalk(db as never, { teamId: TEAM, investigatorId: MAYA });
    expect(talk.state).toBe("none");
    expect(meTalkOf(talk, MAYA, (await loadInvestigatorFacts(db as never, { teamId: TEAM, investigatorId: MAYA }, "2026-12-21"))!, SENT)).toBeNull();
    expect((await sendMessageAction({ person: OWN_ACCOUNT, opportunityId: SENT, body: "x" })).ok).toBe(false);
  });
});
