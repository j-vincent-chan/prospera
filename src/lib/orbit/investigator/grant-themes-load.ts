/**
 * Reads the grant numbers each of some papers acknowledges, by PubMed
 * number. Server only, and read only. The caller has already settled whose
 * papers they are.
 *
 * Null where they cannot be read at all, which includes a database that
 * does not have the table yet: the grants are then drawn plain, and nothing
 * is said about their themes either way.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import { fixturePaperGrants } from "@/lib/orbit/fixtures/paper-grants";

export const PAPER_GRANTS_TABLE = "paper_grants";
/** How many papers one read names. */
const CHUNK = 200;
/** The most papers read for one person. */
const MOST = 3000;

export async function loadPaperGrants(admin: SupabaseClient, pmids: readonly string[]): Promise<Map<string, string[]> | null> {
  const wanted = Array.from(new Set(pmids.filter((p) => /^\d{1,12}$/.test(p)))).slice(0, MOST);
  const out = new Map<string, string[]>();
  try {
    for (let i = 0; i < wanted.length; i += CHUNK) {
      const { data, error } = await admin.from(PAPER_GRANTS_TABLE).select("pmid, grants").in("pmid", wanted.slice(i, i + CHUNK)).limit(CHUNK);
      if (error) return null;
      for (const row of (data ?? []) as Array<{ pmid: string; grants: unknown }>) out.set(row.pmid, Array.isArray(row.grants) ? row.grants.filter((g): g is string => typeof g === "string") : []);
    }
  } catch {
    return null;
  }
  return out;
}

/**
 * The grants each of the person's own papers acknowledges. `admin` is null
 * in fixtures mode, where they are invented. Never rejects.
 */
export async function loadOwnPaperGrants(admin: SupabaseClient | null, pmids: readonly string[]): Promise<Map<string, string[]> | null> {
  return admin ? loadPaperGrants(admin, pmids) : fixturePaperGrants(pmids);
}
