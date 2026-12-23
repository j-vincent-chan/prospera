/**
 * A person's notes: who may write one, that a note is one team's own, that
 * only its author removes it, that nothing is written in fixtures mode or
 * for a team without the switch, and that a call about a notice goes to
 * Outreach through the Outreach board's own action.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Note = { id: string; team_id: string; investigator_id: string; body: string; author_id: string | null; deleted_at: string | null };

const world = vi.hoisted(() => ({
  guard: null as unknown,
  guardAsks: [] as string[],
  teamInterface: "orbit_preview" as string,
  /** The directory: ids of people who are there and not archived. */
  people: new Set<string>(),
  /** The notes table. Null when the migration has not been applied. */
  notes: [] as Note[] | null,
  /** Places on the Outreach board: recipient id to its person and team. */
  recipients: new Map<string, { investigator_id: string; team_id: string; removed: boolean }>(),
  calls: [] as Array<{ recipientId: string; note: string }>,
  callAnswer: { ok: true } as { ok: true } | { ok: false; error: string },
  writes: [] as Array<{ kind: "insert" | "update"; row: Record<string, unknown> }>,
  paths: [] as string[],
  serial: 0,
}));

vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn, revalidatePath: (p: string) => void world.paths.push(p), revalidateTag: vi.fn() }));
vi.mock("@/lib/team/require-team", () => ({
  requireTeamRole: async (minRole: string) => {
    world.guardAsks.push(minRole);
    return world.guard;
  },
}));
vi.mock("@/lib/orbit/interface", async (orig) => ({ ...(await orig<Record<string, unknown>>()), loadTeamInterface: async () => world.teamInterface }));
vi.mock("@/app/actions/outreach-match-actions", () => ({
  logMatchCallAction: async (input: { recipientId: string; note: string }) => {
    world.calls.push(input);
    return world.callAnswer;
  },
}));

import { addPersonNoteAction, logPersonCallAction, removePersonNoteAction, restorePersonNoteAction } from "@/app/actions/orbit-people-actions";

const MAYA = "00000000-0000-4000-8000-000000000001";
const ELI = "00000000-0000-4000-8000-000000000002";
const GONE = "00000000-0000-4000-8000-000000000099";
const PLACE = "00000000-0000-4000-8000-000000000501";
const NOTE = "00000000-0000-4000-8000-000000000601";
const missing = { message: 'Could not find the table "public.investigator_notes" in the schema cache' };

/** A stand-in service client: the directory, the notes table and the Outreach board's places. */
const admin = {
  from(table: string) {
    const filters: Record<string, unknown> = {};
    let op: "select" | "insert" | "update" = "select";
    let payload: Record<string, unknown> | null = null;
    const run = async () => {
      if (table === "investigators") return { data: world.people.has(String(filters.id)) ? { id: filters.id } : null, error: null };
      if (table === "outreach_recipients") {
        const r = world.recipients.get(String(filters.id));
        if (!r || r.removed || r.team_id !== filters["outreach_items.team_id"]) return { data: null, error: null };
        return { data: { id: filters.id, investigator_id: r.investigator_id, outreach_items: { team_id: r.team_id } }, error: null };
      }
      if (table !== "investigator_notes") throw new Error(`unexpected table ${table}`);
      if (!world.notes) return { data: null, error: missing };
      if (op === "insert") {
        const row: Note = { id: `00000000-0000-4000-8000-0000000007${String(++world.serial).padStart(2, "0")}`, deleted_at: null, ...(payload as Omit<Note, "id" | "deleted_at">) };
        world.writes.push({ kind: "insert", row: payload! });
        world.notes.push(row);
        return { data: { id: row.id }, error: null };
      }
      const found = world.notes.find((n) => n.id === filters.id && n.team_id === filters.team_id) ?? null;
      if (op === "update") {
        world.writes.push({ kind: "update", row: { id: filters.id, team_id: filters.team_id, ...payload! } });
        if (found) Object.assign(found, payload);
        return { data: null, error: null };
      }
      return { data: found, error: null };
    };
    const q = {
      select: () => q,
      eq: (column: string, value: unknown) => ((filters[column] = value), q),
      is: () => q,
      insert: (row: Record<string, unknown>) => ((op = "insert"), (payload = row), q),
      update: (row: Record<string, unknown>) => ((op = "update"), (payload = row), q),
      maybeSingle: run,
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => run().then(resolve, reject),
    };
    return q;
  },
};

const guardFor = (userId: string, teamId = "team-1") => ({ ok: true, actor: { userId, teamId, role: "member", email: null, authEmail: null, fullName: null }, admin, session: {} });

beforeEach(() => {
  world.guard = guardFor("user-1");
  world.guardAsks = [];
  world.teamInterface = "orbit_preview";
  world.people = new Set([MAYA, ELI]);
  world.notes = [];
  world.recipients = new Map([[PLACE, { investigator_id: MAYA, team_id: "team-1", removed: false }]]);
  world.calls = [];
  world.callAnswer = { ok: true };
  world.writes = [];
  world.paths = [];
  world.serial = 0;
  vi.stubEnv("ORBIT_FIXTURES", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("adding a note", () => {
  it("saves the note for the viewer's team, in their name, and answers with its id", async () => {
    const res = await addPersonNoteAction({ investigatorId: MAYA, body: "  Prefers a short call.  " });
    expect(res).toEqual({ ok: true, noteId: world.notes![0]!.id });
    expect(world.notes).toEqual([{ id: res.ok ? res.noteId : "", team_id: "team-1", investigator_id: MAYA, body: "Prefers a short call.", author_id: "user-1", deleted_at: null }]);
    expect(world.guardAsks).toEqual(["member"]);
    expect(world.paths).toEqual([`/orbit/people/${MAYA}`]);
  });

  it("takes the team and the author from the session, never from the request", async () => {
    const sneaky = { investigatorId: MAYA, body: "A note.", team_id: "team-2", teamId: "team-2", author_id: "user-9" } as unknown as { investigatorId: string; body: string };
    await addPersonNoteAction(sneaky);
    expect(world.notes![0]).toMatchObject({ team_id: "team-1", author_id: "user-1" });
  });

  it("refuses an empty note, one that is too long, and a malformed id", async () => {
    for (const input of [{ investigatorId: MAYA, body: "   " }, { investigatorId: MAYA, body: "x".repeat(2001) }, { investigatorId: "maya", body: "A note." }]) {
      expect((await addPersonNoteAction(input)).ok).toBe(false);
    }
    expect(world.writes).toEqual([]);
    expect(world.guardAsks).toEqual([]);
  });

  it("refuses a person who is not in the directory", async () => {
    expect(await addPersonNoteAction({ investigatorId: GONE, body: "A note." })).toEqual({ ok: false, error: "That person is not in the directory." });
    expect(world.writes).toEqual([]);
  });

  it("says the database change is needed when the table is not there", async () => {
    world.notes = null;
    const res = await addPersonNoteAction({ investigatorId: MAYA, body: "A note." });
    expect(res).toEqual({ ok: false, error: "Notes need a database change that has not been applied yet (investigator_notes). Nothing was saved." });
    expect(world.paths).toEqual([]);
  });

  it("writes nothing in fixtures mode, and asks for no session", async () => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect(await addPersonNoteAction({ investigatorId: MAYA, body: "A note." })).toEqual({ ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." });
    expect(world.guardAsks).toEqual([]);
    expect(world.writes).toEqual([]);
  });

  it("refuses a team without the switch", async () => {
    world.teamInterface = "classic";
    expect(await addPersonNoteAction({ investigatorId: MAYA, body: "A note." })).toEqual({ ok: false, error: "Orbit is not turned on for this team." });
    expect(world.writes).toEqual([]);
  });

  it("refuses someone who is not signed in to a team", async () => {
    world.guard = { ok: false, error: "Not signed in." };
    expect(await addPersonNoteAction({ investigatorId: MAYA, body: "A note." })).toEqual({ ok: false, error: "Not signed in." });
    expect(world.writes).toEqual([]);
  });
});

describe("removing and bringing back a note", () => {
  const seed = (over: Partial<Note> = {}) => world.notes!.push({ id: NOTE, team_id: "team-1", investigator_id: MAYA, body: "Prefers a short call.", author_id: "user-1", deleted_at: null, ...over });

  it("stamps the note as removed and keeps the row", async () => {
    seed();
    expect(await removePersonNoteAction({ noteId: NOTE })).toEqual({ ok: true });
    expect(world.notes![0]!.deleted_at).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(world.notes![0]!.body).toBe("Prefers a short call.");
    expect(world.paths).toEqual([`/orbit/people/${MAYA}`]);
  });

  it("lets only the author remove a note", async () => {
    seed({ author_id: "user-2" });
    expect(await removePersonNoteAction({ noteId: NOTE })).toEqual({ ok: false, error: "Only the person who wrote a note can remove it." });
    expect(world.notes![0]!.deleted_at).toBeNull();
    expect(world.writes).toEqual([]);
  });

  it("does not find another team's note", async () => {
    seed({ team_id: "team-2" });
    expect(await removePersonNoteAction({ noteId: NOTE })).toEqual({ ok: false, error: "That note is no longer there." });
    expect(await restorePersonNoteAction({ noteId: NOTE })).toEqual({ ok: false, error: "That note is no longer there." });
    expect(world.writes).toEqual([]);
  });

  it("refuses to remove a note that is already removed", async () => {
    seed({ deleted_at: "2026-12-20T10:00:00Z" });
    expect(await removePersonNoteAction({ noteId: NOTE })).toEqual({ ok: false, error: "That note is no longer there." });
  });

  it("brings back a note its author removed", async () => {
    seed({ deleted_at: "2026-12-20T10:00:00Z" });
    expect(await restorePersonNoteAction({ noteId: NOTE })).toEqual({ ok: true });
    expect(world.notes![0]!.deleted_at).toBeNull();
  });

  it("does not let someone else bring a note back", async () => {
    seed({ author_id: "user-2", deleted_at: "2026-12-20T10:00:00Z" });
    expect(await restorePersonNoteAction({ noteId: NOTE })).toEqual({ ok: false, error: "Only the person who wrote a note can remove it." });
    expect(world.notes![0]!.deleted_at).not.toBeNull();
  });

  it("bringing back a note that is already there changes nothing", async () => {
    seed();
    expect(await restorePersonNoteAction({ noteId: NOTE })).toEqual({ ok: true });
    expect(world.writes).toEqual([]);
  });

  it("refuses a malformed id, and writes nothing in fixtures mode", async () => {
    expect(await removePersonNoteAction({ noteId: "note" })).toEqual({ ok: false, error: "Invalid request." });
    seed();
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect((await removePersonNoteAction({ noteId: NOTE })).ok).toBe(false);
    expect((await restorePersonNoteAction({ noteId: NOTE })).ok).toBe(false);
    expect(world.writes).toEqual([]);
  });
});

describe("logging a call about a notice", () => {
  it("hands the note to the Outreach board's own action", async () => {
    expect(await logPersonCallAction({ investigatorId: MAYA, recipientId: PLACE, note: " Spoke on Tuesday. " })).toEqual({ ok: true });
    expect(world.calls).toEqual([{ recipientId: PLACE, note: "Spoke on Tuesday." }]);
    expect(world.paths).toEqual([`/orbit/people/${MAYA}`]);
    // A call is kept in Outreach. Nothing is written to the notes table.
    expect(world.writes).toEqual([]);
  });

  it("refuses a place that belongs to someone else", async () => {
    expect(await logPersonCallAction({ investigatorId: ELI, recipientId: PLACE, note: "Spoke." })).toEqual({ ok: false, error: "That match is not on your team's board." });
    expect(world.calls).toEqual([]);
  });

  it("refuses a place on another team's board, and one that was removed", async () => {
    world.recipients.set(PLACE, { investigator_id: MAYA, team_id: "team-2", removed: false });
    expect((await logPersonCallAction({ investigatorId: MAYA, recipientId: PLACE, note: "Spoke." })).ok).toBe(false);
    world.recipients.set(PLACE, { investigator_id: MAYA, team_id: "team-1", removed: true });
    expect((await logPersonCallAction({ investigatorId: MAYA, recipientId: PLACE, note: "Spoke." })).ok).toBe(false);
    expect(world.calls).toEqual([]);
  });

  it("passes on what the Outreach action answers", async () => {
    world.callAnswer = { ok: false, error: "That match is not on your team's board." };
    expect(await logPersonCallAction({ investigatorId: MAYA, recipientId: PLACE, note: "Spoke." })).toEqual({ ok: false, error: "That match is not on your team's board." });
    expect(world.paths).toEqual([]);
  });

  it("refuses an empty line, writes nothing in fixtures mode and refuses a team without the switch", async () => {
    expect((await logPersonCallAction({ investigatorId: MAYA, recipientId: PLACE, note: "  " })).ok).toBe(false);
    vi.stubEnv("ORBIT_FIXTURES", "1");
    expect(await logPersonCallAction({ investigatorId: MAYA, recipientId: PLACE, note: "Spoke." })).toEqual({ ok: false, fixtures: true, error: "Fixtures mode. Nothing was saved or sent." });
    vi.stubEnv("ORBIT_FIXTURES", "");
    world.teamInterface = "classic";
    expect(await logPersonCallAction({ investigatorId: MAYA, recipientId: PLACE, note: "Spoke." })).toEqual({ ok: false, error: "Orbit is not turned on for this team." });
    expect(world.calls).toEqual([]);
  });
});
