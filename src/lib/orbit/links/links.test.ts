/**
 * Personal links: the token, the limit on wrong tries, and the store.
 * Every person and id here is invented.
 */
import { describe, expect, it } from "vitest";
import { isLimited, MAX_CALLERS, MAX_WRONG_TRIES, noteWrongTry, TRY_WINDOW_MS, type TryLog } from "@/lib/orbit/links/limit";
import { createLink, LINKS_NOT_SET_UP, listLinks, MAX_ACTIVE_LINKS, resolveLink, revokeLink, revokeOwnLink, teamHasLinked } from "@/lib/orbit/links/store";
import { expiryFrom, hashToken, LINK_DAYS, linkPath, mintToken, TOKEN_BYTES, TOKEN_SHAPE } from "@/lib/orbit/links/token";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";

const NOW = new Date("2026-12-21T18:00:00Z");
const TEAM = "team-1";
const MAYA = "person-maya";
const db = (seed: Record<string, Array<Record<string, unknown>>> = {}) => memoryDb({ investigator_links: [], ...seed });
const asClient = (d: ReturnType<typeof memoryDb>) => d as never;

describe("the token", () => {
  it("is 32 random bytes in URL-safe letters, and different every time", () => {
    const made = Array.from({ length: 50 }, () => mintToken());
    for (const t of made) expect(t).toMatch(TOKEN_SHAPE);
    expect(new Set(made).size).toBe(50);
    expect(Buffer.from(made[0]!, "base64url")).toHaveLength(TOKEN_BYTES);
    expect(TOKEN_BYTES).toBeGreaterThanOrEqual(32);
  });

  it("is stored as its SHA-256 only", () => {
    const t = mintToken();
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(t)).toBe(hashToken(t));
    expect(hashToken(t)).not.toContain(t);
    expect(hashToken(t)).not.toBe(hashToken(mintToken()));
  });

  it("opens /i/<token> and lasts sixty days", () => {
    expect(linkPath("abc")).toBe("/i/abc");
    expect(LINK_DAYS).toBe(60);
    expect(expiryFrom(NOW).toISOString()).toBe("2027-02-19T18:00:00.000Z");
  });
});

describe("the limit on wrong tries", () => {
  it("lets a caller through until its wrong tries are used up, then not until the window passes", () => {
    const log: TryLog = new Map();
    for (let i = 0; i < MAX_WRONG_TRIES; i++) {
      expect(isLimited(log, "a", 1000 + i)).toBe(false);
      noteWrongTry(log, "a", 1000 + i);
    }
    expect(isLimited(log, "a", 2000)).toBe(true);
    // Another caller is not affected.
    expect(isLimited(log, "b", 2000)).toBe(false);
    expect(isLimited(log, "a", 1000 + MAX_WRONG_TRIES + TRY_WINDOW_MS)).toBe(false);
  });

  it("forgets the oldest callers before it can grow without end", () => {
    const log: TryLog = new Map();
    for (let i = 0; i < MAX_CALLERS + 25; i++) noteWrongTry(log, `caller-${i}`, 5);
    expect(log.size).toBe(MAX_CALLERS);
    expect(log.has("caller-0")).toBe(false);
  });
});

describe("making a link", () => {
  it("gives the token once and keeps only its hash", async () => {
    const d = db();
    const made = await createLink(asClient(d), { teamId: TEAM, investigatorId: MAYA, createdBy: "user-1", now: NOW });
    if (!made.ok) throw new Error(made.error);
    expect(made.token).toMatch(TOKEN_SHAPE);
    const row = d.tables.investigator_links![0]!;
    expect(row).toMatchObject({ team_id: TEAM, investigator_id: MAYA, created_by: "user-1", token_hash: hashToken(made.token), expires_at: "2027-02-19T18:00:00.000Z" });
    // The token itself is nowhere in the database or in what was written.
    expect(JSON.stringify(d.tables)).not.toContain(made.token);
    expect(JSON.stringify(d.writes)).not.toContain(made.token);
  });

  it("keeps a few working links for one person, and withdraws the oldest past that", async () => {
    const d = db();
    for (let i = 0; i < MAX_ACTIVE_LINKS + 2; i++) await createLink(asClient(d), { teamId: TEAM, investigatorId: MAYA, createdBy: "user-1", now: new Date(NOW.getTime() + i * 1000) });
    const rows = d.tables.investigator_links!;
    expect(rows).toHaveLength(MAX_ACTIVE_LINKS + 2);
    expect(rows.filter((r) => !r.revoked_at)).toHaveLength(MAX_ACTIVE_LINKS);
    expect(await listLinks(asClient(d), TEAM, MAYA, NOW)).toHaveLength(MAX_ACTIVE_LINKS);
  });

  it("says the table is not there, and makes nothing, on a database without it", async () => {
    const missing = { from: () => { const q: Record<string, unknown> = {}; for (const m of ["select", "eq", "order", "limit", "insert", "single"]) q[m] = () => q; q.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "Could not find the table 'public.investigator_links' in the schema cache" } }).then(resolve); return q; } };
    expect(await listLinks(missing as never, TEAM, MAYA, NOW)).toBeNull();
    expect(await createLink(missing as never, { teamId: TEAM, investigatorId: MAYA, createdBy: "user-1", now: NOW })).toEqual({ ok: false, error: LINKS_NOT_SET_UP });
  });
});

describe("opening a link", () => {
  const seeded = async () => {
    const d = db();
    const made = await createLink(asClient(d), { teamId: TEAM, investigatorId: MAYA, createdBy: "user-1", now: NOW });
    if (!made.ok) throw new Error(made.error);
    d.writes.length = 0;
    return { d, token: made.token, linkId: made.linkId };
  };

  it("gives the person and the office from the stored row, and records nothing", async () => {
    const { d, token, linkId } = await seeded();
    expect(await resolveLink(asClient(d), token, NOW)).toEqual({ linkId, investigatorId: MAYA, teamId: TEAM });
    expect(d.writes).toEqual([]);
  });

  it("answers the same for a guessed, a malformed, an expired and a withdrawn link", async () => {
    const { d, token, linkId } = await seeded();
    const guessed = await resolveLink(asClient(d), mintToken(), NOW);
    const malformed = await resolveLink(asClient(d), "not-a-token", NOW);
    const empty = await resolveLink(asClient(d), "", NOW);
    const expired = await resolveLink(asClient(d), token, new Date(NOW.getTime() + (LINK_DAYS + 1) * 86_400_000));
    await revokeLink(asClient(d), { teamId: TEAM, linkId, now: NOW });
    const withdrawn = await resolveLink(asClient(d), token, NOW);
    expect([guessed, malformed, empty, expired, withdrawn]).toEqual([null, null, null, null, null]);
  });

  it("does not ask the database about something that cannot be a token", async () => {
    let asked = 0;
    const counting = { from: () => (asked++, {}) };
    for (const bad of ["", "abc", "x".repeat(42), "x".repeat(44), `${"x".repeat(42)}!`, "../../etc/passwd"]) await resolveLink(counting as never, bad, NOW);
    expect(asked).toBe(0);
  });

  it("stops working the moment it expires", async () => {
    const { d, token } = await seeded();
    const end = expiryFrom(NOW).getTime();
    expect(await resolveLink(asClient(d), token, new Date(end - 1))).not.toBeNull();
    expect(await resolveLink(asClient(d), token, new Date(end))).toBeNull();
  });
});

describe("withdrawing a link", () => {
  it("is held to the team that made it", async () => {
    const d = db();
    const made = await createLink(asClient(d), { teamId: TEAM, investigatorId: MAYA, createdBy: "user-1", now: NOW });
    if (!made.ok) throw new Error(made.error);
    expect(await revokeLink(asClient(d), { teamId: "another-team", linkId: made.linkId, now: NOW })).toEqual({ ok: false, error: "That link is already withdrawn." });
    expect(await resolveLink(asClient(d), made.token, NOW)).not.toBeNull();
    expect(await revokeLink(asClient(d), { teamId: TEAM, linkId: made.linkId, now: NOW })).toEqual({ ok: true, investigatorId: MAYA });
    expect(await resolveLink(asClient(d), made.token, NOW)).toBeNull();
    expect(await listLinks(asClient(d), TEAM, MAYA, NOW)).toEqual([]);
  });

  it("lets the person who opened it withdraw that one link and no other", async () => {
    const d = db();
    const first = await createLink(asClient(d), { teamId: TEAM, investigatorId: MAYA, createdBy: "user-1", now: NOW });
    const second = await createLink(asClient(d), { teamId: TEAM, investigatorId: MAYA, createdBy: "user-1", now: new Date(NOW.getTime() + 1000) });
    if (!first.ok || !second.ok) throw new Error("not made");
    expect(await revokeOwnLink(asClient(d), first.linkId, NOW)).toBe(true);
    expect(await resolveLink(asClient(d), first.token, NOW)).toBeNull();
    expect(await resolveLink(asClient(d), second.token, NOW)).not.toBeNull();
  });

  it("remembers that a team once gave a person a link, also after it is withdrawn", async () => {
    const d = db();
    expect(await teamHasLinked(asClient(d), TEAM, MAYA)).toBe(false);
    const made = await createLink(asClient(d), { teamId: TEAM, investigatorId: MAYA, createdBy: "user-1", now: NOW });
    if (!made.ok) throw new Error(made.error);
    await revokeLink(asClient(d), { teamId: TEAM, linkId: made.linkId, now: NOW });
    expect(await teamHasLinked(asClient(d), TEAM, MAYA)).toBe(true);
    expect(await teamHasLinked(asClient(d), "another-team", MAYA)).toBe(false);
  });
});
