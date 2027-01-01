/**
 * An account that is also an investigator, using its own pages with no
 * personal link. The question each test asks is whose pages an account
 * opens: the person stored for it, and never anyone else. Nobody is real.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addDirectionAction, answerCardAction, notMyLinkAction, searchListAction } from "@/app/actions/orbit-investigator-actions";
import { ELI, FOUND, MAYA, OTHER_TEAM, seed, TEAM } from "@/lib/orbit/investigator/__support__/world";
import { readSharedAnswers } from "@/lib/orbit/investigator/private";
import { hasInvestigatorView, openAccountPages, resolveAccount } from "@/lib/orbit/links/account";
import { openLink } from "@/lib/orbit/links/open";
import { investigatorPath, OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const ME = "00000000-0000-4000-8000-0000000000d1";
const COLLEAGUE = "00000000-0000-4000-8000-0000000000d2";
const world = vi.hoisted(() => ({ db: null as unknown, user: null as string | null, team: "" }));

vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => world.db }));
vi.mock("next/headers", () => ({ headers: () => ({ get: () => null }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", () => ({ getCatalogIndex: async () => null }));
vi.mock("@/lib/notifications/digest", () => ({ notifyImmediate: async () => {} }));
vi.mock("@/lib/orbit/require-orbit", () => ({ requireOrbit: async () => (world.user ? { ok: true, actor: { userId: world.user, teamId: world.team }, admin: world.db, session: world.db } : { ok: false, error: "Sign in to continue." }) }));
vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => "fit-v3", FLAG_UNAVAILABLE: /never/ }));
vi.mock("@/lib/fit/investigator-fits", async () => {
  const { surface } = await import("@/lib/orbit/investigator/__support__/world");
  return { loadInvestigatorFitSurface: async () => surface() };
});
vi.mock("@/lib/review/queries", () => ({ loadTeamDecisions: async () => ({ available: true, byKey: new Map() }) }));
vi.mock("@/lib/orbit/today-load", () => ({ loadOverlays: async () => new Map() }));

const INVALID = { ok: false, error: "This link is not valid any more. Nothing was saved." };
const PASS = { token: OWN_ACCOUNT, opportunityId: FOUND, answer: "not_now" as const, reason: "after my renewal" };
let db: MemoryDb;

beforeEach(() => {
  db = memoryDb({ ...seed(), investigator_accounts: [{ user_id: ME, investigator_id: MAYA, team_id: TEAM }] });
  world.db = db;
  world.user = ME;
  world.team = TEAM;
});

const context = (userId: string, teamId = TEAM) => ({ fixtures: false, viewer: { id: userId, isAdmin: true }, team: { id: teamId, name: "Office", archived: false } }) as never;

describe("whose pages an account opens", () => {
  it("is the person stored for it, in the office stored with it", async () => {
    expect(await resolveAccount(db as never, { userId: ME, teamId: TEAM })).toEqual({ investigatorId: MAYA, teamId: TEAM });
    expect((await openAccountPages(context(ME)))?.link).toEqual({ investigatorId: MAYA, teamId: TEAM });
    expect(await hasInvestigatorView(context(ME))).toBe(true);
  });

  it("is nobody's for a colleague, administrator or not, and for the same account in another team", async () => {
    for (const c of [context(COLLEAGUE), context(ME, OTHER_TEAM)]) {
      expect(await openAccountPages(c)).toBeNull();
      expect(await hasInvestigatorView(c)).toBe(false);
    }
  });
});

describe("what it may do there", () => {
  it("answers as that person, and the row is theirs", async () => {
    expect(await answerCardAction(PASS)).toEqual({ ok: true });
    const rows = db.tables.investigator_private_answers!.filter((r) => r.opportunity_id === FOUND);
    expect(rows.map((r) => [r.investigator_id, r.answer])).toEqual([[MAYA, "not_now"]]);
    expect(rows.some((r) => r.investigator_id === ELI)).toBe(false);
  });

  it("is refused signed out, for an account with no row, and in another team, and nothing is written", async () => {
    for (const [user, team] of [[null, TEAM], [COLLEAGUE, TEAM], [ME, OTHER_TEAM]] as const) {
      world.user = user;
      world.team = team;
      expect(await answerCardAction(PASS)).toEqual(INVALID);
      expect(await addDirectionAction({ token: OWN_ACCOUNT, body: "Something new", shared: false })).toEqual(INVALID);
      expect((await searchListAction({ token: OWN_ACCOUNT, query: "immune", quick: [], order: "first", calendar: "ucsf" })).ok).toBe(false);
    }
    expect(db.writes).toEqual([]);
  });

  it("has no link to withdraw", async () => {
    expect(await notMyLinkAction({ token: OWN_ACCOUNT })).toEqual(INVALID);
    expect(db.writes).toEqual([]);
  });
});

describe("the word in the token's place", () => {
  it("leads to the signed-in pages, and is not a token: /i/me opens nothing", async () => {
    expect([investigatorPath(OWN_ACCOUNT), investigatorPath(OWN_ACCOUNT, "research")]).toEqual(["/orbit/me/overview", "/orbit/me/research"]);
    expect(await openLink(OWN_ACCOUNT)).toBeNull();
  });
});

describe("what their office sees", () => {
  it("is “Interested”, though no link was ever made for them, and not a “Not now” they kept to themselves", async () => {
    db.tables.investigator_links = [];
    await answerCardAction(PASS);
    expect(await readSharedAnswers(db as never, TEAM, MAYA)).toEqual([]);
    await answerCardAction({ ...PASS, answer: "interested", reason: null });
    expect((await readSharedAnswers(db as never, TEAM, MAYA)).map((r) => r.opportunityId)).toEqual([FOUND]);
    expect(await readSharedAnswers(db as never, OTHER_TEAM, MAYA)).toEqual([]);
  });
});
