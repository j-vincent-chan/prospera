"use server";

/**
 * The strategist's side of the brief (plan PR 9).
 *
 * None of these sends anything. `previewBriefAction` shows what one
 * investigator's brief would look like; it reads only and makes no link.
 * `approveBriefAction` records that a person, having seen it, approved that
 * investigator's first brief. The scheduled run does the sending, and only
 * for a team whose switch is on.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import type { BriefRow } from "@/lib/orbit/brief/model";
import { previewBrief } from "@/lib/orbit/brief/run";
import { approveFirst, withdrawApproval } from "@/lib/orbit/brief/store";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { fixtureBriefPreview } from "@/lib/orbit/fixtures/brief";
import { orbitFixtures } from "@/lib/orbit/fixtures/mode";
import { requireOrbit } from "@/lib/orbit/require-orbit";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const personInput = z.object({ investigatorId: z.string().uuid() });
const NOT_FOUND = "That person is not in the directory.";

/** A read. In fixtures mode it answers with the invented email. */
export async function previewBriefAction(input: z.input<typeof personInput>): Promise<Result<{ row: BriefRow; html: string | null }>> {
  const parsed = personInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: NOT_FOUND };
  if (orbitFixtures()) {
    const invented = fixtureBriefPreview(parsed.data.investigatorId);
    return invented ? { ok: true, ...invented } : { ok: false, error: NOT_FOUND };
  }
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const preview = await previewBrief(guard.admin, guard.actor.teamId, parsed.data.investigatorId, isoToday());
  return preview ? { ok: true, ...preview } : { ok: false, error: NOT_FOUND };
}

const approve = orbitAction(async (input: z.input<typeof personInput>): Promise<Result> => {
  const parsed = personInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: NOT_FOUND };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { admin, actor } = guard;
  // Approval is for a brief that could go: the rules that stop one are checked again here.
  const preview = await previewBrief(admin, actor.teamId, parsed.data.investigatorId, isoToday());
  if (!preview) return { ok: false, error: NOT_FOUND };
  if (preview.row.action !== "approve") return { ok: false, error: preview.row.approved ? "This person’s first brief is already approved." : `Nothing to approve. ${preview.row.reason}` };
  const saved = await approveFirst(admin, { teamId: actor.teamId, investigatorId: parsed.data.investigatorId, by: actor.userId });
  if (!saved.ok) return saved;
  revalidatePath("/orbit/brief");
  return { ok: true };
});

const takeBack = orbitAction(async (input: z.input<typeof personInput>): Promise<Result> => {
  const parsed = personInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: NOT_FOUND };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const saved = await withdrawApproval(guard.admin, { teamId: guard.actor.teamId, investigatorId: parsed.data.investigatorId });
  if (!saved.ok) return saved;
  revalidatePath("/orbit/brief");
  return { ok: true };
});

export async function approveBriefAction(input: z.input<typeof personInput>): Promise<Result | FixturesResult> {
  return approve(input);
}

export async function withdrawBriefApprovalAction(input: z.input<typeof personInput>): Promise<Result | FixturesResult> {
  return takeBack(input);
}
