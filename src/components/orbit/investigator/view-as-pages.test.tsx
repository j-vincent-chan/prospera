/**
 * Looking at someone's pages (`/orbit/as/<id>`). They are built by
 * the same code as the person's own, so each test asks what that must not
 * bring along: anything private, anything that writes, and any way onto the
 * person's own address. Nobody is real.
 */
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({ path: "", db: null as unknown, context: null as unknown }));
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: (fn: unknown) => fn, Suspense: ({ fallback, children }: { fallback: unknown; children: { type?: { name?: string } } }) => (children?.type?.name === "TimeWithGrants" ? fallback : children) }));
vi.mock("server-only", () => ({}));
vi.mock("@/app/(orbit)/orbit/fonts", () => ({ orbitFontVariables: "" }));
vi.mock("@/app/(orbit)/orbit/orbit.css", () => ({}));
vi.mock("@/app/actions/auth", () => ({ signOut: async () => {} }));
vi.mock("@/lib/orbit/context", () => ({ getOrbitContext: async () => world.context }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => world.db }));
vi.mock("next/headers", () => ({ headers: () => ({ get: () => null }), cookies: () => ({ get: () => undefined, getAll: () => [] }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, unstable_cache: (fn: unknown) => fn }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => world.path,
  useSearchParams: () => new URLSearchParams(),
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); },
}));
vi.mock("@/lib/orbit/opportunities/cached-catalog", () => ({ getCatalogIndex: async () => null }));
vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => "fit-v3", FLAG_UNAVAILABLE: /never/ }));
vi.mock("@/lib/fit/investigator-fits", async () => {
  const { surface } = await import("@/lib/orbit/investigator/__support__/world");
  return { loadInvestigatorFitSurface: async () => surface() };
});
vi.mock("@/lib/review/queries", () => ({ loadTeamDecisions: async () => ({ available: true, byKey: new Map() }) }));
vi.mock("@/lib/orbit/today-load", () => ({ loadOverlays: async () => new Map() }));

import Page from "@/app/(orbit-as)/orbit/as/[[...page]]/page";
import { answerCheckAction, removeSavedSearchAction, saveNoticeAction, saveSearchAction, searchListAction, setAwayWeekAction, setSearchAlertAction } from "@/app/actions/orbit-investigator-actions";
import { searchAsAction } from "@/app/actions/orbit-search-as-actions";
import { addTaskAction, sendMessageAction, settleMessageAction } from "@/app/actions/orbit-talk-actions";
import { CLOSED, ELI, FOUND, MAYA, seed, SENT, TEAM } from "@/lib/orbit/investigator/__support__/world";
import { viewAsToken } from "@/lib/orbit/links/paths";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const ADMIN = "00000000-0000-4000-8000-0000000000e1";
const FIXTURE_MAYA = "00000000-0000-4000-8000-000000000001";
const FIXTURE_NOTICE = "00000000-0000-4000-8000-000000000101";
const RULE = { days: 5, dayType: "business", holidayCalendar: "ucsf" };
let db: MemoryDb;
let tables: string[];

function live(over: Record<string, Array<Record<string, unknown>>> = {}, viewer: Record<string, unknown> = {}) {
  db = memoryDb({ ...seed(), investigator_viewers: [{ user_id: ADMIN, team_id: TEAM }], investigator_directions: [], investigator_messages: [], investigator_tasks: [], investigator_away_weeks: [], investigator_notice_notes: [], ...over });
  for (const r of db.tables.investigators ?? []) r.archived_at ??= null;
  tables = [];
  world.db = new Proxy(db as object, { get: (t, k) => (k === "from" ? (name: string) => (tables.push(name), (db as unknown as { from: (n: string) => unknown }).from(name)) : Reflect.get(t, k)) });
  world.context = { fixtures: false, today: "2026-12-21", calendar: "ucsf", routing: RULE, viewer: { id: ADMIN, isAdmin: true, ...viewer }, team: { id: TEAM, name: "Office", archived: false } };
}
beforeEach(() => {
  vi.stubEnv("ORBIT_PROFILE_RECORD", "1");
  live();
});
afterEach(() => vi.unstubAllEnvs());

async function draw(id: string, rest: string[] = [], searchParams: Record<string, string> = {}): Promise<string> {
  // "view=all" names one of Opportunities' lists, which is in the address's query and not its path.
  const view = rest[0]?.startsWith("view=") ? rest[0].slice(5) : null;
  const parts = view ? ["opportunities"] : rest;
  world.path = `/orbit/as/${[id, ...parts].join("/")}`;
  const page = (await Page({ params: { page: [id, ...parts] }, searchParams: view ? { ...searchParams, view } : searchParams })) as ReactElement;
  // Research draws its themes with code loaded when the section opens: the first drawing asks for it, and the next has it.
  if (parts[0] === "research") {
    try {
      renderToString(page);
    } catch {
      await import("@/components/orbit/people/person-research");
      await new Promise((done) => setTimeout(done, 0));
    }
  }
  return renderToString(page).replace(/<!-- -->/g, "");
}

/** Nothing to press that would write, and nothing leading to the person's own address. */
function readOnly(html: string, id: string) {
  expect(html).toContain("Viewing as Maya Chen.");
  // A search can be run from here (owner's request, 2026-12-31): it is a read. Nothing of the person's saved searches is shown, and nothing can be saved.
  expect(html).not.toMatch(/<textarea|Change my answer|Send my answer|Save my answer|Take it back|Leave it put off|No answer needed|This isn’t me|>Undo<|Add a missing|Add something to do|Save this search|Saved searches|data-saved-search|Keep looking for this|Email me new matches|Is this yours\?|\/i\/|\/orbit\/me/);
  for (const [form] of Array.from(html.matchAll(/<form[\s\S]*?<\/form>/g))) expect(form.includes("Sign out") || form.startsWith('<form role="search"'), form.slice(0, 80)).toBe(true);
  for (const [box] of Array.from(html.matchAll(/<input[^>]*type="checkbox"[^>]*>/g))) if (!box.includes("Compare ")) expect(box).toContain("disabled");
  const inside = Array.from(html.matchAll(/href="(\/orbit\/as\/[^"]*)"/g)).map((m) => m[1]!);
  expect(inside.length).toBeGreaterThan(3);
  for (const h of inside) expect(h.startsWith(`/orbit/as/${id}`), h).toBe(true);
}

describe("every page, in the invented world", () => {
  beforeEach(() => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    vi.stubEnv("ORBIT_FIXTURES_INTERFACE", "orbit");
    world.context = { ...(world.context as object), fixtures: true };
  });
  const ask = { talk: "1", plan: "1", changes: "1", learned: "1" };

  it.each([["Today", ["opportunities"]], ["All opportunities", ["view=all"]], ["one opportunity", ["opportunities", FIXTURE_NOTICE]], ["Pursuing", ["view=pursuing"]], ["Overview", ["overview"]], ["Funding", ["grants"]], ["Research", ["research"]]] as Array<[string, string[]]>)("%s is read only and stays with the person", async (_n, rest) => {
    const html = await draw(FIXTURE_MAYA, rest, ask);
    readOnly(html, FIXTURE_MAYA);
    expect(html).not.toContain("There is nothing at this address");
    // Two things the invented person answered for themselves alone.
    if (rest[0] === "pursuits") expect(html).not.toMatch(/After my renewal goes in|Predicting diabetes onset/);
    expect(html).not.toMatch(/Weeks you are away|Back again|aria-pressed="(true|false)"[^>]*>[^<]*<svg[^>]*width="14"/);
    // An interest's count is words here and opens nothing: someone looking runs no search for the person, and an address that names an interest starts none.
    if (rest[0] === "overview") expect(html).toMatch(/open opportunit(?:y|ies) uses? these words today/);
    expect(html).not.toMatch(/data-interest-open|[?&;]interest=/);
    if (rest[0] === "view=all") expect(await draw(FIXTURE_MAYA, rest, { ...ask, interest: "00000000-0000-4000-8000-000000000951" })).toBe(html);
    // Someone looking sees the person's changes to their record, and can make or undo none.
    expect(html).not.toMatch(/data-fix=|Add a missing|>Undo</);
    if (rest[0] === "research") expect(html).toMatch(/data-paper=[\s\S]*id="profile-trials"[\s\S]*data-trial=/);
    if (rest[0] === "grants") expect(html).toMatch(/data-record-made="fixture-change-1"/);
  });

  it("opens on the person's Overview", async () => {
    await expect(draw(FIXTURE_MAYA)).rejects.toThrow(`REDIRECT /orbit/as/${FIXTURE_MAYA}/overview`);
  });

  it("My record has no address there any more", async () => {
    expect(await draw(FIXTURE_MAYA, ["record"], ask)).toContain("There is nothing at this address");
  });
});

describe("what is read, and shown, with things the person keeps private on file", () => {
  const at = "2026-12-20T10:00:00Z";
  const PRIVATE = {
    investigator_private_answers: [
      { investigator_id: MAYA, opportunity_id: FOUND, answer: "not_now", reason: "PRIVATE-REASON", answered_at: at, outside_work: false },
      { investigator_id: MAYA, opportunity_id: CLOSED, answer: "not_now", reason: "PRIVATE-REASON", answered_at: at, outside_work: false },
    ],
    investigator_directions: [{ id: "d1", investigator_id: MAYA, body: "PRIVATE-DIRECTION", shared: false, created_at: at, deleted_at: null }],
    investigator_away_weeks: [{ investigator_id: MAYA, week_start: "2026-12-28" }],
    investigator_notice_notes: [{ investigator_id: MAYA, opportunity_id: FOUND, saved_at: at, checks: { room: "no" }, bring_back_on: "2026-12-21" }],
  };

  it("is the same page as with nothing private on file", async () => {
    for (const rest of [["opportunities"], ["view=all"], ["opportunities", FOUND], ["opportunities", SENT], ["view=pursuing"], ["overview"], ["research"]]) {
      live();
      const before = await draw(MAYA, rest);
      live(PRIVATE);
      const html = await draw(MAYA, rest);
      expect(html, rest.join("/")).toBe(before);
      readOnly(html, MAYA);
      expect(html).not.toContain("PRIVATE");
      expect(tables.filter((t) => /away_weeks|notice_notes/.test(t))).toEqual([]);
      expect(db.writes).toEqual([]);
    }
  });

  it("includes what they and the office wrote to each other, with nowhere to write", async () => {
    live({ investigator_messages: [{ id: "m1", investigator_id: MAYA, team_id: TEAM, opportunity_id: SENT, from_side: "office", author_name: "Alex Rivera", to_name: null, body: "OFFICE-WORDS", created_at: at, settled_at: null }] });
    const html = await draw(MAYA, ["opportunities", SENT]);
    expect(html).toContain("OFFICE-WORDS");
    readOnly(html, MAYA);
  });
});

describe("who, and where", () => {
  it("is refused to anyone without a row, a member, and for someone not in the list, before anything of the person's is read", async () => {
    for (const viewer of [{ id: "00000000-0000-4000-8000-0000000000e2" }, { isAdmin: false }]) {
      live({}, viewer);
      await expect(draw(MAYA)).rejects.toThrow("NOT_FOUND");
      expect(tables.filter((t) => t !== "investigator_viewers")).toEqual([]);
    }
    live();
    db.tables.investigators!.find((r) => r.id === ELI)!.archived_at = at();
    await expect(draw(ELI)).rejects.toThrow("NOT_FOUND");
    await expect(draw("me")).rejects.toThrow("NOT_FOUND");
  });
  const at = () => "2026-12-01T00:00:00Z";

  it("says so for a page that is not theirs", async () => {
    expect(await draw(MAYA, ["opportunities", "nope"])).toContain("There is nothing at this address");
    expect(await draw(MAYA, ["else"])).toContain("There is nothing at this address");
  });
});

describe("the actions", () => {
  it("refuse what stands in the token's place, and write nothing", async () => {
    const token = viewAsToken(MAYA);
    for (const press of [
      () => setAwayWeekAction({ token, week: "2026-12-28", away: true }),
      () => saveNoticeAction({ token, opportunityId: FOUND, saved: true }),
      () => answerCheckAction({ token, opportunityId: FOUND, code: "room", answer: "yes" }),
      () => searchListAction({ token, query: "x", quick: [], order: "first" as never, calendar: "ucsf" }),
      () => saveSearchAction({ token, query: "x" }),
      () => removeSavedSearchAction({ token, id: FOUND }),
      () => setSearchAlertAction({ token, id: FOUND, email: true }),
      () => sendMessageAction({ person: token, opportunityId: SENT, body: "x" }),
      () => settleMessageAction({ person: token, messageId: FOUND }),
      () => addTaskAction({ person: token, opportunityId: SENT, body: "x" }),
    ]) expect((await press()).ok).toBe(false);
    expect(db.writes).toEqual([]);
  });

  it("a search run while looking is checked again, reads nothing the person keeps private, and writes nothing", async () => {
    const ask = { person: MAYA, query: "x", quick: [], order: "first" as const, calendar: "ucsf" as const };
    // The catalog is not there in this world, so an allowed search gets as far as saying so.
    tables = [];
    expect(await searchAsAction(ask)).toEqual({ ok: false, error: "The list of opportunities could not be read just now. Please try again." });
    expect(tables).toContain("investigator_viewers");
    expect(tables.filter((t) => /away_weeks|notice_notes|saved_searches|directions/.test(t))).toEqual([]);
    // Someone not allowed, and a person who has no pages to look at, get no further than the check.
    live({ investigator_viewers: [] });
    expect(await searchAsAction(ask)).toEqual({ ok: false, error: "These pages could not be opened. Please reload and try again." });
    live({}, { isAdmin: false });
    expect((await searchAsAction(ask)).ok).toBe(false);
    live();
    expect((await searchAsAction({ ...ask, person: "00000000-0000-4000-8000-00000000dead" })).ok).toBe(false);
    expect((await searchAsAction({ ...ask, person: "me" })).ok).toBe(false);
    expect(db.writes).toEqual([]);
  });
});
