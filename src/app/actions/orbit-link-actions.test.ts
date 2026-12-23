/**
 * A strategist makes and withdraws a personal link. Every person here is
 * invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createInvestigatorLinkAction, withdrawInvestigatorLinkAction } from "@/app/actions/orbit-link-actions";
import { FIXTURES_ACTION_MESSAGE } from "@/lib/orbit/fixtures/mode";
import { resolveLink } from "@/lib/orbit/links/store";
import { hashToken, TOKEN_SHAPE } from "@/lib/orbit/links/token";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const TEAM = "00000000-0000-4000-8000-0000000000a1";
const MAYA = "00000000-0000-4000-8000-0000000000b1";
const QUIET = "00000000-0000-4000-8000-0000000000b3";

const world = vi.hoisted(() => ({ db: null as unknown, guard: null as unknown, fixtures: false, revalidated: [] as string[] }));
vi.mock("next/cache", () => ({ revalidatePath: (path: string) => void world.revalidated.push(path) }));
vi.mock("@/lib/orbit/fixtures/mode", async (orig) => ({ ...(await orig<Record<string, unknown>>()), orbitFixtures: () => world.fixtures }));
vi.mock("@/lib/orbit/require-orbit", () => ({ requireOrbit: async () => world.guard }));

let db: MemoryDb;
let said: ReturnType<typeof vi.spyOn>[];
beforeEach(() => {
  db = memoryDb({ investigator_links: [], investigators: [{ id: MAYA, full_name: "Maya Chen", archived_at: null, do_not_contact_at: null }, { id: QUIET, full_name: "Sana Ellis", archived_at: null, do_not_contact_at: "2026-11-01T00:00:00Z" }] });
  world.db = db;
  world.guard = { ok: true, admin: db, actor: { userId: "user-1", teamId: TEAM } };
  world.fixtures = false;
  world.revalidated = [];
  said = (["log", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});

describe("making a personal link", () => {
  it("gives the address once, keeps only its hash, and sends nothing", async () => {
    const made = await createInvestigatorLinkAction({ investigatorId: MAYA });
    if (!made.ok) throw new Error(made.error);
    expect(made.path).toMatch(/^\/i\/[A-Za-z0-9_-]{43}$/);
    const token = made.path.slice(3);
    expect(token).toMatch(TOKEN_SHAPE);
    expect(db.tables.investigator_links).toEqual([expect.objectContaining({ team_id: TEAM, investigator_id: MAYA, created_by: "user-1", token_hash: hashToken(token) })]);
    // The address is in the answer and nowhere else.
    expect(JSON.stringify([db.tables, said.map((s) => s.mock.calls)])).not.toContain(token);
    expect(db.writes.map((w) => w.table)).toEqual(["investigator_links"]);
    expect(world.revalidated).toEqual([`/orbit/people/${MAYA}`]);
    expect(await resolveLink(db as never, token)).toMatchObject({ investigatorId: MAYA, teamId: TEAM });
  });

  it("is refused for someone who asked not to be contacted, and for someone not in the directory", async () => {
    expect(await createInvestigatorLinkAction({ investigatorId: QUIET })).toEqual({ ok: false, error: "This person asked not to be contacted. No link was made." });
    expect(await createInvestigatorLinkAction({ investigatorId: "00000000-0000-4000-8000-00000000ffff" })).toEqual({ ok: false, error: "That person is not in the directory." });
    expect(await createInvestigatorLinkAction({ investigatorId: "nobody" })).toEqual({ ok: false, error: "That person is not in the directory." });
    expect(db.writes).toEqual([]);
  });

  it("needs a member of a team with Orbit on", async () => {
    world.guard = { ok: false, error: "Orbit is not turned on for this team." };
    expect(await createInvestigatorLinkAction({ investigatorId: MAYA })).toEqual({ ok: false, error: "Orbit is not turned on for this team." });
    expect(await withdrawInvestigatorLinkAction({ linkId: "00000000-0000-4000-8000-00000000aaaa" })).toEqual({ ok: false, error: "Orbit is not turned on for this team." });
    expect(db.writes).toEqual([]);
  });

  it("writes nothing in fixtures mode", async () => {
    world.fixtures = true;
    expect(await createInvestigatorLinkAction({ investigatorId: MAYA })).toEqual({ ok: false, fixtures: true, error: FIXTURES_ACTION_MESSAGE });
    expect(db.writes).toEqual([]);
  });
});

describe("withdrawing a link", () => {
  it("stops it opening, and is held to the strategist's own team", async () => {
    const made = await createInvestigatorLinkAction({ investigatorId: MAYA });
    if (!made.ok) throw new Error(made.error);
    const token = made.path.slice(3);
    const linkId = "00000000-0000-4000-8000-00000000aaaa";
    db.tables.investigator_links![0]!.id = linkId;

    world.guard = { ok: true, admin: db, actor: { userId: "user-9", teamId: "00000000-0000-4000-8000-0000000000a2" } };
    expect(await withdrawInvestigatorLinkAction({ linkId })).toEqual({ ok: false, error: "That link is already withdrawn." });
    expect(await resolveLink(db as never, token)).not.toBeNull();

    world.guard = { ok: true, admin: db, actor: { userId: "user-1", teamId: TEAM } };
    expect(await withdrawInvestigatorLinkAction({ linkId })).toEqual({ ok: true });
    expect(await resolveLink(db as never, token)).toBeNull();
  });
});
