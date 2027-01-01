/**
 * Looking at an investigator's pages as someone else. The questions: who may
 * look, whether anything private can be seen, and whether anything can be
 * changed. Nobody is real.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addDirectionAction, answerCardAction } from "@/app/actions/orbit-investigator-actions";
import { ELI, FOUND, MAYA, OTHER_TEAM, seed, TEAM } from "@/lib/orbit/investigator/__support__/world";
import { buildPursuits } from "@/lib/orbit/investigator/pursuits";
import { buildResearch } from "@/lib/orbit/investigator/research";
import { canViewAs, listViewable, loadFactsAs, loadResearchAs, openViewAs, viewableName } from "@/lib/orbit/investigator/view-as";
import { openLink } from "@/lib/orbit/links/open";
import { investigatorPath, viewAsToken } from "@/lib/orbit/links/paths";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const ADMIN = "00000000-0000-4000-8000-0000000000e1";
const OTHER_ADMIN = "00000000-0000-4000-8000-0000000000e2";
const world = vi.hoisted(() => ({ db: null as unknown }));

vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => world.db }));
vi.mock("next/headers", () => ({ headers: () => ({ get: () => null }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", () => ({ getCatalogIndex: async () => null }));
vi.mock("@/lib/notifications/digest", () => ({ notifyImmediate: async () => {} }));
vi.mock("@/lib/orbit/require-orbit", () => ({ requireOrbit: async () => ({ ok: true, actor: { userId: "00000000-0000-4000-8000-0000000000e1", teamId: "00000000-0000-4000-8000-0000000000a1" }, admin: world.db, session: world.db }) }));
vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => "fit-v3", FLAG_UNAVAILABLE: /never/ }));
vi.mock("@/lib/fit/investigator-fits", async () => {
  const { surface } = await import("@/lib/orbit/investigator/__support__/world");
  return { loadInvestigatorFitSurface: async () => surface() };
});
vi.mock("@/lib/review/queries", () => ({ loadTeamDecisions: async () => ({ available: true, byKey: new Map() }) }));
vi.mock("@/lib/orbit/today-load", () => ({ loadOverlays: async () => new Map() }));

const context = (over: { id?: string; isAdmin?: boolean; team?: string } = {}) => ({ fixtures: false, viewer: { id: over.id ?? ADMIN, isAdmin: over.isAdmin ?? true }, team: { id: over.team ?? TEAM, name: "Office", archived: false } }) as never;
const PERSON = { investigatorId: MAYA, teamId: TEAM };
const TODAY = "2026-12-21";
const answered = (answer: string, reason: string | null = null) => [{ investigator_id: MAYA, opportunity_id: FOUND, answer, reason, answered_at: "2026-12-20T10:00:00Z", outside_work: answer === "not_for_me" }];
let db: MemoryDb;
const start = (over: Record<string, Array<Record<string, unknown>>> = {}) => {
  db = memoryDb({ ...seed(), investigator_viewers: [{ user_id: ADMIN, team_id: TEAM }], investigator_directions: [], ...over });
  world.db = db;
};
beforeEach(() => start());

describe("who may look", () => {
  it("is an administrator with a row for the current team", async () => {
    expect(await openViewAs(context())).toBe(db);
    expect(await canViewAs(context())).toBe(true);
  });

  it("is not an administrator with no row, a member with one, or the same account in another team", async () => {
    for (const c of [context({ id: OTHER_ADMIN }), context({ isAdmin: false }), context({ team: OTHER_TEAM })]) {
      expect(await openViewAs(c)).toBeNull();
      expect(await canViewAs(c)).toBe(false);
    }
  });
});

describe("whose pages", () => {
  it("are everyone's who is not archived", async () => {
    start({ investigators: [{ id: MAYA, full_name: "Maya Chen", last_name: "Chen", home_department: "Medicine", archived_at: null }, { id: ELI, full_name: "Eli Navarro", last_name: "Navarro", home_department: null, archived_at: "2026-12-01T00:00:00Z" }] });
    expect(await listViewable(db as never)).toEqual([{ id: MAYA, name: "Maya Chen", department: "Medicine" }]);
    expect(await viewableName(db as never, MAYA)).toBe("Maya Chen");
    expect(await viewableName(db as never, ELI)).toBeNull();
  });
});

describe("what is seen", () => {
  it("is the same with a private answer as with none", async () => {
    const before = await loadFactsAs(db as never, PERSON, TODAY);
    expect(before!.cards.some((c) => c.opportunityId === FOUND)).toBe(true);
    for (const answer of ["not_now", "not_for_me"]) {
      start({ investigator_private_answers: answered(answer, "PRIVATE-REASON") });
      expect(await loadFactsAs(db as never, PERSON, TODAY)).toEqual(before);
    }
  });

  it("includes a “Not now” they chose to tell the office, without the reason", async () => {
    start({ investigator_private_answers: answered("not_now", "PRIVATE-REASON").map((r) => ({ ...r, told_office: true })) });
    const facts = await loadFactsAs(db as never, PERSON, TODAY);
    expect(facts!.cards.find((c) => c.opportunityId === FOUND)!.own).toMatchObject({ answer: "not_now", reason: null, told: true });
    expect(JSON.stringify(facts)).not.toContain("PRIVATE-REASON");
  });

  it("includes “Interested”, which the office is told", async () => {
    start({ investigator_private_answers: answered("interested") });
    const facts = await loadFactsAs(db as never, PERSON, TODAY);
    expect(facts!.cards.find((c) => c.opportunityId === FOUND)!.own).toEqual({ answer: "interested", reason: null, answeredAt: "2026-12-20T10:00:00Z", told: true });
    expect(buildPursuits(facts!).yes.map((p) => p.id)).toEqual([FOUND]);
  });

  it("has the directions they shared, and not the private ones or what was learned", async () => {
    const row = (id: string, body: string, shared: boolean) => ({ id, investigator_id: MAYA, body, shared, created_at: "2026-12-19T00:00:00Z", deleted_at: null });
    start({ investigator_private_answers: answered("not_for_me", "PRIVATE-REASON"), investigator_directions: [row("d1", "SHARED-DIRECTION", true), row("d2", "PRIVATE-DIRECTION", false)] });
    const page = buildResearch((await loadResearchAs(db as never, PERSON, TODAY))!);
    expect(page.directions.rows.map((r) => r.body)).toEqual(["SHARED-DIRECTION"]);
    expect(page.learned).toEqual([]);
    expect(JSON.stringify(page)).not.toContain("PRIVATE");
  });
});

describe("nothing can be changed", () => {
  const token = viewAsToken(MAYA);

  it("their address stays with the person", () => {
    expect(investigatorPath(token)).toBe(`/orbit/as/${MAYA}/overview`);
  });


  it("the actions refuse what stands in the token's place, and write nothing", async () => {
    expect((await answerCardAction({ token, opportunityId: FOUND, answer: "interested", reason: null })).ok).toBe(false);
    expect((await addDirectionAction({ token, body: "Something", shared: true })).ok).toBe(false);
    expect(await openLink(token)).toBeNull();
    expect(db.writes).toEqual([]);
  });
});
