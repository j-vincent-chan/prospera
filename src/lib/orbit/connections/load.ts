/**
 * Reads for the Connections maps. Server only, and read only: nothing here
 * writes, sends, or calls a model.
 *
 * Both maps are drawn from one small pack of facts (`pack.ts`): everyone
 * Atlas holds, what joins each pair, and the groups they fall into. The pack
 * is the same for every viewer, so it is worked out once for each copy of
 * Atlas and kept for a day. Working it out reads about thirty pages of
 * Prospera's copy; reading it back is one lookup. Until 2026-12-25 every
 * visit to a person's page read every pair Atlas holds, some thirteen
 * thousand rows, to draw the old map.
 *
 * What differs by viewer is made for each request and never cached: which
 * communities their picker offers, who belongs to each, and whose page they
 * may open. A person who serves a list of communities can open only its
 * members' pages. Everyone on the map is still named: co-authorship is on
 * the public record.
 *
 * Like `people/atlas-source.ts`, this reads Prospera's copy of Atlas and
 * nothing else. It never contacts Atlas.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import { readAtlasAsOf, readAtlasNetworkRows, readAtlasPair } from "@/lib/atlas-share/people";
import { netInputFromAtlas } from "@/lib/orbit/connections/from-atlas";
import type { MapCommunity, MapScope } from "@/lib/orbit/connections/model";
import { buildPack, type Pack, type PackPerson } from "@/lib/orbit/connections/pack";
import { EMPTY_PAIR, pairEvidence, type PairEvidence } from "@/lib/orbit/connections/pair";
import { togetherOf, type Together } from "@/lib/orbit/connections/together";
import type { OrbitContext } from "@/lib/orbit/context";
import { fixtureAtlasId, fixtureNetCommunities, fixtureNetInput, fixturePairRows } from "@/lib/orbit/fixtures/connections";
import { FIXTURE_COMMUNITIES } from "@/lib/orbit/fixtures/data";
import { FIXTURE_ATLAS_AS_OF } from "@/lib/orbit/fixtures/research";
import { loadMembers } from "@/lib/orbit/opportunities/load";
import { connectionsHref } from "@/lib/orbit/paths";
import { peopleAtlasOn } from "@/lib/orbit/people/atlas-on";
import { scopeCommunity } from "@/lib/orbit/served";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";
import { createClient } from "@/lib/supabase/server";

const DAY_SECONDS = 24 * 60 * 60;

/** Changes whenever the pack's shape or its rules do, so new code never reads a pack an older version kept. */
export const PACK_REVISION = "1";

const NO_SERVICE_CLIENT = "no service-role client";

const warn = (what: string, e: unknown): null => {
  console.warn(`[orbit:connections] ${what}: ${e instanceof Error ? e.message : String(e)}`);
  return null;
};

/**
 * What both maps are drawn from, and what this viewer may see and open. The
 * pack here is the one the browser is given: see `forBrowser`.
 */
export type ConnectionsData = { pack: Pack; scope: MapScope };

/**
 *   - "ready": the maps can be drawn.
 *   - "off": the Atlas pages are not switched on for this site.
 *   - "unavailable": Prospera's copy of Atlas could not be read, or has never been filled.
 */
export type ConnectionsAnswer = { state: "ready"; data: ConnectionsData } | { state: "off" } | { state: "unavailable" };

async function packFrom(db: SupabaseClient): Promise<Pack | null> {
  const rows = await readAtlasNetworkRows(db);
  if (!rows) return null;
  return buildPack(netInputFromAtlas({ ...rows, resultsDate: rows.asOf.resultsDate }), { generation: rows.asOf.generation, resultsDate: rows.asOf.resultsDate });
}

/**
 * The pack for one copy of Atlas, kept for a day. The copy's number is part
 * of what it is kept under, so the day Atlas is copied again the maps are
 * worked out again. A request's own database client cannot be kept across
 * requests, so the kept read uses the service-role client; a read that
 * failed throws, and so is not kept.
 */
const keptPack = (generation: number) =>
  unstable_cache(
    async (): Promise<Pack> => {
      const admin = createServiceRoleClient();
      if (!admin) throw new Error(NO_SERVICE_CLIENT);
      const pack = await packFrom(admin);
      if (!pack) throw new Error("the copy of Atlas is empty");
      return pack;
    },
    ["orbit-connections-pack", PACK_REVISION, String(generation)],
    { revalidate: DAY_SECONDS },
  );

/** The pack, or null when the copy could not be read or has never been filled. */
export async function readPack(db: SupabaseClient): Promise<Pack | null> {
  let generation: number;
  try {
    const asOf = await readAtlasAsOf(db);
    if (!asOf) return null;
    generation = asOf.generation;
  } catch (e) {
    return warn("how fresh the copy is", e);
  }
  try {
    return await keptPack(generation)();
  } catch (e) {
    // A read that failed is not tried a second time with another client: that would double the load on a database that is already slow.
    if (!(e instanceof Error) || e.message !== NO_SERVICE_CLIENT) return warn("the pack", e);
  }
  return packFrom(db).catch((e: unknown) => warn("the pack", e));
}

/** Who is on the map, in its order: their Atlas id and Prospera's id for them. The pack keeps people as short rows. */
export const peopleOf = (pack: Pack): Array<{ id: string; investigatorId: string | null }> => pack.people.map(([id, , investigatorId]) => ({ id, investigatorId }));

/**
 * The pack as the browser is given it. Prospera's own ids for people stay on
 * the server: the browser never uses them (whose page can be opened is in
 * the scope's links), and someone who serves a list of communities has no
 * call to hold the ids of people outside it.
 */
export const forBrowser = (pack: Pack): Pack => ({ ...pack, people: pack.people.map(([id, name, , role]): PackPerson => [id, name, null, role]) });

export { connectionsHref };

/** Pure. What one viewer is offered, from who belongs to each of their communities. `members[k]` holds the investigator ids of `communities[k]`. */
export function scopeOf(
  people: ReadonlyArray<{ investigatorId: string | null }>,
  context: Pick<OrbitContext, "communities" | "ownCommunities">,
  members: ReadonlyArray<ReadonlySet<string>>,
  communitySlug: string | null,
  hrefOf: (investigatorId: string) => string,
): MapScope {
  const communities: MapCommunity[] = context.communities.map((c, k) => ({ id: c.slug, name: c.label, members: people.map((p) => p.investigatorId != null && Boolean(members[k]?.has(p.investigatorId))) }));
  const own = Boolean(context.ownCommunities);
  const mayOpen = (id: string) => !own || members.some((set) => set.has(id));
  const named = scopeCommunity(context, communitySlug);
  return {
    communities,
    chosen: named && named.slug ? named.slug : null,
    ownOnly: own,
    hrefs: people.map((p) => (p.investigatorId && mayOpen(p.investigatorId) ? hrefOf(p.investigatorId) : null)),
  };
}

// ---------------------------------------------------------------------------
// Fixtures mode: the invented network, or a file kept outside the repository
// ---------------------------------------------------------------------------

type OutsideFile = { pack: Pack; communities?: Array<{ id: string; name: string; members: number[] }> };

/**
 * Fixtures mode only. `ORBIT_FIXTURES_NET_FILE` names a JSON file outside
 * the repository holding a pack (and, if wished, communities) to draw in
 * place of the invented network: a way to look at the maps at full size.
 * No such file belongs in the repository, which is public.
 */
async function outsideFile(): Promise<OutsideFile | null> {
  const path = process.env.ORBIT_FIXTURES_NET_FILE;
  if (!path) return null;
  try {
    const { readFile } = await import("node:fs/promises");
    return JSON.parse(await readFile(path, "utf8")) as OutsideFile;
  } catch (e) {
    return warn("ORBIT_FIXTURES_NET_FILE", e);
  }
}

let inventedPack: Pack | null = null;

async function fixtureData(communitySlug: string | null): Promise<ConnectionsData> {
  const hrefOf = connectionsHref(communitySlug);
  const outside = await outsideFile();
  if (outside) {
    const count = outside.pack.people.length;
    const communities: MapCommunity[] = (outside.communities ?? []).map((c) => {
      const members = Array.from({ length: count }, () => false);
      for (const i of c.members) if (i >= 0 && i < count) members[i] = true;
      return { id: c.id, name: c.name, members };
    });
    return { pack: outside.pack, scope: { communities, chosen: communities.some((c) => c.id === communitySlug) ? communitySlug : null, ownOnly: false, hrefs: outside.pack.people.map(() => null) } };
  }
  const pack = (inventedPack ??= buildPack(fixtureNetInput(), { generation: null, resultsDate: FIXTURE_ATLAS_AS_OF }));
  const where = fixtureNetCommunities();
  const people = peopleOf(pack);
  const communities: MapCommunity[] = FIXTURE_COMMUNITIES.map((c) => ({ id: c.slug, name: c.label, members: people.map((p) => Boolean(where.get(p.id)?.includes(c.slug))) }));
  return { pack, scope: { communities, chosen: communities.some((c) => c.id === communitySlug) ? communitySlug : null, ownOnly: false, hrefs: people.map((p) => (p.investigatorId ? hrefOf(p.investigatorId) : null)) } };
}

// ---------------------------------------------------------------------------
// The two maps
// ---------------------------------------------------------------------------

/** The whole pack, Prospera's ids and all, with this viewer's scope. It goes no further than this file. */
async function whole(context: OrbitContext, communitySlug: string | null): Promise<ConnectionsAnswer> {
  if (!peopleAtlasOn(context)) return { state: "off" };
  if (context.fixtures) return { state: "ready", data: await fixtureData(communitySlug) };
  const db = createClient();
  const [pack, members] = await Promise.all([readPack(db), Promise.all(context.communities.map((c) => loadMembers(db, c.id).catch(() => new Set<string>())))]);
  if (!pack) return { state: "unavailable" };
  return { state: "ready", data: { pack, scope: scopeOf(peopleOf(pack), context, members, communitySlug, connectionsHref(communitySlug)) } };
}

/** The map of everyone. The caller has already passed the gate (`getOrbitContext`). */
export async function loadConnections(context: OrbitContext, communitySlug: string | null): Promise<ConnectionsAnswer> {
  const answer = await whole(context, communitySlug);
  return answer.state === "ready" ? { state: "ready", data: { pack: forBrowser(answer.data.pack), scope: answer.data.scope } } : answer;
}

/** One person's own map: the same data, and which person on it they are. `ego` is null for someone Atlas does not hold. */
export type PersonConnections = ConnectionsData & { ego: string | null };

/**
 * One person's own map, by Prospera's id for them. Null where the maps
 * cannot be drawn at all. In fixtures mode `as` names someone in the file
 * kept outside the repository to stand at the centre in their place.
 */
export async function loadPersonConnections(context: OrbitContext, investigatorId: string, communitySlug: string | null, as: string | null = null): Promise<PersonConnections | null> {
  const answer = await whole(context, communitySlug);
  if (answer.state !== "ready") return null;
  const people = peopleOf(answer.data.pack);
  const named = context.fixtures ? (as ? people.find((p) => p.id === as)?.id : undefined) ?? fixtureAtlasId(investigatorId) : (people.find((p) => p.investigatorId === investigatorId)?.id ?? null);
  return { pack: forBrowser(answer.data.pack), scope: answer.data.scope, ego: named && people.some((p) => p.id === named) ? named : null };
}

/**
 * How many papers one person has with each of some others, by Prospera's
 * ids. Null where the maps cannot be read or Atlas does not hold the person.
 * Someone Atlas does not hold is left out of the answer, so "no papers
 * together" is said only of two people Atlas knows.
 */
export async function loadPapersTogether(context: OrbitContext, investigatorId: string, others: readonly string[]): Promise<Map<string, number> | null> {
  const answer = await whole(context, null);
  if (answer.state !== "ready") return null;
  const { pack } = answer.data;
  const place = new Map<string, number>();
  peopleOf(pack).forEach((p, i) => {
    if (p.investigatorId) place.set(p.investigatorId, i);
  });
  const me = place.get(investigatorId);
  if (me == null) return null;
  const wanted = new Map<number, string>();
  for (const id of others) {
    const i = place.get(id);
    if (i != null && i !== me) wanted.set(i, id);
  }
  const out = new Map<string, number>(Array.from(wanted.values(), (id) => [id, 0]));
  // Kind 0 is a connection made by papers; `co` is the papers that name both.
  for (const [a, b, kind, co] of pack.ties) {
    if (kind !== 0) continue;
    const other = a === me ? b : b === me ? a : null;
    const id = other == null ? undefined : wanted.get(other);
    if (id) out.set(id, co);
  }
  return out;
}

/**
 * What joins every pair the maps join, by Prospera's ids, for a page that
 * reads several people at once (Insights). "off" where the Atlas pages are
 * not switched on, null where the copy could not be read. It names everyone
 * Atlas holds, so the caller keeps to the people its viewer may see.
 */
export async function loadTogether(context: OrbitContext): Promise<Together | "off" | null> {
  if (!peopleAtlasOn(context)) return "off";
  const pack = context.fixtures ? (await fixtureData(null)).pack : await readPack(createClient());
  return pack ? togetherOf(pack) : null;
}

/**
 * The papers behind one pair, by the two people's Atlas ids, as seen from
 * the first. Null where they could not be read. The caller checks that the
 * ids are plain ids.
 */
export async function loadPairEvidence(context: OrbitContext, first: string, second: string): Promise<PairEvidence | null> {
  if (!peopleAtlasOn(context)) return null;
  if (context.fixtures) {
    // A pair from a file kept outside the repository has no papers here: the lists stay empty, and the map's own facts stand.
    const rows = fixturePairRows(first, second);
    return rows ? pairEvidence(rows, first, second) : EMPTY_PAIR;
  }
  try {
    return pairEvidence(await readAtlasPair(createClient(), first, second), first, second);
  } catch (e) {
    return warn("a pair", e);
  }
}

// ---------------------------------------------------------------------------
// A person's own map, on their own pages (My research)
// ---------------------------------------------------------------------------

/** Nobody's page can be opened from an investigator's own map, and no community is offered: the scope is empty. */
const ownScope = (people: readonly unknown[]): MapScope => ({ communities: [], chosen: null, ownOnly: false, hrefs: people.map(() => null) });

/**
 * A person's own Connections map, for their own pages (`/orbit/me`, a
 * personal link, and someone allowed to look at them). The same map the
 * office's profile of them draws, from the same copy of Atlas, with no way
 * to anyone else's page in Prospera. The caller has already settled who the
 * person is; `admin` is null in fixtures mode, where the network is
 * invented. Null where the map cannot be drawn at all.
 */
export async function loadOwnConnections(admin: SupabaseClient | null, investigatorId: string): Promise<PersonConnections | null> {
  const pack = admin ? await readPack(admin) : (await fixtureData(null)).pack;
  if (!pack) return null;
  const people = peopleOf(pack);
  const ego = admin ? (people.find((p) => p.investigatorId === investigatorId)?.id ?? null) : fixtureAtlasId(investigatorId);
  return { pack: forBrowser(pack), scope: ownScope(people), ego: ego && people.some((p) => p.id === ego) ? ego : null };
}

/**
 * The papers behind a pair on a person's own map. `first` must be the person
 * themself: their pages show the evidence between them and someone else, and
 * never between two other people. Null where that is not so, or where it
 * could not be read.
 */
export async function loadOwnPairEvidence(admin: SupabaseClient | null, investigatorId: string, first: string, second: string): Promise<PairEvidence | null> {
  if (!admin) {
    if (fixtureAtlasId(investigatorId) !== first) return null;
    const rows = fixturePairRows(first, second);
    return rows ? pairEvidence(rows, first, second) : EMPTY_PAIR;
  }
  try {
    const pack = await readPack(admin);
    if (!pack || peopleOf(pack).find((p) => p.investigatorId === investigatorId)?.id !== first) return null;
    return pairEvidence(await readAtlasPair(admin, first, second), first, second);
  } catch (e) {
    return warn("a person's own pair", e);
  }
}
