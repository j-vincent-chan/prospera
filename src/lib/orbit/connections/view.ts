/**
 * Connections: what each map shows.
 *
 * Atlas's own rules (the Connections part of its `core.js`), ported: who is
 * on a map, which lines are drawn before anything is pointed at, what
 * lights up when something is chosen, what the line above the map says, and
 * what selecting a point, a line or a group does.
 *
 * Two maps:
 *   - "web": everyone, as collaboration groups. Each person's few closest
 *     connections are drawn first; more can be asked for.
 *   - "ego": one person at the centre, their connections on rings around
 *     them, the closest nearest.
 *
 * Everything here is pure: a `Net`, a `MapScope` and a `MapState` go in, a
 * `Scene` or a sentence or a state change comes out. The words beside the
 * map are in `panel.ts`, built from the same view so the two cannot disagree.
 *
 * A connection's weight orders lines and names. It is never put into words.
 */
import type { Rgb } from "@/lib/orbit/atlas/geometry";
import type { Box4, Bridge, GroupLink, Hit, MapScope, Net, Scene, SceneBand, SceneDisc, SceneEdge, SceneNode, SceneRing, Tie, TieSet } from "@/lib/orbit/connections/model";
import { bridging, egoLayout, key, mapLayout, RECENT } from "@/lib/orbit/connections/netcalc";
import { PLAIN, TONES, matches, foldText, includesAll, nn, papersN, tieKind, tieLine, tieShort, toneIx, toneOf, tokens } from "@/lib/orbit/connections/words";

// ---------------------------------------------------------------------------
// The state of a map
// ---------------------------------------------------------------------------

export type Mode = "web" | "ego";

/**
 * Everything a reader has chosen on a map. The keys are Atlas's own, so a
 * control's state change reads the same in both apps. People are named by
 * their Atlas id (`Net.people[i].id`), groups by their number.
 */
export type MapState = {
  // ----- the map of everyone
  /** The communities chosen (ids from `MapScope.communities`). Null, or all of them, is no finer choice. */
  wc: string[] | null;
  /** 1: also show the closest collaborators from outside the chosen communities. */
  wx: 0 | 1;
  /** 1: colour by community, not by collaboration group. */
  wk: 0 | 1;
  /** 1: with colour by community, only what joins people who share no community. */
  wt: 0 | 1;
  /** What a line means: 0 worked together, 1 a collaboration that began recently, 2 shared subjects with no joint paper. */
  wv: 0 | 1 | 2;
  /** How many of each person's lines are drawn: 0 the fewest that keep the map in one piece, up to 3, all of them. */
  wd: 0 | 1 | 2 | 3;
  /** People taken off the map. */
  wh: string[] | null;
  /** The group, or the two groups, looked at closely. */
  wg: number[] | null;
  /** The person chosen. */
  ws: string | null;
  /** What is typed in "Find an investigator or a pair". */
  wq: string;
  /** Which list of every pair is open: 0 papers together, 1 shared subjects with no joint paper, 2 an NIH project or a trial and no joint paper. */
  wl: 0 | 1 | 2;
  /** How many rows a long list shows (8 until "show more"). */
  wn: number;
  // ----- both maps
  /** The other person of the pair whose evidence is open. */
  np: string | null;
  /** A person's own map: whose it is. The map of everyone: the first person of the open pair. */
  pid: string | null;
  // ----- one person's own map
  /** 0 the people they worked with, 1 the people who share subjects and have no joint paper. Null: the first, unless it is empty and the second is not. */
  ev: 0 | 1 | null;
  /** How many people are on the map (0: the first dozen, or everyone when there are no more than 14). */
  en: number;
  /** People taken off this map. */
  eh: string[] | null;
  /** Connections opened up to show their own closest connections. */
  ex: string[] | null;
  /** 1: also draw the papers the people on the map have with each other. */
  el: 0 | 1;
  /** What is typed in "Find or compare with another investigator". */
  pq: string;
};

/** A change to the state: what a control does when it is pressed. */
export type Patch = Partial<MapState>;

/**
 * A map as it opens. On the map of everyone the community chosen in the
 * page header starts as the one community chosen. For someone who serves a
 * list of communities and has chosen none, nothing finer is chosen and
 * "all" already means their communities together (`webView`).
 */
export function initialState(mode: Mode, net: Net, scope: MapScope, egoId?: string): MapState {
  const chosen = mode === "web" && scope.chosen != null && scope.communities.some((c) => c.id === scope.chosen) ? [scope.chosen] : null;
  const pid = mode === "ego" && egoId != null && net.people.some((p) => p.id === egoId) ? egoId : null;
  return { wc: chosen, wx: 0, wk: 0, wt: 0, wv: 0, wd: 0, wh: null, wg: null, ws: null, wq: "", wl: 0, wn: 8, np: null, pid, ev: null, en: 0, eh: null, ex: null, el: 0, pq: "" };
}

/** What typing in a map's search field does to the state. A new search on the map of everyone starts its lists from the top. */
export const typed = (mode: Mode, text: string): Patch => (mode === "web" ? { wq: text, wn: 8 } : { pq: text });

// ---------------------------------------------------------------------------
// What is remembered between calls
// ---------------------------------------------------------------------------

/** One pair in a list: the two people and what joins them (a connection, or shared subjects). */
export type PairRef = { a: number; b: number; t: Tie };

/** Every pair the record has something to say about, as three lists that never overlap. */
export type PairLists = { co: PairRef[]; other: PairRef[]; top: PairRef[] };

export type Matches = PairLists & { people: number[] };

type Layout = ReturnType<typeof mapLayout>;

type Cache = {
  scope: MapScope | null;
  view: WebView | null;
  layouts: Map<string, Layout>;
  comm: PairLists | null;
  commIn: Map<string, PairLists>;
  search: (Matches & { sig: string; q: string }) | null;
  via: Map<string, number[]>;
};

const caches = new WeakMap<Net, Cache>();

function cacheOf(net: Net, scope: MapScope): Cache {
  let c = caches.get(net);
  if (!c) {
    c = { scope, view: null, layouts: new Map(), comm: null, commIn: new Map(), search: null, via: new Map() };
    caches.set(net, c);
  }
  // Another viewer's communities: what depends on who belongs where is worked out again. Positions and the pairs themselves do not.
  if (c.scope !== scope) {
    c.scope = scope;
    c.view = null;
    c.commIn.clear();
    c.search = null;
  }
  return c;
}

export const indexOfId = (net: Net, id: string | null | undefined): number => (id ? net.people.findIndex((p) => p.id === id) : -1);

/** Accepted papers that name both, or 0. */
export const coOf = (net: Net, a: number, b: number): number => net.E.ties.get(key(a, b))?.co ?? 0;

/** What joins two people: their connection, else their shared subjects, else nothing. */
export const tieOf = (net: Net, a: number, b: number): Tie | null => net.E.ties.get(key(a, b)) ?? net.P.ties.get(key(a, b)) ?? null;

/**
 * The people who have accepted papers with both of two people who have none
 * together, the one with most first. Empty for a pair who have a paper together.
 */
export function viaOf(net: Net, scope: MapScope, e: number, j: number): number[] {
  if (coOf(net, e, j)) return [];
  const C = cacheOf(net, scope);
  const k = key(e, j);
  const had = C.via.get(k);
  if (had) return had;
  const weights = net.people.map((_, x) => (x === e || x === j ? 0 : Math.min(coOf(net, e, x), coOf(net, x, j))));
  const via = weights
    .map((_, x) => x)
    .filter((x) => weights[x])
    .sort((a, b) => weights[b] - weights[a]);
  if (C.via.size > 400) C.via.clear();
  C.via.set(k, via);
  return via;
}

// ---------------------------------------------------------------------------
// The map of everyone: who is shown and which lines are drawn
// ---------------------------------------------------------------------------

export type GroupSeen = { g: Net["S"]["G"][number]; seen: number[] };
export type ViewLink = GroupLink & { n: number };
export type ViewGap = { a: number; b: number; st: number; ties: number };

/**
 * Who is shown and which lines are drawn, for the communities, lens and
 * detail chosen. The lists beside the map and the map itself are both built
 * from this, so they cannot disagree.
 */
export type WebView = {
  sig: string;
  net: Net;
  /** The communities chosen, in the picker's order; null when everyone Atlas holds is shown. */
  cs: string[] | null;
  /** No finer choice than "all" is made. */
  all: boolean;
  /** `cs`, or every community: the ones a comparison is made across. */
  scope: string[];
  compare: boolean;
  between: boolean;
  inComm: (i: number, id: string) => boolean;
  apart: (t: Tie) => boolean;
  lens: 0 | 1 | 2;
  level: number;
  k: number;
  src: TieSet;
  member: boolean[];
  outside: boolean[];
  nOut: number;
  show: boolean[];
  drawn: Set<Tie>;
  among: Tie[];
  deg: number[];
  /** How much each person's connections among the people shown weigh together. Orders names; never shown. */
  str: number[];
  hidden: Set<string>;
  gsize: Map<number, number>;
  nMember: number;
  nShown: number;
  groups?: GroupSeen[];
  bridging?: { bridge: Bridge[]; bridges: number[] };
  gaps?: ViewGap[];
  links?: ViewLink[];
};

export function webView(net: Net, scope: MapScope, st: MapState): WebView {
  const C = cacheOf(net, scope);
  const sig = JSON.stringify([st.wc ?? null, !!st.wx, !!st.wk, !!st.wt, st.wd || 0, st.wv || 0, st.wh ?? null]);
  if (C.view && C.view.sig === sig) return C.view;
  const D = net.people;
  const E = net.E;
  const all = scope.communities;
  const ids = all.map((c) => c.id);
  const picked = (Array.isArray(st.wc) ? st.wc : []).filter((id) => ids.indexOf(id) >= 0);
  // Choosing every community is choosing none. Where there is only one, choosing it is a real choice: it came from the page header.
  const some = picked.length > 0 && (picked.length < all.length || all.length === 1);
  // Someone who serves a list of communities sees those together when nothing finer is chosen, never everyone Atlas holds.
  const cs = some ? ids.filter((id) => picked.indexOf(id) >= 0) : scope.ownOnly && ids.length ? ids : null;
  const scopeIds = cs || ids;
  const hidden = new Set((st.wh || []).filter((id) => D.some((p) => p.id === id)));
  const members = new Map(all.map((c) => [c.id, c.members] as const));
  const inComm = (i: number, id: string) => !!members.get(id)?.[i];
  const member = D.map((p, i) => (!cs || cs.some((id) => inComm(i, id))) && !hidden.has(p.id));
  const lens = st.wv === 1 || st.wv === 2 ? st.wv : 0;
  const src: TieSet = lens === 2 ? net.P : E;
  const compare = !!st.wk && scopeIds.length > 1;
  const between = compare && !!st.wt;
  const together = (a: number, b: number) => scopeIds.some((id) => inComm(a, id) && inComm(b, id));
  const apart = (t: Tie) => !between || !together(t.a, t.b);
  const keep = (t: Tie) => (lens !== 1 || t.isNew) && apart(t);
  const level = Math.max(0, Math.min(3, st.wd || 0));
  const k = [net.k0, net.k0 + 2, 8, Infinity][level];
  // The closest collaborators outside the chosen communities: whoever a member's first connections lead to. They
  // are the same people whichever lines are drawn, so changing the kind of line never changes who is on the map.
  const outside = D.map(() => false);
  let nOut = 0;
  if (cs)
    E.adj.forEach((a, i) => {
      if (!member[i]) return;
      let c = 0;
      for (const t of a) {
        const o = E.other(t, i);
        if (hidden.has(D[o].id)) continue;
        if (!member[o] && !outside[o]) {
          outside[o] = true;
          nOut++;
        }
        if (++c >= Math.max(net.k0, 2)) break;
      }
    });
  const show = D.map((_, i) => member[i] || (!!st.wx && outside[i]));
  // the lines: each member's first k connections among the people shown, in this lens
  const drawn = new Set<Tie>();
  src.adj.forEach((a, i) => {
    if (!member[i]) return;
    let c = 0;
    for (const t of a) {
      if (!keep(t) || !show[src.other(t, i)]) continue;
      drawn.add(t);
      if (++c >= k) break;
    }
  });
  const counts = (t: Tie) => show[t.a] && show[t.b] && (member[t.a] || member[t.b]) && keep(t);
  const among = src.list.filter(counts);
  const deg = D.map(() => 0);
  among.forEach((t) => {
    deg[t.a]++;
    deg[t.b]++;
  });
  const str = src.adj.map((a, i) => (show[i] ? a.reduce((s, t) => s + (counts(t) ? t.w : 0), 0) : 0));
  const gsize = new Map<number, number>();
  show.forEach((on, i) => {
    const g = net.S.of[i];
    if (on && g >= 0) gsize.set(g, (gsize.get(g) || 0) + 1);
  });
  const V: WebView = { sig, net, cs, all: !some, scope: scopeIds, compare, between, inComm, apart, lens, level, k, src, member, outside, nOut, show, drawn, among, deg, str, hidden, gsize, nMember: member.filter(Boolean).length, nShown: show.filter(Boolean).length };
  C.view = V;
  return V;
}

/** A group is drawn as a group only while three or more of its people are shown. */
export const drawnGroup = (V: WebView, g: number): boolean => (V.gsize.get(g) || 0) >= 3;

/** The colour a group wears on the map of everyone, and in the lists beside it. Null: plain. */
export const groupTone = (V: WebView, g: number): Rgb | null => (V.compare || g < 0 || !drawnGroup(V, g) ? null : toneOf(g));

/** The colour, or two colours, of one person: their group's, or their communities' when communities are compared. */
export function personTones(scope: MapScope, V: WebView, i: number): Rgb[] {
  if (V.compare) {
    const t = V.scope
      .filter((id) => V.inComm(i, id))
      .slice(0, 2)
      .map((id) => toneOf(scope.communities.findIndex((c) => c.id === id)));
    return t.length ? t : [PLAIN];
  }
  return [groupTone(V, V.net.S.of[i]) ?? PLAIN];
}

function layoutFor(net: Net, scope: MapScope, V: WebView, wide: number): Layout {
  const C = cacheOf(net, scope);
  const w = wide > 1.25 ? 1.5 : wide < 0.85 ? 0.7 : 1;
  const k = `${w}|${V.show.map((s) => (s ? 1 : 0)).join("")}`;
  let L = C.layouts.get(k);
  if (!L) {
    if (C.layouts.size > 16) C.layouts.clear();
    L = mapLayout(net.E, net.S, V.show, w);
    C.layouts.set(k, L);
  }
  return L;
}

/**
 * Every pair the record has something to say about, as three lists that
 * never overlap: co, an accepted paper names both; other, no paper does and
 * an NIH project both lead or an accepted trial joins them; top, nothing
 * joins them and they share subjects. The first two are the map's
 * connections, the third its shared-subject lines.
 */
export function allPairs(net: Net, scope: MapScope): PairLists {
  const C = cacheOf(net, scope);
  if (C.comm) return C.comm;
  const byPlace = (x: Tie, y: Tie) => x.a - y.a || x.b - y.b;
  const ref = (t: Tie): PairRef => ({ a: t.a, b: t.b, t });
  const co = net.E.list
    .filter((t) => t.co > 0)
    .sort(byPlace)
    .sort((x, y) => y.co - x.co)
    .map(ref);
  const other = net.E.list
    .filter((t) => !t.co)
    .sort((x, y) => y.w - x.w || x.a - y.a || x.b - y.b)
    .map(ref);
  const top = net.P.list
    .slice()
    .sort(byPlace)
    .sort((x, y) => (y.shared?.length ?? 0) - (x.shared?.length ?? 0) || (y.sim ?? 0) - (x.sim ?? 0))
    .map(ref);
  C.comm = { co, other, top };
  return C.comm;
}

/** The same lists for the communities chosen: the pairs where both people are in one of them, whatever else they belong to. */
export function pairsIn(net: Net, scope: MapScope, V: WebView): PairLists {
  const all = allPairs(net, scope);
  const list = V.cs || [];
  if (!list.length) return all;
  const C = cacheOf(net, scope);
  const k = list.join("|");
  const had = C.commIn.get(k);
  if (had) return had;
  const inside = (i: number) => list.some((id) => V.inComm(i, id));
  const both = (o: PairRef) => inside(o.a) && inside(o.b);
  const out = { co: all.co.filter(both), other: all.other.filter(both), top: all.top.filter(both) };
  C.commIn.set(k, out);
  return out;
}

/** The people and pairs a typed name finds, the two names of a pair in either order. The lists, the map and the keyboard share one answer. */
export function matchesIn(net: Net, scope: MapScope, V: WebView, query: string): Matches {
  const lists = pairsIn(net, scope, V);
  const q = (query || "").trim();
  if (!q) return { ...lists, people: [] };
  const C = cacheOf(net, scope);
  const list = V.cs || [];
  const sig = list.join("|");
  if (C.search && C.search.sig === sig && C.search.q === q) return C.search;
  const D = net.people;
  const hit = (o: PairRef) => matches(q, `${D[o.a].name} ${D[o.b].name}`);
  const people = D.map((_, i) => i).filter((i) => (!list.length || list.some((id) => V.inComm(i, id))) && matches(q, D[i].name));
  C.search = { sig, q, people, co: lists.co.filter(hit), top: lists.top.filter(hit), other: lists.other.filter(hit) };
  return C.search;
}

/**
 * Two people on the map whom a search names between them (part of it names
 * one, the rest the other), whatever the record has on the two. A search
 * that only fits a great many people is too loose to name a pair.
 */
export function namedPairs(net: Net, V: WebView, q: string): Array<[number, number]> {
  const D = net.people;
  const parts = tokens(q);
  const out: Array<[number, number]> = [];
  if (parts.length < 2) return out;
  const cand: number[] = [];
  D.forEach((p, i) => {
    const name = foldText(p.name);
    if (V.show[i] && parts.some((t) => name.includes(t)) && !includesAll(parts, name)) cand.push(i);
  });
  if (cand.length > 60) return out;
  for (let x = 0; x < cand.length && out.length < 6; x++) for (let y = x + 1; y < cand.length && out.length < 6; y++) if (matches(q, `${D[cand[x]].name} ${D[cand[y]].name}`)) out.push([cand[x], cand[y]]);
  return out;
}

/**
 * What a search lights on the map, among the people shown: the people it
 * names; or, when it names nobody alone (two last names), the two people of
 * each pair it matches, with the line between them.
 */
function webHits(net: Net, scope: MapScope, V: WebView, q: string): { who: boolean[]; pairs: Set<string> } | null {
  if (!q) return null;
  const who = net.people.map((p, i) => V.show[i] && matches(q, p.name));
  const pairs = new Set<string>();
  if (!who.some(Boolean)) {
    const C = matchesIn(net, scope, V, q);
    const listed: Array<{ a: number; b: number }> = [...C.co, ...C.other, ...C.top];
    (listed.length ? listed : namedPairs(net, V, q).map((x) => ({ a: x[0], b: x[1] }))).forEach((o) => {
      if (V.show[o.a] && V.show[o.b]) {
        who[o.a] = true;
        who[o.b] = true;
        pairs.add(key(o.a, o.b));
      }
    });
  }
  return { who, pairs };
}

/** The pair whose evidence is open on the map of everyone, when both are shown. */
export function pairOpen(net: Net, st: MapState, V: WebView): [number, number] | null {
  const e = indexOfId(net, st.pid);
  const bi = indexOfId(net, st.np);
  return bi >= 0 && e >= 0 && bi !== e && V.show[e] && V.show[bi] ? [e, bi] : null;
}

// Everything said beside the map is counted among the people and connections shown, so it can be checked by eye
// against the map: with a community chosen or people hidden, these are that view's own figures.

/** Each group's people among those shown, the most connected in this view first. */
export function groupsIn(V: WebView): GroupSeen[] {
  if (!V.groups) V.groups = V.net.S.G.map((g) => ({ g, seen: g.members.filter((i) => V.show[i]).sort((x, y) => V.str[y] - V.str[x] || x - y) })).filter((x) => x.seen.length);
  return V.groups;
}

export const seenIn = (V: WebView, g: number): number[] => groupsIn(V).find((x) => x.g.id === g)?.seen ?? [];

/** What "most" means in the lens the map is drawing. */
export const mostWord = (V: WebView): string => (V.lens === 2 ? "most shared subjects" : V.lens === 1 ? "most new collaborations" : "most connected");

/** A number of pairs, worded for the kind of line the map is drawing ("connected" covers papers, NIH projects and trials). */
export const pairsSay = (V: WebView, n: number, noPaper?: string): string =>
  V.lens === 2 ? `${nn(n, "pair", "pairs")} sharing subjects${noPaper || ""}` : V.lens === 1 ? `${nn(n, "pair", "pairs")} newly publishing together` : nn(n, "connected pair", "connected pairs");

/** What joins each pair of groups, among the connections shown. */
export function linksIn(V: WebView): ViewLink[] {
  if (V.links) return V.links;
  const m = new Map<string, ViewLink>();
  const of = V.net.S.of;
  V.among.forEach((t) => {
    const a = of[t.a];
    const b = of[t.b];
    if (a < 0 || b < 0 || a === b) return;
    const k = key(a, b);
    let l = m.get(k);
    if (!l) {
      l = { a: Math.min(a, b), b: Math.max(a, b), w: 0, n: 0, papers: 0, recent: 0, ties: [] };
      m.set(k, l);
    }
    l.w += t.w;
    l.n++;
    l.papers += t.co;
    l.recent += t.recent;
    l.ties.push(t);
  });
  V.links = Array.from(m.values()).sort((x, y) => y.w - x.w || x.a - y.a || x.b - y.b);
  return V.links;
}

/** Who links the groups drawn: for each pair of groups, the person who carries most of what joins them. */
export function bridgesIn(V: WebView): { bridge: Bridge[]; bridges: number[] } {
  if (!V.bridging)
    V.bridging = bridging(
      V.net.E.n,
      V.net.S.of,
      linksIn(V).filter((l) => drawnGroup(V, l.a) && drawnGroup(V, l.b)),
    );
  return V.bridging;
}

export const mainLinkTo = (b: Bridge): string =>
  `the main link to ${b.lead.length < b.reach.size ? `${b.lead.length} of the ${b.reach.size}` : b.reach.size === 2 ? "both" : `all ${b.reach.size}`} other groups they are connected to`;

/**
 * Pairs of groups drawn whose people share subjects more often than they are
 * connected: st, the pairs across the two who share subjects and are not
 * connected; ties, the pairs who are.
 */
export function gapsIn(V: WebView): ViewGap[] {
  if (V.gaps) return V.gaps;
  const of = V.net.S.of;
  const m = new Map<string, ViewGap>();
  const shown = (t: Tie) => V.show[t.a] && V.show[t.b] && (V.member[t.a] || V.member[t.b]) && V.apart(t);
  const across = (t: Tie): string | null => {
    const a = of[t.a];
    const b = of[t.b];
    return a >= 0 && b >= 0 && a !== b && drawnGroup(V, a) && drawnGroup(V, b) && shown(t) ? key(a, b) : null;
  };
  V.net.P.list.forEach((t) => {
    const k = across(t);
    if (!k) return;
    let e = m.get(k);
    if (!e) {
      e = { a: Math.min(of[t.a], of[t.b]), b: Math.max(of[t.a], of[t.b]), st: 0, ties: 0 };
      m.set(k, e);
    }
    e.st++;
  });
  V.net.E.list.forEach((t) => {
    const k = across(t);
    const e = k ? m.get(k) : undefined;
    if (e) e.ties++;
  });
  const lack = (e: ViewGap) => {
    const pairs = (V.gsize.get(e.a) || 0) * (V.gsize.get(e.b) || 0);
    return (e.st / pairs) * (1 - e.ties / pairs);
  };
  V.gaps = Array.from(m.values()).sort((x, y) => lack(y) - lack(x) || x.a - y.a || x.b - y.b);
  return V.gaps;
}

/** The group, or two groups, looked at closely: only groups that are drawn. */
export const focusOf = (st: MapState, V: WebView): number[] => (Array.isArray(st.wg) ? st.wg : []).filter((g, k, a) => !!V.net.S.G[g] && a.indexOf(g) === k && drawnGroup(V, g)).slice(0, 2);

// ---------------------------------------------------------------------------
// The scene of the map of everyone
// ---------------------------------------------------------------------------

/**
 * Points, lines, the discs of the groups and the bands between them. `lit`
 * marks what stays bright when something is chosen; `on` marks the lines
 * drawn before anything is pointed at.
 */
export function webScene(net: Net, scope: MapScope, st: MapState, wide: number): Scene {
  const V = webView(net, scope, st);
  const D = net.people;
  const E = net.E;
  const S = net.S;
  const L = layoutFor(net, scope, V, wide);
  const src = V.src;
  const of = S.of;
  const pair = pairOpen(net, st, V);
  const si = indexOfId(net, st.ws);
  const sel = !pair && si >= 0 && V.show[si] ? si : -1;
  const fg = focusOf(st, V);
  const focus = pair || sel >= 0 ? [] : fg;
  const q = (st.wq || "").trim();
  const found = !pair && sel < 0 && !focus.length ? webHits(net, scope, V, q) : null;
  const hit = found ? found.who : null;
  const maxDeg = Math.max(1, ...V.deg);
  const top = new Map(S.G.map((g) => [g.id, Math.max(1e-9, ...g.members.map((i) => V.str[i]))] as const));
  const B = bridgesIn(V).bridge;
  const via = pair ? (viaOf(net, scope, pair[0], pair[1]).find((k) => V.show[k]) ?? null) : null;
  // the chosen person's connections
  const near = new Map<number, Tie>();
  if (sel >= 0)
    V.among.forEach((t) => {
      if (t.a === sel || t.b === sel) near.set(src.other(t, sel), t);
    });
  const nearMax = Math.max(1e-9, ...Array.from(near.values(), (t) => t.w));
  const litNode = (i: number): boolean => (pair ? i === pair[0] || i === pair[1] || i === via : sel >= 0 ? i === sel || near.has(i) : focus.length ? focus.indexOf(of[i]) >= 0 : hit ? hit[i] : true);
  const plain = !pair && sel < 0 && !focus.length && !hit;
  const nodes: SceneNode[] = [];
  D.forEach((p, i) => {
    const at = L.pos[i];
    if (!V.show[i] || !at) return;
    const t = personTones(scope, V, i);
    const lit = litNode(i);
    const base = of[i] >= 0 ? V.str[i] / (top.get(of[i]) ?? 1e-9) : 0;
    const tie = near.get(i);
    nodes.push({
      k: i,
      g: of[i],
      x: at[0],
      y: at[1],
      r: 3.4 + 6.2 * Math.sqrt(V.deg[i] / maxDeg),
      tone: t[0],
      tone2: t[1] || null,
      hollow: !V.deg[i] || !V.member[i],
      dotted: !V.deg[i],
      ring: !V.compare && V.lens === 0 && B[i].lead.length >= 2,
      chosen: i === sel || (!!pair && (i === pair[0] || i === pair[1])),
      label: p.short,
      sub: tie ? tieShort(tie) : i === via && pair ? "published with both" : "",
      lit,
      pri: (pair && lit) || i === sel || (hit && hit[i]) ? 10 : tie ? 5 + Math.min(0.99, tie.w / nearMax) : focus.length && lit ? 2 + base : base,
    });
  });
  const edges: SceneEdge[] = [];
  const inFocus = (i: number) => focus.indexOf(of[i]) >= 0;
  const both = (t: Tie) => inFocus(t.a) && inFocus(t.b);
  const pairTie = pair ? tieOf(net, pair[0], pair[1]) : null;
  const add = (t: Tie, on: boolean, lit: boolean) => edges.push({ a: t.a, b: t.b, kind: tieKind(t), level: t.level, co: t.co, on, lit, fresh: !!t.isNew, tone: of[t.a] === of[t.b] ? groupTone(V, of[t.a]) : null });
  V.among.forEach((t) => {
    const drawn = V.drawn.has(t);
    if (pair) {
      if (t !== pairTie) add(t, drawn, false);
      return;
    }
    if (sel >= 0) {
      const mine = t.a === sel || t.b === sel;
      add(t, drawn || mine, mine);
      return;
    }
    if (focus.length === 2) {
      const across = both(t) && of[t.a] !== of[t.b];
      add(t, drawn || across, both(t));
      return;
    }
    if (focus.length === 1) {
      const inside = both(t);
      add(t, drawn || (inside && t.level >= 2), inside);
      return;
    }
    if (hit && found) {
      const named = found.pairs.has(key(t.a, t.b));
      add(t, drawn || named, found.pairs.size ? named : hit[t.a] && hit[t.b]);
      return;
    }
    add(t, drawn, true);
  });
  if (pair) {
    if (pairTie) edges.push({ a: pairTie.a, b: pairTie.b, kind: tieKind(pairTie), level: 3, co: pairTie.co, on: true, lit: true, focus: true, tone: null });
    if (via != null && !(pairTie && pairTie.co))
      pair.forEach((k) => {
        const t = E.ties.get(key(k, via));
        if (t) edges.push({ a: t.a, b: t.b, kind: "papers", level: t.level, co: t.co, on: true, lit: true, bridge: true, tone: null });
      });
  }
  const named = (d: { n: number }) => d.n >= 3;
  const discs: SceneDisc[] = L.discs.map((d) => {
    const tone = groupTone(V, d.id);
    return {
      id: d.id,
      x: d.x,
      y: d.y,
      r: d.r,
      n: d.n,
      ghost: !named(d),
      tone: tone || PLAIN,
      ti: tone ? toneIx(d.id) : TONES.length,
      title: named(d) ? net.title(d.id, 2) : "",
      short: named(d) ? net.title(d.id, 1) : "",
      sub: named(d) ? nn(d.n, "investigator", "investigators") : "",
      lit: focus.length ? focus.indexOf(d.id) >= 0 : plain || !!hit,
    };
  });
  // bands: each group's two heaviest links to other groups, as wide as what joins them. Under "shared subjects"
  // a band is dotted and as wide as the number of pairs who share subjects and have no paper together.
  const bands: SceneBand[] = [];
  {
    const apart = V.lens === 2;
    const heavy = (l: ViewLink) => (apart ? l.n : l.w);
    const links = apart ? linksIn(V).slice().sort((x, y) => y.n - x.n || x.a - y.a || x.b - y.b) : linksIn(V);
    const most = links.length ? heavy(links[0]) : 1;
    const keepB = new Set<ViewLink>();
    const whole = (g: number) => (V.gsize.get(g) || 0) >= 3;
    L.discs.forEach((d) => {
      if (whole(d.id))
        links
          .filter((l) => (l.a === d.id || l.b === d.id) && whole(l.a) && whole(l.b))
          .slice(0, 2)
          .forEach((l) => keepB.add(l));
    });
    links.forEach((l) => {
      if (keepB.has(l)) bands.push({ a: l.a, b: l.b, w: Math.sqrt(heavy(l) / most), lit: plain || (focus.length > 0 && (focus.indexOf(l.a) >= 0 || focus.indexOf(l.b) >= 0)), n: l.n, papers: l.papers, dotted: apart });
    });
  }
  const around = (gs: number[] | null, ks: number[], room: number): Box4 => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const take = (x: number, y: number, r: number) => {
      x0 = Math.min(x0, x - r);
      x1 = Math.max(x1, x + r);
      y0 = Math.min(y0, y - r);
      y1 = Math.max(y1, y + r);
    };
    L.discs.forEach((d) => {
      if (!gs || gs.indexOf(d.id) >= 0) take(d.x, d.y, d.r);
    });
    ks.forEach((k) => {
      const at = L.pos[k];
      if (at) take(at[0], at[1], room);
    });
    return isFinite(x0) ? [x0, y0, x1, y1] : [-1, -1, 1, 1];
  };
  // the camera frames what is being looked at: every group; the group or two in focus; a person with everyone
  // they are connected to; a pair with the groups the two belong to
  const home = around(
    null,
    nodes.map((n) => n.k),
    0.5,
  );
  const zone = pair
    ? around(fg.concat([of[pair[0]], of[pair[1]]]), [pair[0], pair[1]].concat(via != null ? [via] : []), 1.2)
    : sel >= 0
      ? around(fg.length ? fg : [of[sel]], [sel].concat(Array.from(near.keys())), 1.2)
      : fg.length
        ? around(fg, [], 0)
        : home;
  return {
    kind: "web",
    key: `web|${JSON.stringify([V.cs, !!st.wx, Array.from(V.hidden)])}`,
    nodes,
    edges,
    discs,
    bands,
    rings: [],
    ego: -1,
    fit: zone,
    home,
    pad: zone === home ? 0.3 : 0.8,
    quiet: plain && V.lens === 2,
    focus: pair ? { a: pair[0], b: pair[1], miss: !pairTie || !pairTie.co } : null,
    say: webSay(net, scope, st, V),
  };
}

// ---------------------------------------------------------------------------
// One person's own map
// ---------------------------------------------------------------------------

/** The first dozen are on the map; everyone when there are no more than 14; "more" adds a dozen; an opened connection shows its five closest. */
export const EGO_FIRST = 12;
export const EGO_ALL = 14;
export const EGO_STEP = 12;
export const EGO_OPEN = 5;

export type EgoRow = { t: Tie | null; k: number; picked?: boolean };
export type EgoSecond = { k: number; parent: number; t: Tie };

export type EgoView = {
  /** 0 the people they worked with, 1 the people who share subjects and have no joint paper. */
  view: 0 | 1;
  src: TieSet;
  all: EgoRow[];
  open: EgoRow[];
  hidden: EgoRow[];
  shown: EgoRow[];
  second: EgoSecond[];
  n: number;
  first: number;
  /** The person compared with, or -1. */
  bi: number;
  total: { co: number; st: number };
};

export function egoView(net: Net, st: MapState, e: number): EgoView {
  const D = net.people;
  const E = net.E;
  const P = net.P;
  const view: 0 | 1 = st.ev == null ? (!E.adj[e].length && P.adj[e].length ? 1 : 0) : st.ev ? 1 : 0;
  const src: TieSet = view ? P : E;
  const hide = new Set(st.eh || []);
  const all: EgoRow[] = src.adj[e].map((t) => ({ t, k: src.other(t, e) }));
  const open = all.filter((o) => !hide.has(D[o.k].id));
  const hidden = all.filter((o) => hide.has(D[o.k].id));
  const first = open.length <= EGO_ALL ? open.length : EGO_FIRST;
  const n = Math.min(open.length, Math.max(st.en || 0, first));
  const shown = open.slice(0, n);
  const bi = indexOfId(net, st.np);
  // someone picked by name or from a list is on the map whatever their place in the order, with whatever joins them
  if (bi >= 0 && bi !== e && !shown.some((o) => o.k === bi)) shown.push({ t: tieOf(net, e, bi), k: bi, picked: true });
  const on = new Set(shown.map((o) => o.k));
  const second: EgoSecond[] = [];
  (st.ex || []).forEach((id) => {
    const x = indexOfId(net, id);
    if (x < 0 || !on.has(x)) return;
    let c = 0;
    for (const t of E.adj[x]) {
      const o = E.other(t, x);
      if (o === e || on.has(o) || second.some((s) => s.k === o)) continue;
      second.push({ k: o, parent: x, t });
      if (++c >= EGO_OPEN) break;
    }
  });
  return { view, src, all, open, hidden, shown, second, n, first, bi, total: { co: E.adj[e].length, st: P.adj[e].length } };
}

export function egoScene(net: Net, scope: MapScope, st: MapState, e: number): Scene {
  const W = egoView(net, st, e);
  const D = net.people;
  const E = net.E;
  const of = net.S.of;
  // people of one group sit side by side; the groups go round from the top, the one that weighs most first
  const sectors = new Map<number, { g: number; w: number; rows: EgoRow[] }>();
  W.shown.forEach((o) => {
    const g = of[o.k];
    let s = sectors.get(g);
    if (!s) {
      s = { g, w: 0, rows: [] };
      sectors.set(g, s);
    }
    s.w += o.t ? o.t.w : 0;
    s.rows.push(o);
  });
  const order = Array.from(sectors.values()).sort((a, b) => b.w - a.w || a.g - b.g);
  const rows: Array<{ k: number; ring: number; sector: number; o: EgoRow }> = [];
  order.forEach((s) => {
    const mid: EgoRow[] = [];
    s.rows.forEach((o, k) => {
      if (k % 2) mid.push(o);
      else mid.unshift(o);
    });
    mid.forEach((o) => rows.push({ k: o.k, ring: o.t ? 3 - o.t.level : 2, sector: s.g, o }));
  });
  const lay = egoLayout(rows, W.second);
  const bi = W.bi;
  const pairOn = bi >= 0 && bi !== e;
  const direct = pairOn ? (E.ties.get(key(e, bi)) ?? null) : null;
  const via = pairOn && !(direct && direct.co) ? (viaOf(net, scope, e, bi).find((k) => lay.pos.has(k)) ?? null) : null;
  const litNode = (k: number) => !pairOn || k === e || k === bi || k === via;
  const nodes: SceneNode[] = [{ k: e, g: of[e], x: 0, y: 0, r: 30, tone: toneOf(of[e]), tone2: null, hollow: false, ring: false, label: D[e].short, sub: "", lit: true, pri: 10, ego: true }];
  const crowded = rows.length > 24; // then the outer ring keeps its names and drops the line under them: the ring says how close, the list has the count
  const edges: SceneEdge[] = [];
  const opened = st.ex || [];
  rows.forEach((r) => {
    const t = r.o.t;
    const p = lay.pos.get(r.k) ?? [0, 0];
    const miss = !t || t.kind === "subjects";
    nodes.push({
      k: r.k,
      g: of[r.k],
      x: p[0],
      y: p[1],
      r: !t || miss ? 5.5 : 4.5 + 6.5 * Math.sqrt(Math.min(t.co || 1, 40) / 40),
      tone: toneOf(of[r.k]),
      tone2: null,
      hollow: miss,
      dotted: miss,
      ring: false,
      chosen: r.k === bi,
      label: D[r.k].short,
      sub: r.k === via ? "published with both" : crowded && r.ring === 2 && r.k !== bi ? "" : t ? tieShort(t) : "no joint paper",
      lit: litNode(r.k),
      pri: r.k === bi ? 10 : 6 - r.ring + (t ? Math.min(0.99, t.w / 20) : 0),
      open: opened.indexOf(D[r.k].id) >= 0,
    });
    if (t) edges.push({ a: e, b: r.k, kind: tieKind(t), level: t.level, co: t.co, on: true, lit: !pairOn || r.k === bi || r.k === via, focus: pairOn && r.k === bi, bridge: r.k === via, fresh: !!t.isNew, tone: null });
  });
  W.second.forEach((s) => {
    const p = lay.pos.get(s.k) ?? [0, 0];
    nodes.push({ k: s.k, g: of[s.k], x: p[0], y: p[1], r: 3.6, tone: toneOf(of[s.k]), tone2: null, hollow: false, ring: false, label: D[s.k].short, sub: "", lit: !pairOn || s.parent === bi, pri: 1 + Math.min(0.9, s.t.w / 20), second: true });
    edges.push({ a: s.parent, b: s.k, kind: "papers", level: 1, co: s.t.co, on: true, lit: !pairOn || s.parent === bi, second: true, tone: null });
  });
  // the papers the people shown have with each other: drawn only when asked for, or while one of them is pointed at
  const on = new Set(rows.map((r) => r.k));
  E.list.forEach((t) => {
    if (!on.has(t.a) || !on.has(t.b)) return;
    const path = via != null && (t.a === via || t.b === via) && (t.a === bi || t.b === bi);
    edges.push({ a: t.a, b: t.b, kind: tieKind(t), level: t.level, co: t.co, on: !!st.el || path, lit: !pairOn || path, among: true, bridge: path, tone: null });
  });
  const names = W.view ? ["Four or more shared subjects", "Three shared subjects", "Two shared subjects"] : ["Closest", "Regular", "Occasional"];
  // rings as far out as there are people: showing more of them makes the map reach further
  const rings: SceneRing[] = rows.length ? lay.rings.slice(0, lay.last + 1).map((r, k) => ({ r, label: names[k], n: rows.filter((x) => x.ring === k).length })) : [];
  const edge = W.second.length ? lay.outer : lay.rings[lay.last];
  const reach = rows.length ? edge + 0.7 : 2;
  return {
    kind: "ego",
    key: `ego|${D[e].id}|${W.view}`,
    nodes,
    edges,
    discs: [],
    bands: [],
    rings,
    ego: e,
    fit: [-reach, -reach, reach, reach],
    home: [-reach, -reach, reach, reach],
    pad: 0,
    focus: pairOn ? { a: e, b: bi, miss: !(direct && direct.co) } : null,
    say: egoSay(net, W, e),
  };
}

/** The scene for whichever map is showing. `wide`: the map's width over its height. Null for a person's own map when the person is not in Atlas. */
export function sceneOf(mode: Mode, net: Net, scope: MapScope, st: MapState, wide: number): Scene | null {
  if (mode === "web") return webScene(net, scope, st, wide || 1.5);
  const e = indexOfId(net, st.pid);
  return e < 0 ? null : egoScene(net, scope, st, e);
}

// ---------------------------------------------------------------------------
// The line above a map
// ---------------------------------------------------------------------------

/** Two people by last name, or by full name where they share one. */
export const twoNames = (net: Net, a: number, b: number): string => {
  const D = net.people;
  return D[a].last === D[b].last ? `${D[a].name} and ${D[b].name}` : `${D[a].last} and ${D[b].last}`;
};

/** What the map of everyone says when nothing is pointed at. */
export function webSay(net: Net, scope: MapScope, st: MapState, V: WebView): string {
  const D = net.people;
  const n = groupsIn(V).filter((x) => x.seen.length >= 3).length;
  const pair = pairOpen(net, st, V);
  const si = indexOfId(net, st.ws);
  const fg = focusOf(st, V);
  if (pair) {
    const t = tieOf(net, pair[0], pair[1]);
    return `${twoNames(net, pair[0], pair[1])} · ${t ? tieLine(net.E.now, t, 3) : "no paper together"}`;
  }
  if (si >= 0 && V.show[si]) return V.deg[si] ? `The people lit are connected to ${D[si].last}. Select one for the evidence, or the open map to let go.` : `${D[si].last} has no connection of this kind among the people shown.`;
  if (fg.length === 2) return `${net.title(fg[0], 1)} and ${net.title(fg[1], 1)}. Select a person or a line, or the open map to see every group.`;
  if (fg.length === 1) return `${net.title(fg[0], 2)}. Select a person, or the open map to see every group.`;
  return V.lens === 2
    ? "Dotted lines join people who publish on the same subjects and have no paper together. Select a band, a group or a person."
    : V.lens === 1
      ? `Lines are collaborations that began since ${net.E.now - RECENT + 1}. Select a person or a group.`
      : n > 1
        ? "Each cluster is a group of people who publish together. Select a group or a person to look closer."
        : "Lines are papers together. Select a person to see their connections.";
}

/** What one person's own map says when nothing is pointed at. */
export function egoSay(net: Net, W: EgoView, e: number): string {
  const P0 = net.people[e].last;
  if (W.bi >= 0 && W.bi !== e) {
    const t = tieOf(net, e, W.bi);
    return `${twoNames(net, e, W.bi)} · ${t ? tieLine(net.E.now, t, 3) : "no paper together"}`;
  }
  return !W.shown.length
    ? W.view
      ? `No one in Atlas shares enough subjects with ${P0} to be listed.`
      : `${P0} has no accepted paper with anyone else in Atlas.`
    : W.view
      ? `Dotted lines join ${P0} to people who publish on the same subjects and have no paper together. Select a person.`
      : `The closer a person sits to ${P0}, the more the two have worked together. Select a person for the evidence.`;
}

/**
 * The line above the map for what the pointer is on: a point, a line, a
 * group or a band between two groups. Empty when it is on nothing, and the
 * screen then shows the scene's own line (`Scene.say`).
 */
export function sayOf(mode: Mode, net: Net, scope: MapScope, st: MapState, hit: Hit | null): string {
  if (!hit) return "";
  const D = net.people;
  const E = net.E;
  const S = net.S;
  const now = E.now;
  if (hit.kind === "disc") {
    if (mode !== "web" || !S.G[hit.id]) return "";
    const V = webView(net, scope, st);
    const seen = S.G[hit.id].members.filter((i) => V.show[i]);
    const inside = V.among.filter((t) => S.of[t.a] === hit.id && S.of[t.b] === hit.id).length;
    return `${net.title(hit.id, 2)} · ${nn(seen.length, "investigator", "investigators")} · ${pairsSay(V, inside, " with no joint paper")} · select to look closer`;
  }
  if (hit.kind === "band") {
    if (mode !== "web") return "";
    const V = webView(net, scope, st);
    const l = linksIn(V).find((x) => x.a === Math.min(hit.a, hit.b) && x.b === Math.max(hit.a, hit.b));
    const what = !l
      ? ""
      : ` · ${V.lens === 2 ? `${nn(l.n, "pair", "pairs")} across the two share subjects and have no joint paper` : V.lens === 1 ? `${nn(l.n, "new collaboration", "new collaborations")} across the two` : `${nn(l.n, "pair", "pairs")} across the two, ${papersN(l.papers)}`}`;
    return `${net.title(hit.a, 1)} and ${net.title(hit.b, 1)}${what} · select to see both groups`;
  }
  if (hit.kind === "edge") {
    if (!D[hit.a] || !D[hit.b]) return "";
    const t = tieOf(net, hit.a, hit.b);
    return twoNames(net, hit.a, hit.b) + (t ? ` · ${tieLine(now, t, 4)}` : "");
  }
  const k = hit.k;
  const p = D[k];
  if (!p) return "";
  if (mode === "web") {
    const V = webView(net, scope, st);
    const si = indexOfId(net, st.ws);
    if (si >= 0 && si !== k && !st.np) {
      const t = V.src.ties.get(key(si, k));
      if (t) return `${twoNames(net, si, k)} · ${tieLine(now, t, 4)} · select for the evidence`;
    }
    const deg = V.deg[k];
    const g = S.of[k];
    const where = V.compare
      ? V.scope
          .filter((id) => V.inComm(k, id))
          .map((id) => scope.communities.find((c) => c.id === id)?.name ?? "")
          .join(" and ")
      : g >= 0
        ? net.title(g, 1)
        : "";
    const what =
      V.lens === 2
        ? deg
          ? `shares subjects with ${deg} here and has no paper with them`
          : "no shared subjects listed here"
        : V.lens === 1
          ? nn(deg, "new collaboration", "new collaborations")
          : deg
            ? `connected to ${deg} of the other ${V.nShown - 1}`
            : "no paper with anyone else shown";
    const lead = V.lens === 0 && !V.compare ? bridgesIn(V).bridge[k] : null;
    return `${p.name}${where ? ` · ${where}` : ""} · ${what}${!V.member[k] ? ` · outside the chosen ${V.cs && V.cs.length === 1 ? "community" : "communities"}` : ""}${lead && lead.lead.length >= 2 ? ` · ${mainLinkTo(lead)}` : ""}`;
  }
  const e = indexOfId(net, st.pid);
  if (e < 0) return "";
  if (k === e) return `${p.name} · connected to ${E.adj[e].length} of the other ${D.length - 1}`;
  const t = tieOf(net, e, k);
  if (t) return `${p.name} · ${tieLine(now, t, 4)}`;
  const s = egoView(net, st, e).second.find((x) => x.k === k);
  return p.name + (s ? ` · ${tieShort(s.t)} with ${D[s.parent].last}, none with ${D[e].last}` : ` · no paper with ${D[e].last}`);
}

// ---------------------------------------------------------------------------
// What selecting something on a map does
// ---------------------------------------------------------------------------

/**
 * A change of state, or another person's page to open, or nothing. `hit` is
 * null for the open map: that lets go of what was chosen, one step at a time.
 * Selecting a person twice opens their own map, where the viewer may open
 * their page (`MapScope.hrefs`); where they may not, nothing happens.
 */
export function pickOf(mode: Mode, net: Net, scope: MapScope, st: MapState, hit: Hit | null): { patch?: Patch; href?: string } | null {
  const D = net.people;
  const open = (k: number) => {
    const href = scope.hrefs[k];
    return href ? { href } : null;
  };
  if (mode === "web") {
    if (hit && hit.kind === "node") {
      if (!D[hit.k]) return null;
      const id = D[hit.k].id;
      const si = st.ws && !st.np ? indexOfId(net, st.ws) : -1;
      if (hit.dbl) return open(hit.k);
      // with someone chosen, one of their connections opens the evidence for the two
      if (si >= 0 && si !== hit.k && webView(net, scope, st).src.ties.has(key(si, hit.k))) return { patch: { pid: st.ws, np: id } };
      return { patch: { ws: st.ws === id && !st.np ? null : id, np: null, wn: 8 } };
    }
    if (hit && hit.kind === "edge") {
      if (!D[hit.a] || !D[hit.b]) return null;
      const keep = st.ws && (D[hit.a].id === st.ws || D[hit.b].id === st.ws) ? st.ws : null;
      const first = keep === D[hit.b].id ? hit.b : hit.a;
      return { patch: { pid: D[first].id, np: D[first === hit.a ? hit.b : hit.a].id, ws: keep } };
    }
    if (hit && hit.kind === "disc") return { patch: { wg: [hit.id], ws: null, np: null, wn: 8 } };
    if (hit && hit.kind === "band") return { patch: { wg: [hit.a, hit.b], ws: null, np: null, wn: 8 } };
    return st.np ? { patch: { np: null } } : st.ws ? { patch: { ws: null, wn: 8 } } : st.wg ? { patch: { wg: null, wn: 8 } } : null;
  }
  const e = indexOfId(net, st.pid);
  if (hit && hit.kind === "node" && hit.k !== e && D[hit.k]) {
    const id = D[hit.k].id;
    return hit.dbl ? open(hit.k) : { patch: { np: st.np === id ? null : id } }; // twice: that person's own map
  }
  if (hit && hit.kind === "edge" && (hit.a === e || hit.b === e)) {
    const o = hit.a === e ? hit.b : hit.a;
    if (!D[o]) return null;
    const id = D[o].id;
    return { patch: { np: st.np === id ? null : id } };
  }
  return st.np ? { patch: { np: null } } : null;
}
