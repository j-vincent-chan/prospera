"use server";

/**
 * What a person's page writes (spec section 7).
 *
 * Two kinds of note, kept in two places (plan, PR 6):
 *
 *   - a note about a call on one notice goes where Outreach already keeps
 *     it: `logMatchCallAction`, the Outreach board's own "Log a call". It
 *     shows in the person's history here and on the board there;
 *   - a note about the person in general goes to `investigator_notes`, the
 *     one table this step adds. It is one team's own, and members of that
 *     team are the only people who can read it.
 *
 * Nothing here sends a message, and nothing here is shown to an
 * investigator.
 *
 * A note can be removed by the person who wrote it. Removing keeps the row
 * and stamps it, so Undo can bring it back, and Undo brings back only a note
 * that the same person removed.
 *
 * Every action is wrapped with `orbitAction` (fixtures mode answers and
 * stops, before any session is read) and passes `requireOrbit`.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logMatchCallAction } from "@/app/actions/outreach-match-actions";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { requireOrbit } from "@/lib/orbit/require-orbit";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const TABLE = "investigator_notes";
const NOT_APPLIED = "Notes need a database change that has not been applied yet (investigator_notes). Nothing was saved.";
const MISSING = /could not find the table|schema cache|relation .* does not exist/i;
const NOT_YOURS = "Only the person who wrote a note can remove it.";

const uuid = z.string().uuid();
const body = z.string().trim().min(1).max(2000);
const addInput = z.object({ investigatorId: uuid, body });
const noteInput = z.object({ noteId: uuid });
const callInput = z.object({ investigatorId: uuid, recipientId: uuid, note: z.string().trim().min(1).max(1000) });

const fail = (message: string): { ok: false; error: string } => ({ ok: false, error: MISSING.test(message) ? NOT_APPLIED : message });

function revalidate(investigatorId: string) {
  revalidatePath(`/orbit/people/${investigatorId}`);
}

const add = orbitAction(async (input: z.input<typeof addInput>): Promise<Result<{ noteId: string }>> => {
  const parsed = addInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Write a line first. A note can be up to 2,000 characters." };
  const v = parsed.data;
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { admin, actor } = guard;

  const who = await admin.from("investigators").select("id").eq("id", v.investigatorId).is("archived_at", null).maybeSingle();
  if (who.error) return { ok: false, error: who.error.message };
  if (!who.data) return { ok: false, error: "That person is not in the directory." };

  const { data, error } = await admin.from(TABLE).insert({ team_id: actor.teamId, investigator_id: v.investigatorId, body: v.body, author_id: actor.userId }).select("id").maybeSingle();
  if (error) return fail(error.message);
  const noteId = (data as { id?: string } | null)?.id;
  if (!noteId) return { ok: false, error: "The note was not saved." };
  revalidate(v.investigatorId);
  return { ok: true, noteId };
});

type NoteRow = { id: string; investigator_id: string; author_id: string | null; deleted_at: string | null };

/** The team's own note, whoever asks. A note of another team is not found. */
async function ownNote(guard: Extract<Awaited<ReturnType<typeof requireOrbit>>, { ok: true }>, noteId: string): Promise<{ row: NoteRow | null; error: string | null }> {
  const { data, error } = await guard.admin.from(TABLE).select("id, investigator_id, author_id, deleted_at").eq("id", noteId).eq("team_id", guard.actor.teamId).maybeSingle();
  return { row: (data as NoteRow | null) ?? null, error: error?.message ?? null };
}

const remove = orbitAction(async (input: z.input<typeof noteInput>): Promise<Result> => {
  const parsed = noteInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const found = await ownNote(guard, parsed.data.noteId);
  if (found.error) return fail(found.error);
  if (!found.row || found.row.deleted_at) return { ok: false, error: "That note is no longer there." };
  if (found.row.author_id !== guard.actor.userId) return { ok: false, error: NOT_YOURS };
  const { error } = await guard.admin.from(TABLE).update({ deleted_at: new Date().toISOString() }).eq("id", found.row.id).eq("team_id", guard.actor.teamId);
  if (error) return fail(error.message);
  revalidate(found.row.investigator_id);
  return { ok: true };
});

const restore = orbitAction(async (input: z.input<typeof noteInput>): Promise<Result> => {
  const parsed = noteInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const found = await ownNote(guard, parsed.data.noteId);
  if (found.error) return fail(found.error);
  if (!found.row) return { ok: false, error: "That note is no longer there." };
  if (found.row.author_id !== guard.actor.userId) return { ok: false, error: NOT_YOURS };
  if (!found.row.deleted_at) return { ok: true };
  const { error } = await guard.admin.from(TABLE).update({ deleted_at: null }).eq("id", found.row.id).eq("team_id", guard.actor.teamId);
  if (error) return fail(error.message);
  revalidate(found.row.investigator_id);
  return { ok: true };
});

const logCall = orbitAction(async (input: z.input<typeof callInput>): Promise<Result> => {
  const parsed = callInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Write a line about the call." };
  const v = parsed.data;
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  // The match must be this person's, on this team's board. The classic action checks the team again.
  const { data, error } = await guard.admin.from("outreach_recipients").select("id, investigator_id, outreach_items!inner(team_id)").eq("id", v.recipientId).eq("outreach_items.team_id", guard.actor.teamId).is("removed_at", null).maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data || (data as { investigator_id?: string | null }).investigator_id !== v.investigatorId) return { ok: false, error: "That match is not on your team's board." };
  const res = await logMatchCallAction({ recipientId: v.recipientId, note: v.note });
  if (!res.ok) return res;
  revalidate(v.investigatorId);
  return { ok: true };
});

/** A note about a person, for this office only. Answers with the note's id, so Undo can remove it. */
export async function addPersonNoteAction(input: z.input<typeof addInput>): Promise<Result<{ noteId: string }> | FixturesResult> {
  return add(input);
}

/** Remove a note the viewer wrote. The row is kept, so the removal can be undone. */
export async function removePersonNoteAction(input: z.input<typeof noteInput>): Promise<Result | FixturesResult> {
  return remove(input);
}

/** Bring back a note the viewer removed. */
export async function restorePersonNoteAction(input: z.input<typeof noteInput>): Promise<Result | FixturesResult> {
  return restore(input);
}

/** A note about a call on one notice. It is kept in Outreach, where the board's own "Log a call" keeps it. */
export async function logPersonCallAction(input: z.input<typeof callInput>): Promise<Result | FixturesResult> {
  return logCall(input);
}
