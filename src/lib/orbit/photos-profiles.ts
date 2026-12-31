/**
 * Filling in the address of a person's UCSF Profiles photo, for people whose
 * Profiles page is on file and whose photo address is not
 * (`scripts/backfill-profiles-photos.ts`). Pure: who is asked for, and what
 * is kept from the answer.
 *
 * Why it exists: the photo address used to arrive only with a full read of
 * the person's Profiles page (`investigators/refresh-sources.ts`), which also
 * adds the papers Profiles lists. People who came from Atlas have their page
 * on file and were never read that way, and should not be: Atlas is where
 * their record comes from. So this reads the photo address and nothing else.
 *
 * The page asked for is only ever one already on file for the person. No
 * address is guessed from a name here, so a namesake's face cannot be put
 * beside someone's name that way; and the surname on the page must still
 * agree before its photo is kept.
 */
import { profileMatchesPerson, type UcsfProfile } from "@/lib/ingestion/ucsf-profiles/client";
import { copyPathOf, PHOTO_COPY_KEYS, PROFILES_PHOTO_HOSTS, profilesPhotoOf } from "@/lib/orbit/photos";

/** One person's Profiles record as the database holds it. */
export type PhotoSourceRow = {
  investigatorId: string;
  fullName: string;
  lastName: string | null;
  archived: boolean;
  /** The page on the source's own row, and the one a strategist set on the person. */
  externalId: string | null;
  urlName: string | null;
  meta: Record<string, unknown> | null;
};

export type PhotoTarget = { investigatorId: string; fullName: string; surname: string; urlName: string; /** Their page was read before, and had no photo then. */ readBefore: boolean };

const URL_NAME = /^[a-z0-9.-]{3,80}$/;
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
/** "Maya Chen, PhD" → "Chen". */
export const surnameOf = (row: Pick<PhotoSourceRow, "fullName" | "lastName">): string => text(row.lastName) || ((row.fullName.split(",")[0] ?? "").trim().split(/\s+/).pop() ?? "");

/**
 * Pure. Who to ask Profiles about, and how many were left out and why.
 * `have`: a photo address is on file already. `noPage`: no Profiles page is on file, so there is nothing to ask for.
 */
export function photoTargets(rows: readonly PhotoSourceRow[]): { targets: PhotoTarget[]; have: number; noPage: number; archived: number } {
  const out = { targets: [] as PhotoTarget[], have: 0, noPage: 0, archived: 0 };
  for (const row of rows) {
    if (row.archived) {
      out.archived += 1;
      continue;
    }
    if (profilesPhotoOf(row.meta?.photo_url)) {
      out.have += 1;
      continue;
    }
    const urlName = (text(row.externalId) || text(row.urlName)).toLowerCase();
    const surname = surnameOf(row);
    if (!URL_NAME.test(urlName) || !surname) {
      out.noPage += 1;
      continue;
    }
    out.targets.push({ investigatorId: row.investigatorId, fullName: row.fullName, surname, urlName, readBefore: text(row.meta?.name) !== "" });
  }
  return out;
}

export type PhotoAnswer = { keep: string } | { skip: "other_person" | "no_photo" };

/** Pure. What to keep from a Profiles page: its photo address, if the page is this person's and has one a page may show. */
export function photoAnswer(profile: Pick<UcsfProfile, "name" | "firstName" | "lastName" | "photoUrl">, surname: string): PhotoAnswer {
  if (!profileMatchesPerson(profile as UcsfProfile, surname)) return { skip: "other_person" };
  const url = profilesPhotoOf(profile.photoUrl);
  return url ? { keep: url } : { skip: "no_photo" };
}

/** A copy this old is made again, in case the person changed their photo: its address on Profiles stays the same when they do. */
export const COPY_FRESH_DAYS = 90;

export type CopyTarget = {
  investigatorId: string;
  fullName: string;
  /**
   * `none`: no copy yet. `moved`: the copy was made from another address. `old`: made more than 90 days ago.
   * `gone`: there is a copy and no longer an address, so their Profiles page has no photo now, and the copy is taken away.
   */
  why: "none" | "moved" | "old" | "gone";
  /** The address to copy from. Null for `gone`. */
  from: string | null;
  /** The copy there is now, to take away once a new one is kept. */
  oldPath: string | null;
};

/** Pure. A Profiles photo address this code will fetch: https, on one of the two hosts Profiles serves photos from. */
export function fetchablePhoto(value: unknown): URL | null {
  const address = profilesPhotoOf(value);
  if (!address) return null;
  const url = new URL(address);
  return (PROFILES_PHOTO_HOSTS as readonly string[]).includes(url.hostname) && !url.username && !url.password && !url.port ? url : null;
}

/** Pure. Whose Profiles photo to copy now, the ones with no copy first and then the oldest; and how many have a copy that is still good. */
export function copyTargets(rows: readonly PhotoSourceRow[], nowMs: number): { targets: CopyTarget[]; have: number } {
  const rank = { gone: 0, none: 1, moved: 2, old: 3 } as const;
  const found: Array<CopyTarget & { at: number }> = [];
  let have = 0;
  for (const row of rows) {
    if (row.archived) continue;
    const meta = row.meta ?? {};
    const from = fetchablePhoto(meta.photo_url)?.toString() ?? null;
    const oldPath = copyPathOf(meta[PHOTO_COPY_KEYS.path], row.investigatorId);
    const at = Date.parse(text(meta[PHOTO_COPY_KEYS.at])) || 0;
    const base = { investigatorId: row.investigatorId, fullName: row.fullName, from, oldPath, at };
    if (!from) {
      // Only where there is no address at all. An address this code will not fetch from leaves a copy alone.
      if (oldPath && !profilesPhotoOf(meta.photo_url)) found.push({ ...base, why: "gone" });
      continue;
    }
    if (!oldPath) found.push({ ...base, why: "none" });
    else if (text(meta[PHOTO_COPY_KEYS.from]) !== from) found.push({ ...base, why: "moved" });
    else if (nowMs - at > COPY_FRESH_DAYS * 86_400_000) found.push({ ...base, why: "old" });
    else have += 1;
  }
  found.sort((a, b) => rank[a.why] - rank[b.why] || a.at - b.at || a.investigatorId.localeCompare(b.investigatorId));
  return { targets: found.map((t) => ({ investigatorId: t.investigatorId, fullName: t.fullName, why: t.why, from: t.from, oldPath: t.oldPath })), have };
}

/** Pure. The same photo on each host Profiles serves it from, the stored one first. */
export function photoAddresses(from: string): string[] {
  const url = fetchablePhoto(from);
  if (!url) return [];
  return [url.hostname, ...PROFILES_PHOTO_HOSTS.filter((h) => h !== url.hostname)].map((host) => {
    const at = new URL(url.toString());
    at.hostname = host;
    return at.toString();
  });
}
