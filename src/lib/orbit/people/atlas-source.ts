/**
 * THE ONE PLACE where the People pages read Atlas.
 *
 * Atlas is the only source of a person's research record (owner,
 * 2026-12-24: "Prospera should not have its own data. It should always sync
 * with Atlas"). Prospera keeps a copy of Atlas's read-only share in its own
 * database (`lib/atlas-share`, tables `atlas_*`), refreshed once a day, and
 * these functions read that copy and nothing else. They never contact Atlas
 * (`reader.ts` and `sync.ts` do that, and no page calls them), and they
 * never write.
 *
 * A person Atlas does not hold answers "not_in_atlas": the page then says so
 * and shows no research record. A copy that cannot be read answers
 * "unavailable", which is not the same thing and is worded differently.
 *
 * `atlas-map.ts` shapes the rows; this file only fetches them.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { readAtlasNetwork, readAtlasPeopleList, readAtlasPerson } from "@/lib/atlas-share/people";
import { listFromAtlas, recordFromAtlas } from "@/lib/orbit/people/atlas-map";
import type { ListResearch, ResearchRecord } from "@/lib/orbit/people/research";

const warn = (what: string, e: unknown) => console.warn(`[orbit:people] ${what}: ${e instanceof Error ? e.message : String(e)}`);

export type AtlasAnswer =
  /** The copy could not be read, or has never been filled. */
  | { state: "unavailable" }
  /** Atlas does not hold this person. */
  | { state: "not_in_atlas" }
  | { state: "ready"; name: string | null; record: ResearchRecord };

export type AtlasLinks = { mayOpen: (investigatorId: string) => boolean; hrefOf: (investigatorId: string) => string | null };

/** One person's research record from Atlas, by Prospera's id for them. */
export async function readAtlasRecord(db: SupabaseClient, investigatorId: string, links: AtlasLinks): Promise<AtlasAnswer> {
  try {
    // The map is decoration beside lists that say the same in words: a page without it is still whole.
    const [person, network] = await Promise.all([
      readAtlasPerson(db, investigatorId),
      readAtlasNetwork(db).catch((e: unknown) => {
        warn("atlas map", e);
        return null;
      }),
    ]);
    if (person.state === "not_copied") return { state: "unavailable" };
    if (person.state === "not_in_atlas") return { state: "not_in_atlas" };
    const map = network ? { people: network.people, positions: network.positions, connections: network.connections, ...links } : null;
    return { state: "ready", name: person.person.summary.name, record: recordFromAtlas(person.person, person.asOf, map) };
  } catch (e) {
    warn("atlas person", e);
    return { state: "unavailable" };
  }
}

/** What the People list shows of everyone Atlas holds, by Prospera's id for them. Null when the copy could not be read. No paper is read. */
export async function readAtlasList(db: SupabaseClient, today: string): Promise<Map<string, ListResearch> | null> {
  try {
    const list = await readAtlasPeopleList(db);
    if (!list) return null;
    const out = new Map<string, ListResearch>();
    for (const row of list.people) if (row.summary.investigator_id) out.set(row.summary.investigator_id, listFromAtlas(row, today));
    return out;
  } catch (e) {
    warn("atlas list", e);
    return null;
  }
}
