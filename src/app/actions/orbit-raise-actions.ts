"use server";

/**
 * What a row under "What to raise" asks the server for when it is opened:
 * what is missing, who else is in range, what the notice insists on and the
 * records the answer cites.
 *
 * It is a read. Nothing here writes, sends, or calls a model, so in
 * fixtures mode it answers from the invented data instead of refusing. It
 * passes the same gate as an Orbit page (`getOrbitContext`): signed in, on
 * a team, and the team has Orbit. The decisions a row offers go through the
 * existing actions in `orbit-match-actions.ts`.
 */
import { z } from "zod";
import { getOrbitContext } from "@/lib/orbit/context";
import { chosenCommunity } from "@/lib/orbit/paths";
import { loadRaiseDetail } from "@/lib/orbit/people/profile-load";
import type { RaiseDetail } from "@/lib/orbit/people/raise-facts";

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

const input = z.object({ investigatorId: z.string().uuid(), opportunityId: z.string().uuid(), firstName: z.string().trim().min(1).max(80), community: z.string().max(120).nullable() });

export async function loadRaiseDetailAction(raw: z.input<typeof input>): Promise<Result<{ detail: RaiseDetail }>> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "That is not a notice." };
  const context = await getOrbitContext();
  const community = chosenCommunity(context.communities, parsed.data.community ?? undefined);
  try {
    const detail = await loadRaiseDetail(context, { investigatorId: parsed.data.investigatorId, opportunityId: parsed.data.opportunityId, firstName: parsed.data.firstName, communitySlug: community?.slug ?? null });
    return detail ? { ok: true, detail } : { ok: false, error: "That notice is no longer in the catalog." };
  } catch {
    return { ok: false, error: "The evidence could not be read just now." };
  }
}
