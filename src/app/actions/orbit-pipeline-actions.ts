"use server";

/**
 * What the Pipeline writes (spec section 9).
 *
 * Orbit keeps no stage of its own. Each action goes through the classic
 * action that already writes the record, so the same checks run, the same
 * activity is logged, and Outreach is revalidated as it is from the classic
 * board (live map, "What each screen uses"):
 *
 *   - a stage: `setMatchStageAction`, the Outreach board's own Mark pursuing,
 *     Record submitted, Record outcome, Park and Close;
 *   - a step with a day: `setMatchNextStepAction`.
 *
 * A conversation is filed through the two actions the person's page already
 * has, so nothing here writes a note.
 *
 * Nothing here sends a message.
 *
 * **Undo reverses that change only, and refuses if someone has changed the
 * record since.** A stage answers with the moment it was set. Undo reads the
 * match again first and steps back only if the stage is still the one set
 * here, at that moment. A step is put back only if it still reads as it was
 * left.
 *
 * Every action is wrapped with `orbitAction` (fixtures mode answers and
 * stops, before any session is read) and passes `requireOrbit`.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { restoreMatchStageAction, setMatchNextStepAction, setMatchStageAction } from "@/app/actions/outreach-match-actions";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { TODAY_PATHS } from "@/lib/orbit/paths";
import { requireOrbit } from "@/lib/orbit/require-orbit";
import type { PursuitStage } from "@/lib/outreach/matches";
import type { OutreachStage } from "@/lib/outreach/types";

type Fail = { ok: false; error: string };
type Result<T = object> = ({ ok: true } & T) | Fail;
type Guard = Extract<Awaited<ReturnType<typeof requireOrbit>>, { ok: true }>;

const uuid = z.string().uuid();
const PURSUIT = ["pursuing", "submitted", "outcome", "parked", "closed"] as const;
const ITEM = ["triage", "contacting", "developing", "submitted", "outcome", "parked"] as const;
const OUTCOMES = ["funded", "not_funded", "withdrawn"] as const;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** What Undo says when the record has moved on. */
const CHANGED = "Someone has changed this since. Nothing was undone.";

function revalidateOrbit(opportunityId: string, investigatorId: string | null) {
  revalidatePath("/orbit/pipeline");
  revalidatePath(`/orbit/opportunities/${opportunityId}`);
  revalidatePath("/orbit/opportunities");
  for (const path of TODAY_PATHS) revalidatePath(path);
  if (investigatorId) revalidatePath(`/orbit/people/${investigatorId}`);
}

type Now = { stage: string | null; stamp: string | null; step: string | null; stepDate: string | null; investigatorId: string | null };

/** The match as it stands. Null for a match that is not this team's. */
async function matchNow(guard: Guard, recipientId: string): Promise<Now | null> {
  const { data, error } = await guard.admin.from("outreach_recipients").select("investigator_id, pursuit_stage, pursuit_changed_at, next_step, next_step_date, outreach_items!inner(team_id)").eq("id", recipientId).eq("outreach_items.team_id", guard.actor.teamId).maybeSingle();
  if (error || !data) return null;
  const r = data as { investigator_id?: string | null; pursuit_stage?: string | null; pursuit_changed_at?: string | null; next_step?: string | null; next_step_date?: string | null };
  return { stage: r.pursuit_stage ?? null, stamp: r.pursuit_changed_at ?? null, step: r.next_step?.trim() || null, stepDate: r.next_step_date ? r.next_step_date.slice(0, 10) : null, investigatorId: r.investigator_id ?? null };
}

const sameMoment = (a: string, b: string): boolean => a === b || Date.parse(a) === Date.parse(b);

// ---------------------------------------------------------------------------
// A stage, and its Undo
// ---------------------------------------------------------------------------

const moveInput = z
  .object({ recipientId: uuid, opportunityId: uuid, stage: z.enum(PURSUIT), outcome: z.enum(OUTCOMES).nullable().optional() })
  .refine((v) => (v.stage === "outcome") === Boolean(v.outcome), { message: "Choose an outcome." });

export type StagePrevious = { stage: PursuitStage | null; itemStage: OutreachStage };

const move = orbitAction(async (input: z.input<typeof moveInput>): Promise<Result<{ previous: StagePrevious | null; stamp: string | null }>> => {
  const parsed = moveInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message === "Choose an outcome." ? "Choose an outcome." : "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { recipientId, opportunityId, stage, outcome } = parsed.data;
  const res = await setMatchStageAction({ recipientId, stage, outcome: stage === "outcome" ? outcome : null });
  if (!res.ok) return res;
  const now = await matchNow(guard, recipientId);
  revalidateOrbit(opportunityId, now?.investigatorId ?? null);
  return { ok: true, previous: res.previous ?? null, stamp: now?.stamp ?? null };
});

/** Move a match to a stage. The stage is the one Outreach keeps. */
export async function movePipelineStageAction(input: z.input<typeof moveInput>): Promise<Result<{ previous: StagePrevious | null; stamp: string | null }> | FixturesResult> {
  return move(input);
}

const undoMoveInput = z.object({
  recipientId: uuid,
  opportunityId: uuid,
  /** The stage this change set, and the moment it was set. */
  stage: z.enum(PURSUIT),
  stamp: z.string().min(10).max(40),
  previous: z.object({ stage: z.enum(PURSUIT).nullable(), itemStage: z.enum(ITEM) }),
});

const undoMove = orbitAction(async (input: z.input<typeof undoMoveInput>): Promise<Result> => {
  const parsed = undoMoveInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const now = await matchNow(guard, parsed.data.recipientId);
  if (!now) return { ok: false, error: "The record could not be read, so nothing was undone." };
  if (now.stage !== parsed.data.stage || !now.stamp || !sameMoment(now.stamp, parsed.data.stamp)) return { ok: false, error: CHANGED };
  const res = await restoreMatchStageAction({ recipientId: parsed.data.recipientId, stage: parsed.data.previous.stage, itemStage: parsed.data.previous.itemStage });
  if (!res.ok) return res;
  revalidateOrbit(parsed.data.opportunityId, now.investigatorId);
  return { ok: true };
});

/** Undo of a stage change: the match back where it was, unless its stage has moved since. */
export async function undoPipelineStageAction(input: z.input<typeof undoMoveInput>): Promise<Result | FixturesResult> {
  return undoMove(input);
}

// ---------------------------------------------------------------------------
// A step with a day, and its Undo
// ---------------------------------------------------------------------------

const stepShape = z.object({ text: z.string().trim().max(120), date: day.nullable() });
const stepInput = z.object({ recipientId: uuid, opportunityId: uuid }).merge(stepShape);

export type StepPrevious = { text: string; date: string | null };

const setStep = orbitAction(async (input: z.input<typeof stepInput>): Promise<Result<{ previous: StepPrevious }>> => {
  const parsed = stepInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Write the step in 120 characters or fewer, with a day or none." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { recipientId, opportunityId, text, date } = parsed.data;
  const before = await matchNow(guard, recipientId);
  if (!before) return { ok: false, error: "That match is not on your team’s board." };
  const res = await setMatchNextStepAction({ recipientId, text, date: text ? date : null });
  if (!res.ok) return res;
  revalidateOrbit(opportunityId, before.investigatorId);
  return { ok: true, previous: { text: before.step ?? "", date: before.stepDate } };
});

/** Set, change or clear a match's next step. The step is the one the Outreach board shows. */
export async function setPipelineStepAction(input: z.input<typeof stepInput>): Promise<Result<{ previous: StepPrevious }> | FixturesResult> {
  return setStep(input);
}

const undoStepInput = z.object({ recipientId: uuid, opportunityId: uuid, set: stepShape, previous: stepShape });

const undoStep = orbitAction(async (input: z.input<typeof undoStepInput>): Promise<Result> => {
  const parsed = undoStepInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { recipientId, opportunityId, set, previous } = parsed.data;
  const now = await matchNow(guard, recipientId);
  if (!now) return { ok: false, error: "The record could not be read, so nothing was undone." };
  // Still as this change left it: the same words, and the same day where there are words.
  if ((now.step ?? "") !== set.text || (set.text ? now.stepDate !== set.date : false)) return { ok: false, error: CHANGED };
  const res = await setMatchNextStepAction({ recipientId, text: previous.text, date: previous.text ? previous.date : null });
  if (!res.ok) return res;
  revalidateOrbit(opportunityId, now.investigatorId);
  return { ok: true };
});

/** Undo of a step: the step as it was before, unless it has been changed since. */
export async function undoPipelineStepAction(input: z.input<typeof undoStepInput>): Promise<Result | FixturesResult> {
  return undoStep(input);
}
