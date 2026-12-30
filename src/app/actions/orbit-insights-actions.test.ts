/**
 * Setting aside, Undo and what was seen: who may write, what is stored, that
 * another team's rows are out of reach, and that a database without the two
 * tables is answered plainly. Everyone here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const world = vi.hoisted(() => ({ guard: null as unknown, asks: 0, teamInterface: "orbit_preview" as string, missing: false }));
vi.mock("server-only", () => ({}));
vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn, revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/team/require-team", () => ({ requireTeamRole: async () => ((world.asks += 1), world.guard) }));
vi.mock("@/lib/orbit/interface", async (orig) => ({ ...(await orig<Record<string, unknown>>()), loadTeamInterface: async () => world.teamInterface }));

import { recordInsightsSeenAction, setAsideAction, undoSetAsideAction } from "@/app/actions/orbit-insights-actions";
import { signatureOf } from "@/lib/orbit/insights/settle";

const uid = (n: number) => `00000000-0000-4000-8000-000000000${n}`;
const ASIDE = "orbit_insights_set_aside";
const SEEN = "orbit_insights_seen";
const signature = signatureOf([{ id: uid(101), day: "2027-01-10" }], { until: "2027-06-21", funder: "NIH" });
const whole = { key: "unasked:all", subject: null, signature, reason: "in_hand" as const };
let db: MemoryDb;

beforeEach(() => {
  db = memoryDb({ [ASIDE]: [{ id: uid(301), team_id: "team-1", user_id: "user-2", undone_at: null }, { id: uid(302), team_id: "team-2", user_id: "user-9", undone_at: null }], [SEEN]: [] });
  const real = db.from;
  const admin = {
    from(table: string) {
      if (!world.missing) return real(table);
      const answer = { data: null, error: { message: `Could not find the table 'public.${table}' in the schema cache` } };
      const q: Record<string, unknown> = { maybeSingle: async () => answer, then: (ok: (v: unknown) => unknown) => Promise.resolve(answer).then(ok) };
      for (const k of ["select", "eq", "is", "insert", "update", "upsert"]) q[k] = () => q;
      return q;
    },
  };
  Object.assign(world, { guard: { ok: true, actor: { userId: "user-1", teamId: "team-1", role: "member" }, admin, session: {} }, asks: 0, teamInterface: "orbit_preview", missing: false });
  vi.stubEnv("ORBIT_FIXTURES", "");
  vi.useFakeTimers({ now: new Date("2026-12-22T05:00:00Z") });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const every = [
  ["set aside", () => setAsideAction(whole)],
  ["undo", () => undoSetAsideAction({ id: uid(301) })],
  ["seen", () => recordInsightsSeenAction({ scope: "all", findings: { "unasked:all": "3.abc" } })],
] as const;

describe("who may write", () => {
  it.each(every)("fixtures mode answers and stops: %s", async (_n, run) => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect(await run()).toEqual({ ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." });
    expect([world.asks, db.writes]).toEqual([0, []]);
  });
  it.each(every)("nobody outside a team, or on a team without Orbit: %s", async (_n, run) => {
    world.teamInterface = "classic";
    expect(await run()).toMatchObject({ ok: false });
    world.guard = { ok: false, error: "Sign in." };
    expect(await run()).toEqual({ ok: false, error: "Sign in." });
    expect(db.writes).toEqual([]);
  });
});

describe("setting aside", () => {
  it("keeps the reason, the note and the signature, under this person and team", async () => {
    expect(await setAsideAction({ ...whole, note: "  In January.  " })).toMatchObject({ ok: true });
    expect(db.tables[ASIDE]!.at(-1)).toMatchObject({ team_id: "team-1", user_id: "user-1", finding_key: "unasked:all", subject_kind: null, subject_id: null, reason: "in_hand", note: "In January.", signature });
  });
  it("keeps one pair by its two ids, and an empty note as none", async () => {
    const id = `${uid(101)}:${uid(201)}`;
    await setAsideAction({ ...whole, subject: { kind: "pair", id }, note: " " });
    expect(db.tables[ASIDE]!.at(-1)).toMatchObject({ subject_kind: "pair", subject_id: id, note: null });
  });
  it("keeps one person's funding, by their id", async () => {
    await setAsideAction({ ...whole, key: "continuity:all", subject: { kind: "person", id: uid(101) }, signature: signatureOf([{ id: `renew:${uid(101)}`, day: "2027-08-31" }]) });
    expect(db.tables[ASIDE]!.at(-1)).toMatchObject({ finding_key: "continuity:all", subject_kind: "person", subject_id: uid(101) });
  });
  it("refuses a name where an id belongs, an unknown reason, and a long note", async () => {
    for (const bad of [{ subject: { kind: "person", id: "Maya Chen" } }, { reason: "because" }, { note: "x".repeat(301) }, { key: "Maya Chen" }, { signature: "Maya Chen" }]) expect(await setAsideAction({ ...whole, ...bad } as never)).toEqual({ ok: false, error: "Invalid request." });
    expect(db.writes).toEqual([]);
  });
});

describe("undo", () => {
  it("takes back a teammate's, and says who did", async () => {
    expect(await undoSetAsideAction({ id: uid(301) })).toEqual({ ok: true });
    expect(db.tables[ASIDE]![0]).toMatchObject({ undone_by: "user-1", undone_at: "2026-12-22T05:00:00.000Z" });
  });
  it("never reaches another team's", async () => {
    await undoSetAsideAction({ id: uid(302) });
    expect(db.tables[ASIDE]![1]).toMatchObject({ undone_at: null });
  });
});

describe("what was seen", () => {
  it("is one row for the person, scope and Pacific day", async () => {
    await recordInsightsSeenAction({ scope: "all", findings: { "unasked:all": "3.abc" } });
    await recordInsightsSeenAction({ scope: "all", findings: { "unasked:all": "2.abd" } });
    expect(db.tables[SEEN]).toEqual([expect.objectContaining({ team_id: "team-1", user_id: "user-1", scope: "all", seen_on: "2026-12-21", findings: { "unasked:all": "2.abd" } })]);
  });
  it("takes keys and counts, and nothing else", async () => {
    for (const findings of [{ "unasked:all": "Maya Chen" }, { "Maya Chen": "3.abc" }] as Array<Record<string, string>>) expect(await recordInsightsSeenAction({ scope: "all", findings })).toMatchObject({ ok: false });
  });
});

describe("a database without the two tables", () => {
  it("says what is needed, saves nothing, and is quiet about what was seen", async () => {
    world.missing = true;
    const needed = { ok: false, error: "This needs a database change that has not been applied yet (orbit_insights_set_aside). Nothing was saved." };
    expect([await setAsideAction(whole), await undoSetAsideAction({ id: uid(301) }), await recordInsightsSeenAction({ scope: "all", findings: {} })]).toEqual([needed, needed, { ok: true }]);
  });
});
