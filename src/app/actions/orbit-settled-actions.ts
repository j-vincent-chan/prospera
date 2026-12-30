"use server";

/**
 * Keeping Today's settled lines (the Settled tab, thirty days).
 *
 * These two actions keep a list, and change no decision:
 *
 *   - `recordSettledAction` notes the line a person was just shown when a
 *     row settled, with what Undo would need. The write that settled the row
 *     has already happened, through its own action;
 *   - `closeSettledAction` takes a line off the list once its change was
 *     undone, or stops it offering Undo once an Undo was refused.
 *
 * A person reaches only their own lines. On a database without the table
 * both answer quietly: settling a row never fails because the list could
 * not be kept. Fixtures mode answers and stops, as every Orbit action does.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { TODAY_PATHS } from "@/lib/orbit/paths";
import { requireOrbit } from "@/lib/orbit/require-orbit";

type Fail = { ok: false; error: string };
type Result<T = object> = ({ ok: true } & T) | Fail;

const TABLE = "orbit_today_settled";
const MISSING = /could not find the table|schema cache|relation .* does not exist/i;

const uuid = z.string().uuid();
const stamp = z.string().min(10).max(64);
// The shape of each Undo is the input of the Undo action it will be handed to, which checks it again when it runs.
const undo = z.discriminatedUnion("do", [
  z.object({ do: z.literal("shortlist"), opportunityId: uuid, people: z.array(z.object({ investigatorId: uuid, decidedAt: stamp })).min(1).max(60) }),
  z.object({ do: z.literal("set_aside"), opportunityId: uuid, people: z.array(uuid).min(1).max(60) }),
  z.object({ do: z.literal("stage"), recipientId: uuid, opportunityId: uuid, stage: z.enum(["pursuing", "closed"]), stamp, previous: z.object({ stage: z.string().max(40).nullable(), itemStage: z.string().max(40) }) }),
  z.object({ do: z.literal("campus"), opportunityId: uuid, stamp: stamp.nullable(), previous: z.object({ state: z.string().max(40), reportedDue: z.string().max(40).nullable(), note: z.string().max(500).nullable(), at: stamp.nullish(), by: uuid.nullish() }).nullable() }),
]);

const recordInput = z.object({
  rowId: z.string().trim().min(1).max(120),
  opportunityId: uuid.nullable(),
  title: z.string().trim().max(500).nullable(),
  text: z.string().trim().min(1).max(600),
  undo: undo.nullable(),
});

const record = orbitAction(async (input: z.input<typeof recordInput>): Promise<Result<{ id: string | null }>> => {
  const parsed = recordInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const v = parsed.data;
  const { data, error } = await guard.admin
    .from(TABLE)
    .insert({ team_id: guard.actor.teamId, user_id: guard.actor.userId, row_id: v.rowId, opportunity_id: v.opportunityId, notice_title: v.title || null, line: v.text, undo: v.undo })
    .select("id")
    .maybeSingle();
  // The list is a convenience. Without its table the row still settled, and there is simply no line to come back to.
  if (error) return MISSING.test(error.message) ? { ok: true, id: null } : { ok: false, error: error.message };
  return { ok: true, id: (data as { id?: string } | null)?.id ?? null };
});

/** Keeps the line a person was just shown, so the Settled tab has it on a later visit. Changes no decision. */
export async function recordSettledAction(input: z.input<typeof recordInput>): Promise<Result<{ id: string | null }> | FixturesResult> {
  return record(input);
}

const closeInput = z.object({ id: uuid, outcome: z.enum(["undone", "refused"]) });

const close = orbitAction(async (input: z.input<typeof closeInput>): Promise<Result> => {
  const parsed = closeInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  // Undone: the line leaves the list. Refused: it stays as a record of what was done, and stops offering a way back that no longer works.
  const change = parsed.data.outcome === "undone" ? { undone_at: new Date().toISOString() } : { undo: null };
  const { error } = await guard.admin.from(TABLE).update(change).eq("id", parsed.data.id).eq("team_id", guard.actor.teamId).eq("user_id", guard.actor.userId);
  if (error && !MISSING.test(error.message)) return { ok: false, error: error.message };
  for (const path of TODAY_PATHS) revalidatePath(path);
  return { ok: true };
});

/** Takes one of the person's own lines off the Settled list after its Undo, or stops it offering Undo after a refusal. */
export async function closeSettledAction(input: z.input<typeof closeInput>): Promise<Result | FixturesResult> {
  return close(input);
}
