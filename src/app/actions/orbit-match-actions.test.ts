/**
 * The decisions on Orbit's opportunity page: who may make them, and that
 * each one is the classic decision (one set of facts), never a record of
 * Orbit's own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  guard: null as unknown,
  guardAsks: [] as string[],
  teamInterface: "orbit_preview" as string,
  decide: [] as Array<Record<string, unknown>>,
  undo: [] as Array<Record<string, unknown>>,
  decideAnswer: null as unknown,
  undoAnswer: null as unknown,
  paths: [] as string[],
}));

vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn, revalidatePath: (p: string) => void world.paths.push(p), revalidateTag: vi.fn() }));
vi.mock("@/lib/team/require-team", () => ({
  requireTeamRole: async (minRole: string) => {
    world.guardAsks.push(minRole);
    return world.guard;
  },
}));
vi.mock("@/lib/orbit/interface", async (orig) => ({ ...(await orig<Record<string, unknown>>()), loadTeamInterface: async () => world.teamInterface }));
vi.mock("@/app/actions/review-actions", () => ({
  decideMatchAction: async (input: Record<string, unknown>) => (world.decide.push(input), world.decideAnswer),
  undoDecisionAction: async (input: Record<string, unknown>) => (world.undo.push(input), world.undoAnswer),
}));

import { bringBackMatchAction, setAsideMatchAction, shortlistMatchAction, snoozeMatchAction } from "@/app/actions/orbit-match-actions";

const NOTICE = "00000000-0000-4000-8000-000000000101";
const PERSON = "00000000-0000-4000-8000-000000000001";
const pair = { opportunityId: NOTICE, investigatorId: PERSON };

beforeEach(() => {
  world.guard = { ok: true, actor: { userId: "user-1", teamId: "team-1", role: "member", email: null, authEmail: null, fullName: null }, admin: {}, session: {} };
  world.guardAsks = [];
  world.teamInterface = "orbit_preview";
  world.decide = [];
  world.undo = [];
  world.decideAnswer = { ok: true, decision: { resurfaceOn: null }, cleared: [], itemId: null };
  world.undoAnswer = { ok: true };
  world.paths = [];
  vi.stubEnv("ORBIT_FIXTURES", "");
});
afterEach(() => vi.unstubAllEnvs());

const wrote = () => world.decide.length + world.undo.length;

describe("who may decide", () => {
  const every = [
    ["shortlist", () => shortlistMatchAction(pair)],
    ["snooze", () => snoozeMatchAction(pair)],
    ["set aside", () => setAsideMatchAction({ ...pair, reason: "wrong_area" })],
    ["bring back", () => bringBackMatchAction(pair)],
  ] as const;

  it.each(every)("fixtures mode answers and stops before anyone is asked who they are: %s", async (_n, run) => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect(await run()).toEqual({ ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." });
    expect(world.guardAsks).toEqual([]);
    expect(wrote()).toBe(0);
  });
  it.each(every)("someone not on the team is refused: %s", async (_n, run) => {
    world.guard = { ok: false, error: "Sign in to continue." };
    expect(await run()).toEqual({ ok: false, error: "Sign in to continue." });
    expect(wrote()).toBe(0);
  });
  it.each(every)("a team with Orbit off is refused, though the action was called directly: %s", async (_n, run) => {
    world.teamInterface = "classic";
    expect(await run()).toEqual({ ok: false, error: "Orbit is not turned on for this team." });
    expect(wrote()).toBe(0);
  });
  it.each(every)("a member is enough, and Orbit's pages are refreshed: %s", async (_n, run) => {
    expect(await run()).toMatchObject({ ok: true });
    expect(world.guardAsks).toEqual(["member"]);
    expect(world.paths).toEqual([`/orbit/opportunities/${NOTICE}`, "/orbit/opportunities", "/orbit", "/orbit/all", "/orbit/activity"]);
  });
  it.each(every)("an id that is not an id goes nowhere: %s", async () => {
    expect(await shortlistMatchAction({ opportunityId: "x", investigatorId: PERSON })).toEqual({ ok: false, error: "Invalid request." });
    expect(await bringBackMatchAction({ opportunityId: NOTICE, investigatorId: "x" })).toEqual({ ok: false, error: "Invalid request." });
    expect(world.guardAsks).toEqual([]);
    expect(wrote()).toBe(0);
  });
});

describe("each decision is the classic one", () => {
  it("Shortlist confirms the match, carrying the label the row showed", async () => {
    expect(await shortlistMatchAction({ ...pair, label: "strong" })).toEqual({ ok: true, resurfaceOn: null });
    expect(world.decide).toEqual([{ ...pair, status: "confirmed", label: "strong" }]);
  });
  it("Snooze is a watch, and the day it comes back is the server's", async () => {
    world.decideAnswer = { ok: true, decision: { resurfaceOn: "2027-01-17" }, cleared: [], itemId: null };
    expect(await snoozeMatchAction(pair)).toEqual({ ok: true, resurfaceOn: "2027-01-17" });
    expect(world.decide).toEqual([{ ...pair, status: "watch", label: null }]);
  });
  it("Not a fit is a rejection with the reason, and never clears other people's matches", async () => {
    expect(await setAsideMatchAction({ ...pair, reason: "not_eligible", label: "moderate" })).toEqual({ ok: true });
    expect(world.decide).toEqual([{ ...pair, status: "rejected", reason: "not_eligible", label: "moderate" }]);
    expect(world.decide[0]).not.toHaveProperty("alsoClear");
  });
  it("refuses a reason about the whole notice, and one it does not know", async () => {
    for (const reason of ["too_broad", "wrong_research_type", "because", ""]) expect(await setAsideMatchAction({ ...pair, reason })).toEqual({ ok: false, error: "Choose a reason." });
    expect(wrote()).toBe(0);
  });
  it("Back to New removes the decision through the classic undo", async () => {
    expect(await bringBackMatchAction(pair)).toEqual({ ok: true });
    expect(world.undo).toEqual([pair]);
    expect(world.decide).toEqual([]);
  });
  it("passes a refusal from the classic action through, and refreshes nothing", async () => {
    world.decideAnswer = { ok: false, error: "This match is no longer in the results." };
    expect(await shortlistMatchAction(pair)).toEqual({ ok: false, error: "This match is no longer in the results." });
    world.undoAnswer = { ok: false, error: "Nothing to undo." };
    expect(await bringBackMatchAction(pair)).toEqual({ ok: false, error: "Nothing to undo." });
    expect(world.paths).toEqual([]);
  });
});
