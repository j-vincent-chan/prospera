/**
 * Today from live records. The pure assembly is tested with hand-made
 * records, and the live read through stand-ins for the loaders it calls, so
 * this checks what Orbit asks of them and what it does with their answers.
 * The stand-in database can only read.
 *
 * Every person and notice here is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  failing: {} as Record<string, string>,
  reads: [] as string[],
  matching: null as unknown,
  recipients: new Map<string, unknown>(),
  board: null as unknown,
  boardFails: false,
  people: [] as unknown[],
  members: null as Set<string> | null,
  overnight: null as unknown,
  overnightAsks: [] as Array<Record<string, unknown>>,
  fitAsks: [] as Array<Record<string, unknown>>,
  fit: {} as Record<string, unknown>,
  catalog: new Map<string, unknown>(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({
    from(table: string) {
      world.reads.push(table);
      const result = () => (world.failing[table] ? { data: null, error: { message: world.failing[table] } } : { data: world.tables[table] ?? [], error: null });
      const q: Record<string, unknown> = { select: () => q, eq: () => q, is: () => q, not: () => q, gte: () => q, order: () => q, limit: () => q, maybeSingle: async () => ({ data: (result().data ?? [])[0] ?? null, error: result().error }), then: (resolve: (v: unknown) => unknown) => Promise.resolve(result()).then(resolve) };
      return q;
    },
  }),
}));
vi.mock("@/lib/auth/session", () => ({ getSessionWorkspace: async () => ({ current: { role: "admin" } }) }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", () => ({ getCatalogIndex: async () => ({ byId: world.catalog }) }));
vi.mock("@/lib/orbit/opportunities/load", async (original) => ({
  ...(await original<typeof import("@/lib/orbit/opportunities/load")>()),
  loadMatching: async () => world.matching,
  loadRecipients: async () => world.recipients,
  loadSearchPeople: async () => world.people,
  loadMembers: async () => world.members,
  loadScopeMembers: async (_db: unknown, _context: unknown, community: unknown) => (community ? world.members : null),
}));
vi.mock("@/lib/home/cached", () => ({
  getMatchBoard: async () => {
    if (world.boardFails) throw new Error("board down");
    return world.board;
  },
}));
vi.mock("@/lib/outreach/match-queries", () => ({ loadMatchBoard: async () => world.board }));
vi.mock("@/lib/review/overnight-queries", () => ({
  loadOvernight: async (_db: unknown, input: Record<string, unknown>) => {
    world.overnightAsks.push(input);
    return world.overnight;
  },
}));
vi.mock("@/lib/funding-opportunities/notice-fit", () => ({
  loadNoticeFit: async (_db: unknown, input: Record<string, unknown>) => {
    world.fitAsks.push(input);
    return world.fit[input.opportunityId as string] ?? { matches: [] };
  },
}));

import type { OrbitContext } from "@/lib/orbit/context";
import { fixtureCatalogIndex } from "@/lib/orbit/fixtures/opportunities";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TEAM, FIXTURE_TODAY, FIXTURE_VIEWER } from "@/lib/orbit/fixtures/data";
import { assembleToday, DETECTED_LIMITS_LIVE, ELIGIBILITY_NOTICES, eligibilityNotices, loadToday, loadTodayFacts, todayMatchOf, todayPairs, type AssembleInput } from "@/lib/orbit/today-load";
import { buildToday } from "@/lib/orbit/today";
import type { MatchRow } from "@/lib/outreach/matches";
import { matchKey } from "@/lib/review/decisions";

const id = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
const names = new Map(FIXTURE_PEOPLE.map((p) => [p.id, p.name]));
const catalog = fixtureCatalogIndex().byId;
const noticeOf = (noticeId: string) => catalog.get(noticeId)?.notice;

const queuePair = (noticeKey: string, personKey: string, tier: string) => ({ investigatorId: person(personKey).id, opportunityId: id(noticeKey), tier, score: 0 });
const queueOf = (pairs: ReturnType<typeof queuePair>[], decisions: Array<[string, string, string]> = []) => ({
  pairs: { available: true, pairs, notices: new Map(), byTier: {} },
  decisions: new Map(decisions.map(([n, p, status]) => [matchKey(id(n), person(p).id), { opportunityId: id(n), investigatorId: person(p).id, status, reason: null, scope: "pair", auto: false, resurfaceOn: null, verdictLabel: null, decidedBy: FIXTURE_VIEWER.id, decidedAt: "2026-12-18T17:00:00Z" }])),
  notices: Array.from(new Set(pairs.map((p) => p.opportunityId))).map((noticeId) => ({ id: noticeId })),
});

const boardRow = (noticeKey: string, personKey: string, state: string, group: string, over: Partial<MatchRow> = {}): MatchRow =>
  ({
    recipientId: `rec-${noticeKey}-${personKey}`,
    itemId: `item-${noticeKey}`,
    investigatorId: person(personKey).id,
    opportunityId: id(noticeKey),
    name: person(personKey).name,
    dept: null,
    noticeTitle: FIXTURE_NOTICES.find((n) => n.key === noticeKey)!.title,
    noticeNumber: null,
    dueDate: null,
    dueDays: null,
    ownerId: null,
    ownerName: "Unassigned",
    view: { state, group, pill: { text: "", tone: "plain" }, next: { text: "", urgent: false }, actions: [] },
    thread: [],
    carried: "",
    confirmed: true,
    routingDate: null,
    composeHref: "",
    ...over,
  }) as unknown as MatchRow;

const input = (over: Partial<AssembleInput> = {}): AssembleInput => ({
  today: FIXTURE_TODAY,
  calendar: "ucsf",
  viewer: { id: FIXTURE_VIEWER.id, name: FIXTURE_VIEWER.name },
  office: FIXTURE_TEAM.name,
  classic: true,
  community: null,
  members: null,
  noticeOf,
  matching: "ready",
  queue: queueOf([]) as unknown as AssembleInput["queue"],
  includeLeads: false,
  recipients: new Map(),
  board: { rows: [], replyWindowDays: 7 },
  overlays: new Map(),
  checks: new Map(),
  findings: new Map(),
  names,
  since: "Overnight",
  fresh: new Set(),
  eligibility: new Map(),
  ...over,
});

describe("one row of the Outreach board", () => {
  it("keeps the board's own state and group, and reads the days off the recipient row", () => {
    const row = boardRow("early", "sana", "replied_interested", "now", {
      stamps: { addedAt: "2026-12-14T10:00:00Z", contactedAt: "2026-12-15T17:00:00Z", repliedAt: "2026-12-19T09:00:00Z", pursuitChangedAt: null },
      thread: [
        { when: "2026-12-15T17:00:00Z", kind: "sent", head: "Dec 15 · you sent", body: "An R21" },
        { when: "2026-12-19T09:00:00Z", kind: "reply", head: "Dec 19 · Sana replied interested", body: "Free in January." },
        { when: "2026-12-20T08:00:00Z", kind: "note", head: "Dec 20 · a note", body: "Left a voicemail." },
        { when: "2026-12-20T11:00:00Z", kind: "sent", head: "Dec 20 · you sent", body: "Re: An R21" },
      ],
    });
    expect(todayMatchOf(row, "strong")).toEqual({
      recipientId: "rec-early-sana",
      opportunityId: id("early"),
      investigatorId: person("sana").id,
      name: "Sana Ellis",
      title: "New investigators in autoimmunity",
      state: "replied_interested",
      group: "now",
      addedAt: "2026-12-14T10:00:00Z",
      contactedAt: "2026-12-15T17:00:00Z",
      repliedAt: "2026-12-19T09:00:00Z",
      replyNote: "Free in January.",
      lastSentAt: "2026-12-20T11:00:00Z",
      tier: "strong",
      bySearch: false,
    });
    // Someone who found the notice by searching from their own page: the row says so.
    expect(todayMatchOf({ ...row, origin: "investigator" }, null).bySearch).toBe(true);
  });

  it("says nothing was recorded where the row holds no days", () => {
    expect(todayMatchOf(boardRow("early", "sana", "ready", "now"), null)).toMatchObject({ addedAt: null, contactedAt: null, repliedAt: null, replyNote: null, lastSentAt: null, tier: null });
  });
});

describe("the people in range", () => {
  it("come from the queue, with where each stands from the decision and the recipient row", () => {
    const pairs = todayPairs(
      input({
        queue: queueOf([queuePair("early", "sana", "strong"), queuePair("early", "theo", "moderate"), queuePair("early", "maya", "poor")], [["early", "theo", "confirmed"]]) as unknown as AssembleInput["queue"],
        recipients: new Map([[matchKey(id("early"), person("sana").id), { status: "contacted", removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null }]]),
        eligibility: new Map([[matchKey(id("early"), person("theo").id), { text: "Stage not on file", settled: false }]]),
      }),
    );
    expect(pairs).toEqual([
      { opportunityId: id("early"), investigatorId: person("sana").id, name: "Sana Ellis", tier: "strong", state: "asked", eligibility: null },
      { opportunityId: id("early"), investigatorId: person("theo").id, name: "Theo Shah", tier: "moderate", state: "shortlisted", eligibility: { text: "Stage not on file", settled: false } },
    ]);
  });

  it("leave out someone whose name is not in the directory, and people outside the chosen community", () => {
    const queue = queueOf([queuePair("early", "sana", "strong"), queuePair("early", "theo", "strong")]) as unknown as AssembleInput["queue"];
    expect(todayPairs(input({ queue, names: new Map([[person("sana").id, "Sana Ellis"]]) })).map((p) => p.name)).toEqual(["Sana Ellis"]);
    expect(todayPairs(input({ queue, members: new Set([person("theo").id]) })).map((p) => p.name)).toEqual(["Theo Shah"]);
  });

  it("list a possible lead when the queue returned one, which it does only for a person who turned leads on", () => {
    // The queue is asked for with the viewer's own switch (`loadMatching`), so the switch is applied there and not a second time here.
    const queue = queueOf([queuePair("spatial", "maya", "exploratory")]) as unknown as AssembleInput["queue"];
    expect(todayPairs(input({ queue, includeLeads: true }))).toEqual([{ opportunityId: id("spatial"), investigatorId: person("maya").id, name: "Maya Chen", tier: "exploratory", state: "new", eligibility: null }]);
    expect(todayPairs(input({ queue: queueOf([]) as unknown as AssembleInput["queue"], includeLeads: false }))).toEqual([]);
  });
});

describe("Today's facts", () => {
  const facts = assembleToday(
    input({
      queue: queueOf([queuePair("early", "sana", "strong"), queuePair("therapy", "ines", "strong")]) as unknown as AssembleInput["queue"],
      board: { replyWindowDays: 12, rows: [boardRow("early", "sana", "replied_maybe", "now"), boardRow("rural", "omar", "sent_waiting", "waiting"), boardRow("cohort", "omar", "pursuing", "progress")] },
      overlays: new Map([[id("therapy"), { internalDue: null, cap: 1, listUrl: null }]]),
      findings: new Map([
        [id("therapy"), { sentence: "x", source: "notice", heading: null } as never],
        [id("early"), { sentence: "One per institution.", source: "notice", heading: null } as never],
      ]),
      fresh: new Set([id("therapy")]),
    }),
  );

  it("carry the board's reply window and every row of the board", () => {
    expect(facts.replyWindowDays).toBe(12);
    expect(facts.matches.map((m) => [m.name, m.state, m.tier])).toEqual([
      ["Sana Ellis", "replied_maybe", "strong"],
      ["Omar Bell", "sent_waiting", null],
      ["Omar Bell", "pursuing", null],
    ]);
    expect(facts.board).toBe(true);
  });

  it("hold the notices that have someone on them, with the campus records", () => {
    expect(Array.from(facts.notices.keys()).sort()).toEqual([id("early"), id("therapy"), id("rural"), id("cohort")].sort());
    expect(facts.notices.get(id("therapy"))).toMatchObject({ overlay: { cap: 1 }, fresh: true });
    expect(facts.notices.get(id("early"))!.fresh).toBe(false);
  });

  it("read the notice's own words only where no published record already says it is limited", () => {
    expect(facts.notices.get(id("therapy"))!.finding).toBeNull();
    expect(facts.notices.get(id("early"))!.finding).toMatchObject({ sentence: "One per institution." });
  });

  it("count Waiting on you and No answer yet as the board counts Needs you today", () => {
    const rows = [boardRow("early", "sana", "replied_maybe", "now"), boardRow("early", "theo", "ready", "now"), boardRow("cohort", "omar", "sent_no_reply", "now", { stamps: { addedAt: null, contactedAt: "2026-12-01T00:00:00Z", repliedAt: null, pursuitChangedAt: null } }), boardRow("tolerance", "maya", "bounced", "now"), boardRow("rural", "omar", "sent_waiting", "waiting"), boardRow("spatial", "theo", "submitted", "progress")];
    const page = buildToday(assembleToday(input({ board: { replyWindowDays: 7, rows } })));
    const now = rows.filter((r) => r.view.group === "now").length;
    expect(page.counts.you + page.counts.quiet).toBe(now);
    expect(page.needsYou).toBe(now);
    expect(page.motion).toHaveLength(1);
  });

  it("say the board could not be read", () => {
    const off = assembleToday(input({ board: null }));
    expect(off.board).toBe(false);
    expect(off.matches).toEqual([]);
    expect(buildToday(off).notes).toEqual(["The Outreach records could not be read just now, so nobody who is waiting is listed."]);
  });

  it("name a notice the catalog no longer lists by the board's own title, with no invented facts", () => {
    const page = buildToday(assembleToday(input({ noticeOf: () => undefined, board: { replyWindowDays: 7, rows: [boardRow("early", "sana", "replied_maybe", "now")] } })));
    expect(page.rows[0]).toMatchObject({ headline: "Sana Ellis has a question about New investigators in autoimmunity.", facts: [] });
  });
});

describe("the notices eligibility is read for", () => {
  const pair = (noticeKey: string, personKey: string, state: string, tier = "strong") => ({ opportunityId: id(noticeKey), investigatorId: person(personKey).id, name: person(personKey).name, tier, state }) as never;

  it("are the ones with someone shortlisted and not yet written to, nearest date first, and only a few", () => {
    const pairs = [pair("therapy", "ines", "shortlisted"), pair("repair", "maya", "shortlisted"), pair("cohort", "omar", "asked"), pair("early", "sana", "new"), pair("memory", "maya", "shortlisted"), pair("memory", "theo", "shortlisted")];
    expect(eligibilityNotices(pairs, noticeOf)).toEqual([id("repair"), id("memory"), id("therapy")]);
    expect(eligibilityNotices(pairs, noticeOf, 2)).toEqual([id("repair"), id("memory")]);
    expect(ELIGIBILITY_NOTICES).toBeLessThanOrEqual(4);
  });

  it("leave out possible leads and notices the catalog does not list", () => {
    expect(eligibilityNotices([pair("spatial", "maya", "shortlisted", "exploratory")], noticeOf)).toEqual([]);
    expect(eligibilityNotices([pair("early", "sana", "shortlisted")], () => undefined)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The live read
// ---------------------------------------------------------------------------

const context = (over: Partial<OrbitContext> = {}): OrbitContext => ({ fixtures: false, team: { id: FIXTURE_TEAM.id, name: FIXTURE_TEAM.name, archived: false }, viewer: { id: FIXTURE_VIEWER.id, isAdmin: true }, calendar: "ucsf", routing: null, communities: [{ id: "c-1", slug: "immunox", label: "ImmunoX" }], today: FIXTURE_TODAY, classicAvailable: true, isDefault: false, ...over });

beforeEach(() => {
  world.tables = { profiles: [{ full_name: "  Fixtures strategist ", last_home_visit_at: "2026-12-18T02:00:00Z" }] };
  world.failing = {};
  world.reads = [];
  world.catalog = catalog as never;
  world.people = FIXTURE_PEOPLE.map((p) => ({ id: p.id, fullName: p.name, firstName: "", lastName: "" }));
  world.members = null;
  world.recipients = new Map();
  world.board = { rows: [], replyWindowDays: 7 };
  world.boardFails = false;
  world.matching = { engine: "fit-v3", showLeads: false, matching: "ready", queue: queueOf([queuePair("memory", "maya", "moderate"), queuePair("therapy", "ines", "strong")], [["memory", "maya", "confirmed"]]) };
  world.overnight = { line: [], feedStale: null, also: [], since: "Since Dec 18", matchedIds: [id("therapy")] };
  world.overnightAsks = [];
  world.fitAsks = [];
  world.fit = { [id("memory")]: { matches: [{ investigatorId: person("maya").id, verdicts: { eligibility: { text: " Society membership is not on file. ", tone: "warn" } } }, { investigatorId: person("theo").id, verdicts: { eligibility: { text: "Eligible", tone: "ok" } } }, { investigatorId: person("sana").id, verdicts: null }] } };
});

describe("the live read", () => {
  it("asks Discover's overnight read about the queue's notices, with the viewer's own last visit and role", async () => {
    await loadTodayFacts(context(), null);
    expect(world.overnightAsks).toHaveLength(1);
    expect(world.overnightAsks[0]).toMatchObject({ teamId: FIXTURE_TEAM.id, teamName: FIXTURE_TEAM.name, userId: FIXTURE_VIEWER.id, role: "admin", lastVisitAt: "2026-12-18T02:00:00Z", today: FIXTURE_TODAY });
    expect(Array.from(world.overnightAsks[0]!.queued as Set<string>).sort()).toEqual([id("memory"), id("therapy")].sort());
  });

  it("marks what arrived in the window as new, and names the window", async () => {
    const facts = await loadTodayFacts(context(), null);
    expect(facts.since).toBe("Since Dec 18");
    expect(facts.notices.get(id("therapy"))!.fresh).toBe(true);
    expect(facts.notices.get(id("memory"))!.fresh).toBe(false);
    expect(facts.viewer).toEqual({ id: FIXTURE_VIEWER.id, name: "Fixtures strategist" });
  });

  it("reads eligibility only for a notice with someone shortlisted, through the notice page's own reader", async () => {
    const facts = await loadTodayFacts(context(), null);
    expect(world.fitAsks).toEqual([{ opportunityId: id("memory"), statusBucket: noticeOf(id("memory"))!.bucket, fitEngine: "fit-v3", limit: 500, exploratoryCap: expect.any(Number), audience: "strategist", mode: "verdicts" }]);
    expect(facts.pairs.find((p) => p.investigatorId === person("maya").id)!.eligibility).toEqual({ text: "Society membership is not on file.", settled: false });
    expect(buildToday(facts).rows.map((r) => r.kind)).toContain("fact");
  });

  it("reads no eligibility at all when nobody is shortlisted", async () => {
    world.matching = { engine: "fit-v3", showLeads: false, matching: "ready", queue: queueOf([queuePair("therapy", "ines", "strong")]) };
    await loadTodayFacts(context(), null);
    expect(world.fitAsks).toEqual([]);
  });

  it("raises no row from a notice's own words for a live team, and reads no notice text", async () => {
    expect(DETECTED_LIMITS_LIVE).toBe(false);
    const facts = await loadTodayFacts(context(), null);
    expect(Array.from(facts.notices.values()).every((n) => n.finding === null)).toBe(true);
    expect(world.reads).not.toContain("funding_opportunities");
  });

  it("reads the published campus records and the team's own checks", async () => {
    world.tables.limited_submission_overlays = [{ opportunity_id: id("therapy"), internal_due: "2027-02-01T00:00:00Z", cap: 2, infoready_url: "https://example.test/list" }];
    world.tables.limited_submission_checks = [{ opportunity_id: id("memory"), state: "asked", reported_due: null, note: null, updated_by: FIXTURE_VIEWER.id, updated_at: "2026-12-20T17:00:00Z" }, { opportunity_id: id("therapy"), state: "nonsense", updated_at: "2026-12-20T17:00:00Z" }];
    const facts = await loadTodayFacts(context(), null);
    expect(facts.notices.get(id("therapy"))).toMatchObject({ overlay: { internalDue: "2027-02-01", cap: 2, listUrl: "https://example.test/list" }, check: null });
    expect(facts.notices.get(id("memory"))!.check).toMatchObject({ state: "asked", updatedAt: "2026-12-20T17:00:00Z" });
  });

  it("shows the campus process as not asked on a database without the checks table", async () => {
    world.failing.limited_submission_checks = 'relation "limited_submission_checks" does not exist';
    const facts = await loadTodayFacts(context(), null);
    expect(Array.from(facts.notices.values()).every((n) => n.check === null)).toBe(true);
  });

  it("says matching is not set up under the legacy engine, and asks for nothing that depends on it", async () => {
    world.matching = { engine: "legacy", showLeads: false, matching: "not_set_up", queue: null };
    const facts = await loadTodayFacts(context(), null);
    expect(facts.matching).toBe("not_set_up");
    expect(facts.pairs).toEqual([]);
    expect(facts.since).toBeNull();
    expect(world.overnightAsks).toEqual([]);
    expect(world.fitAsks).toEqual([]);
  });

  it("still lists the dates and the new notices when the Outreach board cannot be read", async () => {
    world.boardFails = true;
    const facts = await loadTodayFacts(context(), null);
    expect(facts.board).toBe(false);
    expect(facts.pairs.length).toBeGreaterThan(0);
  });

  it("lists only the chosen community's people, and names it", async () => {
    world.members = new Set([person("ines").id]);
    const facts = await loadTodayFacts(context(), "immunox");
    expect(facts.community).toEqual({ label: "ImmunoX", slug: "immunox" });
    expect(facts.pairs.map((p) => p.name)).toEqual(["Inés Duarte"]);
  });
});

describe("fixtures mode", () => {
  it("builds the invented day and reads nothing", async () => {
    const page = await loadToday(context({ fixtures: true }), null);
    expect(page.dateLine).toBe("Monday, December 21 · All communities");
    expect(page.rows.length).toBeGreaterThan(0);
    expect(world.reads).toEqual([]);
    expect(world.overnightAsks).toEqual([]);
  });

  it("can show the strip with none, one or many dates, and a live team cannot", async () => {
    expect((await loadToday(context({ fixtures: true }), null, { stripDates: 0 })).dates).toEqual([]);
    expect((await loadToday(context({ fixtures: true }), null, { stripDates: 1 })).dates).toHaveLength(1);
    expect((await loadToday(context({ fixtures: true }), null, { stripDates: 25 })).dates).toHaveLength(25);
    const live = await loadToday(context(), null, { stripDates: 25 });
    expect(live.dates.length).toBeLessThan(25);
  });
});

describe("the settled lines", () => {
  it("reads the viewer's own lines, and keeps the last thirty days of them", async () => {
    world.tables.orbit_today_settled = [
      { id: "s-1", row_id: "write:rec-1", opportunity_id: id("memory"), notice_title: "Tissue-resident T cell memory", line: "Message sent to Maya. Now waiting on them.", undo: null, settled_at: "2026-12-19T18:00:00Z" },
      { id: "s-2", row_id: `whom:${id("repair")}`, opportunity_id: id("repair"), notice_title: "Islet repair after autoimmune injury", line: "Set aside Islet repair after autoimmune injury for the team.", undo: { do: "set_aside", opportunityId: id("repair"), people: [person("eli").id] }, settled_at: "2026-12-21T16:00:00Z" },
      { id: "s-3", row_id: "x", opportunity_id: null, notice_title: null, line: "An old line.", undo: { do: "something else" }, settled_at: "2026-11-01T16:00:00Z" },
    ];
    const page = await loadToday(context(), null);
    expect(world.reads).toContain("orbit_today_settled");
    expect(page.settled.map((l) => [l.id, l.when, l.undo?.do ?? null])).toEqual([["s-2", "Today", "set_aside"], ["s-1", "Dec 19", null]]);
    expect(page.settled[0]!.notice).toEqual({ title: "Islet repair after autoimmune injury", href: `/orbit/opportunities/${id("repair")}` });
  });

  it("is empty, and nothing else fails, on a database without the table", async () => {
    world.failing.orbit_today_settled = "Could not find the table 'public.orbit_today_settled' in the schema cache";
    const page = await loadToday(context(), null);
    expect(page.settled).toEqual([]);
    expect(page.rows.length).toBeGreaterThan(0);
  });
});
