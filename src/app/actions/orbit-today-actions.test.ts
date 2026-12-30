/**
 * What Today's rows write: that each goes through the classic action, that
 * nothing here sends, and that Undo reverses that change only and refuses
 * once someone has changed the record since.
 *
 * The classic actions are stood in for, so this checks what Orbit asks of
 * them. Every person and notice here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Decision = { status: string; decided_at: string };
type Recipient = { investigator_id: string; status: string; pursuit_stage: string | null; pursuit_changed_at: string | null; team_id: string; opportunity_id: string };

const world = vi.hoisted(() => ({
  guard: null as unknown,
  guardAsks: [] as string[],
  teamInterface: "orbit_preview" as string,
  /** `fit_match_decisions`, by person. */
  decisions: new Map<string, Decision>(),
  /** `outreach_recipients`, by row id. */
  recipients: new Map<string, Recipient>(),
  readFails: false,
  calls: [] as Array<[string, unknown]>,
  decide: (input: { investigatorId: string }): unknown => ({ ok: true, decision: { decidedAt: `stamp-${input.investigatorId}` }, cleared: [], itemId: "item-1" }),
  dismiss: { ok: true, cleared: [] as string[] } as unknown,
  undoCleared: { ok: true, restored: 0 } as unknown,
  undoDecision: { ok: true } as unknown,
  setStage: { ok: true, previous: { stage: null, itemStage: "contacting" } } as unknown,
  restore: { ok: true } as unknown,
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
vi.mock("@/app/actions/data-source-actions", () => ({ markDiscoverVisitAction: async () => (world.calls.push(["visit", null]), { ok: true }) }));
vi.mock("@/app/actions/review-actions", () => ({
  decideMatchAction: async (input: { investigatorId: string }) => (world.calls.push(["decide", input]), world.decide(input)),
  dismissNoticeAction: async (input: unknown) => (world.calls.push(["dismiss", input]), world.dismiss),
  undoClearedAction: async (input: unknown) => (world.calls.push(["undoCleared", input]), world.undoCleared),
  undoDecisionAction: async (input: unknown) => (world.calls.push(["undoDecision", input]), world.undoDecision),
}));
vi.mock("@/app/actions/outreach-match-actions", () => ({
  setMatchStageAction: async (input: { recipientId: string; stage: string }) => {
    world.calls.push(["setStage", input]);
    const r = world.recipients.get(input.recipientId);
    if (r && (world.setStage as { ok: boolean }).ok) world.recipients.set(input.recipientId, { ...r, pursuit_stage: input.stage, pursuit_changed_at: "2026-12-21T18:00:00.000Z" });
    return world.setStage;
  },
  restoreMatchStageAction: async (input: unknown) => (world.calls.push(["restore", input]), world.restore),
}));

import { comparePeopleAction, markTodayVisitAction, setAsideNoticeAction, setTodayStageAction, shortlistNoticeAction, undoSetAsideNoticeAction, undoShortlistNoticeAction, undoTodayStageAction } from "@/app/actions/orbit-today-actions";

const NOTICE = "00000000-0000-4000-8000-000000000107";
const A = "00000000-0000-4000-8000-000000000001";
const B = "00000000-0000-4000-8000-000000000002";
const C = "00000000-0000-4000-8000-000000000003";
const REC = "00000000-0000-4000-8000-000000600001";

/** A stand-in service client that can only read the two tables Undo checks. */
const admin = {
  from(table: string) {
    const filters: Record<string, unknown> = {};
    const run = async () => {
      if (world.readFails) return { data: null, error: { message: "down" } };
      if (table === "fit_match_decisions") {
        const ids = filters.investigator_id as string[];
        return { data: ids.flatMap((id) => (world.decisions.has(id) ? [{ investigator_id: id, ...world.decisions.get(id)! }] : [])), error: null };
      }
      if (table === "outreach_recipients") {
        const rows = Array.from(world.recipients, ([id, r]) => ({ id, ...r })).filter((r) => r.team_id === filters["outreach_items.team_id"]);
        if (filters.id) return { data: rows.find((r) => r.id === filters.id) ?? null, error: null };
        return { data: rows.filter((r) => r.opportunity_id === filters["outreach_items.opportunity_id"] && (filters.investigator_id as string[]).includes(r.investigator_id)), error: null };
      }
      throw new Error(`unexpected table ${table}`);
    };
    const q = {
      select: () => q,
      eq: (column: string, value: unknown) => ((filters[column] = value), q),
      in: (column: string, value: unknown) => ((filters[column] = value), q),
      is: () => q,
      maybeSingle: run,
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => run().then(resolve, reject),
    };
    return q;
  },
};

const called = (name: string) => world.calls.filter(([n]) => n === name).map(([, input]) => input);
const recipient = (over: Partial<Recipient> = {}): Recipient => ({ investigator_id: A, status: "replied_interested", pursuit_stage: null, pursuit_changed_at: null, team_id: "team-1", opportunity_id: NOTICE, ...over });

beforeEach(() => {
  world.guard = { ok: true, actor: { userId: "user-1", teamId: "team-1", role: "member", email: null, authEmail: null, fullName: null }, admin, session: {} };
  world.guardAsks = [];
  world.teamInterface = "orbit_preview";
  world.decisions = new Map();
  world.recipients = new Map();
  world.readFails = false;
  world.calls = [];
  world.decide = (input) => ({ ok: true, decision: { decidedAt: `stamp-${input.investigatorId}` }, cleared: [], itemId: "item-1" });
  world.dismiss = { ok: true, cleared: [A, B] };
  world.undoCleared = { ok: true, restored: 2 };
  world.undoDecision = { ok: true };
  world.setStage = { ok: true, previous: { stage: null, itemStage: "contacting" } };
  world.restore = { ok: true };
  world.paths = [];
  vi.stubEnv("ORBIT_FIXTURES", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("who may write from Today", () => {
  const every = [
    ["visit", () => markTodayVisitAction()],
    ["shortlist", () => shortlistNoticeAction({ opportunityId: NOTICE, people: [A] })],
    ["undo shortlist", () => undoShortlistNoticeAction({ opportunityId: NOTICE, people: [{ investigatorId: A, decidedAt: "2026-12-21T18:00:00Z" }] })],
    ["set aside", () => setAsideNoticeAction({ opportunityId: NOTICE, people: [A] })],
    ["undo set aside", () => undoSetAsideNoticeAction({ opportunityId: NOTICE, people: [A] })],
    ["stage", () => setTodayStageAction({ recipientId: REC, opportunityId: NOTICE, stage: "pursuing" })],
    ["undo stage", () => undoTodayStageAction({ recipientId: REC, opportunityId: NOTICE, stage: "pursuing", stamp: "2026-12-21T18:00:00Z", previous: { stage: null, itemStage: "contacting" } })],
  ] as const;

  it.each(every)("fixtures mode answers and stops before anyone is asked who they are: %s", async (_n, run) => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect(await run()).toEqual({ ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." });
    expect(world.guardAsks).toEqual([]);
    expect(world.calls).toEqual([]);
  });

  it.each(every)("a team without Orbit is refused, and nothing is written: %s", async (_n, run) => {
    world.teamInterface = "classic";
    expect(await run()).toEqual({ ok: false, error: "Orbit is not turned on for this team." });
    expect(world.calls).toEqual([]);
  });

  it.each(every)("someone who is not on the team is refused: %s", async (_n, run) => {
    world.guard = { ok: false, error: "Not a member of this team." };
    expect(await run()).toEqual({ ok: false, error: "Not a member of this team." });
    expect(world.guardAsks).toEqual(["member"]);
    expect(world.calls).toEqual([]);
  });

  it("rejects a request that is not well formed, before asking anyone anything", async () => {
    expect(await shortlistNoticeAction({ opportunityId: "nope", people: [A] })).toMatchObject({ ok: false });
    expect(await shortlistNoticeAction({ opportunityId: NOTICE, people: [] })).toMatchObject({ ok: false });
    expect(await setTodayStageAction({ recipientId: REC, opportunityId: NOTICE, stage: "submitted" as never })).toMatchObject({ ok: false });
    expect(await undoTodayStageAction({ recipientId: REC, opportunityId: NOTICE, stage: "pursuing", stamp: "2026-12-21T18:00:00Z", previous: { stage: "nonsense", itemStage: "contacting" } })).toMatchObject({ ok: false });
    expect(world.guardAsks).toEqual([]);
    expect(world.calls).toEqual([]);
  });
});

describe("the visit", () => {
  it("is the one stamp Discover keeps", async () => {
    expect(await markTodayVisitAction()).toEqual({ ok: true });
    expect(called("visit")).toHaveLength(1);
  });
});

describe("shortlist", () => {
  it("confirms each person through Discover's own action, one at a time, and sends nothing", async () => {
    const res = await shortlistNoticeAction({ opportunityId: NOTICE, people: [A, B, A] });
    expect(called("decide")).toEqual([
      { opportunityId: NOTICE, investigatorId: A, status: "confirmed" },
      { opportunityId: NOTICE, investigatorId: B, status: "confirmed" },
    ]);
    expect(res).toEqual({ ok: true, done: [{ investigatorId: A, decidedAt: `stamp-${A}` }, { investigatorId: B, decidedAt: `stamp-${B}` }], failed: 1 });
    expect(world.calls.every(([n]) => n === "decide")).toBe(true);
    expect(world.paths).toEqual([`/orbit/opportunities/${NOTICE}`, "/orbit/opportunities", "/orbit", "/orbit/all", "/orbit/activity"]);
  });

  it("says how many could not be shortlisted, and fails when none could", async () => {
    world.decide = (input) => (input.investigatorId === B ? { ok: false, error: "That match is not one the engine produced for this notice." } : { ok: true, decision: { decidedAt: "s" } });
    expect(await shortlistNoticeAction({ opportunityId: NOTICE, people: [A, B] })).toEqual({ ok: true, done: [{ investigatorId: A, decidedAt: "s" }], failed: 1 });
    world.paths = [];
    expect(await shortlistNoticeAction({ opportunityId: NOTICE, people: [B] })).toEqual({ ok: false, error: "That match is not one the engine produced for this notice." });
    expect(world.paths).toEqual([]);
  });
});

describe("undoing a shortlist", () => {
  const made = [{ investigatorId: A, decidedAt: "2026-12-21T18:00:00.000Z" }, { investigatorId: B, decidedAt: "2026-12-21T18:00:01.000Z" }];
  beforeEach(() => {
    world.decisions.set(A, { status: "confirmed", decided_at: "2026-12-21T18:00:00+00:00" });
    world.decisions.set(B, { status: "confirmed", decided_at: "2026-12-21T18:00:01+00:00" });
    world.recipients.set("r-a", recipient({ investigator_id: A, status: "selected" }));
    world.recipients.set("r-b", recipient({ investigator_id: B, status: "selected" }));
  });

  it("steps back the people whose record is as this left it", async () => {
    expect(await undoShortlistNoticeAction({ opportunityId: NOTICE, people: made })).toEqual({ ok: true, undone: 2, changed: 0 });
    expect(called("undoDecision")).toEqual([{ opportunityId: NOTICE, investigatorId: A }, { opportunityId: NOTICE, investigatorId: B }]);
    expect(world.paths).toContain("/orbit");
  });

  it("leaves alone someone a teammate has decided on again since", async () => {
    world.decisions.set(B, { status: "confirmed", decided_at: "2026-12-21T19:30:00+00:00" });
    expect(await undoShortlistNoticeAction({ opportunityId: NOTICE, people: made })).toEqual({ ok: true, undone: 1, changed: 1 });
    expect(called("undoDecision")).toEqual([{ opportunityId: NOTICE, investigatorId: A }]);
  });

  it("leaves alone someone whose decision is no longer a shortlist, or is gone", async () => {
    world.decisions.set(A, { status: "rejected", decided_at: "2026-12-21T18:00:00+00:00" });
    world.decisions.delete(B);
    expect(await undoShortlistNoticeAction({ opportunityId: NOTICE, people: made })).toEqual({ ok: false, error: "Someone has changed this since. Nothing was undone." });
    expect(called("undoDecision")).toEqual([]);
  });

  it("refuses once someone has been written to, since the message cannot be taken back", async () => {
    world.recipients.set("r-a", recipient({ investigator_id: A, status: "contacted" }));
    world.recipients.set("r-b", recipient({ investigator_id: B, status: "selected", pursuit_stage: "pursuing" }));
    expect(await undoShortlistNoticeAction({ opportunityId: NOTICE, people: made })).toEqual({ ok: false, error: "Someone has changed this since. Nothing was undone." });
    expect(called("undoDecision")).toEqual([]);
    expect(world.paths).toEqual([]);
  });

  it("ignores another team's rows", async () => {
    world.recipients.set("r-a", recipient({ investigator_id: A, status: "contacted", team_id: "team-2" }));
    expect(await undoShortlistNoticeAction({ opportunityId: NOTICE, people: [made[0]!] })).toEqual({ ok: true, undone: 1, changed: 0 });
  });

  it("undoes nothing when the record cannot be read", async () => {
    world.readFails = true;
    expect(await undoShortlistNoticeAction({ opportunityId: NOTICE, people: made })).toEqual({ ok: false, error: "The record could not be read, so nothing was undone." });
    expect(called("undoDecision")).toEqual([]);
  });
});

describe("setting a notice aside", () => {
  it("goes through Discover's own Dismiss all, which touches only people nobody has decided on", async () => {
    expect(await setAsideNoticeAction({ opportunityId: NOTICE, people: [A, B, C] })).toEqual({ ok: true, cleared: [A, B] });
    expect(called("dismiss")).toEqual([{ opportunityId: NOTICE, investigatorIds: [A, B, C] }]);
    expect(world.paths).toContain(`/orbit/opportunities/${NOTICE}`);
  });

  it("says so when there was nobody left to set aside", async () => {
    world.dismiss = { ok: true, cleared: [] };
    expect(await setAsideNoticeAction({ opportunityId: NOTICE, people: [A] })).toEqual({ ok: false, error: "Everyone on this notice has been decided on already. Nothing was changed." });
    expect(world.paths).toEqual([]);
  });

  it("passes on the classic action's own refusal", async () => {
    world.dismiss = { ok: false, error: "None of those matches belongs to this notice." };
    expect(await setAsideNoticeAction({ opportunityId: NOTICE, people: [A] })).toEqual({ ok: false, error: "None of those matches belongs to this notice." });
  });

  it("is undone only for the decisions that are still the ones it made", async () => {
    world.undoCleared = { ok: true, restored: 1 };
    expect(await undoSetAsideNoticeAction({ opportunityId: NOTICE, people: [A, B] })).toEqual({ ok: true, undone: 1, changed: 1 });
    expect(called("undoCleared")).toEqual([{ opportunityId: NOTICE, investigatorIds: [A, B] }]);
  });

  it("refuses when every one of them has been changed since", async () => {
    world.undoCleared = { ok: true, restored: 0 };
    expect(await undoSetAsideNoticeAction({ opportunityId: NOTICE, people: [A, B] })).toEqual({ ok: false, error: "Someone has changed this since. Nothing was undone." });
    expect(world.paths).toEqual([]);
  });
});

describe("a match's stage", () => {
  beforeEach(() => {
    world.recipients.set(REC, recipient());
  });

  it("is set through Outreach's own action, and answers with what Undo needs", async () => {
    const res = await setTodayStageAction({ recipientId: REC, opportunityId: NOTICE, stage: "pursuing" });
    expect(called("setStage")).toEqual([{ recipientId: REC, stage: "pursuing" }]);
    expect(res).toEqual({ ok: true, previous: { stage: null, itemStage: "contacting" }, stamp: "2026-12-21T18:00:00.000Z" });
    expect(world.paths).toEqual([`/orbit/opportunities/${NOTICE}`, "/orbit/opportunities", "/orbit", "/orbit/all", "/orbit/activity"]);
  });

  it("passes on the classic action's refusal and revalidates nothing", async () => {
    world.setStage = { ok: false, error: "That match is not on this team." };
    expect(await setTodayStageAction({ recipientId: REC, opportunityId: NOTICE, stage: "closed" })).toEqual({ ok: false, error: "That match is not on this team." });
    expect(world.paths).toEqual([]);
  });

  it("is put back where it was when nothing has moved since", async () => {
    const set = (await setTodayStageAction({ recipientId: REC, opportunityId: NOTICE, stage: "pursuing" })) as { stamp: string; previous: { stage: null; itemStage: "contacting" } };
    expect(await undoTodayStageAction({ recipientId: REC, opportunityId: NOTICE, stage: "pursuing", stamp: set.stamp, previous: set.previous })).toEqual({ ok: true });
    expect(called("restore")).toEqual([{ recipientId: REC, stage: null, itemStage: "contacting" }]);
  });

  it("refuses when a teammate has moved the match on since", async () => {
    const set = (await setTodayStageAction({ recipientId: REC, opportunityId: NOTICE, stage: "pursuing" })) as { stamp: string; previous: { stage: null; itemStage: "contacting" } };
    world.recipients.set(REC, recipient({ pursuit_stage: "submitted", pursuit_changed_at: "2026-12-22T09:00:00.000Z" }));
    expect(await undoTodayStageAction({ recipientId: REC, opportunityId: NOTICE, stage: "pursuing", stamp: set.stamp, previous: set.previous })).toEqual({ ok: false, error: "Someone has changed this since. Nothing was undone." });
    expect(called("restore")).toEqual([]);
  });

  it("refuses when the same stage was set again later, since that is someone else's change", async () => {
    world.recipients.set(REC, recipient({ pursuit_stage: "pursuing", pursuit_changed_at: "2026-12-22T09:00:00.000Z" }));
    expect(await undoTodayStageAction({ recipientId: REC, opportunityId: NOTICE, stage: "pursuing", stamp: "2026-12-21T18:00:00.000Z", previous: { stage: null, itemStage: "contacting" } })).toEqual({ ok: false, error: "Someone has changed this since. Nothing was undone." });
    expect(called("restore")).toEqual([]);
  });

  it("cannot read, and so cannot undo, a match on another team", async () => {
    world.recipients.set(REC, recipient({ team_id: "team-2", pursuit_stage: "pursuing", pursuit_changed_at: "2026-12-21T18:00:00.000Z" }));
    expect(await undoTodayStageAction({ recipientId: REC, opportunityId: NOTICE, stage: "pursuing", stamp: "2026-12-21T18:00:00.000Z", previous: { stage: null, itemStage: "contacting" } })).toEqual({ ok: false, error: "The record could not be read, so nothing was undone." });
    expect(called("restore")).toEqual([]);
  });
});

describe("comparing the people in range", () => {
  const REPAIR = "00000000-0000-4000-8000-000000000102";

  it("shows the invented people in fixtures mode without asking who is looking", async () => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    const res = await comparePeopleAction({ opportunityId: REPAIR });
    expect(world.guardAsks).toEqual([]);
    if (!res.ok) throw new Error(res.error);
    expect(res.people.map((p) => [p.name, p.tier, p.stateWord, p.canAsk])).toEqual([
      ["Maya Chen", "worth_checking", "New", true],
      ["Eli Navarro", "worth_checking", "New", true],
      ["Theo Shah", "worth_checking", "New", true],
    ]);
    expect(res.people[0]!.why).toContain("stress signals in beta cells");
    expect(res.people[0]!.check.length).toBeGreaterThan(0);
// A photo's address is not something anyone reads, and an invented one is percent-encoded, so it is left out of this check.
    expect(JSON.stringify(res, (key, value) => (key === "photo" ? undefined : value))).not.toMatch(/\d\s?%|score|probab/i);
    expect(res.people.map((p) => (p.photo ? "photo" : "ring"))).toEqual(expect.arrayContaining(["ring"]));
  });

  it("asks who is looking for a live team, and answers a refusal as it came", async () => {
    world.guard = { ok: false, error: "Not a member of this team." };
    expect(await comparePeopleAction({ opportunityId: REPAIR })).toEqual({ ok: false, error: "Not a member of this team." });
    expect(world.guardAsks).toEqual(["member"]);
  });

  it("says so for a notice that is not there", async () => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect(await comparePeopleAction({ opportunityId: "00000000-0000-4000-8000-00000000ffff" })).toEqual({ ok: false, error: "That opportunity could not be opened." });
  });
});
