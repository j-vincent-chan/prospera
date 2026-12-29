/**
 * One opportunity as the investigator reads it: what the checks may and may
 * not claim, and what never leaves the server. Everyone here is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fixtureInvestigatorFacts, fixtureNoticeDetail } from "@/lib/orbit/fixtures/investigator";
import { CLOSED, ELI, FOUND, INTERNAL, seed, SENT, SET_ASIDE, TEAM, TOKEN, UNRELATED } from "@/lib/orbit/investigator/__support__/world";
import { loadInvestigatorFacts } from "@/lib/orbit/investigator/load";
import type { InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { buildMeOpportunity, NO_DETAIL, type MeCheck, type NoticeDetail } from "@/lib/orbit/investigator/opportunity";
import { loadNoticeDetail, officeWord, routingFor } from "@/lib/orbit/investigator/opportunity-load";
import { readNotice } from "@/lib/orbit/opportunity/notice-reading";
import { resolveLink } from "@/lib/orbit/links/store";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";

const world = vi.hoisted(() => ({ overlays: new Map<string, unknown>() }));
vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => "fit-v3" }));
vi.mock("@/lib/fit/investigator-fits", async () => {
  const { surface } = await import("@/lib/orbit/investigator/__support__/world");
  return { loadInvestigatorFitSurface: async () => surface() };
});
vi.mock("@/lib/review/queries", async () => {
  const { matchKey } = await import("@/lib/review/decisions");
  const w = await import("@/lib/orbit/investigator/__support__/world");
  return { loadTeamDecisions: async () => ({ available: true, byKey: new Map([[matchKey(w.SET_ASIDE, w.MAYA), { opportunityId: w.SET_ASIDE, investigatorId: w.MAYA, status: "rejected", reason: w.INTERNAL.decisionReason }]]) }) };
});
vi.mock("@/lib/orbit/today-load", () => ({ loadOverlays: async () => world.overlays }));

const TODAY = "2026-12-21";
const ANY = "Any individual(s) with the skills, knowledge, and resources necessary to carry out the proposed research is invited to work with their organization to develop an application.";
const sections = (text: string, extra: unknown[] = []) => [{ part: 2, section: "III.1", heading: "Eligible Individuals (Program Director/Principal Investigator)", text }, ...extra];

async function open(tables = seed()) {
  const db = memoryDb(tables);
  const link = (await resolveLink(db as never, TOKEN, new Date("2026-12-21T18:00:00Z")))!;
  const facts = (await loadInvestigatorFacts(db as never, link, TODAY))!;
  return { db, facts };
}
const base = (over: Partial<NoticeDetail> = {}): NoticeDetail => ({ ...NO_DETAIL, read: true, about: { applicantTypes: "public_and_state_institutions_of_higher_education" } as NoticeDetail["about"], ...over });
const build = (facts: InvestigatorFacts, id = FOUND, detail = base()) => buildMeOpportunity({ facts, id, detail, calendar: "ucsf", routing: null });
const check = (facts: InvestigatorFacts, key: MeCheck["key"], detail = base()) => build(facts, FOUND, detail)!.checks.find((c) => c.key === key)!;
const change = (facts: InvestigatorFacts, over: Record<string, unknown>) => {
  Object.assign(facts.cards.find((c) => c.opportunityId === FOUND)!.notice, over);
  return facts;
};

beforeEach(() => {
  world.overlays = new Map();
});

describe("which opportunities open", () => {
  it("only this person's own: not one the office set aside, one that closed, one sent by another office, or one that does not exist", async () => {
    const { facts } = await open();
    expect([SENT, FOUND].map((id) => build(facts, id)?.card.id)).toEqual([SENT, FOUND]);
    for (const id of [SET_ASIDE, CLOSED, UNRELATED, "00000000-0000-4000-8000-0000000000ff"]) expect(build(facts, id)).toBeNull();
  });
});

describe("what never reaches the browser", () => {
  it("no fit level, gap or other name, and nothing the office wrote about the campus", async () => {
    const tables = seed();
    tables.limited_submission_checks = [{ team_id: TEAM, opportunity_id: SENT, state: "known", reported_due: "2027-01-04", note: "OFFICE-NOTE Eli Navarro is going forward", updated_by: "user-1", updated_at: "2026-12-18T00:00:00Z" }];
    const { db, facts } = await open(tables);
    for (const id of [SENT, FOUND]) {
      const text = JSON.stringify(build(facts, id, await loadNoticeDetail(db as never, TEAM, id)));
      for (const internal of Object.values(INTERNAL)) expect(text).not.toContain(internal);
      for (const other of ["Eli Navarro", "A line written to", "Someone Else", "From another office.", "Another Office", ELI, "OFFICE-NOTE", "2027-01-04", "Jan 4", "mr-maya", "place-maya"]) expect(text, other).not.toContain(other);
      expect(text).not.toMatch(/"score"|"tier"|"fitTier"|"verdicts"|"rationale"|[Cc]lose fit|[Ww]orth checking|[Pp]ossible lead|in range/);
    }
    expect(db.writes).toEqual([]);
  });

  it("holds for every invented opportunity too", () => {
    const facts = fixtureInvestigatorFacts();
    expect(facts.cards.length).toBeGreaterThan(2);
    for (const c of facts.cards) {
      const text = JSON.stringify(build(facts, c.opportunityId, fixtureNoticeDetail(c.opportunityId)));
      expect(text).not.toMatch(/"tier"|"gap"|[Cc]lose fit|[Ww]orth checking|[Pp]ossible lead|people in range|against anyone|is ours/);
    }
  });
});

describe("what the checks may claim", () => {
  it("room is always the person's to settle, and nothing says their work does not overlap", async () => {
    const { facts } = await open();
    const room = check(facts, "room");
    expect([room.status, room.text]).toEqual(["yours", expect.stringContaining("?")]);
    expect(JSON.stringify(build(facts))).not.toMatch(/overlap/i);
  });

  it("the lead is settled only where the notice says any qualified person may, and never for a career award", async () => {
    const { facts } = await open();
    expect(check(facts, "lead", base({ reading: readNotice(sections(ANY)) })).status).toBe("settled");
    expect(check(change(facts, { code: "K08" }), "lead", base({ reading: readNotice(sections(ANY)) })).status).toBe("yours");
    expect(check(change((await open()).facts, { early: true }), "lead", base({ reading: readNotice(sections(ANY)) })).status).toBe("yours");
  });

  it("otherwise it is a question, with the sponsor's wording beside it", async () => {
    const { facts } = await open();
    const words = "The Program Director must hold a full-time faculty appointment at the applicant organization.";
    expect(check(facts, "lead", base({ reading: readNotice(sections(words)) }))).toMatchObject({ status: "yours", quote: words });
    expect(check(facts, "lead")).toMatchObject({ status: "yours", quote: null });
  });

  it("a trial rule is a question unless either kind of project is allowed", async () => {
    const { facts } = await open();
    const at = (trial: string | null) => check(change(facts, { trial }), "trial").status;
    expect([at("allowed"), at("not_allowed"), at("required"), at(null)]).toEqual(["settled", "yours", "yours", "unknown"]);
  });

  it("a campus limit is looked at closely, wherever it is on file", async () => {
    world.overlays = new Map([[FOUND, { internalDue: "2026-12-29", cap: 1, listUrl: null }]]);
    const limited = check((await open()).facts, "campus");
    expect([limited.status, limited.text]).toEqual(["look", "Only one application can go in from UCSF, so the campus chooses who applies. The campus deadline is Dec 29."]);
    world.overlays = new Map();
    const { facts } = await open();
    expect(check(facts, "campus").status).toBe("settled");
    expect(check(facts, "campus", base({ office: "limited" })).status).toBe("look");
    const finding = { sentence: "Each institution may submit one application.", source: "notice" as const, heading: null };
    expect(check(facts, "campus", base({ finding }))).toMatchObject({ status: "look", quote: finding.sentence });
    expect(check(facts, "campus", base({ finding, office: "not_limited" })).status).toBe("settled");
  });

  it("time that is short is said to be short, and no date is not a guess", async () => {
    const { facts } = await open();
    expect(check(change(facts, { due: "2027-02-16" }), "time").status).toBe("settled");
    expect(check(change(facts, { due: "2027-01-05" }), "time").status).toBe("look");
    expect(check(change(facts, { due: null }), "time").status).toBe("unknown");
  });

  it("the count in the ring is the number of settled checks", async () => {
    const page = build((await open()).facts)!;
    expect(page.checks).toHaveLength(6);
    expect(page.settled).toBe(page.checks.filter((c) => c.status === "settled").length);
  });

  it("the cited records stay on the page where the strategist wrote a line", async () => {
    const page = build((await open()).facts, SENT)!;
    expect(page.card.why.line).toBe("Your islet tolerance work is close to this.");
    expect(page.cited).toHaveLength(1);
  });
});

describe("reading the notice", () => {
  it("a notice that cannot be read leaves the page standing, and guesses nothing", async () => {
    const { db, facts } = await open();
    expect(await loadNoticeDetail(db as never, TEAM, "not-an-id")).toEqual(NO_DETAIL);
    const page = build(facts, FOUND, NO_DETAIL)!;
    expect(page.unread).toBe(true);
    expect(page.checks.filter((c) => c.key === "lead" || c.key === "campus").map((c) => c.status)).toEqual(["unknown", "unknown"]);
  });

  it("the office's record gives one word, and only its own office's", async () => {
    expect(["asked", "open", "known", "passed", "selected", "none", "not_limited", null].map(officeWord)).toEqual(["limited", "limited", "limited", "limited", "limited", null, "not_limited", null]);
    const tables = seed();
    tables.limited_submission_checks = [{ team_id: "another-team", opportunity_id: FOUND, state: "known" }];
    expect((await loadNoticeDetail(memoryDb(tables) as never, TEAM, FOUND)).office).toBeNull();
  });

  it("the campus office's day is given only where the team has a rule and the notice is open", async () => {
    const facts = change((await open()).facts, { due: "2027-02-16" });
    expect(routingFor(facts, FOUND, null)).toBeNull();
    expect(routingFor(facts, FOUND, { days: 5, dayType: "business", holidayCalendar: "ucsf" })).toBe("2027-02-08");
    expect(routingFor(facts, UNRELATED, { days: 5, dayType: "business", holidayCalendar: "ucsf" })).toBeNull();
  });
});
