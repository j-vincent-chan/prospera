"use server";

/**
 * The team's record of the campus limited-submission process for one notice
 * (spec §4, live map "New tables" and traps 3 and 4).
 *
 * UCSF's Limited Submission Program runs the selection and sets the internal
 * deadline. Prospera asks and records: nothing here proposes a date, sends an
 * email, or reads InfoReady. The record is the team's own
 * (`limited_submission_checks`), never an overlay: a strategist's date does
 * not become a published one, and a published overlay always wins over it.
 *
 * Undo puts back what was there before, and refuses if someone has changed
 * the record since.
 *
 * Every action is wrapped with `orbitAction` (fixtures mode answers and
 * stops) and passes `requireOrbit`. Each write names the team in its filter.
 */
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { overlayForOpportunity } from "@/lib/institution/curated";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { CATALOG_COLUMNS, CATALOG_SOURCE, toCatalogNotice, type CatalogRow } from "@/lib/orbit/opportunities/catalog";
import { CHECK_STATES, isIsoDay, reportedDueError, type CheckState } from "@/lib/orbit/opportunity/campus";
import { requireOrbit } from "@/lib/orbit/require-orbit";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/**
 * What a record held, so Undo can put it back. Null means there was no record.
 * `at` and `by` say when it was recorded and by whom, so a change taken back
 * does not leave the old reply looking as if it had been recorded just now. A
 * line kept before they were added has neither.
 */
export type CampusSnapshot = { state: CheckState; reportedDue: string | null; note: string | null; at?: string | null; by?: string | null } | null;

type Written = { previous: CampusSnapshot; stamp: string | null };

const NOT_APPLIED = "This needs a database change that has not been applied yet (limited_submission_checks). Nothing was saved.";
/** Without the table, or without the migration that lets it hold "open" and "selected". */
const MISSING = /could not find the table|schema cache|relation .* does not exist|limited_submission_checks_state_check/i;
const CHANGED = "Someone has changed this record since. Nothing was undone.";
const TABLE = "limited_submission_checks";
const COLUMNS = "state, reported_due, note, updated_by, updated_at";

const uuid = z.string().uuid();
const note = z.string().trim().max(500).nullable().optional();
const recordInput = z.object({ opportunityId: uuid, state: z.enum(CHECK_STATES), reportedDue: z.string().trim().nullable().optional(), note });
const snapshot = z.object({ state: z.enum(CHECK_STATES), reportedDue: z.string().nullable(), note: z.string().max(500).nullable(), at: z.string().max(64).refine((v) => Number.isFinite(Date.parse(v))).nullish(), by: uuid.nullish() }).nullable();
const undoInput = z.object({ opportunityId: uuid, stamp: z.string().min(1).max(64).nullable(), previous: snapshot });

type Row = { state: CheckState; reported_due: string | null; note: string | null; updated_by?: string | null; updated_at: string };

const fail = (message: string): { ok: false; error: string } => ({ ok: false, error: MISSING.test(message) ? NOT_APPLIED : message });
const snapshotOf = (r: Row | null): CampusSnapshot => (r ? { state: r.state, reportedDue: r.reported_due ? r.reported_due.slice(0, 10) : null, note: r.note, at: r.updated_at, by: r.updated_by ?? null } : null);
/** Two timestamps name the same moment, however each was written out. */
const sameMoment = (a: string | null, b: string | null): boolean => (a == null || b == null ? a === b : new Date(a).getTime() === new Date(b).getTime());

async function current(admin: SupabaseClient, teamId: string, opportunityId: string): Promise<{ row: Row | null; error: string | null }> {
  const { data, error } = await admin.from(TABLE).select(COLUMNS).eq("team_id", teamId).eq("opportunity_id", opportunityId).maybeSingle();
  return { row: (data as Row | null) ?? null, error: error?.message ?? null };
}

function revalidate(opportunityId: string) {
  revalidatePath(`/orbit/opportunities/${opportunityId}`);
  revalidatePath("/orbit/opportunities");
}

async function write(admin: SupabaseClient, teamId: string, opportunityId: string, userId: string, next: NonNullable<CampusSnapshot>, was?: { at: string; by: string | null }): Promise<{ stamp: string | null; error: string | null }> {
  const { data, error } = await admin
    .from(TABLE)
    .upsert({ team_id: teamId, opportunity_id: opportunityId, state: next.state, reported_due: next.state === "known" ? next.reportedDue : null, note: next.note?.trim() || null, updated_by: was ? was.by : userId, updated_at: was ? was.at : new Date().toISOString() }, { onConflict: "team_id,opportunity_id" })
    .select("updated_at")
    .maybeSingle();
  return { stamp: (data as { updated_at?: string } | null)?.updated_at ?? null, error: error?.message ?? null };
}

const record = orbitAction(async (input: z.input<typeof recordInput>): Promise<Result<Written>> => {
  const parsed = recordInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const v = parsed.data;
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { admin, actor } = guard;
  const today = isoToday();

  const found = await admin.from(CATALOG_SOURCE).select(CATALOG_COLUMNS).eq("id", v.opportunityId).maybeSingle();
  if (found.error) return { ok: false, error: found.error.message };
  if (!found.data) return { ok: false, error: "Opportunity not found." };
  const notice = toCatalogNotice(found.data as unknown as CatalogRow, today);

  // A published overlay always wins: its date is not replaced by a team's, and what campus lists as limited cannot be marked otherwise here.
  const overlay = await overlayForOpportunity(admin, v.opportunityId, { today, viewerId: null, viewerIsCurator: false }).catch(() => null);
  const published = overlay && overlay.status !== "draft" ? overlay : null;
  if (published && v.state === "not_limited") return { ok: false, error: "The campus program lists this notice as a limited submission. That stands." };
  if (published?.internalIso && v.state === "known") return { ok: false, error: "The campus program has published its deadline for this notice. That date stands." };

  let reportedDue: string | null = null;
  if (v.state === "known") {
    const value = v.reportedDue ?? "";
    const problem = reportedDueError(value, { today, sponsorDate: notice.due });
    if (problem) return { ok: false, error: problem };
    if (!isIsoDay(value)) return { ok: false, error: "Enter the date the program gave." };
    reportedDue = value;
  }

  const before = await current(admin, actor.teamId, v.opportunityId);
  if (before.error) return fail(before.error);
  const wrote = await write(admin, actor.teamId, v.opportunityId, actor.userId, { state: v.state, reportedDue, note: v.note ?? null });
  if (wrote.error) return fail(wrote.error);
  revalidate(v.opportunityId);
  return { ok: true, previous: snapshotOf(before.row), stamp: wrote.stamp };
});

const clear = orbitAction(async (input: { opportunityId: string }): Promise<Result<Written>> => {
  if (!uuid.safeParse(input?.opportunityId).success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { admin, actor } = guard;
  const before = await current(admin, actor.teamId, input.opportunityId);
  if (before.error) return fail(before.error);
  if (!before.row) return { ok: true, previous: null, stamp: null };
  const { error } = await admin.from(TABLE).delete().eq("team_id", actor.teamId).eq("opportunity_id", input.opportunityId);
  if (error) return fail(error.message);
  revalidate(input.opportunityId);
  return { ok: true, previous: snapshotOf(before.row), stamp: null };
});

const undo = orbitAction(async (input: z.input<typeof undoInput>): Promise<Result> => {
  const parsed = undoInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const v = parsed.data;
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { admin, actor } = guard;

  // Undo reverses the one change it was offered for. If the record is no longer as that change left it, someone else has been here.
  const now = await current(admin, actor.teamId, v.opportunityId);
  if (now.error) return fail(now.error);
  if (!sameMoment(now.row?.updated_at ?? null, v.stamp)) return { ok: false, error: CHANGED };

  if (v.previous == null) {
    const { error } = await admin.from(TABLE).delete().eq("team_id", actor.teamId).eq("opportunity_id", v.opportunityId);
    if (error) return fail(error.message);
  } else {
    if (v.previous.state === "known" && !isIsoDay(v.previous.reportedDue ?? "")) return { ok: false, error: "Invalid request." };
    // Put back as it was, time and name included. A name is only believed when it is a member of this team, and a time only when it has passed.
    const { at, by } = v.previous;
    let was: { at: string; by: string | null } | undefined;
    if (at && Date.parse(at) <= Date.now()) {
      const known = !by || by === actor.userId || Boolean((await admin.from("team_memberships").select("user_id").eq("team_id", actor.teamId).eq("user_id", by).maybeSingle()).data);
      if (known) was = { at, by: by ?? null };
    }
    const wrote = await write(admin, actor.teamId, v.opportunityId, actor.userId, v.previous, was);
    if (wrote.error) return fail(wrote.error);
  }
  revalidate(v.opportunityId);
  return { ok: true };
});

/** Record where the campus process stands: asked, open with no deadline given yet, a deadline the program gave, passed, a team already selected, no selection planned, or not a limited submission. */
export async function recordCampusAction(input: z.input<typeof recordInput>): Promise<Result<Written> | FixturesResult> {
  return record(input);
}

/** Remove the team's record, which puts the notice back to "not asked". */
export async function clearCampusAction(input: { opportunityId: string }): Promise<Result<Written> | FixturesResult> {
  return clear(input);
}

/** Undo one change to the record. Refuses if the record has changed since. */
export async function undoCampusAction(input: z.input<typeof undoInput>): Promise<Result | FixturesResult> {
  return undo(input);
}
