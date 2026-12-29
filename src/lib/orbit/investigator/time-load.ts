/**
 * The person's own grants, for the chart on their Today (investigator plan,
 * step 5). Server only, and read only.
 *
 * They are read from Prospera's copy of Atlas, with the corrections the
 * person made under this office laid over them, which is what the office's
 * profile of the person shows: so a grant's end date is the same on both.
 * The person comes from the account's stored row and nothing in the request.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PagePerson } from "@/lib/orbit/links/account";
import { readAtlasGrants, type GrantsAnswer } from "@/lib/orbit/people/atlas-source";
import type { ResearchRecord } from "@/lib/orbit/people/research";
import { recordOn } from "@/lib/orbit/record/on";
import { applyCorrections } from "@/lib/orbit/record/rules";
import { readTeamCorrections } from "@/lib/orbit/record/store";

const NOTHING_ELSE: Omit<ResearchRecord, "grants"> = { asOf: null, profile: { degrees: null, title: null, department: null, brief: null, briefSource: null, profileUrl: null }, education: null, themes: [], papers: [], trials: null };

/** Never rejects: a chart without grants still answers. */
export async function loadMeGrants(admin: SupabaseClient, link: PagePerson, today: string): Promise<GrantsAnswer> {
  try {
    const [answer, made] = await Promise.all([readAtlasGrants(admin, link.investigatorId), recordOn() ? readTeamCorrections(admin, link.teamId, link.investigatorId) : Promise.resolve([])]);
    if (answer.state !== "ready" || !made.length) return answer;
    return { state: "ready", grants: applyCorrections({ ...NOTHING_ELSE, grants: answer.grants }, made, { who: null, today }).record.grants };
  } catch {
    return { state: "unavailable" };
  }
}
