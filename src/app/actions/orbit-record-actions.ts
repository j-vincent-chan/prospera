"use server";

/**
 * What an investigator's "Your record" page writes (profile redesign, step
 * 7; spec section 12): a correction to one of their own papers, grants or
 * studies, and the undoing of one.
 *
 * These actions are public, like the rest of an investigator's pages: the
 * token is the only credential, or `OWN_ACCOUNT` for an account that is
 * also an investigator. What holds:
 *
 *   - the person and the office are taken from the link or the session,
 *     never from the request;
 *   - the request says which record, which field and the answer, and
 *     nothing more. The record is looked up in the server's own copy of
 *     that person's record, so a key that is not theirs is refused, and
 *     the source's value and the title are read there;
 *   - an undo names a correction by its id and is carried out only on a row
 *     of that person's;
 *   - the token, the value and the note are never logged;
 *   - nothing is sent anywhere from here. A correction is kept, and the
 *     outbox (`record/atlas-send.ts`) takes it to Atlas where that is
 *     switched on;
 *   - matching is untouched.
 *
 * Every write is wrapped with `orbitAction`: in fixtures mode it answers
 * "nothing was saved" and stops. With the page's setting off, every action
 * here refuses.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { openPages } from "@/lib/orbit/links/open";
import { OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import { TOKEN_SHAPE } from "@/lib/orbit/links/token";
import { readAtlasRecord } from "@/lib/orbit/people/atlas-source";
import { recordOn } from "@/lib/orbit/record/on";
import { ADD_MAX, checkCorrection, CORRECTION_FIELDS, NOTE_MAX, RECORD_KINDS } from "@/lib/orbit/record/rules";
import { keepCorrection, readOwnCorrections, undoCorrection } from "@/lib/orbit/record/store";

type Result = { ok: true; id: string } | { ok: false; error: string };
type Done = { ok: true } | { ok: false; error: string };

const INVALID = "This link is not valid any more. Nothing was saved.";
const NOT_SAVED = "Your change could not be saved. Please try again.";
const NOT_YET = "Changes cannot be saved just now. Nothing was saved.";

const pagesKey = z.union([z.literal(OWN_ACCOUNT), z.string().regex(TOKEN_SHAPE)]);
const saveInput = z.object({
  token: pagesKey,
  kind: z.enum(RECORD_KINDS),
  key: z.string().trim().min(1).max(200).nullable(),
  field: z.enum(CORRECTION_FIELDS),
  value: z.string().max(Math.max(ADD_MAX, 400)).nullable(),
  note: z.string().max(NOTE_MAX).nullable(),
});
const undoInput = z.object({ token: pagesKey, id: z.string().uuid() });

const save = orbitAction(async (input: z.input<typeof saveInput>): Promise<Result> => {
  if (!recordOn()) return { ok: false, error: NOT_YET };
  const parsed = saveInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That could not be read. Nothing was saved." };
  const v = parsed.data;
  const opened = await openPages(v.token);
  if (!opened) return { ok: false, error: INVALID };
  const { admin, link } = opened;

  const [atlas, have] = await Promise.all([readAtlasRecord(admin, link.investigatorId), readOwnCorrections(admin, link.investigatorId)]);
  if (atlas.state !== "ready") return { ok: false, error: "Your record could not be read just now. Nothing was saved." };
  if (!have) return { ok: false, error: NOT_YET };

  const checked = checkCorrection({ kind: v.kind, key: v.key, field: v.field, value: v.value, note: v.note }, { source: atlas.record, have, now: `${isoToday()}T12:00:00.000Z` });
  if (!checked.ok) return { ok: false, error: checked.error };

  const kept = await keepCorrection(admin, { investigatorId: link.investigatorId, teamId: link.teamId, row: checked.row, replaces: checked.replaces });
  if (!kept.ok) return { ok: false, error: kept.why === "not_set_up" ? NOT_YET : NOT_SAVED };
  // The office's profile of this person shows the change, marked, the next time it is opened.
  revalidatePath(`/orbit/people/${link.investigatorId}`);
  return { ok: true, id: kept.id };
});

const undo = orbitAction(async (input: z.input<typeof undoInput>): Promise<Done> => {
  if (!recordOn()) return { ok: false, error: NOT_YET };
  const parsed = undoInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That could not be read. Nothing was changed." };
  const opened = await openPages(parsed.data.token);
  if (!opened) return { ok: false, error: INVALID.replace("saved", "changed") };
  const done = await undoCorrection(opened.admin, { investigatorId: opened.link.investigatorId, id: parsed.data.id });
  if (!done) return { ok: false, error: "That change could not be undone. It may have been undone already." };
  revalidatePath(`/orbit/people/${opened.link.investigatorId}`);
  return { ok: true };
});

export async function saveCorrectionAction(input: z.input<typeof saveInput>): Promise<Result | FixturesResult> {
  return save(input);
}

export async function undoCorrectionAction(input: z.input<typeof undoInput>): Promise<Done | FixturesResult> {
  return undo(input);
}
