/**
 * The writes on Orbit's Opportunities screen: who may make them, that each
 * goes through the classic action (one set of facts), and that a search
 * watched from Orbit never turns email on (live map, trap 9).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  guard: null as unknown,
  guardAsks: [] as string[],
  teamInterface: "orbit_preview" as string,
  saved: [] as Array<{ id: string; name: string; state: unknown }>,
  savedError: null as string | null,
  row: null as { state: unknown } | null,
  rowAsks: [] as Array<Record<string, unknown>>,
  save: [] as unknown[],
  remove: [] as unknown[],
  watch: [] as unknown[],
  catalogAsks: 0,
}));

vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn, revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/team/require-team", () => ({
  requireTeamRole: async (minRole: string) => {
    world.guardAsks.push(minRole);
    return world.guard;
  },
}));
vi.mock("@/lib/orbit/interface", async (orig) => ({ ...(await orig<Record<string, unknown>>()), loadTeamInterface: async () => world.teamInterface }));
vi.mock("@/app/actions/opportunity-actions", () => ({
  saveSearchV2Action: async (input: unknown) => (world.save.push(input), { ok: true, id: "new-search" }),
  deleteSavedSearchV2Action: async (input: unknown) => (world.remove.push(input), { ok: true }),
  setWatchAction: async (input: unknown) => (world.watch.push(input), { ok: true }),
}));
vi.mock("@/lib/funding-opportunities/saved-funding-search-query", () => ({ fetchSavedFundingSearchesForTeam: async () => ({ rows: world.saved, error: world.savedError }) }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", async () => {
  const { fixtureCatalogIndex } = await import("@/lib/orbit/fixtures/opportunities");
  return { getCatalogIndex: async () => ((world.catalogAsks += 1), fixtureCatalogIndex()) };
});
vi.mock("@/lib/orbit/opportunities/load", async () => {
  const { FIXTURE_SEARCH_PEOPLE } = await import("@/lib/orbit/fixtures/opportunities");
  return { loadSearchPeople: async () => FIXTURE_SEARCH_PEOPLE };
});

import { stopWatchingSearchAction, watchOpportunityAction, watchSearchAction } from "@/app/actions/orbit-opportunity-actions";
import { fixtureCatalogIndex } from "@/lib/orbit/fixtures/opportunities";
import { savedStateFor } from "@/lib/orbit/opportunities/saved";
import { EMPTY_FACETS, parseSearch } from "@/lib/orbit/search/parse";

const SEARCH_ID = "00000000-0000-4000-8000-000000000777";
const NOTICE_ID = "00000000-0000-4000-8000-000000000101";

/** The service client the guard hands an action: it answers one read of one saved search, and nothing else. */
const admin = {
  from(table: string) {
    const filters: Record<string, unknown> = { table };
    const q = {
      select: () => q,
      eq: (column: string, value: unknown) => ((filters[column] = value), q),
      maybeSingle: async () => (world.rowAsks.push(filters), { data: world.row, error: null }),
    };
    return q;
  },
};
const member = () => ({ ok: true, actor: { userId: "user-1", teamId: "team-1", role: "member", email: null, authEmail: null, fullName: null }, admin, session: {} });
const orbitState = (query: string) => savedStateFor(query, parseSearch(query, { today: "2026-12-21", facets: EMPTY_FACETS, people: [] }));

beforeEach(() => {
  world.guard = member();
  world.guardAsks = [];
  world.teamInterface = "orbit_preview";
  world.saved = [];
  world.savedError = null;
  world.row = null;
  world.rowAsks = [];
  world.save = [];
  world.remove = [];
  world.watch = [];
  world.catalogAsks = 0;
  vi.stubEnv("ORBIT_FIXTURES", "");
});
afterEach(() => vi.unstubAllEnvs());

const wrote = () => world.save.length + world.remove.length + world.watch.length;

describe("who may write", () => {
  const every = [
    ["watch a search", () => watchSearchAction({ query: "heart failure" })],
    ["stop watching a search", () => stopWatchingSearchAction({ id: SEARCH_ID })],
    ["watch a notice", () => watchOpportunityAction({ opportunityId: NOTICE_ID, watching: true })],
  ] as const;

  it.each(every)("fixtures mode answers and stops before anyone is asked who they are: %s", async (_name, run) => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect(await run()).toEqual({ ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." });
    expect(world.guardAsks).toEqual([]);
    expect(wrote()).toBe(0);
  });

  it.each(every)("someone who is not signed in or not on the team is refused: %s", async (_name, run) => {
    world.guard = { ok: false, error: "Sign in to continue." };
    world.row = { state: orbitState("heart failure") };
    expect(await run()).toEqual({ ok: false, error: "Sign in to continue." });
    expect(wrote()).toBe(0);
  });

  it.each(every)("a team with Orbit off is refused, though the action was called directly: %s", async (_name, run) => {
    world.teamInterface = "classic";
    world.row = { state: orbitState("heart failure") };
    expect(await run()).toEqual({ ok: false, error: "Orbit is not turned on for this team." });
    expect(wrote()).toBe(0);
  });

  it.each(every)("a member is enough: %s", async (_name, run) => {
    world.row = { state: orbitState("heart failure") };
    expect(await run()).toMatchObject({ ok: true });
    expect(world.guardAsks).toEqual(["member"]);
  });
});

describe("watch this search", () => {
  it("saves it for the team with email off, as classic state plus the words typed", async () => {
    const result = await watchSearchAction({ query: "  R01   due before March " });
    expect(result).toEqual({ ok: true, id: "new-search", already: false, emailOff: true, orbitOnly: expect.arrayContaining(["R01", "Due before March"]) });
    expect(world.save).toHaveLength(1);
    const input = world.save[0] as { name: string; state: Record<string, unknown>; visibility: string; alerts: string; includeForecasted: boolean; communityId: null };
    expect(input).toMatchObject({ name: "R01 due before March", visibility: "team", alerts: "none", includeForecasted: false, communityId: null });
    expect(input.state.orbit).toEqual({ v: 1, q: "R01 due before March" });
  });

  it("understands the search again on the server, from the catalog and the directory", async () => {
    await watchSearchAction({ query: "for Theo heart failure" });
    const index = fixtureCatalogIndex();
    expect(index.hasWord("heart")).toBe(true);
    const state = (world.save[0] as { state: { q: string } }).state;
    // "for Theo" was read as a person, so the classic half searches the topic alone.
    expect(state.q).toBe("heart failure");
    expect(world.catalogAsks).toBe(1);
  });

  it("keeps one row for one search: a second click, or a second person, gets the first back", async () => {
    world.saved = [{ id: "s1", name: "Heart failure", state: orbitState("Heart  failure") }];
    expect(await watchSearchAction({ query: "heart failure" })).toMatchObject({ ok: true, id: "s1", already: true });
    expect(world.save).toEqual([]);
  });

  it("does not take a classic search of the same name for its own", async () => {
    world.saved = [{ id: "c1", name: "heart failure", state: { q: "heart failure" } }];
    expect(await watchSearchAction({ query: "heart failure" })).toMatchObject({ ok: true, id: "new-search", already: false });
    expect(world.save).toHaveLength(1);
  });

  it("refuses an empty search and one that is too long, before asking who is there", async () => {
    expect(await watchSearchAction({ query: "   " })).toEqual({ ok: false, error: "Type a search first." });
    expect(await watchSearchAction({ query: "x".repeat(201) })).toMatchObject({ ok: false });
    expect(await watchSearchAction({ query: 7 as unknown as string })).toMatchObject({ ok: false });
    expect(world.guardAsks).toEqual([]);
    expect(wrote()).toBe(0);
  });

  it("saves nothing when the team's saved searches cannot be read", async () => {
    world.savedError = "statement timeout";
    expect(await watchSearchAction({ query: "heart failure" })).toEqual({ ok: false, error: "statement timeout" });
    expect(world.save).toEqual([]);
  });
});

describe("stop watching a search", () => {
  it("removes a search saved from Orbit, through the classic action, looked up within the team", async () => {
    world.row = { state: orbitState("heart failure") };
    expect(await stopWatchingSearchAction({ id: SEARCH_ID })).toEqual({ ok: true });
    expect(world.remove).toEqual([{ id: SEARCH_ID }]);
    expect(world.rowAsks).toEqual([{ table: "saved_funding_searches", id: SEARCH_ID, team_id: "team-1" }]);
  });

  it("leaves a search saved in the classic screen alone", async () => {
    world.row = { state: { q: "sepsis" } };
    expect(await stopWatchingSearchAction({ id: SEARCH_ID })).toEqual({ ok: false, error: "This search was saved in classic Prospera. Remove it there." });
    expect(world.remove).toEqual([]);
  });

  it("refuses an id that is not one, and a search that is not there", async () => {
    expect(await stopWatchingSearchAction({ id: "1; drop table" })).toEqual({ ok: false, error: "Invalid search." });
    expect(world.guardAsks).toEqual([]);
    expect(await stopWatchingSearchAction({ id: SEARCH_ID })).toEqual({ ok: false, error: "Search not found." });
    expect(world.remove).toEqual([]);
  });
});

describe("watch a notice", () => {
  it("sets the team's watch through the classic action", async () => {
    expect(await watchOpportunityAction({ opportunityId: NOTICE_ID, watching: true })).toEqual({ ok: true });
    expect(await watchOpportunityAction({ opportunityId: NOTICE_ID, watching: false })).toEqual({ ok: true });
    expect(world.watch).toEqual([
      { opportunityIds: [NOTICE_ID], watching: true },
      { opportunityIds: [NOTICE_ID], watching: false },
    ]);
  });

  it("refuses anything that is not a notice id and a yes or no", async () => {
    expect(await watchOpportunityAction({ opportunityId: "not-an-id", watching: true })).toEqual({ ok: false, error: "Invalid opportunity." });
    expect(await watchOpportunityAction({ opportunityId: NOTICE_ID, watching: "yes" as unknown as boolean })).toEqual({ ok: false, error: "Invalid opportunity." });
    expect(world.guardAsks).toEqual([]);
    expect(world.watch).toEqual([]);
  });
});
