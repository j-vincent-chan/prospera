/**
 * What the two Connections maps show, on the invented network: who is on a
 * map, which lines are drawn before anything is pointed at, what lights up
 * when something is chosen, what the line above the map says, and what
 * selecting a point, a line or a group does.
 *
 * These are Atlas's rules. Where a number depends on the invented papers it
 * is counted again here from the network, by the rule as Atlas states it: a
 * change to a rule then shows as a disagreement, and a change to the
 * invented network does not.
 */
import { describe, expect, it } from "vitest";
import type { Hit, MapCommunity, MapScope, Net, NetInput, Scene, SceneNode, Tie, TieSet } from "@/lib/orbit/connections/model";
import { key, RECENT } from "@/lib/orbit/connections/netcalc";
import { buildPack, hydrate } from "@/lib/orbit/connections/pack";
import { EGO_ALL, EGO_FIRST, EGO_OPEN, EGO_STEP, egoView, initialState, matchesIn, namedPairs, pickOf, sayOf, sceneOf, typed, viaOf, webView, type MapState, type Patch } from "@/lib/orbit/connections/view";
import { nn, PLAIN, tieLine, tieShort, TONES, toneOf } from "@/lib/orbit/connections/words";
import { fixtureNetCommunities, fixtureNetInput } from "@/lib/orbit/fixtures/connections";
import { FIXTURE_COMMUNITIES } from "@/lib/orbit/fixtures/data";

const BUILT = { generation: null, resultsDate: "2026-12-18" };
const net = hydrate(buildPack(fixtureNetInput(), BUILT));
const D = net.people;
const E = net.E;
const P = net.P;
const S = net.S;
const now = E.now;
const since = now - RECENT + 1;

const at = (name: string, n: Net = net): number => {
  const i = n.people.findIndex((p) => p.name === name);
  if (i < 0) throw new Error(`${name} is not on the invented network`);
  return i;
};
const idOf = (name: string): string => D[at(name)].id;
const groupOf = (name: string): number => S.of[at(name)];

// The two invented communities, and a page for the five people of the invented directory only.
const where = fixtureNetCommunities();
const communities: MapCommunity[] = FIXTURE_COMMUNITIES.map((c) => ({ id: c.slug, name: c.label, members: D.map((p) => Boolean(where.get(p.id)?.includes(c.slug))) }));
const [immunox, diabetes] = communities;
const hrefs = D.map((p) => {
  const page = fixtureNetInput().people.find((x) => x.id === p.id)?.investigatorId;
  return page ? `/orbit/people/${page}?tab=connections` : null;
});
const scope: MapScope = { communities, chosen: null, ownOnly: false, hrefs };

const web = (patch: Patch = {}, sc: MapScope = scope): MapState => ({ ...initialState("web", net, sc), ...patch });
const ego = (name: string, patch: Patch = {}, n: Net = net): MapState => ({ ...initialState("ego", n, scope, n.people[at(name, n)].id), ...patch });
const drawWeb = (st: MapState, sc: MapScope = scope): Scene => {
  const scene = sceneOf("web", net, sc, st, 1.5);
  if (!scene) throw new Error("the map of everyone always has a picture");
  return scene;
};
const drawEgo = (st: MapState, n: Net = net): Scene => {
  const scene = sceneOf("ego", n, scope, st, 1);
  if (!scene) throw new Error("this person is not on the network");
  return scene;
};

const byNumber = (x: number, y: number): number => x - y;
const other = (t: Tie, i: number): number => (t.a === i ? t.b : t.a);
const keysOf = (pairs: ReadonlyArray<{ a: number; b: number }>): string[] => pairs.map((t) => key(t.a, t.b)).sort();
const placesOf = (nodes: ReadonlyArray<{ k: number }>): number[] => nodes.map((n) => n.k).sort(byNumber);
const placesIn = (flags: readonly boolean[]): number[] => flags.map((on, i) => (on ? i : -1)).filter((i) => i >= 0);
const everyone = D.map(() => true);
const co = (a: number, b: number): number => E.ties.get(key(a, b))?.co ?? 0;
const tieAt = (a: number, b: number): Tie => {
  const t = E.ties.get(key(a, b));
  if (!t) throw new Error(`${D[a].name} and ${D[b].name} are not connected on the invented network`);
  return t;
};
const joined = (a: string, b: string): Tie => tieAt(at(a), at(b));
const nodeOf = (scene: Scene, name: string): SceneNode => {
  const n = scene.nodes.find((x) => D[x.k].name === name);
  if (!n) throw new Error(`${name} is not on this map`);
  return n;
};

/** The rule the map of everyone draws by: each member's first `k` lines, among the lines kept and the people shown. */
function firstLines(src: TieSet, k: number, member: readonly boolean[], show: readonly boolean[], keep: (t: Tie) => boolean = () => true): string[] {
  const out = new Set<string>();
  src.adj.forEach((ties, i) => {
    if (member[i]) for (const t of ties.filter((x) => keep(x) && show[other(x, i)]).slice(0, k)) out.add(key(t.a, t.b));
  });
  return Array.from(out).sort();
}

/** The closest collaborators outside a community: whoever a member's first two connections lead to. */
function outsiders(member: readonly boolean[]): number[] {
  const out = new Set<number>();
  E.adj.forEach((ties, i) => {
    if (member[i]) for (const t of ties.slice(0, Math.max(net.k0, 2))) if (!member[other(t, i)]) out.add(other(t, i));
  });
  return Array.from(out).sort(byNumber);
}

/**
 * The invented network with more papers on it: the same invented people, and one more invented paper between
 * Maya Chen and each of `extra` people she has none with. Nobody on the invented network has more than fourteen
 * connections, and the first-dozen rule of a person's own map only shows past fourteen.
 */
function crowded(extra: number): Net {
  const input = JSON.parse(JSON.stringify(fixtureNetInput())) as NetInput;
  const maya = input.people.find((p) => p.name === "Maya Chen");
  if (!maya) throw new Error("Maya Chen is not on the invented network");
  const taken = new Set(maya.papers.flatMap((p) => p.with));
  for (const q of input.pairs) if (q.shared.length && (q.a === maya.id || q.b === maya.id)) taken.add(q.a === maya.id ? q.b : q.a);
  const more = input.people.filter((p) => p.id !== maya.id && !taken.has(p.id)).slice(0, extra);
  if (more.length < extra) throw new Error(`only ${more.length} people are left to write with`);
  more.forEach((p, k) => {
    const paper = { pmid: String(90005000 + k), year: 2012 + (k % 9), authors: 5, led: false, title: `Invented extra paper ${k + 1}` };
    maya.papers.push({ ...paper, with: [p.id] });
    p.papers.push({ ...paper, with: [maya.id] });
  });
  return hydrate(buildPack(input, BUILT));
}

describe("a map as it opens", () => {
  it("starts with nothing chosen, on the community of the page header or on the person asked for", () => {
    expect(initialState("web", net, scope)).toEqual({ wc: null, wx: 0, wk: 0, wt: 0, wv: 0, wd: 0, wh: null, wg: null, ws: null, wq: "", wl: 0, wn: 8, np: null, pid: null, ev: null, en: 0, eh: null, ex: null, el: 0, pq: "" });
    expect(initialState("web", net, { ...scope, chosen: immunox.id }).wc).toEqual([immunox.id]);
    // a community the viewer is not offered is no choice, and a person's own map is about the person whatever the header says
    expect(initialState("web", net, { ...scope, chosen: "somewhere-else" }).wc).toBeNull();
    expect(initialState("ego", net, { ...scope, chosen: immunox.id }, idOf("Maya Chen"))).toMatchObject({ wc: null, pid: idOf("Maya Chen") });
    // someone Atlas does not hold has no map
    const nobody = initialState("ego", net, scope, "fixture-atlas-99");
    expect(nobody.pid).toBeNull();
    expect(sceneOf("ego", net, scope, nobody, 1)).toBeNull();
    // typing goes to the map's own search, and starts the lists of the map of everyone from the top
    expect(typed("web", "chen")).toEqual({ wq: "chen", wn: 8 });
    expect(typed("ego", "chen")).toEqual({ pq: "chen" });
  });
});

describe("the map of everyone", () => {
  const scene = drawWeb(web());

  it("has everyone on it, a line for every connection and none for shared subjects", () => {
    expect(scene.nodes.map((n) => n.k)).toEqual(D.map((_, i) => i));
    expect(scene.nodes.map((n) => n.label)).toEqual(D.map((p) => p.short));
    expect(keysOf(scene.edges)).toEqual(keysOf(E.list));
    const lines = new Set(keysOf(scene.edges));
    for (const t of P.list) expect(lines.has(key(t.a, t.b))).toBe(false);
    // papers together are one kind of line; an NIH project or a trial with no joint paper is another
    for (const e of scene.edges) {
      const t = tieAt(e.a, e.b);
      expect(e).toMatchObject({ kind: t.co ? "papers" : "award", co: t.co, level: t.level, fresh: t.isNew, lit: true });
      expect(e.tone).toEqual(S.of[e.a] === S.of[e.b] ? toneOf(S.of[e.a]) : null);
    }
    expect(scene.edges.filter((e) => e.kind === "award").map((e) => `${D[e.a].name} and ${D[e.b].name}`).sort()).toEqual(["Omar Bell and Tomas Okoro", "Sana Ellis and Inés Duarte"]);
    // someone with no connection is an open, dotted point
    const alone = ["Emeka Brightwater", "Greta Corwin", "Nils Delacroix"];
    expect(scene.nodes.filter((n) => n.hollow).map((n) => D[n.k].name).sort()).toEqual(alone);
    expect(scene.nodes.filter((n) => n.dotted).map((n) => D[n.k].name).sort()).toEqual(alone);
    expect(scene).toMatchObject({ key: "web|[null,false,[]]", focus: null, pad: 0.3, say: "Each cluster is a group of people who publish together. Select a group or a person to look closer." });
    expect(scene.fit).toEqual(scene.home);
  });

  it("names each group, rings the people who link groups, and sizes a point by its connections", () => {
    expect(scene.discs.map((d) => d.id).sort(byNumber)).toEqual(S.G.map((g) => g.id).sort(byNumber));
    for (const d of scene.discs) {
      const people = S.of.filter((g) => g === d.id).length;
      expect(d).toMatchObject({ n: people, ghost: false, title: net.title(d.id, 2), short: net.title(d.id, 1), sub: `${people} investigators`, ti: d.id, lit: true });
    }
    const ringed = scene.nodes.filter((n) => n.ring).map((n) => n.k);
    expect(ringed).toEqual(D.map((_, i) => i).filter((i) => S.bridge[i].lead.length >= 2));
    expect(ringed.length).toBeGreaterThan(0);
    for (const x of scene.nodes) for (const y of scene.nodes) if (E.adj[x.k].length > E.adj[y.k].length) expect(x.r).toBeGreaterThan(y.r);
    // each band joins two groups, and counts the pairs and the papers across them
    expect(scene.bands.length).toBeGreaterThan(0);
    for (const band of scene.bands) {
      const cross = E.list.filter((t) => key(S.of[t.a], S.of[t.b]) === key(band.a, band.b));
      expect(band).toMatchObject({ n: cross.length, papers: cross.reduce((sum, t) => sum + t.co, 0), dotted: false, lit: true });
    }
  });

  it("draws each person's few closest connections first, and more at each step, without taking a line off the map", () => {
    const closest = [net.k0, net.k0 + 2, 8, Infinity];
    const drawn = ([0, 1, 2, 3] as const).map((wd) => {
      const picture = drawWeb(web({ wd }));
      expect(keysOf(picture.edges)).toEqual(keysOf(E.list));
      return keysOf(picture.edges.filter((e) => e.on));
    });
    drawn.forEach((lines, level) => expect(lines).toEqual(firstLines(E, closest[level], everyone, everyone)));
    // "closest" rests on each person's connections coming heaviest first
    for (const ties of E.adj) for (let k = 1; k < ties.length; k++) expect(ties[k - 1].w).toBeGreaterThanOrEqual(ties[k].w);
    expect(drawn[0].length).toBeLessThan(E.list.length);
    for (let level = 1; level < 4; level++) for (const line of drawn[level - 1]) expect(drawn[level]).toContain(line);
    expect(drawn[3]).toEqual(keysOf(E.list));
    // everyone with a connection keeps a line at the first step
    const kept = new Set(drawn[0].flatMap((line) => line.split("|")));
    D.forEach((_, i) => expect(kept.has(String(i))).toBe(E.adj[i].length > 0));
  });

  it("can draw only the collaborations that began recently", () => {
    const fresh = E.list.filter((t) => t.isNew);
    const recent = drawWeb(web({ wv: 1 }));
    expect(fresh.length).toBeGreaterThan(0);
    expect(keysOf(recent.edges)).toEqual(keysOf(fresh));
    expect(keysOf(recent.edges.filter((e) => e.on))).toEqual(firstLines(E, net.k0, everyone, everyone, (t) => t.isNew));
    expect(recent.edges.every((e) => e.fresh && e.kind === "papers")).toBe(true);
    expect(recent.nodes.some((n) => n.ring)).toBe(false);
    expect(recent.say).toBe(`Lines are collaborations that began since ${since}. Select a person or a group.`);
  });

  it("can draw shared subjects instead: pairs with no paper together, kept apart from connections", () => {
    const shared = drawWeb(web({ wv: 2 }));
    expect(P.list.length).toBeGreaterThan(0);
    expect(keysOf(shared.edges)).toEqual(keysOf(P.list));
    expect(shared.edges.every((e) => e.kind === "subjects" && e.co === 0 && !E.ties.has(key(e.a, e.b)))).toBe(true);
    expect(keysOf(shared.edges.filter((e) => e.on))).toEqual(firstLines(P, net.k0, everyone, everyone));
    expect(shared.bands.length).toBeGreaterThan(0);
    for (const band of shared.bands) expect(band).toMatchObject({ dotted: true, papers: 0, n: P.list.filter((t) => key(S.of[t.a], S.of[t.b]) === key(band.a, band.b)).length });
    expect(shared).toMatchObject({ quiet: true, say: "Dotted lines join people who publish on the same subjects and have no paper together. Select a band, a group or a person." });
    expect(shared.nodes.some((n) => n.ring)).toBe(false);
    // what a line means never moves anyone, or changes who is on the map
    for (const picture of [shared, drawWeb(web({ wv: 1 }))]) {
      expect(picture.key).toBe(scene.key);
      expect(picture.nodes.map((n) => [n.k, n.x, n.y])).toEqual(scene.nodes.map((n) => [n.k, n.x, n.y]));
    }
  });
});

describe("the communities chosen", () => {
  it("shows one community's people and the connections among them", () => {
    for (const c of communities) {
      const scene = drawWeb(web({ wc: [c.id] }));
      expect(placesOf(scene.nodes)).toEqual(placesIn(c.members));
      expect(keysOf(scene.edges)).toEqual(keysOf(E.list.filter((t) => c.members[t.a] && c.members[t.b])));
      expect(keysOf(scene.edges.filter((e) => e.on))).toEqual(firstLines(E, net.k0, c.members, c.members));
      expect(scene.key).toBe(`web|[["${c.id}"],false,[]]`);
    }
    // every community chosen, none, or one the viewer is not offered: no finer choice
    const all = drawWeb(web());
    for (const wc of [[immunox.id, diabetes.id], [diabetes.id, immunox.id], [], ["somewhere-else"]]) expect(drawWeb(web({ wc }))).toEqual(all);
    expect(drawWeb(web({ wc: ["somewhere-else", immunox.id] })).key).toBe(`web|[["${immunox.id}"],false,[]]`);
  });

  it("counts each member's closest collaborators outside, and shows them only when asked", () => {
    for (const c of communities) {
      const out = outsiders(c.members);
      const V = webView(net, scope, web({ wc: [c.id] }));
      expect(out.length).toBeGreaterThan(0);
      expect([V.nOut, placesIn(V.outside)]).toEqual([out.length, out]);
      const show = c.members.map((member, i) => member || out.includes(i));
      const scene = drawWeb(web({ wc: [c.id], wx: 1 }));
      expect(placesOf(scene.nodes)).toEqual(placesIn(show));
      // an outsider is an open point, and every line has a member at one end
      for (const n of scene.nodes) if (!c.members[n.k]) expect(n.hollow).toBe(true);
      expect(keysOf(scene.edges)).toEqual(keysOf(E.list.filter((t) => show[t.a] && show[t.b] && (c.members[t.a] || c.members[t.b]))));
      expect(keysOf(scene.edges.filter((e) => e.on))).toEqual(firstLines(E, net.k0, c.members, show));
      expect(scene.key).toBe(`web|[["${c.id}"],true,[]]`);
    }
    // with nobody left out there is nobody outside
    expect(webView(net, scope, web({ wx: 1 })).nOut).toBe(0);
    // one community on offer is a real choice: it came from the page header
    const one: MapScope = { ...scope, communities: [immunox], chosen: immunox.id };
    expect(placesOf(drawWeb(initialState("web", net, one), one).nodes)).toEqual(placesIn(immunox.members));
    // someone who serves a list of communities sees those together, never everyone Atlas holds, and the people outside stay on offer
    const own: MapScope = { ...scope, communities: [immunox], ownOnly: true };
    expect(placesOf(drawWeb(initialState("web", net, own), own).nodes)).toEqual(placesIn(immunox.members));
    expect(webView(net, own, initialState("web", net, own)).nOut).toBe(outsiders(immunox.members).length);
    const both: MapScope = { ...scope, ownOnly: true };
    expect(drawWeb(initialState("web", net, both), both).key).toBe(`web|[["${immunox.id}","${diabetes.id}"],false,[]]`);
  });

  it("can colour by community, and then show only what joins people who share none", () => {
    const plain = drawWeb(web());
    const scene = drawWeb(web({ wk: 1 }));
    // two colours for someone in two; the groups' own colours and rings are set aside
    for (const n of scene.nodes) {
      const mine = communities.flatMap((c, i) => (c.members[n.k] ? [toneOf(i)] : []));
      expect([n.tone, n.tone2]).toEqual([mine[0] ?? PLAIN, mine[1] ?? null]);
    }
    expect(scene.nodes.filter((n) => n.tone2).length).toBeGreaterThan(0);
    expect(scene.nodes.some((n) => n.ring)).toBe(false);
    for (const d of scene.discs) expect(d).toMatchObject({ tone: PLAIN, ti: TONES.length, title: net.title(d.id, 2) });
    // no place and no line changes
    expect(scene.key).toBe(plain.key);
    expect(scene.edges.map((e) => [e.a, e.b, e.on])).toEqual(plain.edges.map((e) => [e.a, e.b, e.on]));
    const apart = E.list.filter((t) => !communities.some((c) => c.members[t.a] && c.members[t.b]));
    const between = drawWeb(web({ wk: 1, wt: 1 }));
    expect(apart.length).toBeGreaterThan(0);
    expect(keysOf(between.edges)).toEqual(keysOf(apart));
    expect(between.nodes).toHaveLength(D.length);
    // "only between" is a way of looking at the comparison: without the colours, or with one community chosen, it does nothing
    expect(keysOf(drawWeb(web({ wt: 1 })).edges)).toEqual(keysOf(E.list));
    expect(drawWeb(web({ wc: [immunox.id], wk: 1, wt: 1 }))).toEqual(drawWeb(web({ wc: [immunox.id] })));
  });
});

describe("what is chosen on the map of everyone", () => {
  const maya = at("Maya Chen");
  const sana = at("Sana Ellis");
  const first = firstLines(E, net.k0, everyone, everyone);
  const withFirst = (more: Tie[]): string[] => Array.from(new Set([...first, ...keysOf(more)])).sort();

  it("a group, or two: the discs, their people and the lines among them light up", () => {
    const g = groupOf("Maya Chen");
    expect(pickOf("web", net, scope, web({ ws: idOf("Omar Bell"), wn: 28 }), { kind: "disc", id: g })).toEqual({ patch: { wg: [g], ws: null, np: null, wn: 8 } });
    const scene = drawWeb(web({ wg: [g] }));
    const inside = E.list.filter((t) => S.of[t.a] === g && S.of[t.b] === g);
    expect(scene.discs.filter((d) => d.lit).map((d) => d.id)).toEqual([g]);
    expect(placesOf(scene.nodes.filter((n) => n.lit))).toEqual(placesIn(S.of.map((x) => x === g)));
    expect(keysOf(scene.edges.filter((e) => e.lit))).toEqual(keysOf(inside));
    // the group's steadier lines are drawn as well as each person's closest, and the camera goes to the group
    expect(keysOf(scene.edges.filter((e) => e.on))).toEqual(withFirst(inside.filter((t) => t.level >= 2)));
    const disc = scene.discs.find((d) => d.id === g);
    expect(scene.fit).toEqual(disc ? [disc.x - disc.r, disc.y - disc.r, disc.x + disc.r, disc.y + disc.r] : null);
    expect(scene).toMatchObject({ pad: 0.8, say: `${net.title(g, 2)}. Select a person, or the open map to see every group.` });
    expect(drawWeb(web({ wg: [99] }))).toEqual(drawWeb(web()));
    // two groups, from the band between them: every line across the two is drawn
    const [a, b] = [groupOf("Omar Bell"), g].sort(byNumber);
    const cross = E.list.filter((t) => a !== b && key(S.of[t.a], S.of[t.b]) === key(a, b));
    expect(cross.length).toBeGreaterThan(0);
    expect(pickOf("web", net, scope, web(), { kind: "band", a, b })).toEqual({ patch: { wg: [a, b], ws: null, np: null, wn: 8 } });
    const two = drawWeb(web({ wg: [a, b] }));
    expect(two.discs.filter((d) => d.lit).map((d) => d.id).sort(byNumber)).toEqual([a, b]);
    expect(keysOf(two.edges.filter((e) => e.lit))).toEqual(keysOf(E.list.filter((t) => [a, b].includes(S.of[t.a]) && [a, b].includes(S.of[t.b]))));
    expect(keysOf(two.edges.filter((e) => e.on))).toEqual(withFirst(cross));
    expect(two.say).toBe(`${net.title(a, 1)} and ${net.title(b, 1)}. Select a person or a line, or the open map to see every group.`);
  });

  it("a person: they and the people they are connected to light up, with every one of their lines", () => {
    const st = web({ ws: D[maya].id });
    expect(pickOf("web", net, scope, web({ wn: 28 }), { kind: "node", k: maya })).toEqual({ patch: { ws: D[maya].id, np: null, wn: 8 } });
    const scene = drawWeb(st);
    expect(placesOf(scene.nodes.filter((n) => n.lit))).toEqual([maya, ...E.adj[maya].map((t) => other(t, maya))].sort(byNumber));
    expect(scene.nodes.filter((n) => n.chosen).map((n) => n.k)).toEqual([maya]);
    expect(keysOf(scene.edges.filter((e) => e.lit))).toEqual(keysOf(E.adj[maya]));
    expect(keysOf(scene.edges.filter((e) => e.on))).toEqual(withFirst(E.adj[maya]));
    // under each name, what joins the two
    for (const n of scene.nodes) expect(n.sub).toBe(co(maya, n.k) ? tieShort(tieAt(maya, n.k)) : "");
    expect(nodeOf(scene, "Sana Ellis").sub).toBe("14 papers");
    expect(scene.say).toBe("The people lit are connected to Chen. Select one for the evidence, or the open map to let go.");
    // with them chosen, a connection opens the evidence for the two; anyone else becomes the one chosen; the same person lets go
    expect(pickOf("web", net, scope, st, { kind: "node", k: sana })).toEqual({ patch: { pid: D[maya].id, np: D[sana].id } });
    expect(pickOf("web", net, scope, st, { kind: "node", k: at("Tomas Okoro") })).toEqual({ patch: { ws: idOf("Tomas Okoro"), np: null, wn: 8 } });
    expect(pickOf("web", net, scope, st, { kind: "node", k: maya })).toEqual({ patch: { ws: null, np: null, wn: 8 } });
    // it goes by the kind of line being drawn: Chen and Bell share subjects, Chen and Ellis have papers
    const shared = web({ ws: D[maya].id, wv: 2 });
    expect(pickOf("web", net, scope, shared, { kind: "node", k: at("Omar Bell") })).toEqual({ patch: { pid: D[maya].id, np: idOf("Omar Bell") } });
    expect(pickOf("web", net, scope, shared, { kind: "node", k: sana })).toEqual({ patch: { ws: D[sana].id, np: null, wn: 8 } });
    expect(placesOf(drawWeb(shared).nodes.filter((n) => n.lit))).toEqual([maya, ...P.adj[maya].map((t) => other(t, maya))].sort(byNumber));
    // someone with no line of this kind, and someone who is not on the map
    const alone = drawWeb(web({ ws: idOf("Emeka Brightwater") }));
    expect(alone.say).toBe("Brightwater has no connection of this kind among the people shown.");
    expect(alone.nodes.filter((n) => n.lit).map((n) => n.k)).toEqual([at("Emeka Brightwater")]);
    expect(drawWeb(web({ wc: [immunox.id], ws: idOf("Omar Bell") })).nodes.every((n) => n.lit && !n.chosen)).toBe(true);
  });

  it("a pair: the two light up with the one line between them", () => {
    expect(pickOf("web", net, scope, web(), { kind: "edge", a: maya, b: sana })).toEqual({ patch: { pid: D[maya].id, np: D[sana].id, ws: null } });
    // the person already chosen comes first and stays chosen; anyone else chosen is let go
    expect(pickOf("web", net, scope, web({ ws: D[sana].id }), { kind: "edge", a: maya, b: sana })).toEqual({ patch: { pid: D[sana].id, np: D[maya].id, ws: D[sana].id } });
    expect(pickOf("web", net, scope, web({ ws: idOf("Omar Bell") }), { kind: "edge", a: maya, b: sana })).toEqual({ patch: { pid: D[maya].id, np: D[sana].id, ws: null } });
    const scene = drawWeb(web({ pid: D[maya].id, np: D[sana].id }));
    expect(scene.focus).toEqual({ a: maya, b: sana, miss: false });
    expect(placesOf(scene.nodes.filter((n) => n.lit))).toEqual([maya, sana]);
    expect(scene.edges.filter((e) => key(e.a, e.b) === key(maya, sana))).toMatchObject([{ focus: true, on: true, lit: true, level: 3, kind: "papers", co: 14 }]);
    expect(scene.edges.filter((e) => e.lit)).toHaveLength(1);
    expect(scene.say).toBe(`Chen and Ellis · ${tieLine(now, joined("Maya Chen", "Sana Ellis"), 3)}`);
    // both have to be on the map
    expect(drawWeb(web({ pid: D[maya].id, np: D[sana].id, wh: [D[sana].id] })).focus).toBeNull();
    expect(drawWeb(web({ np: D[sana].id })).focus).toBeNull();
  });

  it("a pair with no paper together: the line is what does join them, and whoever has published with both is shown", () => {
    const open = (a: string, b: string) => drawWeb(web({ pid: idOf(a), np: idOf(b) }));
    // an NIH project both lead
    const project = open("Omar Bell", "Tomas Okoro");
    expect(project.focus?.miss).toBe(true);
    expect(project.edges.filter((e) => e.focus)).toMatchObject([{ kind: "award", co: 0, on: true, lit: true }]);
    expect(project.say).toBe("Bell and Okoro · 1 NIH project together");
    // a trial; Chen has papers with both, so she and her two lines are lit
    const duarte = at("Inés Duarte");
    const both = D.map((_, x) => x).filter((x) => x !== sana && x !== duarte && co(sana, x) && co(x, duarte));
    expect(both).toEqual([maya]);
    expect(viaOf(net, scope, sana, duarte)).toEqual(both);
    const trial = open("Sana Ellis", "Inés Duarte");
    expect(placesOf(trial.nodes.filter((n) => n.lit))).toEqual([maya, sana, duarte].sort(byNumber));
    expect(nodeOf(trial, "Maya Chen").sub).toBe("published with both");
    expect(keysOf(trial.edges.filter((e) => e.bridge))).toEqual([key(maya, sana), key(maya, duarte)].sort());
    // shared subjects are drawn as what they are, never as a connection
    const shared = open("Inés Duarte", "Noor Vance");
    expect(shared.edges.filter((e) => e.focus)).toMatchObject([{ kind: "subjects", co: 0 }]);
    expect(shared.say).toBe("Duarte and Vance · 4 shared subjects · no joint paper");
    // two people the record does not join have no line at all
    const nothing = open("Jonah Reyes", "Lena Brandt");
    expect(nothing.focus).toEqual({ a: at("Jonah Reyes"), b: at("Lena Brandt"), miss: true });
    expect(nothing.edges.some((e) => e.focus || e.lit)).toBe(false);
    expect(nothing.say).toBe("Reyes and Brandt · no paper together");
    // and people with a paper together need nobody in between
    expect(viaOf(net, scope, maya, sana)).toEqual([]);
  });

  it("is let go one step at a time, and a second select opens a person's own map only where the viewer has a page for them", () => {
    let st = web({ wg: [groupOf("Maya Chen")], ws: D[maya].id, pid: D[maya].id, np: D[sana].id, wn: 28 });
    const steps: Patch[] = [];
    for (let k = 0; k < 5; k++) {
      const next = pickOf("web", net, scope, st, null);
      if (!next?.patch) break;
      steps.push(next.patch);
      st = { ...st, ...next.patch };
    }
    expect(steps).toEqual([{ np: null }, { ws: null, wn: 8 }, { wg: null, wn: 8 }]);
    expect(hrefs.filter(Boolean)).toHaveLength(5);
    expect(pickOf("web", net, scope, web(), { kind: "node", k: maya, dbl: true })).toEqual({ href: hrefs[maya] });
    expect(pickOf("ego", net, scope, ego("Sana Ellis"), { kind: "node", k: maya, dbl: true })).toEqual({ href: hrefs[maya] });
    // Jonah Reyes is on the map and has no page here: nothing happens
    expect(hrefs[at("Jonah Reyes")]).toBeNull();
    expect(pickOf("web", net, scope, web(), { kind: "node", k: at("Jonah Reyes"), dbl: true })).toBeNull();
    expect(pickOf("ego", net, scope, ego("Maya Chen"), { kind: "node", k: at("Jonah Reyes"), dbl: true })).toBeNull();
    // and neither does a point or a line that is not there
    expect(pickOf("web", net, scope, web(), { kind: "node", k: 99 })).toBeNull();
    expect(pickOf("web", net, scope, web(), { kind: "edge", a: maya, b: 99 })).toBeNull();
  });

  it("people can be taken off the map and brought back", () => {
    const before = drawWeb(web());
    const gone = [maya, at("Omar Bell")];
    const wh = gone.map((i) => D[i].id);
    const show = D.map((_, i) => !gone.includes(i));
    const scene = drawWeb(web({ wh }));
    expect(placesOf(scene.nodes)).toEqual(placesIn(show));
    expect(keysOf(scene.edges)).toEqual(keysOf(E.list.filter((t) => show[t.a] && show[t.b])));
    expect(keysOf(scene.edges.filter((e) => e.on))).toEqual(firstLines(E, net.k0, show, show));
    for (const d of scene.discs) expect(d.n).toBe(S.of.filter((g, i) => g === d.id && show[i]).length);
    expect(scene.key).toBe(`web|[null,false,${JSON.stringify(wh)}]`);
    expect(drawWeb(web({ wh: null }))).toEqual(before);
    expect(drawWeb(web({ wh: ["fixture-atlas-99"] }))).toEqual(before);
    // a group left with fewer than three people is a faint disc with no name, and cannot be looked at closely
    const small = S.G.reduce((x, y) => (y.members.length < x.members.length ? y : x));
    const few = drawWeb(web({ wh: small.members.slice(2).map((i) => D[i].id), wg: [small.id] }));
    expect(few.discs.find((d) => d.id === small.id)).toMatchObject({ n: 2, ghost: true, title: "", short: "", sub: "", tone: PLAIN });
    expect(few.bands.some((band) => band.a === small.id || band.b === small.id)).toBe(false);
    expect(few.nodes.every((n) => n.lit)).toBe(true);
  });

  it("a name typed lights the people it names, or the two people of a pair with their line", () => {
    const lit = (q: string, patch: Patch = {}) => placesOf(drawWeb(web({ ...typed("web", q), ...patch })).nodes.filter((n) => n.lit));
    for (const q of ["okoro", "OKORO", "  tomas   okoro ", "okoro tomas"]) expect(lit(q)).toEqual([at("Tomas Okoro")]);
    for (const q of ["ines", "Inés", "duarte, inés"]) expect(lit(q)).toEqual([at("Inés Duarte")]);
    expect(lit("bell")).toEqual([at("Omar Bell"), at("Ravi Bell")].sort(byNumber));
    expect(lit("zzzz")).toEqual([]);
    // only among the people shown
    expect(lit("bell", { wc: [immunox.id] })).toEqual([]);
    expect(lit("chen", { wh: [idOf("Mira Chen")] })).toEqual([maya]);
    // two names are a pair: the two, and the line between them even when it was not among the first drawn
    const late = E.list.find((t) => !first.includes(key(t.a, t.b)));
    if (!late) throw new Error("every line is drawn at the first step");
    const pair = drawWeb(web(typed("web", `${D[late.a].name} ${D[late.b].name}`)));
    expect(placesOf(pair.nodes.filter((n) => n.lit))).toEqual([late.a, late.b].sort(byNumber));
    expect(pair.edges.filter((e) => e.lit)).toMatchObject([{ a: late.a, b: late.b, on: true }]);
    // the record has nothing on these two, and they are still found side by side
    const st = web(typed("web", "reyes brandt"));
    expect(namedPairs(net, webView(net, scope, st), "reyes brandt")).toEqual([[at("Jonah Reyes"), at("Lena Brandt")]]);
    expect(placesOf(drawWeb(st).nodes.filter((n) => n.lit))).toEqual([at("Jonah Reyes"), at("Lena Brandt")].sort(byNumber));
    expect(drawWeb(st).edges.some((e) => e.lit)).toBe(false);
    // the lists beside the map get the same answer
    const found = matchesIn(net, scope, webView(net, scope, web()), "okoro");
    expect(found.people).toEqual([at("Tomas Okoro")]);
    expect(keysOf([...found.co, ...found.other])).toEqual(keysOf(E.adj[at("Tomas Okoro")]));
    // and a search is set aside while someone is chosen
    expect(nodeOf(drawWeb(web({ ...typed("web", "okoro"), ws: D[maya].id })), "Tomas Okoro").lit).toBe(false);
  });
});

describe("the line above the map of everyone, for what the pointer is on", () => {
  const say = (st: MapState, hit: Hit | null): string => sayOf("web", net, scope, st, hit);
  const maya = at("Maya Chen");

  it("a person: their group, and how many of the others they are connected to, in the words of the lines being drawn", () => {
    const rings = drawWeb(web()).nodes.map((n) => n.ring);
    D.forEach((p, k) => {
      const name = `${p.name}${S.of[k] >= 0 ? ` · ${net.title(S.of[k], 1)}` : ""}`;
      const deg = E.adj[k].length;
      const b = S.bridge[k];
      const link = rings[k] ? ` · the main link to ${b.lead.length < b.reach.size ? `${b.lead.length} of the ${b.reach.size}` : b.reach.size === 2 ? "both" : `all ${b.reach.size}`} other groups they are connected to` : "";
      expect(say(web(), { kind: "node", k })).toBe(`${name} · ${deg ? `connected to ${deg} of the other ${D.length - 1}` : "no paper with anyone else shown"}${link}`);
      expect(say(web({ wv: 1 }), { kind: "node", k })).toBe(`${name} · ${nn(E.adj[k].filter((t) => t.isNew).length, "new collaboration", "new collaborations")}`);
      expect(say(web({ wv: 2 }), { kind: "node", k })).toBe(`${name} · ${P.adj[k].length ? `shares subjects with ${P.adj[k].length} here and has no paper with them` : "no shared subjects listed here"}`);
    });
    expect(say(web(), { kind: "node", k: at("Nils Delacroix") })).toBe("Nils Delacroix · no paper with anyone else shown");
    // by community when communities are compared, and marked when from outside the community chosen
    expect(say(web({ wk: 1 }), { kind: "node", k: maya })).toBe(`Maya Chen · ${immunox.name} and ${diabetes.name} · connected to ${E.adj[maya].length} of the other ${D.length - 1}`);
    const out = outsiders(immunox.members);
    const k = out[0];
    const deg = E.adj[k].filter((t) => immunox.members[other(t, k)]).length;
    expect(say(web({ wc: [immunox.id], wx: 1 }), { kind: "node", k })).toContain(` · connected to ${deg} of the other ${immunox.members.filter(Boolean).length + out.length - 1} · outside the chosen community`);
    // with someone chosen, a person they are connected to reads as the pair
    const st = web({ ws: D[maya].id });
    expect(say(st, { kind: "node", k: at("Sana Ellis") })).toBe(`Chen and Ellis · ${tieLine(now, joined("Maya Chen", "Sana Ellis"), 4)} · select for the evidence`);
    expect(say(st, { kind: "node", k: at("Tomas Okoro") })).toBe(say(web(), { kind: "node", k: at("Tomas Okoro") }));
    // and nothing is said for nothing: the map's own line shows then
    expect(say(web(), null)).toBe("");
    expect(say(web(), { kind: "node", k: 99 })).toBe("");
  });

  it("a line, a group or a band: the two people, or the people and pairs counted among what is shown", () => {
    const line = (a: string, b: string) => say(web(), { kind: "edge", a: at(a), b: at(b) });
    expect(line("Maya Chen", "Sana Ellis")).toBe(`Chen and Ellis · ${tieLine(now, joined("Maya Chen", "Sana Ellis"), 4)}`);
    expect(line("Maya Chen", "Sana Ellis")).toMatch(/^Chen and Ellis · 14 papers together, \d{4}–\d{4}/);
    expect(line("Omar Bell", "Tomas Okoro")).toBe("Bell and Okoro · 1 NIH project together");
    expect(line("Sana Ellis", "Inés Duarte")).toBe("Ellis and Duarte · 1 clinical trial together");
    expect(line("Inés Duarte", "Noor Vance")).toBe("Duarte and Vance · 4 shared subjects · no joint paper");
    // two people with one last name are told apart by their whole names
    expect(line("Maya Chen", "Mira Chen")).toMatch(/^Maya Chen and Mira Chen · \d+ papers? together/);
    expect(line("Jonah Reyes", "Lena Brandt")).toBe("Reyes and Brandt");
    for (const g of S.G) {
      const inside = (list: Tie[]) => list.filter((t) => S.of[t.a] === g.id && S.of[t.b] === g.id).length;
      const head = `${net.title(g.id, 2)} · ${nn(S.of.filter((x) => x === g.id).length, "investigator", "investigators")}`;
      expect(say(web(), { kind: "disc", id: g.id })).toBe(`${head} · ${nn(inside(E.list), "connected pair", "connected pairs")} · select to look closer`);
      expect(say(web({ wv: 1 }), { kind: "disc", id: g.id })).toBe(`${head} · ${nn(inside(E.list.filter((t) => t.isNew)), "pair", "pairs")} newly publishing together · select to look closer`);
      expect(say(web({ wv: 2 }), { kind: "disc", id: g.id })).toBe(`${head} · ${nn(inside(P.list), "pair", "pairs")} sharing subjects with no joint paper · select to look closer`);
    }
    for (const band of drawWeb(web()).bands) expect(say(web(), { kind: "band", a: band.a, b: band.b })).toBe(`${net.title(band.a, 1)} and ${net.title(band.b, 1)} · ${nn(band.n, "pair", "pairs")} across the two, ${nn(band.papers, "paper", "papers")} · select to see both groups`);
    for (const band of drawWeb(web({ wv: 2 })).bands)
      expect(say(web({ wv: 2 }), { kind: "band", a: band.a, b: band.b })).toBe(`${net.title(band.a, 1)} and ${net.title(band.b, 1)} · ${nn(band.n, "pair", "pairs")} across the two share subjects and have no joint paper · select to see both groups`);
    // with someone hidden these are that view's own counts
    const g = S.of[maya];
    expect(say(web({ wh: [D[maya].id] }), { kind: "disc", id: g })).toContain(` · ${nn(S.of.filter((x) => x === g).length - 1, "investigator", "investigators")} · `);
  });
});

describe("one person's own map", () => {
  const maya = at("Maya Chen");
  const sana = at("Sana Ellis");
  const mine = E.adj[maya];
  const around = mine.map((t) => other(t, maya));

  it("puts the person at the centre and their connections on rings around them, the closest nearest", () => {
    const scene = drawEgo(ego("Maya Chen"));
    expect(scene).toMatchObject({ kind: "ego", ego: maya, key: `ego|${D[maya].id}|0`, focus: null, discs: [], bands: [] });
    expect(scene.nodes[0]).toMatchObject({ k: maya, x: 0, y: 0, ego: true });
    expect(placesOf(scene.nodes.slice(1))).toEqual([...around].sort(byNumber));
    expect(scene.rings.map((ring) => ring.label)).toEqual(["Closest", "Regular", "Occasional"]);
    scene.rings.forEach((ring, k) => expect(ring.n).toBe(mine.filter((t) => 3 - t.level === k).length));
    for (const n of scene.nodes.slice(1)) {
      const t = tieAt(maya, n.k);
      expect(Math.hypot(n.x, n.y)).toBeCloseTo(scene.rings[3 - t.level].r, 6);
      expect(n.sub).toBe(tieShort(t));
    }
    // a line from the centre to each; the lines among them wait until they are asked for
    const among = E.list.filter((t) => around.includes(t.a) && around.includes(t.b));
    expect(scene.edges.filter((e) => !e.among).map((e) => [e.a, e.b, e.on])).toEqual(scene.nodes.slice(1).map((n) => [maya, n.k, true]));
    expect(among.length).toBeGreaterThan(0);
    expect(keysOf(scene.edges.filter((e) => e.among))).toEqual(keysOf(among));
    expect(scene.edges.some((e) => e.among && e.on)).toBe(false);
    expect(drawEgo(ego("Maya Chen", { el: 1 })).edges.every((e) => e.on)).toBe(true);
    expect(scene.say).toBe("The closer a person sits to Chen, the more the two have worked together. Select a person for the evidence.");
  });

  it("shows the first dozen when there are more than fourteen, the closest first, and more a dozen at a time", () => {
    const view = (n: Net, patch: Patch = {}) => {
      const e = at("Maya Chen", n);
      const scene = drawEgo(ego("Maya Chen", patch, n), n);
      return { e, scene, ties: n.E.adj[e], on: placesOf(scene.nodes.slice(1)) };
    };
    const firstOf = (v: { e: number; ties: Tie[] }, from: number, to: number) => v.ties.slice(from, to).map((t) => other(t, v.e)).sort(byNumber);
    // fourteen: everyone
    const fits = view(crowded(EGO_ALL - mine.length));
    expect(fits.ties).toHaveLength(EGO_ALL);
    expect(fits.on).toEqual(firstOf(fits, 0, EGO_ALL));
    // fifteen: the dozen who weigh most, and nobody left off outweighs anyone on
    const over = crowded(EGO_ALL + 1 - mine.length);
    const dozen = view(over);
    expect(dozen.ties).toHaveLength(EGO_ALL + 1);
    expect(dozen.on).toEqual(firstOf(dozen, 0, EGO_FIRST));
    expect(Math.max(...dozen.ties.slice(EGO_FIRST).map((t) => t.w))).toBeLessThanOrEqual(Math.min(...dozen.ties.slice(0, EGO_FIRST).map((t) => t.w)));
    // one taken off leaves fourteen, and fourteen all fit
    expect(view(over, { eh: [over.people[other(dozen.ties[0], dozen.e)].id] }).on).toEqual(firstOf(dozen, 1, EGO_ALL + 1));
    // thirty: a dozen, then a dozen more, never fewer than the first dozen, and all of them when asked
    const many = crowded(30 - mine.length);
    const all = view(many);
    expect(all.ties).toHaveLength(30);
    expect(all.on).toEqual(firstOf(all, 0, EGO_FIRST));
    expect(view(many, { en: EGO_FIRST + EGO_STEP }).on).toEqual(firstOf(all, 0, EGO_FIRST + EGO_STEP));
    expect(view(many, { en: 5 }).on).toEqual(firstOf(all, 0, EGO_FIRST));
    expect(view(many, { en: 999 }).on).toEqual(firstOf(all, 0, 30));
    // someone taken off gives their place to the next closest; someone picked by name is on the map whatever their place
    expect(view(many, { eh: [many.people[other(all.ties[0], all.e)].id] }).on).toEqual(firstOf(all, 1, EGO_FIRST + 1));
    const last = other(all.ties[29], all.e);
    const picked = view(many, { np: many.people[last].id }).scene;
    expect(picked.nodes).toHaveLength(1 + EGO_FIRST + 1);
    expect(picked.nodes.find((n) => n.k === last)).toMatchObject({ chosen: true, lit: true });
    // past twenty-four on the map, the outer ring keeps its names and drops the line under them
    for (const n of view(many, { en: 30 }).scene.nodes.slice(1)) {
      const t = many.E.ties.get(key(all.e, n.k));
      expect(n.sub).toBe(t && t.level > 1 ? tieShort(t) : "");
    }
  });

  it("opens a connection up to show their own closest connections, five at most, on an outer ring", () => {
    // counted again: the opened person's closest who are not at the centre, on the map, or shown this way already
    const beyond = (opened: number, taken: number[]) => E.adj[opened].map((t) => other(t, opened)).filter((o) => !taken.includes(o)).slice(0, EGO_OPEN);
    const scene = drawEgo(ego("Maya Chen", { ex: [D[sana].id] }));
    const second = scene.nodes.filter((n) => n.second).map((n) => n.k);
    expect(second).toEqual(beyond(sana, [maya, ...around]));
    expect(second.map((k) => D[k].name)).toEqual(["Tomas Okoro"]);
    expect(scene.edges.filter((e) => e.second)).toMatchObject(second.map((k) => ({ a: sana, b: k, on: true, kind: "papers" })));
    expect(nodeOf(scene, "Sana Ellis").open).toBe(true);
    expect(scene.fit[2]).toBeGreaterThan(drawEgo(ego("Maya Chen")).fit[2]);
    // five at most for each, and nobody twice
    const okoro = at("Tomas Okoro");
    const st = ego("Sana Ellis", { ex: [D[maya].id, D[okoro].id] });
    const taken = [sana, ...E.adj[sana].map((t) => other(t, sana))];
    const one = beyond(maya, taken);
    const two = beyond(okoro, [...taken, ...one]);
    expect(one).toHaveLength(EGO_OPEN);
    expect(mine.length - 1 - one.length).toBeGreaterThan(0);
    expect(egoView(net, st, sana).second.map((s) => [s.parent, s.k])).toEqual([...one.map((k) => [maya, k]), ...two.map((k) => [okoro, k])]);
    expect(new Set(drawEgo(st).nodes.map((n) => n.k)).size).toBe(drawEgo(st).nodes.length);
    // someone who is not on the map, or whose only connection is the centre, adds nobody
    for (const name of ["Tomas Okoro", "Lucia Whitlock"]) expect(drawEgo(ego("Maya Chen", { ex: [idOf(name)] })).nodes.some((n) => n.second)).toBe(false);
  });

  it("has a second view for shared subjects: dotted, ringed by how many subjects, never mixed with connections", () => {
    const scene = drawEgo(ego("Maya Chen", { ev: 1 }));
    expect(scene.key).toBe(`ego|${D[maya].id}|1`);
    expect(placesOf(scene.nodes.slice(1))).toEqual(P.adj[maya].map((t) => other(t, maya)).sort(byNumber));
    expect(scene.nodes.slice(1).map((n) => D[n.k].name).sort()).toEqual(["Emeka Brightwater", "Omar Bell"]);
    expect(scene.nodes.slice(1).every((n) => n.hollow && n.dotted && n.sub === "2 shared subjects" && !E.ties.has(key(maya, n.k)))).toBe(true);
    expect(scene.edges.every((e) => e.kind === "subjects" && e.co === 0)).toBe(true);
    expect(scene.say).toBe("Dotted lines join Chen to people who publish on the same subjects and have no paper together. Select a person.");
    // four subjects sit nearest, then three, then two
    const ringOf = (name: string, sharing: string): number => {
      const picture = drawEgo(ego(name, { ev: 1 }));
      const n = nodeOf(picture, sharing);
      return picture.rings.findIndex((ring) => Math.abs(ring.r - Math.hypot(n.x, n.y)) < 1e-6);
    };
    expect(drawEgo(ego("Emeka Brightwater")).rings.map((ring) => ring.label)).toEqual(["Four or more shared subjects", "Three shared subjects", "Two shared subjects"]);
    expect([ringOf("Inés Duarte", "Noor Vance"), ringOf("Eli Navarro", "Arjun Tanaka"), ringOf("Emeka Brightwater", "Maya Chen")]).toEqual([0, 1, 2]);
    // someone with no connection who shares subjects with someone opens on this view; someone with neither has only themself
    expect(egoView(net, ego("Emeka Brightwater"), at("Emeka Brightwater")).view).toBe(1);
    expect(egoView(net, ego("Maya Chen"), maya).view).toBe(0);
    expect(drawEgo(ego("Emeka Brightwater", { ev: 0 }))).toMatchObject({ rings: [], say: "Brightwater has no accepted paper with anyone else in Atlas." });
    const nobody = drawEgo(ego("Nils Delacroix"));
    expect(nobody.nodes).toHaveLength(1);
    expect(nobody).toMatchObject({ edges: [], rings: [], fit: [-2, -2, 2, 2], say: "Delacroix has no accepted paper with anyone else in Atlas." });
  });

  it("opens the evidence for the person selected, with whoever has published with both where the two have no paper", () => {
    const st = ego("Maya Chen");
    const open = ego("Maya Chen", { np: D[sana].id });
    expect(pickOf("ego", net, scope, st, { kind: "node", k: sana })).toEqual({ patch: { np: D[sana].id } });
    expect(pickOf("ego", net, scope, st, { kind: "edge", a: sana, b: maya })).toEqual({ patch: { np: D[sana].id } });
    // the same person again, or the open map, lets go; the centre and the open map do nothing while nothing is open
    for (const hit of [{ kind: "node", k: sana }, { kind: "edge", a: maya, b: sana }, null] as Array<Hit | null>) expect(pickOf("ego", net, scope, open, hit)).toEqual({ patch: { np: null } });
    for (const hit of [{ kind: "node", k: maya }, null] as Array<Hit | null>) expect(pickOf("ego", net, scope, st, hit)).toBeNull();
    const scene = drawEgo(open);
    expect(scene.focus).toEqual({ a: maya, b: sana, miss: false });
    expect(placesOf(scene.nodes.filter((n) => n.lit))).toEqual([maya, sana]);
    expect(scene.edges.filter((e) => e.lit)).toMatchObject([{ a: maya, b: sana, focus: true }]);
    // Okoro has no paper with Chen: he is put on the map, with Ellis, who has papers with both, lit between them
    const okoro = at("Tomas Okoro");
    const far = drawEgo(ego("Maya Chen", { np: D[okoro].id }));
    expect(far.focus).toEqual({ a: maya, b: okoro, miss: true });
    expect(nodeOf(far, "Tomas Okoro")).toMatchObject({ chosen: true, hollow: true, sub: "no joint paper" });
    expect(nodeOf(far, "Sana Ellis").sub).toBe("published with both");
    expect(keysOf(far.edges.filter((e) => e.lit))).toEqual([key(maya, sana), key(sana, okoro)].sort());
    // someone who shares subjects with them is put on it as that, and not as a connection
    const bell = drawEgo(ego("Maya Chen", { np: idOf("Omar Bell") }));
    expect(nodeOf(bell, "Omar Bell")).toMatchObject({ hollow: true, sub: "2 shared subjects" });
    expect(bell.say).toBe("Chen and Bell · 2 shared subjects · no joint paper");
    // the line above the map, for what the pointer is on
    const say = (state: MapState, hit: Hit | null): string => sayOf("ego", net, scope, state, hit);
    expect(say(st, { kind: "node", k: maya })).toBe(`Maya Chen · connected to ${mine.length} of the other ${D.length - 1}`);
    expect(say(st, { kind: "node", k: sana })).toBe(`Sana Ellis · ${tieLine(now, joined("Maya Chen", "Sana Ellis"), 4)}`);
    expect(say(st, { kind: "edge", a: maya, b: sana })).toBe(`Chen and Ellis · ${tieLine(now, joined("Maya Chen", "Sana Ellis"), 4)}`);
    expect(say(st, { kind: "node", k: at("Omar Bell") })).toBe("Omar Bell · 2 shared subjects · no joint paper");
    expect(say(ego("Maya Chen", { ex: [D[sana].id] }), { kind: "node", k: okoro })).toBe("Tomas Okoro · 7 papers with Ellis, none with Chen");
    expect(say(st, { kind: "node", k: okoro })).toBe("Tomas Okoro · no paper with Chen");
    for (const hit of [null, { kind: "disc", id: 0 }, { kind: "band", a: 0, b: 1 }] as Array<Hit | null>) expect(say(st, hit)).toBe("");
  });
});

describe("every picture", () => {
  it("holds together: everyone once, every line between two people on the map, and something said", () => {
    const [chen, ellis, bell, duarte] = ["Maya Chen", "Sana Ellis", "Omar Bell", "Inés Duarte"].map(idOf);
    const everyoneStates: Patch[] = [
      {},
      { wd: 1 },
      { wd: 3 },
      { wv: 1 },
      { wv: 2 },
      { wk: 1 },
      { wk: 1, wt: 1 },
      { wc: [immunox.id] },
      { wc: [immunox.id], wx: 1 },
      { wc: [diabetes.id], wx: 1, wv: 2 },
      { wg: [groupOf("Maya Chen")] },
      { wg: [0, 1] },
      { ws: chen },
      { ws: chen, wv: 2 },
      { pid: chen, np: ellis },
      { pid: ellis, np: duarte },
      { pid: duarte, np: idOf("Noor Vance") },
      { wh: [chen, bell] },
      { wh: D.slice(2).map((p) => p.id) },
      { wh: D.slice(1).map((p) => p.id) },
      typed("web", "bell"),
      typed("web", "chen ellis"),
      typed("web", "zzzz"),
    ];
    for (const patch of everyoneStates) {
      const st = web(patch);
      const scene = drawWeb(st);
      const what = JSON.stringify(patch);
      const on = new Set(scene.nodes.map((n) => n.k));
      expect(scene.nodes.length, what).toBe(webView(net, scope, st).nShown);
      expect(on.size, what).toBe(scene.nodes.length);
      expect(scene.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y) && n.r > 0), what).toBe(true);
      expect(scene.edges.every((e) => on.has(e.a) && on.has(e.b) && e.a !== e.b), what).toBe(true);
      // a line is there once; only the open pair's own line and the lines through whoever joins them are drawn over it
      const lines = scene.edges.filter((e) => !e.focus && !e.bridge).map((e) => key(e.a, e.b));
      expect(new Set(lines).size, what).toBe(lines.length);
      expect(scene.discs.every((d) => d.n === scene.nodes.filter((n) => n.g === d.id).length && d.ghost === d.n < 3), what).toBe(true);
      expect(scene.bands.every((band) => band.a < band.b && band.w > 0 && band.w <= 1 && band.n > 0), what).toBe(true);
      expect(scene.fit[2] > scene.fit[0] && scene.fit[3] > scene.fit[1] && scene.say.length > 0, what).toBe(true);
    }
    const ownStates: Array<[string, Patch]> = [
      ["Maya Chen", {}],
      ["Maya Chen", { ev: 1 }],
      ["Maya Chen", { el: 1 }],
      ["Maya Chen", { ex: [ellis] }],
      ["Maya Chen", { np: bell }],
      ["Maya Chen", { eh: [ellis] }],
      ["Sana Ellis", { ex: [chen] }],
      ["Omar Bell", {}],
      ["Emeka Brightwater", {}],
      ["Nils Delacroix", {}],
    ];
    for (const [name, patch] of ownStates) {
      const st = ego(name, patch);
      const scene = drawEgo(st);
      const what = `${name} ${JSON.stringify(patch)}`;
      const W = egoView(net, st, at(name));
      const on = new Set(scene.nodes.map((n) => n.k));
      expect(scene.nodes.length, what).toBe(1 + W.shown.length + W.second.length);
      expect(on.size, what).toBe(scene.nodes.length);
      expect(scene.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y) && n.r > 0), what).toBe(true);
      expect(scene.edges.every((e) => on.has(e.a) && on.has(e.b) && e.a !== e.b), what).toBe(true);
      expect(scene.rings.reduce((sum, ring) => sum + ring.n, 0), what).toBe(W.shown.length);
      expect(scene.fit[2] > 0 && scene.say.length > 0, what).toBe(true);
    }
  });
});
