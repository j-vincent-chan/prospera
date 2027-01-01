/**
 * What an investigator's own page reads, against an invented database that
 * writes down every write. The loaders other parts own are stood in for.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CLOSED, ELI, FOUND, INTERNAL, MAYA, seed, SENT, SET_ASIDE, TEAM, TOKEN, UNRELATED } from "@/lib/orbit/investigator/__support__/world";
import { loadInvestigatorFacts } from "@/lib/orbit/investigator/load";
import { buildInvestigatorPage } from "@/lib/orbit/investigator/model";
import { resolveLink } from "@/lib/orbit/links/store";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";
import { matchKey } from "@/lib/review/decisions";

const world = vi.hoisted(() => ({ engine: "fit-v3" as string, asked: [] as unknown[], decisions: new Map<string, unknown>(), overlays: new Map<string, unknown>(), titles: null as string[] | null }));

vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => world.engine }));
vi.mock("@/lib/fit/investigator-fits", async () => {
  const { surface } = await import("@/lib/orbit/investigator/__support__/world");
  return { loadInvestigatorFitSurface: async (_db: unknown, id: string, opts: unknown) => {
    world.asked.push([id, opts]);
    const s = surface();
    if (world.titles) for (const row of s.recommended) (row.disclosure as { items: unknown[] }).items = world.titles.map((title, i) => ({ id: `R${i}`, title }));
    return s;
  } };
});
vi.mock("@/lib/review/queries", () => ({ loadTeamDecisions: async () => ({ available: true, byKey: world.decisions }) }));
vi.mock("@/lib/orbit/today-load", () => ({ loadOverlays: async () => world.overlays }));

const TODAY = "2026-12-21";
const NOW = new Date("2026-12-21T18:00:00Z");

async function open(tables = seed()) {
  const db = memoryDb(tables);
  const link = await resolveLink(db as never, TOKEN, NOW);
  if (!link) throw new Error("the link did not open");
  const facts = await loadInvestigatorFacts(db as never, link, TODAY);
  return { db, link, facts: facts! };
}

beforeEach(() => {
  world.engine = "fit-v3";
  world.asked = [];
  world.decisions = new Map([[matchKey(SET_ASIDE, MAYA), { opportunityId: SET_ASIDE, investigatorId: MAYA, status: "rejected", reason: INTERNAL.decisionReason }]]);
  world.overlays = new Map();
  world.titles = null;
});

describe("opening the page", () => {
  it("records nothing: no stamp, no activity row, no write of any kind", async () => {
    const { db } = await open();
    expect(db.writes).toEqual([]);
    expect(db.tables.outreach_activity).toEqual([]);
  });

  it("takes the person and the office from the link", async () => {
    const { link, facts } = await open();
    expect(link).toMatchObject({ investigatorId: MAYA, teamId: TEAM });
    expect([facts.person.name, facts.office]).toEqual(["Maya Chen", "Research Development"]);
  });

  it("asks the profile's reader as an investigator, so possible leads and ruled-out notices are never read", async () => {
    await open();
    expect(world.asked).toEqual([[MAYA, { engine: "fit-v3", audience: "investigator", recommended: 12, exploratory: 0, ruledOut: 0 }]]);
  });
});

describe("what is on the page", () => {
  it("is what this office sent, and what Prospera found and nobody set aside", async () => {
    const { facts } = await open();
    expect(facts.cards.map((c) => [c.opportunityId, c.invitation ? "sent" : "found"]).sort()).toEqual([[SENT, "sent"], [FOUND, "found"]].sort());
  });

  it("carries the sender, the day and the strategist's own line on what was sent", async () => {
    const { facts } = await open();
    expect(facts.cards.find((c) => c.opportunityId === SENT)!.invitation).toEqual({ messageRecipientId: "mr-maya", recipientId: "place-maya-sent", itemId: "item-sent", senderName: "Alex Rivera", sentAt: "2026-12-17T17:00:00Z", line: "Your islet tolerance work is close to this.", answer: null, answeredAt: null, note: null });
  });

  it("leaves out what the office set aside, what has closed, and what another office sent", async () => {
    const { facts } = await open();
    const ids = facts.cards.map((c) => c.opportunityId);
    for (const gone of [SET_ASIDE, CLOSED, UNRELATED]) expect(ids).not.toContain(gone);
  });

  it("does not call something found once the office has been in touch about it another way", async () => {
    const tables = seed();
    tables.outreach_recipients!.push({ id: "place-maya-found", item_id: "item-found", investigator_id: MAYA, status: "replied_interested", removed_at: null, personal_line: null, outreach_items: { team_id: TEAM, opportunity_id: FOUND } });
    expect((await open(tables)).facts.cards.map((c) => c.opportunityId)).toEqual([SENT]);
    // A place on the shortlist with nothing sent is still "no one has been told".
    tables.outreach_recipients!.at(-1)!.status = "selected";
    expect((await open(tables)).facts.cards.map((c) => c.opportunityId).sort()).toEqual([SENT, FOUND].sort());
  });

  it("drops an invitation when the office took the person off the notice", async () => {
    const tables = seed();
    tables.outreach_recipients![0]!.removed_at = "2026-12-19T00:00:00Z";
    // It is in range, so it shows as found; nothing of the withdrawn message is on it.
    const card = (await open(tables)).facts.cards.find((c) => c.opportunityId === SENT)!;
    expect(card.invitation).toBeNull();
  });

  it("shows their own earlier answer beside a later invitation", async () => {
    const tables = seed();
    tables.investigator_private_answers!.push({ investigator_id: MAYA, opportunity_id: SENT, answer: "not_now", reason: "Too close to my renewal", answered_at: "2026-12-03T10:00:00Z" });
    tables.investigator_private_answers!.push({ investigator_id: ELI, opportunity_id: FOUND, answer: "not_for_me", reason: "ELI-PRIVATE-REASON", answered_at: "2026-12-03T10:00:00Z" });
    const { facts } = await open(tables);
    expect(facts.cards.find((c) => c.opportunityId === SENT)!.own).toEqual({ answer: "not_now", reason: "Too close to my renewal", answeredAt: "2026-12-03T10:00:00Z", outside: false, told: null });
    // Someone else's private answer is not Maya's.
    expect(facts.cards.find((c) => c.opportunityId === FOUND)!.own).toBeNull();
    expect(JSON.stringify(facts)).not.toContain("ELI-PRIVATE-REASON");
  });

  it("says a published campus record limits the institution", async () => {
    world.overlays = new Map([[FOUND, { internalDue: "2026-12-29", cap: 1, listUrl: null }]]);
    expect((await open()).facts.cards.find((c) => c.opportunityId === FOUND)!.limited).toEqual({ cap: 1, internalDue: "2026-12-29" });
  });

  it("shows only what was sent when matching is not set up for the office", async () => {
    world.engine = "legacy";
    const { facts } = await open();
    expect(facts.cards.map((c) => c.opportunityId)).toEqual([SENT]);
    expect(world.asked).toEqual([]);
  });
});

describe("the numbers of the cited records", () => {
  it("are read from the stored titles, a paper, an award and a study each by its own number, and no card carries them", async () => {
    world.titles = ["2026 | A paper on islets | Last author | PMID 90000001", "R01XX900001 → R01XX900002 | An award on islets", "NCT00000001 | A study of islets", "A record with no number"];
    const { facts } = await open();
    expect(facts.cards.find((c) => c.opportunityId === FOUND)!.numbers).toEqual({ pmids: ["90000001"], awards: ["R01XX900001", "R01XX900002"], trials: ["NCT00000001"] });
    expect(JSON.stringify(buildInvestigatorPage(facts))).not.toContain('"numbers"');
  });
});

describe("the cited records as the page writes them", () => {
  it("gives each stored line as a title with the year and the person's part under it, and leaves a plain title as it is", async () => {
    world.titles = ["2026-03-09 | A paper on islets. | last | PMID 90000001", "2021–2025 | An award on islets | R01XX900001 | Contact PI", "NCT00000001 | A study of islets | PRINCIPAL_INVESTIGATOR", "A record with no number"];
    const { facts } = await open();
    const card = facts.cards.find((c) => c.opportunityId === FOUND)!;
    expect(card.cited).toEqual([
      { title: "A paper on islets.", meta: "2026 · Senior author", kindWord: "Paper" },
      { title: "An award on islets", meta: "2021–2025 · Lead investigator · R01XX900001", kindWord: "Award" },
      { title: "A study of islets", meta: "Principal investigator · NCT00000001", kindWord: "Trial" },
      { title: "A record with no number", meta: null, kindWord: "Record" },
    ]);
    // The numbers are still read from the stored lines, whatever the page writes.
    expect(card.numbers).toEqual({ pmids: ["90000001"], awards: ["R01XX900001"], trials: ["NCT00000001"] });
    expect(JSON.stringify(buildInvestigatorPage(facts))).not.toMatch(/\| last \||PMID 90000001/);
  });
});

describe("what never reaches the investigator", () => {
  it("none of the assessment's own wording: its reason, gap, lead, tier or why something was ruled out", async () => {
    const { facts } = await open();
    const text = JSON.stringify({ facts, page: buildInvestigatorPage(facts) });
    for (const internal of Object.values(INTERNAL)) expect(text).not.toContain(internal);
    expect(text).not.toMatch(/"score"|"tier"|"fitTier"|"verdicts"|"rationale"/);
  });

  it("nobody else's name, line or answer", async () => {
    const { facts } = await open();
    const text = JSON.stringify({ facts, page: buildInvestigatorPage(facts) });
    for (const other of ["Eli Navarro", "A line written to Eli Navarro.", "Someone Else", "From another office.", "Another Office", ELI]) expect(text).not.toContain(other);
  });

  it("the cited titles are the person's own records", async () => {
    const { facts } = await open();
    expect(facts.cards.find((c) => c.opportunityId === FOUND)!.cited).toEqual([{ title: "A paper of Maya Chen's about memory t cells in chronic disease", meta: "Last author · 2026", kindWord: "Paper" }]);
  });
});
