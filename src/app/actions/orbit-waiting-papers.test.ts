/**
 * "Is this yours?" through an invented database that keeps every write: what
 * is asked, what an answer changes, and what it can never change. Nobody
 * here is real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerWaitingPaperAction, undoWaitingPaperAction } from "@/app/actions/orbit-investigator-actions";
import { FIXTURE_LINK_TOKEN } from "@/lib/orbit/fixtures/investigator";
import { FIXTURES_ACTION_MESSAGE } from "@/lib/orbit/fixtures/mode";
import { ELI, EXPIRED_TOKEN, MAYA, seed, TOKEN } from "@/lib/orbit/investigator/__support__/world";
import { authorLine, buildWaiting, readWaiting, WAITING_SHOWN, type WaitingPaper } from "@/lib/orbit/investigator/waiting";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const world = vi.hoisted(() => ({ db: null as unknown, fixtures: false, address: "", revalidated: [] as string[] }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => world.db }));
vi.mock("next/headers", () => ({ headers: () => ({ get: () => world.address }) }));
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => void world.revalidated.push(p), revalidateTag: () => {}, unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/orbit/fixtures/mode", async (orig) => ({ ...(await orig<Record<string, unknown>>()), orbitFixtures: () => world.fixtures }));
vi.mock("@/lib/orbit/today-load", () => ({ loadOverlays: async () => new Map() }));
vi.mock("@/lib/orbit/opportunities/cached-catalog", () => ({ getCatalogIndex: async () => null }));

const id = (n: number) => `00000000-0000-4000-8000-0000000009${String(n).padStart(2, "0")}`;
const paper = (n: number, over: Record<string, unknown> = {}) => ({ id: id(n), investigator_id: MAYA, pmid: String(9000 + n), title: `Paper ${n}`, journal: "Invented Letters", publication_date: "2024-05-01", authors: [{ name: "Chen M" }], identity_method: "name_only", identity_status: "unverified", match_confidence: "medium", reviewed_at: null, reviewed_by: null, ...over });
const WAITS = id(1), VERIFIED = id(2), REJECTED = id(3), ELIS = id(4);

let db: MemoryDb;
let n = 0;
beforeEach(() => {
  db = memoryDb({
    ...seed(),
    investigator_publications: [paper(1), paper(2, { identity_status: "verified", identity_method: "affiliation" }), paper(3, { identity_status: "rejected", reviewed_at: new Date().toISOString(), reviewed_by: "user-1" }), paper(4, { investigator_id: ELI }), paper(5)],
    investigator_sources: [{ id: "s", investigator_id: MAYA, source: "pubmed", item_count: 1, unverified_count: 2 }],
    atlas_person_links: [{ investigator_id: MAYA, person_id: "p-maya" }],
    atlas_papers: [{ person_id: "p-maya", pmid: "9005" }],
  });
  Object.assign(world, { db, fixtures: false, address: `198.51.100.${++n}`, revalidated: [] });
});
afterEach(() => vi.useRealTimers());

const row = (x: string) => db.tables.investigator_publications!.find((r) => r.id === x)!;
const before = (x: string) => JSON.stringify(row(x));

describe("what is asked", () => {
  it("only papers of theirs that wait, and none Atlas already accepts", async () => {
    expect((await readWaiting(db as never, MAYA)).map((p) => p.id)).toEqual([WAITS]);
  });

  it("nothing, and no error, where the papers cannot be read", async () => {
    expect(await readWaiting({ from: () => { throw new Error("down"); } } as never, MAYA)).toEqual([]);
  });

  it("a few at a time, with how many are left", () => {
    const many = Array.from({ length: WAITING_SHOWN + 2 }, (_, i): WaitingPaper => ({ id: String(i), pmid: `${i}`, title: null, journal: null, publishedOn: null, authors: [] }));
    const list = buildWaiting(many, "Maya Chen");
    expect([list.rows.length, list.more]).toEqual([WAITING_SHOWN, 2]);
    expect(list.rows[1]).toEqual({ id: "1", title: "PubMed 1", authors: null, line: "", href: "https://pubmed.ncbi.nlm.nih.gov/1/", year: null });
    // The year is kept apart from the line it is written in, so the paper can be placed on a line of time.
    expect(buildWaiting([{ ...many[0]!, journal: "A Journal", publishedOn: "2024-06-01" }], "Maya Chen").rows[0]).toMatchObject({ line: "A Journal · 2024", year: 2024 });
  });

  it("names the authors who help: the first three, anyone with their last name, and the last", () => {
    expect(authorLine(["A A", "B B", "C C", "D D", "Chén M", "E E", "F F"], "Maya Chen")).toBe("A A, B B, C C … Chén M … F F");
    expect(authorLine(["A A", "Chen M"], "Maya Chen")).toBe("A A, Chen M");
  });
});

describe("an answer", () => {
  it("“Mine” verifies the paper, and the counts follow", async () => {
    expect(await answerWaitingPaperAction({ token: TOKEN, id: WAITS, answer: "mine" })).toEqual({ ok: true });
    expect(row(WAITS)).toMatchObject({ identity_status: "verified", identity_method: "manual", match_confidence: "high", reviewed_by: null });
    expect(row(WAITS).reviewed_at).toBeTruthy();
    expect(db.tables.investigator_sources![0]).toMatchObject({ item_count: 2, unverified_count: 1 });
    expect(world.revalidated).toContain(`/orbit/people/${MAYA}`);
  });

  it("“Not mine” rejects it, and it is not asked about again", async () => {
    expect(await answerWaitingPaperAction({ token: TOKEN, id: WAITS, answer: "not_mine" })).toEqual({ ok: true });
    expect(row(WAITS)).toMatchObject({ identity_status: "rejected", identity_method: "name_only", match_confidence: "low" });
    expect(await readWaiting(db as never, MAYA)).toEqual([]);
  });

  it.each([["someone else’s", ELIS], ["one already verified", VERIFIED], ["one the office rejected", REJECTED]])("never changes %s", async (_what, target) => {
    const was = before(target);
    for (const answer of ["mine", "not_mine"] as const) {
      expect((await answerWaitingPaperAction({ token: TOKEN, id: target, answer })).ok).toBe(false);
      expect((await undoWaitingPaperAction({ token: TOKEN, id: target, answer })).ok).toBe(false);
    }
    expect(before(target)).toBe(was);
  });

  it("can be undone within the hour, and not after", async () => {
    const was = before(WAITS);
    for (const answer of ["mine", "not_mine"] as const) {
      await answerWaitingPaperAction({ token: TOKEN, id: WAITS, answer });
      expect(await undoWaitingPaperAction({ token: TOKEN, id: WAITS, answer })).toEqual({ ok: true });
      expect(before(WAITS)).toBe(was);
    }
    await answerWaitingPaperAction({ token: TOKEN, id: WAITS, answer: "mine" });
    vi.useFakeTimers({ now: Date.now() + 2 * 60 * 60 * 1000, toFake: ["Date"] });
    expect((await undoWaitingPaperAction({ token: TOKEN, id: WAITS, answer: "mine" })).ok).toBe(false);
    expect(row(WAITS).identity_status).toBe("verified");
  });

  it("is refused on a link that has ended, and saves nothing in fixtures mode", async () => {
    const was = before(WAITS);
    expect((await answerWaitingPaperAction({ token: EXPIRED_TOKEN, id: WAITS, answer: "mine" })).ok).toBe(false);
    world.fixtures = true;
    expect(await answerWaitingPaperAction({ token: FIXTURE_LINK_TOKEN, id: WAITS, answer: "mine" })).toMatchObject({ ok: false, error: FIXTURES_ACTION_MESSAGE });
    expect(before(WAITS)).toBe(was);
  });
});
