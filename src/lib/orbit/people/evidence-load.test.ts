/**
 * The evidence panel read for one person and one notice. A general NIH
 * notice's page recommends nobody, so the person's own stored answer is read
 * for it, and the panel offers nothing but reading. The notice page and the
 * database are stood in for; everyone here is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown> | null>, errors: {} as Record<string, string>, asked: [] as Array<{ table: string; filters: Record<string, unknown> }>, facts: null as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => "fit-v3" }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", () => ({ getCatalogIndex: async () => new Map() }));
vi.mock("@/lib/orbit/connections/load", () => ({ loadPapersTogether: async () => null }));
vi.mock("@/lib/orbit/opportunity/load", () => ({ loadOpportunityFacts: async () => world.facts }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const q = {
        select: () => q,
        eq: (column: string, value: unknown) => ((filters[column] = value), q),
        is: () => q,
        maybeSingle: async () => (world.asked.push({ table, filters }), world.errors[table] ? { data: null, error: { message: world.errors[table] } } : { data: world.tables[table] ?? null, error: null }),
      };
      return q;
    },
  }),
}));

import example from "@/lib/fit/v3/example.json";
import type { Reading, StoredAnswer } from "@/lib/fit/v3/reader";
import { readingRow } from "@/lib/fit/v3/readings";
import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_EXTRAS } from "@/lib/orbit/fixtures/catalog";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import { loadMatchEvidence } from "@/lib/orbit/people/profile-load";
import type { MatchEvidence } from "@/lib/orbit/people/raise-facts";

const context = { fixtures: false, team: { id: "team" }, today: "2026-12-21", calendar: "ucsf" } as unknown as OrbitContext;
const theo = FIXTURE_PEOPLE.find((p) => p.key === "theo")!;
const GENERAL = FIXTURE_EXTRAS.parents[0].id;
const answer = example.assessment as unknown as StoredAnswer;
const read = (opportunityId = GENERAL) => loadMatchEvidence(context, { investigatorId: theo.id, opportunityId });
const row = async () => ((await read()) as MatchEvidence).row;

beforeEach(() => {
  world.asked = [];
  world.errors = {};
  world.facts = fixturePageFacts(GENERAL, { community: null, includeLeads: false });
  world.tables = {
    fit_v3_ranked: { tier: answer.grade.toLowerCase(), eligibility_status: "Likely eligible", components: { v3: { answer, citations: example.citations } } },
    investigators: { full_name: theo.name, do_not_contact_at: null },
    fit_v3_readings: readingRow({ investigator_id: theo.id, opportunity_id: GENERAL }, answer, example.citations, example.reading as Reading, "Claude Opus (browser)") as unknown as Record<string, unknown>,
  };
});

describe("the evidence on a general NIH notice", () => {
  it("shows the plain-English reading where one is on file, and offers nothing to decide or send", async () => {
    const r = await row();
    expect(r.name).toBe(theo.name);
    expect(r.evidence.reading?.answer).toMatch(/^Theo is worth contacting\./);
    expect(r.evidence.decide).toEqual({ shortlist: false, snooze: false, setAside: false, back: null });
    expect([r.evidence.write, r.next]).toEqual([null, null]);
    expect(r.evidence.undecidable).toBe("Nothing is decided on a general NIH notice.");
  });
  it("reads only this pair, and only an answer stored as a general one", async () => {
    await row();
    const pair = { investigator_id: theo.id, opportunity_id: GENERAL };
    expect(world.asked.find((a) => a.table === "fit_v3_ranked")!.filters).toEqual({ ...pair, outreach_status: "Parent only" });
    expect(world.asked.find((a) => a.table === "fit_v3_readings")!.filters).toEqual(pair);
  });
  it("shows the assessment itself where there is no reading, or it cannot be read", async () => {
    world.tables.fit_v3_readings = null;
    expect((await row()).evidence).toMatchObject({ reading: null, account: { fits: expect.any(Array) } });
    world.errors.fit_v3_readings = "relation does not exist";
    expect((await row()).evidence.reading).toBeNull();
  });
  it("says eligibility is not settled when it is not", async () => {
    world.tables.fit_v3_ranked = { ...world.tables.fit_v3_ranked, eligibility_status: "Verification needed" };
    expect((await row()).tierNote).toBe("Eligibility not settled");
  });
  it("is unlisted where nothing is stored for the person", async () => {
    world.tables.fit_v3_ranked = null;
    expect(await read()).toBe("unlisted");
  });
  it("keeps what the notice's page offers someone the office already put on it in Outreach", async () => {
    const facts = world.facts as NonNullable<ReturnType<typeof fixturePageFacts>>;
    const rural = fixturePageFacts(FIXTURE_NOTICES.find((n) => n.key === "rural")!.id, { community: null, includeLeads: false })!;
    const asked = rural.people.find((p) => p.recipient)!;
    world.facts = { ...facts, people: [{ ...asked, id: theo.id, name: theo.name }] };
    const r = await row();
    expect(r.evidence.reading).not.toBeNull();
    expect(r.evidence.conversation.length).toBeGreaterThan(0);
    expect(r.evidence.notWritable ?? "").not.toMatch(/general NIH notice/);
  });
});

it("reads nothing more for a notice with a subject of its own that does not list the person", async () => {
  const id = FIXTURE_NOTICES.find((n) => n.key === "tolerance")!.id;
  const facts = fixturePageFacts(id, { community: null, includeLeads: false })!;
  world.facts = { ...facts, people: facts.people.filter((p) => p.id !== theo.id) };
  expect(await read(id)).toBe("unlisted");
  expect(world.asked).toEqual([]);
});
