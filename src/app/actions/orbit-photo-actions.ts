"use server";

/**
 * An uploaded photo of an investigator (`lib/orbit/photos.ts`).
 *
 * Two actions: put a photo up for one person, replacing any uploaded before,
 * and take the uploaded one away, which puts the person back to their UCSF
 * Profiles photo or the ring. Any member of a team using Orbit may do either,
 * as the owner asked.
 *
 * A file is accepted for what it is, read from its own first bytes: a JPEG,
 * PNG or WebP of 5 MB or less. Nothing is fetched from anywhere, nothing is
 * sent, and no other record of the person changes. Fixtures mode answers and
 * stops.
 */
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { PHOTO_BUCKET, PHOTO_MAX_BYTES, PHOTO_TYPES, PHOTO_URL_SECONDS, sniffPhoto } from "@/lib/orbit/photos";
import { requireOrbit } from "@/lib/orbit/require-orbit";

type Fail = { ok: false; error: string };
type Result<T = object> = ({ ok: true } & T) | Fail;

const TABLE = "investigator_photos";
const NOT_APPLIED = "Photos need a database change that has not been applied yet (investigator_photos). Nothing was saved.";
const MISSING = /could not find the table|schema cache|relation .* does not exist|bucket not found/i;
const uuid = z.string().uuid();

const upload = orbitAction(async (formData: FormData): Promise<Result<{ url: string }>> => {
  const id = uuid.safeParse(formData.get("investigatorId"));
  const file = formData.get("file");
  if (!id.success) return { ok: false, error: "Invalid request." };
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a picture: a JPEG, PNG or WebP file." };
  if (file.size > PHOTO_MAX_BYTES) return { ok: false, error: "A photo must be 5 MB or smaller." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { admin, actor } = guard;

  const buffer = Buffer.from(await file.arrayBuffer());
  const mime = sniffPhoto(buffer);
  if (!mime) return { ok: false, error: "That file is not a JPEG, PNG or WebP picture." };

  const person = await admin.from("investigators").select("id").eq("id", id.data).maybeSingle();
  if (person.error) return { ok: false, error: person.error.message };
  if (!person.data) return { ok: false, error: "That person is not in the directory." };

  const before = await admin.from(TABLE).select("storage_path").eq("investigator_id", id.data).maybeSingle();
  if (before.error) return { ok: false, error: MISSING.test(before.error.message) ? NOT_APPLIED : before.error.message };

  const path = `${id.data}/${randomBytes(8).toString("hex")}.${PHOTO_TYPES[mime]}`;
  const put = await admin.storage.from(PHOTO_BUCKET).upload(path, buffer, { contentType: mime, upsert: false });
  if (put.error) return { ok: false, error: MISSING.test(put.error.message) ? NOT_APPLIED : put.error.message };

  const saved = await admin.from(TABLE).upsert({ investigator_id: id.data, storage_path: path, mime_type: mime, uploaded_by: actor.userId, uploaded_at: new Date().toISOString() }, { onConflict: "investigator_id" });
  if (saved.error) {
    // The record did not change, so the new file is not anyone's photo: take it away again.
    await admin.storage.from(PHOTO_BUCKET).remove([path]);
    return { ok: false, error: MISSING.test(saved.error.message) ? NOT_APPLIED : saved.error.message };
  }
  const old = (before.data as { storage_path: string } | null)?.storage_path;
  if (old && old !== path) await admin.storage.from(PHOTO_BUCKET).remove([old]);

  const signed = await admin.storage.from(PHOTO_BUCKET).createSignedUrl(path, PHOTO_URL_SECONDS);
  revalidatePath("/orbit", "layout");
  if (signed.error || !signed.data?.signedUrl) return { ok: false, error: "The photo was saved. Reload the page to see it." };
  return { ok: true, url: signed.data.signedUrl };
});

const remove = orbitAction(async (raw: { investigatorId: string }): Promise<Result> => {
  const id = uuid.safeParse(raw?.investigatorId);
  if (!id.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { admin } = guard;
  const before = await admin.from(TABLE).select("storage_path").eq("investigator_id", id.data).maybeSingle();
  if (before.error) return { ok: false, error: MISSING.test(before.error.message) ? NOT_APPLIED : before.error.message };
  const path = (before.data as { storage_path: string } | null)?.storage_path;
  if (!path) return { ok: true };
  const gone = await admin.from(TABLE).delete().eq("investigator_id", id.data);
  if (gone.error) return { ok: false, error: gone.error.message };
  await admin.storage.from(PHOTO_BUCKET).remove([path]);
  revalidatePath("/orbit", "layout");
  return { ok: true };
});

/** Put a photo up for one person: form fields `investigatorId` and `file`. It replaces any uploaded before. */
export async function uploadPersonPhotoAction(formData: FormData): Promise<Result<{ url: string }> | FixturesResult> {
  return upload(formData);
}

/** Take a person's uploaded photo away. They go back to their UCSF Profiles photo, or the ring. */
export async function removePersonPhotoAction(raw: { investigatorId: string }): Promise<Result | FixturesResult> {
  return remove(raw);
}
