/**
 * A person's own photo, through its two actions, with a stand-in database
 * and file store. The question most tests ask: a link, or an account, can
 * put up or take away the photo of the one person it is for, and of nobody
 * else. Nobody here is real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeOwnPhotoAction, uploadOwnPhotoAction } from "@/app/actions/orbit-own-photo-actions";
import { ELI, EXPIRED_TOKEN, MAYA, seed, TEAM, TOKEN, WITHDRAWN_TOKEN } from "@/lib/orbit/investigator/__support__/world";
import { OWN_ACCOUNT, viewAsToken } from "@/lib/orbit/links/paths";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

const ME = "00000000-0000-4000-8000-0000000000d1";
const world = vi.hoisted(() => ({ db: null as unknown, user: null as string | null, team: "", files: new Map<string, { type: string; bytes: number }>(), paths: [] as string[] }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => world.db }));
vi.mock("next/headers", () => ({ headers: () => ({ get: () => null }) }));
vi.mock("next/cache", () => ({ revalidatePath: (p: string) => void world.paths.push(p), unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/orbit/require-orbit", () => ({ requireOrbit: async () => (world.user ? { ok: true, actor: { userId: world.user, teamId: world.team }, admin: world.db, session: world.db } : { ok: false, error: "Sign in to continue." }) }));

const INVALID = { ok: false, error: "This link is not valid any more. Nothing was saved." };
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const form = (token: string, bytes: number[] | Uint8Array, name = "photo.jpg", type = "image/jpeg", more: Record<string, string> = {}) => {
  const f = new FormData();
  f.set("token", token);
  f.set("file", new File([new Uint8Array(bytes)], name, { type }));
  for (const [k, v] of Object.entries(more)) f.set(k, v);
  return f;
};

let db: MemoryDb;
const photos = () => db.tables.investigator_photos ?? [];

/** The bucket, standing in: what was put there, and what was taken away. */
const storage = {
  from: (bucket: string) => ({
    upload: async (path: string, body: Buffer, opts: { contentType: string }) => {
      expect(bucket).toBe("investigator-photos");
      world.files.set(path, { type: opts.contentType, bytes: body.length });
      return { data: { path }, error: null };
    },
    remove: async (paths: string[]) => (paths.forEach((p) => world.files.delete(p)), { data: null, error: null }),
    createSignedUrl: async (path: string) => ({ data: { signedUrl: `https://files.example/${path}?token=t` }, error: null }),
  }),
};

beforeEach(() => {
  db = memoryDb({ ...seed(), investigator_accounts: [{ user_id: ME, investigator_id: MAYA, team_id: TEAM }], investigator_photos: [] });
  world.db = Object.assign(db, { storage });
  world.user = null;
  world.team = TEAM;
  world.files = new Map();
  world.paths = [];
});
afterEach(() => vi.unstubAllEnvs());

describe("putting up a photo of oneself", () => {
  it("from a personal link: the file is stored under the person the link is for, and the record points at it", async () => {
    const res = await uploadOwnPhotoAction(form(TOKEN, JPEG));
    const [path] = Array.from(world.files.keys());
    expect(path).toMatch(new RegExp(`^${MAYA}/[0-9a-f]{16}\\.jpg$`));
    expect(world.files.get(path!)).toEqual({ type: "image/jpeg", bytes: JPEG.length });
    expect(photos()).toEqual([expect.objectContaining({ investigator_id: MAYA, storage_path: path, mime_type: "image/jpeg", uploaded_by: null })]);
    expect(res).toEqual({ ok: true, url: `https://files.example/${path}?token=t` });
    // The office's pages show the same photo.
    expect(world.paths).toEqual(["/orbit"]);
  });

  it("from an account that is also an investigator: the person is the account's own", async () => {
    expect(await uploadOwnPhotoAction(form(OWN_ACCOUNT, JPEG))).toEqual(INVALID);
    world.user = ME;
    expect((await uploadOwnPhotoAction(form(OWN_ACCOUNT, JPEG))).ok).toBe(true);
    expect(photos()).toEqual([expect.objectContaining({ investigator_id: MAYA })]);
  });

  it("takes the person from the link and from nothing in the request", async () => {
    const res = await uploadOwnPhotoAction(form(TOKEN, JPEG, "photo.jpg", "image/jpeg", { investigatorId: ELI, investigator_id: ELI }));
    expect(res.ok).toBe(true);
    expect(photos().map((r) => r.investigator_id)).toEqual([MAYA]);
    expect(Array.from(world.files.keys()).every((p) => p.startsWith(`${MAYA}/`))).toBe(true);
  });

  it("replaces the photo before it, whoever put that up, and the old file goes", async () => {
    // One the office uploaded.
    world.files.set(`${MAYA}/office.jpg`, { type: "image/jpeg", bytes: 8 });
    db.tables.investigator_photos!.push({ investigator_id: MAYA, storage_path: `${MAYA}/office.jpg`, mime_type: "image/jpeg", uploaded_by: "user-1" });
    await uploadOwnPhotoAction(form(TOKEN, PNG, "photo.png", "image/png"));
    expect(Array.from(world.files.values())).toEqual([{ type: "image/png", bytes: PNG.length }]);
    expect(photos()).toHaveLength(1);
    expect(String(photos()[0]!.storage_path)).toMatch(/\.png$/);
  });

  it("takes a file for what it is, not what it is called", async () => {
    await uploadOwnPhotoAction(form(TOKEN, PNG, "photo.jpg", "image/jpeg"));
    expect(Array.from(world.files.values())[0]!.type).toBe("image/png");
    world.files.clear();
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");
    expect(await uploadOwnPhotoAction(form(TOKEN, svg, "photo.png", "image/png"))).toEqual({ ok: false, error: "That file is not a JPEG, PNG or WebP picture." });
    expect(world.files.size).toBe(0);
  });

  it("turns away a file that is too large, and no file", async () => {
    expect(await uploadOwnPhotoAction(form(TOKEN, new Uint8Array(5 * 1024 * 1024 + 1)))).toEqual({ ok: false, error: "A photo must be 5 MB or smaller." });
    const empty = new FormData();
    empty.set("token", TOKEN);
    expect(await uploadOwnPhotoAction(empty)).toMatchObject({ ok: false, error: expect.stringContaining("Choose a picture") });
    expect(world.files.size).toBe(0);
    expect(photos()).toEqual([]);
  });

  it("refuses a link that is wrong, run out or withdrawn, and someone looking at another person's pages", async () => {
    for (const token of ["x".repeat(43), EXPIRED_TOKEN, WITHDRAWN_TOKEN, "short", viewAsToken(MAYA)]) expect(await uploadOwnPhotoAction(form(token, JPEG))).toEqual(INVALID);
    // Signed in as someone who may look at Maya's pages: still not theirs to change.
    world.user = "00000000-0000-4000-8000-0000000000d9";
    expect(await uploadOwnPhotoAction(form(viewAsToken(MAYA), JPEG))).toEqual(INVALID);
    expect(world.files.size).toBe(0);
    expect(photos()).toEqual([]);
  });

  it("writes nothing in fixtures mode", async () => {
    vi.stubEnv("ORBIT_FIXTURES", "1");
    vi.stubEnv("NODE_ENV", "development");
    expect(await uploadOwnPhotoAction(form(TOKEN, JPEG))).toMatchObject({ ok: false, fixtures: true });
    expect(await removeOwnPhotoAction({ token: TOKEN })).toMatchObject({ ok: false, fixtures: true });
    expect(world.files.size).toBe(0);
  });
});

describe("taking one's uploaded photo away", () => {
  it("removes the file and the record, and is quiet when there is none", async () => {
    await uploadOwnPhotoAction(form(TOKEN, JPEG));
    world.paths = [];
    expect(await removeOwnPhotoAction({ token: TOKEN })).toEqual({ ok: true });
    expect(world.files.size).toBe(0);
    expect(photos()).toEqual([]);
    expect(world.paths).toEqual(["/orbit"]);
    expect(await removeOwnPhotoAction({ token: TOKEN })).toEqual({ ok: true });
  });

  it("leaves everyone else's photo alone", async () => {
    world.files.set(`${ELI}/his.jpg`, { type: "image/jpeg", bytes: 8 });
    db.tables.investigator_photos!.push({ investigator_id: ELI, storage_path: `${ELI}/his.jpg`, mime_type: "image/jpeg", uploaded_by: "user-1" });
    expect(await removeOwnPhotoAction({ token: TOKEN })).toEqual({ ok: true });
    expect(await removeOwnPhotoAction({ token: TOKEN, investigatorId: ELI } as unknown as { token: string })).toEqual({ ok: true });
    expect(photos().map((r) => r.investigator_id)).toEqual([ELI]);
    expect(world.files.has(`${ELI}/his.jpg`)).toBe(true);
  });

  it("refuses a link that is not valid, and someone looking", async () => {
    await uploadOwnPhotoAction(form(TOKEN, JPEG));
    const refused = { ok: false, error: "This link is not valid any more. Nothing was changed." };
    for (const token of [EXPIRED_TOKEN, WITHDRAWN_TOKEN, viewAsToken(MAYA), OWN_ACCOUNT]) expect(await removeOwnPhotoAction({ token })).toEqual(refused);
    expect(photos()).toHaveLength(1);
  });
});
