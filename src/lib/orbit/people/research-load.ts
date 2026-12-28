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
import { readAtlasList, readAtlasRecord } from "@/lib/orbit/people/atlas-source";
import type { FingerprintPerson } from "@/lib/orbit/atlas/geometry";
import { withProfileColors } from "@/lib/orbit/people/profile-colors";
import { buildResearch, listResearch, type ListResearch, type ResearchRecord, type ResearchView } from "@/lib/orbit/people/research";
import { createClient } from "@/lib/supabase/server";

export { peopleAtlasOn } from "@/lib/orbit/people/atlas-on";

/**
 * One person's research pages.
 *   - "ready": Atlas holds them.
 *   - "not_in_atlas": Atlas does not, so there is no research record to show.
 *   - "unavailable": Prospera's copy of Atlas could not be read just now.
 */
export type ResearchAnswer = { state: "ready"; view: ResearchView; /** The person's ring in Atlas's own colours, where `view` is in the profile's. */ atlasFingerprint?: FingerprintPerson } | { state: "not_in_atlas" } | { state: "unavailable" };

/**
 * One person's research pages. The caller has already passed the gate and
 * found the person in the directory; `name` is theirs there. The person's
 * Connections map is read apart (`lib/orbit/connections/load.ts`), and only
 * when that tab is opened.
 *
 * `colors: "profile"` is the redesigned profile's: the person's themes take
 * the four theme colours of their own page (`profile-colors.ts`). The ring
 * in Atlas's colours comes back beside it for the Connections map, where
 * people are compared and each field keeps Atlas's colour.
 */
export async function loadResearch(context: OrbitContext, id: string, name: string, opts: { colors?: "atlas" | "profile"; /** Fixtures mode only: how many invented papers the record holds. */ papers?: number | null } = {}): Promise<ResearchAnswer> {
  let record: ResearchRecord;
  if (context.fixtures) {
    const invented = fixtureResearch(id, { papers: opts.papers ?? null });
    if (!invented) return { state: "not_in_atlas" };
    record = invented;
  } else {
    const atlas = await readAtlasRecord(createClient(), id);
    if (atlas.state !== "ready") return atlas;
    record = atlas.record;
  }
  if (opts.colors !== "profile") return { state: "ready", view: buildResearch({ id, name, today: context.today, record }) };
  return { state: "ready", view: buildResearch({ id, name, today: context.today, record: withProfileColors(record) }), atlasFingerprint: buildResearch({ id, name, today: context.today, record }).fingerprint };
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
