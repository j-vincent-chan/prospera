/**
 * One opportunity's page from live records, through a stand-in database that
 * can only read and writes down every read. The fit loaders are stood in for
 * with what they return, so this checks what Orbit does with their answers:
 * the same people, the same tiers, the same decisions as the classic screens.
 *
 * Every person and notice here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  failing: {} as Record<string, string>,
  reads: [] as Array<{ table: string; columns: string; filters: Record<string, unknown> }>,
  clients: 0,
  engine: "fit-v3" as string,
  showLeads: false,
  fit: null as unknown,
  fitAsks: [] as Array<Record<string, unknown>>,
  poor: { available: true, rows: [] as unknown[], error: null as string | null },
  poorAsks: [] as unknown[],
  extra: { available: true, rows: [] as unknown[], error: null as string | null },
  extraAsks: [] as unknown[],
  overlay: null as unknown,
  overlayAsks: [] as unknown[],
  board: { rows: [] as unknown[] },
}));

/** A stand-in for the request's Supabase client. It filters on `eq` and `in` where the rows hold the column, and it can only read. */
function fakeDb() {
  world.clients += 1;
  return {
    from(table: string) {
      let rows = [...(world.tables[table] ?? [])];
      let span: [number, number] | null = null;
      const filters: Record<string, unknown> = {};
      const result = () => {
        const failed = world.failing[table];
        return failed ? { data: null, error: { message: failed } } : { data: span ? rows.slice(span[0], span[1] + 1) : rows, error: null };
      };
      const q: Record<string, unknown> = {
        select(columns: string) {
          world.reads.push({ table, columns, filters });
          return q;
        },
        eq(column: string, value: unknown) {
          filters[column] = value;
          rows = rows.filter((r) => !(column in r) || r[column] === value);
          return q;
        },
        neq(column: string, value: unknown) {
          rows = rows.filter((r) => !(column in r) || r[column] !== value);
          return q;
        },
        in(column: string, values: unknown[]) {
          filters[column] = values;
          rows = rows.filter((r) => values.includes(r[column]));
          return q;
        },
        is: () => q,
        not: () => q,
        order: () => q,
        limit: () => q,
        range(from: number, to: number) {
          span = [from, to];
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

vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => fakeDb() }));
vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => world.engine }));
vi.mock("@/lib/review/queries", () => ({ loadShowExploratory: async () => world.showLeads }));
vi.mock("@/lib/funding-opportunities/notice-fit", () => ({
  loadNoticeFit: async (_db: unknown, opts: Record<string, unknown>) => {
    world.fitAsks.push(opts);
    if (world.fit instanceof Error) throw world.fit;
    return world.fit;
  },
}));
vi.mock("@/lib/fit/results", () => ({
  loadFitListForNotice: async (_db: unknown, id: string, opts: unknown) => (world.poorAsks.push([id, opts]), world.poor),
  loadFitVerdictsForNoticeInvestigators: async (_db: unknown, id: string, ids: string[], opts: unknown) => (world.extraAsks.push([id, ids, opts]), world.extra),
}));
vi.mock("@/lib/fit/verdicts", () => ({ plainWhyLine: (row: { rationale?: { why?: string } }) => row.rationale?.why ?? "The record does not support it." }));
vi.mock("@/lib/institution/curated", () => ({ overlayForOpportunity: async (_db: unknown, id: string, opts: unknown) => (world.overlayAsks.push([id, opts]), world.overlay) }));
vi.mock("@/lib/home/cached", () => ({ getMatchBoard: async () => world.board }));
vi.mock("@/lib/outreach/draft-queries", () => ({
  firstEvidence: (refs: ReadonlyArray<{ kind: string; title: string; meta: string | null; resolved: boolean }>) => {
    const pick = refs.find((r) => r.resolved);
    return pick ? { kind: pick.kind, title: pick.title, meta: pick.meta, year: pick.meta?.match(/\b(19|20)\d{2}\b/)?.[0] ?? null } : null;
  },
}));
vi.mock("@/lib/outreach/match-queries", () => ({ loadMatchBoard: async () => world.board }));

import type { OrbitContext } from "@/lib/orbit/context";
import example from "@/lib/fit/v3/example.json";
import type { Reading, StoredAnswer } from "@/lib/fit/v3/reader";
import { readingRow } from "@/lib/fit/v3/readings";
import { earlyLookKey, noticeText } from "@/lib/fit/v3/early-look";
import { fitAccount } from "@/lib/orbit/opportunity/account";
import { FIXTURE_COMMUNITIES, FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TEAM, FIXTURE_TODAY, FIXTURE_VIEWER } from "@/lib/orbit/fixtures/data";
import { loadOpportunity, loadOpportunityFacts, RULED_OUT_LIMIT } from "@/lib/orbit/opportunity/load";
import { RULED_OUT_NOTE } from "@/lib/orbit/opportunity/model";

const NOTICE = "00000000-0000-4000-8000-00000000a001";
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
const context = (over: Partial<OrbitContext> = {}): OrbitContext => ({ fixtures: false, team: { id: FIXTURE_TEAM.id, name: "An invented office", archived: false }, viewer: { id: FIXTURE_VIEWER.id, isAdmin: false }, calendar: "ucsf", routing: { days: 5, dayType: "business", holidayCalendar: "ucsf" }, communities: FIXTURE_COMMUNITIES.map((c) => ({ ...c })), today: FIXTURE_TODAY, classicAvailable: true, isDefault: false, ...over });

const noticeRow = (over: Record<string, unknown> = {}) => ({
  id: NOTICE,
  title: "An invented notice about islet immunity",
  agency: "National Institutes of Health",
  agency_code: "HHS-NIH11",
  opportunity_number: "RFA-XX-27-001",
  status: "posted",
  close_date: "2027-02-16",
  next_due: "2027-02-16",
  loi_due: null,
  standard_dates_apply: false,
  award_ceiling: 500000,
  activity_code: "R01",
  activity_title: null,
  funding_instrument: "grant",
  receipt_cycles: [{ due: "2027-02-16", kind: "new" }],
  cycles_source: "nih_guide",
  expiration_date: null,
  forecasted: false,
  clinical_trial_mode: null,
  rd_investigator_tags: null,
  opens: null,
  nih_ic_tokens: ["NIDDK"],
  description: "An invented summary of what the notice funds.",
  guide_sections: null,
  raw_payload_json: null,
  guide_url: null,
  guide_fetch_status: null,
  source_system: "simpler",
  source_opportunity_id: null,
  ...over,
});

/** One match as `loadNoticeFit` returns it, with only what the page reads. */
const match = (key: string, fitTier: "strong" | "moderate" | "exploratory", over: Record<string, unknown> = {}) => ({
  investigatorId: person(key).id,
  fullName: person(key).name,
  department: "An invented department",
  tier: fitTier,
  fitTier,
  score: 0.5,
  why: `A reason for ${key}.`,
  verdicts: { label: fitTier, reason: `The assessment’s reason for ${key}`, eligibility: { text: "Likely eligible", tone: "ok" }, caveat: { text: `The gap for ${key}`, tone: "caution" } },
  disclosure: { why: "", gaps: [], items: [{ id: "pub:1", title: `A paper by ${key}`, source: "PubMed", href: "https://pubmed.ncbi.nlm.nih.gov/1/" }] },
  ...over,
});
const fitOf = (matches: unknown[], state = "ok") => ({ engine: "fit-v3", state, matches, total: matches.length, profilesDegraded: false, assessedAt: null, assessedGuideHash: null, coverage: null });
const directory = (...keys: string[]) => keys.map((k) => ({ id: person(k).id, full_name: person(k).name, home_department: "An invented department", rank: "Associate Professor", research_community_id: null, do_not_contact_at: null }));

beforeEach(() => {
  world.tables = { funding_catalog: [noticeRow()], investigators: directory("maya", "theo", "eli", "sana", "omar", "ines"), profiles: [{ id: FIXTURE_VIEWER.id, full_name: "An invented strategist" }] };
  world.failing = {};
  world.reads = [];
  world.clients = 0;
  world.engine = "fit-v3";
  world.showLeads = false;
  world.fit = fitOf([match("maya", "strong"), match("theo", "moderate"), match("eli", "moderate")]);
  world.fitAsks = [];
  world.poor = { available: true, rows: [], error: null };
  world.poorAsks = [];
  world.extra = { available: true, rows: [], error: null };
  world.extraAsks = [];
  world.overlay = null;
  world.overlayAsks = [];
  world.board = { rows: [] };
});

const load = (over: Partial<OrbitContext> = {}, community: string | null = null) => loadOpportunity(context(over), NOTICE, community);

describe("fixtures mode", () => {
  it("builds the invented page and makes no client", async () => {
    const page = await loadOpportunity(context({ fixtures: true }), FIXTURE_NOTICES[0]!.id, null);
    expect(page?.title).toBe(FIXTURE_NOTICES[0]!.title);
    expect(world.clients).toBe(0);
    expect(world.fitAsks).toEqual([]);
  });
  it("has no page for an id the invented catalog does not hold", async () => {
    expect(await loadOpportunity(context({ fixtures: true }), NOTICE, null)).toBeNull();
  });
});

describe("which notice", () => {
  it("answers null for something that is not an id, without reading", async () => {
    expect(await loadOpportunity(context(), "not-an-id", null)).toBeNull();
    expect(world.reads).toEqual([]);
  });
  it("answers null when there is no such notice", async () => {
    world.tables.funding_catalog = [];
    expect(await load()).toBeNull();
    expect(world.fitAsks).toEqual([]);
  });
  it("gives the notice's facts from its stored fields", async () => {
    const page = (await load())!;
    expect(page.title).toBe("An invented notice about islet immunity");
    expect(page.eyebrow).toContain("Targeted");
    expect(page.lead).toBe("An invented summary of what the notice funds.");
    expect(page.facts).toContain("Up to $500,000");
    expect(page.facts.join(" | ")).toContain("Sponsor date Feb 16");
    expect(page.facts.join(" | ")).toContain("OSR routing Feb 8");
    expect(page.links.classic).toBe(`/opportunities/${NOTICE}`);
  });
  it("names a standing announcement and a team award only from stored fields", async () => {
    world.tables.funding_catalog = [noticeRow({ standard_dates_apply: true, opportunity_number: "PAR-XX-27-002", activity_code: "P01" })];
    const page = (await load())!;
    expect(page.eyebrow).toContain("Standing announcement");
    expect(page.eyebrow).toContain("Team award");
    expect(page.eyebrow).not.toContain("Targeted");
  });
  it("calls a program announcement targeted when its stored scope says it asks for something of its own", async () => {
    world.tables.funding_catalog = [noticeRow({ opportunity_number: "PAR-XX-27-072", announcement_scope: "broad_targeted" })];
    expect((await load())!.eyebrow).toContain("Targeted");
    world.tables.funding_catalog = [noticeRow({ opportunity_number: "PAR-XX-27-072", announcement_scope: "eligibility" })];
    expect((await load())!.eyebrow).not.toContain("Targeted");
  });
  it("names a parent announcement by its stored scope, and never calls it targeted", async () => {
    world.tables.funding_catalog = [noticeRow({ opportunity_number: "RFA-XX-27-001", announcement_scope: "parent" })];
    const page = (await load())!;
    expect(page.eyebrow).toContain("Parent announcement");
    expect(page.eyebrow).not.toContain("Targeted");
  });
});

describe("the same people and the same tiers as the classic screens", () => {
  it("asks for the people in range the way Discover's notice view does", async () => {
    await load();
    expect(world.fitAsks).toEqual([{ opportunityId: NOTICE, statusBucket: "open", fitEngine: "fit-v3", limit: 500, exploratoryCap: expect.any(Number), audience: "strategist", mode: "verdicts" }]);
  });
  it("follows the person's own switch for possible leads", async () => {
    await load();
    const off = world.fitAsks[0]!.exploratoryCap as number;
    world.showLeads = true;
    await load();
    const on = world.fitAsks[1]!.exploratoryCap as number;
    expect(off).toBe(0);
    expect(on).toBeGreaterThan(0);
  });
  it("lists exactly the people the fit loader returned, in its order, each with its own tier in Orbit's words", async () => {
    const matches = [match("maya", "strong"), match("theo", "strong"), match("eli", "moderate"), match("sana", "moderate"), match("omar", "exploratory")];
    world.fit = fitOf(matches);
    const page = (await load())!;
    const word = { strong: "close_fit", moderate: "worth_checking", exploratory: "possible_lead" } as const;
    expect(page.people.rows.map((r) => [r.id, r.tier])).toEqual(matches.map((m) => [m.investigatorId, word[m.fitTier]]));
    expect(page.people.heading).toBe("Five people in range");
  });
  it("shows the assessment's own reason, gap and cited records, and nothing of its own", async () => {
    const maya = (await load())!.people.rows[0]!;
    expect(maya.why).toBe("The assessment’s reason for maya.");
    expect(maya.evidence.against).toContain("The gap for maya.");
    expect(maya.evidence.cited).toEqual([{ title: "A paper by maya", meta: null, kind: "paper", kindWord: "Paper", href: "https://pubmed.ncbi.nlm.nih.gov/1/" }]);
    expect(maya.label).toBe("strong");
  });
  it("says eligibility is not settled when the assessment could not settle it", async () => {
    world.fit = fitOf([match("maya", "moderate", { verdicts: { label: "moderate", reason: "A reason", eligibility: { text: "Verification needed", tone: "caution" }, caveat: { text: "A gap", tone: "caution" } } })]);
    const maya = (await load())!.people.rows[0]!;
    expect(maya.tierNote).toBe("Eligibility not settled");
    expect(maya.evidence.against).toContain("Eligibility is not settled: Verification needed.");
  });
  it("lists stored Poor grades as ruled out, with the assessment's reason, and says when there are more", async () => {
    world.poor = { available: true, rows: [{ investigator_id: person("omar").id, tier: "poor", rationale: { why: "The study design differs." } }], error: null };
    const page = (await load())!;
    expect(world.poorAsks).toEqual([[NOTICE, { engine: "fit-v3", tiers: ["poor"], limit: RULED_OUT_LIMIT + 1 }]]);
    expect(page.ruledOut).toEqual({ rows: [{ id: person("omar").id, name: person("omar").name, reason: "The study design differs.", considered: null }], more: false, note: RULED_OUT_NOTE });
    // What brought the person up is in the stored answer, which is read for the people listed and nobody else.
    expect(world.extraAsks).toEqual([[NOTICE, [person("omar").id], { engine: "fit-v3", tiers: ["poor"] }]]);
    world.extra = { available: true, rows: [{ investigator_id: person("omar").id, tier: "poor", components: { v3: { answer: { reason: "The study design differs.", capability: "Cohort studies of diabetes onset in children", record_ids: [] }, citations: {} } } }], error: null };
    expect((await load())!.ruledOut.rows[0]!.considered).toBe("Cohort studies of diabetes onset in children.");
    world.extra = { available: true, rows: [], error: null };

    world.tables.investigators = [...directory("maya", "theo", "eli"), ...Array.from({ length: RULED_OUT_LIMIT + 1 }, (_, i) => ({ id: `p-${i}`, full_name: `Invented person ${i}`, home_department: null, rank: null, research_community_id: null, do_not_contact_at: null }))];
    world.poor = { available: true, rows: Array.from({ length: RULED_OUT_LIMIT + 1 }, (_, i) => ({ investigator_id: `p-${i}`, tier: "poor", rationale: { why: "x" } })), error: null };
    const many = (await load())!;
    expect(many.ruledOut.rows.length).toBe(RULED_OUT_LIMIT);
    expect(many.ruledOut.more).toBe(true);
  });
});

describe("one set of facts", () => {
  const decision = (key: string, status: string, over: Record<string, unknown> = {}) => ({ opportunity_id: NOTICE, investigator_id: person(key).id, status, reason: null, scope: "pair", auto: false, resurface_on: null, verdict_label: "moderate", decided_by: "someone", decided_at: "2026-12-20T00:00:00Z", previous_status: null, previous_by: null, previous_at: null, ...over });

  it("reads the team's decisions on this notice only, with the columns Discover reads", async () => {
    await load();
    const read = world.reads.find((r) => r.table === "fit_match_decisions")!;
    expect(read.filters).toEqual({ team_id: FIXTURE_TEAM.id, opportunity_id: NOTICE });
    expect(read.columns).toContain("resurface_on");
  });
  it("shows a match set aside in Discover as set aside here, with its reason and a way back", async () => {
    world.tables.fit_match_decisions = [decision("theo", "rejected", { reason: "already_funded" })];
    const page = (await load())!;
    expect(page.people.rows.map((r) => r.firstName)).toEqual(["Maya", "Eli"]);
    expect(page.put.map((r) => [r.firstName, r.stateWord, r.evidence.decide.back])).toEqual([["Theo", "Set aside", "Back to New"]]);
    expect(page.put[0]!.stateNote).toMatch(/^Reason: /);
  });
  it("shows a snooze from Discover until its day, then brings the match back", async () => {
    world.tables.fit_match_decisions = [decision("theo", "watch", { resurface_on: "2027-01-10" })];
    expect((await load())!.put.map((r) => [r.firstName, r.stateWord])).toEqual([["Theo", "Snoozed"]]);
    expect((await load({ today: "2027-01-10" }))!.put).toEqual([]);
  });
  it("shows someone shortlisted in Discover as shortlisted, first, with the way to write in Outreach", async () => {
    world.tables.fit_match_decisions = [decision("eli", "confirmed")];
    world.tables.outreach_items = [{ id: "item-1", team_id: FIXTURE_TEAM.id, opportunity_id: NOTICE }];
    world.tables.outreach_recipients = [{ id: "rec-1", item_id: "item-1", kind: "person", investigator_id: person("eli").id, status: "selected", contacted_at: null, replied_at: null, pursuit_stage: null, pursuit_outcome: null }];
    const page = (await load())!;
    expect(page.people.rows[0]).toMatchObject({ firstName: "Eli", stateWord: "Shortlisted", next: { kind: "write", mode: "first", label: "Write", primary: true }, select: true });
    expect(page.people.rows[0]!.evidence.decide).toEqual({ shortlist: false, snooze: false, setAside: false, back: "Undo shortlist" });
  });
  it("reads a contact recorded as made outside Prospera from the count of messages Prospera sent, which is none", async () => {
    world.tables.fit_match_decisions = [decision("eli", "confirmed")];
    world.tables.outreach_items = [{ id: "item-1", team_id: FIXTURE_TEAM.id, opportunity_id: NOTICE }];
    const place = { id: "rec-1", item_id: "item-1", kind: "person", investigator_id: person("eli").id, status: "contacted", contacted_at: "2026-12-18T20:00:00.000Z", replied_at: null, pursuit_stage: null, pursuit_outcome: null };
    world.tables.outreach_recipients = [{ ...place, contact_count: 0 }];
    const outside = (await load())!.people.rows.find((r) => r.firstName === "Eli")!;
    expect(outside.stateWord).toBe("Asked");
    expect(outside.stateNote).toContain("contacted outside Prospera");
    expect(outside.evidence).toMatchObject({ undoOutside: true, recordOutside: false });
    world.tables.outreach_recipients = [{ ...place, contact_count: 1 }];
    const sent = (await load())!.people.rows.find((r) => r.firstName === "Eli")!;
    expect(sent.stateNote).not.toContain("outside Prospera");
    expect(sent.evidence.undoOutside).toBe(false);
  });
  it("shows where a conversation in Outreach stands, with what was said, and offers no decision on it", async () => {
    world.tables.outreach_items = [{ id: "item-1", team_id: FIXTURE_TEAM.id, opportunity_id: NOTICE }];
    world.tables.outreach_recipients = [{ id: "rec-2", item_id: "item-1", kind: "person", investigator_id: person("maya").id, status: "replied_interested", contacted_at: "2026-12-15T17:00:00Z", replied_at: "2026-12-19T17:00:00Z", pursuit_stage: null, pursuit_outcome: null }];
    world.board = { rows: [{ opportunityId: NOTICE, investigatorId: person("maya").id, thread: [{ when: "2026-12-15T17:00:00Z", kind: "sent", head: "Dec 15 · you sent", body: "An invented subject" }] }, { opportunityId: "another", investigatorId: person("maya").id, thread: [{ when: "x", kind: "sent", head: "Another notice", body: null }] }] };
    const maya = (await load())!.people.rows.find((r) => r.firstName === "Maya")!;
    expect(maya.stateWord).toBe("Interested");
    expect(maya.stateNote).toBe("Waiting on you, 2 days");
    expect(maya.next).toEqual({ kind: "write", mode: "reply", label: "Reply", primary: true });
    expect(maya.evidence.outreachHref).toBe("/outreach?item=item-1");
    expect(maya.evidence.conversation).toEqual([{ head: "Dec 15 · you sent", body: "An invented subject" }]);
    expect(maya.evidence.decide).toEqual({ shortlist: false, snooze: false, setAside: false, back: null });
  });
  it("offers no decision where the decisions table is not there", async () => {
    world.failing.fit_match_decisions = 'relation "fit_match_decisions" does not exist';
    const page = (await load())!;
    expect(page.canDecide).toBe(false);
    expect(page.people.rows.every((r) => r.next === null)).toBe(true);
  });
  it("marks do-not-contact from the profile, and offers no Shortlist", async () => {
    world.tables.investigators = directory("maya", "theo", "eli").map((p) => (p.id === person("theo").id ? { ...p, do_not_contact_at: "2026-11-01T00:00:00Z" } : p));
    const theo = (await load())!.people.rows.find((r) => r.firstName === "Theo")!;
    expect(theo.next).toBeNull();
    expect(theo.stateNote).toBe("Do not contact · on the profile");
  });
});

describe("a pair with no assessment", () => {
  beforeEach(() => {
    world.tables.outreach_items = [{ id: "item-1", team_id: FIXTURE_TEAM.id, opportunity_id: NOTICE }];
    world.tables.outreach_recipients = [{ id: "rec-3", item_id: "item-1", kind: "person", investigator_id: person("omar").id, status: "contacted", contacted_at: "2026-12-18T17:00:00Z", replied_at: null, pursuit_stage: null, pursuit_outcome: null }];
  });

  it("says so and shows no tier for someone the office wrote to whom nothing was read against", async () => {
    const page = (await load())!;
    expect(world.extraAsks).toEqual([[NOTICE, [person("omar").id], { engine: "fit-v3" }]]);
    const omar = page.people.rows.find((r) => r.firstName === "Omar")!;
    expect(omar.tier).toBe("not_assessed");
    expect(omar.why).toBe("Not assessed against this notice.");
    expect(omar.stateWord).toBe("Asked");
    expect(omar.evidence.decide).toEqual({ shortlist: false, snooze: false, setAside: false, back: null });
  });
  it("does not call that person ruled out: only a stored Poor grade is", async () => {
    expect((await load())!.ruledOut.rows).toEqual([]);
    world.extra = { available: true, rows: [{ investigator_id: person("omar").id, tier: "poor", rationale: { why: "The topic differs." } }], error: null };
    const omar = (await load())!.people.rows.find((r) => r.firstName === "Omar")!;
    expect(omar.tier).toBe("ruled_out");
    expect(omar.stateWord).toBe("Asked");
  });
  it("says nobody has been read against an open notice with no results, which is not the same as nobody fitting", async () => {
    world.fit = fitOf([], "unscored");
    const page = (await load())!;
    expect(page.people.heading).toBe("Not assessed yet");
    expect(page.canDecide).toBe(false);
  });
});

describe("when there is nothing to read", () => {
  it("says matching is not set up under the legacy engine, and asks no fit loader", async () => {
    world.engine = "legacy";
    const page = (await load())!;
    expect(page.people.heading).toBe("Matching is not set up");
    expect(world.fitAsks).toEqual([]);
    expect(world.poorAsks).toEqual([]);
    expect(world.reads.some((r) => r.table === "fit_match_decisions")).toBe(false);
  });
  it("says so when the results cannot be read, and still shows the notice", async () => {
    world.fit = new Error("statement timeout");
    const page = (await load())!;
    expect(page.people.heading).toBe("The assessments could not be read");
    expect(page.title).toBe("An invented notice about islet immunity");
  });
  it("says a closed notice is not assessed", async () => {
    world.tables.funding_catalog = [noticeRow({ status: "closed", close_date: "2026-11-01", next_due: null })];
    world.fit = fitOf([], "closed");
    expect((await load())!.people.heading).toBe("Not assessed");
    expect(world.poorAsks).toEqual([]);
  });
});

describe("the campus process", () => {
  const check = (over: Record<string, unknown> = {}) => ({ team_id: FIXTURE_TEAM.id, opportunity_id: NOTICE, state: "known", reported_due: "2027-01-12", note: null, updated_by: FIXTURE_VIEWER.id, updated_at: "2026-12-18T18:00:00Z", ...over });
  const overlay = (over: Record<string, unknown> = {}) => ({ status: "published", internalIso: "2027-01-20", overlay: { cap: 1, infoready_url: "https://ucsf.infoready4.com/#competitionDetail/1" }, ...over });

  it("shows no block where neither a record nor the notice's words say it is limited", async () => {
    const page = (await load())!;
    expect(page.campus.block).toBeNull();
    expect(page.eyebrow).not.toMatch(/institution|Limited/);
  });
  it("asks for the overlay as anyone would see it, never as a curator", async () => {
    await load({ viewer: { id: FIXTURE_VIEWER.id, isAdmin: true } });
    expect(world.overlayAsks).toEqual([[NOTICE, { today: FIXTURE_TODAY, viewerId: null, viewerIsCurator: false }]]);
  });
  it("lets a published overlay win over the team's own record", async () => {
    world.overlay = overlay();
    world.tables.limited_submission_checks = [check()];
    const page = (await load())!;
    expect(page.campus.block).toMatchObject({ basis: "published", step: "known", internalDue: "2027-01-20", record: null });
    expect(page.eyebrow).toContain("One per institution");
    expect(page.facts.some((f) => /^Internal deadline Jan 20/.test(f))).toBe(true);
    expect(JSON.stringify(page)).not.toContain("Jan 12");
  });
  it("uses the team's date where the overlay gives none", async () => {
    world.overlay = overlay({ internalIso: null });
    world.tables.limited_submission_checks = [check()];
    const page = (await load())!;
    expect(page.campus.block).toMatchObject({ basis: "published", step: "known", internalDue: "2027-01-12" });
    expect(page.campus.block!.recorded).toMatch(/^Recorded by you, Dec 18\.$/);
  });
  it("gives a draft overlay no say", async () => {
    world.overlay = overlay({ status: "draft" });
    expect((await load())!.campus.block).toBeNull();
  });
  it("names who recorded the team's answer when it was a teammate", async () => {
    world.tables.limited_submission_checks = [check({ updated_by: "teammate-1", state: "asked", reported_due: null })];
    world.tables.profiles = [...world.tables.profiles!, { id: "teammate-1", full_name: "An invented teammate" }];
    const block = (await load())!.campus.block!;
    expect(block.step).toBe("asked");
    expect(block.body).toContain("An invented teammate");
  });
  it("reads the notice's own words only where no published record says it is limited", async () => {
    const sections = [{ part: 2, section: "III", heading: "Eligibility", text: "Only one application per institution is allowed." }];
    world.tables.funding_catalog = [noticeRow({ guide_sections: sections })];
    const page = (await load())!;
    expect(page.campus.block).toMatchObject({ basis: "notice", step: "not_asked", canDismiss: true });
    expect(page.campus.block!.quote?.sentence).toBe("Only one application per institution is allowed.");
    expect(page.eyebrow).not.toContain("institution");
    expect(page.campus.ask?.to).toBe("limitedsubmissions@ucsf.edu");
    expect(page.campus.ask?.body).toContain("An invented strategist");

    world.overlay = overlay();
    expect((await load())!.campus.block!.quote).toBeNull();
  });
  it("does not read NIH's standard sentence as a limit", async () => {
    world.tables.funding_catalog = [noticeRow({ guide_sections: [{ part: 2, section: "III", heading: "Eligibility", text: "Applicant organizations may submit more than one application, provided that each application is scientifically distinct." }] })];
    expect((await load())!.campus.block).toBeNull();
  });
  it("respects a teammate's 'Not limited'", async () => {
    world.tables.funding_catalog = [noticeRow({ guide_sections: [{ part: 2, section: "III", heading: "Eligibility", text: "Only one application per institution is allowed." }] })];
    world.tables.limited_submission_checks = [check({ state: "not_limited", reported_due: null })];
    const page = (await load())!;
    expect(page.campus.block).toBeNull();
    expect(page.campus.dismissed).toMatch(/^Marked as not a limited submission/);
  });
  it("reads as not asked, and still loads, before the migration is applied", async () => {
    world.failing.limited_submission_checks = 'Could not find the table "public.limited_submission_checks" in the schema cache';
    world.overlay = overlay({ internalIso: null });
    const page = (await load())!;
    expect(page.campus.block).toMatchObject({ basis: "published", step: "not_asked" });
  });
});

describe("the rest of the page", () => {
  it("puts an investigator who asked about the notice themselves above the table", async () => {
    world.tables.fit_consult_requests = [{ team_id: FIXTURE_TEAM.id, opportunity_id: NOTICE, investigator_id: person("ines").id, note: "Is this one for me?", status: "open", created_at: "2026-12-18T10:00:00Z" }];
    expect((await load())!.askedThemselves).toEqual([{ id: person("ines").id, line: `${person("ines").name} found this and asked about it, Dec 18.`, note: "Is this one for me?" }]);
  });
  it("takes the last funded year from the award record, and says when the record holds none", async () => {
    world.tables.investigator_nih_grants = [
      { id: 1, investigator_id: person("maya").id, fiscal_year: 2024, identity_status: "verified" },
      { id: 2, investigator_id: person("maya").id, fiscal_year: 2026, identity_status: "verified" },
      { id: 3, investigator_id: person("maya").id, fiscal_year: 2029, identity_status: "rejected" },
    ];
    const rows = (await load())!.people.rows;
    expect(rows.find((r) => r.firstName === "Maya")!.lastFunded).toBe("2026");
    expect(rows.find((r) => r.firstName === "Theo")!.lastFunded).toBe("None on record");
  });
  it("says the award record could not be read rather than that it holds nothing", async () => {
    world.failing.investigator_nih_grants = "statement timeout";
    expect((await load())!.people.rows.map((r) => r.lastFunded)).toEqual(["Could not be read", "Could not be read", "Could not be read"]);
  });
  describe("where People reads Atlas", () => {
    beforeEach(() => vi.stubEnv("ORBIT_PEOPLE_ATLAS", "1"));
    afterEach(() => vi.unstubAllEnvs());
    const word = async (name: string) => (await load())!.people.rows.find((r) => r.firstName === name)!.lastFunded;

    it("takes the year from Atlas and never from Prospera's own award record", async () => {
      world.tables.investigator_nih_grants = [{ id: 1, investigator_id: person("maya").id, fiscal_year: 2019, identity_status: "verified" }];
      world.tables.atlas_people_summary = [{ person_id: "x:1", investigator_id: person("maya").id, grants_checked_on: "2026-12-20", last_funded_year: 2026 }];
      expect(await word("Maya")).toBe("2026");
      expect(await word("Theo")).toBe("Not in Atlas yet");
      expect(world.reads.some((r) => r.table === "investigator_nih_grants")).toBe(false);
    });
    it("tells none on record from not loaded and not readable", async () => {
      world.tables.atlas_people_summary = [
        { person_id: "x:1", investigator_id: person("maya").id, grants_checked_on: "2026-12-20", last_funded_year: null },
        { person_id: "x:2", investigator_id: person("theo").id, grants_checked_on: null, last_funded_year: null },
      ];
      expect(await word("Maya")).toBe("None on record");
      expect(await word("Theo")).toBe("Not loaded yet");
      world.failing.atlas_people_summary = "statement timeout";
      expect(await word("Maya")).toBe("Could not be read");
    });
  });
  it("reads a second Outreach item for the same notice too, and keeps the furthest state", async () => {
    world.tables.outreach_items = [{ id: "item-1", team_id: FIXTURE_TEAM.id, opportunity_id: NOTICE }, { id: "item-2", team_id: FIXTURE_TEAM.id, opportunity_id: NOTICE }];
    world.tables.outreach_recipients = [
      { id: "rec-a", item_id: "item-1", kind: "person", investigator_id: person("maya").id, status: "contacted", contacted_at: "2026-12-15T17:00:00Z", replied_at: null },
      { id: "rec-b", item_id: "item-2", kind: "person", investigator_id: person("maya").id, status: "selected", contacted_at: null, replied_at: null },
      { id: "rec-c", item_id: "item-2", kind: "person", investigator_id: person("theo").id, status: "contacted", contacted_at: "2026-12-16T17:00:00Z", replied_at: null },
    ];
    const rows = (await load())!.people.rows;
    expect(rows.find((r) => r.firstName === "Maya")!.stateWord).toBe("Asked");
    expect(rows.find((r) => r.firstName === "Theo")!.stateWord).toBe("Asked");
    expect(rows.find((r) => r.firstName === "Theo")!.next).toEqual({ kind: "write", mode: "nudge", label: "Nudge", primary: false });
    expect(rows.find((r) => r.firstName === "Theo")!.evidence.outreachHref).toBe("/outreach?item=item-1");
  });
  it("keeps to one community when one is chosen", async () => {
    world.tables.community_members = [{ community_id: FIXTURE_COMMUNITIES[0]!.id, investigator_id: person("maya").id }];
    const page = (await load({}, FIXTURE_COMMUNITIES[0]!.slug))!;
    expect(page.people.rows.map((r) => r.firstName)).toEqual(["Maya"]);
    expect(page.people.heading).toBe(`One person in range in ${FIXTURE_COMMUNITIES[0]!.label}`);
  });
  it("shows the team's watch", async () => {
    expect((await load())!.watched).toBe(false);
    world.tables.opportunity_watches = [{ team_id: FIXTURE_TEAM.id, opportunity_id: NOTICE }];
    expect((await load())!.watched).toBe(true);
  });
  it("links nothing to the classic screens where they cannot open", async () => {
    world.tables.outreach_items = [{ id: "item-1", team_id: FIXTURE_TEAM.id, opportunity_id: NOTICE }];
    world.tables.outreach_recipients = [{ id: "rec-2", item_id: "item-1", kind: "person", investigator_id: person("maya").id, status: "contacted", contacted_at: "2026-12-15T17:00:00Z", replied_at: null }];
    const page = (await load({ classicAvailable: false }))!;
    expect(page.links.classic).toBeNull();
    expect(page.people.rows.find((r) => r.firstName === "Maya")!.evidence.outreachHref).toBeNull();
  });
  it("reads the day the strategist said to look again, and the first cited record for the line about why", async () => {
    world.tables.outreach_items = [{ id: "item-1", team_id: FIXTURE_TEAM.id, opportunity_id: NOTICE }];
    world.tables.outreach_recipients = [{ id: "rec-2", item_id: "item-1", kind: "person", investigator_id: person("maya").id, status: "contacted", contacted_at: "2026-12-15T17:00:00Z", replied_at: null, next_step_date: "2027-01-05" }];
    world.fit = fitOf([match("maya", "strong", { rationale: { evidence: [{ kind: "publication", title: "A paper by maya", meta: "An invented journal · 2025", resolved: true, prior: false }] } })]);
    const facts = (await loadOpportunityFacts(context(), NOTICE, null))!;
    expect(facts.people[0]!.recipient?.nextStepDate).toBe("2027-01-05");
    expect(facts.people[0]!.lead).toEqual({ kind: "publication", title: "A paper by maya", meta: "An invented journal · 2025", year: "2025" });
  });
  it("only ever reads", async () => {
    world.tables.fit_match_decisions = [];
    await load();
    // The stand-in throws on any write, so reaching here is the check. Every read names its table.
    expect(new Set(world.reads.map((r) => r.table))).toEqual(new Set(["funding_catalog", "outreach_items", "limited_submission_checks", "opportunity_watches", "fit_consult_requests", "fit_match_decisions", "investigators", "investigator_nih_grants", "fit_labels", "profiles", "fit_v3_readings"]));
  });
});

describe("the plain-English reading", () => {
  const answer = example.assessment as unknown as StoredAnswer;
  const v3 = { answer, citations: example.citations };
  const stored = (key: string, over: Record<string, unknown> = {}) => ({ ...readingRow({ investigator_id: person(key).id, opportunity_id: NOTICE }, answer, example.citations, example.reading as Reading, "Claude Opus (browser)"), ...over });
  const withAnswer = () => {
    world.fit = fitOf([match("maya", "strong"), match("theo", "moderate", { account: fitAccount(v3 as never) })]);
    world.extra = { available: true, rows: [{ investigator_id: person("theo").id, tier: "moderate", components: { v3 } }], error: null };
  };
  const theo = async () => (await load())!.people.rows.find((r) => r.firstName === "Theo")!.evidence;

  it("is shown for a pair whose reading was written from the answer on file, with the name put in and its records linked", async () => {
    withAnswer();
    world.tables.fit_v3_readings = [stored("theo")];
    const reading = (await theo()).reading!;
    expect(reading.question).toBe(`Is ${person("theo").name} a good fit for An invented notice about islet immunity?`);
    expect(reading.answer).toMatch(/^Theo is worth contacting\./);
    expect(reading.headings.reasons).toBe("Why Theo could be a strong match");
    expect(reading.reasons[0]).toMatchObject({ sources: "The notice, 2 NIH awards", quote: "“Projects should focus on one or more NIH-designated health disparity populations”" });
    expect(reading.reasons[1]!.cited[0]).toMatchObject({ kind: "paper", href: "https://pubmed.ncbi.nlm.nih.gov/00000073/" });
    expect(reading.stronger).toMatchObject({ tier: "close_fit", head: "Close fit if" });
    expect(reading.weaker).toMatchObject({ tier: "possible_lead", head: "Possible lead if" });
    // Only the people who have a reading are read again, and nothing is asked of the others.
    expect(world.extraAsks).toEqual([[NOTICE, [person("theo").id], { engine: "fit-v3" }]]);
  });
  it("is not shown once the answer on file is no longer the one it was written from", async () => {
    withAnswer();
    world.tables.fit_v3_readings = [stored("theo", { of: "0".repeat(24) })];
    const e = await theo();
    expect(e.reading).toBeNull();
    expect(e.account).not.toBeNull();
  });
  it("is not shown when a person's ruling shows a different grade from the answer's own", async () => {
    withAnswer();
    world.extra = { available: true, rows: [{ investigator_id: person("theo").id, tier: "strong", components: { v3 } }], error: null };
    world.tables.fit_v3_readings = [stored("theo")];
    expect((await theo()).reading).toBeNull();
  });
  it("leaves the page as it was where the readings cannot be read, and asks for nothing more where there are none", async () => {
    withAnswer();
    world.failing.fit_v3_readings = 'relation "public.fit_v3_readings" does not exist';
    const e = await theo();
    expect(e.reading).toBeNull();
    expect(e.account).not.toBeNull();
    expect(world.extraAsks).toEqual([]);
  });
  it("ignores a reading filed for someone who is not in range", async () => {
    withAnswer();
    world.tables.fit_v3_readings = [stored("omar")];
    await load();
    expect(world.extraAsks).toEqual([]);
  });
});

describe("early looks at a forecast", () => {
  const summaryKey = earlyLookKey(noticeText({ title: "An invented notice about islet immunity", agency: "National Institutes of Health", description: "An invented summary of what the notice funds." }));
  const look = (key: string, grade: string, over: Record<string, unknown> = {}) => ({ opportunity_id: NOTICE, investigator_id: person(key).id, grade, why: `An early reason for ${key}.`, notice_key: summaryKey, person_key: "b".repeat(24), at: "2026-12-18T09:00:00Z", ...over });
  const forecast = () => {
    world.tables.funding_catalog = [noticeRow({ status: "forecasted", forecasted: true, close_date: null, next_due: null, receipt_cycles: null })];
    world.fit = fitOf([], "unscored");
  };

  it("lists the people flagged on a forecast, with the look's own sentence, and counts everyone looked at", async () => {
    forecast();
    world.tables.forecast_early_looks = [look("maya", "Moderate"), look("sana", "Strong"), look("theo", "Poor"), look("eli", "Exploratory")];
    const facts = (await loadOpportunityFacts(context(), NOTICE, null))!;
    expect(facts.matching).toBe("unassessed");
    expect(facts.early).toEqual({
      looks: [
        { id: person("maya").id, name: person("maya").name, role: "An invented department · Associate Professor", grade: "Moderate", why: "An early reason for maya." },
        { id: person("sana").id, name: person("sana").name, role: "An invented department · Associate Professor", grade: "Strong", why: "An early reason for sana." },
      ],
      looked: 4,
      on: "2026-12-18T09:00:00Z",
      revised: false,
    });
    const page = (await load())!;
    expect(page.people.heading).toBe("People to watch when this opens");
    expect(page.early!.rows.map((r) => r.word)).toEqual(["Likely close fit", "May be worth checking"]);
    expect(page.canDecide).toBe(false);
  });
  it("asks for one notice's looks and nothing else", async () => {
    forecast();
    await load();
    const read = world.reads.find((r) => r.table === "forecast_early_looks")!;
    expect(read.columns).toBe("investigator_id, grade, why, notice_key, at");
    expect(read.filters).toEqual({ opportunity_id: NOTICE });
  });
  it("leaves out a person who is no longer in the directory", async () => {
    forecast();
    world.tables.investigators = directory("maya");
    world.tables.forecast_early_looks = [look("maya", "Strong"), look("sana", "Strong")];
    const facts = (await loadOpportunityFacts(context(), NOTICE, null))!;
    expect(facts.early!.looks.map((l) => l.name)).toEqual([person("maya").name]);
    expect(facts.early!.looked).toBe(2);
  });
  it("says when the sponsor's summary no longer reads as it did", async () => {
    forecast();
    world.tables.forecast_early_looks = [look("maya", "Strong", { notice_key: "c".repeat(24) })];
    expect((await loadOpportunityFacts(context(), NOTICE, null))!.early!.revised).toBe(true);
  });
  it("gives way to assessments: a notice with people in range shows none", async () => {
    world.tables.forecast_early_looks = [look("sana", "Strong")];
    const page = (await load())!;
    expect(page.early).toBeNull();
    expect((await loadOpportunityFacts(context(), NOTICE, null))!.early).toBeNull();
  });
  it("stands on a notice that has opened and has no assessment yet", async () => {
    world.fit = fitOf([], "unscored");
    world.tables.forecast_early_looks = [look("sana", "Strong")];
    expect((await load())!.people.heading).toBe("People flagged while this was a forecast");
  });
  it("shows the page as it was where the table is not there, or nothing is on file", async () => {
    forecast();
    expect((await load())!.people.heading).toBe("Not assessed yet");
    world.failing.forecast_early_looks = "Could not find the table 'public.forecast_early_looks' in the schema cache";
    const page = (await load())!;
    expect(page.people.heading).toBe("Not assessed yet");
    expect(page.early).toBeNull();
  });
  it("does not read them for a notice with assessments, a closed notice or a team with no assessments", async () => {
    await load();
    world.tables.funding_catalog = [noticeRow({ status: "closed", close_date: "2026-01-05", next_due: null })];
    await load();
    world.tables.funding_catalog = [noticeRow()];
    world.engine = "legacy";
    await load();
    expect(world.reads.filter((r) => r.table === "forecast_early_looks")).toEqual([]);
  });
});
