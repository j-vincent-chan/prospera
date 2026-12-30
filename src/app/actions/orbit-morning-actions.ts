"use server";

/**
 * What one person keeps for themselves about a notice in the morning brief:
 * a note, a reminder, the things they mean to do, and private questions
 * about people in range (`orbit_morning_records`, `orbit_morning_actions`).
 *
 * All of it is private. Nothing here sends a message, tells a teammate, or
 * changes the team's campus reply, which has its own actions
 * (`orbit-campus-actions.ts`).
 *
 * Every action is wrapped with `orbitAction` (fixtures mode answers and
 * stops) and passes `requireOrbit`. Every read and write names the team and
 * the signed-in person.
 *
 * Undo puts back what was there, with the time it was there from, so a
 * change taken back does not count as this morning's work. It refuses when
 * the record has changed since, which another tab can do.
 */
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { isoToday, type RoutingRule } from "@/lib/funding-opportunities/receipt-cycles";
import { overlayForOpportunity } from "@/lib/institution/curated";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { morningLimits, type MorningLimits } from "@/lib/orbit/morning/limits";
import { reminderError } from "@/lib/orbit/morning/words";
import { CATALOG_COLUMNS, CATALOG_SOURCE, toCatalogNotice, type CatalogRow } from "@/lib/orbit/opportunities/catalog";
import { isCheckState, isIsoDay, type CampusCheck, type PublishedOverlay } from "@/lib/orbit/opportunity/campus";
import { TODAY_PATHS } from "@/lib/orbit/paths";
import { requireOrbit } from "@/lib/orbit/require-orbit";

type Fail = { ok: false; error: string };
type Result<T = object> = ({ ok: true } & T) | Fail;
type Guard = Extract<Awaited<ReturnType<typeof requireOrbit>>, { ok: true }>;

const RECORDS = "orbit_morning_records";
const ACTIONS = "orbit_morning_actions";
const RECORD_COLUMNS = "opportunity_id, note, note_at, remind_on, remind_set_on, updated_at";
const ACTION_COLUMNS = "id, opportunity_id, label, done_at, investigator_id, question, question_internal_due, updated_at, removed_at";

const MISSING = /could not find the table|schema cache|relation .* does not exist/i;
const NOT_APPLIED = "This needs a database change that has not been applied yet (orbit_morning_records). Nothing was saved.";
const CHANGED = "This has changed since. Nothing was undone.";
const GONE = "This action is no longer on your list. Reload the page to see what is.";
const ONE_QUESTION = "You already have a question for this person on this notice. Reload the page to see it.";
const NOT_FOUND = "Opportunity not found.";

/** One reminder covers this many notices at most. */
const MAX_NOTICES = 25;

const fail = (error: { message: string; code?: string }): Fail => ({ ok: false, error: MISSING.test(error.message) ? NOT_APPLIED : error.code === "23505" ? ONE_QUESTION : error.message });
const INVALID: Fail = { ok: false, error: "Invalid request." };
/** Two timestamps name the same moment, however each was written out. */
const sameMoment = (a: string | null, b: string | null): boolean => (a == null || b == null ? a === b : new Date(a).getTime() === new Date(b).getTime());

const uuid = z.string().uuid();
const moment = z.string().max(64).refine((v) => Number.isFinite(Date.parse(v)));
const day = z.string().refine(isIsoDay);
const noteText = z.string().trim().max(2000);
const label = z.string().trim().min(1).max(300);

function revalidate() {
  for (const path of TODAY_PATHS) revalidatePath(path);
}

// ---------------------------------------------------------------------------
// The note and the reminder
// ---------------------------------------------------------------------------

/** What a person's record held, so Undo can put it back. Null means there was none. */
export type MorningRecordSnapshot = { note: string | null; noteAt: string | null; remindOn: string | null; remindSetOn: string | null; updatedAt: string } | null;
export type MorningRecordChange = { opportunityId: string; stamp: string | null; previous: MorningRecordSnapshot };

type RecordRow = { opportunity_id: string; note: string | null; note_at: string | null; remind_on: string | null; remind_set_on: string | null; updated_at: string };

const recordSnapshotOf = (r: RecordRow | undefined): MorningRecordSnapshot => (r ? { note: r.note, noteAt: r.note_at, remindOn: r.remind_on?.slice(0, 10) ?? null, remindSetOn: r.remind_set_on?.slice(0, 10) ?? null, updatedAt: r.updated_at } : null);

async function recordsNow({ admin, actor }: Guard, ids: string[]): Promise<{ rows: Map<string, RecordRow> } | { error: Fail }> {
  const { data, error } = await admin.from(RECORDS).select(RECORD_COLUMNS).eq("team_id", actor.teamId).eq("user_id", actor.userId).in("opportunity_id", ids);
  if (error) return { error: fail(error) };
  return { rows: new Map(((data ?? []) as RecordRow[]).map((r) => [r.opportunity_id, r])) };
}

/** Writes whole rows in one statement, so either all are saved or none is. */
async function putRecords({ admin, actor }: Guard, rows: RecordRow[]): Promise<Fail | null> {
  const { error } = await admin.from(RECORDS).upsert(
    rows.map((r) => ({ team_id: actor.teamId, user_id: actor.userId, ...r })),
    { onConflict: "team_id,user_id,opportunity_id" },
  );
  return error ? fail(error) : null;
}

async function dropRecords({ admin, actor }: Guard, ids: string[]): Promise<Fail | null> {
  const { error } = await admin.from(RECORDS).delete().eq("team_id", actor.teamId).eq("user_id", actor.userId).in("opportunity_id", ids);
  return error ? fail(error) : null;
}

/** The team's rule for OSR routing, as the page counts it. */
async function routingOf(admin: SupabaseClient, teamId: string): Promise<RoutingRule | null> {
  const { data } = await admin.from("teams").select("routing_days, routing_day_type, routing_holiday_calendar").eq("id", teamId).maybeSingle();
  const r = data as { routing_days: number; routing_day_type: RoutingRule["dayType"]; routing_holiday_calendar: RoutingRule["holidayCalendar"] } | null;
  return r ? { days: r.routing_days, dayType: r.routing_day_type, holidayCalendar: r.routing_holiday_calendar } : null;
}

type Target = { id: string; title: string; closed: boolean; limits: MorningLimits };

/** Each notice with its own dates, read afresh: a reminder is held to what is on file now, not to what the page was drawn from. */
async function targetsOf({ admin, actor }: Guard, ids: string[], today: string): Promise<{ targets: Target[] } | { error: Fail }> {
  const [found, checked, routing, overlays] = await Promise.all([
    admin.from(CATALOG_SOURCE).select(CATALOG_COLUMNS).in("id", ids),
    admin.from("limited_submission_checks").select("opportunity_id, state, reported_due, note, updated_by, updated_at").eq("team_id", actor.teamId).in("opportunity_id", ids),
    routingOf(admin, actor.teamId),
    Promise.all(ids.map((id) => overlayForOpportunity(admin, id, { today, viewerId: null, viewerIsCurator: false }).catch(() => null))),
  ]);
  if (found.error) return { error: { ok: false, error: found.error.message } };
  if (checked.error && !MISSING.test(checked.error.message)) return { error: { ok: false, error: checked.error.message } };

  const rows = new Map(((found.data ?? []) as unknown as CatalogRow[]).map((r) => [r.id, r]));
  type CheckRow = { opportunity_id: string; state: string; reported_due: string | null; note: string | null; updated_by: string | null; updated_at: string };
  const checks = new Map(((checked.data ?? []) as CheckRow[]).map((r) => [r.opportunity_id, r]));
  const targets: Target[] = [];
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!;
    const row = rows.get(id);
    if (!row) return { error: { ok: false, error: NOT_FOUND } };
    const notice = toCatalogNotice(row, today);
    const c = checks.get(id);
    const check: CampusCheck | null = c && isCheckState(c.state) ? { state: c.state, reportedDue: c.reported_due?.slice(0, 10) ?? null, note: c.note, updatedBy: c.updated_by, updatedByName: null, updatedAt: c.updated_at } : null;
    const o = overlays[i];
    const overlay: PublishedOverlay | null = o && o.status !== "draft" ? { internalDue: o.internalIso, cap: o.overlay.cap ?? null, listUrl: null } : null;
    targets.push({ id, title: notice.title, closed: notice.bucket === "closed", limits: morningLimits({ notice, overlay, check, finding: null }, { routing, today, calendar: routing?.holidayCalendar ?? "ucsf", viewerId: actor.userId }) });
  }
  return { targets };
}

/** Why these notices cannot come back on this day, or null when they can. */
function refusal(targets: Target[], value: string, today: string): string | null {
  const out = targets.find((t) => t.limits.gone || t.closed);
  if (out) return `${out.title} ${out.closed ? "no longer takes applications" : "has left Today"}, so it cannot have a reminder.`;
  return reminderError(value, targets.map((t) => ({ title: t.title, cutoff: t.limits.cutoff })), today);
}

const saveInput = z
  .object({ opportunityId: uuid, /** Left out: unchanged. Empty: removed. */ note: noteText.nullable().optional(), /** Left out: unchanged. Null: cleared. */ remindOn: z.string().trim().max(20).nullable().optional() })
  .refine((v) => v.note !== undefined || v.remindOn !== undefined);

const save = orbitAction(async (input: z.input<typeof saveInput>): Promise<Result<{ change: MorningRecordChange }>> => {
  const parsed = saveInput.safeParse(input);
  if (!parsed.success) return INVALID;
  const v = parsed.data;
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const today = isoToday();

  const before = await recordsNow(guard, [v.opportunityId]);
  if ("error" in before) return before.error;
  const old = before.rows.get(v.opportunityId);
  const previous = recordSnapshotOf(old);

  const note = v.note === undefined ? (previous?.note ?? null) : v.note || null;
  const remindOn = v.remindOn === undefined ? (previous?.remindOn ?? null) : v.remindOn || null;
  const newNote = note !== (previous?.note ?? null);
  const newDay = remindOn !== (previous?.remindOn ?? null);
  // Nothing changed, so nothing is written and the record keeps its own time.
  if (!newNote && !newDay) return { ok: true, change: { opportunityId: v.opportunityId, stamp: previous?.updatedAt ?? null, previous } };

  // A reminder that is already due may stay as it is. Only a new day is checked.
  if (!old || (newDay && remindOn)) {
    const read = await targetsOf(guard, [v.opportunityId], today);
    if ("error" in read) return read.error;
    const problem = newDay && remindOn ? refusal(read.targets, remindOn, today) : null;
    if (problem) return { ok: false, error: problem };
  }

  if (!note && !remindOn) {
    const failed = await dropRecords(guard, [v.opportunityId]);
    if (failed) return failed;
    revalidate();
    return { ok: true, change: { opportunityId: v.opportunityId, stamp: null, previous } };
  }
  const now = new Date().toISOString();
  const failed = await putRecords(guard, [{ opportunity_id: v.opportunityId, note, note_at: note ? (newNote ? now : (previous?.noteAt ?? null)) : null, remind_on: remindOn, remind_set_on: remindOn ? (newDay ? today : (previous?.remindSetOn ?? null)) : null, updated_at: now }]);
  if (failed) return failed;
  revalidate();
  return { ok: true, change: { opportunityId: v.opportunityId, stamp: now, previous } };
});

const remindInput = z.object({ opportunityIds: z.array(uuid).min(1).max(MAX_NOTICES), remindOn: z.string().trim().max(20) });

const remind = orbitAction(async (input: z.input<typeof remindInput>): Promise<Result<{ changes: MorningRecordChange[] }>> => {
  const parsed = remindInput.safeParse(input);
  if (!parsed.success) return INVALID;
  const ids = Array.from(new Set(parsed.data.opportunityIds));
  const { remindOn } = parsed.data;
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const today = isoToday();

  const read = await targetsOf(guard, ids, today);
  if ("error" in read) return read.error;
  const problem = refusal(read.targets, remindOn, today);
  if (problem) return { ok: false, error: problem };

  const before = await recordsNow(guard, ids);
  if ("error" in before) return before.error;
  const now = new Date().toISOString();
  // Each notice keeps its own note.
  const failed = await putRecords(guard, ids.map((id) => ({ opportunity_id: id, note: before.rows.get(id)?.note ?? null, note_at: before.rows.get(id)?.note_at ?? null, remind_on: remindOn, remind_set_on: today, updated_at: now })));
  if (failed) return failed;
  revalidate();
  return { ok: true, changes: ids.map((id) => ({ opportunityId: id, stamp: now, previous: recordSnapshotOf(before.rows.get(id)) })) };
});

const recordSnapshot = z
  .object({ note: noteText.min(1).nullable(), noteAt: moment.nullable(), remindOn: day.nullable(), remindSetOn: day.nullable(), updatedAt: moment })
  .refine((s) => (s.remindOn && s.remindSetOn ? s.remindOn > s.remindSetOn : !s.remindOn && !s.remindSetOn))
  .nullable();
const undoRecordsInput = z.object({ changes: z.array(z.object({ opportunityId: uuid, stamp: moment.nullable(), previous: recordSnapshot })).min(1).max(MAX_NOTICES) });

const undoRecords = orbitAction(async (input: z.input<typeof undoRecordsInput>): Promise<Result> => {
  const parsed = undoRecordsInput.safeParse(input);
  if (!parsed.success) return INVALID;
  const { changes } = parsed.data;
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const now = await recordsNow(guard, changes.map((c) => c.opportunityId));
  if ("error" in now) return now.error;
  // One change was made to all of them, so it is taken back from all of them or from none.
  if (changes.some((c) => !sameMoment(now.rows.get(c.opportunityId)?.updated_at ?? null, c.stamp))) return { ok: false, error: CHANGED };

  const back = changes.flatMap((c) => (c.previous ? [{ opportunity_id: c.opportunityId, note: c.previous.note, note_at: c.previous.noteAt, remind_on: c.previous.remindOn, remind_set_on: c.previous.remindSetOn, updated_at: c.previous.updatedAt }] : []));
  const none = changes.filter((c) => !c.previous).map((c) => c.opportunityId);
  const failed = (back.length ? await putRecords(guard, back) : null) ?? (none.length ? await dropRecords(guard, none) : null);
  if (failed) return failed;
  revalidate();
  return { ok: true };
});

// ---------------------------------------------------------------------------
// Actions and private questions
// ---------------------------------------------------------------------------

/** What an action held, so Undo can put it back. Null means it was not on the list. */
export type MorningActionSnapshot = { label: string; doneAt: string | null; question: string | null; internalDue: string | null; updatedAt: string } | null;
export type MorningActionChange = { id: string; stamp: string; previous: MorningActionSnapshot };

type ActionRow = { id: string; opportunity_id: string; label: string; done_at: string | null; investigator_id: string | null; question: string | null; question_internal_due: string | null; updated_at: string; removed_at: string | null };

const actionSnapshotOf = (r: ActionRow): MorningActionSnapshot => (r.removed_at ? null : { label: r.label, doneAt: r.done_at, question: r.question, internalDue: r.question_internal_due?.slice(0, 10) ?? null, updatedAt: r.updated_at });

async function actionNow({ admin, actor }: Guard, id: string): Promise<{ row: ActionRow | null } | { error: Fail }> {
  const { data, error } = await admin.from(ACTIONS).select(ACTION_COLUMNS).eq("id", id).eq("team_id", actor.teamId).eq("user_id", actor.userId).maybeSingle();
  return error ? { error: fail(error) } : { row: (data as ActionRow | null) ?? null };
}

async function patchAction({ admin, actor }: Guard, id: string, patch: Partial<ActionRow>): Promise<Fail | null> {
  const { error } = await admin.from(ACTIONS).update(patch).eq("id", id).eq("team_id", actor.teamId).eq("user_id", actor.userId);
  return error ? fail(error) : null;
}

async function insertAction({ admin, actor }: Guard, row: Partial<ActionRow>, now: string): Promise<Result<{ change: MorningActionChange }>> {
  const { data, error } = await admin.from(ACTIONS).insert({ team_id: actor.teamId, user_id: actor.userId, ...row, created_at: now, updated_at: now }).select("id").maybeSingle();
  if (error) return fail(error);
  const id = (data as { id?: string } | null)?.id;
  if (!id) return { ok: false, error: "The action could not be saved." };
  revalidate();
  return { ok: true, change: { id, stamp: now, previous: null } };
}

const addInput = z.object({ opportunityId: uuid, label });

const add = orbitAction(async (input: z.input<typeof addInput>): Promise<Result<{ change: MorningActionChange }>> => {
  const parsed = addInput.safeParse(input);
  if (!parsed.success) return INVALID;
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const found = await guard.admin.from(CATALOG_SOURCE).select("id").eq("id", parsed.data.opportunityId).maybeSingle();
  if (found.error) return { ok: false, error: found.error.message };
  if (!found.data) return { ok: false, error: NOT_FOUND };
  return insertAction(guard, { opportunity_id: parsed.data.opportunityId, label: parsed.data.label }, new Date().toISOString());
});

const changeInput = z.discriminatedUnion("do", [
  z.object({ do: z.literal("edit"), id: uuid, label }),
  z.object({ do: z.literal("check"), id: uuid }),
  z.object({ do: z.literal("reopen"), id: uuid }),
  z.object({ do: z.literal("remove"), id: uuid }),
]);

const change = orbitAction(async (input: z.input<typeof changeInput>): Promise<Result<{ change: MorningActionChange }>> => {
  const parsed = changeInput.safeParse(input);
  if (!parsed.success) return INVALID;
  const v = parsed.data;
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const read = await actionNow(guard, v.id);
  if ("error" in read) return read.error;
  const row = read.row;
  if (!row || row.removed_at) return { ok: false, error: GONE };
  const previous = actionSnapshotOf(row);
  const same = v.do === "edit" ? row.label === v.label : v.do === "check" ? row.done_at != null : v.do === "reopen" ? row.done_at == null : false;
  if (same) return { ok: true, change: { id: v.id, stamp: row.updated_at, previous } };
  const now = new Date().toISOString();
  const patch: Partial<ActionRow> = v.do === "edit" ? { label: v.label } : v.do === "check" ? { done_at: now } : v.do === "reopen" ? { done_at: null } : { removed_at: now };
  const failed = await patchAction(guard, v.id, { ...patch, updated_at: now });
  if (failed) return failed;
  revalidate();
  return { ok: true, change: { id: v.id, stamp: now, previous } };
});

const questionInput = z.object({ opportunityId: uuid, investigatorId: uuid, question: z.string().trim().min(1).max(2000) });

const question = orbitAction(async (input: z.input<typeof questionInput>): Promise<Result<{ change: MorningActionChange }>> => {
  const parsed = questionInput.safeParse(input);
  if (!parsed.success) return INVALID;
  const v = parsed.data;
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { admin, actor } = guard;

  const [read, person, existing] = await Promise.all([
    targetsOf(guard, [v.opportunityId], isoToday()),
    admin.from("investigators").select("full_name").eq("id", v.investigatorId).is("archived_at", null).maybeSingle(),
    admin.from(ACTIONS).select(ACTION_COLUMNS).eq("team_id", actor.teamId).eq("user_id", actor.userId).eq("opportunity_id", v.opportunityId).eq("investigator_id", v.investigatorId).is("removed_at", null).maybeSingle(),
  ]);
  if ("error" in read) return read.error;
  if (person.error) return { ok: false, error: person.error.message };
  if (!person.data) return { ok: false, error: "This person is not in the directory." };
  if (existing.error) return fail(existing.error);
  // The page says so when the deadline changes after this.
  const internalDue = read.targets[0]!.limits.internal;
  const now = new Date().toISOString();
  const row = existing.data as ActionRow | null;
  if (!row) {
    const name = ((person.data as { full_name: string | null }).full_name ?? "").trim() || "this person";
    return insertAction(guard, { opportunity_id: v.opportunityId, label: `Question for ${name}`.slice(0, 300), investigator_id: v.investigatorId, question: v.question, question_internal_due: internalDue }, now);
  }
  // A question written again is open again.
  const failed = await patchAction(guard, row.id, { question: v.question, question_internal_due: internalDue, done_at: null, updated_at: now });
  if (failed) return failed;
  revalidate();
  return { ok: true, change: { id: row.id, stamp: now, previous: actionSnapshotOf(row) } };
});

const undoActionInput = z.object({
  id: uuid,
  stamp: moment,
  previous: z.object({ label, doneAt: moment.nullable(), question: z.string().trim().min(1).max(2000).nullable(), internalDue: day.nullable(), updatedAt: moment }).nullable(),
});

const undoOne = orbitAction(async (input: z.input<typeof undoActionInput>): Promise<Result> => {
  const parsed = undoActionInput.safeParse(input);
  if (!parsed.success) return INVALID;
  const { id, stamp, previous } = parsed.data;
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const read = await actionNow(guard, id);
  if ("error" in read) return read.error;
  if (!read.row || !sameMoment(read.row.updated_at, stamp)) return { ok: false, error: CHANGED };
  // A question stays a question, and an action stays one.
  if (previous && (previous.question == null) !== (read.row.investigator_id == null)) return INVALID;
  const now = new Date().toISOString();
  const failed = await patchAction(guard, id, previous ? { label: previous.label, done_at: previous.doneAt, question: previous.question, question_internal_due: previous.internalDue, removed_at: null, updated_at: previous.updatedAt } : { removed_at: now, updated_at: now });
  if (failed) return failed;
  revalidate();
  return { ok: true };
});

// ---------------------------------------------------------------------------

/** Save the person's own note, their reminder, or both, on one notice. What is left out stays as it is. */
export async function saveMorningRecordAction(input: z.input<typeof saveInput>): Promise<Result<{ change: MorningRecordChange }> | FixturesResult> {
  return save(input);
}

/** One reminder on several notices. Each is held to its own dates, and none is saved if any of them refuses. */
export async function remindMorningAction(input: z.input<typeof remindInput>): Promise<Result<{ changes: MorningRecordChange[] }> | FixturesResult> {
  return remind(input);
}

/** Undo one save of a note or reminder, on every notice it was made to. */
export async function undoMorningRecordAction(input: z.input<typeof undoRecordsInput>): Promise<Result | FixturesResult> {
  return undoRecords(input);
}

/** Add one of the person's own actions to a notice. */
export async function addMorningAction(input: z.input<typeof addInput>): Promise<Result<{ change: MorningActionChange }> | FixturesResult> {
  return add(input);
}

/** Edit, check, reopen or remove one of the person's own actions. */
export async function changeMorningAction(input: z.input<typeof changeInput>): Promise<Result<{ change: MorningActionChange }> | FixturesResult> {
  return change(input);
}

/** Save a private question about one person in range. There is one for each person and notice, and saving again replaces its words. It is never sent from here. */
export async function saveMorningQuestionAction(input: z.input<typeof questionInput>): Promise<Result<{ change: MorningActionChange }> | FixturesResult> {
  return question(input);
}

/** Undo one change to an action or a question. */
export async function undoMorningAction(input: z.input<typeof undoActionInput>): Promise<Result | FixturesResult> {
  return undoOne(input);
}
