/**
 * Reads the reasons behind one of a person's own matches (owner's decision,
 * 2026-12-31). Server only, and it only reads.
 *
 * The caller hands in the person and the office from a link that was already
 * accepted, and asks only for an opportunity that is on the person's own
 * pages with records of theirs cited. Nothing in the request names anyone.
 *
 * The stored reading is checked exactly as the office's panel checks it
 * (`currentReading`): written from the answer on file, for the grade that
 * answer gives, and passing every check as the checks stand today. From a
 * reading that passes, this file takes `reasons` and the titles of the
 * records they cite. The grade, the answer, the summary, what holds the
 * match back, what would change it and what the office is advised to ask
 * never leave this function.
 *
 * Null where there is nothing to show: no reading on file, one that no
 * longer fits its answer, a database without the table, or a failed read.
 * The page is then as it was before.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import "server-only";
import { loadTeamFitEngine } from "@/lib/fit/flag";
import { loadFitVerdictsForNoticeInvestigators } from "@/lib/fit/results";
import { directEvidence } from "@/lib/fit/v3/display";
import { currentReading } from "@/lib/fit/v3/readings";
import { fixtureOwnEvidence } from "@/lib/orbit/fixtures/own-evidence";
import { ownEvidence, recordOf, type OwnEvidence, type OwnEvidenceRecord } from "@/lib/orbit/investigator/evidence";
import { firstNameOf } from "@/lib/orbit/talk/words";

export const READINGS_TABLE = "fit_v3_readings";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadOwnEvidence(admin: SupabaseClient, who: { investigatorId: string; teamId: string }, opportunityId: string): Promise<OwnEvidence | null> {
  if (!UUID.test(opportunityId) || !UUID.test(who.investigatorId)) return null;
  try {
    const engine = await loadTeamFitEngine(admin, who.teamId);
    if (engine !== "fit-v3") return null;
    const [stored, person, answers] = await Promise.all([
      admin.from(READINGS_TABLE).select("of, text").eq("investigator_id", who.investigatorId).eq("opportunity_id", opportunityId).maybeSingle(),
      admin.from("investigators").select("full_name").eq("id", who.investigatorId).maybeSingle(),
      loadFitVerdictsForNoticeInvestigators(admin, opportunityId, [who.investigatorId], { engine }),
    ]);
    const name = (person.data as { full_name?: string | null } | null)?.full_name?.trim();
    if (stored.error || !stored.data || person.error || !name || !answers.available || answers.error) return null;
    const row = answers.rows.find((r) => r.investigator_id === who.investigatorId);
    const v = row ? directEvidence(row) : null;
    const reading = row && v ? currentReading(stored.data, v, row.tier) : null;
    if (!reading || !v) return null;
    const records: Record<string, OwnEvidenceRecord> = {};
    for (const [id, line] of Object.entries(v.citations ?? {})) if (typeof line === "string" && line.trim()) records[id] = recordOf(id, line);
    // The reasons, and only the reasons.
    return ownEvidence(reading.reasons, { name, first: firstNameOf(name) }, records);
  } catch {
    return null;
  }
}

/** The evidence for the page: the person's own where they are known, the invented one in fixtures mode. */
export async function loadOwnEvidenceFor(opened: { admin: SupabaseClient; link: { investigatorId: string; teamId: string } } | null, opportunityId: string): Promise<OwnEvidence | null> {
  return opened ? loadOwnEvidence(opened.admin, opened.link, opportunityId) : fixtureOwnEvidence(opportunityId);
}
