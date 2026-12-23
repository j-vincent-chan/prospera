/**
 * "Where I'm headed": an investigator's own directions (spec section 11,
 * plan PR 10). Server only, with the service-role client: the table has no
 * policy.
 *
 * This is the only file that names the table, and a test keeps it so. A
 * direction is the person's own words. It is never a taxonomy term, the
 * matching engine never reads it, and it is not written to the directory's
 * own record of a person's aims, which any signed-in user can read.
 *
 * What leaves through this file:
 *   - to the investigator, on their own page: all of their own directions;
 *   - to an office that gave them a link: only the ones they chose to share,
 *     asked for from the database with `shared = true`.
 *
 * Nothing here logs a direction.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { DIRECTION_MAX, MAX_DIRECTIONS } from "@/lib/orbit/investigator/direction-limits";
import { teamHasLinked } from "@/lib/orbit/links/store";

const TABLE = "investigator_directions";

export { DIRECTION_MAX, MAX_DIRECTIONS };

export type Direction = { id: string; body: string; shared: boolean; createdAt: string };

/** Pure. A direction as it is stored: one line, trimmed, or null when nothing is left. */
export function cleanDirection(raw: string): string | null {
  const body = raw.replace(/\s+/g, " ").trim().slice(0, DIRECTION_MAX).trim();
  return body ? body : null;
}

/** The person's own directions, newest first. Null where the table is not there yet. */
export async function readOwnDirections(admin: SupabaseClient, investigatorId: string): Promise<Direction[] | null> {
  const { data, error } = await admin.from(TABLE).select("id, body, shared, created_at").eq("investigator_id", investigatorId).is("deleted_at", null).order("created_at", { ascending: false }).limit(MAX_DIRECTIONS * 2);
  if (error) return null;
  return ((data ?? []) as Array<{ id: string; body: string; shared: boolean; created_at: string }>).map((r) => ({ id: r.id, body: r.body, shared: r.shared === true, createdAt: r.created_at }));
}

export type DirectionResult = { ok: true } | { ok: false; why: "empty" | "full" | "failed" };

/** Adds one. The same words again change whether it is shared, and add nothing. */
export async function addDirection(admin: SupabaseClient, input: { investigatorId: string; body: string; shared: boolean }): Promise<DirectionResult> {
  const body = cleanDirection(input.body);
  if (!body) return { ok: false, why: "empty" };
  const have = await readOwnDirections(admin, input.investigatorId);
  if (have === null) return { ok: false, why: "failed" };
  const same = have.find((d) => d.body.toLowerCase() === body.toLowerCase());
  if (same) {
    if (same.shared === input.shared) return { ok: true };
    const { error } = await admin.from(TABLE).update({ shared: input.shared }).eq("id", same.id).eq("investigator_id", input.investigatorId);
    return error ? { ok: false, why: "failed" } : { ok: true };
  }
  if (have.length >= MAX_DIRECTIONS) return { ok: false, why: "full" };
  const { error } = await admin.from(TABLE).insert({ investigator_id: input.investigatorId, body, shared: input.shared });
  return error ? { ok: false, why: "failed" } : { ok: true };
}

/** Shares one, or makes it private again. Only the person's own row can be named. */
export async function setDirectionShared(admin: SupabaseClient, input: { investigatorId: string; id: string; shared: boolean }): Promise<boolean> {
  const { error } = await admin.from(TABLE).update({ shared: input.shared }).eq("id", input.id).eq("investigator_id", input.investigatorId).is("deleted_at", null);
  return !error;
}

/** Removes one. It stops being shared at the same moment. */
export async function removeDirection(admin: SupabaseClient, input: { investigatorId: string; id: string; now?: Date }): Promise<boolean> {
  const { error } = await admin.from(TABLE).update({ deleted_at: (input.now ?? new Date()).toISOString(), shared: false }).eq("id", input.id).eq("investigator_id", input.investigatorId);
  return !error;
}

/**
 * For a strategist: the directions this person chose to share. Only for an
 * office that gave the person a link, and only rows that are shared and not
 * removed. A private direction is never asked for here.
 */
export async function readSharedDirections(admin: SupabaseClient, teamId: string, investigatorId: string): Promise<Array<{ body: string; on: string }>> {
  if (!(await teamHasLinked(admin, teamId, investigatorId))) return [];
  const { data, error } = await admin.from(TABLE).select("body, created_at").eq("investigator_id", investigatorId).eq("shared", true).is("deleted_at", null).order("created_at", { ascending: false }).limit(MAX_DIRECTIONS);
  if (error) return [];
  return ((data ?? []) as Array<{ body: string; created_at: string }>).map((r) => ({ body: r.body, on: r.created_at }));
}
