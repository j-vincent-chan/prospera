/**
 * Which papers on a person's UCSF Profiles page may be taken as theirs.
 *
 * Profiles fills a page by matching names, so it lists other people's papers
 * under someone who shares their name. Being listed is therefore not enough.
 * A listed paper counts as the person's when one of these also holds:
 *   - they claimed it on Profiles;
 *   - Atlas, which checks authorship separately, accepts it for them.
 *
 * Any other listed paper waits as a name-only, unverified row. Three things
 * can still verify it: the PubMed step, when the author entry carries a UCSF
 * affiliation; the person's ORCID record; or someone confirming it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type ListedPaper = { pmid: string; claimed: boolean };
export type Vouch = "claimed" | "atlas";

const CHUNK = 100;

/**
 * Of these papers, the ones Atlas accepts for this person. Someone Atlas does
 * not have, and a copy that cannot be read, both give none: the papers wait,
 * and the next refresh asks again.
 */
export async function acceptedByAtlas(db: SupabaseClient, investigatorId: string, pmids: string[]): Promise<Set<string>> {
  const accepted = new Set<string>();
  if (!pmids.length) return accepted;
  const { data: link, error } = await db.from("atlas_person_links").select("person_id").eq("investigator_id", investigatorId).maybeSingle();
  const personId = (link as { person_id?: string } | null)?.person_id;
  if (error || !personId) return accepted;
  for (let i = 0; i < pmids.length; i += CHUNK) {
    const { data } = await db.from("atlas_papers").select("pmid").eq("person_id", personId).in("pmid", pmids.slice(i, i + CHUNK));
    for (const row of (data ?? []) as Array<{ pmid: string | number }>) accepted.add(String(row.pmid));
  }
  return accepted;
}

/** The listed papers something besides the listing vouches for, and what does. A paper not in the map waits. */
export async function vouchedPapers(db: SupabaseClient, investigatorId: string, listed: readonly ListedPaper[]): Promise<Map<string, Vouch>> {
  const vouched = new Map<string, Vouch>();
  for (const p of listed) if (p.claimed) vouched.set(p.pmid, "claimed");
  const unclaimed = Array.from(new Set(listed.map((p) => p.pmid))).filter((pmid) => !vouched.has(pmid));
  for (const pmid of await acceptedByAtlas(db, investigatorId, unclaimed)) vouched.set(pmid, "atlas");
  return vouched;
}

/** How a newly listed paper is stored. `name_only` rather than `profiles` when it waits: the PubMed step leaves `profiles` rows as they are, and must be free to verify this one. */
export function listedIdentity(profileUrl: string, vouch: Vouch | undefined) {
  return vouch
    ? {
        identity_method: "profiles" as const,
        identity_status: "verified" as const,
        match_confidence: "high" as const,
        provenance_note: `Listed on ${profileUrl}, ${vouch === "claimed" ? "claimed there by the person" : "accepted by Atlas"}`,
      }
    : {
        identity_method: "name_only" as const,
        identity_status: "unverified" as const,
        match_confidence: "medium" as const,
        provenance_note: `Listed on ${profileUrl}, not claimed there`,
      };
}

/** What a refresh kept about the listing, read back. Rows written before claims were kept count nothing as claimed. */
export function listedFromMeta(meta: unknown): ListedPaper[] {
  const m = (meta ?? {}) as { pmids?: unknown; claimed_pmids?: unknown };
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : []);
  const claimed = new Set(strings(m.claimed_pmids));
  return strings(m.pmids).map((pmid) => ({ pmid, claimed: claimed.has(pmid) }));
}
