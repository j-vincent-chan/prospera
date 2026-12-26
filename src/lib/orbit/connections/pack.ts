/**
 * Connections: the pack.
 *
 * Working out the connections needs every joint paper of everyone Atlas
 * holds. That is done once on the server for each copy of Atlas, and what
 * comes out is packed small: who is connected to whom and how, the groups,
 * and the pairs who share subjects with no paper together. No paper title
 * or PubMed id is in it; a screen asks for those when a pair is opened.
 *
 * `buildPack` runs Atlas's arithmetic (`netcalc.ts`) and packs the result.
 * `hydrate` unpacks it in the browser into the same shapes the arithmetic
 * returned, so the view rules read one thing wherever they run. What can be
 * worked out again cheaply (who links groups, each person's ties) is, in
 * the same order, so nothing differs from the server's answer.
 *
 * A pack is plain JSON: it goes through the data cache and to the browser
 * as it is. Weights travel at full precision, because the order of
 * everything hangs on them; they are still never shown.
 *
 * Pure: no database, no network.
 */
import type { Evidence, Gap, Group, Groups, Net, NetInput, NetPerson, Tie, TieAward, TieSet, TieTrial } from "@/lib/orbit/connections/model";
import { bridging, evidence, groups, key, linksBetween, wholeAt } from "@/lib/orbit/connections/netcalc";

const KINDS = ["papers", "award", "trial"] as const;

/** One person: Atlas's id, name, Prospera's id for them, and the line on their position. */
export type PackPerson = [id: string, name: string, investigatorId: string | null, role: string | null];

/** One connection. kind: 0 papers, 1 an NIH project, 2 a trial. years: year, papers, year, papers… oldest first. */
export type PackTie = [a: number, b: number, kind: 0 | 1 | 2, co: number, w: number, level: 1 | 2 | 3, first: number, last: number, recent: number, led2: number, led1: number, small: number, isNew: 0 | 1, years: number[]];

/** One pair who share subjects and have no paper together. shared: subject (its place in `terms`), the first one's papers on it, the second's… */
export type PackShared = [a: number, b: number, sim: number, shared: number[]];

/** One group: its people (most connected first), the subjects that name it (places in `terms`), its hubs, the connections inside it and their papers. */
export type PackGroup = [members: number[], subjects: number[], hubs: number[], inside: number, papers: number];

export type Pack = {
  v: 1;
  /** Which copy of Atlas this was worked out from. */
  generation: number | null;
  resultsDate: string | null;
  /** The results year, and the two yardsticks taken from the joint papers. */
  now: number;
  half: number;
  typical: number;
  /** In Atlas's order. Every number below that stands for a person is a place in this list. */
  people: PackPerson[];
  /** The subject names the pairs and groups refer to by number. */
  terms: string[];
  /** Every connection, heaviest first. */
  ties: PackTie[];
  /** The NIH projects and trials that join a pair, by the connection's place in `ties`. Most have none. */
  awards: Array<[tie: number, awards: TieAward[]]>;
  trials: Array<[tie: number, trials: TieTrial[]]>;
  /** Awards both are named on that do not make a connection, for pairs with and without one. */
  context: Array<[a: number, b: number, awards: TieAward[]]>;
  /** Shared subjects with no joint paper, most subjects first. */
  shared: PackShared[];
  groups: { of: number[]; loose: number[]; G: PackGroup[]; gaps: Gap[] };
  k0: number;
};

const other = (t: Tie, i: number): number => (t.a === i ? t.b : t.a);

/** Ties by pair and by person, from a list that is already in order. */
function tieSet(n: number, list: Tie[]): TieSet {
  const ties = new Map<string, Tie>();
  const adj: Tie[][] = Array.from({ length: n }, () => []);
  list.forEach((t) => {
    ties.set(key(t.a, t.b), t);
    adj[t.a].push(t);
    adj[t.b].push(t);
  });
  return { n, ties, list, adj, other };
}

/**
 * The pairs who publish on the same subjects and have no paper together,
 * under Atlas's rule, and nothing else that joins them: Atlas's
 * "potential". Most shared subjects first, then the more alike. Kept apart
 * from connections everywhere.
 */
export function sharedSubjects(input: NetInput, E: TieSet): TieSet {
  const at = new Map<string, number>(input.people.map((p, i) => [p.id, i]));
  const list: Tie[] = [];
  for (const q of input.pairs) {
    if (q.co || !q.shared.length) continue;
    const i = at.get(q.a);
    const j = at.get(q.b);
    if (i == null || j == null || i === j || E.ties.has(key(i, j))) continue;
    const flip = i > j;
    const n = q.shared.length;
    const sim = q.sim || 0;
    list.push({
      a: Math.min(i, j),
      b: Math.max(i, j),
      kind: "subjects",
      co: 0,
      w: n + sim / 1000,
      level: n >= 4 ? 3 : n === 3 ? 2 : 1,
      first: 0,
      last: 0,
      recent: 0,
      led2: 0,
      led1: 0,
      small: 0,
      isNew: false,
      years: [],
      awards: [],
      trials: [],
      context: [],
      sim,
      shared: q.shared.map((s): [string, number, number] => [s.subject, flip ? s.b : s.a, flip ? s.a : s.b]),
    });
  }
  list.sort((x, y) => y.w - x.w || x.a - y.a || x.b - y.b);
  return tieSet(E.n, list);
}

/** Pure. Packs what the arithmetic worked out. Use `buildPack` unless the evidence and groups are already in hand. */
export function packOf(input: NetInput, E: Evidence, S: Groups, meta: { generation: number | null; resultsDate: string | null }): Pack {
  const terms: string[] = [];
  const termAt = new Map<string, number>();
  const term = (name: string): number => {
    let k = termAt.get(name);
    if (k == null) {
      k = terms.length;
      terms.push(name);
      termAt.set(name, k);
    }
    return k;
  };
  const awards: Pack["awards"] = [];
  const trials: Pack["trials"] = [];
  const ties = E.list.map((t, at): PackTie => {
    if (t.awards.length) awards.push([at, t.awards]);
    if (t.trials.length) trials.push([at, t.trials]);
    const years: number[] = [];
    for (const [year, papers] of t.years) years.push(year, papers);
    return [t.a, t.b, t.kind === "award" ? 1 : t.kind === "trial" ? 2 : 0, t.co, t.w, t.level, t.first, t.last, t.recent, t.led2, t.led1, t.small, t.isNew ? 1 : 0, years];
  });
  const context: Pack["context"] = [];
  E.context.forEach((list, k) => {
    const [a, b] = k.split("|").map(Number);
    context.push([a, b, list]);
  });
  const shared = sharedSubjects(input, E).list.map((t): PackShared => {
    const flat: number[] = [];
    for (const [subject, a, b] of t.shared || []) flat.push(term(subject), a, b);
    return [t.a, t.b, t.sim || 0, flat];
  });
  const G = S.G.map((g): PackGroup => [g.members.slice(), g.subjects.map((s) => term(s)), g.hubs.slice(), g.inside, g.papers]);
  return {
    v: 1,
    generation: meta.generation,
    resultsDate: meta.resultsDate,
    now: E.now,
    half: E.half,
    typical: E.typical,
    people: input.people.map((p): PackPerson => [p.id, p.name, p.investigatorId, p.role]),
    terms,
    ties,
    awards,
    trials,
    context,
    shared,
    groups: {
      of: S.of.slice(),
      loose: S.loose.map((l) => (l ? 1 : 0)),
      G,
      gaps: S.gaps.map((g) => ({ ...g })),
    },
    k0: wholeAt(E),
  };
}

/** Everything the maps need about everyone, worked out from the facts and packed. */
export function buildPack(input: NetInput, meta: { generation: number | null; resultsDate: string | null }): Pack {
  const E = evidence(input);
  return packOf(input, E, groups(input, E), meta);
}

const lastName = (name: string): string => name.split(" ").pop() as string;
const listOf = (a: string[]): string => (a.length > 2 ? a.slice(0, -1).join(", ") + " and " + a[a.length - 1] : a.join(" and "));

/** A name short enough for a map: the last name, with an initial or the first name where two people share it. */
function namePeople(people: PackPerson[]): NetPerson[] {
  const same = new Map<string, number>();
  const init = new Map<string, number>();
  const ini = (name: string) => name.charAt(0) + ". " + lastName(name);
  people.forEach(([, name]) => same.set(lastName(name), (same.get(lastName(name)) || 0) + 1));
  people.forEach(([, name]) => {
    if ((same.get(lastName(name)) || 0) > 1) init.set(ini(name), (init.get(ini(name)) || 0) + 1);
  });
  return people.map(([id, name, investigatorId, role]) => {
    const last = lastName(name);
    const short = same.get(last) === 1 ? last : init.get(ini(name)) === 1 ? ini(name) : name.split(" ")[0] + " " + last;
    return { id, name, last, short, investigatorId, role };
  });
}

/** Pure. A pack, back as the shapes the arithmetic returned. The papers themselves are not in a pack, so no tie carries `papers`. */
export function hydrate(pack: Pack): Net {
  const people = namePeople(pack.people);
  const n = people.length;
  const awardsOf = new Map<number, TieAward[]>(pack.awards);
  const trialsOf = new Map<number, TieTrial[]>(pack.trials);
  const context = new Map<string, TieAward[]>();
  for (const [a, b, list] of pack.context) context.set(key(a, b), list);

  const list = pack.ties.map(([a, b, kind, co, w, level, first, last, recent, led2, led1, small, isNew, flat], at): Tie => {
    const years: Array<[number, number]> = [];
    for (let k = 0; k + 1 < flat.length; k += 2) years.push([flat[k], flat[k + 1]]);
    return { a, b, kind: KINDS[kind], co, w, level, first, last, recent, led2, led1, small, isNew: isNew === 1, years, awards: awardsOf.get(at) || [], trials: trialsOf.get(at) || [], context: context.get(key(a, b)) || [] };
  });
  const E: Evidence = { ...tieSet(n, list), now: pack.now, half: pack.half, typical: pack.typical, context };

  const P = tieSet(
    n,
    pack.shared.map(([a, b, sim, flat]): Tie => {
      const shared: Array<[string, number, number]> = [];
      for (let k = 0; k + 2 < flat.length; k += 3) shared.push([pack.terms[flat[k]], flat[k + 1], flat[k + 2]]);
      const count = shared.length;
      return { a, b, kind: "subjects", co: 0, w: count + sim / 1000, level: count >= 4 ? 3 : count === 3 ? 2 : 1, first: 0, last: 0, recent: 0, led2: 0, led1: 0, small: 0, isNew: false, years: [], awards: [], trials: [], context: [], sim, shared };
    }),
  );

  const of = pack.groups.of.slice();
  const G: Group[] = pack.groups.G.map(([members, subjects, hubs, inside, papers], id) => ({ id, n: members.length, members: members.slice(), subjects: subjects.map((k) => pack.terms[k]), hubs: hubs.slice(), inside, papers }));
  const { links, between } = linksBetween(E, of);
  const { bridge, bridges } = bridging(n, of, links);
  const S: Groups = {
    of,
    loose: pack.groups.loose.map((l) => l === 1),
    G,
    links,
    between,
    bridge,
    bridges,
    gaps: pack.groups.gaps.map((g) => ({ ...g })),
    fresh: E.list.filter((t) => t.isNew),
    deg: E.adj.map((a) => a.length),
    strength: E.adj.map((a) => a.reduce((s, t) => s + t.w, 0)),
  };

  const title = (g: number, k?: number): string => {
    const group = G[g];
    if (!group) return "";
    return group.subjects.length ? group.subjects.slice(0, k || 2).join(" · ") : "Around " + listOf(group.hubs.slice(0, 2).map((i) => people[i].short));
  };

  return { generation: pack.generation, resultsDate: pack.resultsDate, people, E, P, S, k0: pack.k0, title };
}
