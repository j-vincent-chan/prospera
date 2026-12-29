"use server";

/**
 * What a row of Ahead asks the server for when it is opened: the first
 * sentence of each stored reading.
 *
 * It is a read. Nothing here writes, sends, or calls a model, so in fixtures
 * mode it answers from the invented data. It passes the same gate as an
 * Orbit page (`getOrbitContext`). The decisions a row offers go through the
 * existing actions in `orbit-match-actions.ts`.
 */
import { z } from "zod";
import { getOrbitContext } from "@/lib/orbit/context";
import { loadAheadReadings } from "@/lib/orbit/insights/ahead-load";

const input = z.object({ opportunityId: z.string().uuid(), people: z.array(z.string().uuid()).min(1).max(200) });

export async function loadAheadReadingsAction(raw: z.input<typeof input>): Promise<{ ok: true; readings: Record<string, string> } | { ok: false; error: string }> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "That is not a notice." };
  const context = await getOrbitContext();
  const readings = await loadAheadReadings(context, parsed.data).catch(() => null);
  return readings ? { ok: true, readings } : { ok: false, error: "The readings could not be read just now." };
}
