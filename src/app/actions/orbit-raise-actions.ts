"use server";

/**
 * What a person's page asks the server for about one of their notices: the
 * evidence panel, opened with "Read evidence", and the short summary under
 * the career line (what is missing, who else is in range, what the notice
 * insists on and the records the answer cites).
 *
 * It also answers who else is in range for a person's listed notices, for
 * the short list under their Connections map.
 *
 * Each is a read. Nothing here writes, sends, or calls a model, so in
 * fixtures mode they answer from the invented data instead of refusing. Each
 * passes the same gate as an Orbit page (`getOrbitContext`): signed in, on
 * a team, and the team has Orbit. The decisions a row offers go through the
 * existing actions in `orbit-match-actions.ts`.
 */
import { z } from "zod";
import { getOrbitContext } from "@/lib/orbit/context";
import { chosenCommunity } from "@/lib/orbit/paths";
import type { AlsoFacts } from "@/lib/orbit/people/also";
import { loadAlsoInRange, loadMatchEvidence, loadRaiseDetail } from "@/lib/orbit/people/profile-load";
import { ALSO_NOTICES } from "@/lib/orbit/people/profile-rules";
import type { MatchEvidence, RaiseDetail } from "@/lib/orbit/people/raise-facts";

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

const matchInput = z.object({ investigatorId: z.string().uuid(), opportunityId: z.string().uuid() });

/** The evidence panel for one person and one notice, for a person's page. Read only. */
export async function loadMatchEvidenceAction(raw: z.input<typeof matchInput>): Promise<Result<{ match: MatchEvidence }>> {
  const parsed = matchInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "That is not a notice." };
  const context = await getOrbitContext();
  try {
    const match = await loadMatchEvidence(context, parsed.data);
    if (match === "gone") return { ok: false, error: "That notice is no longer in the catalog." };
    if (match === "unlisted") return { ok: false, error: "The notice’s page no longer lists this person, so there is no evidence to show here." };
    return { ok: true, match };
  } catch {
    return { ok: false, error: "The evidence could not be read just now." };
  }
}

const alsoInput = z.object({ investigatorId: z.string().uuid(), notices: z.array(z.string().uuid()).max(ALSO_NOTICES) });

/** Who else is in range for some of a person's listed notices. Read only. */
export async function loadAlsoInRangeAction(raw: z.input<typeof alsoInput>): Promise<Result<{ facts: AlsoFacts }>> {
  const parsed = alsoInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "That is not a list of notices." };
  const context = await getOrbitContext();
  const facts = await loadAlsoInRange(context, parsed.data).catch(() => null);
  return facts ? { ok: true, facts } : { ok: false, error: "Who else is in range could not be read just now." };
}
