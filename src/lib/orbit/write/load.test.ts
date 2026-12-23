/**
 * The composer's records from live tables, through a stand-in database that
 * can only read. The opportunity page's own loader is stood in for with what
 * it returns, so this checks what the composer adds: addresses, the limit,
 * the sending identity, the notice's facts and a saved classic draft.
 *
 * Every person, address and notice here is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  failing: {} as Record<string, string>,
  reads: [] as Array<{ table: string; columns: string; filters: Record<string, unknown> }>,
  clients: 0,
  page: null as unknown,
  pageAsks: [] as unknown[],
  counts: new Map<string, number>(),
  countAsks: [] as Array<[string, string[]]>,
  window: 10,
  communities: new Map<string, string>(),
  board: { rows: [] as unknown[] } as { rows: unknown[] } | Error,
}));

/** A stand-in for the request's Supabase client: it filters on `eq` and `in`, and it can only read. */
function fakeDb() {
  world.clients += 1;
  return {
    from(table: string) {
      let rows = [...(world.tables[table] ?? [])];
      const filters: Record<string, unknown> = {};
      let columns = "";
      const result = () => {
        const failed = world.failing[table];
        if (failed && (failed !== "missing closing line" || columns.includes("outreach_closing_line"))) return { data: null, error: { message: failed === "missing closing line" ? "column teams.outreach_closing_line does not exist" : failed } };
        return { data: rows, error: null };
      };
      const q: Record<string, unknown> = {
        select(cols: string) {
          columns = cols;
          world.reads.push({ table, columns: cols, filters });
          return q;
        },
        eq(column: string, value: unknown) {
          filters[column] = value;
          rows = rows.filter((r) => !(column in r) || r[column] === value);
          return q;
        },
        in(column: string, values: unknown[]) {
          filters[column] = values;
          rows = rows.filter((r) => values.includes(r[column]));
          return q;
        },
        maybeSingle: async () => {
          const r = result();
          return r.error ? r : { data: (r.data as unknown[])[0] ?? null, error: null };
        },
        then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject),
      };
      for (const write of ["insert", "update", "upsert", "delete", "rpc"]) q[write] = () => { throw new Error(`the loader tried to ${write} ${table}`); };
      return q;
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({ createClient: () => fakeDb() }));
vi.mock("@/lib/orbit/opportunity/load", () => ({ loadOpportunityFacts: async (...args: unknown[]) => (world.pageAsks.push(args.slice(1)), world.page) }));
vi.mock("@/lib/fit/verdict-profiles", () => ({ loadNoticeProfiles: async () => ({ profiles: new Map(), complete: new Map(), builtFrom: new Map(), available: true, error: null }) }));
vi.mock("@/lib/home/cached", () => ({
  getMatchBoard: async () => {
    if (world.board instanceof Error) throw world.board;
    return world.board;
  },
}));
vi.mock("@/lib/outreach/match-queries", () => ({ loadMatchBoard: async () => world.board, loadReplyWindowDays: async () => world.window }));
vi.mock("@/lib/outreach/recipient-community", () => ({ loadRecipientCommunities: async () => ({ people: world.communities, communities: new Map() }) }));
vi.mock("@/lib/outreach/send", () => ({ quarterSendCounts: async (_db: unknown, teamId: string, ids: string[]) => (world.countAsks.push([teamId, ids]), world.counts) }));

import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TEAM, FIXTURE_TODAY, FIXTURE_VIEWER } from "@/lib/orbit/fixtures/data";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import type { PageFacts } from "@/lib/orbit/opportunity/model";
import { loadComposer, loadWriteFacts } from "@/lib/orbit/write/load";
import { DEFAULT_PERSONAL_LINE } from "@/lib/outreach/draft";

const NOTICE = FIXTURE_NOTICES.find((n) => n.key === "repair")!.id;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
const context = (over: Partial<OrbitContext> = {}): OrbitContext => ({ fixtures: false, team: { id: FIXTURE_TEAM.id, name: "An invented office", archived: false }, viewer: { id: FIXTURE_VIEWER.id, isAdmin: false }, calendar: "ucsf", routing: { days: 5, dayType: "business", holidayCalendar: "ucsf" }, communities: [], today: FIXTURE_TODAY, classicAvailable: true, isDefault: false, ...over });
const ask = (people: string[], over: Partial<OrbitContext> = {}) => loadWriteFacts(context(over), { opportunityId: NOTICE, people: people.map((k) => person(k).id) });

const noticeRow = (over: Record<string, unknown> = {}) => ({
  id: NOTICE,
  title: "Islet repair after autoimmune injury (R01 Clinical Trial Not Allowed)",
  agency: "National Institutes of Health",
  agency_code: "HHS-NIH11",
  opportunity_number: "RFA-XX-27-002",
  status: "posted",
  close_date: "2027-02-16",
  next_due: "2027-02-16",
  loi_due: null,
  standard_dates_apply: false,
  award_ceiling: 500000,
  activity_code: "R01",
  funding_instrument: "grant",
  receipt_cycles: [{ due: "2027-02-16", kind: "new" }],
  cycles_source: "nih_guide",
  expiration_date: null,
  forecasted: false,
  description: "An invented summary of what the notice funds.",
  raw_payload_json: null,
  guide_url: null,
  guide_fetch_status: null,
  source_system: "simpler",
  source_opportunity_id: null,
  ...over,
});

const directory = () => [
  { id: person("maya").id, full_name: "Maya Chen", last_name: " Chen ", email: " maya.chen@example.test ", research_community_id: null },
  { id: person("eli").id, full_name: "Eli Navarro", last_name: null, email: null, research_community_id: null },
  { id: person("theo").id, full_name: "Theo Shah", last_name: null, email: "theo.shah@example.test", research_community_id: null },
  { id: person("omar").id, full_name: "Omar Bell", last_name: "Bell", email: "omar.bell@example.test", research_community_id: null },
];

/** The invented repair page, with Maya shortlisted on the notice's Outreach item. */
function page(): PageFacts {
  const base = fixturePageFacts(NOTICE, { community: null, includeLeads: false })!;
  return {
    ...base,
    itemId: "item-1",
    people: base.people.map((p) => (p.id === person("maya").id ? { ...p, decision: { opportunityId: NOTICE, investigatorId: p.id, status: "confirmed", reason: null, scope: "pair", auto: false, resurfaceOn: null, verdictLabel: null }, recipient: { id: "rec-maya", status: "selected", removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null, contactedAt: null, repliedAt: null } } : p)) as PageFacts["people"],
  };
}

beforeEach(() => {
  world.tables = {
    investigators: directory(),
    teams: [{ id: FIXTURE_TEAM.id, name: "An invented office", signature: null, reply_to_email: null, per_investigator_limit: 3, sending_identity: null, sending_address: null, outreach_closing_line: null }],
    profiles: [{ id: FIXTURE_VIEWER.id, full_name: " Alex Rivera ", email: "alex.rivera@example.test", title: "Strategist" }],
    funding_opportunities: [noticeRow()],
    outreach_items: [{ id: "item-1", team_id: FIXTURE_TEAM.id, draft: {} }],
  };
  world.failing = {};
  world.reads = [];
  world.clients = 0;
  world.page = page();
  world.pageAsks = [];
  world.counts = new Map();
  world.countAsks = [];
  world.window = 10;
  world.communities = new Map();
  world.board = { rows: [] };
  delete process.env.RESEND_FROM_EMAIL;
});

describe("fixtures mode", () => {
  it("builds the invented composer and never opens a database", async () => {
    const c = await loadComposer(context({ fixtures: true }), { opportunityId: NOTICE, people: [person("maya").id, person("theo").id] });
    expect(c!.eyebrow).toBe("Write to 2 people");
    expect(c!.people.map((p) => p.email)).toEqual(["maya.chen@orbit-fixtures.test", "theo.shah@orbit-fixtures.test"]);
    expect(world.clients).toBe(0);
    expect(world.pageAsks).toEqual([]);
  });
  it("answers nothing for a notice the invented catalog does not hold", async () => {
    expect(await loadComposer(context({ fixtures: true }), { opportunityId: "00000000-0000-4000-8000-00000000ffff", people: [] })).toBeNull();
  });
});

describe("the live composer", () => {
  it("answers nothing when the page cannot be opened, or the notice row is gone", async () => {
    world.page = null;
    expect(await ask(["maya"])).toBeNull();
    expect(world.clients).toBe(0);
    world.page = page();
    world.tables.funding_opportunities = [];
    expect(await ask(["maya"])).toBeNull();
  });
  it("starts from the opportunity page's own records, for every community", async () => {
    const facts = (await ask(["maya"]))!;
    expect(facts.page).toBe(world.page);
    expect(world.pageAsks).toEqual([[NOTICE, null]]);
  });
  it("reads each person's address, last name and place, and how many messages they have had this quarter", async () => {
    world.counts = new Map([[person("maya").id, 1]]);
    world.communities = new Map([[person("maya").id, "ImmunoX"]]);
    const facts = (await ask(["maya", "eli", "theo"]))!;
    expect(facts.contacts.get(person("maya").id)).toEqual({ email: "maya.chen@example.test", lastName: "Chen", community: "ImmunoX", sentThisQuarter: 1, elsewhere: [], savedLine: null });
    expect(facts.contacts.get(person("eli").id)).toMatchObject({ email: null, lastName: "Navarro", sentThisQuarter: 0 });
    expect(facts.contacts.get(person("theo").id)).toMatchObject({ email: "theo.shah@example.test", lastName: "Shah", community: null });
  });
  it("counts messages with the sender's own function, for this team and the people on the notice only", async () => {
    await ask(["maya", "maya", "omar", "theo"]);
    expect(world.countAsks).toEqual([[FIXTURE_TEAM.id, [person("maya").id, person("theo").id]]]);
    const read = world.reads.find((r) => r.table === "investigators")!;
    expect(read.filters.id).toEqual([person("maya").id, person("theo").id]);
  });
  it("keeps someone who is not on the notice in the request, so the panel can say so", async () => {
    const c = (await loadComposer(context(), { opportunityId: NOTICE, people: [person("omar").id, person("maya").id] }))!;
    expect(c.leftOut).toEqual([{ name: "Someone who was asked for", reason: "is not listed on this notice." }]);
    expect(c.people.map((p) => p.firstName)).toEqual(["Maya"]);
  });
  it("takes the limit and the reply window from the team's own settings", async () => {
    world.window = 14;
    const facts = (await ask(["maya"]))!;
    expect(facts.team.limit).toBe(3);
    expect(facts.team.replyWindowDays).toBe(14);
    world.tables.teams![0]!.per_investigator_limit = null;
    expect((await ask(["maya"]))!.team.limit).toBe(2);
  });
  it("names the sender the way the send action does", async () => {
    process.env.RESEND_FROM_EMAIL = "Prospera <outreach@example.test>";
    const facts = (await ask(["maya"]))!;
    expect(facts.sender).toEqual({ name: "Alex Rivera", title: "Strategist", signoff: "Alex Rivera\nStrategist · Office of Collaborative Research", email: "alex.rivera@example.test" });
    expect(facts.team).toMatchObject({ sentAs: "Alex Rivera via Prospera", fromAddress: "outreach@example.test", replyTo: "alex.rivera@example.test" });
  });
  it("sends as the team, with replies to the team's address, when the team has chosen that", async () => {
    Object.assign(world.tables.teams![0]!, { sending_identity: "team_address", sending_address: "office@example.test", reply_to_email: "inbox@example.test", signature: "{sender name}\nAn invented office" });
    const facts = (await ask(["maya"]))!;
    expect(facts.team).toMatchObject({ sentAs: "An invented office", replyTo: "office@example.test" });
    expect(facts.sender.signoff).toBe("Alex Rivera\nAn invented office");
  });
  it("falls back to the product's name when the strategist's profile has none", async () => {
    world.tables.profiles = [];
    const facts = (await ask(["maya"]))!;
    expect(facts.sender).toMatchObject({ name: "Prospera", title: null, email: null });
    expect(facts.team.sentAs).toBe("Prospera via Prospera");
  });
  it("writes the notice's facts and card with the classic draft's own builders", async () => {
    const facts = (await ask(["maya"]))!;
    expect(facts.notice).toMatchObject({ sponsor: "NIH", number: "RFA-XX-27-002", shortTitle: "Islet repair after autoimmune injury", dueDate: "2027-02-16", ceilingPerYear: 500000, limited: true, cap: 1, routingDate: "2027-02-08" });
    expect(facts.card).toMatchObject({ number: "RFA-XX-27-002", title: "Islet repair after autoimmune injury", dueDate: "2027-02-16" });
    const read = world.reads.find((r) => r.table === "funding_opportunities")!;
    expect(read.columns).toContain("loi_due");
    expect(read.filters).toEqual({ id: NOTICE });
  });
  it("uses the team's own closing line, and still loads where that setting does not exist yet", async () => {
    world.tables.teams![0]!.outreach_closing_line = "  Write back and we will find a time.  ";
    expect((await ask(["maya"]))!.closingLine).toBe("Write back and we will find a time.");
    world.failing.teams = "missing closing line";
    delete world.tables.teams![0]!.outreach_closing_line;
    const facts = (await ask(["maya"]))!;
    expect(facts.closingLine).toBeNull();
    expect(facts.team.limit).toBe(3);
    expect(world.reads.filter((r) => r.table === "teams").slice(-2).map((r) => r.columns.includes("outreach_closing_line"))).toEqual([true, false]);
  });
  it("lists what else is open with each person, from the Outreach board, and nothing about this notice or anyone else", async () => {
    world.board = {
      rows: [
        { investigatorId: person("maya").id, opportunityId: NOTICE, noticeTitle: "This notice", view: { state: "ready" } },
        { investigatorId: person("maya").id, opportunityId: "another-notice", noticeTitle: "An invented other notice", view: { state: "replied_interested" } },
        { investigatorId: person("omar").id, opportunityId: "another-notice", noticeTitle: "An invented other notice", view: { state: "sent_waiting" } },
      ],
    };
    const facts = (await ask(["maya", "theo"]))!;
    expect(facts.contacts.get(person("maya").id)!.elsewhere).toEqual([{ title: "An invented other notice", state: "replied_interested" }]);
    expect(facts.contacts.get(person("theo").id)!.elsewhere).toEqual([]);
  });
  it("still loads when the board cannot be read", async () => {
    world.board = new Error("the board is unavailable");
    expect((await ask(["maya"]))!.contacts.get(person("maya").id)!.elsewhere).toEqual([]);
  });
  it("brings in a draft saved on the classic screen, and a saved line only for someone it was addressed to", async () => {
    world.tables.outreach_items![0]!.draft = { subject: "A saved subject", beats: { relevant: "A saved opening.", next: "A saved close." }, hooks: { "rec-maya": " A saved line for Maya. ", "rec-theo": "A line for someone else." }, to: ["rec-maya"] };
    const facts = (await ask(["maya", "theo"]))!;
    expect(facts.saved).toEqual({ subject: "A saved subject", relevant: "A saved opening.", know: null, next: "A saved close." });
    expect(facts.contacts.get(person("maya").id)!.savedLine).toBe("A saved line for Maya.");
    expect(facts.contacts.get(person("theo").id)!.savedLine).toBeNull();
    const read = world.reads.find((r) => r.table === "outreach_items")!;
    expect(read.filters).toEqual({ id: "item-1", team_id: FIXTURE_TEAM.id });
  });
  it("does not treat the old stock line as something the strategist wrote", async () => {
    world.tables.outreach_items![0]!.draft = { hooks: { "rec-maya": DEFAULT_PERSONAL_LINE }, to: ["rec-maya"] };
    expect((await ask(["maya"]))!.contacts.get(person("maya").id)!.savedLine).toBeNull();
  });
  it("reads no draft for a notice with no Outreach item", async () => {
    world.page = { ...page(), itemId: null };
    expect((await ask(["maya"]))!.saved).toBeNull();
    expect(world.reads.some((r) => r.table === "outreach_items")).toBe(false);
  });
  it("only reads", async () => {
    await loadComposer(context(), { opportunityId: NOTICE, people: [person("maya").id, person("theo").id] });
    expect(world.reads.map((r) => r.table).sort()).toEqual(["funding_opportunities", "investigators", "outreach_items", "profiles", "teams"]);
  });
  it("fails loudly when the directory cannot be read, and shows no partial message", async () => {
    world.failing.investigators = "permission denied";
    await expect(ask(["maya"])).rejects.toThrow("investigators: permission denied");
  });
});
