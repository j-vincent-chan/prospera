/**
 * What a signed-in investigator plans for themselves, through an invented
 * database that keeps every write. The questions are where each thing went,
 * who was told, and that it comes back on its day. Nobody is real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerCardAction, answerCheckAction, leavePutOffAction, saveNoticeAction, setAwayWeekAction, takeBackAnswerAction } from "@/app/actions/orbit-investigator-actions";
import { ELI, EXPIRED_TOKEN, FOUND, MAYA, seed, SENT, TEAM, UNRELATED } from "@/lib/orbit/investigator/__support__/world";
import { loadInvestigatorFacts } from "@/lib/orbit/investigator/load";
import { readOwnBookmarks } from "@/lib/orbit/investigator/bookmarks";
import { dueBack, withBookmarks, withPlan } from "@/lib/orbit/investigator/plan";
import { readOwnPlan } from "@/lib/orbit/investigator/plan-store";
import { buildMeToday } from "@/lib/orbit/investigator/today";
import { OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const ME = "00000000-0000-4000-8000-0000000000d1";
const world = vi.hoisted(() => ({ db: null as unknown, user: null as string | null, found: true, notified: [] as Array<Record<string, unknown>>, revalidated: [] as string[] }));

vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => world.db }));
vi.mock("next/headers", () => ({ headers: () => ({ get: () => null }) }));
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => void world.revalidated.push(p), unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", () => ({ getCatalogIndex: async () => null }));
vi.mock("@/lib/notifications/digest", () => ({ notifyImmediate: async (_db: unknown, input: Record<string, unknown>) => void world.notified.push(input) }));
vi.mock("@/lib/orbit/require-orbit", () => ({ requireOrbit: async () => (world.user ? { ok: true, actor: { userId: world.user, teamId: "00000000-0000-4000-8000-0000000000a1" }, admin: world.db, session: world.db } : { ok: false, error: "Sign in to continue." }) }));
vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => "fit-v3", FLAG_UNAVAILABLE: /never/ }));
vi.mock("@/lib/fit/investigator-fits", async () => {
  const { surface } = await import("@/lib/orbit/investigator/__support__/world");
  return { loadInvestigatorFitSurface: async () => (world.found ? surface() : { recommended: [], exploratory: [], ruledOut: [] }) };
});
vi.mock("@/lib/review/queries", () => ({ loadTeamDecisions: async () => ({ available: true, byKey: new Map() }) }));
vi.mock("@/lib/orbit/today-load", () => ({ loadOverlays: async () => new Map() }));

const LINK = { investigatorId: MAYA, teamId: TEAM };
const putOff = (opportunityId: string, bringBackOn: string | null | undefined, reason: string | null = "after my renewal") => answerCardAction({ token: OWN_ACCOUNT, opportunityId, answer: "not_now", reason, bringBackOn });
const on = (day: string) => vi.setSystemTime(new Date(`${day}T20:00:00Z`));
let db: MemoryDb;

/** Today, as the page builds it on that day. */
async function todayOn(day: string) {
  on(day);
  const plan = await readOwnPlan(db as never, MAYA, day);
  const facts = (await loadInvestigatorFacts(db as never, LINK, day, { back: dueBack(plan, day) }))!;
  return buildMeToday(withPlan(facts, plan), "ucsf");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  on("2026-12-21");
  db = memoryDb({ ...seed(), investigator_accounts: [{ user_id: ME, investigator_id: MAYA, team_id: TEAM }], investigator_away_weeks: [], investigator_notice_notes: [], investigator_bookmarks: [] });
  Object.assign(world, { db, user: ME, found: true, notified: [], revalidated: [] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("putting off what a strategist sent", () => {
  it("tells them the day with the answer, and keeps the person's own words apart from it", async () => {
    expect(await putOff(SENT, "2027-01-20")).toEqual({ ok: true });
    const place = db.tables.outreach_recipients!.find((r) => r.id === "place-maya-sent")!;
    expect(place).toMatchObject({ status: "replied_not_now", reply_note: "Wants to come back to it on January 20, 2027. after my renewal" });
    expect(db.tables.outreach_message_recipients!.find((r) => r.id === "mr-maya")!.response_note).toBe("after my renewal");
    expect(db.tables.outreach_activity![0]!.text).toContain("wants to come back to it on January 20, 2027");
    expect(world.notified[0]!.text).toContain("They want to come back to it on January 20, 2027.");
    // Read back on their own page, the note is what they wrote.
    expect((await todayOn("2026-12-22")).rows.answered[0]!.card).toMatchObject({ answer: { reason: "after my renewal" }, plan: { back: "2027-01-20" } });
  });

  it("says nothing of a day where none was chosen", async () => {
    await putOff(SENT, null);
    expect(db.tables.outreach_recipients!.find((r) => r.id === "place-maya-sent")!.reply_note).toBe("after my renewal");
    expect(JSON.stringify([world.notified, db.tables.outreach_activity])).not.toMatch(/come back/);
  });

  it("puts the day back as it was when the answer could not be saved", async () => {
    await putOff(SENT, "2027-01-20");
    const real = db.from;
    db.from = ((t: string) => { const q = real(t) as Record<string, unknown>; return t === "outreach_message_recipients" ? { ...q, select: q.select, update: () => ({ eq: async () => ({ error: { message: "down" } }) }) } : q; }) as never;
    expect((await putOff(SENT, "2027-01-29")).ok).toBe(false);
    expect(db.tables.investigator_notice_notes![0]!.bring_back_on).toBe("2027-01-20");
  });
});

describe("putting off what Prospera found", () => {
  it("tells no one, the day included, and changes no strategist's screen", async () => {
    expect(await putOff(FOUND, "2027-01-20")).toEqual({ ok: true });
    expect(new Set(db.writes.map((w) => w.table))).toEqual(new Set(["investigator_notice_notes", "investigator_private_answers"]));
    expect([world.notified, world.revalidated]).toEqual([[], []]);
  });

  it("is on Today again on the day, and not the day before, also if nothing finds it any more", async () => {
    await putOff(FOUND, "2027-01-20");
    world.found = false;
    expect((await todayOn("2027-01-19")).rows.back).toEqual([]);
    expect((await todayOn("2027-01-20")).rows.back.map((r) => r.id)).toEqual([FOUND]);
    // And it can be answered there.
    expect(await answerCardAction({ token: OWN_ACCOUNT, opportunityId: FOUND, answer: "not_for_me", reason: null, bringBackOn: null })).toEqual({ ok: true });
    expect((await todayOn("2027-01-21")).rows.back).toEqual([]);
  });

  it("can be left put off, once its day has come, with no one told", async () => {
    await putOff(FOUND, "2027-01-20");
    const input = { token: OWN_ACCOUNT, opportunityId: FOUND } as const;
    expect((await leavePutOffAction(input)).ok).toBe(false);
    on("2027-01-20");
    expect(await leavePutOffAction(input)).toEqual({ ok: true });
    expect((await todayOn("2027-01-20")).rows.back).toEqual([]);
    expect(db.tables.investigator_private_answers![0]!.answer).toBe("not_now");
    expect(world.notified).toEqual([]);
  });

  it("refuses a day that has gone, is not a day, or is not before it is due, and saves nothing", async () => {
    Object.assign(db.tables.funding_catalog!.find((r) => r.id === FOUND)!, { opportunity_number: "XX-27-001", activity_code: null, agency_code: "NSF", agency: "National Science Foundation" });
    const due = (await loadInvestigatorFacts(db as never, LINK, "2026-12-21"))!.cards.find((c) => c.opportunityId === FOUND)!.notice.due;
    expect(due).toBe("2027-02-16");
    for (const day of ["2026-12-21", "2026-12-01", "2027-02-16", "2027-02-30", "soon"]) expect((await putOff(FOUND, day)).ok, day).toBe(false);
    expect(db.writes).toEqual([]);
  });
});

describe("taking back a private answer", () => {
  const input = (opportunityId: string) => ({ token: OWN_ACCOUNT, opportunityId }) as const;
  it("removes it and its day, as if it was never given", async () => {
    await putOff(FOUND, "2027-01-20");
    expect(await takeBackAnswerAction(input(FOUND))).toEqual({ ok: true });
    expect(db.tables.investigator_private_answers).toEqual([]);
    const page = await todayOn("2027-01-20");
    expect([page.rows.found.map((r) => r.id).includes(FOUND), page.rows.back]).toEqual([true, []]);
    expect(world.notified).toEqual([]);
  });

  it("goes by who was told, not by which answer it was", async () => {
    await answerCardAction({ token: OWN_ACCOUNT, opportunityId: FOUND, answer: "not_now", reason: null, tell: true });
    expect((await takeBackAnswerAction(input(FOUND))).ok).toBe(false);
    await answerCardAction({ token: OWN_ACCOUNT, opportunityId: FOUND, answer: "interested", reason: null, tell: false });
    expect(await takeBackAnswerAction(input(FOUND))).toEqual({ ok: true });
  });

  it("does nothing to an answer someone was told of, or to another person's", async () => {
    await answerCardAction({ token: OWN_ACCOUNT, opportunityId: FOUND, answer: "interested", reason: null });
    await putOff(SENT, null);
    db.tables.investigator_private_answers!.push({ investigator_id: ELI, opportunity_id: UNRELATED, answer: "not_now" });
    const before = structuredClone(db.tables);
    for (const id of [FOUND, SENT, UNRELATED]) expect((await takeBackAnswerAction(input(id))).ok, id).toBe(false);
    expect(db.tables).toEqual(before);
  });
});

describe("weeks away, saving and the checks", () => {
  it("are written for the signed-in person, one thing at a time, and undone the same way", async () => {
    const own = { token: OWN_ACCOUNT, opportunityId: FOUND } as const;
    await setAwayWeekAction({ token: OWN_ACCOUNT, week: "2027-01-04", away: true });
    await saveNoticeAction({ ...own, saved: true });
    await answerCheckAction({ ...own, code: "room", answer: "yes" });
    await answerCheckAction({ ...own, code: "lead:text", answer: "no" });
    const plan = await readOwnPlan(db as never, MAYA, "2026-12-21");
    expect(plan.away).toEqual(["2027-01-04"]);
    // A bookmark is not part of the private plan: it is kept apart, and laid over it for the person's own pages.
    expect(plan.notes.get(FOUND)).toEqual({ savedAt: null, checks: { room: "yes", "lead:text": "no" }, back: null });
    expect(db.tables.investigator_bookmarks!.map((r) => [r.investigator_id, r.opportunity_id])).toEqual([[MAYA, FOUND]]);
    expect(db.tables.investigator_notice_notes!.every((r) => r.saved_at == null)).toBe(true);
    const marks = await readOwnBookmarks(db as never, MAYA);
    expect(withBookmarks(plan, marks).notes.get(FOUND)).toMatchObject({ savedAt: expect.any(String), checks: { room: "yes", "lead:text": "no" } });
    expect((await readOwnBookmarks(db as never, ELI))!.size).toBe(0);
    expect((await readOwnPlan(db as never, ELI, "2026-12-21")).notes.size).toBe(0);

    await setAwayWeekAction({ token: OWN_ACCOUNT, week: "2027-01-04", away: false });
    await saveNoticeAction({ ...own, saved: false });
    await answerCheckAction({ ...own, code: "room", answer: null });
    expect(db.tables.investigator_bookmarks).toEqual([]);
    const after = await readOwnPlan(db as never, MAYA, "2026-12-21");
    expect([after.away, after.notes.get(FOUND)]).toEqual([[], { savedAt: null, checks: { "lead:text": "no" }, back: null }]);
    expect([world.notified, world.revalidated]).toEqual([[], []]);
  });

  it("take only a Monday in the half year ahead, and only a question that is asked", async () => {
    for (const week of ["2027-01-05", "2026-12-14", "2028-01-03"]) expect((await setAwayWeekAction({ token: OWN_ACCOUNT, week, away: true })).ok, week).toBe(false);
    expect((await answerCheckAction({ token: OWN_ACCOUNT, opportunityId: FOUND, code: "campus" as never, answer: "yes" })).ok).toBe(false);
    expect(db.writes).toEqual([]);
  });

  it("are refused signed out, with a personal link, and with the new view off", async () => {
    const all = (token: string) => [
      setAwayWeekAction({ token: token as never, week: "2027-01-04", away: true }),
      saveNoticeAction({ token: token as never, opportunityId: FOUND, saved: true }),
      answerCheckAction({ token: token as never, opportunityId: FOUND, code: "room", answer: "yes" }),
      leavePutOffAction({ token: token as never, opportunityId: FOUND }),
      takeBackAnswerAction({ token: token as never, opportunityId: FOUND }),
    ];
    for (const r of await Promise.all(all(EXPIRED_TOKEN))) expect(r.ok).toBe(false);
    world.user = null;
    for (const r of await Promise.all(all(OWN_ACCOUNT))) expect(r.ok).toBe(false);
    expect(db.writes).toEqual([]);
  });
});

describe("before the tables are there", () => {
  it("offers nothing, and answers are kept as before", async () => {
    const real = db.from;
    const gone = { error: { message: "Could not find the table 'public.investigator_notice_notes' in the schema cache", code: "PGRST205" }, data: null };
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gte", "limit", "upsert", "delete", "update"]) q[m] = () => q;
    Object.assign(q, { maybeSingle: async () => gone, then: (r: (v: unknown) => unknown) => Promise.resolve(gone).then(r) });
    db.from = ((t: string) => (/away_weeks|notice_notes/.test(t) ? q : real(t))) as never;
    expect((await readOwnPlan(db as never, MAYA, "2026-12-21")).state).toBe("none");
    expect(await putOff(FOUND, undefined)).toEqual({ ok: true });
    // A day that cannot be kept is not promised.
    expect((await putOff(SENT, "2027-01-20")).ok).toBe(false);
    expect(world.notified).toEqual([]);
  });
});
