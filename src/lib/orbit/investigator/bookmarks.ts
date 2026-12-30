/**
 * The funding opportunities an investigator bookmarked to pursue (owner's
 * request and decision, 2026-12-30). Server only, with the service-role
 * client: the table has no policy.
 *
 * A bookmark is not private. The person sees their own, and so does the
 * research development office they answer to; the page says so wherever a
 * bookmark is offered. That is why this is apart from the person's own
 * plans (`plan-store.ts`), which no office reads.
 *
 *   - Every read and write for the person is filtered by the investigator
 *     the caller resolved from an account or a link. No function takes a
 *     person from a request.
 *   - `readSharedBookmarks` answers only a team the person answers to.
 *   - Nothing here logs a notice.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { teamHasLinked } from "@/lib/orbit/links/store";

const TABLE = "investigator_bookmarks";
const KEY = "investigator_id,opportunity_id";

/** The person's own bookmarks: the notice, and when. Null where they could not be read, which includes a database without the table. */
export async function readOwnBookmarks(admin: SupabaseClient, investigatorId: string): Promise<Map<string, string> | null> {
  try {
    const { data, error } = await admin.from(TABLE).select("opportunity_id, created_at").eq("investigator_id", investigatorId).order("created_at", { ascending: false }).limit(500);
    if (error) return null;
    return new Map(((data ?? []) as Array<{ opportunity_id: string; created_at: string }>).map((r) => [r.opportunity_id, r.created_at]));
  } catch {
    return null;
  }
}

/** Bookmarks one notice, or takes the bookmark off. A second press of the same changes nothing: the first day stands. */
export async function setBookmark(admin: SupabaseClient, input: { investigatorId: string; opportunityId: string; on: boolean }): Promise<boolean> {
  const { error } = input.on
    ? await admin.from(TABLE).upsert({ investigator_id: input.investigatorId, opportunity_id: input.opportunityId, created_at: new Date().toISOString() }, { onConflict: KEY, ignoreDuplicates: true })
    : await admin.from(TABLE).delete().eq("investigator_id", input.investigatorId).eq("opportunity_id", input.opportunityId);
  return !error;
}

export type SharedBookmark = { opportunityId: string; on: string };

/** For the office the person answers to: what they bookmarked, the latest first. Empty for any other team. */
export async function readSharedBookmarks(admin: SupabaseClient, teamId: string, investigatorId: string): Promise<SharedBookmark[]> {
  if (!(await teamHasLinked(admin, teamId, investigatorId))) return [];
  const { data, error } = await admin.from(TABLE).select("opportunity_id, created_at").eq("investigator_id", investigatorId).order("created_at", { ascending: false }).limit(50);
  if (error) return [];
  return ((data ?? []) as Array<{ opportunity_id: string; created_at: string }>).map((r) => ({ opportunityId: r.opportunity_id, on: r.created_at }));
}
