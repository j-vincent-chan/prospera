/**
 * What Landscape is given: in fixtures mode (no database at all), and from
 * live records through a stand-in database that writes down every read and
 * can only read. The loaders other screens own are stood in for, so this
 * file says which of them Landscape asks, and with what.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Read = { table: string; columns: string; filters: Array<[op: string, column: string, value: unknown]>; by: string };

const world = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  failing: {} as Record<string, string>,
  reads: [] as Read[],
  /** Whether a service-role client can be made. */
  service: false,
  cached: [] as Array<{ keys: unknown; options: unknown }>,
  directory: null as unknown,
  matching: null as unknown,
  recipients: new Map<string, unknown>(),
  members: new Map<string, Set<string>>(),
  watching: null as unknown,
  oppAsks: [] as Array<[request: unknown, slug: unknown]>,
  /** What the Connections maps' own loader answers for a live team, and what it was asked. */
  map: null as unknown,
  mapAsks: [] as unknown[],
}));

/** A stand-in Supabase client. It filters on the columns its rows hold, and can only read. `by` says whose client it is. */
function fakeDb(by: string) {
  return {
    from(table: string) {
      let rows = [...(world.tables[table] ?? [])];
      let span: [number, number] | null = null;
      const read: Read = { table, columns: "", filters: [], by };
      const result = () => {
        const failed = world.failing[table];
        if (failed) return { data: null, error: { message: failed } };
        return { data: span ? rows.slice(span[0], span[1] + 1) : rows, error: null };
      };
      const q: Record<string, unknown> = {
        select(columns: string) {
          read.columns = columns;
          world.reads.push(read);
          return q;
        },
        eq(column: string, value: unknown) {
          read.filters.push(["eq", column, value]);
          rows = rows.filter((r) => !(column in r) || r[column] === value);
          return q;
        },
        order: () => q,
        range(from: number, to: number) {
          span = [from, to];
          return q;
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

vi.mock("server-only", () => ({}));
vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T, keys: unknown, options: unknown) => (world.cached.push({ keys, options }), fn) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => fakeDb("request") }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => (world.service ? fakeDb("service") : null) }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", async () => {
  const { fixtureCatalogIndex } = await import("@/lib/orbit/fixtures/opportunities");
  return { getCatalogIndex: async () => fixtureCatalogIndex() };
});
vi.mock("@/lib/investigators/cached-directory", () => ({
  DIRECTORY_TAG: "directory",
  getDirectory: async () => {
    if (world.directory instanceof Error) throw world.directory;
    return world.directory;
  },
}));
vi.mock("@/lib/investigators/directory", () => ({ loadDirectory: async () => world.directory }));
vi.mock("@/lib/orbit/opportunities/load", async (orig) => {
  const real = await orig<typeof import("@/lib/orbit/opportunities/load")>();
  return {
    ...real,
    loadMatching: async () => world.matching,
    loadRecipients: async () => world.recipients,
    loadMembers: async (_db: unknown, id: string) => world.members.get(id) ?? new Set<string>(),
    loadScopeMembers: async (_db: unknown, _context: unknown, community: { id: string } | null) => (community ? (world.members.get(community.id) ?? new Set<string>()) : null),
    // The invented world answers for itself. A live team's answer is stood in for.
    loadOpportunities: async (context: { fixtures: boolean }, request: unknown, slug: string | null) => {
      if (context.fixtures) return real.loadOpportunities(context as never, request as never, slug);
      world.oppAsks.push([request, slug]);
      if (world.watching instanceof Error) throw world.watching;
      return world.watching;
    },
  };
});

vi.mock("@/lib/orbit/connections/load", async (orig) => {
  const real = await orig<typeof import("@/lib/orbit/connections/load")>();
  return {
    ...real,
    // The invented world answers for itself. A live team's answer is stood in for: the loader has tests of its own.
    loadConnections: async (context: { fixtures: boolean }, slug: string | null) => {
      if (context.fixtures) return real.loadConnections(context as never, slug);
      world.mapAsks.push(slug);
      return world.map;
    },
  };
});

import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_COMMUNITIES, FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TEAM, FIXTURE_TODAY, FIXTURE_VIEWER } from "@/lib/orbit/fixtures/data";
import { loadLandscape, loadLandscapeFacts, loadSentTo, watchedGaps, writtenTo } from "@/lib/orbit/landscape/load";
import { CONNECTIONS_EMPTY, MAX_RINGS, type AwardsView, type CommunityFacts, type CommunityView, type ConnectionsView, type GapsFacts, type GapsView, type ThemesFacts, type ThemesView } from "@/lib/orbit/landscape/model";
import { loadRings, RING_BATCH } from "@/lib/orbit/landscape/rings";
import { RANGE_NOTE } from "@/lib/orbit/opportunities/model";
import { SMALL_RING_DASHES } from "@/lib/orbit/ring";
import type { RecipientRecord } from "@/lib/orbit/state";
import { matchKey } from "@/lib/review/decisions";

const notice = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!.id;
const MAYA = person("maya");
const ELI = person("eli");
const SANA = person("sana");

const fixtures: OrbitContext = { fixtures: true, team: { id: FIXTURE_TEAM.id, name: FIXTURE_TEAM.name, archived: false }, viewer: { id: FIXTURE_VIEWER.id, isAdmin: false }, calendar: "ucsf", routing: null, communities: FIXTURE_COMMUNITIES.map((c) => ({ ...c })), today: FIXTURE_TODAY, classicAvailable: false, isDefault: false };
const live: OrbitContext = { ...fixtures, fixtures: false, team: { id: "team-1", name: "A team", archived: false }, viewer: { id: "user-1", isAdmin: true }, classicAvailable: true };
const IMMUNOX = FIXTURE_COMMUNITIES[0]!;

const directoryPerson = (key: string, grants: Array<{ fiscal_year: number | null; identity_status?: string }> = []) => ({ id: person(key), fullName: FIXTURE_PEOPLE.find((p) => p.key === key)!.name, grants });
const pair = (noticeKey: string, personKey: string, tier: string) => ({ opportunityId: notice(noticeKey), investigatorId: person(personKey), tier, score: 0.5 });
const matchingOf = (pairs: Array<ReturnType<typeof pair>>, over: Record<string, unknown> = {}) => ({ engine: "fit-v3", showLeads: false, queue: { available: true, pairs: { pairs }, decisions: new Map() }, matching: "ready", ...over });
const recipient = (over: Partial<RecipientRecord> = {}): RecipientRecord => ({ status: "selected", removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null, ...over });
const heading = (name: string) => ({ name, major: true });
/** Verified papers for one person: `n` on each of two subjects, from `first`. */
const papers = (id: string, first = 2012, n = 6) => ["Autoimmunity", "Insulin-Secreting Cells"].flatMap((subject, k) => Array.from({ length: n }, (_, i) => ({ investigator_id: id, pmid: `${id.slice(-3)}-${k}-${i}`, publication_date: `${first + i}-03-01`, author_position: "first", identity_status: "verified", mesh: [heading(subject)] })));
const oppRow = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `Notice ${id.slice(-3)}`, date: "Sponsor date Apr 26", matched: false, rangeNote: RANGE_NOTE.nobody, ...over });

beforeEach(() => {
  world.tables = {};
  world.failing = {};
  world.reads = [];
  world.service = false;
  world.directory = { people: [directoryPerson("maya"), directoryPerson("eli"), directoryPerson("sana")], communities: [] };
  world.matching = matchingOf([]);
  world.recipients = new Map();
  world.members = new Map();
  world.watching = { result: { rows: [] } };
  world.oppAsks = [];
  world.map = { state: "unavailable" };
  world.mapAsks = [];
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("fixtures mode", () => {
  it("answers every view without a database", async () => {
    for (const view of ["community", "themes", "awards", "gaps", "connections"] as const) {
      const page = await loadLandscape(fixtures, null, view);
      expect(page.body.view).toBe(view);
      expect(page.tabs.find((t) => t.current)!.view).toBe(view);
    }
    expect(world.reads).toEqual([]);
    expect(world.oppAsks).toEqual([]);
  });

  it("tells the same story as the other invented screens", async () => {
    const community = (await loadLandscape(fixtures, null, "community")).body as CommunityView;
    expect(community.placed.map((p) => p.name)).toEqual(["Omar Bell", "Inés Duarte", "Maya Chen", "Eli Navarro", "Sana Ellis", "Theo Shah"]);
    const gaps = (await loadLandscape(fixtures, null, "gaps")).body as GapsView;
    expect(gaps.people.rows.map((r) => r.name)).toEqual(["Eli Navarro", "Inés Duarte"]);
    // Watched, assessed, and nobody in range. The rural grant is watched too, and has not been assessed.
    expect(gaps.notices.rows.map((r) => r.title)).toEqual(["Beta cell stress and resilience"]);
    expect(gaps.notices.notes).toEqual(["Drawn from the 3 opportunities this team is watching.", "1 watched opportunity has not been assessed yet. That is not the same as nobody in range."]);
    const awards = (await loadLandscape(fixtures, null, "awards")).body as AwardsView;
    expect(awards.rows.length).toBe(FIXTURE_PEOPLE.length);
  });

  it("narrows to a community", async () => {
    const community = (await loadLandscape(fixtures, IMMUNOX.slug, "community")).body as CommunityView;
    const inImmunox = FIXTURE_PEOPLE.filter((p) => p.communities.includes(IMMUNOX.slug)).map((p) => p.name);
    expect(community.table.map((r) => r.name).sort()).toEqual([...inImmunox].sort());
    expect(inImmunox.length).toBeLessThan(FIXTURE_PEOPLE.length);
  });
});

describe("the map of everyone", () => {
  it("draws the invented network in fixtures mode, and starts from the community chosen in the header", async () => {
    const all = await loadLandscape(fixtures, null, "connections");
    const body = all.body as ConnectionsView;
    expect(all.overline).toBe("Landscape · All communities");
    expect(all.headline).toBe("Who works with whom.");
    expect(body.empty).toBeNull();
    expect(body.pack!.people.length).toBeGreaterThan(30);
    expect(body.map!.communities.map((c) => c.id)).toEqual(FIXTURE_COMMUNITIES.map((c) => c.slug));
    expect(body.map!.chosen).toBeNull();
    const one = await loadLandscape(fixtures, IMMUNOX.slug, "connections");
    expect(one.overline).toBe(`Landscape · ${IMMUNOX.label}`);
    expect((one.body as ConnectionsView).map!.chosen).toBe(IMMUNOX.slug);
    expect(world.reads).toEqual([]);
  });

  it("asks the maps' own loader for a live team, and reads nothing else", async () => {
    const pack = ((await loadLandscape(fixtures, null, "connections")).body as ConnectionsView).pack!;
    const scope = { communities: [], chosen: IMMUNOX.slug, ownOnly: false, hrefs: pack.people.map(() => null) };
    world.map = { state: "ready", data: { pack, scope } };
    const page = await loadLandscape(live, IMMUNOX.slug, "connections");
    expect(world.mapAsks).toEqual([IMMUNOX.slug]);
    expect(page.overline).toBe(`Landscape · ${IMMUNOX.label}`);
    expect(page.body).toEqual({ view: "connections", pack, map: scope, empty: null });
    // No ring, no directory, no match and no notice is read for this view.
    expect(world.reads).toEqual([]);
    expect(world.oppAsks).toEqual([]);
  });

  it("says why there is no map where the Atlas pages are off, or the copy could not be read", async () => {
    world.map = { state: "off" };
    expect(((await loadLandscape(live, null, "connections")).body as ConnectionsView).empty).toBe(CONNECTIONS_EMPTY.off);
    world.map = { state: "unavailable" };
    const page = await loadLandscape(live, null, "connections");
    expect(page.body).toEqual({ view: "connections", pack: null, map: null, empty: CONNECTIONS_EMPTY.unavailable });
    // The other views are still offered.
    expect(page.tabs.map((t) => t.view)).toEqual(["community", "themes", "awards", "gaps", "connections"]);
  });
});

describe("the community, live", () => {
  it("builds each person's ring from their verified papers only", async () => {
    world.tables.investigator_publications = [...papers(MAYA, 2012), ...papers(ELI, 2016), { investigator_id: MAYA, pmid: "unverified", publication_date: "1999-01-01", author_position: "first", identity_status: "unverified", mesh: [heading("Neoplasms")] }];
    const facts = (await loadLandscapeFacts(live, null, "community")) as CommunityFacts;
    expect(facts.people!.map((p) => p.name)).toEqual(["Maya Chen", "Eli Navarro", "Sana Ellis"]);
    expect(facts.rings!.get(MAYA)!.counts).toMatchObject({ verified: 12, firstYear: 2012 });
    expect(facts.rings!.get(ELI)!.counts.firstYear).toBe(2016);
    // Nothing on file is not the same as could not be read: Sana has a ring with no papers.
    expect(facts.rings!.get(SANA)!.counts.verified).toBe(0);
    const reads = world.reads.filter((r) => r.table === "investigator_publications");
    expect(reads.length).toBe(3);
    for (const r of reads) expect(r.filters).toContainEqual(["eq", "identity_status", "verified"]);
    expect(JSON.stringify(Array.from(facts.rings!.values()))).not.toContain("Neoplasms");
  });

  it("places them, and lists everyone in the table", async () => {
    world.tables.investigator_publications = [...papers(MAYA, 2012), ...papers(ELI, 2016)];
    const body = (await loadLandscape(live, null, "community")).body as CommunityView;
    expect(body.placed.map((p) => [p.name, p.firstYear])).toEqual([["Maya Chen", 2012], ["Eli Navarro", 2016]]);
    expect(body.table.map((r) => [r.name, r.firstYear])).toEqual([["Maya Chen", "2012"], ["Eli Navarro", "2016"], ["Sana Ellis", "No verified papers on file"]]);
  });

  it("keeps a ring for a day under the directory's tag, and reads with the service client when there is one", async () => {
    expect(world.cached).toContainEqual({ keys: ["orbit-landscape-ring"], options: { revalidate: 86_400, tags: ["directory"] } });
    world.service = true;
    world.tables.investigator_publications = papers(MAYA);
    await loadRings(fakeDb("request") as never, [MAYA]);
    expect(world.reads.filter((r) => r.table === "investigator_publications").map((r) => r.by)).toEqual(["service"]);
  });

  it("reads with the viewer's own client when there is no service client", async () => {
    world.tables.investigator_publications = papers(MAYA);
    const rings = await loadRings(fakeDb("request") as never, [MAYA, MAYA]);
    expect(world.reads.filter((r) => r.table === "investigator_publications").map((r) => r.by)).toEqual(["request"]);
    expect(rings.size).toBe(1);
  });

  it("says a ring could not be read, and keeps the others", async () => {
    world.failing.investigator_publications = "statement timeout";
    const facts = (await loadLandscapeFacts(live, null, "community")) as CommunityFacts;
    expect(Array.from(facts.rings!.values())).toEqual([null, null, null]);
    const body = (await loadLandscape(live, null, "community")).body as CommunityView;
    expect(body.table.every((r) => r.firstYear === "Could not be read")).toBe(true);
    expect(body.notes[0]).toBe("3 people’s papers could not be read. They are in the table and not in the picture.");
  });

  it("reads a few people at a time, never all at once", async () => {
    const ids = Array.from({ length: RING_BATCH * 2 + 1 }, (_, i) => `p-${i}`);
    let open = 0;
    let most = 0;
    const slow = {
      from: () => {
        const q: Record<string, unknown> = { select: () => q, eq: () => q, order: () => q, range: () => q };
        q.then = (resolve: (v: unknown) => unknown) => {
          open += 1;
          most = Math.max(most, open);
          return new Promise((done) => setTimeout(done, 2)).then(() => ((open -= 1), resolve({ data: [], error: null })));
        };
        return q;
      },
    };
    const rings = await loadRings(slow as never, ids);
    expect(rings.size).toBe(ids.length);
    expect(most).toBeLessThanOrEqual(RING_BATCH);
    expect(most).toBeGreaterThan(1);
  });

  it("stops starting new reads once the time allowed has passed, and leaves the rest out of the answer", async () => {
    const ids = Array.from({ length: RING_BATCH * 3 }, (_, i) => `p-${i}`);
    let clock = 0;
    // Each look at the clock is 60 ms later, and 100 ms are allowed: the first two rounds start, and the third does not.
    const rings = await loadRings(fakeDb("request") as never, ids, { budgetMs: 100, now: () => (clock += 60) });
    expect(rings.size).toBe(RING_BATCH * 2);
    expect([rings.has(`p-${RING_BATCH * 2 - 1}`), rings.has(`p-${RING_BATCH * 2}`)]).toEqual([true, false]);
    expect(world.reads.filter((r) => r.table === "investigator_publications").length).toBe(RING_BATCH * 2);
  });

  it("carries at most a sample of a very long record, with the true count", async () => {
    world.tables.investigator_publications = papers(MAYA, 1990, 100);
    const ring = (await loadRings(fakeDb("request") as never, [MAYA])).get(MAYA)!;
    expect(ring.counts.verified).toBe(200);
    expect(ring.dashes.length).toBe(SMALL_RING_DASHES * 6);
  });

  it("reads no papers at all for a directory too large to draw", async () => {
    world.directory = { people: Array.from({ length: MAX_RINGS + 1 }, (_, i) => ({ id: `p-${i}`, fullName: `Person ${i}`, grants: [] })), communities: [] };
    const facts = (await loadLandscapeFacts(live, null, "community")) as CommunityFacts;
    expect(facts.rings).toBeNull();
    expect(world.reads.some((r) => r.table === "investigator_publications")).toBe(false);
    expect(((await loadLandscape(live, null, "community")).body as CommunityView).empty).toContain("Choose a community to see its rings.");
  });

  it("narrows to a community's members before reading anyone's papers", async () => {
    world.members = new Map([[IMMUNOX.id, new Set([ELI])]]);
    world.tables.investigator_publications = [...papers(MAYA), ...papers(ELI)];
    const facts = (await loadLandscapeFacts(live, IMMUNOX.slug, "community")) as CommunityFacts;
    expect(facts.people!.map((p) => p.id)).toEqual([ELI]);
    expect(world.reads.filter((r) => r.table === "investigator_publications").map((r) => r.filters.find((f) => f[1] === "investigator_id")![2])).toEqual([ELI]);
    expect(facts.community).toEqual({ label: IMMUNOX.label, slug: IMMUNOX.slug });
  });

  it("says the directory could not be read", async () => {
    world.directory = new Error("timeout");
    const body = (await loadLandscape(live, null, "community")).body as CommunityView;
    expect(body.empty).toBe("The directory could not be read, so there is nobody to place.");
    expect(world.reads).toEqual([]);
  });
});

describe("award years, live", () => {
  it("reads the last funded year from the directory's own awards, and no papers", async () => {
    world.directory = { people: [directoryPerson("maya", [{ fiscal_year: 2024 }, { fiscal_year: 2026 }, { fiscal_year: 2029, identity_status: "rejected" }]), directoryPerson("eli")], communities: [] };
    const body = (await loadLandscape(live, null, "awards")).body as AwardsView;
    expect(body.rows.map((r) => [r.name, r.word])).toEqual([["Maya Chen", "2026"], ["Eli Navarro", "None on record"]]);
    expect(world.reads).toEqual([]);
  });
});

describe("themes in sight, live", () => {
  it("reads the papers of the people in range for a notice with a date ahead, and nobody else's", async () => {
    world.matching = matchingOf([pair("repair", "maya", "strong"), pair("repair", "eli", "poor")]);
    world.tables.investigator_publications = [...papers(MAYA), ...papers(ELI), ...papers(SANA)];
    const facts = (await loadLandscapeFacts(live, null, "themes")) as ThemesFacts;
    expect(facts.pairs).toEqual([{ opportunityId: notice("repair"), personId: MAYA }]);
    expect(Array.from(facts.rings.keys())).toEqual([MAYA]);
    expect(world.reads.filter((r) => r.table === "investigator_publications").length).toBe(1);
    const body = (await loadLandscape(live, null, "themes")).body as ThemesView;
    expect(body.rows.map((r) => r.theme).sort()).toEqual(["Autoimmunity", "Insulin-Secreting Cells"]);
    expect(body.rows[0]!.cells.flat().map((n) => [n.title, n.who])).toEqual([["Islet repair after autoimmune injury", "Maya Chen"]]);
  });

  it("leaves out a match that is finished", async () => {
    world.matching = matchingOf([pair("repair", "maya", "strong")]);
    world.recipients = new Map([[matchKey(notice("repair"), MAYA), recipient({ status: "declined" })]]);
    const facts = (await loadLandscapeFacts(live, null, "themes")) as ThemesFacts;
    expect(facts.pairs).toEqual([]);
    expect(world.reads.some((r) => r.table === "investigator_publications")).toBe(false);
  });

  it("says matching is not set up under the legacy engine, and reads nobody's papers", async () => {
    world.matching = matchingOf([], { engine: "legacy", queue: null, matching: "not_set_up" });
    const body = (await loadLandscape(live, null, "themes")).body as ThemesView;
    expect(body.empty).toBe("Matching is not set up for this team, so nobody is in range for anything.");
    expect(world.reads.some((r) => r.table === "investigator_publications")).toBe(false);
  });
});

describe("gaps, live", () => {
  it("asks the Opportunities screen's own loader for what is watched, soonest first, in the chosen community", async () => {
    await loadLandscapeFacts(live, IMMUNOX.slug, "gaps");
    expect(world.oppAsks).toEqual([[expect.objectContaining({ view: "watching", sort: "date", q: "", shown: 500 }), IMMUNOX.slug]]);
  });

  it("lists the people with no sent message and no place past the shortlist", async () => {
    world.tables.outreach_message_recipients = [{ investigator_id: MAYA, status: "sent", outreach_messages: { team_id: "team-1" } }];
    world.recipients = new Map([[matchKey(notice("repair"), ELI), recipient({ status: "selected" })], [matchKey(notice("early"), SANA), recipient({ status: "replied_maybe" })]]);
    world.matching = matchingOf([pair("repair", "eli", "strong"), pair("tolerance", "eli", "moderate")]);
    const body = (await loadLandscape(live, null, "gaps")).body as GapsView;
    // Maya was sent a message. Sana answered one. Eli is on a shortlist, and nobody has written.
    expect(body.people.rows.map((r) => [r.name, r.open])).toEqual([["Eli Navarro", "2 opportunities open for them"]]);
    const read = world.reads.find((r) => r.table === "outreach_message_recipients")!;
    expect(read.columns).toBe("investigator_id, outreach_messages!inner(team_id)");
    expect(read.filters).toEqual(expect.arrayContaining([["eq", "outreach_messages.team_id", "team-1"], ["eq", "status", "sent"]]));
  });

  it("lists nobody when the sent messages could not be read, and says so", async () => {
    world.failing.outreach_message_recipients = "permission denied";
    const body = (await loadLandscape(live, null, "gaps")).body as GapsView;
    expect([body.people.rows, body.people.empty]).toEqual([[], "The messages on record could not be read, so nobody is listed."]);
    expect(await loadSentTo(fakeDb("request") as never, "team-1")).toBeNull();
  });

  it("lists a watched notice only when it was assessed and nobody is in range", async () => {
    world.watching = { result: { rows: [oppRow("n-1"), oppRow("n-2", { rangeNote: RANGE_NOTE.unassessed }), oppRow("n-3", { matched: true, rangeNote: null }), oppRow("n-4", { rangeNote: RANGE_NOTE.unknown })] } };
    const body = (await loadLandscape(live, null, "gaps")).body as GapsView;
    expect(body.notices.rows.map((r) => r.id)).toEqual(["n-1"]);
    expect(body.notices.notes).toEqual(["Drawn from the 4 opportunities this team is watching.", "1 watched opportunity has not been assessed yet. That is not the same as nobody in range.", "For 1 watched opportunity, who is in range could not be read."]);
  });

  it("says the watched opportunities could not be read, and still lists the people", async () => {
    world.watching = new Error("timeout");
    const body = (await loadLandscape(live, null, "gaps")).body as GapsView;
    expect(body.notices.empty).toBe("The watched opportunities could not be read.");
    expect(body.people.rows.length).toBe(3);
  });

  it("reads nobody's papers", async () => {
    await loadLandscapeFacts(live, null, "gaps");
    expect(world.reads.some((r) => r.table === "investigator_publications")).toBe(false);
  });
});

describe("the small pieces", () => {
  it("counts a person as written to once a message was sent or their place is past the shortlist", () => {
    const recipients = new Map<string, RecipientRecord>([
      [matchKey("n-1", "a"), recipient({ status: "selected" })],
      [matchKey("n-1", "b"), recipient({ status: "contacted" })],
      [matchKey("n-2", "c"), recipient({ status: "bounced" })],
      [matchKey("n-2", "d"), recipient({ status: "declined" })],
      [matchKey("n-3", "e"), recipient({ status: "contacted", removedAt: "2026-12-01T00:00:00Z" })],
    ]);
    expect(Array.from(writtenTo(new Set(["z"]), recipients)).sort()).toEqual(["b", "c", "d", "z"]);
  });

  it("sorts the watched notices by what is known about each", () => {
    const rows = [oppRow("n-1"), oppRow("n-2", { rangeNote: RANGE_NOTE.unassessed }), oppRow("n-3", { matched: true, rangeNote: null }), oppRow("n-4", { rangeNote: RANGE_NOTE.closed }), oppRow("n-5", { rangeNote: RANGE_NOTE.off })];
    expect(watchedGaps(rows as never, 5)).toEqual({ total: 5, nobody: [{ id: "n-1", title: "Notice n-1", date: "Sponsor date Apr 26" }], unassessed: 1, unknown: 0 });
  });

  it("builds the gaps from what was read", async () => {
    const facts = (await loadLandscapeFacts(live, null, "gaps")) as GapsFacts;
    expect(facts).toMatchObject({ view: "gaps", today: FIXTURE_TODAY, community: null, matching: "ready", watched: { total: 0, nobody: [], unassessed: 0, unknown: 0 } });
    expect(facts.written).toEqual(new Set());
  });
});
