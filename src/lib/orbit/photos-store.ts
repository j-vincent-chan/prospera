/**
 * Keeping and taking away a person's uploaded photo (`lib/orbit/photos.ts`).
 * Server only, with the service-role client.
 *
 * Two callers, and each has settled who may before it calls: the office
 * (`app/actions/orbit-photo-actions.ts`) and the person themself, on their
 * own pages (`app/actions/orbit-own-photo-actions.ts`). There is one photo
 * for each person, whoever put it up: a new one replaces the one before.
 *
 * Nothing is fetched from anywhere, nothing is sent, and no other record of
 * the person changes.
 */
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PHOTO_BUCKET, PHOTO_MAX_BYTES, PHOTO_TYPES, PHOTO_URL_SECONDS, type PhotoType } from "@/lib/orbit/photos";

type Fail = { ok: false; error: string };

const TABLE = "investigator_photos";
const NOT_APPLIED = "Photos need a database change that has not been applied yet (investigator_photos). Nothing was saved.";
const MISSING = /could not find the table|schema cache|relation .* does not exist|bucket not found/i;
const told = (message: string): string => (MISSING.test(message) ? NOT_APPLIED : message);

/** What a form sent as its file: a file, with something in it, of 5 MB or less. What kind of picture it is, is read from its bytes afterwards (`sniffPhoto`). */
export function photoFileOf(value: unknown): { ok: true; file: File } | Fail {
  if (!(value instanceof File) || value.size === 0) return { ok: false, error: "Choose a picture: a JPEG, PNG or WebP file." };
  if (value.size > PHOTO_MAX_BYTES) return { ok: false, error: "A photo must be 5 MB or smaller." };
  return { ok: true, file: value };
}

/**
 * Put a photo up for one person, replacing any uploaded before. The file is
 * stored first and the record pointed at it second, so a record never names
 * a file that is not there. The answer holds a short-lived address for the
 * new photo, for the page to show at once.
 */
export async function keepPhoto(admin: SupabaseClient, input: { investigatorId: string; buffer: Buffer; mime: PhotoType; /** The account that put it up. Null from a personal link, which has no account. */ uploadedBy: string | null }): Promise<{ ok: true; url: string } | Fail> {
  const { investigatorId, buffer, mime, uploadedBy } = input;
  const before = await admin.from(TABLE).select("storage_path").eq("investigator_id", investigatorId).maybeSingle();
  if (before.error) return { ok: false, error: told(before.error.message) };

  const path = `${investigatorId}/${randomBytes(8).toString("hex")}.${PHOTO_TYPES[mime]}`;
  const put = await admin.storage.from(PHOTO_BUCKET).upload(path, buffer, { contentType: mime, upsert: false });
  if (put.error) return { ok: false, error: told(put.error.message) };

  const saved = await admin.from(TABLE).upsert({ investigator_id: investigatorId, storage_path: path, mime_type: mime, uploaded_by: uploadedBy, uploaded_at: new Date().toISOString() }, { onConflict: "investigator_id" });
  if (saved.error) {
    // The record did not change, so the new file is not anyone's photo: take it away again.
    await admin.storage.from(PHOTO_BUCKET).remove([path]);
    return { ok: false, error: told(saved.error.message) };
  }
  const old = (before.data as { storage_path: string } | null)?.storage_path;
  if (old && old !== path) await admin.storage.from(PHOTO_BUCKET).remove([old]);

  const signed = await admin.storage.from(PHOTO_BUCKET).createSignedUrl(path, PHOTO_URL_SECONDS);
  if (signed.error || !signed.data?.signedUrl) return { ok: false, error: "The photo was saved. Reload the page to see it." };
  return { ok: true, url: signed.data.signedUrl };
}

/** Take a person's uploaded photo away. With none uploaded there is nothing to do, and that is not a failure. */
export async function dropPhoto(admin: SupabaseClient, investigatorId: string): Promise<{ ok: true } | Fail> {
  const before = await admin.from(TABLE).select("storage_path").eq("investigator_id", investigatorId).maybeSingle();
  if (before.error) return { ok: false, error: told(before.error.message) };
  const path = (before.data as { storage_path: string } | null)?.storage_path;
  if (!path) return { ok: true };
  const gone = await admin.from(TABLE).delete().eq("investigator_id", investigatorId);
  if (gone.error) return { ok: false, error: gone.error.message };
  await admin.storage.from(PHOTO_BUCKET).remove([path]);
  return { ok: true };
}
