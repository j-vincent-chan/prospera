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
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";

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

/** A person's last funded year, and the words to show where there is none. */
export type AwardYear = { lastFundedYear: number | null; awardsWord: string };

/**
 * Everyone's last funded year from Atlas, for the screens that show only
 * that: the same figure and the same words as the People list. Look a
 * person up with `awardYearOf`. Null when the copy could not be read.
 */
export async function readAtlasAwardYears(db: SupabaseClient): Promise<Map<string, AwardYear> | null> {
  const res = await fetchAllRows<{ investigator_id: string | null; grants_checked_on: string | null; last_funded_year: number | null }>(
    async (from, to) => await db.from("atlas_people_summary").select("investigator_id, grants_checked_on, last_funded_year").order("person_id", { ascending: true }).range(from, to),
  );
  // An empty copy has never been filled: that says nothing about anyone.
  if (res.error || !res.data.length) {
    warn("atlas award years", res.error ?? "the copy is empty");
    return null;
  }
  const out = new Map<string, AwardYear>();
  for (const r of res.data) {
    if (!r.investigator_id) continue;
    out.set(r.investigator_id, r.grants_checked_on ? { lastFundedYear: r.last_funded_year, awardsWord: "None on record" } : { lastFundedYear: null, awardsWord: "Not loaded yet" });
  }
  return out;
}

/** Pure. One person's answer. Not in Atlas, not loaded, none and not readable are four different things. */
export function awardYearOf(years: ReadonlyMap<string, AwardYear> | null, investigatorId: string): AwardYear {
  if (!years) return { lastFundedYear: null, awardsWord: "Could not be read" };
  return years.get(investigatorId) ?? { lastFundedYear: null, awardsWord: "Not in Atlas yet" };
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
