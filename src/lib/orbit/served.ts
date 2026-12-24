/**
 * The communities a person serves (owner's request, 2026-12-24).
 *
 * A team's owner and admins can choose, for each member, which communities
 * that person works with. In Orbit that person then sees only those: the
 * others leave their picker, and "all" means their own communities together,
 * which is also what they see by default.
 *
 * Nobody starts with a list, and no list means every community. A list whose
 * communities have all stopped being monitored also means every community:
 * a person is never left with nothing.
 *
 * This is what a person is shown, not a permission. The records are the
 * team's. The classic screens do not read it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

type Community = { id: string; slug: string; label: string };

/**
 * What stands in for a chosen community when a person with a list of their
 * own has chosen none: their communities together. It has no address slug,
 * so links carry no community, and its label reads inside a sentence
 * ("Nobody in your communities…") and under an overline.
 */
export const OWN_COMMUNITIES: Community = { id: "", slug: "", label: "your communities" };

/** Pure. Whether a community is the stand-in for "my communities together". */
export const isOwnCommunities = (c: { slug: string } | null | undefined): boolean => c != null && c.slug === "";

/** Pure. The communities a person is offered, and whether that is a list of their own. */
export function servedOf<C extends { id: string }>(all: readonly C[], served: ReadonlySet<string> | null): { communities: C[]; own: boolean } {
  if (!served || served.size === 0) return { communities: [...all], own: false };
  const mine = all.filter((c) => served.has(c.id));
  // Every community on the list has gone: show everything, not nothing.
  return mine.length ? { communities: mine, own: true } : { communities: [...all], own: false };
}

/**
 * Pure. The community a view is about.
 *
 *   - a slug on the person's list: that community;
 *   - none chosen, and the person has no list: null, which is everyone;
 *   - none chosen, and the person serves one community: that community;
 *   - none chosen, and the person serves several: `OWN_COMMUNITIES`.
 *
 * A slug that is not on the person's list reads as none chosen, so an old
 * link to a community that was hidden from them shows their own instead.
 */
export function scopeCommunity(context: { communities: readonly Community[]; ownCommunities?: boolean }, param: string | string[] | null | undefined): Community | null {
  const slug = Array.isArray(param) ? param[0] : param;
  const named = slug ? context.communities.find((c) => c.slug === slug) : undefined;
  if (named) return named;
  if (!context.ownCommunities) return null;
  return context.communities.length === 1 ? context.communities[0]! : OWN_COMMUNITIES;
}

const MISSING = /could not find the table|schema cache|relation .* does not exist/i;

/** The ids on one person's list. Null when they have none, and on a database without the table. */
export async function loadServedIds(db: SupabaseClient, teamId: string, userId: string): Promise<Set<string> | null> {
  const { data, error } = await db.from("team_member_communities").select("community_id").eq("team_id", teamId).eq("user_id", userId);
  if (error) {
    if (!MISSING.test(error.message)) console.warn(`[orbit] team_member_communities: ${error.message}`);
    return null;
  }
  const ids = ((data ?? []) as Array<{ community_id: string }>).map((r) => r.community_id);
  return ids.length ? new Set(ids) : null;
}

/** Everyone's lists on a team, by person. Empty on a database without the table. */
export async function loadTeamServed(db: SupabaseClient, teamId: string): Promise<{ byUser: Map<string, Set<string>>; ready: boolean }> {
  const { data, error } = await db.from("team_member_communities").select("user_id, community_id").eq("team_id", teamId).limit(5000);
  if (error) {
    if (!MISSING.test(error.message)) console.warn(`[orbit] team_member_communities: ${error.message}`);
    return { byUser: new Map(), ready: !MISSING.test(error.message) };
  }
  const byUser = new Map<string, Set<string>>();
  for (const r of (data ?? []) as Array<{ user_id: string; community_id: string }>) byUser.set(r.user_id, (byUser.get(r.user_id) ?? new Set()).add(r.community_id));
  return { byUser, ready: true };
}
