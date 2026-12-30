/**
 * The corrections an investigator has made to their own record (profile
 * redesign, step 7). Server only, with the service-role client: the table
 * has no policy.
 *
 * This is the only file that names the table, and a test keeps it so. What
 * holds here:
 *   - Every read and write of a person's corrections is filtered by the
 *     investigator the caller resolved from a link or an account. No
 *     function here takes a person from a request.
 *   - An office reads only the corrections made under its own link or
 *     account (`team_id`), and only the ones still in force.
 *   - Nothing here logs a value, a note or a record's title.
 *   - Matching never calls this file.
 */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AtlasAnswer, Correction, CorrectionField, RecordKind } from "@/lib/orbit/record/rules";

const TABLE = "record_corrections";
export const RECORD_NOT_SET_UP = "Corrections cannot be kept on this database yet. The migration 20270111100000_record_corrections.sql needs applying.";

const MISSING = /record_corrections|schema cache|does not exist|PGRST205|42P01/i;
const COLUMNS = "id, record_kind, record_key, record_label, field, old_value, new_value, note, created_at, undone_at, replaced_by, sent_at, atlas_status, atlas_reason, atlas_decided_at";
/** A person's page lists at most this many of their changes, newest first. */
export const MOST_LISTED = 500;

type Row = {
  id: string;
  record_kind: RecordKind;
  record_key: string | null;
  record_label: string;
  field: CorrectionField;
  old_value: string | null;
  new_value: string | null;
  note: string | null;
  created_at: string;
  undone_at: string | null;
  replaced_by: string | null;
  sent_at: string | null;
  atlas_status: AtlasAnswer["status"] | null;
  atlas_reason: string | null;
  atlas_decided_at: string | null;
};

const fromRow = (r: Row): Correction => ({
  id: r.id,
  kind: r.record_kind,
  key: r.record_key,
  label: r.record_label,
  field: r.field,
  oldValue: r.old_value,
  newValue: r.new_value,
  note: r.note,
  createdAt: r.created_at,
  undoneAt: r.undone_at,
  replaced: r.replaced_by != null,
  sentAt: r.sent_at,
  atlas: r.atlas_status ? { status: r.atlas_status, reason: r.atlas_reason, decidedAt: r.atlas_decided_at } : null,
});

/** Every change one person has made, newest first. Null where the table is not there yet, or could not be read. */
export async function readOwnCorrections(admin: SupabaseClient, investigatorId: string): Promise<Correction[] | null> {
  const { data, error } = await admin.from(TABLE).select(COLUMNS).eq("investigator_id", investigatorId).order("created_at", { ascending: false }).limit(MOST_LISTED);
  if (error) return null;
  return ((data ?? []) as Row[]).map(fromRow);
}

/**
 * For an office's profile of a person: the corrections that person made
 * under this office's link or account, and that have not been undone. Empty
 * where there is none, the table is not there, or it could not be read: the
 * profile then shows the source's record, which is never wrong to show.
 */
export async function readTeamCorrections(admin: SupabaseClient, teamId: string, investigatorId: string): Promise<Correction[]> {
  const { data, error } = await admin.from(TABLE).select(COLUMNS).eq("team_id", teamId).eq("investigator_id", investigatorId).is("undone_at", null).order("created_at", { ascending: false }).limit(MOST_LISTED);
  if (error) return [];
  return ((data ?? []) as Row[]).map(fromRow);
}

/** Everyone who has corrected an award under this office's link, by id alone. Empty where it could not be read, as above. */
export async function readPeopleWithAwardCorrections(admin: SupabaseClient, teamId: string): Promise<string[]> {
  const { data, error } = await admin.from(TABLE).select("investigator_id").eq("team_id", teamId).eq("record_kind", "grant").is("undone_at", null).order("created_at", { ascending: false }).limit(MOST_LISTED);
  if (error) return [];
  return Array.from(new Set(((data ?? []) as Array<{ investigator_id: string }>).map((r) => r.investigator_id)));
}

export type KeepResult = { ok: true; id: string } | { ok: false; why: "not_set_up" | "failed" };

/**
 * Keeps one correction. Earlier corrections of the same field of the same
 * record (`replaces`) stop being in force first, so that one answer stands
 * for each field, and are then pointed at the one that took their place.
 */
export async function keepCorrection(
  admin: SupabaseClient,
  input: { investigatorId: string; teamId: string; row: { kind: RecordKind; key: string | null; label: string; field: CorrectionField; oldValue: string | null; newValue: string | null; note: string | null }; replaces: readonly string[]; now?: Date },
): Promise<KeepResult> {
  const at = (input.now ?? new Date()).toISOString();
  if (input.replaces.length) {
    const { error } = await admin.from(TABLE).update({ undone_at: at }).in("id", input.replaces as string[]).eq("investigator_id", input.investigatorId).is("undone_at", null);
    if (error) return { ok: false, why: MISSING.test(error.message) ? "not_set_up" : "failed" };
  }
  const { data, error } = await admin
    .from(TABLE)
    .insert({ id: randomUUID(), investigator_id: input.investigatorId, team_id: input.teamId, record_kind: input.row.kind, record_key: input.row.key, record_label: input.row.label, field: input.row.field, old_value: input.row.oldValue, new_value: input.row.newValue, note: input.row.note, created_at: at })
    .select("id")
    .single();
  if (error || !data) {
    // The earlier answer is put back in force, so a failed save leaves the record as it was.
    if (input.replaces.length) await admin.from(TABLE).update({ undone_at: null }).in("id", input.replaces as string[]).eq("investigator_id", input.investigatorId).eq("undone_at", at);
    return { ok: false, why: error && MISSING.test(error.message) ? "not_set_up" : "failed" };
  }
  const id = (data as { id: string }).id;
  if (input.replaces.length) await admin.from(TABLE).update({ replaced_by: id }).in("id", input.replaces as string[]).eq("investigator_id", input.investigatorId);
  return { ok: true, id };
}

/** Undoes one of the person's own corrections. Only their own row can be named, and one that is already undone is left as it is. */
export async function undoCorrection(admin: SupabaseClient, input: { investigatorId: string; id: string; now?: Date }): Promise<boolean> {
  const { data, error } = await admin.from(TABLE).update({ undone_at: (input.now ?? new Date()).toISOString() }).eq("id", input.id).eq("investigator_id", input.investigatorId).is("undone_at", null).select("id");
  return !error && (data ?? []).length === 1;
}

// ---------------------------------------------------------------------------
// The outbox to Atlas (`atlas-send.ts`)
// ---------------------------------------------------------------------------

export type Outgoing = { id: string; investigatorId: string; kind: RecordKind; key: string | null; field: CorrectionField; oldValue: string | null; newValue: string | null; note: string | null; createdAt: string; undoneAt: string | null; attempts: number; /** True when the correction was sent and has since been undone: Atlas is told it is withdrawn. */ withdraw: boolean };

type OutRow = Row & { investigator_id: string; send_attempts: number; undo_sent_at: string | null; send_after: string | null };

/** What is waiting to go to Atlas: corrections not yet sent, and undone ones Atlas was already sent. Oldest first. */
export async function readOutbox(admin: SupabaseClient, input: { now: Date; limit: number }): Promise<Outgoing[] | null> {
  const columns = `${COLUMNS}, investigator_id, send_attempts, undo_sent_at, send_after`;
  const [fresh, undone] = await Promise.all([
    admin.from(TABLE).select(columns).is("sent_at", null).is("undone_at", null).order("created_at", { ascending: true }).limit(input.limit),
    admin.from(TABLE).select(columns).not("sent_at", "is", null).not("undone_at", "is", null).is("undo_sent_at", null).order("created_at", { ascending: true }).limit(input.limit),
  ]);
  if (fresh.error || undone.error) return null;
  const due = (r: OutRow) => !r.send_after || new Date(r.send_after).getTime() <= input.now.getTime();
  const out = (r: OutRow, withdraw: boolean): Outgoing => ({ id: r.id, investigatorId: r.investigator_id, kind: r.record_kind, key: r.record_key, field: r.field, oldValue: r.old_value, newValue: r.new_value, note: r.note, createdAt: r.created_at, undoneAt: r.undone_at, attempts: r.send_attempts ?? 0, withdraw });
  return [...((fresh.data ?? []) as unknown as OutRow[]).filter(due).map((r) => out(r, false)), ...((undone.data ?? []) as unknown as OutRow[]).filter(due).map((r) => out(r, true))].slice(0, input.limit);
}

/** Notes that one was delivered. */
export async function markSent(admin: SupabaseClient, input: { id: string; withdraw: boolean; now: Date }): Promise<void> {
  const at = input.now.toISOString();
  await admin.from(TABLE).update(input.withdraw ? { undo_sent_at: at, send_error: null, send_after: null } : { sent_at: at, send_error: null, send_after: null }).eq("id", input.id);
}

/** Notes that one could not be delivered, and when to try again. The row stays in the outbox. */
export async function markNotSent(admin: SupabaseClient, input: { id: string; attempts: number; why: string; after: Date }): Promise<void> {
  await admin.from(TABLE).update({ send_attempts: input.attempts, send_error: input.why.slice(0, 300), send_after: input.after.toISOString() }).eq("id", input.id);
}

/** Writes down what Atlas decided about one correction. A correction Prospera does not hold is left alone. */
export async function keepAtlasAnswer(admin: SupabaseClient, input: { id: string; answer: AtlasAnswer }): Promise<void> {
  await admin.from(TABLE).update({ atlas_status: input.answer.status, atlas_reason: input.answer.reason?.slice(0, 600) ?? null, atlas_decided_at: input.answer.decidedAt }).eq("id", input.id).not("sent_at", "is", null);
}

/** Which corrections have been sent and not yet answered, for reading Atlas's answers back. */
export async function readAwaitingAnswer(admin: SupabaseClient, limit: number): Promise<string[]> {
  const { data, error } = await admin.from(TABLE).select("id, atlas_status").not("sent_at", "is", null).order("sent_at", { ascending: true }).limit(limit);
  return error ? [] : ((data ?? []) as Array<{ id: string; atlas_status: string | null }>).filter((r) => r.atlas_status == null || r.atlas_status === "asked").map((r) => r.id);
}
