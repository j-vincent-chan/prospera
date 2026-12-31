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
import { fixtureCorrections } from "@/lib/orbit/fixtures/record";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { readAtlasList, readAtlasRecord, readAtlasRunning } from "@/lib/orbit/people/atlas-source";
import { readResearchOverview, readThemeWriteups } from "@/lib/orbit/people/theme-writeups-load";
import type { FingerprintPerson } from "@/lib/orbit/atlas/geometry";
import type { AwardFacts } from "@/lib/orbit/people/profile";
import { withProfileColors } from "@/lib/orbit/people/profile-colors";
import { buildResearch, listResearch, type ListResearch, type ResearchRecord, type ResearchView } from "@/lib/orbit/people/research";
import { recordOn } from "@/lib/orbit/record/on";
import { applyCorrections, type Applied } from "@/lib/orbit/record/rules";
import { readPeopleWithAwardCorrections, readTeamCorrections } from "@/lib/orbit/record/store";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";
import { createClient } from "@/lib/supabase/server";

export { peopleAtlasOn } from "@/lib/orbit/people/atlas-on";

/**
 * One person's research pages.
 *   - "ready": Atlas holds them.
 *   - "not_in_atlas": Atlas does not, so there is no research record to show.
 *   - "unavailable": Prospera's copy of Atlas could not be read just now.
 */
export type ResearchAnswer =
  | { state: "ready"; view: ResearchView; /** The person's ring in Atlas's colours, where `view` is in the profile's. */ atlasFingerprint?: FingerprintPerson; /** What the person changed on their own record page and Atlas has not taken in yet, laid over `view`. */ corrected?: Applied[] }
  | { state: "not_in_atlas" }
  | { state: "unavailable" };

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
 *
 * `correctedBy` is the person's first name. Where it is given and "Your
 * record" is on (`record/on.ts`), the corrections that person made under
 * this office's link are laid over the record, each one marked with that
 * name, and come back as `corrected`. Only this office's are read. Matching
 * is not involved: this changes what the profile shows, and nothing stored.
 */
export async function loadResearch(context: OrbitContext, id: string, name: string, opts: { colors?: "atlas" | "profile"; /** Fixtures mode only: how many invented papers the record holds. */ papers?: number | null; correctedBy?: string | null; /** Fixtures mode only: lay the invented changes over the invented record, so the marks can be looked at. */ changes?: boolean } = {}): Promise<ResearchAnswer> {
  let record: ResearchRecord;
  if (context.fixtures) {
    const invented = fixtureResearch(id, { papers: opts.papers ?? null });
    if (!invented) return { state: "not_in_atlas" };
    record = invented;
  } else {
    const db = createClient();
    // What was written for the person's themes, and the overview of them, are read beside the record, and a failed read means none.
    const [atlas, writeups, overview] = await Promise.all([readAtlasRecord(db, id), readThemeWriteups(db, id), readResearchOverview(db, id)]);
    if (atlas.state !== "ready") return atlas;
    record = { ...atlas.record, writeups, overview };
  }
  let corrected: Applied[] | undefined;
  if (opts.correctedBy && recordOn()) {
    const admin = context.fixtures ? null : createServiceRoleClient();
    const made = context.fixtures ? (opts.changes ? fixtureCorrections(id) : []) : admin ? await readTeamCorrections(admin, context.team.id, id) : [];
    const laid = applyCorrections(record, made, { who: opts.correctedBy, today: context.today });
    record = laid.record;
    corrected = laid.applied;
  }
  if (opts.colors !== "profile") return { state: "ready", view: buildResearch({ id, name, today: context.today, record }), corrected };
  return { state: "ready", view: buildResearch({ id, name, today: context.today, record: withProfileColors(record) }), atlasFingerprint: buildResearch({ id, name, today: context.today, record }).fingerprint, corrected };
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

/**
 * Everyone's awards still running, for Insights, by person id. Where a
 * person corrected an award under this office's link, the correction is laid
 * over it as on their own page (`loadResearch`), so an end date is the same
 * in both places. Someone whose corrected awards cannot be read is null, not
 * known, rather than shown with the date they corrected. Null when
 * Prospera's copy of Atlas could not be read.
 */
export async function loadRunningAwards(context: OrbitContext): Promise<Map<string, readonly AwardFacts[] | null> | null> {
  if (context.fixtures) return new Map(FIXTURE_PEOPLE.flatMap((p) => { const r = fixtureResearch(p.id); return r ? [[p.id, r.grants] as const] : []; }));
  const db = createClient();
  const running: Map<string, readonly AwardFacts[] | null> | null = await readAtlasRunning(db);
  const admin = running && recordOn() ? createServiceRoleClient() : null;
  if (!running || !admin) return running;
  const corrected = (await readPeopleWithAwardCorrections(admin, context.team.id)).filter((id) => running.has(id));
  await Promise.all(corrected.map(async (id) => {
    const [answer, made] = await Promise.all([readAtlasRecord(db, id), readTeamCorrections(admin, context.team.id, id)]);
    running.set(id, answer.state === "ready" ? applyCorrections(answer.record, made, { who: null, today: context.today }).record.grants : null);
  }));
  return running;
}
