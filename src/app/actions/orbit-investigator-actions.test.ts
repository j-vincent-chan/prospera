/**
 * What an investigator's own page writes, through an invented database that
 * keeps every write. The question each test asks is where an answer went,
 * and where it did not.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerCardAction, notMyLinkAction } from "@/app/actions/orbit-investigator-actions";
import { FIXTURES_ACTION_MESSAGE } from "@/lib/orbit/fixtures/mode";
import { ELI, EXPIRED_TOKEN, FOUND, INTERNAL, MAYA, OTHER_TEAM_TOKEN, seed, SENT, SET_ASIDE, TEAM, TOKEN, UNRELATED, WITHDRAWN_TOKEN } from "@/lib/orbit/investigator/__support__/world";
import { MAX_WRONG_TRIES } from "@/lib/orbit/links/limit";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const world = vi.hoisted(() => ({
  db: null as unknown,
  fixtures: false,
  address: "203.0.113.1",
  notified: [] as Array<Record<string, unknown>>,
  revalidated: [] as string[],
}));

vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => world.db }));
vi.mock("next/headers", () => ({ headers: () => ({ get: (name: string) => (name === "x-forwarded-for" ? world.address : null) }) }));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => void world.revalidated.push(path), unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", () => ({ getCatalogIndex: async () => null }));
vi.mock("@/lib/notifications/digest", () => ({ notifyImmediate: async (_db: unknown, input: Record<string, unknown>) => void world.notified.push(input) }));
vi.mock("@/lib/orbit/fixtures/mode", async (orig) => ({ ...(await orig<Record<string, unknown>>()), orbitFixtures: () => world.fixtures }));
vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => "fit-v3" }));
vi.mock("@/lib/fit/investigator-fits", async () => {
  const { surface } = await import("@/lib/orbit/investigator/__support__/world");
  return { loadInvestigatorFitSurface: async () => surface() };
});
vi.mock("@/lib/review/queries", async () => {
  const { MAYA, SET_ASIDE } = await import("@/lib/orbit/investigator/__support__/world");
  return { loadTeamDecisions: async () => ({ available: true, byKey: new Map([[`${SET_ASIDE}:${MAYA}`, { status: "rejected" }]]) }) };
});
vi.mock("@/lib/orbit/today-load", () => ({ loadOverlays: async () => new Map() }));

const INVALID = { ok: false, error: "This link is not valid any more. Nothing was saved." };
const REASON = "PRIVATE-REASON too close to my renewal";
let db: MemoryDb;
let said: ReturnType<typeof vi.spyOn>[];
let n = 0;

beforeEach(() => {
  db = memoryDb(seed());
  world.db = db;
  world.fixtures = false;
  // Each test is its own caller, so one test's wrong tries do not limit the next.
  world.address = `203.0.113.${++n}`;
  world.notified = [];
  world.revalidated = [];
  said = (["log", "warn", "error", "info", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});
afterEach(() => {
  for (const spy of said) spy.mockRestore();
});

const written = (table: string) => db.writes.filter((w) => w.table === table);
const everythingSaid = () => JSON.stringify(said.map((s) => s.mock.calls));

describe("a link that does not open", () => {
  it("gets one answer, the same for a guessed, malformed, expired and withdrawn link, and writes nothing", async () => {
    const input = { opportunityId: FOUND, answer: "interested" as const, reason: null };
    for (const token of ["g".repeat(43), "not-a-token", "", EXPIRED_TOKEN, WITHDRAWN_TOKEN]) {
      expect(await answerCardAction({ token, ...input })).toEqual(INVALID);
      expect(await notMyLinkAction({ token })).toEqual(INVALID);
    }
    expect(db.writes).toEqual([]);
    expect(world.notified).toEqual([]);
    expect(world.revalidated).toEqual([]);
  });

  it("stops answering a caller who has sent too many wrong tokens, a right one included", async () => {
    for (let i = 0; i < MAX_WRONG_TRIES; i++) await notMyLinkAction({ token: `${"z".repeat(40)}${String(i).padStart(3, "0")}` });
    expect(await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "interested", reason: null })).toEqual(INVALID);
    expect(db.writes).toEqual([]);
    // Someone else, from another address, is not affected.
    world.address = "198.51.100.200";
    expect(await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "interested", reason: null })).toEqual({ ok: true });
  });
});

describe("an answer to something nobody sent", () => {
  it("“Not now” with a reason is kept for the investigator and goes nowhere else", async () => {
    expect(await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "not_now", reason: REASON })).toEqual({ ok: true });
    expect(db.tables.investigator_private_answers).toEqual([expect.objectContaining({ investigator_id: MAYA, opportunity_id: FOUND, answer: "not_now", reason: REASON })]);
    // The one write is to the private table.
    expect(db.writes.map((w) => w.table)).toEqual(["investigator_private_answers"]);
    expect(db.tables.outreach_activity).toEqual([]);
    expect(world.notified).toEqual([]);
    // No strategist screen is refreshed, so nothing hints that something happened.
    expect(world.revalidated).toEqual([]);
    expect(everythingSaid()).not.toContain("PRIVATE-REASON");
  });

  it("“Not for me” is the same", async () => {
    expect(await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "not_for_me", reason: REASON })).toEqual({ ok: true });
    expect(db.writes.map((w) => w.table)).toEqual(["investigator_private_answers"]);
    expect([world.notified, world.revalidated]).toEqual([[], []]);
  });

  it("“Interested” is shared: the office is told once, with the notice and no reason", async () => {
    expect(await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "interested", reason: REASON })).toEqual({ ok: true });
    expect(db.tables.investigator_private_answers).toEqual([expect.objectContaining({ answer: "interested", reason: null })]);
    expect(world.notified).toEqual([{ teamId: TEAM, eventType: "pi_reply", key: `orbit_interest:${MAYA}:${FOUND}`, subject: "Maya Chen is interested in Memory T cells in chronic disease", text: "Maya Chen said they are interested in Memory T cells in chronic disease, from their own page. Nobody had written to them about it.", href: `/orbit/people/${MAYA}` }]);
    expect(JSON.stringify(world.notified)).not.toContain("PRIVATE-REASON");
    expect(world.revalidated).toEqual([`/orbit/people/${MAYA}`]);
    expect(db.tables.outreach_activity).toEqual([]);
    // Saying it again does not tell the office again.
    await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "interested", reason: null });
    expect(world.notified).toHaveLength(1);
  });

  it("changing from “Interested” to “Not now” tells nobody why, and the reason stays private", async () => {
    await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "interested", reason: null });
    world.notified = [];
    world.revalidated = [];
    await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "not_now", reason: REASON });
    expect(db.tables.investigator_private_answers).toEqual([expect.objectContaining({ answer: "not_now", reason: REASON })]);
    expect(world.notified).toEqual([]);
    // The strategist's page stops showing "Interested". It is refreshed, and told nothing else.
    expect(world.revalidated).toEqual([`/orbit/people/${MAYA}`]);
  });
});

describe("the switch that says whether the office is told", () => {
  const say = (answer: "interested" | "not_now" | "not_for_me", tell: boolean) => answerCardAction({ token: TOKEN, opportunityId: FOUND, answer, reason: REASON, tell });

  it("on: the office is told of any of the three, once, and never the reason", async () => {
    expect(await say("not_now", true)).toEqual({ ok: true });
    expect(db.tables.investigator_private_answers).toEqual([expect.objectContaining({ answer: "not_now", reason: REASON, told_office: true })]);
    expect(world.notified).toEqual([expect.objectContaining({ teamId: TEAM, eventType: "pi_reply", subject: "Maya Chen answered Not now: Memory T cells in chronic disease" })]);
    expect(world.revalidated).toEqual([`/orbit/people/${MAYA}`]);
    await say("not_now", true);
    expect(world.notified).toHaveLength(1);
    await say("not_for_me", true);
    expect(world.notified).toHaveLength(2);
    expect(JSON.stringify(world.notified) + everythingSaid()).not.toContain("PRIVATE-REASON");
  });

  it("off: no one is told, of “Interested” either", async () => {
    for (const answer of ["not_now", "not_for_me", "interested"] as const) expect(await say(answer, false)).toEqual({ ok: true });
    expect(db.tables.investigator_private_answers).toEqual([expect.objectContaining({ answer: "interested", told_office: false })]);
    expect([world.notified, world.revalidated]).toEqual([[], []]);
  });

  it("turned on later, the same answer is told then; turned off, the office's page stops showing it", async () => {
    await say("interested", false);
    await say("interested", true);
    expect(world.notified).toHaveLength(1);
    world.revalidated = [];
    await say("not_now", false);
    expect(world.notified).toHaveLength(1);
    expect(world.revalidated).toEqual([`/orbit/people/${MAYA}`]);
  });

  it("is refused, not dropped, where the choice cannot be kept", async () => {
    const real = db.from.bind(db);
    db.from = ((table: string) => {
      const q = real(table) as Record<string, unknown>;
      const upsert = q.upsert as (row: Record<string, unknown>, o: unknown) => unknown;
      if (table === "investigator_private_answers") q.upsert = (row: Record<string, unknown>, o: unknown) => ("told_office" in row ? Promise.resolve({ data: null, error: { message: "Could not find the 'told_office' column" } }) : upsert(row, o));
      return q;
    }) as never;
    expect((await say("interested", false)).ok).toBe(false);
    expect((await say("not_now", true)).ok).toBe(false);
    expect(db.tables.investigator_private_answers ?? []).toEqual([]);
    expect(world.notified).toEqual([]);
    // What the older rule would have done anyway is still saved.
    expect(await say("not_now", false)).toEqual({ ok: true });
  });
});

describe("an answer to a message a strategist sent", () => {
  it("goes through the response path the email's buttons use, with the third value", async () => {
    expect(await answerCardAction({ token: TOKEN, opportunityId: SENT, answer: "not_for_me", reason: "Outside my work" })).toEqual({ ok: true });
    expect(db.tables.outreach_message_recipients!.find((r) => r.id === "mr-maya")).toMatchObject({ response: "not_for_me", response_note: "Outside my work" });
    expect(db.tables.outreach_recipients!.find((r) => r.id === "place-maya-sent")).toMatchObject({ status: "declined", reply_note: "Outside my work", reply_source: "personal_link" });
    expect(db.tables.outreach_activity).toEqual([expect.objectContaining({ item_id: "item-sent", team_id: TEAM, actor_name: "Maya Chen", kind: "reply", text: "replied Not for me from their own page · “Outside my work”" })]);
    expect(world.notified).toEqual([expect.objectContaining({ teamId: TEAM, subject: "Maya Chen replied Not for me" })]);
    // The sender sees it. The private table is not used for it.
    expect(written("investigator_private_answers")).toEqual([]);
    expect(world.revalidated).toEqual(expect.arrayContaining(["/outreach", "/orbit", "/orbit/all", "/orbit/pipeline", `/orbit/people/${MAYA}`, `/orbit/opportunities/${SENT}`]));
  });

  it("“Not now” is the stored “pass”, and “Interested” sets the match to interested", async () => {
    await answerCardAction({ token: TOKEN, opportunityId: SENT, answer: "not_now", reason: null });
    expect(db.tables.outreach_message_recipients!.find((r) => r.id === "mr-maya")!.response).toBe("pass");
    expect(db.tables.outreach_recipients!.find((r) => r.id === "place-maya-sent")!.status).toBe("replied_not_now");
    await answerCardAction({ token: TOKEN, opportunityId: SENT, answer: "interested", reason: null });
    expect(db.tables.outreach_recipients!.find((r) => r.id === "place-maya-sent")!.status).toBe("replied_interested");
    expect(db.tables.outreach_activity!.at(-1)!.text).toBe("changed the reply to Interested from their own page");
  });

  it("touches nobody else's place on the same notice", async () => {
    const before = JSON.stringify([db.tables.outreach_recipients!.find((r) => r.id === "place-eli-sent"), db.tables.outreach_message_recipients!.find((r) => r.id === "mr-eli")]);
    await answerCardAction({ token: TOKEN, opportunityId: SENT, answer: "interested", reason: null });
    expect(JSON.stringify([db.tables.outreach_recipients!.find((r) => r.id === "place-eli-sent"), db.tables.outreach_message_recipients!.find((r) => r.id === "mr-eli")])).toBe(before);
  });

  it("what they had answered privately before the message is not passed on", async () => {
    db.tables.investigator_private_answers!.push({ investigator_id: MAYA, opportunity_id: SENT, answer: "not_for_me", reason: REASON, answered_at: "2026-12-03T10:00:00Z" });
    await answerCardAction({ token: TOKEN, opportunityId: SENT, answer: "interested", reason: null });
    const shared = JSON.stringify([db.writes, world.notified, said.map((s) => s.mock.calls)]);
    expect(shared).not.toContain("PRIVATE-REASON");
    // And it is still there, for them.
    expect(db.tables.investigator_private_answers).toEqual([expect.objectContaining({ answer: "not_for_me", reason: REASON })]);
  });
});

describe("what an answer can be about", () => {
  it("only an opportunity on the person's own page", async () => {
    const refused = { ok: false, error: "That opportunity is not on your page any more. Nothing was saved." };
    for (const opportunityId of [UNRELATED, SET_ASIDE, "00000000-0000-4000-8000-00000000ffff"]) expect(await answerCardAction({ token: TOKEN, opportunityId, answer: "interested", reason: null })).toEqual(refused);
    expect(db.writes).toEqual([]);
  });

  it("the person is the link's, whatever the request says", async () => {
    // There is no field for an investigator in the request. One slipped in is ignored.
    await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "not_now", reason: null, investigatorId: ELI } as never);
    expect(db.tables.investigator_private_answers!.map((r) => r.investigator_id)).toEqual([MAYA]);
  });

  it("a link from another office sees that office's messages, not this one's", async () => {
    // The other office wrote to Maya about the unrelated notice, and did not send the tolerance notice.
    expect(await answerCardAction({ token: OTHER_TEAM_TOKEN, opportunityId: UNRELATED, answer: "interested", reason: null })).toEqual({ ok: true });
    expect(db.tables.outreach_recipients!.find((r) => r.id === "place-maya-other")!.status).toBe("replied_interested");
    expect(db.tables.outreach_recipients!.find((r) => r.id === "place-maya-sent")!.status).toBe("contacted");
  });

  it("refuses a reason that is too long, or an answer that is not one of the three", async () => {
    expect(await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "not_now", reason: "x".repeat(501) })).toEqual(INVALID);
    expect(await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "pass" as never, reason: null })).toEqual(INVALID);
    expect(db.writes).toEqual([]);
  });
});

describe("“This isn’t me”", () => {
  it("withdraws that link, tells the office, and nothing about the page is kept", async () => {
    expect(await notMyLinkAction({ token: TOKEN })).toEqual({ ok: true });
    expect(db.tables.investigator_links!.find((r) => r.id === "link-1")!.revoked_at).toEqual(expect.any(String));
    expect(db.tables.investigator_links!.find((r) => r.id === "link-4")!.revoked_at).toBeNull();
    expect(world.notified).toEqual([expect.objectContaining({ teamId: TEAM, key: "orbit_link_not_me:link-1", subject: "A personal link for Maya Chen was withdrawn" })]);
    // It no longer opens.
    expect(await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "interested", reason: null })).toEqual(INVALID);
  });
});

describe("fixtures mode", () => {
  it("saves nothing and says so", async () => {
    world.fixtures = true;
    expect(await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "interested", reason: null })).toEqual({ ok: false, fixtures: true, error: FIXTURES_ACTION_MESSAGE });
    expect(await notMyLinkAction({ token: TOKEN })).toEqual({ ok: false, fixtures: true, error: FIXTURES_ACTION_MESSAGE });
    expect(db.writes).toEqual([]);
  });
});

describe("nothing is said about the token", () => {
  it("neither the token, nor the reason, nor the internal wording is logged or put in an answer", async () => {
    const answers = [
      await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "not_for_me", reason: REASON }),
      await answerCardAction({ token: TOKEN, opportunityId: UNRELATED, answer: "interested", reason: null }),
      await answerCardAction({ token: EXPIRED_TOKEN, opportunityId: FOUND, answer: "interested", reason: null }),
    ];
    const text = JSON.stringify([answers, said.map((s) => s.mock.calls), world.notified, db.tables.outreach_activity]);
    for (const hidden of [TOKEN, EXPIRED_TOKEN, "PRIVATE-REASON", ...Object.values(INTERNAL)]) expect(text).not.toContain(hidden);
  });
});
