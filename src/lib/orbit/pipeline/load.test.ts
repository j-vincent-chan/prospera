/**
 * What the Pipeline is given: in fixtures mode (no database at all), and from
 * live records through a stand-in database that writes down every read and
 * can only read. The classic Calendar's loader is the real one here, so a
 * change to how it names its events fails this file.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Read = { table: string; columns: string; filters: Array<[op: string, column: string, value: unknown]> };

const world = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  /** A table whose read fails, with the message it fails with. A function decides by the columns asked for. */
  failing: {} as Record<string, string | ((columns: string) => string | null)>,
  reads: [] as Read[],
  board: null as unknown,
  boardAsks: [] as unknown[],
}));

/** A stand-in for the request's Supabase client. It filters on the columns its rows hold, and can only read. */
function fakeDb() {
  return {
    from(table: string) {
      let rows = [...(world.tables[table] ?? [])];
      let span: [number, number] | null = null;
      const read: Read = { table, columns: "", filters: [] };
      const result = () => {
        const fail = world.failing[table];
        const message = typeof fail === "function" ? fail(read.columns) : fail;
        if (message) return { data: null, error: { message } };
        return { data: span ? rows.slice(span[0], span[1] + 1) : rows, error: null };
      };
      const keep = (op: string, column: string, value: unknown, test: (v: unknown) => boolean) => {
        read.filters.push([op, column, value]);
        rows = rows.filter((r) => !(column in r) || test(r[column]));
        return q;
      };
      const q: Record<string, unknown> = {
        select(columns: string) {
          read.columns = columns;
          world.reads.push(read);
          return q;
        },
        eq: (column: string, value: unknown) => keep("eq", column, value, (v) => v === value),
        in: (column: string, values: unknown[]) => keep("in", column, values, (v) => values.includes(v)),
        is: (column: string, value: unknown) => keep("is", column, value, (v) => v === value),
        gte: (column: string, value: string) => keep("gte", column, value, (v) => String(v) >= value),
        lte: (column: string, value: string) => keep("lte", column, value, (v) => String(v) <= value),
        not(column: string, op: string, value: string) {
          read.filters.push([`not.${op}`, column, value]);
          if (op === "in") rows = rows.filter((r) => !value.includes(`"${String(r[column])}"`));
          return q;
        },
        order: () => q,
        limit: () => q,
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

vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => fakeDb() }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => null }));
vi.mock("@/lib/home/cached", () => ({
  getMatchBoard: async (opts: unknown) => {
    world.boardAsks.push(opts);
    if (world.board instanceof Error) throw world.board;
    return world.board;
  },
}));
vi.mock("@/lib/outreach/match-queries", () => ({ loadMatchBoard: async () => world.board }));

import { loadCalendarEvents } from "@/lib/calendar/queries";
import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { boardDates, calendarDates, endedFactsOf, liveFactsOf, loadPipeline, loadPipelineFacts, readPlaces, stepsOf, type PlaceRow } from "@/lib/orbit/pipeline/load";
import type { MatchState } from "@/lib/outreach/matches";

const TODAY = "2026-12-21";
const uid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TEAM = "team-1";
const ROUTING = { days: 5, dayType: "business", holidayCalendar: "ucsf" } as const;

const context = (over: Partial<OrbitContext> = {}): OrbitContext => ({ fixtures: false, team: { id: TEAM, name: "Team", archived: false }, viewer: { id: "user-1", isAdmin: false }, calendar: "ucsf", routing: ROUTING, communities: [{ id: "c-1", slug: "immunox", label: "ImmunoX" }], today: TODAY, classicAvailable: true, isDefault: false, ...over });

/** One notice in Outreach: its item and its notice row. */
function item(n: number, over: Record<string, unknown> = {}, notice: Record<string, unknown> = {}) {
  return {
    id: uid(300 + n),
    team_id: TEAM,
    opportunity_id: uid(100 + n),
    stage: "contacting",
    owner_id: null,
    next_action: null,
    next_action_date: null,
    funding_opportunities: { id: uid(100 + n), title: `Notice ${n}`, opportunity_number: null, agency_code: "HRSA", activity_code: null, close_date: null, next_due: null, receipt_cycles: null, cycles_source: null, standard_dates_apply: false, expiration_date: null, forecasted: false, status: "posted", loi_due: null, loi_note: null, ...notice },
    ...over,
  };
}

function place(n: number, itemN: number, over: Partial<PlaceRow> = {}): PlaceRow & { kind: string; removed_at: null } {
  return { id: uid(500 + n), item_id: uid(300 + itemN), investigator_id: uid(n), status: "contacted", replied_at: null, pursuit_stage: null, pursuit_outcome: null, pursuit_note: null, pursuit_changed_at: null, next_step: null, next_step_date: null, investigators: { full_name: `Person ${n}` }, kind: "person", removed_at: null, ...over };
}

function boardRow(n: number, itemN: number, state: MatchState, over: Record<string, unknown> = {}) {
  return { recipientId: uid(500 + n), itemId: uid(300 + itemN), investigatorId: uid(n), opportunityId: uid(100 + itemN), name: `Person ${n}`, noticeTitle: `Notice ${itemN}`, dueDate: "2027-02-05", routingDate: "2027-01-29", view: { state }, thread: [{ when: "Dec 10", kind: "sent", head: "Sent Dec 10", body: null }], stamps: { addedAt: "2026-12-01T17:00:00Z", contactedAt: "2026-12-10T17:00:00Z", repliedAt: null, pursuitChangedAt: null }, ...over };
}

const board = (rows: unknown[], over: Record<string, unknown> = {}) => ({ rows, counts: {}, filterCounts: {}, replyWindowDays: 10, ready: 0, draftHref: null, members: [], available: true, ...over });

beforeEach(() => {
  world.tables = {};
  world.failing = {};
  world.reads = [];
  world.board = board([]);
  world.boardAsks = [];
});

describe("fixtures mode", () => {
  it("answers without a database, and without asking for the board", async () => {
    const page = await loadPipeline(context({ fixtures: true, today: FIXTURE_TODAY }), null, "stage");
    expect(page.columns.map((c) => c.count)).toEqual([3, 2, 0, 0, 0]);
    expect(world.reads).toEqual([]);
    expect(world.boardAsks).toEqual([]);
  });

  it("adds the invented later stages only when asked to", async () => {
    const page = await loadPipeline(context({ fixtures: true, today: FIXTURE_TODAY }), null, "stage", { later: true });
    expect(page.columns.map((c) => c.count)).toEqual([3, 2, 1, 1, 2]);
    expect(page.parked.length).toBe(1);
  });
});

describe("the live board", () => {
  it("asks the Outreach board's own loader, for this team and this viewer", async () => {
    world.board = board([boardRow(1, 1, "sent_waiting")]);
    world.tables.outreach_items = [item(1)];
    world.tables.outreach_recipients = [place(1, 1)];
    await loadPipelineFacts(context(), null, "stage");
    expect(world.boardAsks).toEqual([{ teamId: TEAM, viewerId: "user-1", routing: ROUTING, today: TODAY }]);
  });

  it("places each row by the state the board gave it, so the counts are the board's", async () => {
    const states: MatchState[] = ["ready", "sent_waiting", "sent_no_reply", "bounced", "replied_interested", "replied_maybe", "replied_not_now", "pursuing", "submitted"];
    world.board = board(states.map((s, i) => boardRow(i + 1, 1, s)));
    world.tables.outreach_items = [item(1)];
    world.tables.outreach_recipients = states.map((_, i) => place(i + 1, 1));
    const page = await loadPipeline(context(), null, "stage");
    expect(page.columns.map((c) => [c.stage, c.count])).toEqual([["asked", 3], ["answered", 3], ["developing", 1], ["submitted", 1], ["outcome", 0]]);
    expect(page.notAsked).toBe(1);
    expect(page.columns.slice(0, 4).reduce((n, c) => n + c.count, 0) + page.notAsked).toBe(states.length);
  });

  it("reads only this team's notices, people only, and nothing that was removed", async () => {
    world.tables.outreach_items = [item(1), { ...item(2), team_id: "team-2" }];
    world.tables.outreach_recipients = [place(1, 1), { ...place(2, 1), kind: "community" }, { ...place(3, 1), removed_at: "2026-12-01T00:00:00Z" }, place(4, 2)];
    const places = (await readPlaces(fakeDb() as never, TEAM))!;
    expect(Array.from(places.items.keys())).toEqual([uid(301)]);
    expect(places.rows.map((r) => r.id)).toEqual([uid(501)]);
    const items = world.reads.find((r) => r.table === "outreach_items")!;
    expect(items.filters).toContainEqual(["eq", "team_id", TEAM]);
    const recipients = world.reads.find((r) => r.table === "outreach_recipients")!;
    expect(recipients.filters).toEqual(expect.arrayContaining([["in", "item_id", [uid(301)]], ["eq", "kind", "person"], ["is", "removed_at", null]]));
  });

  it("carries the match's own step and the board's thread onto its row", async () => {
    world.board = board([boardRow(1, 1, "sent_waiting")]);
    world.tables.outreach_items = [item(1)];
    world.tables.outreach_recipients = [place(1, 1, { next_step: " Look again ", next_step_date: "2026-12-24T00:00:00Z" })];
    const page = await loadPipeline(context(), null, "stage");
    const row = page.columns[0]!.rows[0]!;
    expect(row.next).toBe("Next: Look again, Dec 24");
    expect(row.step).toEqual({ text: "Look again", date: "2026-12-24" });
    expect(row.thread).toEqual([{ head: "Sent Dec 10", body: null }]);
    expect(row.wait).toBe("Waiting on Person, 11 days");
  });

  it("lists what the board leaves out: outcomes, closed, not for me, and parked", async () => {
    world.board = board([boardRow(1, 1, "sent_waiting")]);
    world.tables.outreach_items = [item(1), item(2, { stage: "parked" })];
    world.tables.outreach_recipients = [
      place(1, 1),
      place(2, 1, { pursuit_stage: "outcome", pursuit_outcome: "funded", pursuit_changed_at: "2026-11-20T17:00:00Z" }),
      place(3, 1, { pursuit_stage: "closed", pursuit_note: "Not this cycle.", pursuit_changed_at: "2026-12-02T17:00:00Z" }),
      place(4, 1, { status: "declined", replied_at: "2026-12-05T17:00:00Z" }),
      place(5, 1, { pursuit_stage: "parked", pursuit_changed_at: "2026-12-12T17:00:00Z" }),
      place(6, 2),
      // Someone the directory no longer names: there is no name to show, so no row.
      place(7, 1, { pursuit_stage: "closed", investigators: null }),
    ];
    const page = await loadPipeline(context(), null, "stage");
    expect(page.columns.find((c) => c.stage === "outcome")!.rows.map((r) => [r.name, r.stateWord, r.wait])).toEqual([
      ["Person 4", "Not for me", "They said it is not for them, Dec 5"],
      ["Person 3", "Closed", "Closed for this round, Dec 2"],
      ["Person 2", "Funded", "Recorded Nov 20"],
    ]);
    expect(page.parked.map((r) => r.name)).toEqual(["Person 5", "Person 6"]);
    // The one the board lists is not among them.
    expect(endedFactsOf((await readPlaces(fakeDb() as never, TEAM))!).map((e) => e.recipientId)).not.toContain(uid(501));
  });

  it("counts only the chosen community's people", async () => {
    world.board = board([boardRow(1, 1, "sent_waiting"), boardRow(2, 1, "pursuing")]);
    world.tables.outreach_items = [item(1)];
    world.tables.outreach_recipients = [place(1, 1), place(2, 1), place(3, 1, { pursuit_stage: "closed" })];
    world.tables.community_members = [{ community_id: "c-1", investigator_id: uid(2) }, { community_id: "c-2", investigator_id: uid(1) }];
    const page = await loadPipeline(context(), "immunox", "stage");
    expect(page.overline).toBe("Pipeline · ImmunoX");
    expect(page.columns.map((c) => c.count)).toEqual([0, 0, 1, 0, 0]);
    expect((await loadPipeline(context(), "not-a-community", "stage")).columns.map((c) => c.count)).toEqual([1, 0, 1, 0, 1]);
  });
});

describe("before the stage columns exist", () => {
  it("reads the rows without them, and offers nothing to move", async () => {
    world.board = board([boardRow(1, 1, "sent_waiting")], { available: false });
    world.tables.outreach_items = [item(1)];
    world.tables.outreach_recipients = [place(1, 1)];
    world.failing.outreach_recipients = (columns) => (columns.includes("pursuit_stage") ? 'column outreach_recipients.pursuit_stage does not exist' : null);
    const page = await loadPipeline(context(), null, "stage");
    expect(page.columns[0]!.count).toBe(1);
    expect(page.columns[0]!.rows[0]!.moves).toEqual([]);
    expect(page.notes).toEqual(["This database cannot hold a stage yet, so nothing can be moved from here."]);
    expect(world.reads.filter((r) => r.table === "outreach_recipients").map((r) => r.columns.includes("pursuit_stage"))).toEqual([true, false]);
  });
});

describe("when a read fails", () => {
  it("says the board could not be read, and lists nothing", async () => {
    world.board = new Error("statement timeout");
    world.tables.outreach_items = [item(1)];
    world.tables.outreach_recipients = [place(1, 1)];
    const page = await loadPipeline(context(), null, "dates");
    expect(page.notes).toEqual(["The Outreach records could not be read, so nothing is listed here."]);
    expect(page.columns.slice(0, 4).every((c) => c.count === 0)).toBe(true);
    expect(page.dates).toBeNull();
  });

  it("says the finished matches could not be read, and keeps the board's rows", async () => {
    world.board = board([boardRow(1, 1, "sent_waiting")]);
    world.failing.outreach_items = "permission denied";
    const page = await loadPipeline(context(), null, "stage");
    expect(page.columns[0]!.count).toBe(1);
    expect(page.notes).toEqual(["Finished and parked matches could not be read, so the Outcome column is empty."]);
    expect(await readPlaces(fakeDb() as never, TEAM)).toBeNull();
  });
});

describe("by date", () => {
  it("takes its notice dates from the classic Calendar's loader, in Orbit's words", async () => {
    world.tables.outreach_items = [
      // A sponsor date, so a routing day before it; a letter of intent; and the item's own next action.
      item(1, { next_action: "Call the program officer", next_action_date: "2027-01-08" }, { close_date: "2027-02-05", loi_due: "2027-01-15" }),
      // An NIH notice with no receipt dates published: only the day it expires.
      item(2, {}, { agency_code: "HHS-NIH11", expiration_date: "2027-03-01" }),
      // A notice nobody is moving on.
      item(3, {}, { close_date: "2027-02-10" }),
    ];
    world.tables.calendar_entries = [{ id: "e-1", team_id: TEAM, title: "Budget meeting", kind: "internal", date: "2027-01-12", notes: null, item_id: uid(301), opportunity_id: null, deleted_at: null }];
    world.tables.outreach_recipients = [place(1, 1), place(2, 2), place(3, 3, { status: "selected" })];
    world.board = board([boardRow(1, 1, "sent_waiting"), boardRow(2, 2, "pursuing"), boardRow(3, 3, "ready")]);

    // The coupling this guards: the kind of each event is read from the first part of its id.
    const events = await loadCalendarEvents(fakeDb() as never, TEAM, ROUTING, { from: TODAY, to: "2027-12-22" });
    const prefixes = new Set(events.filter((e) => e.itemId).map((e) => e.id.split("-")[0]));
    expect(Array.from(prefixes).sort()).toEqual(["expires", "loi", "manual", "next", "osr", "sponsor"]);
    const noticeOfItem = new Map([[uid(301), uid(101)], [uid(302), uid(102)], [uid(303), uid(103)]]);
    expect(calendarDates(events, noticeOfItem).length).toBe(events.filter((e) => e.itemId).length);

    const page = await loadPipeline(context(), null, "dates");
    expect(page.dates!.map((d) => [d.date, d.word, d.who, d.text])).toEqual([
      ["2027-01-08", "Next step", "Person 1", "Call the program officer"],
      ["2027-01-12", "Calendar entry", "Person 1", "Budget meeting"],
      ["2027-01-15", "Letter of intent", "Person 1", null],
      ["2027-01-29", "OSR routing", "Person 1", null],
      ["2027-02-05", "Sponsor date", "Person 1", null],
      ["2027-03-01", "Notice expires", "Person 2", null],
    ]);
    // The classic screens call the routing day internal. Orbit never does.
    expect(page.dates!.some((d) => d.word === "Internal deadline")).toBe(false);
  });

  it("adds the campus program's deadline, and a match's own step with a day", async () => {
    world.tables.outreach_items = [item(1, {}, { close_date: "2027-02-05" }), item(2, {}, { close_date: "2027-03-05" })];
    world.tables.outreach_recipients = [place(1, 1, { next_step: "Look again", next_step_date: "2026-12-18" }), place(2, 2)];
    world.tables.limited_submission_overlays = [{ opportunity_id: uid(101), internal_due: "2027-01-06", cap: 1, infoready_url: null, status: "published", deleted_at: null }];
    world.tables.limited_submission_checks = [{ team_id: TEAM, opportunity_id: uid(102), state: "known", reported_due: "2027-01-20", note: null, updated_by: null, updated_at: "2026-12-01T00:00:00Z" }];
    world.board = board([boardRow(1, 1, "sent_no_reply"), boardRow(2, 2, "replied_interested")]);
    const page = await loadPipeline(context(), null, "dates");
    expect(page.dates!.filter((d) => d.word === "Internal deadline").map((d) => [d.date, d.who])).toEqual([["2027-01-06", "Person 1"], ["2027-01-20", "Person 2"]]);
    expect(page.dates![0]).toMatchObject({ date: "2026-12-18", word: "Follow up", who: "Person 1", text: "Look again", past: true, when: "3 days ago" });
  });

  it("falls back to the board's own dates for a team with no routing rule", async () => {
    world.tables.outreach_items = [item(1, {}, { close_date: "2027-02-05" })];
    world.tables.outreach_recipients = [place(1, 1)];
    world.board = board([boardRow(1, 1, "sent_waiting", { routingDate: null })]);
    const page = await loadPipeline(context({ routing: null }), null, "dates");
    expect(page.dates!.map((d) => [d.date, d.word])).toEqual([["2027-02-05", "Sponsor date"]]);
    expect(world.reads.some((r) => r.table === "calendar_entries")).toBe(false);
  });

  it("reads no dates for the stage view", async () => {
    world.tables.outreach_items = [item(1)];
    world.tables.outreach_recipients = [place(1, 1)];
    world.board = board([boardRow(1, 1, "sent_waiting")]);
    const facts = await loadPipelineFacts(context(), null, "stage");
    expect(facts.dates).toBeNull();
    expect(world.reads.some((r) => ["calendar_entries", "limited_submission_overlays", "limited_submission_checks"].includes(r.table))).toBe(false);
  });
});

describe("the small pieces", () => {
  it("reads a board row as it is, with the state the board gave it", () => {
    const row = boardRow(1, 1, "replied_maybe", { stamps: { addedAt: null, contactedAt: "2026-12-10T17:00:00Z", repliedAt: "2026-12-15T17:00:00Z", pursuitChangedAt: null } });
    expect(liveFactsOf(row as never, { text: "Send the budget", date: null })).toEqual({ recipientId: uid(501), opportunityId: uid(101), investigatorId: uid(1), name: "Person 1", title: "Notice 1", state: "replied_maybe", contactedAt: "2026-12-10T17:00:00Z", repliedAt: "2026-12-15T17:00:00Z", stageChangedAt: null, due: "2027-02-05", step: { text: "Send the budget", date: null }, thread: [{ head: "Sent Dec 10", body: null }] });
    // A row from before the board carried its days.
    expect(liveFactsOf({ ...row, stamps: undefined } as never, null)).toMatchObject({ contactedAt: null, repliedAt: null, stageChangedAt: null });
  });

  it("keeps only steps with words", () => {
    expect(Array.from(stepsOf([place(1, 1, { next_step: "  ", next_step_date: "2027-01-05" }), place(2, 1, { next_step: "Call", next_step_date: null })]))).toEqual([[uid(502), { text: "Call", date: null }]]);
  });

  it("leaves out a calendar event that is not on one of the team's notices", () => {
    const event = (id: string, itemId: string | null) => ({ id, date: "2027-01-05", kind: "sponsor" as const, label: "", title: "Call — Notice", detail: "", href: "", itemId, manual: false });
    expect(calendarDates([event("internal-abc", null), event("sponsor-x-2027-01-05", "other-item"), event("unknown-x", uid(301)), event("next-x", uid(301))], new Map([[uid(301), uid(101)]]))).toEqual([{ date: "2027-01-05", kind: "step", opportunityId: uid(101), text: "Call" }]);
  });

  it("reads the board's own dates", () => {
    expect(boardDates([{ opportunityId: uid(101), dueDate: "2027-02-05", routingDate: "2027-01-29" }, { opportunityId: uid(102), dueDate: null, routingDate: null }])).toEqual([{ date: "2027-02-05", kind: "sponsor", opportunityId: uid(101) }, { date: "2027-01-29", kind: "routing", opportunityId: uid(101) }]);
  });
});
