/**
 * "Watch this search" in the table saved searches already use (spec §3,
 * live map trap 9). Pure.
 *
 * A saved search's `state` is the classic list's filter state. The email
 * digest reads that state, and it does not know Orbit's parser. So an Orbit
 * search is stored two ways in the one row:
 *
 *   - as classic state, for every part that has a classic equivalent (the
 *     topic words, NIH and its institutes, early-career, no clinical trial),
 *     so the classic screen shows a sensible list for the same chip;
 *   - as the words that were typed, under the `orbit` key, which Orbit reads
 *     back and searches again. The classic parser ignores a key it does not
 *     know.
 *
 * Email is kept off for every search saved from Orbit. Several Orbit
 * filters (a date, an amount, a person, one per institution, a mechanism)
 * have no classic equivalent, so a digest built from the classic half alone
 * would email notices the search does not mean. Email comes back when
 * `funding-search-notification-query.ts` can apply Orbit's filters too.
 */
import { defaultFundingListClientState, nihDepartmentFilterPatch } from "@/lib/funding-opportunities/funding-list-url";
import type { ParsedSearch, SearchFilter } from "@/lib/orbit/search/parse";
import { QUERY_MAX } from "@/lib/orbit/search/query";

export const ORBIT_STATE_KEY = "orbit";
export const SAVED_QUERY_MAX = QUERY_MAX;

/** Every search saved from Orbit is saved with these, whatever is asked. */
export const ORBIT_SAVED_ALERTS = "none" as const;

/** The kinds of filter the classic state can hold. The rest live only in the typed words. */
const CLASSIC_KINDS: ReadonlySet<SearchFilter["kind"]> = new Set(["sponsor", "institute", "early", "no_trial"]);

/** Pure. The parts of a search the classic list and the email digest cannot apply, as their chip labels. */
export function orbitOnlyFilters(parsed: ParsedSearch): string[] {
  return parsed.filters.filter((f) => !CLASSIC_KINDS.has(f.kind) || (f.kind === "sponsor" && f.sponsor !== "NIH")).map((f) => f.label);
}

/** Pure. How a typed search is compared with a saved one: case and spacing do not make it a different search. */
export const queryKey = (query: string): string => query.toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ").trim();

/** Pure. The `state` stored for an Orbit search. */
export function savedStateFor(query: string, parsed: ParsedSearch): Record<string, unknown> {
  const state = defaultFundingListClientState();
  state.q = parsed.words.join(" ");
  const institutes = parsed.filters.flatMap((f) => (f.kind === "institute" ? [f.institute] : []));
  const nih = parsed.filters.some((f) => f.kind === "sponsor" && f.sponsor === "NIH");
  const otherSponsor = parsed.filters.some((f) => (f.kind === "sponsor" && f.sponsor !== "NIH") || f.kind === "foundations");
  // NIH or one of its institutes narrows the classic list to NIH, unless another sponsor widens the search past it.
  if ((nih || institutes.length) && !otherSponsor) Object.assign(state, nihDepartmentFilterPatch());
  if (institutes.length && !nih && !otherSponsor) state.rd = { ...state.rd, nihIc: institutes };
  if (parsed.filters.some((f) => f.kind === "early")) state.rd = { ...state.rd, investigatorTags: ["early_stage_investigator", "new_investigator"] };
  if (parsed.filters.some((f) => f.kind === "no_trial")) state.rd = { ...state.rd, clinicalTrialMode: "not_allowed" };
  return { ...state, [ORBIT_STATE_KEY]: { v: 1, q: query.replace(/\s+/g, " ").trim().slice(0, SAVED_QUERY_MAX) } };
}

/** Pure. The words an Orbit-saved search holds; null for a search saved in the classic screen. */
export function orbitQueryOf(state: unknown): string | null {
  if (!state || typeof state !== "object") return null;
  const orbit = (state as Record<string, unknown>)[ORBIT_STATE_KEY];
  if (!orbit || typeof orbit !== "object") return null;
  const q = (orbit as { q?: unknown }).q;
  return typeof q === "string" && q.trim() ? q.trim().slice(0, SAVED_QUERY_MAX) : null;
}

export type SavedOrbitSearch = { id: string; query: string };

/** Pure. The team's saved searches that came from Orbit, newest first as given, one for each distinct search. */
export function orbitSavedSearches(rows: ReadonlyArray<{ id: string; state: unknown }>): { orbit: SavedOrbitSearch[]; classic: number } {
  const orbit: SavedOrbitSearch[] = [];
  const seen = new Set<string>();
  let classic = 0;
  for (const row of rows) {
    const query = orbitQueryOf(row.state);
    if (query == null) {
      classic += 1;
      continue;
    }
    if (seen.has(queryKey(query))) continue;
    seen.add(queryKey(query));
    orbit.push({ id: row.id, query });
  }
  return { orbit, classic };
}
