/**
 * The rest of an investigator's pages (plan PR 10), through an invented
 * database that keeps every write: searching, "I'm interested" on something
 * nobody matched to them, their own directions, and what was learned from
 * "outside my work". Each test asks where a write went, and where it did
 * not. Nobody here is real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addDirectionAction, answerCardAction, clearLearnedAction, interestedAction, removeDirectionAction, searchOpenAction, shareDirectionAction } from "@/app/actions/orbit-investigator-actions";
import { FIXTURE_LINK_TOKEN } from "@/lib/orbit/fixtures/investigator";
import { FIXTURES_ACTION_MESSAGE } from "@/lib/orbit/fixtures/mode";
import { CHECK_DATES, CLOSED, ELI, EXPIRED_TOKEN, FORECAST, FOUND, INTERNAL, MAYA, seed, SENT, TEAM, TOKEN, UNRELATED } from "@/lib/orbit/investigator/__support__/world";
import { readSharedDirections } from "@/lib/orbit/investigator/directions";
import { loadInvestigatorFacts } from "@/lib/orbit/investigator/load";
import { buildInvestigatorPage } from "@/lib/orbit/investigator/model";
import { buildPursuits } from "@/lib/orbit/investigator/pursuits";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const world = vi.hoisted(() => ({
  db: null as unknown,
  fixtures: false,
  address: "203.0.114.1",
  notified: [] as Array<Record<string, unknown>>,
  revalidated: [] as string[],
}));

vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => world.db }));
vi.mock("next/headers", () => ({ headers: () => ({ get: (name: string) => (name === "x-forwarded-for" ? world.address : null) }) }));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => void world.revalidated.push(path), unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/notifications/digest", () => ({ notifyImmediate: async (_db: unknown, input: Record<string, unknown>) => void world.notified.push(input) }));
vi.mock("@/lib/orbit/fixtures/mode", async (orig) => ({ ...(await orig<Record<string, unknown>>()), orbitFixtures: () => world.fixtures }));
vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => "fit-v3" }));
vi.mock("@/lib/fit/investigator-fits", async () => {
  const { surface } = await import("@/lib/orbit/investigator/__support__/world");
  return { loadInvestigatorFitSurface: async () => surface() };
});
vi.mock("@/lib/review/queries", () => ({ loadTeamDecisions: async () => ({ available: true, byKey: new Map() }) }));
vi.mock("@/lib/orbit/today-load", () => ({ loadOverlays: async () => new Map() }));
// The catalog as the lists read it, built from the invented notices.
vi.mock("@/lib/orbit/opportunities/cached-catalog", async () => {
  const { buildCatalogIndex, toCatalogNotice } = await import("@/lib/orbit/opportunities/catalog");
  return { getCatalogIndex: async (_scope: string, today: string) => buildCatalogIndex(((world.db as MemoryDb).tables.funding_catalog ?? []).map((row) => toCatalogNotice(row as never, today))) };
});

const INVALID = { ok: false, error: "This link is not valid any more. Nothing was saved." };
let db: MemoryDb;
let said: ReturnType<typeof vi.spyOn>[];
let n = 0;

beforeEach(() => {
  db = memoryDb(seed());
  world.db = db;
  world.fixtures = false;
  world.address = `203.0.114.${++n}`;
  world.notified = [];
  world.revalidated = [];
  said = (["log", "warn", "error", "info", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});
afterEach(() => {
  for (const spy of said) spy.mockRestore();
});

const written = (table: string) => db.writes.filter((w) => w.table === table);
const everythingSaid = () => JSON.stringify(said.map((s) => s.mock.calls));
const facts = async () => (await loadInvestigatorFacts(db as never, { investigatorId: MAYA, teamId: TEAM }, "2026-12-21"))!;
const order = async () => buildInvestigatorPage(await facts()).cards.map((c) => c.id);

describe("searching everything open", () => {
  const search = async (query: string) => {
    const r = await searchOpenAction({ token: TOKEN, query });
    if (!r.ok) throw new Error(r.error);
    return r.result;
  };

  it("finds an open notice nothing connects with them, and offers “I’m interested” on it", async () => {
    const r = await search("rural families");
    expect(r.headline).toBe("1 opportunity, none matched to your record.");
    expect(r.rows).toMatchObject([{ id: UNRELATED, relation: "none", relationLine: "Not matched to your record.", canAsk: true, onPage: false }]);
    expect(r.keep).toBe("rural families");
  });

  it("says what is already on their page, and does not offer it again", async () => {
    const sent = (await search("immune tolerance")).rows.find((x) => x.id === SENT)!;
    expect([sent.relation, sent.canAsk, sent.relationLine]).toEqual(["sent", false, "Alex Rivera sent you this on Dec 17. It is on your For you page."]);
    const found = (await search("memory T cells")).rows.find((x) => x.id === FOUND)!;
    expect([found.relation, found.canAsk, found.relationLine]).toEqual(["found", false, "Close to your record. It is on your For you page."]);
  });

  it("leaves out what has closed, and never says why something is not a match", async () => {
    const all = await search("NIH");
    expect(all.rows.map((x) => x.id)).not.toContain(CLOSED);
    const text = JSON.stringify(all);
    for (const hidden of Object.values(INTERNAL)) expect(text).not.toContain(hidden);
    expect(text).not.toContain("Eli");
  });

  it("lists what the sponsor shows as open or forecast even when nobody can apply now, says why, and does not offer “I’m interested”", async () => {
    const r = await search("rural kidney care");
    expect(r.rows.map((x) => [x.id, x.canAsk, x.relationLine])).toEqual([
      [CHECK_DATES, false, "The sponsor lists this as open. Its dates are being checked: Every application date listed has passed."],
      [FORECAST, false, "A forecast: not open yet. Expected to open about Mar 1."],
    ]);
    expect(r.headline).toBe("2 opportunities, none matched to your record.");
    // What can be applied to comes first.
    expect((await search("rural")).rows.map((x) => x.id)).toEqual([UNRELATED, CHECK_DATES, FORECAST]);
    // And neither can be asked about by calling the action directly.
    for (const id of [CHECK_DATES, FORECAST]) expect(await interestedAction({ token: TOKEN, opportunityId: id })).toEqual({ ok: false, error: "That opportunity is not open any more. Nothing was saved." });
  });

  it("names nobody: “for Eli” is not a person here", async () => {
    const r = await search("for Eli Navarro");
    expect(JSON.stringify(r)).not.toMatch(/person|Eli Navarro’s|in range/i);
    expect(r.rows.every((x) => x.relation !== "found" || x.id === FOUND)).toBe(true);
  });

  it("writes nothing, keeps nothing and logs nothing", async () => {
    await search("PRIVATE-SEARCH-WORDS rural");
    expect(db.writes).toEqual([]);
    expect(everythingSaid()).not.toContain("PRIVATE-SEARCH-WORDS");
    expect(world.notified).toEqual([]);
  });

  it("answers a link that does not open like every other page", async () => {
    expect(await searchOpenAction({ token: EXPIRED_TOKEN, query: "rural" })).toEqual(INVALID);
  });

  it("searches the invented catalog in fixtures mode, for the invented link only", async () => {
    world.fixtures = true;
    world.db = null;
    const r = await searchOpenAction({ token: FIXTURE_LINK_TOKEN, query: "rural" });
    expect(r.ok && r.result.rows.length).toBeGreaterThan(0);
    expect(await searchOpenAction({ token: TOKEN, query: "rural" })).toEqual(INVALID);
  });
});

describe("“I’m interested” on something nobody matched to them", () => {
  it("puts them on the notice where Outreach keeps it, as found by the investigator", async () => {
    expect(await interestedAction({ token: TOKEN, opportunityId: UNRELATED })).toEqual({ ok: true });
    // The office had no item for this notice: one is made, owned by nobody.
    const item = db.tables.outreach_items!.find((i) => i.team_id === TEAM && i.opportunity_id === UNRELATED)!;
    expect(item).toMatchObject({ team_id: TEAM, opportunity_id: UNRELATED });
    const place = db.tables.outreach_recipients!.find((r) => r.item_id === item.id)!;
    expect(place).toMatchObject({ kind: "person", investigator_id: MAYA, origin: "investigator", status: "replied_interested", reply_source: "investigator_search" });
    expect(typeof place.replied_at).toBe("string");
    // One place on the notice, and no message: nothing was sent to anyone.
    expect(db.tables.outreach_recipients!.filter((r) => r.item_id === item.id)).toHaveLength(1);
    expect(written("outreach_messages")).toEqual([]);
    expect(written("outreach_message_recipients")).toEqual([]);
    expect(written("investigator_private_answers")).toEqual([]);
  });

  it("tells the office, and refreshes the screens that show a person's place on a notice", async () => {
    await interestedAction({ token: TOKEN, opportunityId: UNRELATED });
    expect(world.notified).toHaveLength(1);
    expect(world.notified[0]).toMatchObject({ teamId: TEAM, subject: "Maya Chen is interested in Reaching rural families with diabetes care", href: "/orbit/all" });
    expect(String(world.notified[0]!.text)).toContain("by searching from their own page");
    for (const path of ["/orbit", "/outreach", "/review", `/orbit/opportunities/${UNRELATED}`, `/orbit/people/${MAYA}`]) expect(world.revalidated).toContain(path);
    expect(written("outreach_activity")[0]!.rows[0]).toMatchObject({ team_id: TEAM, actor_name: "Maya Chen", kind: "reply", text: "said they are interested, after searching from their own page" });
  });

  it("uses the office's own item when it has one, and changes nothing the second time", async () => {
    db.tables.outreach_items!.push({ id: "item-rural", team_id: TEAM, opportunity_id: UNRELATED });
    await interestedAction({ token: TOKEN, opportunityId: UNRELATED });
    expect(written("outreach_items").filter((w) => w.op === "insert")).toEqual([]);
    const before = db.writes.length;
    const told = world.notified.length;
    // The loader reads the place back through the join the real database makes.
    db.tables.outreach_recipients!.find((r) => r.item_id === "item-rural")!.outreach_items = { team_id: TEAM, opportunity_id: UNRELATED };
    expect(await interestedAction({ token: TOKEN, opportunityId: UNRELATED })).toEqual({ ok: true });
    expect(db.writes.length).toBe(before);
    expect(world.notified.length).toBe(told);
  });

  it("then shows on their own page and under Pursuits, and a change of answer goes to the office", async () => {
    db.tables.outreach_items!.push({ id: "item-rural", team_id: TEAM, opportunity_id: UNRELATED });
    await interestedAction({ token: TOKEN, opportunityId: UNRELATED });
    db.tables.outreach_recipients!.find((r) => r.item_id === "item-rural")!.outreach_items = { team_id: TEAM, opportunity_id: UNRELATED };

    const f = await facts();
    const card = buildInvestigatorPage(f).cards.find((c) => c.id === UNRELATED)!;
    expect(card.from).toBe("You found this by searching.");
    expect(card.answer?.said).toMatch(/^You found this by searching and said you are interested on .*\. Research Development was told\.$/);
    expect([card.shared, card.canMarkOutside]).toEqual([true, false]);
    expect(buildPursuits(f).yes.map((p) => p.id)).toContain(UNRELATED);

    world.notified = [];
    expect(await answerCardAction({ token: TOKEN, opportunityId: UNRELATED, answer: "not_now", reason: "After my renewal", outside: true })).toEqual({ ok: true });
    expect(db.tables.outreach_recipients!.find((r) => r.item_id === "item-rural")).toMatchObject({ status: "replied_not_now", reply_note: "After my renewal", origin: "investigator" });
    expect(world.notified[0]).toMatchObject({ subject: "Maya Chen changed their answer to Not now" });
    // It was shared from the start, so nothing about it goes to the private table.
    expect(written("investigator_private_answers")).toEqual([]);
    expect(buildPursuits(await facts()).later.map((l) => l.id)).toContain(UNRELATED);
  });

  it("refuses a notice that has closed, one already on their page, and one that does not exist", async () => {
    expect(await interestedAction({ token: TOKEN, opportunityId: CLOSED })).toEqual({ ok: false, error: "That opportunity is not open any more. Nothing was saved." });
    expect(await interestedAction({ token: TOKEN, opportunityId: SENT })).toEqual({ ok: false, error: "This one is already on your For you page. Please answer it there." });
    expect(await interestedAction({ token: TOKEN, opportunityId: FOUND })).toEqual({ ok: false, error: "This one is already on your For you page. Please answer it there." });
    expect(await interestedAction({ token: TOKEN, opportunityId: "00000000-0000-4000-8000-00000000ffff" })).toEqual({ ok: false, error: "That opportunity is not open any more. Nothing was saved." });
    expect(db.writes).toEqual([]);
    expect(world.notified).toEqual([]);
  });

  it("takes the person from the link, never from the request", async () => {
    await interestedAction({ token: TOKEN, opportunityId: UNRELATED, investigatorId: ELI, teamId: "another" } as never);
    expect(db.tables.outreach_recipients!.filter((r) => r.origin === "investigator").map((r) => r.investigator_id)).toEqual([MAYA]);
  });

  it("writes nothing for a link that does not open, or in fixtures mode", async () => {
    expect(await interestedAction({ token: EXPIRED_TOKEN, opportunityId: UNRELATED })).toEqual(INVALID);
    world.fixtures = true;
    expect(await interestedAction({ token: TOKEN, opportunityId: UNRELATED })).toEqual({ ok: false, fixtures: true, error: FIXTURES_ACTION_MESSAGE });
    expect(db.writes).toEqual([]);
  });
});

describe("where they are headed", () => {
  const rows = () => db.tables.investigator_directions ?? [];

  it("keeps a direction private unless they share it", async () => {
    expect(await addDirectionAction({ token: TOKEN, body: "  PRIVATE-DIRECTION   spatial methods ", shared: false })).toEqual({ ok: true });
    expect(rows()).toMatchObject([{ investigator_id: MAYA, body: "PRIVATE-DIRECTION spatial methods", shared: false }]);
    // The office that gave them the link is shown nothing of it.
    expect(await readSharedDirections(db as never, TEAM, MAYA)).toEqual([]);
    expect(world.notified).toEqual([]);
    expect(everythingSaid()).not.toContain("PRIVATE-DIRECTION");
  });

  it("shows a shared one to the office that gave them a link, and to no other", async () => {
    await addDirectionAction({ token: TOKEN, body: "Imaging of islets", shared: true });
    await addDirectionAction({ token: TOKEN, body: "PRIVATE-DIRECTION", shared: false });
    const got = await readSharedDirections(db as never, TEAM, MAYA);
    expect(got.map((d) => d.body)).toEqual(["Imaging of islets"]);
    expect(await readSharedDirections(db as never, "an-office-with-no-link", MAYA)).toEqual([]);
  });

  it("can be made private again, and removed, and only their own row can be named", async () => {
    await addDirectionAction({ token: TOKEN, body: "Imaging of islets", shared: true });
    rows().push({ id: "00000000-0000-4000-8000-0000000000d9", investigator_id: ELI, body: "Eli's own", shared: false, deleted_at: null });
    const id = "00000000-0000-4000-8000-0000000000d1";
    rows()[0]!.id = id;
    rows()[0]!.deleted_at = null;

    expect(await shareDirectionAction({ token: TOKEN, id, shared: false })).toEqual({ ok: true });
    expect(await readSharedDirections(db as never, TEAM, MAYA)).toEqual([]);
    expect(await removeDirectionAction({ token: TOKEN, id })).toEqual({ ok: true });
    expect(rows()[0]!.deleted_at).toEqual(expect.any(String));

    // Naming someone else's row changes nothing of theirs.
    await shareDirectionAction({ token: TOKEN, id: "00000000-0000-4000-8000-0000000000d9", shared: true });
    await removeDirectionAction({ token: TOKEN, id: "00000000-0000-4000-8000-0000000000d9" });
    expect(rows()[1]).toMatchObject({ investigator_id: ELI, shared: false, deleted_at: null });
  });

  it("does not keep the same words twice, or an empty line", async () => {
    await addDirectionAction({ token: TOKEN, body: "Imaging of islets", shared: false });
    rows()[0]!.deleted_at = null;
    await addDirectionAction({ token: TOKEN, body: "imaging of ISLETS", shared: false });
    expect(rows()).toHaveLength(1);
    expect(await addDirectionAction({ token: TOKEN, body: "   ", shared: false })).toEqual({ ok: false, error: "Write a few words first." });
  });

  it("writes nothing for a link that does not open, or in fixtures mode", async () => {
    expect(await addDirectionAction({ token: EXPIRED_TOKEN, body: "x", shared: true })).toEqual(INVALID);
    world.fixtures = true;
    expect(await addDirectionAction({ token: TOKEN, body: "x", shared: true })).toEqual({ ok: false, fixtures: true, error: FIXTURES_ACTION_MESSAGE });
    expect(db.writes).toEqual([]);
  });
});

describe("what was learned from “outside my work”", () => {
  // Two more notices found for Maya. The first rests on the same paper of hers as the one she will call outside her work.
  const SAME = "00000000-0000-4000-8000-0000000000c6";
  const OTHER = "00000000-0000-4000-8000-0000000000c7";
  const shared = { id: "pub-9", title: "A paper of Maya Chen's on memory T cells", meta: "Last author · 2025", source: "pubmed" };

  beforeEach(async () => {
    const { surface } = await import("@/lib/orbit/investigator/__support__/world");
    const fits = await import("@/lib/fit/investigator-fits");
    const base = surface();
    const row = (id: string, title: string, items: unknown[]) => ({ ...base.recommended[1]!, opportunityId: id, title, disclosure: { ...base.recommended[1]!.disclosure, items } });
    vi.spyOn(fits, "loadInvestigatorFitSurface").mockResolvedValue({
      ...base,
      recommended: [base.recommended[0]!, row(FOUND, "Memory T cells in chronic disease", [shared]), row(SAME, "Aging and immune memory", [shared]), row(OTHER, "Beta cell stress signals", [{ id: "pub-3", title: "Another paper of Maya Chen's", meta: null, source: "pubmed" }])],
    } as never);
    const like = db.tables.funding_catalog!.find((r) => r.id === FOUND)!;
    // "Aging…" is due first, so it leads the found cards until something moves it.
    db.tables.funding_catalog!.push({ ...like, id: SAME, title: "Aging and immune memory", close_date: "2027-01-05", next_due: "2027-01-05", current_due: "2027-01-05" }, { ...like, id: OTHER, title: "Beta cell stress signals", close_date: "2027-01-20", next_due: "2027-01-20", current_due: "2027-01-20" });
  });
  afterEach(() => vi.restoreAllMocks());

  it("moves the others that rest on the same record later, says so, and clearing restores the original order", async () => {
    const original = await order();
    expect(original).toEqual([SENT, SAME, OTHER, FOUND]);

    expect(await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "not_for_me", reason: null, outside: true })).toEqual({ ok: true });
    const moved = buildInvestigatorPage(await facts());
    // "Aging…" rests on the same paper, so it now comes after the one that does not. What was sent stays first.
    expect(moved.cards.map((c) => c.id)).toEqual([SENT, OTHER, SAME, FOUND]);
    expect(moved.cards.find((c) => c.id === SAME)!.later).toBe("Shown later because you said “Memory T cells in chronic disease” was outside your work, and this rests on the same record of yours. You can clear that under My research.");
    expect(moved.cards.find((c) => c.id === OTHER)!.later).toBeNull();

    expect(await clearLearnedAction({ token: TOKEN, opportunityId: FOUND })).toEqual({ ok: true });
    const cleared = buildInvestigatorPage(await facts());
    // Their answer stays "Not for me", so that card stays among the answered. Everything else is as it was.
    expect(cleared.cards.map((c) => c.id)).toEqual(original);
    expect(cleared.cards.every((c) => c.later === null)).toBe(true);
    expect(cleared.cards.find((c) => c.id === FOUND)!.answer).toMatchObject({ value: "not_for_me", outside: false });
  });

  it("is private: nobody is told, nothing of a strategist's is refreshed, nothing is logged", async () => {
    await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "not_for_me", reason: "PRIVATE-REASON", outside: true });
    await clearLearnedAction({ token: TOKEN, opportunityId: null });
    expect(world.notified).toEqual([]);
    expect(world.revalidated).toEqual([]);
    expect(written("outreach_recipients")).toEqual([]);
    expect(written("outreach_activity")).toEqual([]);
    expect(everythingSaid()).not.toContain("PRIVATE-REASON");
  });

  it("is kept only with “Not for me”, and only on something nobody sent", async () => {
    await answerCardAction({ token: TOKEN, opportunityId: FOUND, answer: "not_now", reason: null, outside: true });
    expect(db.tables.investigator_private_answers![0]).toMatchObject({ answer: "not_now", outside_work: false });
    // On a message someone sent, the answer goes to the sender and no mark is kept anywhere.
    await answerCardAction({ token: TOKEN, opportunityId: SENT, answer: "not_for_me", reason: null, outside: true });
    expect(db.tables.investigator_private_answers!.some((r) => r.opportunity_id === SENT)).toBe(false);
  });
});
