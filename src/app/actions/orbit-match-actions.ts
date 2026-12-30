"use server";

/**
 * The decisions on Orbit's opportunity page and evidence panel (spec §4, §5).
 *
 * There is one decision record for a match, the one Discover writes
 * (`fit_match_decisions`). Each action here goes through the classic action,
 * `decideMatchAction` or `undoDecisionAction`, so the same checks run, the
 * same side effects follow (a shortlisted person is queued on the notice in
 * Outreach, and nothing is sent), and Discover and Outreach are revalidated
 * as they are from the classic screens. Orbit's own pages are revalidated on
 * top.
 *
 * A decision never changes the assessment.
 *
 * Every action is wrapped with `orbitAction` (fixtures mode answers and
 * stops, before any session is read) and passes `requireOrbit`.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { decideMatchAction, undoDecisionAction } from "@/app/actions/review-actions";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { TODAY_PATHS } from "@/lib/orbit/paths";
import { requireOrbit } from "@/lib/orbit/require-orbit";
import { REVIEW_REASONS } from "@/lib/review/reasons";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const uuid = z.string().uuid();
const pair = z.object({ opportunityId: uuid, investigatorId: uuid, label: z.string().trim().max(40).nullable().optional() });
/** A reason about the pair or the person. The two that are about the whole notice clear other people's matches too, and are not offered here. */
const REASONS = new Set(REVIEW_REASONS.filter((r) => r.scope !== "notice").map((r) => r.id as string));
const setAsideInput = pair.extend({ reason: z.string().trim().refine((r) => REASONS.has(r), "Choose a reason.") });

function revalidateOrbit(opportunityId: string) {
  revalidatePath(`/orbit/opportunities/${opportunityId}`);
  revalidatePath("/orbit/opportunities");
  for (const path of TODAY_PATHS) revalidatePath(path);
}

type PairInput = z.input<typeof pair>;

const decide = (status: "confirmed" | "watch") =>
  orbitAction(async (input: PairInput): Promise<Result<{ resurfaceOn: string | null }>> => {
    const parsed = pair.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid request." };
    const guard = await requireOrbit("member");
    if (!guard.ok) return guard;
    const res = await decideMatchAction({ opportunityId: parsed.data.opportunityId, investigatorId: parsed.data.investigatorId, status, label: parsed.data.label ?? null });
    if (!res.ok) return res;
    revalidateOrbit(parsed.data.opportunityId);
    return { ok: true, resurfaceOn: res.decision.resurfaceOn ?? null };
  });

const shortlist = decide("confirmed");
const snooze = decide("watch");

const setAside = orbitAction(async (input: z.input<typeof setAsideInput>): Promise<Result> => {
  const parsed = setAsideInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const res = await decideMatchAction({ opportunityId: parsed.data.opportunityId, investigatorId: parsed.data.investigatorId, status: "rejected", reason: parsed.data.reason, label: parsed.data.label ?? null });
  if (!res.ok) return res;
  revalidateOrbit(parsed.data.opportunityId);
  return { ok: true };
});

const bringBack = orbitAction(async (input: { opportunityId: string; investigatorId: string }): Promise<Result> => {
  const parsed = pair.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const res = await undoDecisionAction({ opportunityId: parsed.data.opportunityId, investigatorId: parsed.data.investigatorId });
  if (!res.ok) return res;
  revalidateOrbit(parsed.data.opportunityId);
  return { ok: true };
});

/** Shortlist: the match is confirmed, and the person is queued on the notice in Outreach. Nothing is sent. */
export async function shortlistMatchAction(input: PairInput): Promise<Result<{ resurfaceOn: string | null }> | FixturesResult> {
  return shortlist(input);
}

/** Snooze: the match steps out of the way until nearer the date. The server works out the day. */
export async function snoozeMatchAction(input: PairInput): Promise<Result<{ resurfaceOn: string | null }> | FixturesResult> {
  return snooze(input);
}

/** Not a fit, with a reason about this pair or this person. */
export async function setAsideMatchAction(input: z.input<typeof setAsideInput>): Promise<Result | FixturesResult> {
  return setAside(input);
}

/** Back to New: removes the decision and what followed from it. Also the Undo of the three above. */
export async function bringBackMatchAction(input: { opportunityId: string; investigatorId: string }): Promise<Result | FixturesResult> {
  return bringBack(input);
}
