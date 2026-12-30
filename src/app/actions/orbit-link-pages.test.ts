/**
 * What a personal link may do once its pages are the redesigned ones
 * (investigator plan, step 10), through an invented database that keeps
 * every write. The link acts for the one person it was made for, for the
 * office that made it, and stops the moment it is withdrawn. Nobody is real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerCardAction, answerCheckAction, notMyLinkAction, saveNoticeAction, searchListAction, setAwayWeekAction, takeBackAnswerAction } from "@/app/actions/orbit-investigator-actions";
import { addTaskAction, sendMessageAction, tickTaskAction } from "@/app/actions/orbit-talk-actions";
import { ELI, EXPIRED_TOKEN, FOUND, MAYA, OTHER_TEAM, OTHER_TEAM_TOKEN, seed, SENT, TEAM, TOKEN, WITHDRAWN_TOKEN } from "@/lib/orbit/investigator/__support__/world";
import { linksV2On, investigatorV2On } from "@/lib/orbit/investigator/redesign-on";
import { peopleWithPages } from "@/lib/orbit/links/account";
import { officeTalks } from "@/lib/orbit/talk/model";
import { readTalk } from "@/lib/orbit/talk/store";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const world = vi.hoisted(() => ({ db: null as unknown, office: null as string | null, address: "", notified: [] as Array<Record<string, unknown>> }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => world.db }));
vi.mock("next/headers", () => ({ headers: () => ({ get: (n: string) => (n === "x-forwarded-for" ? world.address : null) }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/notifications/digest", () => ({ notifyImmediate: async (_db: unknown, input: Record<string, unknown>) => void world.notified.push(input) }));
vi.mock("@/lib/orbit/require-orbit", () => ({ requireOrbit: async () => (world.office ? { ok: true, actor: { userId: "user-1", teamId: world.office, fullName: "Alex Rivera" }, admin: world.db, session: world.db } : { ok: false, error: "Sign in to continue." }) }));
vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => "fit-v3" }));
vi.mock("@/lib/fit/investigator-fits", async () => {
  const { surface } = await import("@/lib/orbit/investigator/__support__/world");
  return { loadInvestigatorFitSurface: async () => surface() };
});
vi.mock("@/lib/review/queries", () => ({ loadTeamDecisions: async () => ({ available: true, byKey: new Map() }) }));
vi.mock("@/lib/orbit/today-load", () => ({ loadOverlays: async () => new Map() }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", async () => {
  const { buildCatalogIndex, toCatalogNotice } = await import("@/lib/orbit/opportunities/catalog");
  return { getCatalogIndex: async (_scope: string, today: string) => buildCatalogIndex(((world.db as MemoryDb).tables.funding_catalog ?? []).map((row) => toCatalogNotice(row as never, today))) };
});

const MONDAY = "2026-12-28";
let db: MemoryDb;
let n = 0;
let said: ReturnType<typeof vi.spyOn>[];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-21T20:00:00Z"));
  vi.stubEnv("ORBIT_INVESTIGATOR_V2", "all");
  db = memoryDb({ ...seed(), investigator_accounts: [], investigator_messages: [], investigator_tasks: [], investigator_away_weeks: [], investigator_notice_notes: [] });
  Object.assign(world, { db, office: null, notified: [], address: `198.51.100.${++n}` });
  said = (["log", "warn", "error", "info", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});
afterEach(() => {
  expect(JSON.stringify(said.map((s) => s.mock.calls))).not.toMatch(new RegExp(`${TOKEN}|PRIVATE-WORDS`));
  for (const s of said) s.mockRestore();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** Everything the redesigned pages add, pressed with one token. */
const every = (token: string) => [
  () => setAwayWeekAction({ token, week: MONDAY, away: true }),
  () => saveNoticeAction({ token, opportunityId: FOUND, saved: true }),
  () => answerCheckAction({ token, opportunityId: FOUND, code: "room", answer: "yes" }),
  () => searchListAction({ token, query: "rural", quick: [], order: "soonest" as never, calendar: "ucsf" }),
  () => sendMessageAction({ person: token, opportunityId: SENT, body: "PRIVATE-WORDS" }),
];

describe("the setting", () => {
  it("opens the redesigned pages to a link at `all`, and to accounts alone at `me`", () => {
    const at = (value?: string) => [investigatorV2On({ ORBIT_INVESTIGATOR_V2: value }, false), linksV2On({ ORBIT_INVESTIGATOR_V2: value }, false)];
    expect(at("all")).toEqual([true, true]);
    expect(at("me")).toEqual([true, false]);
    for (const off of [undefined, "", "0", "1"]) expect(at(off)).toEqual([false, false]);
  });

  it("at `me`, a link can do nothing the redesigned pages add", async () => {
    vi.stubEnv("ORBIT_INVESTIGATOR_V2", "me");
    for (const press of every(TOKEN)) expect((await press()).ok).toBe(false);
    expect(db.writes).toEqual([]);
  });
});

describe("a link that opens", () => {
  it("keeps the person's own plans, under the person it was made for, and tells nobody", async () => {
    expect(await setAwayWeekAction({ token: TOKEN, week: MONDAY, away: true })).toEqual({ ok: true });
    expect(await saveNoticeAction({ token: TOKEN, opportunityId: FOUND, saved: true })).toEqual({ ok: true });
    expect(db.tables.investigator_away_weeks!.map((r) => r.investigator_id)).toEqual([MAYA]);
    expect(db.tables.investigator_notice_notes!.map((r) => [r.investigator_id, r.opportunity_id])).toEqual([[MAYA, FOUND]]);
    expect(world.notified).toEqual([]);
  });

  it("puts something off to a day, and takes a private answer back", async () => {
    expect(await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "not_now", reason: null, bringBackOn: "2027-01-05" })).toEqual({ ok: true });
    expect(db.tables.investigator_notice_notes![0]).toMatchObject({ investigator_id: MAYA, bring_back_on: "2027-01-05" });
    expect(await takeBackAnswerAction({ token: TOKEN, opportunityId: FOUND })).toEqual({ ok: true });
    expect(db.tables.investigator_private_answers).toEqual([]);
    expect(world.notified).toEqual([]);
  });

  it("writes to the office, which is told it came from a personal link and can answer", async () => {
    expect(await sendMessageAction({ person: TOKEN, opportunityId: SENT, body: "PRIVATE-WORDS" })).toEqual({ ok: true });
    expect(world.notified[0]).toMatchObject({ teamId: TEAM, text: expect.stringContaining("from a personal link") });
    expect(JSON.stringify(world.notified)).not.toMatch(/PRIVATE-WORDS/);
    expect(JSON.stringify(world.notified)).not.toContain(TOKEN);
    const known = async () => ({ people: new Map([[MAYA, "Maya Chen"]]), titles: new Map(), reachable: await peopleWithPages(db as never, TEAM), office: "Research Development", today: "2026-12-21" });
    const [t] = officeTalks(await readTalk(db as never, { teamId: TEAM }), await known());
    expect(t).toMatchObject({ waiting: true, reaches: true });
    expect(t!.view.lines[0]!.who).toBe("Maya Chen (from a personal link)");
    world.office = TEAM;
    expect(await sendMessageAction({ person: MAYA, opportunityId: SENT, body: "Yes." })).toEqual({ ok: true });
    expect((await readTalk(db as never, { teamId: TEAM, investigatorId: MAYA })).messages).toHaveLength(2);
  });

  it("shares the checklist on what the person said yes to", async () => {
    Object.assign(db.tables.outreach_message_recipients!.find((r) => r.id === "mr-maya")!, { response: "interested", responded_at: "2026-12-19T17:00:00Z" });
    expect(await addTaskAction({ person: TOKEN, opportunityId: SENT, body: "Draft" })).toEqual({ ok: true });
    const row = db.tables.investigator_tasks![0]!;
    expect(row).toMatchObject({ investigator_id: MAYA, author_name: "Maya Chen (from a personal link)" });
    row.id = "00000000-0000-4000-8000-000000000999";
    expect(await tickTaskAction({ person: TOKEN, taskId: row.id as string, done: true })).toEqual({ ok: true });
  });
});

describe("a link that does not open", () => {
  it("does nothing: expired, withdrawn or unknown", async () => {
    for (const token of [EXPIRED_TOKEN, WITHDRAWN_TOKEN, "u".repeat(43)]) for (const press of every(token)) expect((await press()).ok, token[0]).toBe(false);
    expect(db.writes).toEqual([]);
  });

  it("stops at once when the person says it is not theirs, and the office's message would no longer reach them", async () => {
    expect((await peopleWithPages(db as never, TEAM)).has(MAYA)).toBe(true);
    expect(await notMyLinkAction({ token: TOKEN })).toEqual({ ok: true });
    const before = structuredClone(db.tables);
    for (const press of every(TOKEN)) expect((await press()).ok).toBe(false);
    expect(db.tables).toEqual(before);
    expect((await peopleWithPages(db as never, TEAM)).has(MAYA)).toBe(false);
    world.office = TEAM;
    expect(await sendMessageAction({ person: MAYA, opportunityId: SENT, body: "x" })).toEqual({ ok: false, error: expect.stringContaining("by email") });
  });
});

describe("whose", () => {
  it("another office's link never writes into this office's conversation, nor makes someone reachable here", async () => {
    await sendMessageAction({ person: OTHER_TEAM_TOKEN, opportunityId: SENT, body: "PRIVATE-WORDS" });
    expect((await readTalk(db as never, { teamId: TEAM })).messages).toEqual([]);
    expect((await peopleWithPages(db as never, TEAM)).has(ELI)).toBe(false);
    expect(await peopleWithPages(db as never, OTHER_TEAM)).toEqual(new Set([MAYA]));
  });

  it("at `me`, a link does not make someone reachable, because they could not read it there", async () => {
    vi.stubEnv("ORBIT_INVESTIGATOR_V2", "me");
    expect(await peopleWithPages(db as never, TEAM)).toEqual(new Set());
  });
});
