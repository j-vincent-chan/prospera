/**
 * What the Opportunities screen is given for a request: in fixtures mode
 * (no database at all), and from live records through a stand-in database
 * that writes down every read.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  /** Rows by table. */
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  /** A table whose read fails, with the message it fails with. */
  failing: {} as Record<string, string>,
  /** Every read: the table and the columns asked for. */
  reads: [] as Array<{ table: string; columns: string }>,
  clients: 0,
  catalogAsks: [] as Array<[scope: string, today: string]>,
  engine: "fit-v3" as string,
  showLeads: false,
  queue: null as unknown,
  queueAsks: [] as unknown[],
  saved: [] as Array<{ id: string; name: string; state: unknown }>,
}));

/** A stand-in for the request's Supabase client. Filters are ignored except `in`, `eq` on a column the rows hold, and `range`. It can only read. */
function fakeDb() {
  world.clients += 1;
  return {
    from(table: string) {
      let rows = [...(world.tables[table] ?? [])];
      let span: [number, number] | null = null;
      const q: Record<string, unknown> = {
        select(columns: string) {
          world.reads.push({ table, columns });
          return q;
        },
        eq(column: string, value: unknown) {
          rows = rows.filter((r) => !(column in r) || r[column] === value);
          return q;
        },
        in(column: string, values: unknown[]) {
          rows = rows.filter((r) => values.includes(r[column]));
          return q;
        },
        is: () => q,
        not: () => q,
        order: () => q,
        range(from: number, to: number) {
          span = [from, to];
          return q;
        },
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then(resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) {
          const failed = world.failing[table];
          const result = failed ? { data: null, error: { message: failed } } : { data: span ? rows.slice(span[0], span[1] + 1) : rows, error: null };
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      for (const write of ["insert", "update", "upsert", "delete", "rpc"]) q[write] = () => { throw new Error(`a loader tried to ${write} ${table}`); };
      return q;
    },
  };
}

vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => fakeDb() }));
// No service key here: the cached reads fall back to the request's client, as they do on a machine without one.
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => null }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", async () => {
  const { fixtureCatalogIndex } = await import("@/lib/orbit/fixtures/opportunities");
  return { getCatalogIndex: async (scope: string, today: string) => (world.catalogAsks.push([scope, today]), fixtureCatalogIndex()) };
});
vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => world.engine, resultTable: (engine: string) => (engine === "fit-v2" ? "fit_v2_results" : "fit_results") }));
vi.mock("@/lib/review/cached-queue", () => ({
  getReviewQueue: async (opts: unknown) => {
    world.queueAsks.push(opts);
    if (world.queue instanceof Error) throw world.queue;
    return world.queue;
  },
}));
vi.mock("@/lib/review/queries", () => ({ loadShowExploratory: async () => world.showLeads, loadReviewQueue: async () => world.queue }));
vi.mock("@/lib/funding-opportunities/saved-funding-search-query", () => ({ fetchSavedFundingSearchesForTeam: async () => ({ rows: world.saved, error: null }) }));

import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_COMMUNITIES, FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TEAM, FIXTURE_TODAY, FIXTURE_VIEWER } from "@/lib/orbit/fixtures/data";
import { loadOpportunities, rangeFrom, triesFor } from "@/lib/orbit/opportunities/load";
import { RANGE_NOTE } from "@/lib/orbit/opportunities/model";
import { DEFAULT_REQUEST, type OppRequest } from "@/lib/orbit/opportunities/request";
import { savedStateFor } from "@/lib/orbit/opportunities/saved";
import { EMPTY_FACETS, parseSearch } from "@/lib/orbit/search/parse";
import type { RecipientRecord } from "@/lib/orbit/state";
import { matchKey } from "@/lib/review/decisions";

const notice = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!.id;
const pair = (noticeKey: string, personKey: string, tier: string) => ({ opportunityId: notice(noticeKey), investigatorId: person(personKey), tier, score: 0.5 });
const queueOf = (pairs: Array<ReturnType<typeof pair>>, decisions: Array<[string, unknown]> = [], available = true) => ({ available, pairs: { pairs }, decisions: new Map(decisions) });
const recipient = (over: Partial<RecipientRecord> = {}): RecipientRecord => ({ status: "selected", removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null, ...over });
const request = (over: Partial<OppRequest> = {}): OppRequest => ({ ...DEFAULT_REQUEST, ...over });

const fixtures: OrbitContext = { fixtures: true, team: { id: FIXTURE_TEAM.id, name: FIXTURE_TEAM.name, archived: false }, viewer: { id: FIXTURE_VIEWER.id, isAdmin: false }, calendar: "ucsf", routing: null, communities: FIXTURE_COMMUNITIES.map((c) => ({ ...c })), today: FIXTURE_TODAY, classicAvailable: false, isDefault: false };
const live: OrbitContext = { ...fixtures, fixtures: false, team: { id: "team-1", name: "A team", archived: false }, viewer: { id: "user-1", isAdmin: true }, classicAvailable: true };

beforeEach(() => {
  world.tables = {};
  world.failing = {};
  world.reads = [];
  world.clients = 0;
  world.catalogAsks = [];
  world.engine = "fit-v3";
  world.showLeads = false;
  world.queue = queueOf([]);
  world.queueAsks = [];
  world.saved = [];
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("searches to try", () => {
  it("offers the handoff's own in the invented world", () => {
    expect(triesFor(true, FIXTURE_TODAY)).toEqual(["T cell memory", "R01 due before March", "early-career over $150k", "for Theo", "heart failure", "one per institution"]);
  });

  it("names no person and no topic for a live team, and a month that is still ahead", () => {
    const tries = triesFor(false, "2026-12-21");
    expect(tries[0]).toBe("R01 due before March");
    expect(triesFor(false, "2027-06-02")[0]).toBe("R01 due before September");
    for (const t of tries) {
      const parsed = parseSearch(t, { today: "2026-12-21", facets: { ...EMPTY_FACETS, mechanisms: new Set(["R01"]), sponsors: new Set(["NIH"]) }, people: [] });
      expect(parsed.filters.length, t).toBeGreaterThan(0);
      expect(parsed.filters.some((f) => f.kind === "person"), t).toBe(false);
    }
  });
});

describe("who is in range, from the queue and the recipient rows", () => {
  const opts = { today: FIXTURE_TODAY, includeLeads: false, members: null };

  it("is nobody without a queue", () => {
    const { pairs, rangeOf, asked } = rangeFrom(null, new Map(), opts);
    expect([pairs.size, rangeOf.size, asked?.size]).toEqual([0, 0, 0]);
  });

  it("lists each listed pair under its notice, with the state its records give", () => {
    const queue = queueOf([pair("tolerance", "maya", "strong"), pair("tolerance", "theo", "moderate"), pair("cohort", "omar", "moderate")]);
    const recipients = new Map([[matchKey(notice("tolerance"), person("theo")), recipient({ status: "replied_interested" })]]);
    const { pairs, rangeOf } = rangeFrom(queue as never, recipients, opts);
    expect(pairs.get(notice("tolerance"))).toEqual([
      { personId: person("maya"), tier: "strong", state: "new" },
      { personId: person("theo"), tier: "moderate", state: "interested" },
    ]);
    expect(pairs.get(notice("cohort"))).toEqual([{ personId: person("omar"), tier: "moderate", state: "new" }]);
    expect(Array.from(rangeOf.get(person("maya")) ?? [])).toEqual([notice("tolerance")]);
  });

  it("never counts a poor fit as in range", () => {
    const { pairs, rangeOf } = rangeFrom(queueOf([pair("tolerance", "maya", "poor")]) as never, new Map(), opts);
    expect([pairs.size, rangeOf.size]).toEqual([0, 0]);
  });

  it("keeps a person outside the chosen community off the row, and still knows what they are in range for", () => {
    const queue = queueOf([pair("tolerance", "maya", "strong"), pair("tolerance", "theo", "moderate")]);
    const { pairs, rangeOf } = rangeFrom(queue as never, new Map(), { ...opts, members: new Set([person("maya")]) });
    expect(pairs.get(notice("tolerance"))?.map((p) => p.personId)).toEqual([person("maya")]);
    expect(rangeOf.has(person("theo"))).toBe(true);
  });

  it("counts a person the team put on a notice without their being in range as asked, not as in range", () => {
    const recipients = new Map([[matchKey(notice("rural"), person("omar")), recipient({ status: "contacted" })]]);
    const { pairs, asked } = rangeFrom(queueOf([]) as never, recipients, opts);
    expect(pairs.size).toBe(0);
    expect(asked?.get(notice("rural"))).toEqual(["asked"]);
  });
});

describe("fixtures mode", () => {
  it("answers without a database", async () => {
    const payload = await loadOpportunities(fixtures, request(), null);
    expect(world.clients).toBe(0);
    expect(world.reads).toEqual([]);
    expect(world.catalogAsks).toEqual([]);
    expect(payload.result.counts).toEqual({ matched: 7, unmatched: 1297, all: 1304, forecast: 1, watching: 5 });
    expect(payload.result.rows).toHaveLength(7);
    expect(payload.tries).toContain("for Theo");
  });

  it("lists the watched search on Watching, with what it finds now", async () => {
    const payload = await loadOpportunities(fixtures, request({ view: "watching" }), null);
    expect(payload.searches).toEqual([{ id: expect.any(String), query: "T cell memory", openNow: 1 }]);
    expect(payload.classicSearches).toBe(0);
  });

  it("knows a typed search is already watched", async () => {
    expect((await loadOpportunities(fixtures, request({ q: "t cell  memory" }), null)).watchingSearchId).toEqual(expect.any(String));
    expect((await loadOpportunities(fixtures, request({ q: "heart failure" }), null)).watchingSearchId).toBeNull();
  });

  it("tells the two kinds of unmatched apart", async () => {
    const payload = await loadOpportunities(fixtures, request({ view: "unmatched" }), null);
    const notes = new Set(payload.result.rows.map((r) => r.rangeNote));
    expect(notes).toEqual(new Set([RANGE_NOTE.nobody, RANGE_NOTE.unassessed]));
  });
});

describe("live records", () => {
  const tolerance = notice("tolerance");

  it("reads the catalog once for a request, and only the current notices unless closed ones are asked for", async () => {
    await loadOpportunities(live, request({ q: "R01 due before March", view: "all" }), null);
    expect(world.catalogAsks).toEqual([["current", FIXTURE_TODAY]]);
    world.catalogAsks = [];
    await loadOpportunities(live, request({ closed: true }), null);
    expect(world.catalogAsks).toEqual([["all", FIXTURE_TODAY]]);
  });

  it("asks the review queue the way Discover does, so the two share one answer", async () => {
    await loadOpportunities(live, request(), null);
    expect(world.queueAsks).toEqual([{ teamId: "team-1", today: FIXTURE_TODAY, fitEngine: "fit-v3", exploratoryCap: expect.anything(), viewer: { id: "user-1", isAdmin: true } }]);
  });

  it("puts a notice with someone in range under Matched, and says where they stand", async () => {
    world.queue = queueOf([pair("tolerance", "maya", "strong"), pair("tolerance", "theo", "moderate")]);
    world.tables.outreach_items = [{ id: "item-1", opportunity_id: tolerance, team_id: "team-1" }];
    world.tables.outreach_recipients = [{ id: "r1", item_id: "item-1", investigator_id: person("theo"), status: "contacted", pursuit_stage: null, pursuit_outcome: null }];
    const { result } = await loadOpportunities(live, request(), null);
    expect(result.matching).toBe("ready");
    expect(result.counts.matched).toBe(1);
    expect(result.rows[0]).toMatchObject({ id: tolerance, matched: true, stands: "1 asked", inRange: [{ tier: "strong", count: 1 }, { tier: "moderate", count: 1 }] });
  });

  it("says Nobody for an assessed notice and Not assessed yet for one nobody was read against", async () => {
    world.tables.fit_v3_results = [{ opportunity_id: tolerance }];
    const noteFor = async (q: string, id: string) => (await loadOpportunities(live, request({ q, view: "unmatched" }), null)).result.rows.find((r) => r.id === id)?.rangeNote;
    expect(await noteFor("immune tolerance", tolerance)).toBe(RANGE_NOTE.nobody);
    expect(await noteFor("islet repair", notice("repair"))).toBe(RANGE_NOTE.unassessed);
    // Only the ids were asked for, of every result and not just the recommended ones.
    expect(new Set(world.reads.filter((r) => r.table.startsWith("fit_")).map((r) => `${r.table}: ${r.columns}`))).toEqual(new Set(["fit_v3_results: opportunity_id"]));
  });

  it("says Not known when the assessments cannot be read", async () => {
    world.failing.fit_v3_results = "statement timeout";
    const { result } = await loadOpportunities(live, request({ view: "unmatched" }), null);
    expect(new Set(result.rows.map((r) => r.rangeNote))).toEqual(new Set([RANGE_NOTE.unknown]));
  });

  it("says matching is not set up under the legacy engine, and reads no assessment", async () => {
    world.engine = "legacy";
    const { result } = await loadOpportunities(live, request({ view: "unmatched" }), null);
    expect(result.matching).toBe("not_set_up");
    expect(result.counts.matched).toBe(0);
    expect(world.queueAsks).toEqual([]);
    expect(world.reads.some((r) => r.table.startsWith("fit_"))).toBe(false);
    expect(new Set(result.rows.map((r) => r.rangeNote))).toEqual(new Set([RANGE_NOTE.off]));
  });

  it("says so when the fit results cannot be read, and guesses nobody in or out", async () => {
    world.queue = new Error("fit results unavailable");
    const { result } = await loadOpportunities(live, request({ view: "unmatched" }), null);
    expect(result.matching).toBe("unavailable");
    expect(new Set(result.rows.map((r) => r.rangeNote))).toEqual(new Set([RANGE_NOTE.unknown]));
  });

  it("leaves a dismissed notice out unless asked, and marks the watched ones", async () => {
    world.queue = queueOf([pair("tolerance", "maya", "strong"), pair("cohort", "omar", "moderate")]);
    world.tables.dismissed_funding_opportunities = [{ opportunity_id: tolerance, team_id: "team-1" }];
    world.tables.opportunity_watches = [{ opportunity_id: notice("cohort"), team_id: "team-1" }];
    const { result } = await loadOpportunities(live, request(), null);
    expect(result.rows.map((r) => r.id)).toEqual([notice("cohort")]);
    expect(result.rows[0]!.watched).toBe(true);
    expect(result.counts.watching).toBe(1);
  });

  it("reads another team's watches and dismissals as nothing", async () => {
    world.queue = queueOf([pair("tolerance", "maya", "strong")]);
    world.tables.dismissed_funding_opportunities = [{ opportunity_id: tolerance, team_id: "team-2" }];
    world.tables.opportunity_watches = [{ opportunity_id: tolerance, team_id: "team-2" }];
    const { result } = await loadOpportunities(live, request(), null);
    expect(result.rows.map((r) => [r.id, r.watched])).toEqual([[tolerance, false]]);
  });

  it("shows a community only its own people", async () => {
    world.queue = queueOf([pair("tolerance", "maya", "strong"), pair("cohort", "omar", "moderate")]);
    world.tables.community_members = [{ community_id: FIXTURE_COMMUNITIES[0]!.id, investigator_id: person("maya") }];
    const { result } = await loadOpportunities(live, request(), FIXTURE_COMMUNITIES[0]!.slug);
    expect(result.rows.map((r) => r.id)).toEqual([tolerance]);
  });

  it("reads a person out of a search from the directory's names, and only names", async () => {
    world.queue = queueOf([pair("tolerance", "maya", "strong")]);
    world.tables.investigators = FIXTURE_PEOPLE.map((p) => ({ id: p.id, full_name: p.name, first_name: p.name.split(" ")[0], last_name: p.name.split(" ")[1] }));
    const { result } = await loadOpportunities(live, request({ q: "for Maya" }), null);
    expect(result.understood?.filters.map((f) => f.label)).toEqual(["In range for Maya Chen"]);
    expect(result.rows.map((r) => r.id)).toEqual([tolerance]);
    expect(world.reads.find((r) => r.table === "investigators")?.columns).toBe("id, first_name, last_name, full_name");
  });

  it("lists the searches saved from Orbit and counts the classic ones", async () => {
    const parsed = parseSearch("heart failure", { today: FIXTURE_TODAY, facets: EMPTY_FACETS, people: [] });
    world.saved = [
      { id: "s1", name: "heart failure", state: savedStateFor("heart failure", parsed) },
      { id: "s2", name: "A classic search", state: { q: "sepsis" } },
    ];
    const watching = await loadOpportunities(live, request({ view: "watching" }), null);
    expect(watching.searches).toEqual([{ id: "s1", query: "heart failure", openNow: 13 }]);
    expect(watching.classicSearches).toBe(1);
    expect(watching.result.counts.watching).toBe(1);
    expect((await loadOpportunities(live, request({ q: "Heart  failure" }), null)).watchingSearchId).toBe("s1");
  });

  it("takes nothing from a recipient row but its status and its stage", async () => {
    world.tables.outreach_items = [{ id: "item-1", opportunity_id: tolerance, team_id: "team-1" }];
    await loadOpportunities(live, request(), null);
    const columns = world.reads.filter((r) => r.table === "outreach_recipients").map((r) => r.columns);
    expect(columns).toEqual(["item_id, investigator_id, status, pursuit_stage, pursuit_outcome"]);
  });

  it("reads only the tables it is meant to, and writes to none", async () => {
    world.queue = queueOf([pair("tolerance", "maya", "strong")]);
    world.tables.outreach_items = [{ id: "item-1", opportunity_id: tolerance, team_id: "team-1" }];
    await loadOpportunities(live, request({ view: "all" }), FIXTURE_COMMUNITIES[0]!.slug);
    const allowed = new Set(["outreach_items", "outreach_recipients", "limited_submission_overlays", "opportunity_watches", "dismissed_funding_opportunities", "community_members", "investigators", "fit_v3_results"]);
    for (const read of world.reads) expect(allowed.has(read.table), read.table).toBe(true);
  });
});
