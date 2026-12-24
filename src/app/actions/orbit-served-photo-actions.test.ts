/**
 * Two small writes added with the Today improvements: which communities a
 * member of the team serves, and a person's uploaded photo. What is tested:
 * who may, that the write stays inside the team and the offered communities,
 * that a file is taken for what it is and not what it is called, that a
 * database without the tables says so and changes nothing, and that nothing
 * is written in fixtures mode or for a team without the switch.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  guard: null as unknown,
  guardAsks: [] as string[],
  teamInterface: "orbit" as string,
  members: new Set<string>(),
  offered: new Set<string>(),
  people: new Set<string>(),
  /** team_member_communities rows. Null when the migration has not been applied. */
  served: [] as Array<Record<string, unknown>> | null,
  /** investigator_photos rows, by person. Null when the migration has not been applied. */
  photos: new Map<string, Record<string, unknown>>() as Map<string, Record<string, unknown>> | null,
  files: new Map<string, { type: string; bytes: number }>(),
  paths: [] as string[],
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

import { removePersonPhotoAction, uploadPersonPhotoAction } from "@/app/actions/orbit-photo-actions";
import { setMemberCommunitiesAction } from "@/app/actions/orbit-served-actions";

const TEAM = "00000000-0000-4000-8000-000000000300";
const ADMIN = "00000000-0000-4000-8000-000000000400";
const NOOR = "00000000-0000-4000-8000-0000000007a1";
const STRANGER = "00000000-0000-4000-8000-0000000007ff";
const IMMUNOX = "00000000-0000-4000-8000-000000000101";
const DIABETES = "00000000-0000-4000-8000-000000000102";
const RETIRED = "00000000-0000-4000-8000-000000000199";
const MAYA = "00000000-0000-4000-8000-000000000001";
const GONE = "00000000-0000-4000-8000-000000000099";
const missing = (table: string) => ({ message: `Could not find the table 'public.${table}' in the schema cache` });

/** A stand-in service client: team members, communities, the directory, the two new tables and the photo bucket. */
const admin = {
  from(table: string) {
    const filters: Record<string, unknown> = {};
    let op: "select" | "insert" | "upsert" | "delete" = "select";
    let payload: unknown = null;
    const run = async () => {
      if (table === "team_memberships") return { data: world.members.has(String(filters.user_id)) && filters.team_id === TEAM ? { user_id: filters.user_id } : null, error: null };
      if (table === "pipeline_communities") return { data: (filters.id as string[]).filter((id) => world.offered.has(id)).map((id) => ({ id })), error: null };
      if (table === "investigators") return { data: world.people.has(String(filters.id)) ? { id: filters.id } : null, error: null };
      if (table === "team_member_communities") {
        if (!world.served) return { data: null, error: missing(table) };
        if (op === "delete") world.served = world.served.filter((r) => !(r.team_id === filters.team_id && r.user_id === filters.user_id));
        if (op === "insert") world.served.push(...(payload as Array<Record<string, unknown>>));
        return { data: null, error: null };
      }
      if (table === "investigator_photos") {
        if (!world.photos) return { data: null, error: missing(table) };
        if (op === "select") return { data: world.photos.get(String(filters.investigator_id)) ?? null, error: null };
        if (op === "upsert") world.photos.set(String((payload as Record<string, unknown>).investigator_id), payload as Record<string, unknown>);
        if (op === "delete") world.photos.delete(String(filters.investigator_id));
        return { data: null, error: null };
      }
      throw new Error(`unexpected table ${table}`);
    };
    const q: Record<string, unknown> = {
      select: () => q,
      eq: (column: string, value: unknown) => ((filters[column] = value), q),
      in: (column: string, value: unknown) => ((filters[column] = value), q),
      insert: (rows: unknown) => ((op = "insert"), (payload = rows), q),
      upsert: (row: unknown) => ((op = "upsert"), (payload = row), q),
      delete: () => ((op = "delete"), q),
      maybeSingle: run,
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => run().then(resolve, reject),
    };
    return q;
  },
  storage: {
    from: (bucket: string) => ({
      upload: async (path: string, body: Buffer, opts: { contentType: string }) => {
        expect(bucket).toBe("investigator-photos");
        world.files.set(path, { type: opts.contentType, bytes: body.length });
        return { data: { path }, error: null };
      },
      remove: async (paths: string[]) => (paths.forEach((p) => world.files.delete(p)), { data: null, error: null }),
      createSignedUrl: async (path: string) => ({ data: { signedUrl: `https://files.example/${path}?token=t` }, error: null }),
    }),
  },
};

const guardFor = (role: "admin" | "member") => ({ ok: true, admin, session: {}, actor: { teamId: TEAM, userId: ADMIN, role } });
const refused = { ok: false, error: "Only an owner or admin can do that." };

beforeEach(() => {
  world.guard = guardFor("admin");
  world.guardAsks = [];
  world.teamInterface = "orbit";
  world.members = new Set([ADMIN, NOOR]);
  world.offered = new Set([IMMUNOX, DIABETES]);
  world.people = new Set([MAYA]);
  world.served = [];
  world.photos = new Map();
  world.files = new Map();
  world.paths = [];
});
afterEach(() => vi.unstubAllEnvs());

describe("choosing the communities a member serves", () => {
  it("asks for an owner or admin, and replaces that one person's list", async () => {
    world.served = [{ team_id: TEAM, user_id: NOOR, community_id: IMMUNOX }, { team_id: TEAM, user_id: ADMIN, community_id: IMMUNOX }];
    const res = await setMemberCommunitiesAction({ userId: NOOR, communityIds: [DIABETES, DIABETES] });
    expect(res).toEqual({ ok: true, served: [DIABETES] });
    expect(world.guardAsks).toEqual(["admin"]);
    expect(world.served).toEqual([
      { team_id: TEAM, user_id: ADMIN, community_id: IMMUNOX },
      { team_id: TEAM, user_id: NOOR, community_id: DIABETES, set_by: ADMIN },
    ]);
    expect(world.paths).toEqual(["/orbit"]);
  });

  it("puts a person back to every community with an empty list", async () => {
    world.served = [{ team_id: TEAM, user_id: NOOR, community_id: IMMUNOX }];
    expect(await setMemberCommunitiesAction({ userId: NOOR, communityIds: [] })).toEqual({ ok: true, served: [] });
    expect(world.served).toEqual([]);
  });

  it("is refused for a member who is not an admin, and nothing changes", async () => {
    world.guard = refused;
    world.served = [{ team_id: TEAM, user_id: NOOR, community_id: IMMUNOX }];
    expect(await setMemberCommunitiesAction({ userId: NOOR, communityIds: [] })).toEqual(refused);
    expect(world.served).toHaveLength(1);
  });

  it("does not reach outside the team, or to a community that is not offered", async () => {
    expect(await setMemberCommunitiesAction({ userId: STRANGER, communityIds: [IMMUNOX] })).toEqual({ ok: false, error: "That person is not on this team." });
    expect(await setMemberCommunitiesAction({ userId: NOOR, communityIds: [IMMUNOX, RETIRED] })).toMatchObject({ ok: false, error: expect.stringContaining("no longer offered") });
    expect(await setMemberCommunitiesAction({ userId: "not-an-id", communityIds: [] })).toEqual({ ok: false, error: "Invalid request." });
    expect(world.served).toEqual([]);
  });

  it("says the database change has not been applied, where it has not", async () => {
    world.served = null;
    expect(await setMemberCommunitiesAction({ userId: NOOR, communityIds: [IMMUNOX] })).toMatchObject({ ok: false, error: expect.stringContaining("has not been applied yet (team_member_communities)") });
  });

  it("writes nothing in fixtures mode, or for a team without Orbit", async () => {
    world.teamInterface = "classic";
    expect(await setMemberCommunitiesAction({ userId: NOOR, communityIds: [IMMUNOX] })).toMatchObject({ ok: false });
    vi.stubEnv("ORBIT_FIXTURES", "1");
    vi.stubEnv("NODE_ENV", "development");
    world.guardAsks = [];
    expect(await setMemberCommunitiesAction({ userId: NOOR, communityIds: [IMMUNOX] })).toMatchObject({ ok: false, fixtures: true });
    expect(world.guardAsks).toEqual([]);
    expect(world.served).toEqual([]);
  });
});

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const form = (person: string, bytes: number[] | Uint8Array, name = "photo.jpg", type = "image/jpeg") => {
  const f = new FormData();
  f.set("investigatorId", person);
  f.set("file", new File([new Uint8Array(bytes)], name, { type }));
  return f;
};

describe("a person's uploaded photo", () => {
  it("any member can put one up: the file is stored under the person, and the record points at it", async () => {
    world.guard = guardFor("member");
    const res = await uploadPersonPhotoAction(form(MAYA, JPEG));
    expect(world.guardAsks).toEqual(["member"]);
    const [path] = Array.from(world.files.keys());
    expect(path).toMatch(new RegExp(`^${MAYA}/[0-9a-f]{16}\\.jpg$`));
    expect(world.files.get(path!)).toEqual({ type: "image/jpeg", bytes: JPEG.length });
    expect(world.photos!.get(MAYA)).toMatchObject({ investigator_id: MAYA, storage_path: path, mime_type: "image/jpeg", uploaded_by: ADMIN });
    expect(res).toEqual({ ok: true, url: `https://files.example/${path}?token=t` });
  });

  it("replaces the photo before it, and the old file goes", async () => {
    await uploadPersonPhotoAction(form(MAYA, JPEG));
    const [first] = Array.from(world.files.keys());
    await uploadPersonPhotoAction(form(MAYA, PNG, "photo.png", "image/png"));
    expect(world.files.has(first!)).toBe(false);
    expect(Array.from(world.files.values())).toEqual([{ type: "image/png", bytes: PNG.length }]);
    expect(String(world.photos!.get(MAYA)!.storage_path)).toMatch(/\.png$/);
  });

  it("takes a file for what it is, not what it is called", async () => {
    // A PNG that the browser called a JPEG is stored as a PNG.
    await uploadPersonPhotoAction(form(MAYA, PNG, "photo.jpg", "image/jpeg"));
    expect(Array.from(world.files.values())[0]!.type).toBe("image/png");
    world.files.clear();
    // A script that the browser called a picture is turned away.
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");
    expect(await uploadPersonPhotoAction(form(MAYA, svg, "photo.png", "image/png"))).toEqual({ ok: false, error: "That file is not a JPEG, PNG or WebP picture." });
    expect(world.files.size).toBe(0);
  });

  it("turns away a file that is too large, no file, and a person who is not in the directory", async () => {
    expect(await uploadPersonPhotoAction(form(MAYA, new Uint8Array(5 * 1024 * 1024 + 1)))).toEqual({ ok: false, error: "A photo must be 5 MB or smaller." });
    const empty = new FormData();
    empty.set("investigatorId", MAYA);
    expect(await uploadPersonPhotoAction(empty)).toMatchObject({ ok: false, error: expect.stringContaining("Choose a picture") });
    expect(await uploadPersonPhotoAction(form(GONE, JPEG))).toEqual({ ok: false, error: "That person is not in the directory." });
    expect(world.files.size).toBe(0);
    expect(world.photos!.size).toBe(0);
  });

  it("says the database change has not been applied, where it has not, and stores no file", async () => {
    world.photos = null;
    expect(await uploadPersonPhotoAction(form(MAYA, JPEG))).toMatchObject({ ok: false, error: expect.stringContaining("has not been applied yet (investigator_photos)") });
    expect(world.files.size).toBe(0);
  });

  it("takes the uploaded photo away, file and record, and is quiet when there is none", async () => {
    await uploadPersonPhotoAction(form(MAYA, JPEG));
    expect(await removePersonPhotoAction({ investigatorId: MAYA })).toEqual({ ok: true });
    expect(world.files.size).toBe(0);
    expect(world.photos!.size).toBe(0);
    expect(await removePersonPhotoAction({ investigatorId: MAYA })).toEqual({ ok: true });
  });

  it("writes nothing in fixtures mode, or for someone who is not on a team using Orbit", async () => {
    world.guard = { ok: false, error: "Sign in to continue." };
    expect(await uploadPersonPhotoAction(form(MAYA, JPEG))).toEqual({ ok: false, error: "Sign in to continue." });
    expect(await removePersonPhotoAction({ investigatorId: MAYA })).toEqual({ ok: false, error: "Sign in to continue." });
    vi.stubEnv("ORBIT_FIXTURES", "1");
    vi.stubEnv("NODE_ENV", "development");
    expect(await uploadPersonPhotoAction(form(MAYA, JPEG))).toMatchObject({ ok: false, fixtures: true });
    expect(world.files.size).toBe(0);
  });
});
