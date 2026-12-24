/**
 * The co-author map around one person, as Atlas draws it (ported from Atlas
 * v2, `assets/core.js`: `netModel`, `rel`, `sugg`, `netRead`, for the map on
 * a person's page). Pure: people, places and pairs in; lines, points and
 * words out.
 *
 * What the map says: a point for each investigator; a thread where two
 * people share accepted papers; a dotted line where they share subjects and
 * have no paper together. It is evidence of what the record shows, not of
 * who knows whom.
 */

export type NetPerson = {
  id: string;
  name: string;
  /** Accepted papers on file: the size of their point. */
  accepted: number;
};

/** Two people, `i` before `j` in the list. */
export type NetPair = {
  i: number;
  j: number;
  /** Accepted papers they are both authors of. */
  co: number;
  /** Subjects both publish on. It makes a dotted line only where `co` is 0. */
  shared: readonly string[];
};

export type Net = {
  people: readonly NetPerson[];
  /** Where each person sits, x and y from -1 to 1. People who publish on similar subjects sit closer. */
  pos: ReadonlyArray<readonly [number, number]>;
  pairs: readonly NetPair[];
};

export type NetLine = {
  a: number;
  b: number;
  co: number;
  /** Shared subjects and no joint paper: a dotted line. */
  miss: boolean;
  /** One of the chosen person's own lines. The rest are drawn faint. */
  hot: boolean;
};

/** How a person stands to the chosen one: 3 chosen, 2 shared subjects and no joint paper, 1 papers together, 0 neither. */
export type NetTone = 0 | 1 | 2 | 3;

export type NetModel = {
  e: number;
  lines: NetLine[];
  tone: NetTone[];
  /** The side each name sits on, where its lines leave room: 0 below, 1 above, 2 right, 3 left. */
  lab: number[];
  incident: NetLine[][];
  /** The pair, whichever way round it is asked for. */
  pair: (a: number, b: number) => NetPair | null;
  /** People both have published with, strongest first: the bridge between two who share subjects and no paper. */
  via: (a: number, b: number) => number[];
  /** The chosen person's co-authors, most papers first, and the people who share subjects with them and no paper. */
  core: Array<{ j: number; co: number }>;
  fresh: Array<{ j: number; shared: readonly string[] }>;
};

export const surnameOf = (name: string): string => (name.split(",")[0] ?? name).trim().split(/\s+/).pop() ?? name;
const papersN = (c: number) => `${c} ${c === 1 ? "paper" : "papers"}`;

/** Pure. The map around person `e`. */
export function netModel(net: Net, e: number): NetModel {
  const { people, pos } = net;
  const byKey = new Map<string, NetPair>();
  for (const p of net.pairs) byKey.set(`${Math.min(p.i, p.j)}|${Math.max(p.i, p.j)}`, p);
  const pair = (a: number, b: number): NetPair | null => byKey.get(`${Math.min(a, b)}|${Math.max(a, b)}`) ?? null;
  const co = (a: number, b: number): number => pair(a, b)?.co ?? 0;

  const lines: NetLine[] = [];
  const tone: NetTone[] = people.map(() => 0);
  for (const p of net.pairs) {
    if (!p.co) continue;
    const hot = p.i === e || p.j === e;
    lines.push({ a: p.i, b: p.j, co: p.co, miss: false, hot });
    if (hot) tone[p.i === e ? p.j : p.i] = 1;
  }
  const mine = net.pairs.filter((p) => p.i === e || p.j === e).map((p) => ({ j: p.i === e ? p.j : p.i, co: p.co, shared: p.shared }));
  const fresh = mine.filter((p) => !p.co && p.shared.length > 0).sort((x, y) => y.shared.length - x.shared.length || x.j - y.j);
  const core = mine.filter((p) => p.co > 0).sort((x, y) => y.co - x.co || x.j - y.j);
  for (const f of fresh) {
    lines.push({ a: e, b: f.j, co: 0, miss: true, hot: true });
    tone[f.j] = 2;
  }
  if (e >= 0 && e < tone.length) tone[e] = 3;

  const incident: NetLine[][] = people.map(() => []);
  for (const l of lines) {
    incident[l.a]!.push(l);
    incident[l.b]!.push(l);
  }
  const lab = people.map((_, k) => {
    const inc = incident[k]!;
    const use = inc.some((l) => l.hot) ? inc.filter((l) => l.hot) : inc;
    let best = 0;
    let bs = -1;
    [Math.PI / 2, -Math.PI / 2, 0, Math.PI].forEach((ang, q) => {
      if ((q === 3 && pos[k]![0] < -0.6) || (q === 2 && pos[k]![0] > 0.6)) return;
      let m = 3.2;
      for (const l of use) {
        const o = l.a === k ? l.b : l.a;
        let d = Math.abs(Math.atan2((pos[o]![1] - pos[k]![1]) * 1.1, pos[o]![0] - pos[k]![0]) - ang) % 6.2832;
        if (d > Math.PI) d = 6.2832 - d;
        if (d < m) m = d;
      }
      if (m > bs + 0.25) {
        bs = m;
        best = q;
      }
    });
    return best;
  });

  const viaCache = new Map<string, number[]>();
  const via = (a: number, b: number): number[] => {
    const key = `${a}|${b}`;
    let v = viaCache.get(key);
    if (!v) {
      const weights = people.map((_, k) => (k === a || k === b ? 0 : Math.min(co(a, k), co(k, b))));
      v = weights.map((_, k) => k).filter((k) => weights[k]! > 0).sort((x, y) => weights[y]! - weights[x]!);
      viaCache.set(key, v);
    }
    return v;
  };

  return { e, lines, tone, lab, incident, pair, via, core: core.map(({ j, co: c }) => ({ j, co: c })), fresh: fresh.map(({ j, shared }) => ({ j, shared })) };
}

export const NET_DEFAULT_READOUT = "Solid lines are papers together. Dotted lines are shared subjects with no joint paper. Select a person.";

/** Pure. The line above the map: what the point under the pointer says. */
export function netReadout(net: Net, model: NetModel, h: number | null): string {
  const D = net.people;
  const e = model.e;
  const me = D[e];
  if (!me) return NET_DEFAULT_READOUT;
  const P0 = surnameOf(me.name);
  if (h != null && h !== e && D[h]) {
    const q = model.pair(e, h);
    if (q?.co) return `${D[h]!.name} · ${papersN(q.co)} with ${P0}`;
    return `${D[h]!.name} · no paper with ${P0}${q?.shared.length ? ` · shares ${q.shared.slice(0, 2).join(", ")}` : ""}`;
  }
  if (h === e) return `${me.name} · papers with ${model.core.length} of the other ${D.length - 1}`;
  return NET_DEFAULT_READOUT;
}

/**
 * Pure. Places for a map that came without any: a small spring layout, the
 * same every time for the same people and pairs. People with papers together
 * are pulled close, people who share subjects a little, and everyone is kept
 * apart. Where the source gives places of its own, those are used and this
 * is not called.
 */
export function layoutNet(count: number, pairs: readonly NetPair[]): Array<[number, number]> {
  if (count <= 0) return [];
  if (count === 1) return [[0, 0]];
  // A sunflower start: even, and the same every time.
  const pts: Array<[number, number]> = Array.from({ length: count }, (_, k) => {
    const r = Math.sqrt((k + 0.5) / count) * 0.9;
    const a = k * 2.39996323;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  const springs = pairs.filter((p) => p.co > 0 || p.shared.length > 0).map((p) => ({ i: p.i, j: p.j, rest: p.co > 0 ? 0.34 : 0.52, pull: p.co > 0 ? Math.min(0.06, 0.02 + 0.008 * p.co) : 0.012 }));
  for (let step = 0; step < 220; step++) {
    const cool = 1 - step / 220;
    const move: Array<[number, number]> = pts.map(() => [0, 0]);
    for (let a = 0; a < count; a++) {
      for (let b = a + 1; b < count; b++) {
        const dx = pts[a]![0] - pts[b]![0];
        const dy = pts[a]![1] - pts[b]![1];
        const d2 = Math.max(0.0004, dx * dx + dy * dy);
        const f = 0.0016 / d2;
        move[a]![0] += dx * f; move[a]![1] += dy * f;
        move[b]![0] -= dx * f; move[b]![1] -= dy * f;
      }
    }
    for (const s of springs) {
      const dx = pts[s.j]![0] - pts[s.i]![0];
      const dy = pts[s.j]![1] - pts[s.i]![1];
      const d = Math.hypot(dx, dy) || 0.001;
      const f = (d - s.rest) * s.pull;
      move[s.i]![0] += (dx / d) * f; move[s.i]![1] += (dy / d) * f;
      move[s.j]![0] -= (dx / d) * f; move[s.j]![1] -= (dy / d) * f;
    }
    for (let k = 0; k < count; k++) {
      const mx = Math.max(-0.08, Math.min(0.08, move[k]![0])) * cool;
      const my = Math.max(-0.08, Math.min(0.08, move[k]![1])) * cool;
      // A soft pull to the middle keeps a person with no lines on the page.
      pts[k] = [pts[k]![0] + mx - pts[k]![0] * 0.004, pts[k]![1] + my - pts[k]![1] * 0.004];
    }
  }
  // Fit to the page: the furthest point sits at 0.92.
  let far = 0;
  for (const [x, y] of pts) far = Math.max(far, Math.abs(x), Math.abs(y));
  const k = far > 0 ? 0.92 / far : 1;
  return pts.map(([x, y]) => [Number((x * k).toFixed(4)), Number((y * k).toFixed(4))]);
}
