/**
 * THE ONE PLACE where the People pages would read Atlas.
 *
 * Today it answers "not connected" for everyone, so the pages fall back to
 * Prospera's own records and say so. That is deliberate: the owner asked for
 * a placeholder (2026-12-24), and reading the Atlas copy in People waits for
 * his separate go-ahead (pull request #125 says so).
 *
 * When that go-ahead comes, this function is the whole job. Prospera already
 * keeps a copy of Atlas's read-only share in its own database
 * (`lib/atlas-share`, tables `atlas_*`), readable by a signed-in session.
 * `ResearchRecord` (`people/research.ts`) was shaped to it:
 *
 *   investigator id     atlas_person_links (investigator_id -> person_id)
 *   asOf                atlas_version.page_results_date (what Atlas's own page calls "results of")
 *   profile             atlas_profiles (degrees, title, department, research_brief, research_brief_source)
 *   education           atlas_education (label, detail, organization, years, source), by position
 *   themes              atlas_themes where is_primary (name, is_other, subjects, methods, summary, color)
 *   papers              atlas_papers + atlas_paper_themes; `papersWithThemes` in lib/atlas-share/paper-themes.ts
 *                       already joins them. author_role sole|first|last is "led". A correction notice or a
 *                       retracted paper is `uncounted`, as on Atlas's own page, which leaves both out of every count.
 *   grants              atlas_grants (status, project_end, last_funded_year, roles); null while
 *                       atlas_profiles.grants_checked_on is empty: "not loaded" is not "none"
 *   trials              atlas_trials; null while atlas_profiles.trials_checked_on is empty
 *   net                 atlas_connections (papers_together, shared_subjects) + atlas_map_positions (x, y)
 *
 * The readers to call are written and wait in pull request #127
 * (`lib/atlas-share/people.ts`, not on main when this was written):
 * `readAtlasPerson(db, investigatorId)` for one person, `readAtlasPeopleList(db)`
 * for the list (it reads no papers) and `readAtlasNetwork(db)` for the map,
 * with Atlas's own rules as pure helpers (`shownPapers`, `isLed`,
 * `sortPapers`, `sortPeople`, `pairFor`). Atlas seeds its particles from
 * `summary.case_id`, so the same should seed the drawing here.
 *
 * Rules for whoever writes it: the tables have no foreign keys between them,
 * so each is read by person_id; PostgREST returns at most 1,000 rows a call
 * (`fetchAllRows`); never call `lib/atlas-share/reader.ts` or `sync.ts` from
 * a page, since those talk to Atlas over the network.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ResearchRecord } from "@/lib/orbit/people/research";

export type AtlasAnswer = { state: "not_connected" } | { state: "not_in_atlas" } | { state: "ready"; record: ResearchRecord };

/** One person's research record from Atlas. Not connected yet: see the note above. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function readAtlasRecord(_db: SupabaseClient, _investigatorId: string): Promise<AtlasAnswer> {
  return { state: "not_connected" };
}
