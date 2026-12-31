/**
 * Reads people's photos (`lib/orbit/photos.ts`). Server only. Nothing here
 * writes, and nothing is fetched from UCSF Profiles: the address of a
 * Profiles photo, and Prospera's copy of it, are what the nightly upkeep
 * already stored (`photos-upkeep.ts`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OrbitContext } from "@/lib/orbit/context";
import { choosePhoto, copyPathOf, PHOTO_BUCKET, PHOTO_COPY_KEYS, PHOTO_URL_SECONDS, profilesPhotoOf, type PersonPhoto } from "@/lib/orbit/photos";
import { createClient } from "@/lib/supabase/server";

const MISSING = /could not find the table|schema cache|relation .* does not exist/i;
/** One read's worth of people. A page that shows faces shows a few dozen at most. */
const MOST = 400;

/**
 * The photo of each of these people who has one. Two bounded reads and one
 * signing call, whatever the number of people. A failure of any of them
 * leaves people with the ring: a photo is never what stops a page.
 *
 * A Profiles photo is shown from Prospera's own copy where one has been
 * made, and by the link to Profiles where it has not, or where the copy's
 * address could not be made.
 */
export async function loadPhotos(db: SupabaseClient, ids: readonly string[]): Promise<Map<string, PersonPhoto>> {
  const wanted = Array.from(new Set(ids)).slice(0, MOST);
  const out = new Map<string, PersonPhoto>();
  if (!wanted.length) return out;

  const [uploads, sources] = await Promise.all([
    db.from("investigator_photos").select("investigator_id, storage_path").in("investigator_id", wanted),
    db.from("investigator_sources").select(`investigator_id, photo_url:meta->>photo_url, photo_path:meta->>${PHOTO_COPY_KEYS.path}`).eq("source", "profiles").in("investigator_id", wanted),
  ]);
  if (uploads.error && !MISSING.test(uploads.error.message)) console.warn(`[orbit] investigator_photos: ${uploads.error.message}`);
  if (sources.error) console.warn(`[orbit] profiles photos: ${sources.error.message}`);

  /** Every file to make an address for, and whose it is: an uploaded photo, or the copy of a Profiles one. */
  const paths = new Map<string, { id: string; kind: "upload" | "copy" }>();
  for (const r of (uploads.error ? [] : (uploads.data ?? [])) as Array<{ investigator_id: string; storage_path: string }>) paths.set(r.storage_path, { id: r.investigator_id, kind: "upload" });
  const links = new Map<string, string>();
  for (const r of (sources.error ? [] : (sources.data ?? [])) as unknown as Array<{ investigator_id: string; photo_url: string | null; photo_path?: string | null }>) {
    const url = profilesPhotoOf(r.photo_url);
    if (url) links.set(r.investigator_id, url);
    const copy = copyPathOf(r.photo_path, r.investigator_id);
    if (copy && !paths.has(copy)) paths.set(copy, { id: r.investigator_id, kind: "copy" });
  }
  const signed = { upload: new Map<string, string>(), copy: new Map<string, string>() };
  if (paths.size) {
    const { data, error } = await db.storage.from(PHOTO_BUCKET).createSignedUrls(Array.from(paths.keys()), PHOTO_URL_SECONDS);
    if (error) console.warn(`[orbit] photo addresses: ${error.message}`);
    for (const s of data ?? []) {
      const whose = s.path ? paths.get(s.path) : undefined;
      if (whose && s.signedUrl && !s.error) signed[whose.kind].set(whose.id, s.signedUrl);
    }
  }
  for (const id of wanted) {
    const photo = choosePhoto(signed.upload.get(id), signed.copy.get(id) ?? links.get(id));
    if (photo) out.set(id, photo);
  }
  return out;
}

/**
 * An invented picture, for looking at a photo in fixtures mode: a plain
 * head-and-shoulders shape on a tint, held in the address itself. Nobody's
 * likeness, and nothing is fetched.
 */
export function fixturePhoto(tint: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${tint}"/><circle cx="32" cy="25" r="11" fill="#fff" fill-opacity=".82"/><path d="M10 64c2-15 11-22 22-22s20 7 22 22z" fill="#fff" fill-opacity=".82"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** In fixtures mode two invented people have a picture and everyone else has the ring, so both can be looked at. */
const FIXTURE_TINTS: Record<string, string> = {
  "00000000-0000-4000-8000-000000000001": "#4b6a8f",
  "00000000-0000-4000-8000-000000000003": "#7a5c8a",
};

/** The photos for a page, by person. In fixtures mode nothing is read. */
export async function loadPagePhotos(context: Pick<OrbitContext, "fixtures">, ids: readonly string[]): Promise<Map<string, PersonPhoto>> {
  if (context.fixtures) {
    const out = new Map<string, PersonPhoto>();
    for (const id of ids) if (FIXTURE_TINTS[id]) out.set(id, { url: fixturePhoto(FIXTURE_TINTS[id]!), source: "profiles" });
    return out;
  }
  return loadPhotos(createClient(), ids).catch((e: unknown) => {
    console.warn(`[orbit] photos: ${e instanceof Error ? e.message : String(e)}`);
    return new Map<string, PersonPhoto>();
  });
}
