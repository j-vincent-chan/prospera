"use server";

/**
 * The writes on Orbit's Opportunities screen (spec §3).
 *
 * Each one goes through the action the classic Funding Notices screen
 * already uses, so there is one set of facts: a search watched here is a
 * saved search there, and a watch set here is the watch shown there. Those
 * actions also revalidate what the classic screens read.
 *
 * Every action here is wrapped with `orbitAction` (fixtures mode answers and
 * stops, before any session is read) and passes `requireOrbit` (a member of
 * a team that has Orbit turned on).
 */
import { z } from "zod";
import { deleteSavedSearchV2Action, saveSearchV2Action, setWatchAction } from "@/app/actions/opportunity-actions";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { fetchSavedFundingSearchesForTeam } from "@/lib/funding-opportunities/saved-funding-search-query";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { getCatalogIndex } from "@/lib/orbit/opportunities/cached-catalog";
import { loadSearchPeople } from "@/lib/orbit/opportunities/load";
import { ORBIT_SAVED_ALERTS, orbitOnlyFilters, orbitQueryOf, orbitSavedSearches, queryKey, savedStateFor } from "@/lib/orbit/opportunities/saved";
import { requireOrbit } from "@/lib/orbit/require-orbit";
import { parseSearch } from "@/lib/orbit/search/parse";
import { QUERY_MAX } from "@/lib/orbit/search/query";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const uuid = z.string().uuid();
const watchSearchInput = z.object({ query: z.string().trim().min(1, "Type a search first.").max(QUERY_MAX) });

const watchSearch = orbitAction(async (input: { query: string }): Promise<Result<{ id: string; already: boolean; emailOff: true; orbitOnly: string[] }>> => {
  const parsed = watchSearchInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid search." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { admin, actor } = guard;
  const query = parsed.data.query.replace(/\s+/g, " ");

  // The search is understood again here, on the server, from the words alone: nothing the browser says it means is trusted.
  const [index, people] = await Promise.all([getCatalogIndex("current", isoToday()), loadSearchPeople(admin)]);
  const understood = parseSearch(query, { today: isoToday(), facets: index.facets, people, isCatalogWord: index.hasWord });
  const orbitOnly = orbitOnlyFilters(understood);

  // Watching the same search twice keeps one row: a second click, or a second person, gets the first one back.
  const existing = await fetchSavedFundingSearchesForTeam(admin, actor.teamId, 200);
  if (existing.error) return { ok: false, error: existing.error };
  const already = orbitSavedSearches(existing.rows).orbit.find((s) => queryKey(s.query) === queryKey(query));
  if (already) return { ok: true, id: already.id, already: true, emailOff: true, orbitOnly };

  const saved = await saveSearchV2Action({ name: query.slice(0, 120), state: savedStateFor(query, understood), visibility: "team", alerts: ORBIT_SAVED_ALERTS, includeForecasted: false, communityId: null });
  if (!saved.ok) return saved;
  return { ok: true, id: saved.id, already: false, emailOff: true, orbitOnly };
});

const stopWatchingSearch = orbitAction(async (input: { id: string }): Promise<Result> => {
  if (!uuid.safeParse(input?.id).success) return { ok: false, error: "Invalid search." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { admin, actor } = guard;
  // Only a search that was saved from Orbit can be removed from Orbit. One saved in the classic screen is managed there.
  const { data, error } = await admin.from("saved_funding_searches").select("state").eq("id", input.id).eq("team_id", actor.teamId).maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "Search not found." };
  if (orbitQueryOf((data as { state: unknown }).state) == null) return { ok: false, error: "This search was saved in classic Prospera. Remove it there." };
  return deleteSavedSearchV2Action({ id: input.id });
});

const watchOpportunity = orbitAction(async (input: { opportunityId: string; watching: boolean }): Promise<Result> => {
  const parsed = z.object({ opportunityId: uuid, watching: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid opportunity." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  return setWatchAction({ opportunityIds: [parsed.data.opportunityId], watching: parsed.data.watching });
});

/** "Watch this search": saves it for the team, with email off. Saving a search that is already watched changes nothing. */
export async function watchSearchAction(input: { query: string }): Promise<Result<{ id: string; already: boolean; emailOff: true; orbitOnly: string[] }> | FixturesResult> {
  return watchSearch(input);
}

/** "Stop watching" a search that was saved from Orbit. */
export async function stopWatchingSearchAction(input: { id: string }): Promise<Result | FixturesResult> {
  return stopWatchingSearch(input);
}

/** Watch a notice, or stop: the team's watch, the one the classic screens show. */
export async function watchOpportunityAction(input: { opportunityId: string; watching: boolean }): Promise<Result | FixturesResult> {
  return watchOpportunity(input);
}
