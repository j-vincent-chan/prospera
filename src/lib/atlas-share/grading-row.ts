/**
 * Builds one person's row for the dated copy grading reads (table
 * fit_atlas_records) from Prospera's copy of Atlas as it is now.
 *
 * Kept apart from fit-records.ts, which a browser bundle reaches through the
 * eligibility screen: this file reads whole people and hashes text, and only
 * scripts call it.
 */
import { createHash } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { atlasSearchText, buildAtlasAwardRecords, buildAtlasPublicRecords, type AtlasGradingRow } from "@/lib/atlas-share/fit-records";
import { readAtlasPerson, shownPapers, sortGrants, sortPapers, sortTrials } from "@/lib/atlas-share/people";

/** The hash a search vector is filed under (the same sha1 the embedding store uses). */
export const searchHash = (text: string) => createHash("sha1").update(text).digest("hex");

/**
 * One person's row for the dated copy, built from Prospera's copy of Atlas
 * as it is now. Null for someone Atlas does not have. It reads; it does not
 * store: `scripts/fit-evidence-switch.ts refresh` decides when a row is
 * replaced, because replacing it re-grades that person's pairs.
 */
export async function buildAtlasGradingRow(db: SupabaseClient, investigatorId: string, generation: number | null = null): Promise<AtlasGradingRow | null> {
  const answer = await readAtlasPerson(db, investigatorId);
  if (answer.state !== "ready") return null;
  const person = answer.person;
  const [{ records, limited }, awards] = await Promise.all([buildAtlasPublicRecords(db, investigatorId), buildAtlasAwardRecords(db, investigatorId)]);
  const search_text = atlasSearchText({ profile: person.profile, themes: person.themes, papers: sortPapers(shownPapers(person.papers)), grants: sortGrants(person.grants), trials: sortTrials(person.trials) });
  return { investigator_id: investigatorId, person_id: person.summary.person_id, records, limited, awards, search_text, search_hash: searchHash(search_text), atlas_generation: generation };
}
