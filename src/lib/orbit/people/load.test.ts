/**
 * What People and a person's page are given: in fixtures mode (no database
 * at all), and from live records through a stand-in database that writes
 * down every read and can only read.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Read = { table: string; columns: string; filters: Array<[op: string, column: string, value: unknown]> };

const world = vi.hoisted(() => ({
  /** Rows by table. */
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  /** A table whose read fails, with the message it fails with. */
  failing: {} as Record<string, string>,
  reads: [] as Read[],
  engine: "fit-v3" as string,
  showLeads: false,
  queue: null as unknown,
  directory: null as unknown,
  board: null as unknown,
  surface: null as unknown,
  surfaceAsks: [] as unknown[],
  overlays: new Map<string, unknown>(),
  checks: new Map<string, unknown>(),
}));

/** A stand-in for the request's Supabase client. `eq`, `neq` and `in` filter on columns the rows hold. It can only read. */
function fakeDb() {
  return {
    from(table: string) {
      let rows = [...(world.tables[table] ?? [])];
      let span: [number, number] | null = null;
      let counting = false;
      const read: Read = { table, columns: "", filters: [] };
      const result = () => {
        const failed = world.failing[table];
        if (failed) return { data: null, count: null, error: { message: failed } };
        if (counting) return { data: null, count: rows.length, error: null };
        return { data: span ? rows.slice(span[0], span[1] + 1) : rows, error: null };
      };
      const q: Record<string, unknown> = {
        select(columns: string, opts?: { head?: boolean }) {
          read.columns = columns;
          counting = Boolean(opts?.head);
          world.reads.push(read);
          return q;
        },
        eq(column: string, value: unknown) {
          read.filters.push(["eq", column, value]);
          rows = rows.filter((r) => !(column in r) || r[column] === value);
          return q;
        },
        neq(column: string, value: unknown) {
          read.filters.push(["neq", column, value]);
          rows = rows.filter((r) => r[column] !== value);
          return q;
        },
        in(column: string, values: unknown[]) {
          read.filters.push(["in", column, values]);
          rows = rows.filter((r) => values.includes(r[column]));
          return q;
        },
        is(column: string, value: unknown) {
          read.filters.push(["is", column, value]);
          rows = rows.filter((r) => !(column in r) || r[column] === value);
          return q;
        },
        order: () => q,
        limit: () => q,
        range(from: number, to: number) {
          span = [from, to];
          return q;
        },
        maybeSingle: async () => {
          const r = result();
          return { data: r.error ? null : ((r.data as unknown[] | null)?.[0] ?? null), error: r.error };
        },
        then(resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) {
          return Promise.resolve(result()).then(resolve, reject);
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
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => null }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", async () => {
  const { fixtureCatalogIndex } = await import("@/lib/orbit/fixtures/opportunities");
  return { getCatalogIndex: async () => fixtureCatalogIndex() };
});
vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => world.engine, resultTable: () => "fit_results" }));
vi.mock("@/lib/review/cached-queue", () => ({
  getReviewQueue: async () => {
    if (world.queue instanceof Error) throw world.queue;
    return world.queue;
  },
}));
vi.mock("@/lib/review/queries", () => ({ loadShowExploratory: async () => world.showLeads, loadReviewQueue: async () => world.queue }));
vi.mock("@/lib/investigators/cached-directory", () => ({
  DIRECTORY_TAG: "directory",
  getDirectory: async () => {
    if (world.directory instanceof Error) throw world.directory;
    return world.directory;
  },
}));
vi.mock("@/lib/investigators/directory", () => ({ loadDirectory: async () => world.directory }));
vi.mock("@/lib/home/cached", () => ({
  getMatchBoard: async () => {
    if (world.board instanceof Error) throw world.board;
    return world.board;
  },
}));
vi.mock("@/lib/outreach/match-queries", () => ({ loadMatchBoard: async () => world.board }));
vi.mock("@/lib/fit/investigator-fits", () => ({
  loadInvestigatorFitSurface: async (_db: unknown, id: string, opts: unknown) => {
    world.surfaceAsks.push({ id, opts });
    if (world.surface instanceof Error) throw world.surface;
    return world.surface;
  },
}));
vi.mock("@/lib/orbit/today-load", () => ({ loadOverlays: async () => world.overlays, loadChecks: async () => world.checks }));

import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_COMMUNITIES, FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TEAM, FIXTURE_TODAY, FIXTURE_VIEWER } from "@/lib/orbit/fixtures/data";
import { fitFacts, historyOf, internalDueOf, lastFundedYear, listPersonOf, loadPeople, loadPerson, pairsByPerson, ringSourceOf, roleOf } from "@/lib/orbit/people/load";
import type { RecipientRecord } from "@/lib/orbit/state";
import { matchKey } from "@/lib/review/decisions";

const notice = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!.id;
const pair = (noticeKey: string, personKey: string, tier: string) => ({ opportunityId: notice(noticeKey), investigatorId: person(personKey), tier, score: 0.5 });
const queueOf = (pairs: Array<ReturnType<typeof pair>>, decisions: Array<[string, unknown]> = [], available = true) => ({ available, decisionsAvailable: true, pairs: { pairs }, decisions: new Map(decisions) });
const recipient = (over: Partial<RecipientRecord> = {}): RecipientRecord => ({ status: "selected", removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null, ...over });

const fixtures: OrbitContext = { fixtures: true, team: { id: FIXTURE_TEAM.id, name: FIXTURE_TEAM.name, archived: false }, viewer: { id: FIXTURE_VIEWER.id, isAdmin: false }, calendar: "ucsf", routing: null, communities: FIXTURE_COMMUNITIES.map((c) => ({ ...c })), today: FIXTURE_TODAY, classicAvailable: false, isDefault: false };
const live: OrbitContext = { ...fixtures, fixtures: false, team: { id: "team-1", name: "A team", archived: false }, viewer: { id: "user-1", isAdmin: true }, classicAvailable: true };

const MAYA = person("maya");
const ELI = person("eli");
const heading = (name: string, major = true) => ({ ui: "D000000", name, major, qualifiers: [] });
/** Ten verified, indexed papers for one person, and whatever else a test adds. */
const papers = (investigatorId: string, n = 10) =>
  Array.from({ length: n }, (_, i) => ({ investigator_id: investigatorId, pmid: `pm-${i}`, publication_date: `${2015 + (i % 8)}-03-01`, author_position: i % 3 ? "middle" : "last", identity_status: "verified", mesh: [heading(i % 2 ? "Autoimmunity" : "Insulin-Secreting Cells"), heading("Humans")] }));

const directoryPerson = (key: string, over: Record<string, unknown> = {}) => {
  const p = FIXTURE_PEOPLE.find((x) => x.key === key)!;
  return { id: p.id, fullName: p.name, departmentLine: "Professor of Medicine", tags: ["islet biology"], grants: [{ fiscal_year: 2025, identity_status: "verified" }], ...over };
};

beforeEach(() => {
  world.tables = {};
  world.failing = {};
  world.reads = [];
  world.engine = "fit-v3";
  world.showLeads = false;
  world.queue = queueOf([]);
  world.directory = { people: [], communities: [] };
  world.board = { rows: [], replyWindowDays: 7 };
  world.surface = { recommended: [], exploratory: [], ruledOut: [] };
  world.surfaceAsks = [];
  world.overlays = new Map();
  world.checks = new Map();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("where each person stands, from the queue and the recipient rows", () => {
  const opts = { today: FIXTURE_TODAY, includeLeads: false };

  it("is empty with nothing on record", () => {
    expect(pairsByPerson(null, new Map(), opts).size).toBe(0);
  });

  it("lists everyone in range under their own id, with the state each match is in", () => {
    const queue = queueOf([pair("tolerance", "maya", "strong"), pair("repair", "maya", "moderate"), pair("tolerance", "eli", "moderate")]);
    const recipients = new Map([[matchKey(notice("tolerance"), MAYA), recipient({ status: "contacted" })]]);
    const by = pairsByPerson(queue as never, recipients, opts);
    expect(by.get(MAYA)).toEqual([{ opportunityId: notice("tolerance"), tier: "strong", state: "asked" }, { opportunityId: notice("repair"), tier: "moderate", state: "new" }]);
    expect(by.get(ELI)).toEqual([{ opportunityId: notice("tolerance"), tier: "moderate", state: "new" }]);
  });

  it("leaves out a match the assessment ruled out", () => {
    expect(pairsByPerson(queueOf([pair("tolerance", "maya", "poor")]) as never, new Map(), opts).size).toBe(0);
  });

  it("adds someone the office put on a notice without their being in range, with no tier", () => {
    const recipients = new Map([[matchKey(notice("rural"), MAYA), recipient({ status: "contacted" })]]);
    expect(pairsByPerson(queueOf([]) as never, recipients, opts).get(MAYA)).toEqual([{ opportunityId: notice("rural"), tier: null, state: "asked" }]);
  });

  it("does not list a match twice when it is both in range and on a notice", () => {
    const recipients = new Map([[matchKey(notice("tolerance"), MAYA), recipient({ status: "contacted" })]]);
    expect(pairsByPerson(queueOf([pair("tolerance", "maya", "strong")]) as never, recipients, opts).get(MAYA)).toHaveLength(1);
  });
});

describe("the small readers", () => {
  it("finds the latest funded year, leaving out an award the person said is not theirs", () => {
    expect(lastFundedYear([])).toBeNull();
    expect(lastFundedYear([{ fiscal_year: 2021 }, { fiscal_year: 2026, identity_status: "rejected" }, { fiscal_year: 2024, identity_status: "verified" }, { fiscal_year: null }])).toBe(2024);
  });

  it("reads a directory person as the list shows them", () => {
    expect(listPersonOf(directoryPerson("maya") as never)).toEqual({ id: MAYA, name: "Maya Chen", role: "Professor of Medicine", works: ["islet biology"], lastFundedYear: 2025 });
  });

  it("reads a publication row as the ring needs it", () => {
    expect(ringSourceOf({ pmid: "1", publication_date: "2019-05-02", author_position: "last", identity_status: "verified", mesh: [heading("Autoimmunity"), heading("Humans", false), { nope: true }, null, "text"] })).toEqual({
      pmid: "1",
      year: 2019,
      position: "last",
      headings: [{ name: "Autoimmunity", major: true }, { name: "Humans", major: false }],
      verified: true,
    });
  });

  it("does not call a row verified unless it says so, and reads a missing date or headings as missing", () => {
    for (const status of ["unverified", "rejected", null, undefined]) expect(ringSourceOf({ pmid: "1", publication_date: "2019-05-02", identity_status: status }).verified).toBe(false);
    expect(ringSourceOf({ pmid: null, publication_date: null, mesh: null, identity_status: "verified" })).toEqual({ pmid: "", year: null, position: null, headings: [], verified: true });
    expect(ringSourceOf({ pmid: "2", publication_date: "not a date", mesh: "[]", identity_status: "verified" }).year).toBeNull();
  });

  it("writes the line under a name from rank, department and division", () => {
    expect(roleOf({ rank: "Associate Professor", home_department: "Medicine", division: "Endocrinology" })).toBe("Associate Professor · Medicine · Endocrinology");
    expect(roleOf({ rank: null, home_department: "Medicine" })).toBe("Medicine · Appointment not on file");
    // A stored code is not a rank a person would recognise.
    expect(roleOf({ rank: "hs_clin", home_department: "Medicine" })).toBe("Medicine · Appointment not on file");
    expect(roleOf({})).toBeNull();
  });

  it("takes the published internal deadline first, then the one the team recorded", () => {
    expect(internalDueOf({ internalDue: "2027-01-05" } as never, { state: "known", reportedDue: "2027-01-09" } as never)).toBe("2027-01-05");
    expect(internalDueOf(null, { state: "known", reportedDue: "2027-01-09" } as never)).toBe("2027-01-09");
    expect(internalDueOf(null, { state: "asked", reportedDue: null } as never)).toBeNull();
    expect(internalDueOf(undefined, undefined)).toBeNull();
  });

  it("takes each notice's reason from the assessment, and says when it could not be assessed", () => {
    const facts = fitFacts([
      { opportunityId: "a", why: "A stored line.", verdicts: { reason: " The assessment's reason. ", label: "strong" } as never },
      { opportunityId: "b", why: " A stored line. ", verdicts: null as never },
      { opportunityId: "c", why: null as never, verdicts: { reason: "", label: "cannot_assess" } as never },
    ]);
    expect(facts.get("a")).toEqual({ why: "The assessment's reason.", cannotAssess: false, label: "strong" });
    expect(facts.get("b")).toEqual({ why: "A stored line.", cannotAssess: false, label: null });
    expect(facts.get("c")).toEqual({ why: null, cannotAssess: true, label: "cannot_assess" });
  });

  it("gathers one person's lines from the Outreach board, each with its notice", () => {
    const rows = [
      { investigatorId: MAYA, noticeTitle: "Notice A", thread: [{ when: "2026-12-17T10:00:00Z", kind: "sent", head: "Dec 17 · you sent", body: "A subject" }] },
      { investigatorId: ELI, noticeTitle: "Notice A", thread: [{ when: "2026-12-18T10:00:00Z", kind: "note", head: "Dec 18 · a note", body: "Not Maya's" }] },
      { investigatorId: MAYA, noticeTitle: "Notice B", thread: [] },
    ];
    expect(historyOf(rows as never, MAYA)).toEqual([{ when: "2026-12-17T10:00:00Z", head: "Dec 17 · you sent", body: "A subject", title: "Notice A" }]);
  });
});

describe("fixtures mode", () => {
  it("answers without a database", async () => {
    const list = await loadPeople(fixtures, null);
    expect(list.rows).toHaveLength(FIXTURE_PEOPLE.length);
    const page = await loadPerson(fixtures, MAYA, null);
    expect(page?.name).toBe("Maya Chen");
    expect(page?.ring.ring.drawable).toBe(true);
    expect(world.reads).toEqual([]);
  });

  it("knows nobody else", async () => {
    expect(await loadPerson(fixtures, "00000000-0000-4000-8000-000000000999", null)).toBeNull();
  });

  it("trims the invented record on request, to show the page of someone with few papers", async () => {
    const page = await loadPerson(fixtures, MAYA, null, { papers: 5 });
    expect(page?.ring.ring.drawable).toBe(false);
    expect(page?.ring.words.join(" ")).toContain("5 verified papers");
  });
});

describe("the live list", () => {
  it("lists the directory, with what is open from the queue and where the office stands from Outreach", async () => {
    world.directory = { people: [directoryPerson("maya"), directoryPerson("eli", { grants: [] })], communities: [] };
    world.queue = queueOf([pair("tolerance", "maya", "strong"), pair("repair", "maya", "moderate")]);
    world.tables.outreach_items = [{ id: "item-1", team_id: "team-1", opportunity_id: notice("tolerance") }];
    world.tables.outreach_recipients = [{ id: "r-1", item_id: "item-1", investigator_id: MAYA, kind: "person", removed_at: null, status: "contacted", pursuit_stage: null, pursuit_outcome: null }];
    const page = await loadPeople(live, null);
    const maya = page.rows.find((r) => r.id === MAYA)!;
    expect(maya).toMatchObject({ name: "Maya Chen", open: 2, lastFunded: "2025", href: `/orbit/people/${MAYA}` });
    expect(maya.office).toMatchObject({ state: "asked", href: expect.stringContaining(notice("tolerance")) });
    const eli = page.rows.find((r) => r.id === ELI)!;
    expect(eli).toMatchObject({ open: 0, office: null });
  });

  it("reads nobody's papers for the list", async () => {
    world.directory = { people: [directoryPerson("maya")], communities: [] };
    await loadPeople(live, null);
    expect(world.reads.map((r) => r.table)).not.toContain("investigator_publications");
  });

  it("narrows to a community's members", async () => {
    world.directory = { people: [directoryPerson("maya"), directoryPerson("eli")], communities: [] };
    world.tables.community_members = [{ community_id: FIXTURE_COMMUNITIES[0]!.id, investigator_id: MAYA }];
    const page = await loadPeople(live, FIXTURE_COMMUNITIES[0]!.slug);
    expect(page.rows.map((r) => r.id)).toEqual([MAYA]);
    expect(page.overline).toContain(FIXTURE_COMMUNITIES[0]!.label);
  });

  it("says matching is not set up under the legacy engine, and guesses nothing", async () => {
    world.engine = "legacy";
    world.directory = { people: [directoryPerson("maya")], communities: [] };
    const page = await loadPeople(live, null);
    // Not a zero: nothing was read against anyone's record.
    expect(page.rows[0]!.open).toBeNull();
    expect(page.rows[0]!.openWord).not.toMatch(/\d/);
    expect(page.notes.join(" ")).toMatch(/not set up/i);
  });

  it("says so when the directory could not be read, instead of showing an empty office", async () => {
    world.directory = new Error("statement timeout");
    const page = await loadPeople(live, null);
    expect(page.rows).toEqual([]);
    expect(page.empty).toMatch(/could not be read/i);
  });

  it("still lists people when the Outreach board could not be read", async () => {
    world.directory = { people: [directoryPerson("maya")], communities: [] };
    world.board = new Error("statement timeout");
    const page = await loadPeople(live, null);
    expect(page.rows).toHaveLength(1);
  });
});

describe("one live person", () => {
  const seed = () => {
    world.tables.investigators = [{ id: MAYA, full_name: "Maya Chen", home_department: "Medicine", division: null, rank: "Associate Professor", degrees: ["PhD"], do_not_contact_at: null, archived_at: null }];
    world.tables.investigator_profile_features = [{ investigator_id: MAYA, science_tags: ["islet_biology"], disease_tags: ["type 1 diabetes"], method_tags: ["islet_biology"] }];
    world.tables.investigator_publications = [
      ...papers(MAYA),
      { investigator_id: MAYA, pmid: "pm-unverified", publication_date: "2020-01-01", author_position: "first", identity_status: "unverified", mesh: [heading("Neoplasms")] },
      { investigator_id: MAYA, pmid: "pm-rejected", publication_date: "2020-01-01", author_position: "first", identity_status: "rejected", mesh: [heading("Neoplasms")] },
      ...papers(ELI, 3).map((p) => ({ ...p, pmid: `eli-${p.pmid}`, mesh: [heading("Neoplasms")] })),
    ];
    world.tables.investigator_nih_grants = [
      { investigator_id: MAYA, project_num: "5R01AA000001-03", project_title: "An invented award", ic_name: "NIDDK", fiscal_year: 2026, identity_status: "verified" },
      { investigator_id: MAYA, project_num: "1R01AA000001-01", project_title: "An invented award", ic_name: "NIDDK", fiscal_year: 2024, identity_status: "verified" },
      { investigator_id: MAYA, project_num: "1R01AA000009-01", project_title: "Not theirs", ic_name: "NCI", fiscal_year: 2027, identity_status: "rejected" },
    ];
    world.tables.investigator_clinical_trials = [{ investigator_id: MAYA, nct_id: "NCT00000001" }];
    world.tables.community_members = [{ community_id: FIXTURE_COMMUNITIES[0]!.id, investigator_id: MAYA }];
    world.tables.investigator_notes = [
      { id: "note-1", team_id: "team-1", investigator_id: MAYA, body: "Prefers a short call.", author_id: "user-1", created_at: "2026-12-16T18:00:00Z", deleted_at: null },
      { id: "note-2", team_id: "team-1", investigator_id: MAYA, body: "A colleague's note.", author_id: "user-2", created_at: "2026-12-15T18:00:00Z", deleted_at: null },
      { id: "note-3", team_id: "team-1", investigator_id: MAYA, body: "A removed note.", author_id: "user-1", created_at: "2026-12-14T18:00:00Z", deleted_at: "2026-12-14T19:00:00Z" },
      { id: "note-4", team_id: "team-2", investigator_id: MAYA, body: "Another office's note.", author_id: "user-9", created_at: "2026-12-13T18:00:00Z", deleted_at: null },
      { id: "note-5", team_id: "team-1", investigator_id: ELI, body: "About someone else.", author_id: "user-1", created_at: "2026-12-12T18:00:00Z", deleted_at: null },
    ];
    world.tables.profiles = [{ id: "user-1", full_name: "Fixtures strategist" }, { id: "user-2", full_name: "Fixtures colleague" }];
    world.tables.outreach_items = [{ id: "item-1", team_id: "team-1", opportunity_id: notice("tolerance") }];
    world.tables.outreach_recipients = [{ id: "r-1", item_id: "item-1", investigator_id: MAYA, kind: "person", removed_at: null, status: "contacted", pursuit_stage: null, pursuit_outcome: null }];
    world.queue = queueOf([pair("tolerance", "maya", "strong"), pair("repair", "maya", "moderate")]);
    world.board = { rows: [{ recipientId: "r-1", itemId: "item-1", investigatorId: MAYA, opportunityId: notice("tolerance"), name: "Maya Chen", noticeTitle: "Immune tolerance in type 1 diabetes", thread: [{ when: "2026-12-17T10:00:00Z", kind: "sent", head: "Dec 17 · you sent", body: "A subject line" }] }], replyWindowDays: 7 };
    world.surface = {
      recommended: [{ opportunityId: notice("tolerance"), title: "Immune tolerance in type 1 diabetes", why: "A stored line.", verdicts: { reason: "The assessment's reason.", label: "strong" } }],
      exploratory: [],
      ruledOut: [{ opportunityId: notice("cohort"), title: "Predicting diabetes onset in children", why: null, verdicts: { reason: "The study design is not in the record.", label: "poor" } }],
    };
  };

  it("builds the page from the person's own records", async () => {
    seed();
    const page = (await loadPerson(live, MAYA, null))!;
    expect(page).toMatchObject({ name: "Maya Chen", heading: "Maya Chen, PhD", overline: "Associate Professor · Medicine", works: "islet biology · type 1 diabetes", doNotContact: false, classicHref: `/investigators/${MAYA}?classic=1` });
    expect(page.meta).toEqual([FIXTURE_COMMUNITIES[0]!.label, "10 verified papers", "1 award", "1 trial"]);
    expect(page.awards).toEqual({ rows: [{ title: "An invented award", meta: "NIDDK · last funded year on record 2026" }], more: null });
    expect(page.ruledOut).toEqual([{ title: "Predicting diabetes onset in children", href: expect.stringContaining(notice("cohort")), reason: "The study design is not in the record." }]);
  });

  it("asks for verified papers only, and draws no other", async () => {
    seed();
    const page = (await loadPerson(live, MAYA, null))!;
    const read = world.reads.find((r) => r.table === "investigator_publications")!;
    expect(read.filters).toContainEqual(["eq", "identity_status", "verified"]);
    expect(read.filters).toContainEqual(["eq", "investigator_id", MAYA]);
    expect(page.ring.ring.drawable).toBe(true);
    expect(page.ring.ring.counts.verified).toBe(10);
    expect(page.ring.ring.dashes.map((d) => d.pmid).sort()).toEqual(papers(MAYA).map((p) => p.pmid).sort());
    expect(page.ring.lines.map((l) => l.name)).toEqual(["Autoimmunity", "Insulin-Secreting Cells"]);
    expect(JSON.stringify(page.ring)).not.toContain("Neoplasms");
  });

  it("shows the open notices with the reason, the state and the place in Outreach", async () => {
    seed();
    const page = (await loadPerson(live, MAYA, null))!;
    const tolerance = page.open.rows.find((r) => r.opportunityId === notice("tolerance"))!;
    expect(tolerance).toMatchObject({ why: "The assessment's reason.", tier: "close_fit", state: "asked", recipientId: "r-1", write: { mode: "nudge" } });
    const repair = page.open.rows.find((r) => r.opportunityId === notice("repair"))!;
    expect(repair).toMatchObject({ why: null, tier: "worth_checking", state: "new", recipientId: null, write: null });
    expect(page.history).toEqual([{ key: expect.any(String), head: "Dec 17 · you sent", title: "Immune tolerance in type 1 diabetes", body: "A subject line" }]);
  });

  it("asks the profile's own reader for the reasons, as a strategist, with leads only when the viewer shows them", async () => {
    seed();
    await loadPerson(live, MAYA, null);
    expect(world.surfaceAsks).toEqual([{ id: MAYA, opts: { engine: "fit-v3", audience: "strategist", recommended: 50, exploratory: 0, ruledOut: 12 } }]);
    world.surfaceAsks = [];
    world.showLeads = true;
    await loadPerson(live, MAYA, null);
    expect(world.surfaceAsks).toEqual([{ id: MAYA, opts: { engine: "fit-v3", audience: "strategist", recommended: 50, exploratory: 50, ruledOut: 12 } }]);
  });

  it("asks for as many reasons as the page lists, so a busy person's last rows keep theirs", async () => {
    seed();
    const many = (n: number) => queueOf(Array.from({ length: n }, (_, i) => ({ opportunityId: `notice-${i}`, investigatorId: MAYA, tier: i < 40 ? "strong" : "moderate", score: 0.5 })));
    world.queue = many(63);
    await loadPerson(live, MAYA, null);
    expect(world.surfaceAsks).toEqual([{ id: MAYA, opts: expect.objectContaining({ recommended: 64 }) }]); // The 63, and the one already in Outreach.
    world.surfaceAsks = [];
    world.queue = many(500);
    await loadPerson(live, MAYA, null);
    expect(world.surfaceAsks).toEqual([{ id: MAYA, opts: expect.objectContaining({ recommended: 200 }) }]);
  });

  it("shows this office's notes only: not another team's, not a removed one, not one about someone else", async () => {
    seed();
    const page = (await loadPerson(live, MAYA, null))!;
    expect(page.notes).toEqual([
      { id: "note-1", body: "Prefers a short call.", by: "You", on: expect.any(String), mine: true },
      { id: "note-2", body: "A colleague's note.", by: "Fixtures colleague", on: expect.any(String), mine: false },
    ]);
    const read = world.reads.find((r) => r.table === "investigator_notes")!;
    expect(read.filters).toEqual(expect.arrayContaining([["eq", "team_id", "team-1"], ["eq", "investigator_id", MAYA], ["is", "deleted_at", null]]));
    expect(JSON.stringify(page)).not.toContain("Another office");
  });

  it("says notes are not set up on a database without the table, and shows the rest", async () => {
    seed();
    world.failing.investigator_notes = 'Could not find the table "public.investigator_notes" in the schema cache';
    const page = (await loadPerson(live, MAYA, null))!;
    expect(page.notes).toBeNull();
    expect(page.open.rows).toHaveLength(2);
    expect(page.ring.ring.drawable).toBe(true);
  });

  it("reads no assessments under the legacy engine, and says matching is not set up", async () => {
    seed();
    world.engine = "legacy";
    const page = (await loadPerson(live, MAYA, null))!;
    expect(world.surfaceAsks).toEqual([]);
    expect(page.ruledOut).toEqual([]);
    expect(page.open.note).toMatch(/not set up/i);
    // The conversation the office already has is still shown.
    expect(page.open.rows.map((r) => r.opportunityId)).toEqual([notice("tolerance")]);
  });

  it("says so for each record that could not be read, and invents nothing in its place", async () => {
    seed();
    world.failing.investigator_publications = "statement timeout";
    world.failing.investigator_nih_grants = "statement timeout";
    world.failing.investigator_clinical_trials = "statement timeout";
    world.board = new Error("statement timeout");
    world.surface = new Error("statement timeout");
    const page = (await loadPerson(live, MAYA, null))!;
    expect(page.ring.read).toBe(false);
    expect(page.ring.ring.drawable).toBe(false);
    expect(page.awards).toBeNull();
    expect(page.history).toBeNull();
    expect(page.meta).toEqual([FIXTURE_COMMUNITIES[0]!.label]);
    expect(page.open.rows).toHaveLength(2);
  });

  it("answers nothing for someone who is not in the directory, and reads no more about them", async () => {
    seed();
    expect(await loadPerson(live, "00000000-0000-4000-8000-000000000999", null)).toBeNull();
    expect(world.reads.map((r) => r.table)).toEqual(["investigators"]);
  });

  it("leaves out an archived person", async () => {
    seed();
    world.tables.investigators![0]!.archived_at = "2026-01-01T00:00:00Z";
    expect(await loadPerson(live, MAYA, null)).toBeNull();
  });

  it("never reads the field that holds a person's private directions", async () => {
    seed();
    await loadPerson(live, MAYA, null);
    for (const read of world.reads) expect(read.columns, read.table).not.toMatch(/aspirations/);
  });

  it("links to the classic profile only where classic Prospera can be opened", async () => {
    seed();
    expect((await loadPerson({ ...live, classicAvailable: false }, MAYA, null))!.classicHref).toBeNull();
  });
});
