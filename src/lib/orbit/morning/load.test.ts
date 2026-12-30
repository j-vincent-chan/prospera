/**
 * What the brief reads, and that it is one person's. The rest of the day
 * comes from Today's own loader, which has its own tests.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ db: null as unknown, facts: null as unknown }));
vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => world.db }));
vi.mock("@/lib/orbit/today-load", async (orig) => ({ ...(await orig<typeof import("@/lib/orbit/today-load")>()), loadTodayFacts: async () => world.facts }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", async () => {
  const { fixtureCatalogIndex } = await import("@/lib/orbit/fixtures/opportunities");
  return { getCatalogIndex: async () => fixtureCatalogIndex() };
});

import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_NOTICES } from "@/lib/orbit/fixtures/data";
import { fixtureTodayFacts } from "@/lib/orbit/fixtures/today";
import { countOpenActions, loadActivityFacts, loadMorningActions, loadMorningFacts, loadMorningRecords } from "@/lib/orbit/morning/load";
import { buildActivity } from "@/lib/orbit/morning/activity";
import { buildMorning } from "@/lib/orbit/morning/model";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";

const id = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const AT = "2026-12-17T18:00:00Z";
const me = { teamId: "team-1", userId: "user-1" };
const row = (over: Record<string, unknown> = {}) => ({ team_id: "team-1", user_id: "user-1", opportunity_id: id("pilot"), note: "Mine", remind_on: "2026-12-21", remind_set_on: "2026-12-17", updated_at: AT, ...over });
const action = (over: Record<string, unknown> = {}) => ({ team_id: "team-1", user_id: "user-1", id: "a", opportunity_id: id("pilot"), label: "Call", done_at: null, investigator_id: null, question: null, question_internal_due: null, created_at: AT, updated_at: AT, removed_at: null, ...over });
const context = (fixtures: boolean) => ({ fixtures, team: { id: "team-1" }, viewer: { id: "user-1" }, routing: null, today: "2026-12-21" }) as unknown as OrbitContext;

beforeEach(() => {
  world.facts = fixtureTodayFacts({ community: null, includeLeads: false });
});

it("reads the signed-in person's own rows, in this team, and not what they removed", async () => {
  const db = memoryDb({
    orbit_morning_records: [row(), row({ user_id: "user-2", note: "Theirs" }), row({ team_id: "team-2", note: "Other team" })],
    orbit_morning_actions: [action(), action({ id: "b", user_id: "user-2" }), action({ id: "c", team_id: "team-2" }), action({ id: "d", removed_at: AT }), action({ id: "e", investigator_id: "p", question: "Q?", question_internal_due: "2027-01-08" })],
  });
  expect(await loadMorningRecords(db as never, me)).toEqual([{ opportunityId: id("pilot"), note: "Mine", noteAt: null, remindOn: "2026-12-21", remindSetOn: "2026-12-17", updatedAt: AT }]);
  const actions = await loadMorningActions(db as never, me);
  expect(actions.map((a) => a.id)).toEqual(["a", "e"]);
  expect(actions[1]!.question).toEqual({ investigatorId: "p", text: "Q?", internalDue: "2027-01-08" });
});

it("brings back a notice Today does not hold when its reminder is due, with the campus record on it", async () => {
  const facts = fixtureTodayFacts({ community: null, includeLeads: false });
  const notices = new Map(facts.notices);
  notices.delete(id("pilot"));
  world.facts = { ...facts, notices, pairs: facts.pairs.filter((p) => p.opportunityId !== id("pilot")), matches: facts.matches.filter((m) => m.opportunityId !== id("pilot")) };
  world.db = memoryDb({ orbit_morning_records: [row(), row({ opportunity_id: "no-longer-in-the-catalog" })], limited_submission_checks: [{ team_id: "team-1", opportunity_id: id("pilot"), state: "asked", reported_due: null, note: null, updated_by: "user-2", updated_at: AT }] });
  const page = buildMorning(await loadMorningFacts(context(false), null));
  // The full list is counted without what was only brought back here.
  expect((await loadMorningFacts(context(false), null)).full).toBe(world.facts);
  expect(page.decisions[0]!.notices[0]).toMatchObject({ id: id("pilot"), campus: { step: "asked" }, note: "Mine" });
});

it("is Today's own order where the tables are not there yet", async () => {
  const answer = { data: null, error: { message: "Could not find the table in the schema cache" } };
  const q: Record<string, unknown> = { then: (resolve: (v: unknown) => unknown) => Promise.resolve(answer).then(resolve) };
  for (const k of ["select", "eq", "is", "order", "limit"]) q[k] = () => q;
  world.db = { from: () => q };
  const facts = await loadMorningFacts(context(false), null);
  expect([facts.records, facts.actions, facts.today]).toEqual([[], [], world.facts]);
});

it("touches no database in fixtures mode", async () => {
  world.db = null;
  expect(await loadMorningFacts(context(true), null)).toMatchObject({ records: [], actions: [] });
  expect((await loadMorningFacts(context(true), null, { day: "worked" })).actions.length).toBeGreaterThan(0);
});

it("counts the person's own unfinished actions, and says nothing where it cannot", async () => {
  world.db = memoryDb({ orbit_morning_actions: [action(), action({ id: "b", user_id: "user-2" }), action({ id: "c", team_id: "team-2" }), action({ id: "d", removed_at: AT }), action({ id: "e", done_at: AT }), action({ id: "f" })] });
  expect(await countOpenActions(context(false))).toBe(2);
  const answer = { data: null, error: { message: "Could not find the table in the schema cache" } };
  const q: Record<string, unknown> = { then: (resolve: (v: unknown) => unknown) => Promise.resolve(answer).then(resolve) };
  for (const k of ["select", "eq", "is", "limit"]) q[k] = () => q;
  world.db = { from: () => q };
  expect(await countOpenActions(context(false))).toBeNull();
});

it("reads Activity from the person's own records alone, with the notices they are on", async () => {
  world.facts = null;
  const check = (over: Record<string, unknown>) => ({ team_id: "team-1", state: "asked", reported_due: null, note: null, updated_by: "user-1", updated_at: AT, ...over });
  const line = (over: Record<string, unknown>) => ({ id: "s", team_id: "team-1", user_id: "user-1", row_id: "whom:x", opportunity_id: id("rural"), notice_title: "Kept", line: "Set aside.", undo: null, settled_at: AT, undone_at: null, ...over });
  world.db = memoryDb({
    orbit_morning_records: [row(), row({ user_id: "user-2", opportunity_id: id("memory"), note: "Theirs" })],
    orbit_morning_actions: [action({ opportunity_id: id("early") }), action({ id: "b", user_id: "user-2", label: "Theirs" })],
    orbit_today_settled: [line({}), line({ id: "t", user_id: "user-2", line: "Theirs." }), line({ id: "u", undone_at: AT })],
    limited_submission_checks: [check({ opportunity_id: id("spatial") }), check({ opportunity_id: id("therapy"), updated_by: "user-2" })],
    limited_submission_overlays: [],
    funding_catalog: [],
  });
  const facts = await loadActivityFacts(context(false));
  expect(Array.from(facts.today.notices.keys()).sort()).toEqual(["pilot", "early", "rural", "spatial"].map(id).sort());
  const page = buildActivity(facts, null);
  expect(JSON.stringify(page)).not.toContain("Theirs");
  expect(page.history.map((l) => l.kind).sort()).toEqual(["handled", "mine", "mine", "reminder", "reply"]);
});

describe("who can reach a person's own notes", () => {
  const ROOT = join(__dirname, "../../../..");
  const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : /\.(ts|tsx|mjs|js)$/.test(name) ? [join(dir, name)] : []));
  it.each(["orbit_morning_records", "orbit_morning_actions"])("only the loader and the actions name %s", (table) => {
    const naming = [...files(join(ROOT, "src")), ...files(join(ROOT, "scripts"))].filter((f) => !/\.test\.tsx?$/.test(f) && readFileSync(f, "utf8").includes(table)).map((f) => relative(ROOT, f));
    expect(naming.sort()).toEqual(["src/app/actions/orbit-morning-actions.ts", "src/lib/orbit/morning/load.ts"]);
  });
});
