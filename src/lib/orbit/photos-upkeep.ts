/**
 * The nightly upkeep of people's UCSF Profiles photos (owner's request,
 * 2026-12-31). Server only, with the service-role client. Two steps:
 *
 *   1. Addresses. For a person whose Profiles page is on file and whose
 *      photo address is not, Profiles is asked for that page and the photo
 *      address on it is kept (`photos-profiles.ts`). Nothing else on the page
 *      is kept: no paper, name, department, email or ORCID.
 *   2. Copies. For a person with a photo address and no copy of the photo in
 *      Prospera's own private bucket, the photo is fetched and kept there.
 *      A page shows the copy (`photos-load.ts`), so a day when Profiles'
 *      photo server fails no longer leaves people without a face. A copy
 *      older than 90 days is made again, and a copy is taken away once the
 *      person's Profiles page has no photo: only in a run that asked
 *      Profiles and was told so, never on a missing address alone.
 *
 * What holds:
 *   - Profiles is asked only for a page already on file. No page is guessed
 *     from a name, and the surname on the page must agree.
 *   - A photo is fetched only from the two hosts Profiles serves photos
 *     from, over https, with no redirect followed, and is kept only if its
 *     own bytes say it is a JPEG, PNG or WebP of 5 MB or less.
 *   - A photo someone uploaded is never touched: the copy is a different
 *     file, recorded on the Profiles source record and not in
 *     `investigator_photos`.
 *   - A failure leaves the person as they were, and they are tried again on
 *     the next run. When Profiles' photo server fails several times in a row
 *     the run stops asking: it is down, and asking more does not help.
 *   - It is polite: requests are spaced, and a run has a time budget.
 *
 * `dryRun` asks and fetches, and writes nothing.
 */
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchUcsfProfile, ProfilesNotFoundError, type UcsfProfile } from "@/lib/ingestion/ucsf-profiles/client";
import { PHOTO_BUCKET, PHOTO_COPY_KEYS, PHOTO_MAX_BYTES, PHOTO_TYPES, sniffPhoto, type PhotoType } from "@/lib/orbit/photos";
import { copyTargets, fetchablePhoto, photoAddresses, photoAnswer, photoTargets, type CopyTarget, type PhotoSourceRow } from "@/lib/orbit/photos-profiles";

const PAGE = 1000;
/** After this many photos in a row that could not be fetched, the photo server is taken to be down. */
export const GIVE_UP_AFTER = 8;

export type UpkeepOptions = {
  dryRun?: boolean;
  /** The most people to ask Profiles about for an address, and the most photos to copy, in one run. */
  addressLimit?: number;
  copyLimit?: number;
  /** Stop starting new work after this long. */
  budgetMs?: number;
  /** Between two photo fetches. */
  pauseMs?: number;
  log?: (line: string) => void;
  /** Told of each address kept, with whether the key was there before: what a way back is written from. */
  onAddress?: (kept: { investigatorId: string; url: string; hadKey: boolean }) => void;
  /** For tests. */
  fetchProfile?: (urlName: string) => Promise<Pick<UcsfProfile, "name" | "firstName" | "lastName" | "photoUrl">>;
  fetchImage?: typeof fetch;
  now?: () => number;
};

export type UpkeepTally = {
  people: number;
  addresses: { have: number; due: number; noPage: number; asked: number; kept: number; noPhoto: number; otherPerson: number; pageGone: number; failed: number };
  copies: { have: number; due: number; tried: number; kept: number; removed: number; failed: number; gaveUp: boolean };
  outOfTime: boolean;
};

const said = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const pause = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

async function readRows(db: SupabaseClient): Promise<PhotoSourceRow[]> {
  const rows: PhotoSourceRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from("investigator_sources")
      .select("investigator_id, external_id, meta, investigators!inner(full_name, last_name, profiles_url_name, archived_at)")
      .eq("source", "profiles")
      .order("investigator_id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`investigator_sources: ${error.message}`);
    for (const r of (data ?? []) as unknown as Array<{ investigator_id: string; external_id: string | null; meta: Record<string, unknown> | null; investigators: { full_name: string; last_name: string | null; profiles_url_name: string | null; archived_at: string | null } }>) {
      rows.push({ investigatorId: r.investigator_id, fullName: r.investigators.full_name, lastName: r.investigators.last_name, archived: r.investigators.archived_at != null, externalId: r.external_id, urlName: r.investigators.profiles_url_name, meta: r.meta });
    }
    if ((data ?? []).length < PAGE) return rows;
  }
}

/** Change some keys of one person's Profiles record and nothing else on it. The record is read again just before, so only those keys move even if it changed meanwhile. */
async function patchMeta(db: SupabaseClient, investigatorId: string, change: (meta: Record<string, unknown>) => Record<string, unknown>): Promise<Record<string, unknown>> {
  const now = await db.from("investigator_sources").select("meta").eq("investigator_id", investigatorId).eq("source", "profiles").maybeSingle();
  if (now.error || !now.data) throw new Error(now.error?.message ?? "the record is gone");
  const before = ((now.data as { meta: Record<string, unknown> | null }).meta ?? {}) as Record<string, unknown>;
  const saved = await db.from("investigator_sources").update({ meta: change(before) }).eq("investigator_id", investigatorId).eq("source", "profiles");
  if (saved.error) throw new Error(saved.error.message);
  return before;
}

/**
 * Fetch one Profiles photo. Each host Profiles serves it from is tried, the stored one first. Null where none of them
 * gave a picture that may be kept.
 */
export async function fetchProfilesPhoto(from: string, fetchImage: typeof fetch = fetch): Promise<{ buffer: Buffer; mime: PhotoType } | null> {
  for (const address of photoAddresses(from)) {
    // Checked again here, at the last moment before anything is asked for.
    if (!fetchablePhoto(address)) continue;
    try {
      const res = await fetchImage(address, { redirect: "manual", cache: "no-store", headers: { Accept: "image/*" }, signal: AbortSignal.timeout(20_000) });
      if (res.status !== 200) continue;
      if (Number(res.headers.get("content-length") ?? 0) > PHOTO_MAX_BYTES) continue;
      const buffer = Buffer.from(await res.arrayBuffer());
      if (!buffer.length || buffer.length > PHOTO_MAX_BYTES) continue;
      const mime = sniffPhoto(buffer);
      if (mime) return { buffer, mime };
    } catch {
      // The next host, or nobody.
    }
  }
  return null;
}

/** Keep a fetched photo as the person's copy: the file first, the record second, and the copy before it taken away last. */
async function keepCopy(db: SupabaseClient, target: CopyTarget, photo: { buffer: Buffer; mime: PhotoType }, at: string): Promise<void> {
  const path = `${target.investigatorId}/profiles-${randomBytes(8).toString("hex")}.${PHOTO_TYPES[photo.mime]}`;
  const put = await db.storage.from(PHOTO_BUCKET).upload(path, photo.buffer, { contentType: photo.mime, upsert: false });
  if (put.error) throw new Error(put.error.message);
  try {
    await patchMeta(db, target.investigatorId, (meta) => ({ ...meta, [PHOTO_COPY_KEYS.path]: path, [PHOTO_COPY_KEYS.from]: target.from, [PHOTO_COPY_KEYS.at]: at }));
  } catch (e) {
    // The record did not change, so the new file is nobody's copy: take it away again.
    await db.storage.from(PHOTO_BUCKET).remove([path]);
    throw e;
  }
  if (target.oldPath && target.oldPath !== path) await db.storage.from(PHOTO_BUCKET).remove([target.oldPath]);
}

/** Take a copy away: the record first, so no page is left pointing at a file that is gone. */
async function dropCopy(db: SupabaseClient, target: CopyTarget): Promise<void> {
  await patchMeta(db, target.investigatorId, (meta) => {
    const gone: readonly string[] = Object.values(PHOTO_COPY_KEYS);
    return Object.fromEntries(Object.entries(meta).filter(([key]) => !gone.includes(key)));
  });
  if (target.oldPath) await db.storage.from(PHOTO_BUCKET).remove([target.oldPath]);
}

export async function runPhotoUpkeep(db: SupabaseClient, options: UpkeepOptions = {}): Promise<UpkeepTally> {
  const { dryRun = false, addressLimit = Infinity, copyLimit = Infinity, budgetMs = Infinity, pauseMs = 400, log = () => {}, now = Date.now } = options;
  const fetchProfile = options.fetchProfile ?? ((urlName: string) => fetchUcsfProfile(urlName, { publications: false }));
  const started = now();
  const spent = () => now() - started > budgetMs;

  const rows = await readRows(db);
  const byId = new Map(rows.map((r) => [r.investigatorId, r]));
  const wanted = photoTargets(rows);
  const tally: UpkeepTally = {
    people: rows.length - wanted.archived,
    addresses: { have: wanted.have, due: wanted.targets.length, noPage: wanted.noPage, asked: 0, kept: 0, noPhoto: 0, otherPerson: 0, pageGone: 0, failed: 0 },
    copies: { have: 0, due: 0, tried: 0, kept: 0, removed: 0, failed: 0, gaveUp: false },
    outOfTime: false,
  };

  /** People Profiles was asked about in this run, whose page has no photo. Only their copy may be taken away. */
  const noPhotoNow = new Set<string>();

  // 1. Addresses. The client spaces these out itself: one request every 600 ms.
  for (const t of wanted.targets.slice(0, addressLimit)) {
    if (spent()) {
      tally.outOfTime = true;
      break;
    }
    tally.addresses.asked += 1;
    try {
      const profile = await fetchProfile(t.urlName);
      const answer = photoAnswer(profile, t.surname);
      if ("skip" in answer) {
        tally.addresses[answer.skip === "no_photo" ? "noPhoto" : "otherPerson"] += 1;
        if (answer.skip === "no_photo") noPhotoNow.add(t.investigatorId);
        log(`  ${answer.skip === "no_photo" ? "no photo on the page" : `page belongs to ${profile.name || "someone else"}`} · ${t.fullName} (${t.urlName})`);
        continue;
      }
      let hadKey = "photo_url" in (byId.get(t.investigatorId)?.meta ?? {});
      if (!dryRun) hadKey = "photo_url" in (await patchMeta(db, t.investigatorId, (meta) => ({ ...meta, photo_url: answer.keep })));
      // The copies step below sees the address just kept.
      const row = byId.get(t.investigatorId);
      if (row) row.meta = { ...(row.meta ?? {}), photo_url: answer.keep };
      tally.addresses.kept += 1;
      options.onAddress?.({ investigatorId: t.investigatorId, url: answer.keep, hadKey });
      log(`  ${dryRun ? "would keep the address" : "kept the address"} · ${t.fullName} (${t.urlName})`);
    } catch (e) {
      if (e instanceof ProfilesNotFoundError) {
        tally.addresses.pageGone += 1;
        log(`  no such page · ${t.fullName} (${t.urlName})`);
      } else {
        tally.addresses.failed += 1;
        log(`  failed · ${t.fullName} (${t.urlName}) · ${said(e)}`);
      }
    }
  }

  // 2. Copies.
  const due = copyTargets(rows, now());
  tally.copies.have = due.have;
  tally.copies.due = due.targets.length;
  let inARow = 0;
  for (const t of due.targets.slice(0, copyLimit)) {
    if (spent()) {
      tally.outOfTime = true;
      break;
    }
    try {
      if (t.why === "gone") {
        if (!noPhotoNow.has(t.investigatorId)) continue;
        if (!dryRun) await dropCopy(db, t);
        tally.copies.removed += 1;
        log(`  ${dryRun ? "would take the copy away" : "took the copy away"}: no photo on their page now · ${t.fullName}`);
        continue;
      }
      tally.copies.tried += 1;
      const photo = await fetchProfilesPhoto(t.from!, options.fetchImage);
      if (!photo) {
        tally.copies.failed += 1;
        inARow += 1;
        log(`  could not be fetched · ${t.fullName}`);
        if (inARow >= GIVE_UP_AFTER) {
          tally.copies.gaveUp = true;
          log(`  ${GIVE_UP_AFTER} in a row could not be fetched: Profiles' photo server is not answering, so the rest wait for the next run.`);
          break;
        }
      } else {
        inARow = 0;
        if (!dryRun) await keepCopy(db, t, photo, new Date(now()).toISOString());
        tally.copies.kept += 1;
        log(`  ${dryRun ? "would copy" : "copied"} · ${t.fullName} · ${photo.mime}, ${Math.round(photo.buffer.length / 1024)} KB${t.why === "none" ? "" : t.why === "old" ? " (made again)" : " (new address)"}`);
      }
    } catch (e) {
      tally.copies.failed += 1;
      log(`  failed · ${t.fullName} · ${said(e)}`);
    }
    await pause(pauseMs);
  }
  return tally;
}

/** One line a person can read, for the job log and the command line. */
export function upkeepSummary(t: UpkeepTally, dryRun = false): string {
  const a = t.addresses;
  const c = t.copies;
  const would = dryRun ? "would be " : "";
  return [
    `${t.people} people`,
    `addresses: ${a.have} on file, ${a.asked} asked, ${a.kept} ${would}kept, ${a.noPhoto} with no photo on their page, ${a.noPage} with no Profiles page on file${a.otherPerson + a.pageGone + a.failed ? `, ${a.otherPerson + a.pageGone + a.failed} not read` : ""}`,
    `copies: ${c.have} in place, ${c.due} due, ${c.kept} ${would}made, ${c.failed} could not be fetched${c.removed ? `, ${c.removed} ${would}taken away` : ""}${c.gaveUp ? " (Profiles' photo server is not answering; stopped early)" : ""}${t.outOfTime ? " (out of time; the rest next run)" : ""}`,
  ].join(" · ");
}
