/**
 * What the Pipeline writes: that every change goes through the Outreach
 * board's own action, that Undo steps back only what it set and refuses when
 * the record has moved on, and that nothing is written in fixtures mode or
 * for a team without the switch.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Place = { team_id: string; investigator_id: string; pursuit_stage: string | null; pursuit_changed_at: string | null; next_step: string | null; next_step_date: string | null };

const world = vi.hoisted(() => ({
  guard: null as unknown,
  guardAsks: [] as string[],
  teamInterface: "orbit_preview" as string,
  places: new Map<string, Place>(),
  classic: [] as Array<[name: string, input: unknown]>,
  /** What the classic action answers. Null: it succeeds and changes the record as the real one would. */
  refuse: null as string | null,
  paths: [] as string[],
  clock: 0,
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
vi.mock("@/app/actions/outreach-match-actions", () => {
  const tick = () => `2026-12-21T18:00:0${world.clock++}.000Z`;
  return {
    setMatchStageAction: async (input: { recipientId: string; stage: string; outcome?: string | null }) => {
      world.classic.push(["setStage", input]);
      if (world.refuse) return { ok: false, error: world.refuse };
      const place = world.places.get(input.recipientId);
      if (!place) return { ok: false, error: "That match is not on your team’s board." };
      const previous = { stage: place.pursuit_stage, itemStage: "contacting" };
      place.pursuit_stage = input.stage;
      place.pursuit_changed_at = tick();
      return { ok: true, previous };
    },
    restoreMatchStageAction: async (input: { recipientId: string; stage: string | null; itemStage?: string }) => {
      world.classic.push(["restoreStage", input]);
      if (world.refuse) return { ok: false, error: world.refuse };
      const place = world.places.get(input.recipientId)!;
      place.pursuit_stage = input.stage;
      place.pursuit_changed_at = tick();
      return { ok: true };
    },
    setMatchNextStepAction: async (input: { recipientId: string; text: string; date: string | null }) => {
      world.classic.push(["setStep", input]);
      if (world.refuse) return { ok: false, error: world.refuse };
      const place = world.places.get(input.recipientId)!;
      place.next_step = input.text || null;
      place.next_step_date = input.text ? input.date : null;
      return { ok: true };
    },
  };
});

import { movePipelineStageAction, setPipelineStepAction, undoPipelineStageAction, undoPipelineStepAction } from "@/app/actions/orbit-pipeline-actions";

const PLACE = "00000000-0000-4000-8000-000000000501";
const OTHER_TEAMS = "00000000-0000-4000-8000-000000000502";
const NOTICE = "00000000-0000-4000-8000-000000000101";
const MAYA = "00000000-0000-4000-8000-000000000001";
const FIXTURES = { ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." };

/** A stand-in service client that can only read a match, and only for the team asked about. */
const admin = {
  from(table: string) {
    if (table !== "outreach_recipients") throw new Error(`unexpected table ${table}`);
    const filters: Record<string, unknown> = {};
    const q = {
      select: () => q,
      eq: (column: string, value: unknown) => ((filters[column] = value), q),
      maybeSingle: async () => {
        const place = world.places.get(String(filters.id));
        if (!place || place.team_id !== filters["outreach_items.team_id"]) return { data: null, error: null };
        return { data: { ...place, outreach_items: { team_id: place.team_id } }, error: null };
      },
    };
    return q;
  },
};

const guardFor = (userId: string, teamId = "team-1") => ({ ok: true, actor: { userId, teamId, role: "member", email: null, authEmail: null, fullName: null }, admin, session: {} });
const place = (over: Partial<Place> = {}): Place => ({ team_id: "team-1", investigator_id: MAYA, pursuit_stage: null, pursuit_changed_at: null, next_step: null, next_step_date: null, ...over });
const ORBIT_PATHS = ["/orbit/pipeline", `/orbit/opportunities/${NOTICE}`, "/orbit/opportunities", "/orbit", "/orbit/all", "/orbit/activity", `/orbit/people/${MAYA}`];

beforeEach(() => {
  world.guard = guardFor("user-1");
  world.guardAsks = [];
  world.teamInterface = "orbit_preview";
  world.places = new Map([[PLACE, place()], [OTHER_TEAMS, place({ team_id: "team-2" })]]);
  world.classic = [];
  world.refuse = null;
  world.paths = [];
  world.clock = 0;
  vi.stubEnv("ORBIT_FIXTURES", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("moving a match to a stage", () => {
  it("goes through the Outreach board's own action, and answers with what to undo", async () => {
    const res = await movePipelineStageAction({ recipientId: PLACE, opportunityId: NOTICE, stage: "pursuing" });
    expect(res).toEqual({ ok: true, previous: { stage: null, itemStage: "contacting" }, stamp: "2026-12-21T18:00:00.000Z" });
    expect(world.classic).toEqual([["setStage", { recipientId: PLACE, stage: "pursuing", outcome: null }]]);
    expect(world.guardAsks).toEqual(["member"]);
    expect(world.paths).toEqual(ORBIT_PATHS);
  });

  it("records an outcome only with one of the three a submitted application can have", async () => {
    world.places.get(PLACE)!.pursuit_stage = "submitted";
    expect(await movePipelineStageAction({ recipientId: PLACE, opportunityId: NOTICE, stage: "outcome", outcome: "funded" })).toMatchObject({ ok: true });
    expect(world.classic).toEqual([["setStage", { recipientId: PLACE, stage: "outcome", outcome: "funded" }]]);
    world.classic = [];
    expect(await movePipelineStageAction({ recipientId: PLACE, opportunityId: NOTICE, stage: "outcome" })).toEqual({ ok: false, error: "Choose an outcome." });
    expect(await movePipelineStageAction({ recipientId: PLACE, opportunityId: NOTICE, stage: "outcome", outcome: "pending" as never })).toEqual({ ok: false, error: "Invalid request." });
    // An outcome on a stage that is not one is refused, and not quietly dropped.
    expect(await movePipelineStageAction({ recipientId: PLACE, opportunityId: NOTICE, stage: "pursuing", outcome: "funded" })).toEqual({ ok: false, error: "Choose an outcome." });
    expect(world.classic).toEqual([]);
  });

  it("refuses a malformed request before any session is read", async () => {
    for (const input of [{ recipientId: "place", opportunityId: NOTICE, stage: "pursuing" }, { recipientId: PLACE, opportunityId: NOTICE, stage: "triage" }, { recipientId: PLACE, opportunityId: "notice", stage: "parked" }]) {
      expect(await movePipelineStageAction(input as never)).toEqual({ ok: false, error: "Invalid request." });
    }
    expect(world.guardAsks).toEqual([]);
    expect(world.classic).toEqual([]);
  });

  it("passes on what the Outreach action refuses, and revalidates nothing", async () => {
    world.refuse = "Record the reply first.";
    expect(await movePipelineStageAction({ recipientId: PLACE, opportunityId: NOTICE, stage: "pursuing" })).toEqual({ ok: false, error: "Record the reply first." });
    expect(world.paths).toEqual([]);
  });

  it("writes nothing in fixtures mode, and asks for no session", async () => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect(await movePipelineStageAction({ recipientId: PLACE, opportunityId: NOTICE, stage: "pursuing" })).toEqual(FIXTURES);
    expect(await undoPipelineStageAction({ recipientId: PLACE, opportunityId: NOTICE, stage: "pursuing", stamp: "2026-12-21T18:00:00.000Z", previous: { stage: null, itemStage: "contacting" } })).toEqual(FIXTURES);
    expect(await setPipelineStepAction({ recipientId: PLACE, opportunityId: NOTICE, text: "Call", date: null })).toEqual(FIXTURES);
    expect(await undoPipelineStepAction({ recipientId: PLACE, opportunityId: NOTICE, set: { text: "Call", date: null }, previous: { text: "", date: null } })).toEqual(FIXTURES);
    expect(world.guardAsks).toEqual([]);
    expect(world.classic).toEqual([]);
  });

  it("refuses a team without the switch, and someone who is signed out", async () => {
    world.teamInterface = "classic";
    expect((await movePipelineStageAction({ recipientId: PLACE, opportunityId: NOTICE, stage: "pursuing" })).ok).toBe(false);
    expect((await setPipelineStepAction({ recipientId: PLACE, opportunityId: NOTICE, text: "Call", date: null })).ok).toBe(false);
    world.teamInterface = "orbit_preview";
    world.guard = { ok: false, error: "Not signed in." };
    expect(await movePipelineStageAction({ recipientId: PLACE, opportunityId: NOTICE, stage: "pursuing" })).toEqual({ ok: false, error: "Not signed in." });
    expect(world.classic).toEqual([]);
  });
});

describe("undoing a stage", () => {
  const moved = async () => {
    const res = await movePipelineStageAction({ recipientId: PLACE, opportunityId: NOTICE, stage: "pursuing" });
    if (!res.ok || !("stamp" in res)) throw new Error("the move failed");
    world.classic = [];
    world.paths = [];
    return { recipientId: PLACE, opportunityId: NOTICE, stage: "pursuing" as const, stamp: res.stamp!, previous: res.previous! };
  };

  it("puts the match back where it was, through the board's own restore", async () => {
    const undo = await moved();
    expect(await undoPipelineStageAction(undo)).toEqual({ ok: true });
    expect(world.classic).toEqual([["restoreStage", { recipientId: PLACE, stage: null, itemStage: "contacting" }]]);
    expect(world.places.get(PLACE)!.pursuit_stage).toBeNull();
    expect(world.paths).toEqual(ORBIT_PATHS);
  });

  it("refuses when someone has moved the match since", async () => {
    const undo = await moved();
    Object.assign(world.places.get(PLACE)!, { pursuit_stage: "submitted", pursuit_changed_at: "2026-12-21T19:00:00.000Z" });
    expect(await undoPipelineStageAction(undo)).toEqual({ ok: false, error: "Someone has changed this since. Nothing was undone." });
    expect(world.classic).toEqual([]);
    expect(world.places.get(PLACE)!.pursuit_stage).toBe("submitted");
  });

  it("refuses when the stage is the same but was set again at another moment", async () => {
    const undo = await moved();
    world.places.get(PLACE)!.pursuit_changed_at = "2026-12-21T19:00:00.000Z";
    expect(await undoPipelineStageAction(undo)).toEqual({ ok: false, error: "Someone has changed this since. Nothing was undone." });
    expect(world.classic).toEqual([]);
  });

  it("reads the same moment however the database writes it", async () => {
    const undo = await moved();
    world.places.get(PLACE)!.pursuit_changed_at = "2026-12-21T18:00:00+00:00";
    expect(await undoPipelineStageAction(undo)).toEqual({ ok: true });
  });

  it("does not reach another team's match", async () => {
    const res = await undoPipelineStageAction({ recipientId: OTHER_TEAMS, opportunityId: NOTICE, stage: "pursuing", stamp: "2026-12-21T18:00:00.000Z", previous: { stage: null, itemStage: "contacting" } });
    expect(res).toEqual({ ok: false, error: "The record could not be read, so nothing was undone." });
    expect(world.classic).toEqual([]);
  });
});

describe("a match's next step", () => {
  it("is set through the Outreach board's own action, and answers with the step before", async () => {
    Object.assign(world.places.get(PLACE)!, { next_step: "Look again", next_step_date: "2026-12-24T00:00:00Z" });
    const res = await setPipelineStepAction({ recipientId: PLACE, opportunityId: NOTICE, text: "  Call about aims ", date: "2027-01-05" });
    expect(res).toEqual({ ok: true, previous: { text: "Look again", date: "2026-12-24" } });
    expect(world.classic).toEqual([["setStep", { recipientId: PLACE, text: "Call about aims", date: "2027-01-05" }]]);
    expect(world.paths).toEqual(ORBIT_PATHS);
  });

  it("clears the day with the words", async () => {
    await setPipelineStepAction({ recipientId: PLACE, opportunityId: NOTICE, text: "", date: "2027-01-05" });
    expect(world.classic).toEqual([["setStep", { recipientId: PLACE, text: "", date: null }]]);
  });

  it("refuses a step that is too long or a day that is not one", async () => {
    const said = "Write the step in 120 characters or fewer, with a day or none.";
    expect(await setPipelineStepAction({ recipientId: PLACE, opportunityId: NOTICE, text: "x".repeat(121), date: null })).toEqual({ ok: false, error: said });
    expect(await setPipelineStepAction({ recipientId: PLACE, opportunityId: NOTICE, text: "Call", date: "January 5" })).toEqual({ ok: false, error: said });
    expect(world.classic).toEqual([]);
  });

  it("does not reach another team's match", async () => {
    expect(await setPipelineStepAction({ recipientId: OTHER_TEAMS, opportunityId: NOTICE, text: "Call", date: null })).toEqual({ ok: false, error: "That match is not on your team’s board." });
    expect(world.classic).toEqual([]);
  });

  it("is put back by Undo only while it still reads as it was left", async () => {
    const set = { text: "Call about aims", date: "2027-01-05" };
    const res = await setPipelineStepAction({ recipientId: PLACE, opportunityId: NOTICE, ...set });
    if (!res.ok || !("previous" in res)) throw new Error("the step was not set");
    world.classic = [];
    expect(await undoPipelineStepAction({ recipientId: PLACE, opportunityId: NOTICE, set, previous: res.previous })).toEqual({ ok: true });
    expect(world.classic).toEqual([["setStep", { recipientId: PLACE, text: "", date: null }]]);

    // Set again, then changed by someone else: Undo leaves it alone.
    await setPipelineStepAction({ recipientId: PLACE, opportunityId: NOTICE, ...set });
    world.places.get(PLACE)!.next_step = "Send the budget";
    world.classic = [];
    expect(await undoPipelineStepAction({ recipientId: PLACE, opportunityId: NOTICE, set, previous: { text: "", date: null } })).toEqual({ ok: false, error: "Someone has changed this since. Nothing was undone." });
    // The same words on another day is a change too.
    Object.assign(world.places.get(PLACE)!, { next_step: "Call about aims", next_step_date: "2027-01-12" });
    expect(await undoPipelineStepAction({ recipientId: PLACE, opportunityId: NOTICE, set, previous: { text: "", date: null } })).toEqual({ ok: false, error: "Someone has changed this since. Nothing was undone." });
    expect(world.classic).toEqual([]);
  });
});
