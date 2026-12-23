"use server";

/**
 * A strategist makes or withdraws an investigator's personal link
 * (plan PR 8).
 *
 * Making a link sends nothing. The address is given back once, for the
 * strategist to send in their own message, and only its hash is kept. It is
 * not written to a log, an activity row or a notification.
 *
 * Both actions are held to the strategist's own team, are wrapped with
 * `orbitAction` (fixtures mode answers and stops) and pass `requireOrbit`.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { createLink, revokeLink } from "@/lib/orbit/links/store";
import { linkPath } from "@/lib/orbit/links/token";
import { requireOrbit } from "@/lib/orbit/require-orbit";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const createInput = z.object({ investigatorId: z.string().uuid() });
const withdrawInput = z.object({ linkId: z.string().uuid() });

const create = orbitAction(async (input: z.input<typeof createInput>): Promise<Result<{ path: string; expiresAt: string }>> => {
  const parsed = createInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That person is not in the directory." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { admin, actor } = guard;

  const who = await admin.from("investigators").select("id, do_not_contact_at").eq("id", parsed.data.investigatorId).is("archived_at", null).maybeSingle();
  if (who.error) return { ok: false, error: "The directory could not be read. No link was made." };
  if (!who.data) return { ok: false, error: "That person is not in the directory." };
  if ((who.data as { do_not_contact_at: string | null }).do_not_contact_at) return { ok: false, error: "This person asked not to be contacted. No link was made." };

  const made = await createLink(admin, { teamId: actor.teamId, investigatorId: parsed.data.investigatorId, createdBy: actor.userId });
  if (!made.ok) return made;
  revalidatePath(`/orbit/people/${parsed.data.investigatorId}`);
  return { ok: true, path: linkPath(made.token), expiresAt: made.expiresAt };
});

const withdraw = orbitAction(async (input: z.input<typeof withdrawInput>): Promise<Result> => {
  const parsed = withdrawInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That link was not found." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const done = await revokeLink(guard.admin, { teamId: guard.actor.teamId, linkId: parsed.data.linkId });
  if (!done.ok) return done;
  revalidatePath(`/orbit/people/${done.investigatorId}`);
  return { ok: true };
});

export async function createInvestigatorLinkAction(input: z.input<typeof createInput>): Promise<Result<{ path: string; expiresAt: string }> | FixturesResult> {
  return create(input);
}

export async function withdrawInvestigatorLinkAction(input: z.input<typeof withdrawInput>): Promise<Result | FixturesResult> {
  return withdraw(input);
}
