"use server";

/**
 * An uploaded photo of an investigator (`lib/orbit/photos.ts`).
 *
 * Two actions: put a photo up for one person, replacing any uploaded before,
 * and take the uploaded one away, which puts the person back to their UCSF
 * Profiles photo or the ring. Any member of a team using Orbit may do either,
 * as the owner asked. The person themself can do the same from their own
 * pages (`orbit-own-photo-actions.ts`); both keep the photo the same way
 * (`lib/orbit/photos-store.ts`).
 *
 * A file is accepted for what it is, read from its own first bytes: a JPEG,
 * PNG or WebP of 5 MB or less. Nothing is fetched from anywhere, nothing is
 * sent, and no other record of the person changes. Fixtures mode answers and
 * stops.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { sniffPhoto } from "@/lib/orbit/photos";
import { dropPhoto, keepPhoto, photoFileOf } from "@/lib/orbit/photos-store";
import { requireOrbit } from "@/lib/orbit/require-orbit";

type Fail = { ok: false; error: string };
type Result<T = object> = ({ ok: true } & T) | Fail;

const uuid = z.string().uuid();

const upload = orbitAction(async (formData: FormData): Promise<Result<{ url: string }>> => {
  const id = uuid.safeParse(formData.get("investigatorId"));
  if (!id.success) return { ok: false, error: "Invalid request." };
  const sent = photoFileOf(formData.get("file"));
  if (!sent.ok) return sent;
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { admin, actor } = guard;

  const buffer = Buffer.from(await sent.file.arrayBuffer());
  const mime = sniffPhoto(buffer);
  if (!mime) return { ok: false, error: "That file is not a JPEG, PNG or WebP picture." };

  const person = await admin.from("investigators").select("id").eq("id", id.data).maybeSingle();
  if (person.error) return { ok: false, error: person.error.message };
  if (!person.data) return { ok: false, error: "That person is not in the directory." };

  const kept = await keepPhoto(admin, { investigatorId: id.data, buffer, mime, uploadedBy: actor.userId });
  // Also where only the address could not be made: the photo is saved by then.
  revalidatePath("/orbit", "layout");
  return kept;
});

const remove = orbitAction(async (raw: { investigatorId: string }): Promise<Result> => {
  const id = uuid.safeParse(raw?.investigatorId);
  if (!id.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const gone = await dropPhoto(guard.admin, id.data);
  if (gone.ok) revalidatePath("/orbit", "layout");
  return gone;
});

/** Put a photo up for one person: form fields `investigatorId` and `file`. It replaces any uploaded before. */
export async function uploadPersonPhotoAction(formData: FormData): Promise<Result<{ url: string }> | FixturesResult> {
  return upload(formData);
}

/** Take a person's uploaded photo away. They go back to their UCSF Profiles photo, or the ring. */
export async function removePersonPhotoAction(raw: { investigatorId: string }): Promise<Result | FixturesResult> {
  return remove(raw);
}
