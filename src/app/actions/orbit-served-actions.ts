"use server";

/**
 * Which communities a member of the team serves (`lib/orbit/served.ts`).
 *
 * One action: replace one person's list. Only the team's owner and admins
 * may, and only for a member of their own team and for communities the
 * picker offers. An empty list puts the person back to seeing every
 * community.
 *
 * This changes what a person is shown in Orbit and nothing else: no match,
 * message or record is touched. Fixtures mode answers and stops.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { requireOrbit } from "@/lib/orbit/require-orbit";

type Fail = { ok: false; error: string };
type Result<T = object> = ({ ok: true } & T) | Fail;

const TABLE = "team_member_communities";
const NOT_APPLIED = "This needs a database change that has not been applied yet (team_member_communities). Nothing was saved.";
const MISSING = /could not find the table|schema cache|relation .* does not exist/i;

const input = z.object({ userId: z.string().uuid(), communityIds: z.array(z.string().uuid()).max(100) });

const setServed = orbitAction(async (raw: z.input<typeof input>): Promise<Result<{ served: string[] }>> => {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("admin");
  if (!guard.ok) return guard;
  const { admin, actor } = guard;
  const { userId } = parsed.data;
  const wanted = Array.from(new Set(parsed.data.communityIds));

  const member = await admin.from("team_memberships").select("user_id").eq("team_id", actor.teamId).eq("user_id", userId).maybeSingle();
  if (member.error) return { ok: false, error: member.error.message };
  if (!member.data) return { ok: false, error: "That person is not on this team." };

  if (wanted.length) {
    const offered = await admin.from("pipeline_communities").select("id").eq("monitored", true).in("id", wanted);
    if (offered.error) return { ok: false, error: offered.error.message };
    if ((offered.data ?? []).length !== wanted.length) return { ok: false, error: "One of those communities is no longer offered. Reload the page and choose again." };
  }

  // The list is replaced whole: first what is no longer on it goes, then what is new is added. Nothing else reads these rows mid-way.
  const cleared = await admin.from(TABLE).delete().eq("team_id", actor.teamId).eq("user_id", userId);
  if (cleared.error) return { ok: false, error: MISSING.test(cleared.error.message) ? NOT_APPLIED : cleared.error.message };
  if (wanted.length) {
    const added = await admin.from(TABLE).insert(wanted.map((communityId) => ({ team_id: actor.teamId, user_id: userId, community_id: communityId, set_by: actor.userId })));
    if (added.error) return { ok: false, error: MISSING.test(added.error.message) ? NOT_APPLIED : added.error.message };
  }
  revalidatePath("/orbit", "layout");
  return { ok: true, served: wanted };
});

/** Replace the list of communities one member serves. Empty means every community. Owner and admins only. */
export async function setMemberCommunitiesAction(raw: z.input<typeof input>): Promise<Result<{ served: string[] }> | FixturesResult> {
  return setServed(raw);
}
