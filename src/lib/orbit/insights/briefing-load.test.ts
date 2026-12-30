/**
 * What the Briefing is given for a live team: through a stand-in database
 * that can only read and writes down what it was asked. The review queue,
 * the directory and the catalog are stood in for. Everyone here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const world = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  failing: new Set<string>(),
  reads: [] as Array<{ table: string; columns: string; by: string }>,
  service: true,
  directory: null as unknown,
  queue: null as unknown,
  engine: "fit-v3",
  matching: "ready",
  source: "atlas",
  catalogFails: false,
  absent: false,
  board: { rows: [] } as unknown,
  awards: null as unknown,
  together: null as unknown,
}));

function fakeDb(by: string) {
  return {
    from(table: string) {
      let rows = [...(world.tables[table] ?? [])];
      const q: Row = {
        select: (columns: string) => (world.reads.push({ table, columns, by }), q),
        eq: (c: string, v: unknown) => ((rows = rows.filter((r) => !(c in r) || r[c] === v)), q),
        in: (c: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[c]))), q),
        gte: (c: string, v: string) => ((rows = rows.filter((r) => String(r[c]) >= v)), q),
        lt: (c: string, v: string) => ((rows = rows.filter((r) => String(r[c]) < v)), q),
        neq: (c: string, v: unknown) => ((rows = rows.filter((r) => JSON.stringify(r[c]) !== v)), q),
        is: () => q,
        not: (c: string) => ((rows = rows.filter((r) => r[c] != null)), q),
        order: () => q,
        limit: () => q,
        range: (a: number, b: number) => ((rows = rows.slice(a, b + 1)), q),
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(world.absent && table.startsWith("orbit_insights") ? { data: null, error: { message: `Could not find the table 'public.${table}' in the schema cache` } } : world.failing.has(table) ? { data: null, error: { message: "statement timeout" } } : { data: rows, error: null }).then(ok, no),
      };
      for (const w of ["insert", "update", "upsert", "delete"]) q[w] = () => { throw new Error(`a loader tried to ${w} ${table}`); };
      return q;
    },
    rpc: () => { throw new Error("a loader called a function"); },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("react", async (orig) => ({ ...(await orig<Row>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => fakeDb("request") }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => (world.service ? fakeDb("service") : null) }));
vi.mock("@/lib/fit/evidence-source", () => ({ loadFitEvidenceSource: async () => world.source }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", async () => {
  const { fixtureCatalogIndex } = await import("@/lib/orbit/fixtures/opportunities");
  return { getCatalogIndex: async () => { if (world.catalogFails) throw new Error("catalog"); return fixtureCatalogIndex(); } };
});
vi.mock("@/lib/orbit/people/research-load", () => ({ loadRunningAwards: async () => { if (world.awards === "throws") throw new Error("atlas"); return world.awards; } }));
vi.mock("@/lib/orbit/connections/load", () => ({ loadTogether: async () => { if (world.together === "throws") throw new Error("atlas"); return world.together; } }));
vi.mock("@/lib/investigators/cached-directory", () => ({ DIRECTORY_TAG: "d", getDirectory: async () => { if (!world.directory) throw new Error("directory"); return world.directory; } }));
vi.mock("@/lib/orbit/opportunities/load", async (orig) => ({
  ...(await orig<typeof import("@/lib/orbit/opportunities/load")>()),
  loadMatching: async () => (await new Promise((done) => setTimeout(done, 5)), world.reads.push({ table: "matching", columns: "", by: "request" }), { engine: world.engine, showLeads: true, queue: world.queue, matching: world.matching }),
  loadOpportunities: async () => ({ result: { rows: [], forecasts: [{ id: "f1", watched: true }] } }),
}));

vi.mock("@/lib/home/cached", async (orig) => ({ ...(await orig<Row>()), getMatchBoard: async () => { if (!world.board) throw new Error("board"); return world.board; } }));

import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_COMMUNITIES, FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TEAM, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { buildUnasked } from "@/lib/orbit/insights/briefing";
import { coverageOf, loadBriefingFacts } from "@/lib/orbit/insights/briefing-load";
import { loadSentSince } from "@/lib/orbit/landscape/load";
import { loadRecipients, rangeFrom, readMembers } from "@/lib/orbit/opportunities/load";
import { readChecks, readOverlays } from "@/lib/orbit/today-load";
import { standsLine } from "@/lib/orbit/opportunities/model";
import { matchKey } from "@/lib/review/decisions";

const notice = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!.id;
const live: OrbitContext = { fixtures: false, team: { id: FIXTURE_TEAM.id, name: "A team", archived: false }, viewer: { id: "user-1", isAdmin: true }, calendar: "ucsf", routing: null, communities: FIXTURE_COMMUNITIES.map((c) => ({ ...c })), today: FIXTURE_TODAY, classicAvailable: true, isDefault: false };
const IMMUNOX = FIXTURE_COMMUNITIES[0]!;
const pair = (n: string, p: string, tier = "strong") => ({ opportunityId: notice(n), investigatorId: person(p), tier, score: 1 });
const queueOf = (pairs: unknown[], over: Row = {}, decisions = new Map<string, unknown>()) => ({ available: true, pairs: { pairs, ...over }, decisions, doNotContact: new Set() });

beforeEach(() => {
  Object.assign(world, { failing: new Set(), reads: [], service: true, engine: "fit-v3", matching: "ready", source: "atlas", catalogFails: false, absent: false });
  world.directory = { people: FIXTURE_PEOPLE.map((p) => ({ id: p.id, fullName: p.name, departmentLine: p.role })) };
  world.queue = queueOf([pair("tolerance", "maya"), pair("tolerance", "theo"), pair("early", "sana"), pair("early", "omar"), pair("spatial", "eli", "exploratory")]);
  world.tables = {
    community_members: FIXTURE_COMMUNITIES.flatMap((c) => FIXTURE_PEOPLE.filter((p) => p.communities.includes(c.slug)).map((p, i) => ({ community_id: c.id, investigator_id: p.id, added_at: `2026-10-0${i + 5}T08:00:00Z` }))),
    investigators: [{ id: person("omar"), do_not_contact_at: "2026-01-01" }, { id: person("maya"), do_not_contact_at: null }],
    outreach_items: [{ id: "item-1", team_id: FIXTURE_TEAM.id, opportunity_id: notice("early") }],
    outreach_recipients: [{ item_id: "item-1", investigator_id: person("sana"), status: "contacted" }],
    outreach_message_recipients: [{ investigator_id: person("sana"), sent_at: "2026-12-01T10:00:00Z", status: "sent", outreach_messages: { item_id: "item-1" } }, { investigator_id: person("eli"), sent_at: "2025-06-01T10:00:00Z", status: "sent", outreach_messages: { item_id: "item-1" } }],
    fit_v3_coverage: [{ id: notice("pilot"), coverage: "Pending", availability: "open", assessed: 0 }, { id: notice("early"), coverage: "Assessed", availability: "open", assessed: 7 }],
    fit_atlas_records: [{ investigator_id: person("maya"), records: { P1: "x" } }, { investigator_id: person("theo"), records: {} }],
  };
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

const without = async (table: string) => {
  world.failing.add(table);
  return loadBriefingFacts(live, null);
};

describe("a live team", () => {
  it("joins what the other screens read", async () => {
    const f = await loadBriefingFacts(live, null);
    expect(f.people!.map((p) => p.name)).not.toContain("Omar Bell");
    expect(f.people).toHaveLength(FIXTURE_PEOPLE.length - 1);
    expect(f.communities.map((c) => [c.slug, c.since])).toEqual([["immunox", "2026-10-05"], ["diabetes-center", "2026-10-05"]]);
    expect(f.messages!.written).toEqual(new Set([person("sana"), person("eli")]));
    // The old message is on record. It is not an ask of the last twelve months.
    expect(f.messages!.sends).toEqual([{ personId: person("sana"), itemId: "item-1", noticeId: notice("early"), day: "2026-12-01" }]);
    expect(f.coverage).toEqual({ assessments: 7, waiting: new Set([notice("pilot")]) });
    expect(f.withRecord).toEqual(new Set([person("maya")]));
    expect(f.pairs.find((p) => p.personId === person("sana"))!.state).toBe("asked");
  });

  it("asks for what only Insights reads in bulk once the reads every page shares are done, whether or not they worked", async () => {
    world.directory = null;
    expect((await loadBriefingFacts(live, null)).coverage).not.toBeNull();
    const at = (table: string) => world.reads.findIndex((r) => r.table === table);
    expect(at("matching")).toBeGreaterThan(-1);
    expect(at("fit_v3_coverage")).toBeGreaterThan(at("matching"));
  });

  it("never carries a possible lead, even for a viewer who turned them on", async () => {
    expect((await loadBriefingFacts(live, null)).pairs.map((p) => p.tier)).not.toContain("exploratory");
  });

  it("asks for ids and days, never an address, a subject or a body", async () => {
    await loadBriefingFacts(live, null);
    const asked = world.reads.filter((r) => r.table.startsWith("outreach_")).map((r) => r.columns).join(" ");
    expect(asked).not.toMatch(/email|to_name|subject|body|personal_line|\*/);
  });

  it("narrows people, pairs and communities to the one chosen", async () => {
    const f = await loadBriefingFacts(live, IMMUNOX.slug);
    expect(f.people!.map((p) => p.name).sort()).toEqual(["Inés Duarte", "Maya Chen", "Sana Ellis"]);
    expect(f.communities.map((c) => c.slug)).toEqual([IMMUNOX.slug]);
    expect(f.pairs.every((p) => f.communities[0]!.members!.has(p.personId))).toBe(true);
  });

  it("is about a person's own communities together when none is chosen", async () => {
    const f = await loadBriefingFacts({ ...live, communities: [IMMUNOX, { id: "other", slug: "other", label: "Other" }], ownCommunities: true }, null);
    expect(f.community).toEqual({ label: "your communities", slug: "" });
    expect(f.people!.map((p) => p.name).sort()).toEqual(["Inés Duarte", "Maya Chen", "Sana Ellis"]);
  });
});

describe("one record of a decision", () => {
  it("counts a shortlisted pair out here as Funding does, and back in once it is undone", async () => {
    const pairs = [pair("tolerance", "maya"), pair("tolerance", "theo"), pair("early", "theo"), pair("early", "eli")];
    const at = async (decisions: Map<string, unknown>) => {
      world.queue = queueOf(pairs, {}, decisions);
      const f = await loadBriefingFacts(live, null);
      const funding = rangeFrom(world.queue as never, new Map(), { today: live.today, includeLeads: false, members: null });
      return [buildUnasked(f, { funder: null, months: 6 })?.figure.value, f.stands.get(matchKey(notice("tolerance"), person("maya"))), standsLine(funding.pairs.get(notice("tolerance"))!)];
    };
    expect(await at(new Map())).toEqual(["4", "new", "Nobody asked"]);
    expect(await at(new Map([[matchKey(notice("tolerance"), person("maya")), { status: "confirmed", reason: null, resurfaceOn: null }]]))).toEqual(["3", "shortlisted", "1 shortlisted"]);
    expect(await at(new Map())).toEqual(["4", "new", "Nobody asked"]);
  });
});

describe("what the team set aside", () => {
  const row = (id: string, over: Row = {}) => ({ id, team_id: FIXTURE_TEAM.id, user_id: "user-2", finding_key: "unasked:all", subject_kind: null, subject_id: null, reason: "in_hand", note: null, signature: ";;x", created_at: "2026-12-13T05:00:00Z", undone_at: null, ...over });
  it("reads the team's answers with who and the Pacific day, and this person's last visit before today", async () => {
    world.tables.orbit_insights_set_aside = [row("a"), row("b", { user_id: "user-1", undone_at: "2026-12-14T00:00:00Z" }), row("c", { team_id: "another" })];
    world.tables.profiles = [{ id: "user-2", full_name: "Fixtures teammate" }];
    world.tables.orbit_insights_seen = [{ team_id: FIXTURE_TEAM.id, user_id: "user-1", scope: "all", seen_on: live.today, findings: { today: "1.a" } }, { team_id: FIXTURE_TEAM.id, user_id: "user-1", scope: "all", seen_on: "2026-12-18", findings: { "unasked:all": "3.a" } }];
    const { settle } = await loadBriefingFacts(live, null);
    expect(settle).toMatchObject({ state: "ready", seen: { day: "2026-12-18", findings: { "unasked:all": "3.a" } } });
    expect(settle.state === "ready" && settle.asides.map((a) => [a.id, a.by, a.mine, a.day, a.undone])).toEqual([["a", "Fixtures teammate", false, "2026-12-12", false], ["b", null, true, "2026-12-12", true]]);
  });
  it("tells a database without the tables from a read that failed", async () => {
    expect((await without("orbit_insights_set_aside")).settle).toEqual({ state: "unread" });
    world.failing.clear();
    world.absent = true;
    const f = await loadBriefingFacts(live, null);
    expect([f.settle, f.people !== null]).toEqual([{ state: "missing" }, true]);
  });
});

describe("a read that failed is not known, and never empty", () => {
  it("messages", async () => expect((await without("outreach_message_recipients")).messages).toBeNull());
  it("where people stand, and with it who has a message", async () => {
    for (const table of ["outreach_recipients", "outreach_items"]) {
      world.failing.clear();
      expect(await without(table)).toMatchObject({ standingRead: false, messages: null });
    }
  });
  it("the people marked do not contact: nobody is listed, since one of them could be", async () => expect((await without("investigators")).people).toBeNull());
  it("internal deadlines", async () => expect((await without("limited_submission_overlays")).internal).toBeNull());
  it("coverage and records", async () => {
    expect((await without("fit_v3_coverage")).coverage).toBeNull();
    expect((await without("fit_atlas_records")).withRecord).toBeNull();
  });
  it("a community's members", async () => {
    world.failing.add("community_members");
    expect((await loadBriefingFacts(live, null)).communities.every((c) => c.members === null)).toBe(true);
    expect((await loadBriefingFacts(live, IMMUNOX.slug)).people).toBeNull();
  });
  it("the catalog, the directory, and a site with no service client", async () => {
    Object.assign(world, { catalogFails: true, directory: null, service: false });
    expect(await loadBriefingFacts(live, null)).toMatchObject({ notices: null, people: null, coverage: null, withRecord: null });
  });
  it("records, when grading does not read the Atlas copy", async () => {
    world.source = "prospera";
    expect((await loadBriefingFacts(live, null)).withRecord).toBeNull();
  });
  it("says when the queue was cut short", async () => {
    expect((await loadBriefingFacts(live, null)).cutShort).toBe(false);
    world.queue = queueOf([], { cutShort: true });
    expect((await loadBriefingFacts(live, null)).cutShort).toBe(true);
  });
});

describe("what Ahead needs", () => {
  const board = (key: string, who: string, over: Row = {}) => ({ opportunityId: notice(key), investigatorId: person(who), view: { state: "ready", group: "progress" }, name: "x", thread: [], ...over });
  beforeEach(() => {
    world.board = { rows: [] };
  });
  it("where outreach on each notice stands, by the board and the people in range", async () => {
    const f = await loadBriefingFacts(live, null);
    expect(f.motion!.get(notice("early"))).toMatchObject({ stage: "asked", queued: false });
    expect(f.motion!.get(notice("tolerance"))).toEqual({ stage: "none", standing: "2 in range · nobody asked", queued: false });
    world.board = { rows: [board("tolerance", "eli")] };
    expect((await loadBriefingFacts(live, null)).motion!.get(notice("tolerance"))!.queued).toBe(true);
    // Eli is in the other community, so a chosen one does not hear of it.
    expect((await loadBriefingFacts(live, IMMUNOX.slug)).motion!.get(notice("tolerance"))!.queued).toBe(false);
  });
  it("is not known when the board or the recipients cannot be read", async () => {
    world.board = null;
    expect((await loadBriefingFacts(live, null)).motion).toBeNull();
    world.board = { rows: [] };
    expect((await without("outreach_recipients")).motion).toBeNull();
  });
  it("works to the date this team recorded where no campus date is published", async () => {
    world.tables.limited_submission_checks = [{ team_id: FIXTURE_TEAM.id, opportunity_id: notice("tolerance"), state: "known", reported_due: "2027-01-20", note: null, updated_at: "2026-12-10T00:00:00Z", updated_by: null }];
    expect((await loadBriefingFacts(live, null)).internal!.get(notice("tolerance"))).toBe("2027-01-20");
    expect((await without("limited_submission_checks")).internal).toBeNull();
  });
});

describe("when awards end", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("comes from the People pages' own reader, and only where they read Atlas", async () => {
    world.awards = new Map([[person("maya"), []]]);
    expect((await loadBriefingFacts(live, null)).awards).toBe("off");
    vi.stubEnv("ORBIT_PEOPLE_ATLAS", "1");
    expect((await loadBriefingFacts(live, null)).awards).toEqual(new Map([[person("maya"), []]]));
    for (const failed of [null, "throws"]) {
      world.awards = failed;
      expect((await loadBriefingFacts(live, null)).awards).toBeNull();
    }
  });
});

describe("papers together", () => {
  it("comes from the Connections maps' own reader, and is not known when that fails", async () => {
    const known = { held: new Set([person("maya")]), joins: new Map() };
    for (const [answer, read] of [["off", "off"], [known, known], [null, null], ["throws", null]] as const) {
      world.together = answer;
      expect((await loadBriefingFacts(live, null)).together).toEqual(read);
    }
  });
});

describe("the coverage view", () => {
  it("counts a notice as waiting only before its first assessment", () => {
    const row = (id: string, coverage: string, assessed: number, availability = "open") => ({ id, coverage: coverage as never, assessed, availability });
    expect(coverageOf([row("a", "Pending", 0), row("b", "Pending", 3), row("c", "Browser review", 0), row("d", "Missing evidence", 0), row("e", "Check dates", 0, "review"), row("f", "Assessed", 9), row("g", "Duplicate", 0), row("h", "Follow-up", 2), row("i", "Excluded", 5, "closed")])).toEqual({ assessments: 14, waiting: ["a", "c", "d", "e"] });
  });
});

describe("the shared readers", () => {
  const db = () => fakeDb("test") as never;
  it("tell none from not read, and leave what other screens are given as it was", async () => {
    expect(await readOverlays(db())).toEqual(new Map());
    expect(await readMembers(db(), "nobody")).toEqual({ ids: new Set(), since: null });
    expect(await loadSentSince(db(), "team", "2027-01-01")).toEqual([]);
    for (const t of ["limited_submission_overlays", "community_members", "outreach_message_recipients", "outreach_items"]) world.failing.add(t);
    expect([await readOverlays(db()), await readMembers(db(), "nobody"), await loadSentSince(db(), "team", "2026-01-01")]).toEqual([null, null, null]);
    world.failing.add("limited_submission_checks");
    expect(await readChecks(db(), "team")).toBeNull();
    expect(await loadRecipients(db(), "team")).toEqual(new Map());
  });
});
