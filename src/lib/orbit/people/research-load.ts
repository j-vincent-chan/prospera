/**
 * Loaders for the Atlas-style People pages (owner's request, 2026-12-24).
 * Server only, and read only: nothing here writes.
 *
 * The switch: the new pages show in fixtures mode, and on a live site only
 * where `ORBIT_PEOPLE_ATLAS=1` is set. With it unset, People is exactly as
 * it was.
 *
 * The research record comes from Atlas alone, read in one place
 * (`atlas-source.ts`). A person Atlas does not hold has no research record:
 * the page says "not in Atlas yet" and keeps what the office does for them.
 */
import "server-only";
import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_COMMUNITIES, FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { loadScopeMembers } from "@/lib/orbit/opportunities/load";
import { personHref } from "@/lib/orbit/paths";
import { readAtlasList, readAtlasRecord } from "@/lib/orbit/people/atlas-source";
import { buildResearch, listResearch, type ListResearch, type ResearchView } from "@/lib/orbit/people/research";
import { OWN_COMMUNITIES } from "@/lib/orbit/served";
import { createClient } from "@/lib/supabase/server";

/** Whether the Atlas-style People pages show. Off on a live site unless the setting is there. */
export function peopleAtlasOn(context: Pick<OrbitContext, "fixtures">, env: Record<string, string | undefined> = process.env): boolean {
  return context.fixtures ? env.ORBIT_PEOPLE_ATLAS !== "0" : env.ORBIT_PEOPLE_ATLAS === "1";
}

/**
 * One person's research pages.
 *   - "ready": Atlas holds them.
 *   - "not_in_atlas": Atlas does not, so there is no research record to show.
 *   - "unavailable": Prospera's copy of Atlas could not be read just now.
 */
export type ResearchAnswer = { state: "ready"; view: ResearchView } | { state: "not_in_atlas" } | { state: "unavailable" };

/** The address of another person's Connections tab, keeping the chosen community. */
const connectionsHref = (communitySlug: string | null) => (other: string) => `${personHref(other, communitySlug)}${communitySlug ? "&" : "?"}tab=connections`;

/** One person's research pages. The caller has already passed the gate and found the person in the directory; `name` is theirs there. */
export async function loadResearch(context: OrbitContext, id: string, name: string, communitySlug: string | null): Promise<ResearchAnswer> {
  const hrefOf = connectionsHref(communitySlug);
  if (context.fixtures) {
    const record = fixtureResearch(id, hrefOf);
    return record ? { state: "ready", view: buildResearch({ id, name, today: context.today, record }) } : { state: "not_in_atlas" };
  }
  const db = createClient();
  // A person who serves a list of communities can open only its members' pages. Everyone on the map is still named: co-authorship is on the public record.
  const open = context.ownCommunities ? await loadScopeMembers(db, context, OWN_COMMUNITIES).catch(() => new Set<string>()) : null;
  const atlas = await readAtlasRecord(db, id, { mayOpen: (other) => !open || open.has(other), hrefOf });
  if (atlas.state !== "ready") return atlas;
  return { state: "ready", view: buildResearch({ id, name, today: context.today, record: atlas.record }) };
}

/**
 * What the list shows of each person's research, by person id. A person who
 * is missing from `research` is not in Atlas. `read` is false when
 * Prospera's copy of Atlas could not be read, which the list then says.
 */
export async function loadPeopleResearch(context: OrbitContext): Promise<{ research: Map<string, ListResearch>; read: boolean }> {
  if (context.fixtures) {
    const out = new Map<string, ListResearch>();
    for (const p of FIXTURE_PEOPLE) {
      const record = fixtureResearch(p.id);
      if (record) out.set(p.id, listResearch(p.id, record, FIXTURE_COMMUNITIES.filter((c) => p.communities.includes(c.slug)).map((c) => c.label), context.today));
    }
    return { research: out, read: true };
  }
  const research = await readAtlasList(createClient(), context.today);
  return { research: research ?? new Map(), read: research != null };
}
