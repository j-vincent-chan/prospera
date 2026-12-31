/**
 * The nightly upkeep of Profiles photos, with a stand-in database, file
 * store, Profiles and photo server. What is asked: that only the photo is
 * read and kept, that a copy is made in Prospera's own storage and shown,
 * that an uploaded photo is never touched, and that a failing photo server
 * leaves everyone as they were. Nobody here is real.
 */
import { describe, expect, it } from "vitest";
import { ProfilesNotFoundError } from "@/lib/ingestion/ucsf-profiles/client";
import { fetchProfilesPhoto, GIVE_UP_AFTER, runPhotoUpkeep, upkeepSummary } from "@/lib/orbit/photos-upkeep";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 1, 2, 3, 4]);
const NOW = Date.parse("2026-12-31T12:00:00Z");
const photoAt = (n: number) => `https://researcherprofiles.org/profile/Modules/CustomViewPersonGeneralInfo/PhotoHandler.ashx?NodeID=${n}`;
const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;

type Person = { id: string; name: string; last?: string | null; page?: string | null; archived?: boolean; meta: Record<string, unknown> | null };

function world(people: Person[], opts: { pages?: Record<string, { name?: string; lastName?: string; photoUrl?: string | null } | "missing" | "down">; images?: (url: string) => Response | Promise<Response>; failUpdate?: boolean } = {}) {
  const files = new Map<string, { type: string; bytes: number }>();
  const asked: string[] = [];
  const fetched: string[] = [];
  const writes: Array<{ id: string; meta: Record<string, unknown> }> = [];
  const db = {
    from(table: string) {
      if (table !== "investigator_sources") throw new Error(`unexpected table ${table}`);
      const filters: Record<string, unknown> = {};
      let update: Record<string, unknown> | null = null;
      const person = () => people.find((p) => p.id === filters.investigator_id);
      const q: Record<string, unknown> = {
        select: () => q,
        order: () => q,
        eq: (column: string, value: unknown) => ((filters[column] = value), q),
        update: (row: Record<string, unknown>) => ((update = row), q),
        range: async (from: number) => ({ data: from ? [] : people.map((p) => ({ investigator_id: p.id, external_id: p.page === undefined ? `${p.name.toLowerCase().replace(" ", ".")}` : p.page, meta: p.meta, investigators: { full_name: p.name, last_name: p.last === undefined ? p.name.split(" ").pop() : p.last, profiles_url_name: null, archived_at: p.archived ? "2026-01-01" : null } })), error: null }),
        maybeSingle: async () => ({ data: person() ? { meta: person()!.meta } : null, error: null }),
        then: (resolve: (v: unknown) => unknown) => {
          if (update && opts.failUpdate) return Promise.resolve({ data: null, error: { message: "the record could not be changed" } }).then(resolve);
          if (update && person()) {
            person()!.meta = update.meta as Record<string, unknown>;
            writes.push({ id: person()!.id, meta: person()!.meta! });
          }
          return Promise.resolve({ data: null, error: null }).then(resolve);
        },
      };
      return q;
    },
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, body: Buffer, o: { contentType: string }) => {
          expect(bucket).toBe("investigator-photos");
          files.set(path, { type: o.contentType, bytes: body.length });
          return { data: { path }, error: null };
        },
        remove: async (paths: string[]) => (paths.forEach((p) => files.delete(p)), { data: null, error: null }),
      }),
    },
  };
  const fetchProfile = async (urlName: string) => {
    asked.push(urlName);
    const page = opts.pages?.[urlName] ?? "missing";
    if (page === "missing") throw new ProfilesNotFoundError(urlName);
    if (page === "down") throw new Error("UCSF Profiles API 503");
    const who = people.find((p) => p.name.toLowerCase().replace(" ", ".") === urlName);
    return { name: page.name ?? who?.name ?? "", firstName: null, lastName: page.lastName ?? who?.name.split(" ").pop() ?? null, photoUrl: page.photoUrl === undefined ? null : page.photoUrl };
  };
  const fetchImage = (async (url: string) => {
    fetched.push(url);
    return opts.images ? opts.images(url) : new Response(JPEG, { status: 200 });
  }) as unknown as typeof fetch;
  const run = (more: Parameters<typeof runPhotoUpkeep>[1] = {}) => runPhotoUpkeep(db as never, { fetchProfile, fetchImage, pauseMs: 0, now: () => NOW, ...more });
  return { db, files, asked, fetched, writes, run, people };
}

describe("filling in a photo address", () => {
  it("asks Profiles only for a page on file, keeps the photo address and nothing else from the page", async () => {
    const w = world(
      [
        { id: id(1), name: "Maya Chen", meta: null },
        { id: id(2), name: "Eli Navarro", meta: { photo_url: photoAt(2), [`photo_path`]: `${id(2)}/profiles-${"a".repeat(16)}.jpg`, photo_copied_from: photoAt(2), photo_copied_at: "2026-12-30T00:00:00Z" } },
        { id: id(3), name: "Sana Ellis", page: null, meta: { tried: "sana.ellis" } },
      ],
      { pages: { "maya.chen": { photoUrl: photoAt(1) } } },
    );
    const tally = await w.run({ copyLimit: 0 });
    expect(w.asked).toEqual(["maya.chen"]);
    expect(w.writes).toEqual([{ id: id(1), meta: { photo_url: photoAt(1) } }]);
    expect(tally.addresses).toMatchObject({ have: 1, due: 1, noPage: 1, asked: 1, kept: 1 });
  });

  it("keeps what else the record holds, and tells the caller whether the key was there", async () => {
    const w = world([{ id: id(1), name: "Maya Chen", meta: { name: "Maya Chen", photo_url: null, pmids: ["1"] } }], { pages: { "maya.chen": { photoUrl: photoAt(1) } } });
    const told: unknown[] = [];
    await w.run({ copyLimit: 0, onAddress: (k) => told.push(k) });
    expect(w.people[0]!.meta).toEqual({ name: "Maya Chen", photo_url: photoAt(1), pmids: ["1"] });
    expect(told).toEqual([{ investigatorId: id(1), url: photoAt(1), hadKey: true }]);
  });

  it("keeps nothing from a page that is someone else's, has no photo, is gone, or could not be read", async () => {
    const w = world(
      [
        { id: id(1), name: "Maya Chen", meta: null },
        { id: id(2), name: "Eli Navarro", meta: null },
        { id: id(3), name: "Sana Ellis", meta: null },
        { id: id(4), name: "Theo Brandt", meta: null },
      ],
      { pages: { "maya.chen": { lastName: "Okafor", name: "Maya Okafor", photoUrl: photoAt(1) }, "eli.navarro": { photoUrl: null }, "sana.ellis": "missing", "theo.brandt": "down" } },
    );
    const tally = await w.run();
    expect(w.writes).toEqual([]);
    expect(w.fetched).toEqual([]);
    expect(tally.addresses).toMatchObject({ asked: 4, kept: 0, otherPerson: 1, noPhoto: 1, pageGone: 1, failed: 1 });
  });

  it("a dry run asks and writes nothing", async () => {
    const w = world([{ id: id(1), name: "Maya Chen", meta: null }], { pages: { "maya.chen": { photoUrl: photoAt(1) } } });
    const tally = await w.run({ dryRun: true });
    expect(tally.addresses.kept).toBe(1);
    expect(tally.copies.kept).toBe(1);
    expect(w.writes).toEqual([]);
    expect(w.files.size).toBe(0);
    expect(upkeepSummary(tally, true)).toContain("1 would be kept");
  });
});

describe("keeping a copy of the photo", () => {
  it("fetches the photo, stores it under the person, and records where the copy is and what it was made from", async () => {
    const w = world([{ id: id(1), name: "Maya Chen", meta: { photo_url: photoAt(1), name: "Maya Chen" } }]);
    const tally = await w.run();
    const [path] = Array.from(w.files.keys());
    expect(path).toMatch(new RegExp(`^${id(1)}/profiles-[0-9a-f]{16}\\.jpg$`));
    expect(w.files.get(path!)).toEqual({ type: "image/jpeg", bytes: JPEG.length });
    expect(w.people[0]!.meta).toEqual({ photo_url: photoAt(1), name: "Maya Chen", photo_path: path, photo_copied_from: photoAt(1), photo_copied_at: "2026-12-31T12:00:00.000Z" });
    expect(tally.copies).toMatchObject({ due: 1, tried: 1, kept: 1, failed: 0 });
    // The next run has nothing to do.
    w.fetched.length = 0;
    expect((await w.run()).copies).toMatchObject({ have: 1, due: 0, tried: 0 });
    expect(w.fetched).toEqual([]);
  });

  it("copies in the same run the photo of someone whose address it has just filled in", async () => {
    const w = world([{ id: id(1), name: "Maya Chen", meta: null }], { pages: { "maya.chen": { photoUrl: photoAt(1) } } });
    const tally = await w.run();
    expect(tally.copies.kept).toBe(1);
    expect(w.people[0]!.meta).toMatchObject({ photo_url: photoAt(1), photo_copied_from: photoAt(1) });
  });

  it("makes a copy again when it is old or the address changed, and takes the one before it away", async () => {
    const old = `${id(1)}/profiles-${"a".repeat(16)}.jpg`;
    const moved = `${id(2)}/profiles-${"b".repeat(16)}.jpg`;
    const w = world([
      { id: id(1), name: "Maya Chen", meta: { photo_url: photoAt(1), photo_path: old, photo_copied_from: photoAt(1), photo_copied_at: "2026-08-01T00:00:00Z" } },
      { id: id(2), name: "Eli Navarro", meta: { photo_url: photoAt(22), photo_path: moved, photo_copied_from: photoAt(2), photo_copied_at: "2026-12-30T00:00:00Z" } },
    ]);
    w.files.set(old, { type: "image/jpeg", bytes: 1 });
    w.files.set(moved, { type: "image/jpeg", bytes: 1 });
    const tally = await w.run();
    expect(tally.copies.kept).toBe(2);
    expect(w.files.has(old) || w.files.has(moved)).toBe(false);
    expect(w.files.size).toBe(2);
    // The address that changed goes first.
    expect(w.fetched[0]).toBe(photoAt(22));
  });

  it("keeps the copy there is when a newer one cannot be fetched", async () => {
    const old = `${id(1)}/profiles-${"a".repeat(16)}.jpg`;
    const w = world([{ id: id(1), name: "Maya Chen", meta: { photo_url: photoAt(1), photo_path: old, photo_copied_from: photoAt(1), photo_copied_at: "2026-08-01T00:00:00Z" } }], { images: () => new Response("error", { status: 500 }) });
    w.files.set(old, { type: "image/jpeg", bytes: 1 });
    const tally = await w.run();
    expect(tally.copies).toMatchObject({ kept: 0, failed: 1 });
    expect(w.files.has(old)).toBe(true);
    expect(w.people[0]!.meta!.photo_path).toBe(old);
  });

  it("takes the new file away again if the record could not be changed", async () => {
    const w = world([{ id: id(1), name: "Maya Chen", meta: { photo_url: photoAt(1) } }], { failUpdate: true });
    const tally = await w.run();
    expect(tally.copies).toMatchObject({ kept: 0, failed: 1 });
    expect(w.files.size).toBe(0);
  });

  it("stops asking once the photo server has failed several times in a row, and leaves everyone as they were", async () => {
    const people = Array.from({ length: GIVE_UP_AFTER + 5 }, (_, i) => ({ id: id(i + 1), name: `Person ${String.fromCharCode(65 + i)}`, meta: { photo_url: photoAt(i + 1) } }));
    const w = world(people, { images: () => new Response("<html>Server Error</html>", { status: 500 }) });
    const tally = await w.run();
    expect(tally.copies).toMatchObject({ tried: GIVE_UP_AFTER, kept: 0, failed: GIVE_UP_AFTER, gaveUp: true });
    expect(w.writes).toEqual([]);
    expect(w.files.size).toBe(0);
    expect(upkeepSummary(tally)).toContain("not answering");
  });

  it("stops starting new work when its time is up", async () => {
    let clock = NOW;
    const w = world([1, 2, 3].map((n) => ({ id: id(n), name: `Person ${n}`, meta: { photo_url: photoAt(n) } })));
    const tally = await w.run({ budgetMs: 1500, now: () => (clock += 1000) });
    expect(tally.outOfTime).toBe(true);
    expect(tally.copies.kept).toBeLessThan(3);
  });

  it("takes a copy away only after Profiles said, in this run, that the page has no photo", async () => {
    const path = `${id(1)}/profiles-${"a".repeat(16)}.jpg`;
    const meta = () => ({ name: "Maya Chen", photo_url: null, photo_path: path, photo_copied_from: photoAt(1), photo_copied_at: "2026-12-30T00:00:00Z" });
    // Profiles could not be read: the copy stays.
    const down = world([{ id: id(1), name: "Maya Chen", meta: meta() }], { pages: { "maya.chen": "down" } });
    down.files.set(path, { type: "image/jpeg", bytes: 1 });
    expect((await down.run()).copies.removed).toBe(0);
    expect(down.files.has(path)).toBe(true);
    // Profiles answered, and there is no photo: the copy goes, and so does what recorded it.
    const gone = world([{ id: id(1), name: "Maya Chen", meta: meta() }], { pages: { "maya.chen": { photoUrl: null } } });
    gone.files.set(path, { type: "image/jpeg", bytes: 1 });
    expect((await gone.run()).copies.removed).toBe(1);
    expect(gone.files.size).toBe(0);
    expect(gone.people[0]!.meta).toEqual({ name: "Maya Chen", photo_url: null });
  });

  it("leaves archived people alone", async () => {
    const w = world([{ id: id(1), name: "Maya Chen", archived: true, meta: { photo_url: photoAt(1) } }]);
    expect((await w.run()).copies.due).toBe(0);
    expect(w.fetched).toEqual([]);
  });
});

describe("fetching one photo", () => {
  const asked: Array<{ url: string; redirect: unknown }> = [];
  const serve = (answer: (url: string) => Response) =>
    (async (url: string, init?: RequestInit) => {
      asked.push({ url, redirect: init?.redirect });
      return answer(url);
    }) as unknown as typeof fetch;

  it("tries the other host Profiles serves photos from when the stored one fails, and follows no redirect", async () => {
    asked.length = 0;
    const photo = await fetchProfilesPhoto(photoAt(7), serve((url) => (url.includes("profiles.ucsf.edu") ? new Response(JPEG, { status: 200 }) : new Response("no", { status: 500 }))));
    expect(photo?.mime).toBe("image/jpeg");
    expect(asked.map((a) => new URL(a.url).hostname)).toEqual(["researcherprofiles.org", "profiles.ucsf.edu"]);
    expect(asked.every((a) => a.redirect === "manual")).toBe(true);
  });

  it("never asks a host that is not one of Profiles' two", async () => {
    asked.length = 0;
    for (const from of ["https://evil.example/PhotoHandler.ashx?NodeID=1", "http://researcherprofiles.org/p?NodeID=1", "https://researcherprofiles.org.evil.example/p", "https://user:pw@researcherprofiles.org/p", "https://researcherprofiles.org:8443/p", "file:///etc/passwd"]) expect(await fetchProfilesPhoto(from, serve(() => new Response(JPEG, { status: 200 })))).toBeNull();
    expect(asked).toEqual([]);
  });

  it("keeps only a picture: not a redirect, an error page, an empty answer, a file that is too large, or one that is not a JPEG, PNG or WebP", async () => {
    const no = async (answer: () => Response) => expect(await fetchProfilesPhoto(photoAt(7), serve(answer))).toBeNull();
    await no(() => new Response(null, { status: 302, headers: { location: "https://evil.example/x.jpg" } }));
    await no(() => new Response("<html>Server Error</html>", { status: 200 }));
    await no(() => new Response(new Uint8Array(), { status: 200 }));
    await no(() => new Response(JPEG, { status: 200, headers: { "content-length": String(6 * 1024 * 1024) } }));
    await no(() => new Response(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0]), { status: 200 }));
  });
});
