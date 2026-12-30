/**
 * The team's record of the campus process: who may write it, that a
 * published overlay always wins, that no date is accepted without being
 * checked, and that Undo refuses once someone else has changed the record.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Stored = { state: string; reported_due: string | null; note: string | null; updated_at: string; updated_by?: string };

const world = vi.hoisted(() => ({
  guard: null as unknown,
  guardAsks: [] as string[],
  teamInterface: "orbit_preview" as string,
  notice: null as Record<string, unknown> | null,
  overlay: null as unknown,
  /** The table, keyed by team and notice. Null when the migration has not been applied. */
  table: new Map<string, unknown>() as Map<string, unknown> | null,
  writes: [] as Array<{ kind: "upsert" | "delete"; team: unknown; notice: unknown; row?: Record<string, unknown> }>,
  paths: [] as string[],
  clock: 0,
  /** What the database answers an upsert with, where it refuses the row. */
  refuses: null as string | null,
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
vi.mock("@/lib/institution/curated", () => ({ overlayForOpportunity: async () => world.overlay }));
vi.mock("@/lib/funding-opportunities/receipt-cycles", async (orig) => ({ ...(await orig<Record<string, unknown>>()), isoToday: () => "2026-12-21" }));

import { clearCampusAction, recordCampusAction, undoCampusAction } from "@/app/actions/orbit-campus-actions";

const NOTICE = "00000000-0000-4000-8000-000000000102";
const KEY = `team-1|${NOTICE}`;
const TEAMMATE = "00000000-0000-4000-8000-000000000401";
const STRANGER = "00000000-0000-4000-8000-000000000402";
const missing = { message: 'Could not find the table "public.limited_submission_checks" in the schema cache' };

/** A stand-in service client: one notice to read, and the checks table. */
const admin = {
  from(table: string) {
    const filters: Record<string, unknown> = {};
    let op: "select" | "upsert" | "delete" = "select";
    let payload: Record<string, unknown> | null = null;
    const run = async () => {
      if (table === "funding_catalog") return { data: world.notice, error: null };
      if (table === "team_memberships") return { data: filters.team_id === "team-1" && filters.user_id === TEAMMATE ? { user_id: TEAMMATE } : null, error: null };
      if (table !== "limited_submission_checks") throw new Error(`unexpected table ${table}`);
      if (!world.table) return { data: null, error: missing };
      const key = `${filters.team_id ?? payload?.team_id}|${filters.opportunity_id ?? payload?.opportunity_id}`;
      if (op === "upsert") {
        if (world.refuses) return { data: null, error: { message: world.refuses } };
        world.writes.push({ kind: "upsert", team: payload!.team_id, notice: payload!.opportunity_id, row: payload! });
        const rest: Record<string, unknown> = { ...payload! };
        delete rest.team_id;
        delete rest.opportunity_id;
        world.table.set(key, rest);
        return { data: { updated_at: rest.updated_at }, error: null };
      }
      if (op === "delete") {
        world.writes.push({ kind: "delete", team: filters.team_id, notice: filters.opportunity_id });
        world.table.delete(key);
        return { data: null, error: null };
      }
      return { data: world.table.get(key) ?? null, error: null };
    };
    const q = {
      select: () => q,
      eq: (column: string, value: unknown) => ((filters[column] = value), q),
      upsert: (row: Record<string, unknown>) => ((op = "upsert"), (payload = row), q),
      delete: () => ((op = "delete"), q),
      maybeSingle: run,
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => run().then(resolve, reject),
    };
    return q;
  },
};

const stored = () => (world.table?.get(KEY) ?? null) as Stored | null;
const put = (row: Stored) => world.table!.set(KEY, row);

beforeEach(() => {
  world.guard = { ok: true, actor: { userId: "user-1", teamId: "team-1", role: "member", email: null, authEmail: null, fullName: null }, admin, session: {} };
  world.guardAsks = [];
  world.teamInterface = "orbit_preview";
  world.notice = { id: NOTICE, title: "An invented notice", status: "posted", close_date: "2027-01-19", next_due: "2027-01-19" };
  world.overlay = null;
  world.table = new Map();
  world.writes = [];
  world.paths = [];
  world.refuses = null;
  vi.stubEnv("ORBIT_FIXTURES", "");
  vi.useFakeTimers({ now: new Date("2026-12-21T18:00:00Z") });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("who may write the record", () => {
  const every = [
    ["record", () => recordCampusAction({ opportunityId: NOTICE, state: "asked" })],
    ["clear", () => clearCampusAction({ opportunityId: NOTICE })],
    ["undo", () => undoCampusAction({ opportunityId: NOTICE, stamp: null, previous: null })],
  ] as const;

  it.each(every)("fixtures mode answers and stops before anyone is asked who they are: %s", async (_n, run) => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect(await run()).toEqual({ ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." });
    expect(world.guardAsks).toEqual([]);
    expect(world.writes).toEqual([]);
  });
  it.each(every)("someone not on the team is refused: %s", async (_n, run) => {
    world.guard = { ok: false, error: "Sign in to continue." };
    expect(await run()).toEqual({ ok: false, error: "Sign in to continue." });
    expect(world.writes).toEqual([]);
  });
  it.each(every)("a team with Orbit off is refused: %s", async (_n, run) => {
    world.teamInterface = "classic";
    expect(await run()).toEqual({ ok: false, error: "Orbit is not turned on for this team." });
    expect(world.writes).toEqual([]);
  });
  it.each(every)("a write names the caller's own team: %s", async (_n, run) => {
    put({ state: "asked", reported_due: null, note: null, updated_at: "2026-12-20T00:00:00.000Z" });
    await run();
    for (const w of world.writes) expect([w.team, w.notice]).toEqual(["team-1", NOTICE]);
  });
});

describe("recording what the program said", () => {
  it("marks the notice as asked, by the person who did it", async () => {
    const res = await recordCampusAction({ opportunityId: NOTICE, state: "asked", note: "  Wrote to the program.  " });
    expect(res).toEqual({ ok: true, previous: null, stamp: "2026-12-21T18:00:00.000Z" });
    expect(stored()).toMatchObject({ state: "asked", reported_due: null, note: "Wrote to the program.", updated_by: "user-1" });
    expect(world.paths).toEqual([`/orbit/opportunities/${NOTICE}`, "/orbit/opportunities"]);
  });
  it("saves the deadline the program gave", async () => {
    put({ state: "asked", reported_due: null, note: null, updated_at: "2026-12-20T00:00:00.000Z" });
    const res = await recordCampusAction({ opportunityId: NOTICE, state: "known", reportedDue: "2027-01-05" });
    expect(res).toMatchObject({ ok: true, previous: { state: "asked", reportedDue: null, note: null } });
    expect(stored()).toMatchObject({ state: "known", reported_due: "2027-01-05" });
  });
  it.each([
    ["no date", null, /Enter the date/],
    ["not a date", "soon", /Enter the date/],
    ["a day that does not exist", "2027-02-30", /Enter the date/],
    ["a date that has passed", "2026-12-01", /has passed/],
    ["a date after the sponsor's", "2027-02-01", /comes before the sponsor/],
  ])("refuses a deadline that is %s", async (_n, reportedDue, message) => {
    const res = await recordCampusAction({ opportunityId: NOTICE, state: "known", reportedDue });
    expect(res.ok).toBe(false);
    expect((res as { error: string }).error).toMatch(message);
    expect(world.writes).toEqual([]);
  });
  it("keeps a date only with 'known'", async () => {
    await recordCampusAction({ opportunityId: NOTICE, state: "passed", reportedDue: "2027-01-05" });
    expect(stored()).toMatchObject({ state: "passed", reported_due: null });
    await recordCampusAction({ opportunityId: NOTICE, state: "none" });
    expect(stored()).toMatchObject({ state: "none", reported_due: null });
  });
  it.each(["open", "selected"] as const)("saves %s without a date, and undoes it", async (state) => {
    const res = (await recordCampusAction({ opportunityId: NOTICE, state, reportedDue: "2027-01-05" })) as { stamp: string; previous: null };
    expect(stored()).toMatchObject({ state, reported_due: null });
    expect(await undoCampusAction({ opportunityId: NOTICE, stamp: res.stamp, previous: res.previous })).toEqual({ ok: true });
    expect(stored()).toBeNull();
  });
  it.each(["open", "selected"] as const)("says so plainly where the database does not hold %s yet", async (state) => {
    world.refuses = 'new row for relation "limited_submission_checks" violates check constraint "limited_submission_checks_state_check"';
    expect(await recordCampusAction({ opportunityId: NOTICE, state })).toEqual({ ok: false, error: "This needs a database change that has not been applied yet (limited_submission_checks). Nothing was saved." });
    expect(stored()).toBeNull();
  });
  it("refuses a state the table does not hold", async () => {
    expect(await recordCampusAction({ opportunityId: NOTICE, state: "chosen" as never })).toEqual({ ok: false, error: "Invalid request." });
    expect(world.writes).toEqual([]);
  });
  it("says the notice was not found, and writes nothing", async () => {
    world.notice = null;
    expect(await recordCampusAction({ opportunityId: NOTICE, state: "asked" })).toEqual({ ok: false, error: "Opportunity not found." });
    expect(world.writes).toEqual([]);
  });
});

describe("a published overlay always wins", () => {
  it("does not let a team mark what campus lists as limited as not limited", async () => {
    world.overlay = { status: "published", internalIso: null, overlay: { cap: 1, infoready_url: null } };
    const res = await recordCampusAction({ opportunityId: NOTICE, state: "not_limited" });
    expect(res).toEqual({ ok: false, error: "The campus program lists this notice as a limited submission. That stands." });
    expect(world.writes).toEqual([]);
  });
  it("does not let a team's date replace a published one", async () => {
    world.overlay = { status: "published", internalIso: "2027-01-06", overlay: { cap: 1, infoready_url: null } };
    const res = await recordCampusAction({ opportunityId: NOTICE, state: "known", reportedDue: "2027-01-05" });
    expect(res).toEqual({ ok: false, error: "The campus program has published its deadline for this notice. That date stands." });
    expect(world.writes).toEqual([]);
  });
  it("still lets the team record that it asked, and takes its date where the overlay gives none", async () => {
    world.overlay = { status: "published", internalIso: null, overlay: { cap: 1, infoready_url: null } };
    expect(await recordCampusAction({ opportunityId: NOTICE, state: "asked" })).toMatchObject({ ok: true });
    expect(await recordCampusAction({ opportunityId: NOTICE, state: "known", reportedDue: "2027-01-05" })).toMatchObject({ ok: true });
  });
  it("gives a draft overlay no say", async () => {
    world.overlay = { status: "draft", internalIso: "2027-01-06", overlay: { cap: 1, infoready_url: null } };
    expect(await recordCampusAction({ opportunityId: NOTICE, state: "not_limited" })).toMatchObject({ ok: true });
  });
});

describe("clearing and undoing", () => {
  it("clears the record and hands back what it held", async () => {
    put({ state: "known", reported_due: "2027-01-05", note: "By email", updated_at: "2026-12-20T00:00:00.000Z" });
    expect(await clearCampusAction({ opportunityId: NOTICE })).toEqual({ ok: true, previous: { state: "known", reportedDue: "2027-01-05", note: "By email", at: "2026-12-20T00:00:00.000Z", by: null }, stamp: null });
    expect(stored()).toBeNull();
  });
  it("has nothing to clear where there is no record", async () => {
    expect(await clearCampusAction({ opportunityId: NOTICE })).toEqual({ ok: true, previous: null, stamp: null });
    expect(world.writes).toEqual([]);
  });
  it("undoes a first record by removing it", async () => {
    const res = (await recordCampusAction({ opportunityId: NOTICE, state: "asked" })) as { stamp: string; previous: null };
    expect(await undoCampusAction({ opportunityId: NOTICE, stamp: res.stamp, previous: res.previous })).toEqual({ ok: true });
    expect(stored()).toBeNull();
  });
  it("undoes a change by putting back what was there", async () => {
    put({ state: "asked", reported_due: null, note: "Asked on Monday", updated_at: "2026-12-20T00:00:00.000Z" });
    const res = (await recordCampusAction({ opportunityId: NOTICE, state: "known", reportedDue: "2027-01-05" })) as { stamp: string; previous: { state: "asked"; reportedDue: null; note: string } };
    expect(await undoCampusAction({ opportunityId: NOTICE, stamp: res.stamp, previous: res.previous })).toEqual({ ok: true });
    expect(stored()).toMatchObject({ state: "asked", reported_due: null, note: "Asked on Monday" });
  });
  it("puts back when it was recorded, and by whom", async () => {
    put({ state: "asked", reported_due: null, note: null, updated_at: "2026-12-17T00:00:00.000Z", updated_by: TEAMMATE });
    const res = (await recordCampusAction({ opportunityId: NOTICE, state: "open" })) as { stamp: string; previous: { state: "asked"; reportedDue: null; note: null; at: string; by: string } };
    expect(stored()).toMatchObject({ state: "open", updated_by: "user-1", updated_at: "2026-12-21T18:00:00.000Z" });
    expect(await undoCampusAction({ opportunityId: NOTICE, stamp: res.stamp, previous: res.previous })).toEqual({ ok: true });
    expect(stored()).toMatchObject({ state: "asked", updated_by: TEAMMATE, updated_at: "2026-12-17T00:00:00.000Z" });
  });
  it.each([
    ["a name from outside the team", { at: "2026-12-17T00:00:00.000Z", by: STRANGER }],
    ["a time that has not come yet", { at: "2026-12-30T00:00:00.000Z", by: TEAMMATE }],
    ["neither, as an older line has", {}],
  ])("does not believe %s: the record is then this person's, now", async (_n, was) => {
    const res = (await recordCampusAction({ opportunityId: NOTICE, state: "open" })) as { stamp: string };
    expect(await undoCampusAction({ opportunityId: NOTICE, stamp: res.stamp, previous: { state: "asked", reportedDue: null, note: null, ...was } })).toEqual({ ok: true });
    expect(stored()).toMatchObject({ state: "asked", updated_by: "user-1", updated_at: "2026-12-21T18:00:00.000Z" });
  });
  it("undoes a clear by putting the record back", async () => {
    put({ state: "none", reported_due: null, note: null, updated_at: "2026-12-20T00:00:00.000Z" });
    const res = (await clearCampusAction({ opportunityId: NOTICE })) as { stamp: null; previous: { state: "none"; reportedDue: null; note: null } };
    expect(await undoCampusAction({ opportunityId: NOTICE, stamp: res.stamp, previous: res.previous })).toEqual({ ok: true });
    expect(stored()).toMatchObject({ state: "none" });
  });
  it("accepts the same moment written another way", async () => {
    put({ state: "asked", reported_due: null, note: null, updated_at: "2026-12-21T18:00:00+00:00" });
    expect(await undoCampusAction({ opportunityId: NOTICE, stamp: "2026-12-21T18:00:00.000Z", previous: null })).toEqual({ ok: true });
  });
  it("refuses once someone else has changed the record", async () => {
    const res = (await recordCampusAction({ opportunityId: NOTICE, state: "asked" })) as { stamp: string; previous: null };
    put({ state: "known", reported_due: "2027-01-05", note: null, updated_at: "2026-12-21T19:30:00.000Z" });
    world.writes = [];
    expect(await undoCampusAction({ opportunityId: NOTICE, stamp: res.stamp, previous: res.previous })).toEqual({ ok: false, error: "Someone has changed this record since. Nothing was undone." });
    expect(world.writes).toEqual([]);
    expect(stored()).toMatchObject({ state: "known" });
  });
  it("refuses when the record it would undo is gone, or one has appeared", async () => {
    expect(await undoCampusAction({ opportunityId: NOTICE, stamp: "2026-12-21T18:00:00.000Z", previous: null })).toMatchObject({ ok: false });
    put({ state: "asked", reported_due: null, note: null, updated_at: "2026-12-21T18:00:00.000Z" });
    expect(await undoCampusAction({ opportunityId: NOTICE, stamp: null, previous: { state: "none", reportedDue: null, note: null } })).toMatchObject({ ok: false });
    expect(world.writes).toEqual([]);
  });
});

describe("before the migration is applied", () => {
  it.each([
    ["record", () => recordCampusAction({ opportunityId: NOTICE, state: "asked" })],
    ["clear", () => clearCampusAction({ opportunityId: NOTICE })],
    ["undo", () => undoCampusAction({ opportunityId: NOTICE, stamp: null, previous: null })],
  ] as const)("says so plainly, and saves nothing: %s", async (_n, run) => {
    world.table = null;
    expect(await run()).toEqual({ ok: false, error: "This needs a database change that has not been applied yet (limited_submission_checks). Nothing was saved." });
    expect(world.writes).toEqual([]);
  });
});
