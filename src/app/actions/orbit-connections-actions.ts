"use server";

/**
 * What the Connections maps ask the server for after the page has loaded.
 * Both are reads: nothing here writes, sends, or calls a model, so in
 * fixtures mode they answer from the invented network instead of refusing.
 *
 *   - a person's own map, the first time their Connections tab is opened
 *     (the tabs of a person's page change without asking the server again);
 *   - the papers behind one pair, when the pair is opened.
 *
 * Each passes the same gate as an Orbit page (`getOrbitContext`): signed
 * in, on a team, and the team has Orbit.
 */
import { z } from "zod";
import { loadPairEvidence, loadPersonConnections, type PersonConnections } from "@/lib/orbit/connections/load";
import type { PairEvidence } from "@/lib/orbit/connections/pair";
import { getOrbitContext } from "@/lib/orbit/context";
import { chosenCommunity } from "@/lib/orbit/paths";

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

const personInput = z.object({ investigatorId: z.string().uuid(), community: z.string().max(120).nullable() });

/** Atlas's ids are short plain words; anything else is not an id. */
const atlasId = z.string().min(1).max(120).regex(/^[\w.:-]+$/);
const pairInput = z.object({ first: atlasId, second: atlasId });

const UNREADABLE = "Prospera’s copy of Atlas could not be read just now.";

/** One person's own map. `data` is null where the maps cannot be drawn. */
export async function loadPersonConnectionsAction(input: z.input<typeof personInput>): Promise<Result<{ data: PersonConnections | null }>> {
  const parsed = personInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That is not a person." };
  const context = await getOrbitContext();
  const community = chosenCommunity(context.communities, parsed.data.community ?? undefined);
  return { ok: true, data: await loadPersonConnections(context, parsed.data.investigatorId, community?.slug ?? null) };
}

/** The papers behind one pair, as seen from its first person. */
export async function loadPairEvidenceAction(input: z.input<typeof pairInput>): Promise<Result<{ evidence: PairEvidence }>> {
  const parsed = pairInput.safeParse(input);
  if (!parsed.success || parsed.data.first === parsed.data.second) return { ok: false, error: "That is not a pair." };
  const context = await getOrbitContext();
  const evidence = await loadPairEvidence(context, parsed.data.first, parsed.data.second);
  return evidence ? { ok: true, evidence } : { ok: false, error: UNREADABLE };
}
