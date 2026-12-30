/**
 * What the investigator's "Your record" page is built from. Server only, and
 * read only: nothing here writes.
 *
 * The person is the one a personal link or an account resolved to
 * (`PagePerson`). Their record is read from Prospera's copy of Atlas, the
 * same copy and the same reader the office's profile uses, and their own
 * corrections from the store. Nothing is read by a name, an address or any
 * part of a request.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PagePerson } from "@/lib/orbit/links/account";
import { readAtlasRecord } from "@/lib/orbit/people/atlas-source";
import type { RecordFacts } from "@/lib/orbit/record/model";
import { recordSendOn } from "@/lib/orbit/record/on";
import { readOwnCorrections } from "@/lib/orbit/record/store";

export async function loadRecordFacts(admin: SupabaseClient, link: PagePerson, today: string): Promise<RecordFacts | null> {
  const [person, team, atlas, corrections] = await Promise.all([
    admin.from("investigators").select("full_name").eq("id", link.investigatorId).is("archived_at", null).maybeSingle(),
    admin.from("teams").select("name").eq("id", link.teamId).maybeSingle(),
    readAtlasRecord(admin, link.investigatorId, { alone: true }),
    readOwnCorrections(admin, link.investigatorId),
  ]);
  const name = (person.data as { full_name: string | null } | null)?.full_name?.trim();
  if (person.error || !name) return null;
  const office = (team.data as { name: string | null } | null)?.name?.trim() || "your research development office";
  return { name, office, today, state: atlas.state, record: atlas.state === "ready" ? atlas.record : null, corrections, sendOn: recordSendOn() };
}
