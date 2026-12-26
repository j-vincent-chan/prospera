/**
 * What is said beside and around the two Connections maps, on the invented
 * network: the controls and what each one does, the counts, the lists, the
 * evidence for a pair, and the rules every sentence keeps to (no weight put
 * into words, nobody ranked, connections kept apart from shared subjects).
 *
 * Counts are made again here from the network, or read off the picture the
 * same state draws, so the words and the map cannot drift apart unnoticed.
 * How a pair's papers are worded once they are read is tested with
 * `pair-blocks.ts`; what the screens show, with the screens.
 */
import { describe, expect, it } from "vitest";
import type { Hit, MapCommunity, MapScope, Net, NetInput, Scene, Tie } from "@/lib/orbit/connections/model";
import { key, RECENT } from "@/lib/orbit/connections/netcalc";
import { buildPack, hydrate } from "@/lib/orbit/connections/pack";
import { panelOf, type Panel, type PanelBlock, type PanelButton, type PanelLink, type PanelRow } from "@/lib/orbit/connections/panel";
import { EGO_ALL, initialState, sayOf, sceneOf, typed, webView, type MapState, type Mode, type Patch } from "@/lib/orbit/connections/view";
import { foldText, listOf, nn, tieLine, toneOf } from "@/lib/orbit/connections/words";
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
const panel = (st: MapState, sc: MapScope = scope): Panel => panelOf("web", net, sc, st);
const own = (name: string, patch: Patch = {}, n: Net = net): Panel => panelOf("ego", n, scope, ego(name, patch, n));
const drawWeb = (st: MapState): Scene => {
  const scene = sceneOf("web", net, scope, st, 1.5);
  if (!scene) throw new Error("the map of everyone always has a picture");
  return scene;
};
const drawEgo = (st: MapState): Scene => {
  const scene = sceneOf("ego", net, scope, st, 1);
  if (!scene) throw new Error("this person is not on the network");
  return scene;
};

const byNumber = (x: number, y: number): number => x - y;
const other = (t: Tie, i: number): number => (t.a === i ? t.b : t.a);
const co = (a: number, b: number): number => E.ties.get(key(a, b))?.co ?? 0;
const tieAt = (a: number, b: number): Tie => {
  const t = E.ties.get(key(a, b));
  if (!t) throw new Error(`${D[a].name} and ${D[b].name} are not connected on the invented network`);
  return t;
};
const size = (c: MapCommunity): number => c.members.filter(Boolean).length;

/** Every block of a panel, those inside a fold or under a search field too. */
function blocksOf(p: Panel): PanelBlock[] {
  const out: PanelBlock[] = [];
  const walk = (b: PanelBlock): void => {
    out.push(b);
    if (b.type === "fold") b.blocks.forEach(walk);
    if (b.type === "search") b.results.forEach(walk);
  };
  p.sections.forEach((s) => s.blocks.forEach(walk));
  return out;
}
function block<T extends PanelBlock["type"]>(p: Panel, type: T, k: string): Extract<PanelBlock, { type: T }> {
  const found = blocksOf(p).find((b) => b.type === type && b.key === k);
  if (!found) throw new Error(`the panel has no ${type} "${k}"`);
  return found as Extract<PanelBlock, { type: T }>;
}
const sections = (p: Panel): string[] => p.sections.map((s) => s.key);
const has = (p: Panel, k: string): boolean => sections(p).includes(k) || blocksOf(p).some((b) => b.key === k);
const said = (p: Panel, k: string): string => block(p, "text", k).text;
const headed = (p: Panel, k: string): string => block(p, "heading", k).parts.map((x) => x.text).join("");
const rows = (p: Panel, k: string): PanelRow[] => block(p, "rows", k).rows;
const items = (p: Panel, k: string): Array<PanelButton | PanelLink> => block(p, "buttons", k).items;
const button = (p: Panel, k: string): PanelButton => {
  for (const b of blocksOf(p)) if (b.type === "buttons") for (const item of b.items) if (item.kind === "button" && item.key === k) return item;
  throw new Error(`the panel has no button "${k}"`);
};
const pressing = (list: Array<PanelButton | PanelLink>): Array<[string, Patch | null]> => list.map((x) => [x.label, x.kind === "button" ? x.patch : null]);

/** The invented network with one more invented paper between Maya Chen and each of `extra` people she has none with (see `view.test.ts`). */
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

describe("around the map of everyone", () => {
  const inBoth = D.filter((_, i) => immunox.members[i] && diabetes.members[i]).length;

  it("heads the page with who is shown", () => {
    expect(panel(web()).head).toEqual({ title: "Connections", also: `All communities · ${D.length} investigators in Atlas` });
    expect(panel(web({ wc: [immunox.id] })).head?.also).toBe(`${size(immunox)} investigators in Atlas belong to ${immunox.name}. ${inBoth} also belong to another community.`);
    // nobody belongs to "another" community where one is on offer; with none on offer there is nothing to name
    const one: MapScope = { ...scope, communities: [immunox], chosen: immunox.id };
    expect(panel(initialState("web", net, one), one).head?.also).toBe(`${size(immunox)} investigators in Atlas belong to ${immunox.name}.`);
    const none: MapScope = { ...scope, communities: [] };
    expect(panel(initialState("web", net, none), none).head?.also).toBe(`${D.length} investigators in Atlas`);
    // someone who serves a list of communities is told which they are
    const mine: MapScope = { ...scope, ownOnly: true };
    expect(panel(initialState("web", net, mine), mine).head?.also).toBe(`${immunox.name} and ${diabetes.name} · ${D.filter((_, i) => immunox.members[i] || diabetes.members[i]).length} investigators`);
  });

  it("offers the communities as chips, and the ways to look across them only when they apply", () => {
    const off = { np: null, ws: null, wg: null, wn: 8 };
    const tools = (st: MapState, sc: MapScope = scope) => {
      const t = panel(st, sc).tools;
      if (!t) throw new Error("the map of everyone has controls");
      return t;
    };
    const all = tools(web());
    expect(all.communities.map((c) => [c.label, c.count, c.on])).toEqual([["All", D.length, true], ...communities.map((c) => [c.name, size(c), false])]);
    expect(all.communities.map((c) => c.patch)).toEqual([{ ...off, wc: null, wx: 0 }, ...communities.map((c) => ({ ...off, wc: [c.id], wx: 0 }))]);
    expect([all.outside, all.between]).toEqual([null, null]);
    expect(all.compare).toMatchObject({ label: "Colour by community", on: false, patch: { wk: 1, wt: 0 } });
    // one chosen: its chip is on; choosing the other as well, or letting go of it, is choosing none
    const one = tools(web({ wc: [immunox.id], wx: 1 }));
    expect(one.communities.map((c) => c.on)).toEqual([false, true, false]);
    expect(one.communities.map((c) => c.patch)).toEqual([0, 1, 2].map(() => ({ ...off, wc: null, wx: 0 })));
    expect(one.outside).toMatchObject({ label: "Closest collaborators outside", count: webView(net, scope, web({ wc: [immunox.id] })).nOut, on: true, patch: { ...off, wx: 0 } });
    expect(tools(web({ wc: [immunox.id] })).outside).toMatchObject({ on: false, patch: { ...off, wx: 1 } });
    // with one community chosen there is nothing to compare
    expect(one.compare).toBeNull();
    // colours on: the chips wear them, and "only between" is offered
    const coloured = tools(web({ wk: 1 }));
    expect(coloured.communities.map((c) => c.tone)).toEqual([null, toneOf(0), toneOf(1)]);
    expect(coloured.compare).toMatchObject({ on: true, patch: { wk: 0, wt: 0 } });
    expect(coloured.between).toMatchObject({ label: "Only between communities", on: false, patch: { ...off, wt: 1 } });
    expect(tools(web({ wk: 1, wt: 1 })).between).toMatchObject({ on: true, patch: { ...off, wt: 0 } });
    // fewer than two communities on offer: no chips
    const single: MapScope = { ...scope, communities: [immunox], chosen: immunox.id };
    expect(tools(initialState("web", net, single), single).communities).toEqual([]);
    // someone who serves a list keeps the people outside on offer when going back to all of their communities
    const mine: MapScope = { ...scope, ownOnly: true };
    expect(tools({ ...initialState("web", net, mine), wc: [immunox.id], wx: 1 }, mine).communities[0].patch).toEqual({ ...off, wc: null, wx: 1 });
  });

  it("says what the lines mean and how many are drawn, in the map's own counts", () => {
    const tools = (patch: Patch) => {
      const t = panel(web(patch)).tools;
      if (!t) throw new Error("the map of everyone has controls");
      return t;
    };
    expect(tools({}).lines.options.map((o) => [o.label, o.on, o.patch])).toEqual([
      ["Worked together", true, { np: null, wn: 8, wv: 0 }],
      [`New since ${since}`, false, { np: null, wn: 8, wv: 1 }],
      ["Shared subjects, no joint paper", false, { np: null, wn: 8, wv: 2 }],
    ]);
    expect(tools({ wv: 2 }).lines.options.map((o) => o.on)).toEqual([false, false, true]);
    const closest = [net.k0, net.k0 + 2, 8, Infinity];
    for (const patch of [{}, { wv: 1 }, { wv: 2 }, { wc: [immunox.id] }, { wc: [diabetes.id], wx: 1 }, { wk: 1, wt: 1 }, { wh: [idOf("Maya Chen")] }] as Patch[])
      for (const wd of [0, 1, 2, 3] as const) {
        const scene = drawWeb(web({ ...patch, wd }));
        const [on, every] = [scene.edges.filter((e) => e.on).length, scene.edges.length];
        const detail = tools({ ...patch, wd }).detail;
        expect(every).toBeGreaterThan(0);
        expect(detail.status).toBe(on < every ? `Each person’s ${closest[wd]} closest · ${on} of ${every} lines` : `Every line · ${every}`);
        expect(detail.fewer.patch).toEqual(wd === 0 ? null : { wd: wd - 1 });
        expect(detail.more.patch).toEqual(wd === 3 || on === every ? null : { wd: wd + 1 });
      }
    expect(tools({}).detail.status).toMatch(/^Each person’s \d closest · \d+ of \d+ lines$/);
    // nothing joins the two people left: no lines to draw, and the words say what was looked for
    const left = panel(web({ wh: D.filter((p) => !["Greta Corwin", "Nils Delacroix"].includes(p.name)).map((p) => p.id) }));
    expect(left.tools?.detail).toMatchObject({ status: "No lines to draw", fewer: { patch: null }, more: { patch: null } });
    expect(said(left, "net-none")).toBe("No two of the people shown are connected: no accepted paper, NIH project or clinical trial names two of them.");
  });

  it("counts the people and pairs shown under the search field", () => {
    const count = (patch: Patch) => said(panel(web(patch)), "network-count");
    const drawn = (patch: Patch) => {
      const scene = drawWeb(web(patch));
      return [scene.nodes.length, scene.edges.length];
    };
    for (const [patch, words] of [
      [{}, "connected pairs"],
      [{ wv: 1 }, "new collaborations"],
      [{ wv: 2 }, "pairs sharing subjects"],
      [{ wh: [idOf("Maya Chen"), idOf("Omar Bell")] }, "connected pairs"],
    ] as Array<[Patch, string]>) {
      const [people, pairs] = drawn(patch);
      expect(count(patch)).toBe(`${people} investigators · ${pairs} ${words}`);
    }
    expect(count({ wc: [immunox.id] })).toBe(`${size(immunox)} investigators in ${immunox.name} · ${drawn({ wc: [immunox.id] })[1]} connected pairs`);
    const [shown, pairs] = drawn({ wc: [immunox.id], wx: 1 });
    expect(count({ wc: [immunox.id], wx: 1 })).toBe(`${size(immunox)} investigators in ${immunox.name}, with ${shown - size(immunox)} close collaborators from outside · ${pairs} connected pairs`);
    expect(count({ wk: 1, wt: 1 })).toBe(`${D.length} investigators · ${drawn({ wk: 1, wt: 1 })[1]} connected pairs between communities`);
    expect(count({ wh: D.slice(1).map((p) => p.id) })).toBe("With one investigator there is no pair to list.");
    // it is read out when it changes
    expect(block(panel(web()), "text", "network-count").status).toBe(true);
  });

  it("lists the groups, the communities side by side and who links the groups, all counted among what is shown", () => {
    const p = panel(web());
    expect(sections(p)).toEqual(["find", "groups", "comms", "bridges", "new", "gaps", "net-all", "network-rule"]);
    // the groups, each with its three most connected people: ordered by weight, which is never shown
    const strength = (i: number) => E.adj[i].reduce((sum, t) => sum + t.w, 0);
    expect(headed(p, "groups-h")).toBe(`${S.G.length} collaboration groups`);
    expect(rows(p, "groups-rows").map((r) => [r.name, r.why, r.patch, r.point, r.dots])).toEqual(
      S.G.map((g) => {
        const people = D.map((_, i) => i).filter((i) => S.of[i] === g.id);
        const most = people
          .filter((i) => E.adj[i].length)
          .sort((x, y) => strength(y) - strength(x) || x - y)
          .slice(0, 3)
          .map((i) => D[i].short);
        return [net.title(g.id, 2), `${people.length} investigators · most connected: ${most.join(", ")}`, { wg: [g.id], ws: null, np: null, wn: 8 }, { kind: "disc", id: g.id }, [toneOf(g.id)]];
      }),
    );
    expect(said(p, "groups-say")).toMatch(new RegExp(` ${nn(S.of.filter((g) => g < 0).length, "person sits", "people sit")} apart from these\\.$`));
    // the communities: the pairs inside each, and the pairs that join people who share none
    const inside = (c: MapCommunity) => E.list.filter((t) => c.members[t.a] && c.members[t.b]).length;
    const across = E.list.filter((t) => !communities.some((c) => c.members[t.a] && c.members[t.b])).length;
    expect(block(p, "facts", "comms-facts").items).toEqual([
      ...communities.map((c) => ({ label: c.name, value: `${size(c)} investigators · ${inside(c)} connected pairs inside` })),
      { label: "Between them", value: `${across} pairs join people who share no community · ${inBoth} investigators belong to more than one` },
    ]);
    expect(drawWeb(web(button(p, "net-cross").patch)).edges).toHaveLength(across);
    expect(has(panel(web({ wc: [immunox.id] })), "comms")).toBe(false);
    // who links the groups: the people ringed on the map
    const ringed = drawWeb(web()).nodes.filter((n) => n.ring).map((n) => D[n.k].name);
    expect(rows(p, "bridges-rows").map((r) => r.name).sort()).toEqual([...ringed].sort());
    for (const r of rows(p, "bridges-rows")) expect(r.why).toMatch(/^In .+ · the main link to (both|all \d+|\d+ of the \d+) other groups they are connected to$/);
    expect(said(p, "bridges-say")).toMatch(/, and are ringed on the map\.$/);
    expect(said(panel(web({ wk: 1 })), "bridges-say")).not.toMatch(/ringed/);
    expect([{ wv: 1 }, { wv: 2 }, { wk: 1, wt: 1 }].map((patch) => has(panel(web(patch as Patch)), "bridges"))).toEqual([false, false, false]);
  });

  it("lists what is new and where subjects are shared across groups, with a way to see each on the map", () => {
    const p = panel(web());
    const fresh = E.list.filter((t) => t.isNew);
    expect(said(p, "new-say")).toBe(`${fresh.length} pairs published together for the first time since ${since}.`);
    expect(rows(p, "new-rows").map((r) => [r.name, r.why, r.patch])).toEqual(fresh.slice(0, 4).map((t) => [`${D[t.a].name} and ${D[t.b].name}`, tieLine(now, t, 3), { pid: D[t.a].id, np: D[t.b].id }]));
    expect(drawWeb(web(button(p, "net-new").patch)).edges).toHaveLength(fresh.length);
    // already looking at them: no button; under shared subjects there is nothing new to list
    expect([has(panel(web({ wv: 1 })), "new"), has(panel(web({ wv: 1 })), "net-new"), has(panel(web({ wv: 2 })), "new")]).toEqual([true, false, false]);
    // pairs of groups whose people share subjects: counted again from the pairs across the two
    const gaps = rows(p, "gaps-rows");
    expect(gaps.length).toBeGreaterThan(0);
    for (const r of gaps) {
      const [a, b] = r.patch.wg ?? [];
      const across = (list: Tie[]) => list.filter((t) => key(S.of[t.a], S.of[t.b]) === key(a, b)).length;
      const sharing = across(P.list);
      expect(r).toMatchObject({ name: `${net.title(a, 1)} and ${net.title(b, 1)}`, dashed: true, point: null, patch: { wg: [a, b], wv: 2, ws: null, np: null, wn: 8 } });
      expect(r.why).toBe(`${nn(sharing, "pair shares subjects and has no joint paper", "pairs share subjects and have no joint paper")} · ${nn(across(E.list), "connected pair", "connected pairs")}`);
      // selecting it shows the two groups under shared subjects, and says the same number
      expect(said(panel(web(r.patch)), "two-say")).toBe(`${nn(sharing, "pair across these two groups shares", "pairs across these two groups share")} subjects and ${sharing === 1 ? "has" : "have"} no joint paper.`);
    }
    expect(has(panel(web({ wv: 1 })), "gaps")).toBe(false);
  });

  it("keeps the complete record in three lists that never mix connections with shared subjects", () => {
    const [papers, projects] = [E.list.filter((t) => t.co), E.list.filter((t) => !t.co)];
    const fold = (p: Panel) => block(p, "fold", "net-all");
    const tabs = (p: Panel) => block(p, "tabs", "allp-tabs").tabs;
    const p = panel(web());
    expect([fold(p).title, fold(p).aside]).toEqual(["Every pair", String(E.list.length + P.list.length)]);
    expect(tabs(p).map((t) => [t.label, t.count, t.on, t.disabled, t.patch])).toEqual([
      ["Papers together", papers.length, true, false, { wl: 0, wn: 8, np: null }],
      ["NIH project or trial, no joint paper", projects.length, false, false, { wl: 2, wn: 8, np: null }],
      ["Shared subjects, no joint paper", P.list.length, false, false, { wl: 1, wn: 8, np: null }],
    ]);
    // papers together, most first, eight at a time and then twenty more
    const listed = rows(p, "allp-rows");
    expect(listed[0]).toMatchObject({ why: "14 accepted papers together", dashed: false });
    expect(listed.map((r) => Number(r.why.split(" ")[0]))).toEqual(papers.map((t) => t.co).sort((x, y) => y - x).slice(0, 8));
    expect(button(p, "pairs-more")).toMatchObject({ label: `Show 20 more of ${papers.length}`, patch: { wn: 28 } });
    expect(rows(panel(web({ wn: 28 })), "allp-rows")).toHaveLength(28);
    expect(said(p, "allp-order")).toBe("Listed by number of papers together. Select a pair for the evidence.");
    // shared subjects: dashed rows that name the subjects, and never a count of papers
    const shared = panel(web({ wl: 1 }));
    expect(rows(shared, "allp-rows").every((r) => r.dashed && r.why.startsWith("Both publish on "))).toBe(true);
    expect(rows(shared, "allp-rows")[0]).toMatchObject({ name: "Noor Vance and Inés Duarte", why: "Both publish on Regulatory T cells, Clinical trials and Autoimmunity", patch: { pid: idOf("Noor Vance"), np: idOf("Inés Duarte") } });
    expect(said(shared, "allp-order")).toBe("Listed by number of shared subjects. Select a pair for the evidence.");
    // an NIH project or a trial with no joint paper
    const other3 = panel(web({ wl: 2 }));
    expect(rows(other3, "allp-rows").map((r) => r.why).sort()).toEqual(["1 NIH project together", "1 clinical trial together"]);
    expect(said(other3, "allp-order")).toBe("No accepted paper names both; an NIH project both lead, or an accepted trial that names both, joins them. Select a pair for the evidence.");
    // within a community the lists are its own, and a list with nothing in it is not offered: the first that has pairs opens
    const inside = (list: Tie[]) => list.filter((t) => diabetes.members[t.a] && diabetes.members[t.b]).length;
    expect(inside(projects)).toBe(0);
    expect(tabs(panel(web({ wc: [diabetes.id], wl: 2 }))).map((t) => [t.label, t.count, t.on])).toEqual([
      ["Papers together", inside(papers), true],
      ["Shared subjects, no joint paper", inside(P.list), false],
    ]);
    // hiding someone from the map takes nothing off the record
    expect(fold(panel(web({ wh: [idOf("Maya Chen")] }))).aside).toBe(fold(p).aside);
  });

  it("describes a group looked at closely, and two groups with what joins them", () => {
    const g = groupOf("Omar Bell");
    const p = panel(web({ wg: [g] }));
    const people = D.map((_, i) => i).filter((i) => S.of[i] === g);
    const inside = E.list.filter((t) => S.of[t.a] === g && S.of[t.b] === g);
    expect(sections(p)).toEqual(["find", "back", "group", "group-people", "group-links", "network-rule"]);
    expect(block(p, "back", "net-back")).toMatchObject({ label: "All groups", patch: { wg: null, ws: null, wn: 8 } });
    expect(block(p, "pills", "group-pills").items).toEqual([`${people.length} investigators`, `${inside.length} connected pairs`]);
    const mix = communities.map((c) => [people.filter((i) => c.members[i]).length, c.name] as const).filter((x) => x[0]);
    expect(said(p, "group-say")).toBe(`Many of them publish on ${listOf(S.G[g].subjects.slice(0, 4))}. ${mix.map((x) => `${x[0]} in ${x[1]}`).join(", ")}.`);
    // its people, the most connected first, each with their connections inside the group and outside it
    const listed = rows(p, "group-people-rows");
    expect(listed).toHaveLength(Math.min(8, people.length));
    expect(listed[0].name).toBe("Omar Bell");
    for (const r of listed) {
      const i = at(r.name);
      const here = inside.filter((t) => t.a === i || t.b === i).length;
      expect(r).toMatchObject({ patch: { ws: D[i].id, np: null, wn: 8 }, point: { kind: "node", k: i } });
      expect(r.why).toBe(E.adj[i].length ? `Connected to ${here} in this group and ${E.adj[i].length - here} outside it` : "No paper with anyone here yet · placed by subject");
    }
    expect(people.length).toBeGreaterThan(8);
    expect(button(p, "pairs-more").label).toBe(`Show ${people.length - 8} more of ${people.length}`);
    // the other groups it works with: the pairs and the papers across
    expect(rows(p, "group-links-rows").length).toBeGreaterThan(0);
    for (const r of rows(p, "group-links-rows")) {
      const o = (r.patch.wg ?? [])[1];
      const cross = E.list.filter((t) => key(S.of[t.a], S.of[t.b]) === key(g, o));
      expect(r).toMatchObject({ name: net.title(o, 2), why: `${nn(cross.length, "pair", "pairs")} · ${nn(cross.reduce((sum, t) => sum + t.co, 0), "paper", "papers")}`, patch: { wg: [g, o], ws: null, np: null, wn: 8 } });
    }
    // two groups: the pairs across, their papers, and each group alone a step away
    const [a, b] = [g, groupOf("Maya Chen")].sort(byNumber);
    const cross = E.list.filter((t) => a !== b && key(S.of[t.a], S.of[t.b]) === key(a, b));
    const two = panel(web({ wg: [a, b] }));
    expect(cross.length).toBeGreaterThan(1);
    expect(headed(two, "two-h")).toBe(`${net.title(a, 2)} and ${net.title(b, 2)}`);
    expect(said(two, "two-say")).toMatch(new RegExp(`^${cross.length} pairs are connected across these two groups, with ${cross.reduce((sum, t) => sum + t.co, 0)} papers in all\\. .+ carry most of it\\.$`));
    expect(rows(two, "two-rows").map((r) => [r.name, r.why])).toEqual(cross.slice(0, 8).map((t) => [`${D[t.a].name} and ${D[t.b].name}`, tieLine(now, t, 3)]));
    expect(pressing(items(two, "two-only"))).toEqual([
      [`Only ${net.title(a, 1)}`, { wg: [a], ws: null, wn: 8 }],
      [`Only ${net.title(b, 1)}`, { wg: [b], ws: null, wn: 8 }],
    ]);
    // two groups nothing joins
    const apart = S.G.flatMap((x) => S.G.map((y) => [x.id, y.id])).find(([x, y]) => x < y && !E.list.some((t) => key(S.of[t.a], S.of[t.b]) === key(x, y)));
    expect(apart).toBeDefined();
    expect(said(panel(web({ wg: apart })), "two-say")).toBe("Nobody shown in one group is connected to anybody shown in the other.");
  });

  it("describes a person chosen: who they are, what joins them to others, and the way to their own page", () => {
    const maya = at("Maya Chen");
    const p = panel(web({ ws: D[maya].id }));
    const g = S.of[maya];
    const mine = E.adj[maya];
    const inGroup = mine.filter((t) => S.of[other(t, maya)] === g).length;
    const reach = new Set(mine.map((t) => S.of[other(t, maya)]).filter((x) => x !== g)).size;
    expect(sections(p)).toEqual(["find", "back", "person", "person-pairs", "person-do", "network-rule"]);
    expect(block(p, "back", "net-back")).toMatchObject({ label: "All groups", patch: { ws: null, wn: 8 } });
    expect(said(p, "person-line").endsWith(` · ${immunox.name} · ${diabetes.name}`)).toBe(true);
    expect(button(p, "net-pg")).toMatchObject({ label: `${net.title(g, 2)} group`, patch: { wg: [g], ws: null, wn: 8 } });
    expect(said(p, "person-say")).toBe(`Connected to ${mine.length} of the other ${D.length - 1} people shown: ${inGroup} in this group and ${mine.length - inGroup} in ${reach} other groups.`);
    // the people they are connected to, the closest first: by weight, not by the number of papers
    expect(rows(p, "person-rows").map((r) => [r.name, r.why, r.patch])).toEqual(mine.slice(0, 8).map((t) => [D[other(t, maya)].name, tieLine(now, t, 4), { pid: D[maya].id, np: D[other(t, maya)].id }]));
    expect(button(p, "pairs-more").label).toBe(`Show ${mine.length - 8} more of ${mine.length}`);
    // their own map and their profile, because the viewer has a page for them; and the way off the map
    expect(items(p, "person-do")).toEqual([
      { kind: "link", key: "net-open", label: "Open Chen's own map", href: hrefs[maya], to: "connections" },
      { kind: "link", key: "net-profile", label: "Open profile", href: hrefs[maya], to: "profile" },
      { kind: "button", key: "net-hide", label: "Hide from the map", patch: { wh: [D[maya].id], ws: null, wn: 8 } },
    ]);
    // no page, no links
    expect(items(panel(web({ ws: idOf("Jonah Reyes") })), "person-do").map((x) => x.key)).toEqual(["net-hide"]);
    // someone who links groups is said to; inside a group the way back is to the group
    expect(said(panel(web({ ws: idOf("Omar Bell") })), "person-say")).toMatch(/ The main link between this group and .+ and .+\.$/);
    expect(block(panel(web({ wg: [g], ws: D[maya].id })), "back", "net-back")).toMatchObject({ label: "Back to the group", patch: { ws: null, wn: 8 } });
    // under shared subjects the words change with the lines
    const shared = panel(web({ ws: D[maya].id, wv: 2 }));
    expect(said(shared, "person-say")).toBe(`Shares subjects with ${P.adj[maya].length} people shown here and has no paper with them.`);
    expect(headed(shared, "person-pairs-h")).toBe("Most shared subjects first");
    expect(rows(shared, "person-rows").every((r) => r.dashed)).toBe(true);
    // and someone with no connection
    expect(said(panel(web({ ws: idOf("Emeka Brightwater") })), "person-say")).toBe("Brightwater has no accepted paper with anyone else in Atlas, and sits beside the group whose subjects are closest.");
  });

  it("takes people off the map and brings them back, by the panel's own controls", () => {
    const first = panel(web());
    const [chen, bell] = [idOf("Maya Chen"), idOf("Omar Bell")];
    let st = web({ ws: chen });
    st = { ...st, ...button(panel(st), "net-hide").patch, ws: bell };
    st = { ...st, ...button(panel(st), "net-hide").patch };
    expect(st).toMatchObject({ wh: [chen, bell], ws: null });
    const p = panel(st);
    const scene = drawWeb(st);
    expect(scene.nodes).toHaveLength(D.length - 2);
    expect(said(p, "network-count")).toBe(`${scene.nodes.length} investigators · ${scene.edges.length} connected pairs`);
    expect(said(p, "hidden-say")).toBe("2 people are hidden from the map. Select a name to show it again.");
    expect(items(p, "hidden-names").map((x) => [x.label, x.kind === "button" ? x.aside : null, x.kind === "button" ? x.patch : null])).toEqual([
      ["Maya Chen", "×", { wh: [bell] }],
      ["Omar Bell", "×", { wh: [chen] }],
      ["Show all again", undefined, { wh: null }],
    ]);
    // one name back, then the other: the panel is as it was
    st = { ...st, ...button(p, `unhide-${chen}`).patch };
    expect(said(panel(st), "hidden-say")).toBe("1 person is hidden from the map. Select a name to show it again.");
    expect(items(panel(st), "hidden-names")).toHaveLength(1);
    st = { ...st, ...button(panel(st), `unhide-${bell}`).patch };
    expect(st.wh).toBeNull();
    expect(panel(st)).toEqual(first);
  });

  it("answers a typed name with the people and the pairs it finds", () => {
    const find = (q: string, patch: Patch = {}) => panel(web({ ...typed("web", q), ...patch }));
    const okoro = at("Tomas Okoro");
    const one = find("okoro");
    expect(block(one, "search", "atlas-network")).toMatchObject({ field: "wq", label: "Find an investigator or a pair", placeholder: "One name or two last names", value: "okoro" });
    expect(said(one, "network-count")).toBe(`${E.adj[okoro].length + P.adj[okoro].length} matching pairs · 1 matching investigator`);
    expect(items(one, "net-found")).toEqual([{ kind: "button", key: `net-person-${D[okoro].id}`, label: "Tomas Okoro", patch: { ws: D[okoro].id, wq: "", np: null, wn: 8 }, point: { kind: "node", k: okoro } }]);
    // a list with nothing in it is shown, and cannot be opened
    expect(block(one, "tabs", "pair-tabs").tabs.map((t) => [t.label, t.count, t.on, t.disabled])).toEqual([
      ["Papers together", E.adj[okoro].filter((t) => t.co).length, true, false],
      ["NIH project or trial, no joint paper", E.adj[okoro].filter((t) => !t.co).length, false, false],
      ["Shared subjects, no joint paper", P.adj[okoro].length, false, P.adj[okoro].length === 0],
    ]);
    // two last names: the pair; the list that has it opens, and a pair opened from here goes back to the matches
    const two = find("Duarte Vance");
    expect(said(two, "network-count")).toBe("1 matching pair");
    expect(rows(two, "pair-rows")).toMatchObject([{ name: "Noor Vance and Inés Duarte", dashed: true, why: "Both publish on Regulatory T cells, Clinical trials and Autoimmunity" }]);
    expect(block(two, "tabs", "pair-tabs").tabs.filter((t) => t.on).map((t) => t.label)).toEqual(["Shared subjects, no joint paper"]);
    expect(block(find("Duarte Vance", rows(two, "pair-rows")[0].patch), "back", "pair-back")).toMatchObject({ label: "Back to matches", patch: { np: null } });
    // two people the record has nothing on can still be put side by side
    const loose = find("reyes brandt");
    expect(said(loose, "network-count")).toBe("1 matching pair");
    expect(rows(loose, "loose-rows")).toMatchObject([
      { name: "Jonah Reyes and Lena Brandt", dashed: true, why: "No accepted paper, NIH project or trial together, and too few shared subjects to list", patch: { pid: idOf("Jonah Reyes"), np: idOf("Lena Brandt") } },
    ]);
    expect(said(loose, "loose-say")).toBe("Select a pair to see the two side by side.");
    // nobody; somebody with no pair; and more people than fit in a row
    expect([said(find("zzzz"), "network-count"), said(find("zzzz"), "net-nomatch")]).toEqual(["0 matching pairs", "No investigator or pair matches. To compare any two people, type both last names."]);
    expect([said(find("delacroix"), "network-count"), said(find("delacroix"), "net-pickname")]).toEqual(["0 matching pairs · 1 matching investigator", "Select a name to see that person on the map."]);
    expect(block(find("e"), "fold", "net-people")).toMatchObject({ title: "Matching investigators", aside: String(D.filter((x) => foldText(x.name).includes("e")).length) });
    // and only among the people of the community chosen
    expect(said(find("bell", { wc: [immunox.id] }), "network-count")).toBe("0 matching pairs");
  });

  it("lays out the evidence for a pair: what joins them, year by year, and the records behind it", () => {
    const open = (a: string, b: string) => panel(web({ pid: idOf(a), np: idOf(b) }));
    const [maya, sana] = [at("Maya Chen"), at("Sana Ellis")];
    const t = tieAt(maya, sana);
    const p = open("Maya Chen", "Sana Ellis");
    expect(sections(p)).toEqual(["back", "pair", "pair-why", "pair-papers", "pair-group", "pair-subjects", "pair-only", "pair-links"]);
    expect(block(p, "back", "pair-back")).toMatchObject({ label: "Back to the map", patch: { np: null } });
    expect(headed(p, "pair-h")).toBe("Maya Chen and Sana Ellis");
    expect(block(p, "pills", "pair-tags").items).toEqual(["14 accepted papers together", `${t.first}–${t.last}`, ...(t.recent ? [`${t.recent} since ${since}`] : []), ...(t.led2 ? [`Both lead authors on ${t.led2}`] : [])]);
    expect(said(p, "pair-why")).toBe(`14 accepted papers together, ${t.first} to ${t.last}.`);
    // the years: one bar a year from the first paper to the results year
    const years = block(p, "years", "pair-years").years;
    expect(years).toMatchObject({ first: t.first, end: now, most: Math.max(...t.years.map((y) => y[1])) });
    expect(years.cells.map((c) => c[0])).toEqual(Array.from({ length: now - t.first + 1 }, (_, k) => t.first + k));
    expect(years.cells.reduce((sum, c) => sum + c[1], 0)).toBe(14);
    expect(years.read).toMatch(/^Papers together by year: \d{4}, \d+(; \d{4}, \d+)*\.$/);
    // the papers themselves are read when the pair is opened: four places are kept for them
    expect(blocksOf(p).filter((b) => b.type === "slot").map((b) => b.key)).toEqual(["pair-papers", "pair-group", "pair-subjects", "pair-only"]);
    expect(items(p, "pair-links")).toEqual([
      { kind: "link", key: "pair-first", label: "Open Chen's connections", href: hrefs[maya], to: "connections" },
      { kind: "link", key: "pair-centre", label: "Open Ellis's connections", href: hrefs[sana], to: "connections" },
    ]);
    expect(p.pair).toEqual({ a: maya, b: sana, first: { id: D[maya].id, name: "Maya Chen", short: "Chen", href: hrefs[maya] }, second: { id: D[sana].id, name: "Sana Ellis", short: "Ellis", href: hrefs[sana] }, co: 14, groupTagAt: 2, whyMore: "both", listed: false });
    // an NIH project both lead and no paper: the project is the evidence, and no place is kept for papers together
    const project = open("Omar Bell", "Tomas Okoro");
    expect(block(project, "pills", "pair-tags").items).toEqual(["No accepted paper together", "1 NIH project together"]);
    expect(said(project, "pair-why")).toBe("No accepted paper together.");
    expect(block(project, "records", "pair-awards").items).toEqual([{ key: "R01DK990003-0", by: "R01DK990003 · 2024–2026", text: "Invented imaging of islets in children at risk", href: null, note: "Both principal investigators" }]);
    expect(said(project, "pair-via")).toBe("No one in Atlas has accepted papers with both.");
    expect([has(project, "pair-papers"), has(project, "pair-years")]).toEqual([false, false]);
    expect(items(project, "pair-links").map((x) => x.key)).toEqual(["pair-first"]);
    // a trial that names both, and who has published with both
    const trial = open("Sana Ellis", "Inés Duarte");
    expect(block(trial, "records", "pair-trials").items).toEqual([{ key: "NCT09900002-0", by: "NCT09900002 · 2025", text: "Invented trial of a tolerance-inducing treatment", href: "https://clinicaltrials.gov/study/NCT09900002", note: null }]);
    expect(said(trial, "pair-via")).toBe(`Maya Chen has accepted papers with both: 14 with Ellis and ${co(maya, at("Inés Duarte"))} with Duarte.`);
    // a centre grant both are named on is listed for context, and joins nobody
    const centre = open("Eli Navarro", "Omar Bell");
    expect(block(centre, "pills", "pair-tags").items).toEqual(["No accepted paper together"]);
    expect(said(centre, "pair-also-say")).toBe("Listed for context. Sharing a programme, centre or training grant does not by itself make a connection here.");
    expect(block(centre, "records", "pair-also").items).toMatchObject([{ by: "P30DK990004 · 2019–2026", text: "Invented diabetes research centre", note: "A centre, training or resource grant · an NIH profile here is not yet confirmed" }]);
    // a new collaboration is tagged as one; two people with one last name go by their whole names
    expect(block(open("Mira Chen", "Henrik Marchetti"), "pills", "pair-tags").items).toContain("A new collaboration");
    const chens = open("Maya Chen", "Mira Chen");
    expect([chens.pair?.first.short, chens.pair?.second.short]).toEqual(["Maya Chen", "Mira Chen"]);
    expect(chens.map?.readout).toMatch(/^Maya Chen and Mira Chen · /);
  });

  it("says whether Atlas lists a pair under shared subjects: yes, no, or not known from the map", () => {
    const pairOf = (a: string, b: string) => panel(web({ pid: idOf(a), np: idOf(b) })).pair;
    // listed: the tags and the sentence say so, with each one's papers on each subject, the first person's first
    expect(pairOf("Inés Duarte", "Noor Vance")).toMatchObject({ listed: true, whyMore: null, co: 0, groupTagAt: 2 });
    expect(pairOf("Maya Chen", "Omar Bell")).toMatchObject({ listed: true, whyMore: null });
    const listed = panel(web({ pid: idOf("Inés Duarte"), np: idOf("Noor Vance") }));
    expect(block(listed, "pills", "pair-tags").items).toEqual(["No accepted paper together", "4 shared subjects"]);
    expect(said(listed, "pair-why")).toBe(
      "No accepted paper together. Both publish on Regulatory T cells (4 and 6), Clinical trials (7 and 3), Autoimmunity (5 and 5) and Immune checkpoints (3 and 4). The numbers are accepted papers on that subject: Duarte's first, then Vance's.",
    );
    expect(said(panel(web({ pid: idOf("Noor Vance"), np: idOf("Inés Duarte") })), "pair-why")).toContain("Regulatory T cells (6 and 4), Clinical trials (3 and 7)");
    // not listed: papers together, or nothing at all
    expect(pairOf("Maya Chen", "Sana Ellis")).toMatchObject({ listed: false, whyMore: "both" });
    expect(pairOf("Jonah Reyes", "Lena Brandt")).toMatchObject({ listed: false, whyMore: "touch", groupTagAt: 1 });
    // not known: no paper together, and an NIH project or a trial joins them, so the map does not hold it
    expect(pairOf("Omar Bell", "Tomas Okoro")).toMatchObject({ listed: null, whyMore: null });
    expect(pairOf("Sana Ellis", "Inés Duarte")).toMatchObject({ listed: null, whyMore: null });
  });
});

describe("around one person's own map", () => {
  const maya = at("Maya Chen");
  const sana = at("Sana Ellis");
  const mine = E.adj[maya];

  it("says who they have worked with, lists the people on the map, and reads like the map", () => {
    const p = own("Maya Chen");
    const scene = drawEgo(ego("Maya Chen"));
    const g = S.of[maya];
    const inGroup = mine.filter((t) => S.of[other(t, maya)] === g).length;
    const others = new Set(mine.map((t) => S.of[other(t, maya)]).filter((x) => x !== g)).size;
    const began = mine.filter((t) => t.isNew).length;
    expect([p.head, p.tools, p.pair]).toEqual([null, null, null]);
    expect(sections(p)).toEqual(["egohead", "ego-list", "ego-find", "c-rule"]);
    expect(mine.every((t) => t.co > 0)).toBe(true);
    expect(said(p, "ego-lead")).toBe(
      `Chen has accepted papers with ${mine.length} of the other ${D.length - 1} investigators in Atlas. ${inGroup} of them are in the ${net.title(g, 1)} group, and ${mine.length - inGroup} in ${others} other groups.` +
        (began ? ` ${nn(began, "collaboration", "collaborations")} began since ${since}.` : "") +
        ` ${P.adj[maya].length} more share subjects with Chen and have no joint paper.`,
    );
    expect(block(p, "switch", "ego-show").options.map((o) => [o.label, o.count, o.on, o.patch])).toEqual([
      ["Worked with", mine.length, true, { ev: 0, en: 0, np: null, ex: null }],
      ["Shared subjects, no joint paper", P.adj[maya].length, false, { ev: 1, en: 0, np: null, ex: null }],
    ]);
    // the list is the map: the same people, the closest first
    expect(headed(p, "ego-h")).toBe("Closest collaborators");
    expect(rows(p, "ego-rows").map((r) => [r.name, r.why, r.patch, r.point])).toEqual(mine.map((t) => [D[other(t, maya)].name, tieLine(now, t, 4), { np: D[other(t, maya)].id }, { kind: "pair", a: maya, b: other(t, maya) }]));
    expect(rows(p, "ego-rows").map((r) => at(r.name)).sort(byNumber)).toEqual(scene.nodes.slice(1).map((n) => n.k).sort(byNumber));
    expect(said(p, "ego-count")).toBe(`All ${mine.length} are on the map and in this list.`);
    expect(block(p, "chip", "ego-among").chip).toMatchObject({ label: "Also draw the papers these people have with each other", on: false, patch: { el: 1 } });
    expect(block(own("Maya Chen", { el: 1 }), "chip", "ego-among").chip).toMatchObject({ on: true, patch: { el: 0 } });
    // round the map: the line above it is the picture's own, and the key counts the groups of the people on it
    const groups = S.G.map((x) => ({ label: net.title(x.id, 1), count: scene.nodes.slice(1).filter((n) => n.g === x.id).length, id: x.id }))
      .filter((x) => x.count)
      .sort((x, y) => y.count - x.count || x.id - y.id);
    expect(p.map?.readout).toBe(scene.say);
    expect(p.map?.key.map((k) => [k.label, k.count, k.point])).toEqual(groups.map((x) => [x.label, x.count, { kind: "disc", id: x.id }]));
    expect(p.map?.alt).toBe(`Map of Maya Chen's connections. ${said(p, "ego-lead")} The list beside the map gives the same people in text.`);
  });

  it("says when only the first dozen are shown, and offers the rest a dozen at a time", () => {
    const many = crowded(30 - mine.length);
    const step = (patch: Patch) => {
      const p = own("Maya Chen", patch, many);
      return [said(p, "ego-count"), rows(p, "ego-rows").length, pressing(items(p, "ego-step"))];
    };
    expect(step({})).toEqual([
      "The 12 Chen has worked with most, of 30, are on the map and in this list.",
      12,
      [
        ["Show 12 more", { en: 24 }],
        ["Show all 30", { en: 30 }],
      ],
    ]);
    expect(step({ en: 24 })).toEqual([
      "The 24 Chen has worked with most, of 30, are on the map and in this list.",
      24,
      [
        ["Show 6 more", { en: 30 }],
        ["Show fewer", { en: 0 }],
      ],
    ]);
    expect(step({ en: 30 })).toEqual(["All 30 are on the map and in this list.", 30, [["Show fewer", { en: 0 }]]]);
    // fifteen: three more is all there is, so there is no "show all"
    expect(pressing(items(own("Maya Chen", {}, crowded(EGO_ALL + 1 - mine.length)), "ego-step"))).toEqual([["Show 3 more", { en: 15 }]]);
  });

  it("offers, for the pair open, to add that person's closest connections to the map or to take them off it", () => {
    const id = D[sana].id;
    const tools = (patch: Patch) => items(own("Maya Chen", patch), "pair-tools");
    expect(tools({ np: id })).toEqual([
      { kind: "button", key: "pair-open", label: "Add Ellis's closest connections to the map", pressed: false, patch: { ex: [id], np: null } },
      { kind: "button", key: "pair-hide", label: "Hide Ellis from the map", patch: { eh: [id], ex: [], np: null } },
    ]);
    // pressing it puts them on the map; it then offers to take them off again
    expect(drawEgo(ego("Maya Chen", { ex: [id] })).nodes.filter((n) => n.second).map((n) => D[n.k].name)).toEqual(["Tomas Okoro"]);
    expect(tools({ np: id, ex: [id], eh: [idOf("Ada Lindqvist")] })).toEqual([
      { kind: "button", key: "pair-open", label: "Take Ellis's connections off the map", pressed: true, patch: { ex: [], np: null } },
      { kind: "button", key: "pair-hide", label: "Hide Ellis from the map", patch: { eh: [idOf("Ada Lindqvist"), id], ex: [], np: null } },
    ]);
    // someone whose only connection is the centre has nobody to add
    expect(tools({ np: idOf("Lucia Whitlock") }).map((x) => x.key)).toEqual(["pair-hide"]);
    // on a person's own map the way back is to their connections, and only the other person's page is offered
    const p = own("Maya Chen", { np: id });
    expect(block(p, "back", "pair-back")).toMatchObject({ label: "All connections", patch: { np: null } });
    expect(items(p, "pair-links").map((x) => x.key)).toEqual(["pair-centre"]);
    expect(p.map?.readout).toBe(drawEgo(ego("Maya Chen", { np: id })).say);
    // someone taken off the map is listed with a way back
    const hidden = own("Maya Chen", { eh: [id] });
    expect(said(hidden, "ego-count")).toBe(`All ${mine.length - 1} are on the map and in this list.`);
    expect(said(hidden, "hidden-say")).toBe("1 person is hidden from the map. Select a name to show it again.");
    expect(items(hidden, "hidden-names")).toMatchObject([{ label: "Sana Ellis", aside: "×", patch: { eh: null } }]);
  });

  it("has a second list for shared subjects, and says so in words when there is nobody to show", () => {
    const shared = own("Maya Chen", { ev: 1 });
    expect(headed(shared, "ego-h")).toBe("Shared subjects, no joint paper");
    expect(rows(shared, "ego-rows").map((r) => [r.name, r.dashed, r.why]).sort()).toEqual([
      ["Emeka Brightwater", true, "Both publish on Regulatory T cells and Antigen presentation"],
      ["Omar Bell", true, "Both publish on Type 1 diabetes and Immune tolerance"],
    ]);
    expect(said(shared, "ego-count")).toBe("All 2 are on the map and in this list.");
    expect(has(shared, "ego-among")).toBe(false);
    expect(shared.map?.alt.startsWith("Map of Maya Chen's shared subjects. ")).toBe(true);
    // no connection, and one person who shares subjects: the map opens on them
    const emeka = own("Emeka Brightwater");
    expect(said(emeka, "ego-lead")).toBe(`Brightwater has no accepted paper with any of the other ${D.length - 1} investigators in Atlas. 1 investigator shares subjects with Brightwater and has no joint paper.`);
    expect(said(emeka, "ego-count")).toBe("This one person is on the map.");
    expect(said(own("Emeka Brightwater", { ev: 0 }), "ego-empty")).toBe("Brightwater has no accepted paper with anyone else in Atlas.");
    // connections, and nobody who shares subjects
    const none = D.findIndex((_, i) => E.adj[i].length > 0 && !P.adj[i].length);
    expect(said(own(D[none].name, { ev: 1 }), "ego-empty")).toBe("None among the investigators in Atlas, under the rule explained below.");
    // nobody in either view: no empty map, and the words say so
    const nils = own("Nils Delacroix");
    expect(nils.map).toBeNull();
    expect(sections(nils)).toEqual(["egohead", "ego-list", "ego-find", "c-rule"]);
    expect(said(nils, "ego-lead")).toBe(`Delacroix has no accepted paper with any of the other ${D.length - 1} investigators in Atlas.`);
    expect(said(nils, "ego-empty")).toBe("Delacroix has no accepted paper with anyone else in Atlas.");
    // and someone Atlas does not hold has no panel at all
    expect(panelOf("ego", net, scope, initialState("ego", net, scope, "fixture-atlas-99"))).toEqual({ mode: "ego", head: null, tools: null, map: null, sections: [], pair: null });
  });

  it("finds anyone else by name to compare with, whether or not they are on the map", () => {
    const found = (q: string) => block(own("Maya Chen", typed("ego", q)), "search", "atlas-pair");
    expect(found("")).toMatchObject({ field: "pq", label: "Find or compare with another investigator", placeholder: "Type a name", value: "", results: [] });
    // each match says what joins the two, and selecting it opens the pair
    expect(found("bell").results).toEqual([
      {
        type: "buttons",
        key: "found-first",
        items: [
          { kind: "button", key: `found-${idOf("Omar Bell")}`, label: "Omar Bell", aside: "2 shared subjects", patch: { np: idOf("Omar Bell") } },
          { kind: "button", key: `found-${idOf("Ravi Bell")}`, label: "Ravi Bell", aside: "no paper together", patch: { np: idOf("Ravi Bell") } },
        ],
      },
    ]);
    // the person themself is never offered; the first five show, and the rest are one step away
    const chens = found("chen").results[0];
    expect(chens.type === "buttons" ? chens.items.map((x) => x.label) : null).toEqual(["Mira Chen"]);
    const all = D.filter((p, i) => i !== maya && foldText(p.name).includes("e")).length;
    const many = found("e").results;
    expect(all).toBeGreaterThan(6);
    expect(many.map((b) => b.key)).toEqual(["found-first", "more-matches"]);
    expect(many[1]).toMatchObject({ type: "fold", title: `Show ${all - 5} more matches` });
    expect(found("zzzz").results).toEqual([{ type: "text", key: "pair-nomatch", voice: "sub", text: "No other investigator matches that name." }]);
  });
});

describe("what every panel keeps to", () => {
  const DISCLAIMER = "This is what the published record shows. It does not say whether two people know each other or should work together: that judgement belongs elsewhere.";
  const [chen, ellis, bell, duarte] = ["Maya Chen", "Sana Ellis", "Omar Bell", "Inés Duarte"].map(idOf);
  const everyoneStates: Patch[] = [
    {},
    { wd: 2 },
    { wv: 1 },
    { wv: 2 },
    { wk: 1 },
    { wk: 1, wt: 1 },
    { wl: 1 },
    { wl: 2, wn: 28 },
    { wc: [immunox.id] },
    { wc: [immunox.id], wx: 1 },
    { wc: [diabetes.id], wv: 2 },
    { wg: [0] },
    { wg: [0], wv: 1 },
    { wg: [0, 1] },
    { wg: [0, 1], wv: 2 },
    { wg: [2, 4] },
    { ws: chen },
    { ws: chen, wv: 2 },
    { ws: bell },
    { wg: [1], ws: chen },
    { ws: idOf("Emeka Brightwater") },
    { ws: idOf("Nils Delacroix") },
    { pid: chen, np: ellis },
    { pid: bell, np: idOf("Tomas Okoro") },
    { pid: ellis, np: duarte },
    { pid: duarte, np: idOf("Noor Vance") },
    { pid: idOf("Eli Navarro"), np: bell },
    { pid: idOf("Jonah Reyes"), np: idOf("Lena Brandt") },
    { wh: [chen, bell] },
    { wh: D.slice(2).map((p) => p.id) },
    { wh: D.slice(1).map((p) => p.id) },
    typed("web", "okoro"),
    typed("web", "Duarte Vance"),
    typed("web", "reyes brandt"),
    typed("web", "zzzz"),
    typed("web", "e"),
  ];
  const ownStates: Array<[string, Patch]> = [
    ["Maya Chen", {}],
    ["Maya Chen", { ev: 1 }],
    ["Maya Chen", { el: 1, ex: [ellis] }],
    ["Maya Chen", { eh: [ellis] }],
    ["Maya Chen", typed("ego", "e")],
    ["Maya Chen", { np: ellis }],
    ["Maya Chen", { np: bell }],
    ["Maya Chen", { np: idOf("Tomas Okoro") }],
    ["Maya Chen", { np: idOf("Nils Delacroix") }],
    ["Omar Bell", {}],
    ["Sana Ellis", {}],
    ["Emeka Brightwater", {}],
    ["Emeka Brightwater", { ev: 0 }],
    ["Nils Delacroix", {}],
  ];
  const PANELS: Array<[string, Mode, MapState, Panel]> = [
    ...everyoneStates.map((patch): [string, Mode, MapState, Panel] => [`everyone ${JSON.stringify(patch)}`, "web", web(patch), panel(web(patch))]),
    ...ownStates.map(([name, patch]): [string, Mode, MapState, Panel] => [`${name} ${JSON.stringify(patch)}`, "ego", ego(name, patch), own(name, patch)]),
  ];

  /** Every piece of wording in a panel: all its strings but the ids, keys and addresses a reader never sees. */
  const UNSEEN = new Set(["key", "patch", "point", "href", "id", "type", "kind", "voice", "field", "slot", "to", "mode"]);
  const wordsOf = (value: unknown, out: string[] = []): string[] => {
    if (typeof value === "string") out.push(value);
    else if (Array.isArray(value)) value.forEach((v) => wordsOf(v, out));
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) if (!UNSEEN.has(k)) wordsOf(v, out);
    return out;
  };
  /** Every number a panel carries, and every name it files one under. */
  const numbersOf = (value: unknown, out: Array<[string, number]> = [], under = ""): Array<[string, number]> => {
    if (typeof value === "number") out.push([under, value]);
    else if (Array.isArray(value)) value.forEach((v) => numbersOf(v, out, under));
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) numbersOf(v, out, k);
    return out;
  };
  /** Every change of state a panel's controls can make. */
  const patchesOf = (value: unknown, out: Patch[] = []): Patch[] => {
    if (Array.isArray(value)) value.forEach((v) => patchesOf(v, out));
    else if (value && typeof value === "object")
      for (const [k, v] of Object.entries(value)) {
        if (k !== "patch") patchesOf(v, out);
        else if (v) out.push(v as Patch);
      }
    return out;
  };
  const hitsOf = (scene: Scene): Hit[] => [
    ...scene.nodes.map((n): Hit => ({ kind: "node", k: n.k })),
    ...scene.edges.map((e): Hit => ({ kind: "edge", a: e.a, b: e.b })),
    ...scene.discs.map((d): Hit => ({ kind: "disc", id: d.id })),
    ...scene.bands.map((band): Hit => ({ kind: "band", a: band.a, b: band.b })),
  ];

  it("explains how the map is made, and ends by saying what it does not say", () => {
    for (const [p, k] of [
      [panel(web()), "network-rule"],
      [own("Maya Chen"), "c-rule"],
    ] as Array<[Panel, string]>) {
      const fold = block(p, "fold", k);
      const paragraphs = fold.blocks.map((b) => (b.type === "text" ? b.text : ""));
      expect(fold.title).toBe("How this map is made");
      expect(paragraphs).toHaveLength(5);
      expect(paragraphs[1]).toContain(`the typical one is ${E.half} years old and has ${E.typical} authors`);
      expect(paragraphs[1]).toContain("The weight only puts connections in order. It is never shown as a number");
      expect(paragraphs[4]).toBe(DISCLAIMER);
      expect(p.sections[p.sections.length - 1].key).toBe(k);
    }
  });

  it("ranks nobody and advises nobody, in any wording of any panel or of the line above a map", () => {
    const RANKING = /\b(top|best|strongest|rank|score|should (meet|collaborate|work)|introduc)/i;
    // What comes from the data is not Atlas's wording: names, subjects, roles and titles are taken out first, as Atlas's own check does.
    const input = fixtureNetInput();
    const fromData: Array<string | null> = [...D.flatMap((p) => [p.name, p.short, p.last, p.role]), ...input.people.flatMap((p) => [...p.subjects, ...p.awards.map((a) => a.title), ...p.trials.map((x) => x.title)]), ...communities.map((c) => c.name)];
    const data = fromData
      .filter((s): s is string => s !== null && s.length > 2)
      .filter((s, k, all) => all.indexOf(s) === k)
      .sort((x, y) => y.length - x.length);
    const strip = (words: string): string => data.reduce((rest, s) => rest.split(s).join("·"), words.split(DISCLAIMER).join(""));
    const wording = new Set<string>();
    let pieces = 0;
    for (const [, mode, st, p] of PANELS) {
      const lines = wordsOf(p);
      const scene = sceneOf(mode, net, scope, st, 1.5);
      if (scene) for (const hit of hitsOf(scene)) lines.push(sayOf(mode, net, scope, st, hit));
      pieces += lines.length;
      lines.forEach((line) => wording.add(line));
    }
    expect(pieces).toBeGreaterThan(3000);
    for (const words of Array.from(wording)) {
      expect(strip(words)).not.toMatch(RANKING);
      // Prospera holds Atlas's people as a copy: nothing is "loaded", and nobody is counted "among these"
      expect(words).not.toMatch(/\bloaded\b|among these/);
    }
    // the check has teeth, and the one sentence it lets through is said once, where the map is explained
    expect("Their top collaborators").toMatch(RANKING);
    expect(DISCLAIMER).toMatch(RANKING);
    expect(wordsOf(panel(web())).filter((w) => w.includes("should work together"))).toEqual([DISCLAIMER]);
  }, 30_000);

  it("hands over no weight: every number is a count, a year, a place or a colour, and no wording carries a fraction", () => {
    // the weights are fractions, so one that leaked would show as one
    expect(E.list.some((t) => !Number.isInteger(t.w))).toBe(true);
    for (const [what, , , p] of PANELS) {
      const numbers = numbersOf(p);
      expect(numbers.filter((x) => !Number.isInteger(x[1])), what).toEqual([]);
      expect(numbers.filter((x) => ["w", "weight", "str", "strength", "score", "sim", "pri"].includes(x[0])), what).toEqual([]);
      expect(wordsOf(p).filter((words) => /\d\.\d/.test(words)), what).toEqual([]);
    }
  });

  it("gives every control a change of state the maps understand, and a panel and a picture that agree after it", () => {
    const known = new Set(Object.keys(initialState("web", net, scope)));
    let pressed = 0;
    for (const [what, mode, st, p] of PANELS) {
      // pieces side by side never share a key, so a screen can tell them apart
      const families: string[][] = [
        sections(p),
        ...p.sections.map((s) => s.blocks.map((b) => b.key)),
        ...blocksOf(p).map((b) =>
          b.type === "rows" ? b.rows.map((r) => r.key) : b.type === "buttons" ? b.items.map((x) => x.key) : b.type === "tabs" ? b.tabs.map((t) => t.key) : b.type === "switch" ? b.options.map((o) => o.key) : b.type === "fold" ? b.blocks.map((x) => x.key) : b.type === "search" ? b.results.map((x) => x.key) : [],
        ),
      ];
      for (const keys of families) expect(new Set(keys).size, `${what}: ${keys.join(" ")}`).toBe(keys.length);
      for (const patch of patchesOf(p)) {
        expect(Object.keys(patch).filter((k) => !known.has(k)), what).toEqual([]);
        const next = { ...st, ...patch };
        const after = panelOf(mode, net, scope, next);
        const scene = sceneOf(mode, net, scope, next, 1.5);
        expect(after.map ? after.map.readout : null, what).toBe(after.map && scene ? scene.say : null);
        expect(!!after.pair, what).toBe(!!scene?.focus);
        pressed++;
      }
    }
    expect(pressed).toBeGreaterThan(500);
  }, 60_000);
});
