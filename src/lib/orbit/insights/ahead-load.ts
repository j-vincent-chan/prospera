import "server-only";

/**
 * What an opened row of Ahead shows beside each name: the first sentence of
 * the plain-English reading on file, where there is one.
 *
 * It is the notice page's own reader (`loadReadings`), so a reading that is
 * missing, or was written from an answer that has since changed, gives
 * nothing. Read only when a row is opened. Nothing is written and no model is
 * called.
 */
import { fill, type Reading } from "@/lib/fit/v3/reader";
import type { OrbitContext } from "@/lib/orbit/context";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import { readDirectory } from "@/lib/orbit/landscape/load";
import { loadReadings } from "@/lib/orbit/opportunity/load";
import { firstSentences } from "@/lib/orbit/people/profile";
import { loadTeamFitEngine } from "@/lib/fit/flag";
import { createClient } from "@/lib/supabase/server";

/** By person. The whole name goes where the reading has a place for one, since several people are listed together. */
export async function loadAheadReadings(context: OrbitContext, input: { opportunityId: string; people: readonly string[] }): Promise<Record<string, string>> {
  const line = (r: Reading, name: string) => firstSentences(fill(r, { name, first: name }).answer, 1);
  if (context.fixtures) {
    const people = fixturePageFacts(input.opportunityId, { community: null, includeLeads: false })?.people ?? [];
    return Object.fromEntries(people.flatMap((p) => (p.reading && input.people.includes(p.id) ? [[p.id, line(p.reading, p.name)]] : [])));
  }
  const db = createClient();
  const [engine, directory] = await Promise.all([loadTeamFitEngine(db, context.team.id), readDirectory(db)]);
  const names = new Map((directory?.people ?? []).map((p) => [p.id, p.fullName]));
  const readings = await loadReadings(db, input.opportunityId, input.people, engine);
  return Object.fromEntries(Array.from(readings).flatMap(([id, r]) => (names.has(id) ? [[id, line(r, names.get(id)!)]] : [])));
}
