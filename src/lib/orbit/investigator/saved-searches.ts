/**
 * The searches an investigator asked Prospera to keep (owner's request,
 * 2026-12-31). Server only, with the service-role client: the table has no
 * policy.
 *
 * A saved search is private. The person sees their own; no office, export
 * or matching step reads them, and someone looking at their pages is given
 * none. The one other reader is the alert job (`search-alerts/run.ts`),
 * which writes to the person alone.
 *
 *   - Every read and write is filtered by the investigator the caller
 *     resolved from an account or a link. No function takes a person from a
 *     request.
 *   - Nothing here logs the words of a search.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { QUERY_MAX } from "@/lib/orbit/search/query";

export const SAVED_SEARCHES_TABLE = "investigator_saved_searches";
/** The most one person keeps. */
export const SAVED_SEARCH_MAX = 12;

export type SavedSearch = { id: string; query: string; /** Email them when a new notice answers it. */ email: boolean };

type Row = { id: string; query: string; email_alerts: boolean };
const shown = (r: Row): SavedSearch => ({ id: r.id, query: r.query, email: r.email_alerts });

/** Pure. The words as they are kept: one space between them, none around them, and no longer than a search may be. */
export const savedWords = (raw: string): string => raw.replace(/\s+/g, " ").trim().slice(0, QUERY_MAX);

/** The person's own, the newest first. Null where they could not be read, which includes a database without the table: saving is then not offered. */
export async function readOwnSavedSearches(admin: SupabaseClient, investigatorId: string): Promise<SavedSearch[] | null> {
  try {
    const { data, error } = await admin.from(SAVED_SEARCHES_TABLE).select("id, query, email_alerts").eq("investigator_id", investigatorId).order("created_at", { ascending: false }).limit(SAVED_SEARCH_MAX);
    return error ? null : ((data ?? []) as Row[]).map(shown);
  } catch {
    return null;
  }
}

export type SaveAnswer = { ok: true; search: SavedSearch } | { ok: false; why: "empty" | "full" | "failed" };

/** Keeps the words. The same words a second time give back the search already kept. */
export async function saveSearch(admin: SupabaseClient, investigatorId: string, raw: string): Promise<SaveAnswer> {
  const query = savedWords(raw);
  if (!query) return { ok: false, why: "empty" };
  const have = await readOwnSavedSearches(admin, investigatorId);
  if (!have) return { ok: false, why: "failed" };
  const same = have.find((s) => s.query.toLowerCase() === query.toLowerCase());
  if (same) return { ok: true, search: same };
  if (have.length >= SAVED_SEARCH_MAX) return { ok: false, why: "full" };
  const { data, error } = await admin.from(SAVED_SEARCHES_TABLE).insert({ investigator_id: investigatorId, query, email_alerts: true }).select("id, query, email_alerts").maybeSingle();
  return error || !data ? { ok: false, why: "failed" } : { ok: true, search: shown(data as Row) };
}

export async function removeSavedSearch(admin: SupabaseClient, investigatorId: string, id: string): Promise<boolean> {
  const { error } = await admin.from(SAVED_SEARCHES_TABLE).delete().eq("investigator_id", investigatorId).eq("id", id);
  return !error;
}

/** Email on, or off. Turning it on starts from now: what arrived while it was off is not sent. */
export async function setSavedSearchEmail(admin: SupabaseClient, investigatorId: string, id: string, email: boolean, now: Date): Promise<boolean> {
  const { error } = await admin.from(SAVED_SEARCHES_TABLE).update({ email_alerts: email, ...(email ? { notified_through: now.toISOString() } : {}) }).eq("investigator_id", investigatorId).eq("id", id);
  return !error;
}
