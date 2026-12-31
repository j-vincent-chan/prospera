import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn, revalidatePath: () => undefined }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({}) }));

import { choosePhoto, copyPathOf, initialsOf, namesLine, profilesPhotoOf, sniffPhoto } from "@/lib/orbit/photos";
import { fixturePhoto, loadPagePhotos, loadPhotos } from "@/lib/orbit/photos-load";

describe("which photo a person has", () => {
  it("is the uploaded one first, then the Profiles one, then none", () => {
    expect(choosePhoto("https://files.example/a", "https://profiles.example/b")).toEqual({ url: "https://files.example/a", source: "upload" });
    expect(choosePhoto(null, "https://profiles.example/b")).toEqual({ url: "https://profiles.example/b", source: "profiles" });
    expect(choosePhoto(null, null)).toBeNull();
  });

  it("takes a Profiles address only when it is https", () => {
    expect(profilesPhotoOf(" https://profiles.example/photo?id=1 ")).toBe("https://profiles.example/photo?id=1");
    expect(profilesPhotoOf("http://profiles.example/photo")).toBeNull();
    expect(profilesPhotoOf("javascript:alert(1)")).toBeNull();
    expect(profilesPhotoOf("")).toBeNull();
    expect(profilesPhotoOf(null)).toBeNull();
    expect(profilesPhotoOf(42)).toBeNull();
  });
});

describe("what an uploaded file is", () => {
  const bytes = (...b: number[]) => new Uint8Array([...b, 0, 0, 0, 0]);
  it("is read from the file's own first bytes", () => {
    expect(sniffPhoto(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniffPhoto(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png");
    expect(sniffPhoto(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50))).toBe("image/webp");
  });

  it("is refused when it is anything else, whatever it is called", () => {
    expect(sniffPhoto(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>"))).toBeNull();
    expect(sniffPhoto(new TextEncoder().encode("%PDF-1.7"))).toBeNull();
    expect(sniffPhoto(bytes(0x47, 0x49, 0x46, 0x38))).toBeNull();
    expect(sniffPhoto(new Uint8Array())).toBeNull();
  });
});

describe("the words beside a round picture", () => {
  it("makes initials from the first and last word of a name, without degrees", () => {
    expect(initialsOf("Maya Chen")).toBe("MC");
    expect(initialsOf("Inés de la Duarte, MD")).toBe("ID");
    expect(initialsOf("Theo")).toBe("T");
    expect(initialsOf("")).toBe("");
  });

  it("reads a group's names out as a sentence would", () => {
    expect(namesLine(["Maya Chen"])).toBe("Maya Chen");
    expect(namesLine(["Maya Chen", "Sana Ellis"])).toBe("Maya Chen and Sana Ellis");
    expect(namesLine(["Maya Chen", "Sana Ellis", "Eli Navarro"])).toBe("Maya Chen, Sana Ellis and Eli Navarro");
  });
});

/** A stand-in database: uploaded photos, Profiles addresses, and a signer that can be made to fail. */
function db(opts: { uploads?: Array<{ investigator_id: string; storage_path: string }> | { error: string }; profiles?: Array<{ investigator_id: string; photo_url: string | null; photo_path?: string | null }>; sign?: "fail" | string[] }) {
  const signedFor: string[][] = [];
  const client = {
    signedFor,
    from(table: string) {
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        in: () => q,
        then: (resolve: (v: unknown) => unknown) => {
          if (table === "investigator_photos") return Promise.resolve(Array.isArray(opts.uploads) || !opts.uploads ? { data: opts.uploads ?? [], error: null } : { data: null, error: { message: opts.uploads.error } }).then(resolve);
          return Promise.resolve({ data: opts.profiles ?? [], error: null }).then(resolve);
        },
      };
      return q;
    },
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[]) => {
          signedFor.push(paths);
          if (opts.sign === "fail") return { data: null, error: { message: "no" } };
          // A list: the files whose address cannot be made, as when a file is gone.
          return { data: paths.map((path) => (Array.isArray(opts.sign) && opts.sign.includes(path) ? { path, signedUrl: null, error: "Object not found" } : { path, signedUrl: `https://files.example/${path}?token=t`, error: null })), error: null };
        },
      }),
    },
  };
  return client;
}

describe("reading people's photos", () => {
  it("gives each person their uploaded photo, else their Profiles one, and leaves out people with neither", async () => {
    const d = db({ uploads: [{ investigator_id: "a", storage_path: "a/1.jpg" }], profiles: [{ investigator_id: "a", photo_url: "https://profiles.example/a" }, { investigator_id: "b", photo_url: "https://profiles.example/b" }, { investigator_id: "c", photo_url: null }] });
    const photos = await loadPhotos(d as never, ["a", "b", "c", "a"]);
    expect(Object.fromEntries(photos)).toEqual({ a: { url: "https://files.example/a/1.jpg?token=t", source: "upload" }, b: { url: "https://profiles.example/b", source: "profiles" } });
    expect(d.signedFor).toEqual([["a/1.jpg"]]);
  });

  it("falls back to Profiles on a database without the uploads table, and signs nothing", async () => {
    const d = db({ uploads: { error: "Could not find the table 'public.investigator_photos' in the schema cache" }, profiles: [{ investigator_id: "a", photo_url: "https://profiles.example/a" }] });
    expect(Object.fromEntries(await loadPhotos(d as never, ["a"]))).toEqual({ a: { url: "https://profiles.example/a", source: "profiles" } });
    expect(d.signedFor).toEqual([]);
  });

  it("falls back to Profiles when an uploaded photo's address cannot be made", async () => {
    const d = db({ uploads: [{ investigator_id: "a", storage_path: "a/1.jpg" }], profiles: [{ investigator_id: "a", photo_url: "https://profiles.example/a" }], sign: "fail" });
    expect((await loadPhotos(d as never, ["a"])).get("a")).toEqual({ url: "https://profiles.example/a", source: "profiles" });
  });

  it("shows a Profiles photo from Prospera's own copy where there is one, and by the link where there is not", async () => {
    const copy = `a/profiles-${"0".repeat(16)}.jpg`;
    const d = db({ profiles: [{ investigator_id: "a", photo_url: "https://profiles.example/a", photo_path: copy }, { investigator_id: "b", photo_url: "https://profiles.example/b", photo_path: null }] });
    expect(Object.fromEntries(await loadPhotos(d as never, ["a", "b"]))).toEqual({ a: { url: `https://files.example/${copy}?token=t`, source: "profiles" }, b: { url: "https://profiles.example/b", source: "profiles" } });
    expect(d.signedFor).toEqual([[copy]]);
  });

  it("an uploaded photo still comes before the copy, and both addresses are made in one call", async () => {
    const copy = `a/profiles-${"0".repeat(16)}.jpg`;
    const d = db({ uploads: [{ investigator_id: "a", storage_path: "a/1.jpg" }], profiles: [{ investigator_id: "a", photo_url: "https://profiles.example/a", photo_path: copy }] });
    expect((await loadPhotos(d as never, ["a"])).get("a")).toEqual({ url: "https://files.example/a/1.jpg?token=t", source: "upload" });
    expect(d.signedFor).toEqual([["a/1.jpg", copy]]);
  });

  it("goes back to the link when the copy's address cannot be made, and never signs a path that is not the person's own copy", async () => {
    const copy = `a/profiles-${"0".repeat(16)}.jpg`;
    const gone = db({ profiles: [{ investigator_id: "a", photo_url: "https://profiles.example/a", photo_path: copy }], sign: [copy] });
    expect((await loadPhotos(gone as never, ["a"])).get("a")).toEqual({ url: "https://profiles.example/a", source: "profiles" });
    // Someone else's folder, an uploaded file's name, a path that climbs.
    const odd = db({ profiles: [{ investigator_id: "a", photo_url: null, photo_path: `b/profiles-${"0".repeat(16)}.jpg` }, { investigator_id: "c", photo_url: null, photo_path: "c/1234567890abcdef.jpg" }, { investigator_id: "d", photo_url: null, photo_path: `d/../a/profiles-${"0".repeat(16)}.jpg` }] });
    expect((await loadPhotos(odd as never, ["a", "c", "d"])).size).toBe(0);
    expect(odd.signedFor).toEqual([]);
    expect(copyPathOf(copy, "a")).toBe(copy);
    expect(copyPathOf(copy, "")).toBeNull();
    expect(copyPathOf(`a/profiles-${"0".repeat(16)}.gif`, "a")).toBeNull();
  });

  it("reads nothing for nobody", async () => {
    expect((await loadPhotos({} as never, [])).size).toBe(0);
  });

  it("in fixtures mode reads nothing: two invented people have a drawn picture, the rest the ring", async () => {
    const photos = await loadPagePhotos({ fixtures: true }, ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"]);
    expect(Array.from(photos.keys())).toEqual(["00000000-0000-4000-8000-000000000001"]);
    expect(photos.get("00000000-0000-4000-8000-000000000001")!.url.startsWith("data:image/svg+xml;utf8,")).toBe(true);
    expect(decodeURIComponent(fixturePhoto("#123456"))).toContain('fill="#123456"');
  });
});
