"use server";

/**
 * What Insights asks the server for after the page has loaded.
 *
 * `loadAheadReadingsAction` is a read: the first sentence of each stored
 * reading for a row of Ahead. It passes the same gate as an Orbit page
 * (`getOrbitContext`), so in fixtures mode it answers from the invented data.
 *
 * Three write, and only to Insights' own two tables:
 *
 *   - `setAsideAction` keeps a "Not a gap" or a "Not pursuing", with its
 *     reason. It changes no match, and nothing is sent anywhere;
 *   - `undoSetAsideAction` takes one back. Anyone on the team can;
 *   - `recordInsightsSeenAction` notes which findings this person was shown
 *     today, so their next visit can say what is new.
 *
 * The decisions a row offers go through the existing actions in
 * `orbit-match-actions.ts`.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { getOrbitContext } from "@/lib/orbit/context";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { loadAheadReadings } from "@/lib/orbit/insights/ahead-load";
import { NOTE_MAX, REASONS } from "@/lib/orbit/insights/settle";
import { ASIDE_TABLE, MISSING_TABLE, SEEN_TABLE } from "@/lib/orbit/insights/settle-load";
import { requireOrbit } from "@/lib/orbit/require-orbit";

type Fail = { ok: false; error: string };
type Result<T = object> = ({ ok: true } & T) | Fail;

const input = z.object({ opportunityId: z.string().uuid(), people: z.array(z.string().uuid()).min(1).max(200) });

export async function loadAheadReadingsAction(raw: z.input<typeof input>): Promise<{ ok: true; readings: Record<string, string> } | Fail> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "That is not a notice." };
  const context = await getOrbitContext();
  const readings = await loadAheadReadings(context, parsed.data).catch(() => null);
  return readings ? { ok: true, readings } : { ok: false, error: "The readings could not be read just now." };
}

const scope = z.string().regex(/^[a-z0-9._+-]{1,300}$/i);
const findingKey = z.string().regex(/^(unasked|asking|continuity|notice|team|pair|thin|quiet):[a-z0-9._+-]{1,300}$/i);
const uuid = z.string().uuid();
const subject = z.discriminatedUnion("kind", [
  z.object({ kind: z.enum(["person", "notice"]), id: uuid }),
  // Built by `matchKey`: the notice, then the person.
  z.object({ kind: z.literal("pair"), id: z.string().regex(/^[0-9a-f-]{36}:[0-9a-f-]{36}$/i) }),
]);

const asideInput = z.object({
  key: findingKey,
  subject: subject.nullable(),
  signature: z.string().min(1).max(200_000).regex(/^[0-9a-z;:,-]+$/),
  reason: z.enum(REASONS),
  note: z.string().trim().max(NOTE_MAX).optional(),
});

const NOT_APPLIED = `This needs a database change that has not been applied yet (${ASIDE_TABLE}). Nothing was saved.`;
const failed = (message: string): Fail => ({ ok: false, error: MISSING_TABLE.test(message) ? NOT_APPLIED : message });

const setAside = orbitAction(async (raw: z.input<typeof asideInput>): Promise<Result<{ id: string }>> => {
  const parsed = asideInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const v = parsed.data;
  const { data, error } = await guard.admin
    .from(ASIDE_TABLE)
    .insert({ team_id: guard.actor.teamId, user_id: guard.actor.userId, finding_key: v.key, subject_kind: v.subject?.kind ?? null, subject_id: v.subject?.id ?? null, reason: v.reason, note: v.note || null, signature: v.signature })
    .select("id")
    .maybeSingle();
  if (error) return failed(error.message);
  const id = (data as { id?: string } | null)?.id;
  if (!id) return { ok: false, error: "That could not be saved. Try again." };
  revalidatePath("/orbit/landscape");
  return { ok: true, id };
});

/** Sets a finding aside for the team, or one person or notice inside it, with the reason. */
export async function setAsideAction(raw: z.input<typeof asideInput>): Promise<Result<{ id: string }> | FixturesResult> {
  return setAside(raw);
}

const undoInput = z.object({ id: uuid });

const undoAside = orbitAction(async (raw: z.input<typeof undoInput>): Promise<Result> => {
  const parsed = undoInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  // One a teammate has already undone matches no row, and is undone either way.
  const { error } = await guard.admin.from(ASIDE_TABLE).update({ undone_at: new Date().toISOString(), undone_by: guard.actor.userId }).eq("id", parsed.data.id).eq("team_id", guard.actor.teamId).is("undone_at", null);
  if (error) return failed(error.message);
  revalidatePath("/orbit/landscape");
  return { ok: true };
});

/** Takes back something the team set aside, whoever set it aside. */
export async function undoSetAsideAction(raw: z.input<typeof undoInput>): Promise<Result | FixturesResult> {
  return undoAside(raw);
}

const seenInput = z.object({ scope, findings: z.record(findingKey, z.string().regex(/^\d{1,6}\.[0-9a-z]{1,14}$/)).refine((f) => Object.keys(f).length <= 100) });

const recordSeen = orbitAction(async (raw: z.input<typeof seenInput>): Promise<Result> => {
  const parsed = seenInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { error } = await guard.admin.from(SEEN_TABLE).upsert({ team_id: guard.actor.teamId, user_id: guard.actor.userId, scope: parsed.data.scope, seen_on: isoToday(), findings: parsed.data.findings }, { onConflict: "team_id,user_id,scope,seen_on" });
  // Knowing what is new is a convenience. Without the table there is simply nothing to compare with.
  return error && !MISSING_TABLE.test(error.message) ? { ok: false, error: error.message } : { ok: true };
});

/** Notes what this person's Briefing showed today: keys, counts and digests. The page calls it once it is on screen. */
export async function recordInsightsSeenAction(raw: z.input<typeof seenInput>): Promise<Result | FixturesResult> {
  return recordSeen(raw);
}
