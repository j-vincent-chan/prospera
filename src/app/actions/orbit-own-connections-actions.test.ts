/**
 * The one thing the Connections map on a person's own pages asks for after
 * the page has loaded: the papers behind a pair. Who the person is comes
 * from the server, and the pair must be theirs. Everyone here is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  fixtures: false,
  /** Who the signed-in account or the link is, or null where neither opens anything. */
  opened: null as { admin: { by: string }; link: { investigatorId: string; teamId: string } } | null,
  /** Whether the signed-in account may look at other people's pages, and whether it is signed in at all. */
  viewer: false,
  signedIn: true,
  known: new Set<string>(),
  asked: [] as unknown[][],
  keys: [] as string[],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/orbit/fixtures/mode", () => ({ orbitFixtures: () => world.fixtures }));
vi.mock("@/lib/orbit/fixtures/talk", () => ({ FIXTURE_ME: "fixture-me" }));
vi.mock("@/lib/orbit/links/open", () => ({ openPages: async (key: string) => (world.keys.push(key), world.opened) }));
vi.mock("@/lib/orbit/context", () => ({
  getOrbitContext: async () => {
    if (!world.signedIn) throw new Error("NEXT_NOT_FOUND");
    return { fixtures: false };
  },
}));
vi.mock("@/lib/orbit/investigator/view-as", () => ({ openViewAs: async () => (world.viewer ? { by: "viewer" } : null), viewableName: async (_db: unknown, id: string) => (world.known.has(id) ? "Someone" : null) }));
vi.mock("@/lib/orbit/connections/load", () => ({ loadOwnPairEvidence: async (...a: unknown[]) => (world.asked.push(a), a[2] === "atlas-me" ? { together: [] } : null) }));

import { loadOwnPairEvidenceAction } from "@/app/actions/orbit-own-connections-actions";
import { viewAsToken } from "@/lib/orbit/links/paths";

const TOKEN = "t".repeat(43);
const MAYA = "00000000-0000-4000-8000-000000000001";
const REFUSED = { ok: false, error: "The papers could not be read just now." };
const pair = { first: "atlas-me", second: "atlas-other" };

beforeEach(() => void Object.assign(world, { fixtures: false, opened: { admin: { by: "link" }, link: { investigatorId: MAYA, teamId: "team" } }, viewer: false, signedIn: true, known: new Set([MAYA]), asked: [], keys: [] }));

describe("the papers behind a pair on a person's own map", () => {
  it.each([["their own account", "me"], ["a personal link", TOKEN]])("are read for the person %s opens", async (_what, token) => {
    expect(await loadOwnPairEvidenceAction({ token, ...pair })).toEqual({ ok: true, evidence: { together: [] } });
    expect(world.keys).toEqual([token]);
    expect(world.asked).toEqual([[{ by: "link" }, MAYA, "atlas-me", "atlas-other"]]);
  });

  it("are refused where the account or the link opens nothing, with nothing read", async () => {
    world.opened = null;
    for (const token of ["me", TOKEN]) expect(await loadOwnPairEvidenceAction({ token, ...pair })).toEqual(REFUSED);
    expect(world.asked).toEqual([]);
  });

  it("are refused for a pair that is not the person's own", async () => {
    expect(await loadOwnPairEvidenceAction({ token: "me", first: "atlas-other", second: "atlas-third" })).toEqual(REFUSED);
  });

  it("someone allowed to look reads the pairs of the person looked at, and nobody else can by naming them", async () => {
    world.opened = null;
    world.viewer = true;
    expect(await loadOwnPairEvidenceAction({ token: viewAsToken(MAYA), ...pair })).toEqual({ ok: true, evidence: { together: [] } });
    expect(world.asked).toEqual([[{ by: "viewer" }, MAYA, "atlas-me", "atlas-other"]]);
    expect(world.keys).toEqual([]);
    world.asked.length = 0;
    // Not allowed to look, not signed in, someone not in the directory, and something that is not an id.
    world.viewer = false;
    expect(await loadOwnPairEvidenceAction({ token: viewAsToken(MAYA), ...pair })).toEqual(REFUSED);
    world.viewer = true;
    world.signedIn = false;
    expect(await loadOwnPairEvidenceAction({ token: viewAsToken(MAYA), ...pair })).toEqual(REFUSED);
    world.signedIn = true;
    expect(await loadOwnPairEvidenceAction({ token: viewAsToken("00000000-0000-4000-8000-000000000009"), ...pair })).toEqual(REFUSED);
    expect(await loadOwnPairEvidenceAction({ token: "as/anyone", ...pair })).toEqual(REFUSED);
    expect(world.asked).toEqual([]);
  });

  it("refuses anything that is not a pair of plain ids, or not a key to someone's pages", async () => {
    for (const bad of [{ token: "me", first: "atlas-me", second: "atlas-me" }, { token: "me", first: "a b", second: "atlas-other" }, { token: "me", first: "atlas-me", second: "x'; drop" }, { token: "", ...pair }, { token: "not-a-token", ...pair }]) expect(await loadOwnPairEvidenceAction(bad), JSON.stringify(bad)).toEqual(REFUSED);
    expect(world.asked).toEqual([]);
    expect(world.keys).toEqual([]);
  });

  it("in fixtures mode answers for the invented person, whatever the key", async () => {
    world.fixtures = true;
    expect(await loadOwnPairEvidenceAction({ token: "me", ...pair })).toEqual({ ok: true, evidence: { together: [] } });
    expect(world.asked).toEqual([[null, "fixture-me", "atlas-me", "atlas-other"]]);
    expect(world.keys).toEqual([]);
  });
});
