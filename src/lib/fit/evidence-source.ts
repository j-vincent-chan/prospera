/**
 * Where pair-fit grading reads an investigator's public records from.
 *
 * "prospera" is Prospera's own evidence tables. "atlas" is Prospera's copy
 * of Atlas (`atlas_*`). It is one setting for the whole database (table
 * `fit_evidence_source`), because Fit-v3's grades are shared by every team
 * and each is tied to the exact text it was given.
 *
 * The one rule that matters here: a run must never see two answers. A grade
 * is found again by a fingerprint of its text, so a run that read "atlas"
 * for some people and fell back to "prospera" for others would set aside
 * grades that are still good. So:
 *   - the table not being there yet (migration not applied) means
 *     "prospera", which is what grading read before the setting existed;
 *   - any other failure to read it throws. It never falls back.
 * The answer is remembered for a short while per database client, so the
 * hundred-odd reads of one run agree and cost one query.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { FLAG_UNAVAILABLE } from "@/lib/fit/flag";

export const FIT_EVIDENCE_SOURCES = ["prospera", "atlas"] as const;
export type FitEvidenceSource = (typeof FIT_EVIDENCE_SOURCES)[number];
export const DEFAULT_FIT_EVIDENCE_SOURCE: FitEvidenceSource = "prospera";

const REMEMBER_MS = 60_000;
const remembered = new WeakMap<object, { at: number; value: Promise<FitEvidenceSource> }>();

async function read(db: SupabaseClient): Promise<FitEvidenceSource> {
  const { data, error } = await db.from("fit_evidence_source").select("source").maybeSingle();
  if (error) {
    if (FLAG_UNAVAILABLE.test(error.message)) return DEFAULT_FIT_EVIDENCE_SOURCE;
    throw Error("Could not read where grading takes its records from. Nothing was graded.");
  }
  const value = (data as { source?: unknown } | null)?.source;
  if (value == null) return DEFAULT_FIT_EVIDENCE_SOURCE;
  if (value === "prospera" || value === "atlas") return value;
  throw Error(`Unknown grading evidence source "${String(value)}". Nothing was graded.`);
}

/** The setting, read once a minute per database client. Throws when it cannot be read; see the top of the file. */
export function loadFitEvidenceSource(db: SupabaseClient, now: () => number = Date.now): Promise<FitEvidenceSource> {
  const hit = remembered.get(db);
  if (hit && now() - hit.at < REMEMBER_MS) return hit.value;
  const value = read(db);
  remembered.set(db, { at: now(), value });
  // A failed read is not remembered: the next call asks again.
  value.catch(() => remembered.delete(db));
  return value;
}

/**
 * For scripts only: make this one database client answer `source`, whatever
 * the setting says, for as long as the client lives. It is how a re-grade is
 * prepared from Atlas's records before the setting is switched. Never call
 * it from a page, a route or a cron job: those read the setting.
 */
export function pinFitEvidenceSource(db: SupabaseClient, source: FitEvidenceSource): void {
  remembered.set(db, { at: Number.POSITIVE_INFINITY, value: Promise.resolve(source) });
}
