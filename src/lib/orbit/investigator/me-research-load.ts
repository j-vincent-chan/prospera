/**
 * The person's own research record, for My research (investigator plan, step
 * 6). Server only, and read only.
 *
 * It is the record the office's profile of the person shows: Prospera's
 * copy of Atlas, with the corrections the person made under this office
 * laid over it. Who they are connected with is not asked for. The person
 * comes from the account's stored row and nothing in the request.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RecordAnswer } from "@/lib/orbit/investigator/me-research";
import type { PagePerson } from "@/lib/orbit/links/account";
import { readAtlasRecord } from "@/lib/orbit/people/atlas-source";
import { readThemeWriteups } from "@/lib/orbit/people/theme-writeups-load";
import { recordOn } from "@/lib/orbit/record/on";
import { applyCorrections } from "@/lib/orbit/record/rules";
import { readTeamCorrections } from "@/lib/orbit/record/store";

/** Never rejects: a page without the record still shows the person's own words. */
export async function loadMeRecord(admin: SupabaseClient, link: PagePerson, today: string): Promise<RecordAnswer> {
  try {
    const [answer, made, writeups] = await Promise.all([readAtlasRecord(admin, link.investigatorId, { alone: true }), recordOn() ? readTeamCorrections(admin, link.teamId, link.investigatorId) : Promise.resolve([]), readThemeWriteups(admin, link.investigatorId)]);
    if (answer.state !== "ready") return answer;
    const record = { ...answer.record, writeups };
    return { state: "ready", record: made.length ? applyCorrections(record, made, { who: null, today }).record : record };
  } catch {
    return { state: "unavailable" };
  }
}
