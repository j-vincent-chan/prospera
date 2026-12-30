/**
 * THE ONE PLACE where the People pages read Atlas. (The Connections maps,
 * on a person's page and under Landscape, have one place of their own:
 * `lib/orbit/connections/load.ts`. It reads the same copy.)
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
import { readAtlasPeopleList, readAtlasPerson, readAtlasPersonGrants } from "@/lib/atlas-share/people";
import { grantRowsFromAtlas, listFromAtlas, recordFromAtlas, runningFromAtlas } from "@/lib/orbit/people/atlas-map";
import type { AwardFacts } from "@/lib/orbit/people/profile";
import type { GrantRow, ListResearch, ResearchRecord } from "@/lib/orbit/people/research";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";

const warn = (what: string, e: unknown) => console.warn(`[orbit:people] ${what}: ${e instanceof Error ? e.message : String(e)}`);

export type AtlasAnswer =
  /** The copy could not be read, or has never been filled. */
  | { state: "unavailable" }
  /** Atlas does not hold this person. */
  | { state: "not_in_atlas" }
  | { state: "ready"; name: string | null; record: ResearchRecord };

/**
 * One person's research record from Atlas, by Prospera's id for them.
 *
 * Their connections are not read here. Until 2026-12-25 every visit to a
 * person's page read every pair Atlas holds to draw the map on one tab. The
 * Connections maps now have their own reader, which works everyone's
 * connections out once for each copy of Atlas and keeps the answer
 * (`lib/orbit/connections/load.ts`); it reads the same copy, and nothing
 * else.
 */
export async function readAtlasRecord(db: SupabaseClient, investigatorId: string, opts: { /** No other person is read: for the person's own page. */ alone?: boolean } = {}): Promise<AtlasAnswer> {
  try {
    const person = await (opts.alone ? readAtlasPerson(db, investigatorId, { alone: true }) : readAtlasPerson(db, investigatorId));
    if (person.state === "not_copied") return { state: "unavailable" };
    if (person.state === "not_in_atlas") return { state: "not_in_atlas" };
    return { state: "ready", name: person.person.summary.name, record: recordFromAtlas(person.person, person.asOf) };
  } catch (e) {
    warn("atlas person", e);
    return { state: "unavailable" };
  }
}

export type GrantsAnswer = { state: "unavailable" } | { state: "not_in_atlas" } | { state: "ready"; /** Null: not loaded yet, which is not the same as none. */ grants: GrantRow[] | null };

/** One person's awards alone, the same rows `readAtlasRecord` gives, for a page that shows no more than those. */
export async function readAtlasGrants(db: SupabaseClient, investigatorId: string): Promise<GrantsAnswer> {
  try {
    const answer = await readAtlasPersonGrants(db, investigatorId);
    if (answer.state === "not_copied") return { state: "unavailable" };
    if (answer.state === "not_in_atlas") return answer;
    return { state: "ready", grants: grantRowsFromAtlas(answer.checkedOn, answer.grants) };
  } catch (e) {
    warn("atlas grants", e);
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

/**
 * Everyone's awards still running, by Prospera's id for them, from the read
 * the list makes. A person with null has none loaded. Null when the copy, or
 * the awards in it, could not be read.
 */
export async function readAtlasRunning(db: SupabaseClient): Promise<Map<string, AwardFacts[] | null> | null> {
  try {
    const list = await readAtlasPeopleList(db);
    if (!list || list.people.every((p) => !p.activeAwards)) return null;
    return new Map(list.people.flatMap((row) => (row.summary.investigator_id ? [[row.summary.investigator_id, runningFromAtlas(row)] as const] : [])));
  } catch (e) {
    warn("atlas running awards", e);
    return null;
  }
}
