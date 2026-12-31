/**
 * A person's photo (owner's request, 2026-12-24).
 *
 * Where it comes from, first to last: one uploaded here; the person's UCSF
 * Profiles photo; neither, and then the ring is drawn round in its place.
 *
 * The Profiles photo is shown from Prospera's own copy of it, kept in the
 * same private bucket (owner's request, 2026-12-31: on a day Profiles' photo
 * server fails, a link to it shows nothing). A person whose copy has not been
 * made yet is shown by the link, as before. The copies are made by the
 * nightly upkeep (`photos-upkeep.ts`).
 *
 * This file is pure and safe to import anywhere. The reads are in
 * `photos-load.ts`, and the upload in `app/actions/orbit-photo-actions.ts`.
 */

export const PHOTO_BUCKET = "investigator-photos";
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
/** The kinds of picture an upload may be, and the file ending each is stored under. */
export const PHOTO_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
export type PhotoType = keyof typeof PHOTO_TYPES;
/** How long a signed address for an uploaded photo lasts. A page is read again long before. */
export const PHOTO_URL_SECONDS = 60 * 60 * 6;

export type PersonPhoto = { url: string; source: "upload" | "profiles" };

/** A person as a small round picture shows them. `photo` null: the ring with their initials. */
export type Face = { id: string; name: string; photo: string | null };

/** Pure. A Profiles photo address, if it is one a page may show: https, and nothing else. */
export function profilesPhotoOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const url = value.trim();
  if (!url || url.length > 600) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** The only places a Profiles photo is ever fetched from. Both serve the same photos. */
export const PROFILES_PHOTO_HOSTS = ["researcherprofiles.org", "profiles.ucsf.edu"] as const;

/**
 * Where Prospera's own copy of a person's Profiles photo is recorded: on
 * their Profiles source record (`investigator_sources.meta`), beside the
 * address it was copied from.
 */
export const PHOTO_COPY_KEYS = { path: "photo_path", from: "photo_copied_from", at: "photo_copied_at" } as const;

/** Pure. The path of a person's own copy, if what is stored has the shape of one of theirs: a file under their own folder, with a name this code gave it. */
export function copyPathOf(value: unknown, investigatorId: string): string | null {
  if (typeof value !== "string" || !investigatorId) return null;
  return value.startsWith(`${investigatorId}/`) && /^profiles-[0-9a-f]{16}\.(jpg|png|webp)$/.test(value.slice(investigatorId.length + 1)) ? value : null;
}

/** Pure. The uploaded photo first, then the Profiles one. */
export function choosePhoto(upload: string | null | undefined, profiles: string | null | undefined): PersonPhoto | null {
  if (upload) return { url: upload, source: "upload" };
  if (profiles) return { url: profiles, source: "profiles" };
  return null;
}

/**
 * Pure. What kind of picture these bytes are, read from the file itself and
 * not from what the browser called it. Null for anything that is not a JPEG,
 * PNG or WebP.
 */
export function sniffPhoto(bytes: Uint8Array): PhotoType | null {
  const at = (i: number) => bytes[i] ?? -1;
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg";
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47 && at(4) === 0x0d && at(5) === 0x0a && at(6) === 0x1a && at(7) === 0x0a) return "image/png";
  // "RIFF" …. "WEBP"
  if (at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 && at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50) return "image/webp";
  return null;
}

/** Pure. "Maya Chen, PhD" → "MC". The first and last word of the name, without degrees. */
export function initialsOf(name: string): string {
  const words = (name.split(",")[0] ?? "").trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** Pure. "Maya Chen", "Maya Chen and Sana Ellis", "Maya Chen, Sana Ellis and Eli Brooks". */
export function namesLine(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
