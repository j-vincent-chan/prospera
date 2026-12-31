"use server";

/**
 * A person's own photo, from their own pages (owner's request, 2026-12-30):
 * the round picture beside their name is theirs to put up, change or take
 * away.
 *
 * These actions are public, like the rest of an investigator's pages: the
 * token is the only credential, or `OWN_ACCOUNT` for an account that is also
 * an investigator. What holds:
 *
 *   - the person is taken from the link or the session, never from the
 *     request, so a photo can be put up or taken away only for oneself;
 *   - someone looking at another person's pages cannot: that token is not
 *     one these actions accept;
 *   - a file is accepted for what it is, read from its own first bytes: a
 *     JPEG, PNG or WebP of 5 MB or less;
 *   - there is one uploaded photo for each person, shared with the office
 *     (`orbit-photo-actions.ts`): a new one replaces the one before, whoever
 *     put that up. Taking it away puts the person back to their UCSF
 *     Profiles photo, or the drawing of their themes;
 *   - the token is never logged, and nothing is sent anywhere.
 *
 * Every write is wrapped with `orbitAction`: in fixtures mode it answers
 * "nothing was saved" and stops.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { openPages } from "@/lib/orbit/links/open";
import { OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import { TOKEN_SHAPE } from "@/lib/orbit/links/token";
import { sniffPhoto } from "@/lib/orbit/photos";
import { dropPhoto, keepPhoto, photoFileOf } from "@/lib/orbit/photos-store";

type Fail = { ok: false; error: string };
type Result<T = object> = ({ ok: true } & T) | Fail;

const INVALID = "This link is not valid any more. Nothing was saved.";
const pagesKey = z.union([z.literal(OWN_ACCOUNT), z.string().regex(TOKEN_SHAPE)]);

/** The office shows the same photo: on the person's page, and wherever their face is drawn. */
const seenAgain = () => revalidatePath("/orbit", "layout");

const upload = orbitAction(async (formData: FormData): Promise<Result<{ url: string }>> => {
  const key = pagesKey.safeParse(formData.get("token"));
  if (!key.success) return { ok: false, error: INVALID };
  const sent = photoFileOf(formData.get("file"));
  if (!sent.ok) return sent;
  const opened = await openPages(key.data);
  if (!opened) return { ok: false, error: INVALID };

  const buffer = Buffer.from(await sent.file.arrayBuffer());
  const mime = sniffPhoto(buffer);
  if (!mime) return { ok: false, error: "That file is not a JPEG, PNG or WebP picture." };

  // A personal link has no account, and an account's own pages do not hand its id on: the record says only that nobody in the office put it up.
  const kept = await keepPhoto(opened.admin, { investigatorId: opened.link.investigatorId, buffer, mime, uploadedBy: null });
  seenAgain();
  return kept;
});

const remove = orbitAction(async (raw: { token: string }): Promise<Result> => {
  const key = pagesKey.safeParse(raw?.token);
  if (!key.success) return { ok: false, error: INVALID.replace("saved", "changed") };
  const opened = await openPages(key.data);
  if (!opened) return { ok: false, error: INVALID.replace("saved", "changed") };
  const gone = await dropPhoto(opened.admin, opened.link.investigatorId);
  if (gone.ok) seenAgain();
  return gone;
});

/** Put up a photo of oneself: form fields `token` and `file`. It replaces any uploaded before. */
export async function uploadOwnPhotoAction(formData: FormData): Promise<Result<{ url: string }> | FixturesResult> {
  return upload(formData);
}

/** Take one's uploaded photo away. The UCSF Profiles photo comes back, or the drawing. */
export async function removeOwnPhotoAction(raw: { token: string }): Promise<Result | FixturesResult> {
  return remove(raw);
}
