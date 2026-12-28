/**
 * The two reads the redesigned profile adds to a person's page (profile
 * plan, step 1). Server only, and read only: nothing here writes, sends or
 * calls a model.
 *
 *   - the stored plain-English reading behind "What they bring" and "Ask
 *     first". A reading is shown only where it was written from exactly the
 *     answer on file and still passes every check (`currentReading`), which
 *     is the rule the Evidence panel keeps. The check needs the stored
 *     answer, which is large, so the listed notices are tried in order and
 *     the reading stops at the first one that may be shown;
 *   - how many notices were read against the person's record: a count, with
 *     no rows.
 *
 * Both degrade to "nothing": the page then falls back to the record itself
 * for "What they bring", leaves "Ask first" out, and names no count.
 */
import "server-only";
import { loadTeamFitEngine } from "@/lib/fit/flag";
import { loadFitVerdictsForNoticeInvestigators } from "@/lib/fit/results";
import { directEvidence } from "@/lib/fit/v3/display";
import type { Reading } from "@/lib/fit/v3/reader";
import { currentReading } from "@/lib/fit/v3/readings";
import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_MATCHES } from "@/lib/orbit/fixtures/data";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import type { PersonPage } from "@/lib/orbit/people/model";
import { MOST_READINGS } from "@/lib/orbit/people/profile-rules";
import { createClient } from "@/lib/supabase/server";

export { profileV2On } from "@/lib/orbit/people/profile-on";

export type ProfileExtras = {
  /** Readings that may be shown, by notice. At most the first one in the list's order. */
  readings: Map<string, Reading>;
  /** How many notices were read against the person's record. Null where that could not be counted. */
  read: number | null;
};

const warn = (what: string, message: string) => console.warn(`[orbit:profile] ${what}: ${message}`);

export async function loadProfileExtras(context: OrbitContext, page: Pick<PersonPage, "id" | "open" | "matching">): Promise<ProfileExtras> {
  const readings = new Map<string, Reading>();
  const listed = page.open.rows.map((r) => r.opportunityId);

  if (context.fixtures) {
    for (const id of listed) {
      const reading = fixturePageFacts(id, { community: null, includeLeads: true })?.people.find((p) => p.id === page.id)?.reading;
      if (reading) {
        readings.set(id, reading);
        break;
      }
    }
    return { readings, read: FIXTURE_MATCHES.filter((m) => m.personId === page.id).length };
  }

  if (page.matching !== "ready") return { readings, read: null };
  let read: number | null = null;
  try {
    const db = createClient();
    const engine = await loadTeamFitEngine(db, context.team.id);
    // Readings and this count exist only for the current engine.
    if (engine !== "fit-v3") return { readings, read };

    const [stored, counted] = await Promise.all([
      listed.length ? db.from("fit_v3_readings").select("opportunity_id, of, text").eq("investigator_id", page.id).in("opportunity_id", listed).limit(listed.length) : Promise.resolve({ data: [], error: null }),
      db.from("fit_v3_ranked").select("opportunity_id", { count: "exact", head: true }).eq("investigator_id", page.id),
    ]);
    if (counted.error) warn("notices read", counted.error.message);
    else read = counted.count ?? null;
    if (stored.error) warn("readings", stored.error.message);

    const byNotice = new Map(((stored.data ?? []) as Array<{ opportunity_id: string; of: string; text: unknown }>).map((r) => [r.opportunity_id, r] as const));
    let tried = 0;
    for (const id of listed) {
      const row = byNotice.get(id);
      if (!row) continue;
      if (tried++ >= MOST_READINGS) break;
      const answers = await loadFitVerdictsForNoticeInvestigators(db, id, [page.id], { engine });
      if (!answers.available || answers.error) break;
      const answer = answers.rows[0];
      const reading = answer ? currentReading(row, directEvidence(answer), answer.tier) : null;
      if (reading) {
        readings.set(id, reading);
        break;
      }
    }
  } catch (e) {
    warn("extras", e instanceof Error ? e.message : String(e));
  }
  return { readings, read };
}
