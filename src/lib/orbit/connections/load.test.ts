/**
 * What the Connections maps are given: the pack worked out once for each
 * copy of Atlas, what one viewer may see and open, one person's own map,
 * and the papers behind a pair. The functions that read the copy are stood
 * in for (they have tests of their own in `lib/atlas-share`), so this file
 * says when each is asked, with whose client, and what is kept. Everyone
 * here is invented.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  /** Whether a service-role client can be made. */
  service: true,
  asOf: null as unknown,
  rows: null as unknown,
  pair: null as unknown,
  members: new Map<string, Set<string> | Error>(),
  /** Whose client each read of the copy was made with. */
  asked: [] as Array<[what: string, by: string]>,
  cached: [] as Array<{ keys: unknown; options: unknown }>,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T, keys: unknown, options: unknown) => (world.cached.push({ keys, options }), fn) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({ by: "request" }) }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => (world.service ? { by: "service" } : null) }));
vi.mock("@/lib/atlas-share/people", async (orig) => {
  const real = await orig<typeof import("@/lib/atlas-share/people")>();
  const answer = (what: string, value: () => unknown) => async (db: { by: string }) => {
    world.asked.push([what, db.by]);
    const v = value();
    if (v instanceof Error) throw v;
    return v;
  };
  return { ...real, readAtlasAsOf: answer("asOf", () => world.asOf), readAtlasNetworkRows: answer("rows", () => world.rows), readAtlasPair: answer("pair", () => world.pair) };
});
vi.mock("@/lib/orbit/opportunities/load", () => ({
  loadMembers: async (_db: unknown, id: string) => {
    const set = world.members.get(id) ?? new Set<string>();
    if (set instanceof Error) throw set;
    return set;
  },
}));

import type { AtlasAsOf, AtlasNetworkRows, AtlasPersonSummary } from "@/lib/atlas-share/people";
import { connectionsHref, forBrowser, loadConnections, loadOwnConnections, loadOwnPairEvidence, loadPairEvidence, loadPapersTogether, loadPersonConnections, loadTogether, PACK_REVISION, peopleOf, readPack, scopeOf } from "@/lib/orbit/connections/load";
import { buildPack } from "@/lib/orbit/connections/pack";
import { EMPTY_PAIR } from "@/lib/orbit/connections/pair";
import { joinOf, type Together } from "@/lib/orbit/connections/together";
import type { OrbitContext } from "@/lib/orbit/context";
import { fixtureAtlasId, fixtureNetInput } from "@/lib/orbit/fixtures/connections";
import { FIXTURE_COMMUNITIES, FIXTURE_PEOPLE, FIXTURE_TEAM, FIXTURE_TODAY, FIXTURE_VIEWER } from "@/lib/orbit/fixtures/data";

const ANA = "fixture:A-001";
const BO = "fixture:A-002";
const CY = "fixture:A-003";
const DI = "fixture:A-004";
const AS_OF: AtlasAsOf = { contractVersion: "1.2", generation: 93, resultsDate: "2026-12-21", resultsStoredAt: null, pageBuiltAt: null, copiedAt: null, checkedAt: null };

const summary = (id: string, name: string, investigator: string | null): AtlasPersonSummary =>
  ({ person_id: id, case_id: id.split(":")[1], name, investigator_id: investigator, position_line: null, title: "Professor", nih_profile: null, accepted_papers: 2 }) as unknown as AtlasPersonSummary;
const paper = (person: string, pmid: string, year: number) => ({ person_id: person, pmid, title: `Invented paper ${pmid}`, year, author_count: 4, author_role: "first" as const, is_correction_notice: false, retracted: false });
const pairRow = (a: string, b: string, together: number, subjects: string[] = []) => ({ person_id_a: a, person_id_b: b, papers_together: together, similarity: 0.2, suggested: subjects.length > 0, suggested_subjects: subjects.map((subject) => ({ subject, a_papers: 3, b_papers: 2 })) });

/** Four invented people. Ana and Bo have two papers together; Ana and Cy share a subject and no paper; Di has no page in Prospera. */
const rows = (): AtlasNetworkRows =>
  ({
    asOf: AS_OF,
    people: [summary(ANA, "Ana Ruiz", "inv-ana"), summary(BO, "Bo Chen", "inv-bo"), summary(CY, "Cy Okafor", "inv-cy"), summary(DI, "Di Moreno", null)],
    sharedPapers: [
      { person_id: ANA, pmid: "9001", other_person_id: BO, through_group: false },
      { person_id: BO, pmid: "9001", other_person_id: ANA, through_group: false },
      { person_id: ANA, pmid: "9002", other_person_id: BO, through_group: false },
      { person_id: BO, pmid: "9002", other_person_id: ANA, through_group: false },
    ],
    papers: [paper(ANA, "9001", 2025), paper(BO, "9001", 2025), paper(ANA, "9002", 2024), paper(BO, "9002", 2024)],
    grants: [],
    grantYears: [],
    trials: [],
    subjects: [],
    themes: [],
    connections: [pairRow(ANA, BO, 2), pairRow(ANA, CY, 0, ["Islets"]), pairRow(ANA, DI, 0), pairRow(BO, CY, 0), pairRow(BO, DI, 0), pairRow(CY, DI, 0)],
  }) as unknown as AtlasNetworkRows;

const IMMUNOX = FIXTURE_COMMUNITIES[0]!;
const OTHER = FIXTURE_COMMUNITIES[1]!;
const fixtures: OrbitContext = { fixtures: true, team: { id: FIXTURE_TEAM.id, name: FIXTURE_TEAM.name, archived: false }, viewer: { id: FIXTURE_VIEWER.id, isAdmin: false }, calendar: "ucsf", routing: null, communities: FIXTURE_COMMUNITIES.map((c) => ({ ...c })), today: FIXTURE_TODAY, classicAvailable: false, isDefault: false };
const live: OrbitContext = { ...fixtures, fixtures: false, team: { id: "team-1", name: "A team", archived: false }, viewer: { id: "user-1", isAdmin: true }, classicAvailable: true };
const db = { by: "request" } as never;
const directoryPerson = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;

let warned: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  world.service = true;
  world.asOf = AS_OF;
  world.rows = rows();
  world.pair = { connection: null, shared: [], papers: [] };
  world.members = new Map();
  world.asked = [];
  world.cached = [];
  vi.stubEnv("ORBIT_PEOPLE_ATLAS", "1");
  vi.stubEnv("ORBIT_FIXTURES_NET_FILE", "");
  warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the pack", () => {
  it("is worked out from the copy with the service client, and kept for a day under the copy's own number", async () => {
    const pack = await readPack(db);
    expect(pack!.people.map((p) => p[1]).sort()).toEqual(["Ana Ruiz", "Bo Chen", "Cy Okafor", "Di Moreno"]);
    expect(pack).toMatchObject({ generation: 93, resultsDate: "2026-12-21", now: 2026 });
    expect(pack!.ties).toHaveLength(1);
    // How fresh the copy is, with the viewer's own client; the rows, with the one that can be kept across requests.
    expect(world.asked).toEqual([["asOf", "request"], ["rows", "service"]]);
    expect(world.cached).toEqual([{ keys: ["orbit-connections-pack", PACK_REVISION, "93"], options: { revalidate: 86_400 } }]);
  });

  it("is kept apart for each copy of Atlas, so a new copy is worked out afresh", async () => {
    await readPack(db);
    world.asOf = { ...AS_OF, generation: 94 };
    await readPack(db);
    expect(world.cached.map((c) => (c.keys as string[])[2])).toEqual(["93", "94"]);
  });

  it("is read with the viewer's own client where no service client can be made", async () => {
    world.service = false;
    const pack = await readPack(db);
    expect(pack!.people).toHaveLength(4);
    expect(world.asked).toEqual([["asOf", "request"], ["rows", "request"]]);
  });

  it("is nothing when the copy has never been filled, and reads no rows to find that out", async () => {
    world.asOf = null;
    expect(await readPack(db)).toBeNull();
    expect(world.asked).toEqual([["asOf", "request"]]);
    expect(warned).not.toHaveBeenCalled();
  });

  it("is nothing when the copy could not be read, and a read that failed is not tried a second time", async () => {
    world.rows = new Error("canceling statement due to statement timeout");
    expect(await readPack(db)).toBeNull();
    expect(world.asked).toEqual([["asOf", "request"], ["rows", "service"]]);
    expect(warned).toHaveBeenCalledTimes(1);
    world.asked = [];
    world.asOf = new Error("timeout");
    expect(await readPack(db)).toBeNull();
    expect(world.asked).toEqual([["asOf", "request"]]);
  });

  it("is nothing when the copy holds no people", async () => {
    world.rows = null;
    expect(await readPack(db)).toBeNull();
    world.service = false;
    expect(await readPack(db)).toBeNull();
  });
});

describe("what one viewer may see and open", () => {
  const people = [{ investigatorId: "inv-ana" }, { investigatorId: "inv-bo" }, { investigatorId: "inv-cy" }, { investigatorId: null }];
  const members = [new Set(["inv-ana", "inv-bo"]), new Set(["inv-bo"])];
  const hrefOf = connectionsHref(null);

  it("gives the address of a person's Connections tab, keeping the community", () => {
    expect(connectionsHref(null)("inv-ana")).toBe("/orbit/people/inv-ana?tab=connections");
    expect(connectionsHref("immunox")("inv-ana")).toBe("/orbit/people/inv-ana?community=immunox&tab=connections");
  });

  it("marks who belongs to each community the picker offers, by their place on the map", () => {
    const scope = scopeOf(people, { communities: fixtures.communities }, members, null, hrefOf);
    expect(scope.communities).toEqual([
      { id: IMMUNOX.slug, name: IMMUNOX.label, members: [true, true, false, false] },
      { id: OTHER.slug, name: OTHER.label, members: [false, true, false, false] },
    ]);
    expect(scope.chosen).toBeNull();
    expect(scope.ownOnly).toBe(false);
  });

  it("links everyone who has a page for a viewer with no list of their own, and nobody Prospera does not hold", () => {
    const scope = scopeOf(people, { communities: fixtures.communities }, members, null, hrefOf);
    expect(scope.hrefs).toEqual(["/orbit/people/inv-ana?tab=connections", "/orbit/people/inv-bo?tab=connections", "/orbit/people/inv-cy?tab=connections", null]);
  });

  it("starts from the community chosen in the header, and from none for a slug that is not on the list", () => {
    expect(scopeOf(people, { communities: fixtures.communities }, members, IMMUNOX.slug, hrefOf).chosen).toBe(IMMUNOX.slug);
    expect(scopeOf(people, { communities: fixtures.communities }, members, "not-a-community", hrefOf).chosen).toBeNull();
  });

  it("links only the members of their communities for someone who serves a list, and still names everyone", () => {
    const own = { communities: fixtures.communities, ownCommunities: true };
    const scope = scopeOf(people, own, members, null, hrefOf);
    expect(scope.ownOnly).toBe(true);
    // Several communities and none chosen: nothing finer is chosen, and "all" means theirs together.
    expect(scope.chosen).toBeNull();
    expect(scope.hrefs).toEqual(["/orbit/people/inv-ana?tab=connections", "/orbit/people/inv-bo?tab=connections", null, null]);
    expect(scope.communities).toHaveLength(2);
    // Someone who serves one community has it chosen for them.
    const one = scopeOf(people, { communities: [fixtures.communities[1]!], ownCommunities: true }, [members[1]!], null, hrefOf);
    expect(one.chosen).toBe(OTHER.slug);
    expect(one.hrefs).toEqual([null, "/orbit/people/inv-bo?tab=connections", null, null]);
  });
});

describe("the map of everyone", () => {
  it("is off on a live site without the switch, and nothing is read", async () => {
    vi.stubEnv("ORBIT_PEOPLE_ATLAS", "");
    expect(await loadConnections(live, null)).toEqual({ state: "off" });
    expect(world.asked).toEqual([]);
  });

  it("is the pack with this viewer's communities, for a live team", async () => {
    world.members.set(IMMUNOX.id, new Set(["inv-ana"]));
    world.members.set(OTHER.id, new Set(["inv-bo", "inv-cy"]));
    const answer = await loadConnections(live, OTHER.slug);
    if (answer.state !== "ready") throw new Error(answer.state);
    const { pack, scope } = answer.data;
    const at = (name: string) => pack.people.findIndex((p) => p[1] === name);
    expect(scope.chosen).toBe(OTHER.slug);
    expect(scope.communities.map((c) => c.id)).toEqual([IMMUNOX.slug, OTHER.slug]);
    expect(scope.communities[0]!.members[at("Ana Ruiz")]).toBe(true);
    expect(scope.communities[0]!.members[at("Bo Chen")]).toBe(false);
    expect(scope.communities[1]!.members[at("Cy Okafor")]).toBe(true);
    expect(scope.hrefs[at("Ana Ruiz")]).toBe(`/orbit/people/inv-ana?community=${OTHER.slug}&tab=connections`);
    expect(scope.hrefs[at("Di Moreno")]).toBeNull();
    expect(peopleOf(pack).find((p) => p.id === DI)).toEqual({ id: DI, investigatorId: null });
  });

  it("keeps Prospera's own ids for people on the server: the browser is given links, and only to pages the viewer may open", async () => {
    world.members.set(IMMUNOX.id, new Set(["inv-ana"]));
    world.members.set(OTHER.id, new Set(["inv-bo"]));
    // Someone who serves one community: Cy has a page in Prospera, and it is not theirs to open.
    const scoped: OrbitContext = { ...live, communities: [IMMUNOX], ownCommunities: true };
    const kept = await readPack({ by: "request" } as never);
    const held = () => peopleOf(kept!).map((p) => p.investigatorId).sort();
    expect(held()).toEqual(["inv-ana", "inv-bo", "inv-cy", null]);
    for (const answer of [await loadConnections(scoped, null), await loadConnections(live, null)]) {
      if (answer.state !== "ready") throw new Error(answer.state);
      expect(peopleOf(answer.data.pack).map((p) => p.investigatorId)).toEqual([null, null, null, null]);
      // Everyone is still named, with Atlas's id for them: that is what a pair's papers are asked for by.
      expect(answer.data.pack.people.map((p) => [p[0], p[1]])).toEqual(kept!.people.map((p) => [p[0], p[1]]));
    }
    const sent = JSON.stringify(await loadConnections(scoped, null));
    expect(sent).toContain("/orbit/people/inv-ana?tab=connections");
    expect(sent).not.toContain("inv-bo");
    expect(sent).not.toContain("inv-cy");
    // The same for one person's own map.
    const mine = await loadPersonConnections(scoped, "inv-ana", null);
    expect(mine!.ego).toBe(ANA);
    expect(JSON.stringify(mine)).not.toMatch(/inv-bo|inv-cy/);
    // Nothing else about the pack changes, and the kept pack itself is left as it was.
    expect(forBrowser(kept!)).toEqual({ ...kept!, people: kept!.people.map(([id, name, , role]) => [id, name, null, role]) });
    expect(held()).toEqual(["inv-ana", "inv-bo", "inv-cy", null]);
  });

  it("still draws when one community's members could not be read: it is left with nobody marked", async () => {
    world.members.set(IMMUNOX.id, new Error("timeout"));
    world.members.set(OTHER.id, new Set(["inv-bo"]));
    const answer = await loadConnections(live, null);
    if (answer.state !== "ready") throw new Error(answer.state);
    expect(answer.data.scope.communities[0]!.members.some(Boolean)).toBe(false);
    expect(answer.data.scope.communities[1]!.members.some(Boolean)).toBe(true);
  });

  it("says the copy could not be read", async () => {
    world.asOf = null;
    expect(await loadConnections(live, null)).toEqual({ state: "unavailable" });
  });

  it("is the invented network in fixtures mode, with no database at all", async () => {
    vi.stubEnv("ORBIT_PEOPLE_ATLAS", "");
    const answer = await loadConnections(fixtures, IMMUNOX.slug);
    if (answer.state !== "ready") throw new Error(answer.state);
    const { pack, scope } = answer.data;
    expect(pack.people).toHaveLength(fixtureNetInput().people.length);
    expect(scope.chosen).toBe(IMMUNOX.slug);
    expect(scope.communities.map((c) => c.name)).toEqual(FIXTURE_COMMUNITIES.map((c) => c.label));
    for (const c of scope.communities) expect(c.members.filter(Boolean).length).toBeGreaterThan(5);
    // Only the invented directory's own people have a page to open.
    const linked = scope.hrefs.flatMap((href, i) => (href ? [[pack.people[i]![1], href]] : []));
    expect(linked.map(([name]) => name).sort()).toEqual(["Eli Navarro", "Inés Duarte", "Maya Chen", "Omar Bell", "Sana Ellis"]);
    expect(linked.find(([name]) => name === "Maya Chen")![1]).toBe(`/orbit/people/${directoryPerson("maya").id}?community=${IMMUNOX.slug}&tab=connections`);
    expect(world.asked).toEqual([]);
    vi.stubEnv("ORBIT_PEOPLE_ATLAS", "0");
    expect(await loadConnections(fixtures, null)).toEqual({ state: "off" });
  });
});

describe("a file kept outside the repository, in fixtures mode", () => {
  const pack = buildPack(fixtureNetInput(), { generation: null, resultsDate: "2026-12-18" });
  let folder = "";
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "orbit-net-"));
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it("is drawn in place of the invented network, with nobody linked", async () => {
    const file = join(folder, "net.json");
    writeFileSync(file, JSON.stringify({ pack, communities: [{ id: "immunox", name: "A community", members: [0, 2, 999] }] }));
    vi.stubEnv("ORBIT_FIXTURES_NET_FILE", file);
    const answer = await loadConnections(fixtures, "immunox");
    if (answer.state !== "ready") throw new Error(answer.state);
    expect(answer.data.pack).toEqual(forBrowser(pack));
    expect(answer.data.scope.communities).toEqual([{ id: "immunox", name: "A community", members: pack.people.map((_, i) => i === 0 || i === 2) }]);
    expect(answer.data.scope.chosen).toBe("immunox");
    expect(answer.data.scope.hrefs.every((href) => href === null)).toBe(true);
    // A person in the file can stand at the centre of a person's own map.
    const stand = pack.people[3]![0];
    expect((await loadPersonConnections(fixtures, directoryPerson("maya").id, null, stand))!.ego).toBe(stand);
    expect((await loadPersonConnections(fixtures, directoryPerson("maya").id, null, "nobody-in-the-file"))!.ego).toBe(fixtureAtlasId(directoryPerson("maya").id));
  });

  it("falls back to the invented network when the file cannot be read", async () => {
    vi.stubEnv("ORBIT_FIXTURES_NET_FILE", join(folder, "missing.json"));
    const answer = await loadConnections(fixtures, null);
    if (answer.state !== "ready") throw new Error(answer.state);
    expect(answer.data.scope.hrefs.filter(Boolean)).toHaveLength(5);
    expect(warned).toHaveBeenCalledTimes(1);
  });

  it("is never read on a live site", async () => {
    const file = join(folder, "net.json");
    writeFileSync(file, JSON.stringify({ pack }));
    vi.stubEnv("ORBIT_FIXTURES_NET_FILE", file);
    const answer = await loadConnections(live, null);
    if (answer.state !== "ready") throw new Error(answer.state);
    expect(answer.data.pack.people).toHaveLength(4);
  });
});

describe("one person's own map", () => {
  it("names the person by Atlas's id for them", async () => {
    const mine = await loadPersonConnections(live, "inv-bo", null);
    expect(mine!.ego).toBe(BO);
    expect(mine!.pack.people).toHaveLength(4);
    expect(mine!.scope.hrefs.filter(Boolean)).toHaveLength(3);
  });

  it("has nobody at the centre for someone Atlas does not hold, and is nothing where the copy could not be read", async () => {
    expect((await loadPersonConnections(live, "inv-nobody", null))!.ego).toBeNull();
    world.asOf = null;
    expect(await loadPersonConnections(live, "inv-bo", null)).toBeNull();
  });

  it("ignores a stand-in on a live site", async () => {
    expect((await loadPersonConnections(live, "inv-bo", null, ANA))!.ego).toBe(BO);
  });

  it("puts the invented directory's people on the invented network, and not the one Atlas does not hold", async () => {
    const maya = directoryPerson("maya");
    const mine = await loadPersonConnections(fixtures, maya.id, null);
    expect(mine!.ego).toBe(fixtureAtlasId(maya.id));
    expect(mine!.pack.people.find((p) => p[0] === mine!.ego)![1]).toBe("Maya Chen");
    expect((await loadPersonConnections(fixtures, directoryPerson("theo").id, null))!.ego).toBeNull();
  });
});

describe("the papers behind a pair", () => {
  it("are read for the two people named, with the viewer's own client, and seen from the first", async () => {
    world.pair = {
      connection: null,
      shared: [{ pmid: "9001", through_group: false }],
      papers: [paper(ANA, "9001", 2025), paper(BO, "9001", 2025)],
    };
    const evidence = await loadPairEvidence(live, ANA, BO);
    expect(world.asked).toEqual([["pair", "request"]]);
    expect(evidence!.together.map((p) => [p.pmid, p.year, p.title])).toEqual([["9001", 2025, "Invented paper 9001"]]);
    expect(evidence!.group).toEqual([]);
  });

  it("are nothing where they could not be read, or the Atlas pages are off", async () => {
    world.pair = new Error("timeout");
    expect(await loadPairEvidence(live, ANA, BO)).toBeNull();
    expect(warned).toHaveBeenCalledTimes(1);
    vi.stubEnv("ORBIT_PEOPLE_ATLAS", "");
    world.asked = [];
    expect(await loadPairEvidence(live, ANA, BO)).toBeNull();
    expect(world.asked).toEqual([]);
  });

  it("come from the invented network in fixtures mode, and are empty for a pair it does not hold", async () => {
    const input = fixtureNetInput();
    const first = input.people.find((p) => p.papers.some((x) => x.with.length))!;
    const second = first.papers.find((x) => x.with.length)!.with[0]!;
    const evidence = await loadPairEvidence(fixtures, first.id, second);
    expect(evidence!.together.length).toBe(first.papers.filter((x) => x.with.includes(second)).length);
    expect(evidence!.together.length).toBeGreaterThan(0);
    expect(await loadPairEvidence(fixtures, "someone:else", second)).toEqual(EMPTY_PAIR);
    expect(world.asked).toEqual([]);
  });
});

describe("what joins several people at once", () => {
  it("counts the same papers together for each pair as the person page does, and holds the same people", async () => {
    for (const context of [live, fixtures]) {
      const t = await loadTogether(context);
      if (!t || t === "off") throw new Error("no answer");
      const ids = context === live ? ["inv-ana", "inv-bo", "inv-cy", "inv-nobody"] : FIXTURE_PEOPLE.map((p) => p.id);
      for (const a of ids) {
        const papers = await loadPapersTogether(context, a, ids);
        expect(papers != null).toBe(t.held.has(a));
        if (papers) expect(new Map(ids.filter((b) => b !== a && t.held.has(b)).map((b) => [b, joinOf(t, a, b)?.papers ?? 0]))).toEqual(papers);
      }
    }
    expect(joinOf((await loadTogether(live)) as Together, "inv-ana", "inv-cy")).toEqual({ papers: 0, other: null, subjects: ["Islets"] });
  });

  it("tells a site that does not read Atlas from a copy that could not be read", async () => {
    world.rows = new Error("timeout");
    expect(await loadTogether(live)).toBeNull();
    vi.stubEnv("ORBIT_PEOPLE_ATLAS", "");
    world.asked = [];
    expect(await loadTogether(live)).toBe("off");
    expect(world.asked).toEqual([]);
  });
});

describe("a person's own map, on their own pages", () => {
  const admin = { by: "link" } as never;

  it("puts them at the centre, offers no community, and opens nobody's page", async () => {
    const mine = await loadOwnConnections(admin, "inv-bo");
    expect(mine!.ego).toBe(BO);
    expect(mine!.scope).toEqual({ communities: [], chosen: null, ownOnly: false, hrefs: mine!.pack.people.map(() => null) });
    // Prospera's ids for people stay on the server, as on the office's map.
    expect(mine!.pack.people.every((p) => p[2] === null)).toBe(true);
    expect(world.members.size).toBe(0);
  });

  it("has nobody at the centre for someone Atlas does not hold, and is nothing where the copy could not be read", async () => {
    expect((await loadOwnConnections(admin, "inv-nobody"))!.ego).toBeNull();
    world.asOf = null;
    expect(await loadOwnConnections(admin, "inv-bo")).toBeNull();
  });

  it("in fixtures mode is the invented network, with nobody's page to open", async () => {
    const maya = directoryPerson("maya");
    const mine = await loadOwnConnections(null, maya.id);
    expect(mine!.ego).toBe(fixtureAtlasId(maya.id));
    expect(mine!.scope.hrefs.every((h) => h === null)).toBe(true);
    expect(mine!.scope.communities).toEqual([]);
    expect(world.asked).toEqual([]);
  });

  it("reads the papers behind a pair only where the person is its first", async () => {
    world.pair = { connection: null, shared: [{ pmid: "9001", through_group: false }], papers: [paper(ANA, "9001", 2025), paper(BO, "9001", 2025)] };
    const mine = await loadOwnPairEvidence(admin, "inv-bo", BO, ANA);
    expect(mine!.together.map((p) => p.pmid)).toEqual(["9001"]);
    world.asked.length = 0;
    // Two other people, the pair turned round, and someone Atlas does not hold: nothing is read.
    for (const [who, first, second] of [["inv-bo", ANA, CY], ["inv-bo", ANA, BO], ["inv-nobody", BO, ANA]] as const) expect(await loadOwnPairEvidence(admin, who, first, second), `${who} ${first} ${second}`).toBeNull();
    expect(world.asked.filter(([what]) => what === "pair")).toEqual([]);
  });

  it("answers that a pair could not be read rather than fail", async () => {
    world.pair = new Error("no answer");
    expect(await loadOwnPairEvidence(admin, "inv-bo", BO, ANA)).toBeNull();
  });

  it("in fixtures mode answers for the invented person's own pairs and no others", async () => {
    const maya = directoryPerson("maya");
    const me = fixtureAtlasId(maya.id)!;
    const other = (await loadOwnConnections(null, maya.id))!.pack.people.map((p) => p[0]).find((id) => id !== me)!;
    expect(await loadOwnPairEvidence(null, maya.id, me, other)).not.toBeNull();
    expect(await loadOwnPairEvidence(null, maya.id, other, me)).toBeNull();
  });
});
