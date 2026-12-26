/**
 * Connections: the arithmetic. A typed port of Atlas v2's
 * `assets/netcalc.js`, kept line for line where it can be, so the same
 * facts give the same connections, the same order, the same groups and the
 * same places here as on Atlas's own page. Change a rule in both or in
 * neither.
 *
 * It orders and groups what the accepted record already says, so a map can
 * show the connections that matter first. Nothing it works out is a score
 * that anyone is shown.
 *
 * What it reads (`NetInput`): each person's accepted papers that name
 * another loaded person as an author (the year, the number of authors, and
 * whether the person was first or last author), each person's NIH awards
 * and accepted clinical trials, and what Atlas worked out for each pair
 * (papers together, shared subjects).
 *
 * What it works out:
 *   - A connection, for every pair with an accepted paper that names both,
 *     an NIH project both are principal investigators of in the same year,
 *     or an accepted clinical trial that names both.
 *   - How much each connection weighs when a map has to choose what to
 *     draw first. One paper the two led together this year is the unit. A
 *     paper counts for less the older it is and the more authors share it,
 *     and for more when one or both of the two led it. The two yardsticks
 *     come from the data: a paper of the typical age among joint papers
 *     counts half, and so does a paper with the typical number of authors
 *     when neither led it.
 *   - Collaboration groups: sets of people who publish with each other
 *     more than with everyone else (the Louvain method on the weighted
 *     connections, with ties broken by position, so the answer is the same
 *     on every run).
 *   - Who links groups, which collaborations are new, and which groups
 *     share subjects but few papers.
 *   - Where everything sits: groups as separate discs, and one person's
 *     connections as rings around them.
 *
 * Pure: no database, no network, no clock except as the last resort for
 * the results year. The browser and the server both run it.
 */
import type { Bridge, Evidence, Gap, Group, GroupLink, Groups, InputPaper, InputTrial, NetInput, Tie, TieAward, TiePaper, TieSet } from "@/lib/orbit/connections/model";

/** "New" and "recent" mean the results year and the two before it. */
export const RECENT = 3;

/**
 * NIH activity codes for centres, training, resources and infrastructure.
 * Being named on the same one says two people belong to the same
 * institution-wide programme, not that they work together, so it is listed
 * as context and never makes or strengthens a connection.
 */
export const CENTRE = /^(P30|P41|P50|P51|P60|P20|T32|T35|T90|TL1|KL2|K12|M01|U24|U42|U54|UL1|UM1|G12|C06|D43|R25|S10)/;

/** The three rings of one person's map. They are never closer than 0.9 to each other. */
export const RINGS: readonly number[] = [1.2, 2.1, 3];
const ROOM = 0.66;

export const median = (a: number[]): number => {
  if (!a.length) return 0;
  const s = a.slice().sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const quantile = (sorted: number[], q: number): number => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))] : 0);

/** A pair's key: the lower place first. */
export const key = (a: number, b: number): string => (a < b ? a + "|" + b : b + "|" + a);

type FullTie = Tie & { papers: TiePaper[] };

// ---------------------------------------------------------------------------
// The evidence for every pair, and its weight
// ---------------------------------------------------------------------------

export function evidence(input: NetInput): Evidence {
  const D = input.people;
  const n = D.length;
  const at = new Map<string, number>(D.map((p, i) => [p.id, i]));
  const latest = Math.max(0, ...D.map((p) => p.papers.reduce((m, x) => Math.max(m, x.year || 0), 0)));
  const now = input.resultsYear || latest || new Date().getFullYear();
  const mine = D.map((p) => {
    const m = new Map<string, InputPaper>();
    for (const x of p.papers) m.set(x.pmid, x);
    return m;
  });
  const ties = new Map<string, FullTie>();
  const context = new Map<string, TieAward[]>();
  const tie = (a: number, b: number): FullTie => {
    const k = key(a, b);
    let t = ties.get(k);
    if (!t) {
      t = { a: Math.min(a, b), b: Math.max(a, b), kind: "papers", co: 0, w: 0, level: 1, first: 0, last: 0, recent: 0, led2: 0, led1: 0, small: 0, isNew: false, years: [], awards: [], trials: [], context: [], papers: [] };
      ties.set(k, t);
    }
    return t;
  };
  D.forEach((p, i) =>
    mine[i].forEach((x) => {
      for (const id of x.with) {
        const j = at.get(id);
        if (j == null || j <= i) continue;
        const other = mine[j].get(x.pmid);
        tie(i, j).papers.push({ pmid: x.pmid, year: x.year || 0, n: x.authors || 0, la: !!x.led, lb: !!(other && other.led), title: x.title || "" });
      }
    }),
  );
  // What Atlas counted is the count shown everywhere else: keep it, and note a pair it knows that the papers do not show.
  for (const q of input.pairs) {
    if (!q.co) continue;
    const i = at.get(q.a);
    const j = at.get(q.b);
    if (i == null || j == null || i === j) continue;
    tie(i, j).co = q.co;
  }
  // NIH awards: the same core project number, in a fiscal year both are named on it.
  type Held = { title: string | null; years: Set<number>; lead: boolean; open: boolean };
  const fams = D.map((p) => {
    const out = new Map<string, Held>();
    if (!p.nihProfile || p.nihProfile === "none") return out;
    for (const f of p.awards) {
      const years = new Set<number>(f.fiscalYears.filter((y) => y));
      if (!years.size) {
        const m = String(f.yearsText || "").match(/(\d{4})\D+(\d{4})/);
        if (m) for (let y = +m[1]; y <= +m[2]; y++) years.add(y);
        else if (f.lastYear) years.add(f.lastYear);
      }
      for (const core of f.cores) out.set(core, { title: f.title, years, lead: f.lead, open: p.nihProfile === "derived" });
    }
    return out;
  });
  const holders = new Map<string, number[]>();
  fams.forEach((m, i) =>
    m.forEach((_, core) => {
      const who = holders.get(core);
      if (who) who.push(i);
      else holders.set(core, [i]);
    }),
  );
  holders.forEach((who, core) => {
    for (let x = 0; x < who.length; x++)
      for (let y = x + 1; y < who.length; y++) {
        const a = fams[who[x]].get(core) as Held;
        const b = fams[who[y]].get(core) as Held;
        const both = Array.from(a.years)
          .filter((v) => b.years.has(v))
          .sort((p, q) => p - q);
        if (!both.length) continue; // the same award at different times is not an award together
        const kind: TieAward["kind"] = CENTRE.test(core) ? "centre" : a.lead && b.lead ? "pi" : "programme";
        const item: TieAward = { core, title: a.title || b.title || "", first: both[0], last: both[both.length - 1], kind, open: a.open || b.open };
        if (kind === "pi") tie(who[x], who[y]).awards.push(item);
        else {
          const k = key(who[x], who[y]);
          const list = context.get(k);
          if (list) list.push(item);
          else context.set(k, [item]);
        }
      }
  });
  // Clinical trials: the same accepted study.
  const studies = new Map<string, Array<[number, InputTrial]>>();
  D.forEach((p, i) =>
    p.trials.forEach((s) => {
      if (!s.nct) return;
      const list = studies.get(s.nct);
      if (list) list.push([i, s]);
      else studies.set(s.nct, [[i, s]]);
    }),
  );
  studies.forEach((list) => {
    for (let x = 0; x < list.length; x++)
      for (let y = x + 1; y < list.length; y++)
        if (list[x][0] !== list[y][0]) tie(list[x][0], list[y][0]).trials.push({ nct: list[x][1].nct, title: list[x][1].title || "", year: Number(String(list[x][1].start || "").slice(0, 4)) || 0 });
  });
  // The two yardsticks, from the joint papers themselves.
  const ages: number[] = [];
  const sizes: number[] = [];
  ties.forEach((t) =>
    t.papers.forEach((p) => {
      if (p.year) ages.push(Math.max(0, now - p.year));
      if (p.n > 1) sizes.push(p.n);
    }),
  );
  const half = Math.max(2, median(ages) || 6);
  const typical = Math.max(3, median(sizes) || 12);
  const fresh = (y: number) => (y ? Math.pow(0.5, Math.max(0, now - y) / half) : 0.5);
  const share = (m: number) => (m > 1 ? 1 / (1 + Math.max(0, m - 2) / (typical - 2)) : 0.5);
  const paperWeight = (p: TiePaper) => fresh(p.year) * (p.la && p.lb ? 1 : p.la || p.lb ? Math.sqrt(share(p.n)) : share(p.n));
  const list: FullTie[] = [];
  ties.forEach((t, k) => {
    t.context = context.get(k) || [];
    t.papers.sort((x, y) => y.year - x.year || Number(y.pmid) - Number(x.pmid));
    const seen = t.papers.length;
    if (!t.co) t.co = seen;
    const years = t.papers.filter((p) => p.year).map((p) => p.year);
    t.first = years.length ? Math.min(...years) : 0;
    t.last = years.length ? Math.max(...years) : 0;
    t.recent = t.papers.filter((p) => p.year > now - RECENT).length;
    t.led2 = t.papers.filter((p) => p.la && p.lb).length;
    t.led1 = t.papers.filter((p) => p.la !== p.lb).length;
    t.small = t.papers.filter((p) => p.n > 1 && p.n <= typical).length;
    // Papers the count knows of and the lists do not show (older page data): each counts as a typical paper.
    t.w = t.papers.reduce((s, p) => s + paperWeight(p), 0) + Math.max(0, t.co - seen) * 0.25 + t.awards.reduce((s, a) => s + fresh(a.last), 0) + t.trials.reduce((s, x) => s + fresh(x.year), 0);
    t.isNew = t.co > 0 && t.first > now - RECENT; // their first paper together is recent
    t.kind = t.co ? "papers" : t.awards.length ? "award" : "trial";
    const byYear = new Map<number, number>();
    for (const y of years) byYear.set(y, (byYear.get(y) || 0) + 1);
    t.years = Array.from(byYear.entries()).sort((x, y) => x[0] - y[0]);
    if (t.co || t.awards.length || t.trials.length) list.push(t);
    else ties.delete(k);
  });
  list.sort((x, y) => y.w - x.w || x.a - y.a || x.b - y.b);
  const ws = list.map((t) => t.w).sort((x, y) => x - y);
  // For line width only: the heaviest tenth, the upper half, the rest.
  const top = quantile(ws, 0.9);
  const mid = quantile(ws, 0.5);
  list.forEach((t) => {
    t.level = t.w >= top ? 3 : t.w >= mid ? 2 : 1;
  });
  const adj: Tie[][] = D.map(() => []);
  list.forEach((t) => {
    adj[t.a].push(t);
    adj[t.b].push(t);
  });
  return { n, now, half, typical, ties, context, list, adj, other: (t, i) => (t.a === i ? t.b : t.a) };
}

// ---------------------------------------------------------------------------
// Collaboration groups (Louvain). edges: [a, b, weight]. Returns a group number for each of the n points.
// ---------------------------------------------------------------------------

export function louvain(n: number, edges: Array<[number, number, number]>): number[] {
  let member = Array.from({ length: n }, (_, i) => i);
  let count = n;
  let adj: Array<Map<number, number>> = Array.from({ length: n }, () => new Map<number, number>());
  for (const [a, b, w] of edges) {
    if (a === b || !(w > 0)) continue;
    adj[a].set(b, (adj[a].get(b) || 0) + w);
    adj[b].set(a, (adj[b].get(a) || 0) + w);
  }
  const total = adj.reduce((s, m) => {
    m.forEach((w) => {
      s += w;
    });
    return s;
  }, 0);
  if (!total) return member;
  for (let level = 0; level < 20; level++) {
    const deg = adj.map((m, v) => {
      let s = 0;
      m.forEach((w, u) => {
        s += u === v ? 2 * w : w;
      });
      return s;
    });
    const comm = adj.map((_, v) => v);
    const tot = deg.slice();
    let moved = false;
    let again = true;
    let rounds = 0;
    while (again && rounds++ < 100) {
      again = false;
      for (let v = 0; v < count; v++) {
        const from = comm[v];
        const gain = new Map<number, number>();
        adj[v].forEach((w, u) => {
          if (u !== v) gain.set(comm[u], (gain.get(comm[u]) || 0) + w);
        });
        tot[from] -= deg[v];
        let best = from;
        let value = (gain.get(from) || 0) - (tot[from] * deg[v]) / total;
        Array.from(gain.keys())
          .sort((x, y) => x - y)
          .forEach((c) => {
            const g = (gain.get(c) as number) - (tot[c] * deg[v]) / total;
            if (g > value + 1e-12) {
              value = g;
              best = c;
            }
          });
        tot[best] += deg[v];
        comm[v] = best;
        if (best !== from) {
          again = true;
          moved = true;
        }
      }
    }
    if (!moved) break;
    const ids = new Map<number, number>();
    comm.forEach((c) => {
      if (!ids.has(c)) ids.set(c, ids.size);
    });
    const next: Array<Map<number, number>> = Array.from({ length: ids.size }, () => new Map<number, number>());
    adj.forEach((m, v) =>
      m.forEach((w, u) => {
        const a = ids.get(comm[v]) as number;
        const b = ids.get(comm[u]) as number;
        if (a === b) {
          // inside a group: counted once, as its own loop
          if (u >= v) next[a].set(a, (next[a].get(a) || 0) + w);
        } else next[a].set(b, (next[a].get(b) || 0) + w);
      }),
    );
    member = member.map((v) => ids.get(comm[v]) as number);
    adj = next;
    count = ids.size;
  }
  return member;
}

// ---------------------------------------------------------------------------
// Between groups, and who links them
// ---------------------------------------------------------------------------

/**
 * What joins each pair of groups: the connections across them, heaviest
 * pair of groups first. Factored out of `groups` so the browser can work it
 * out again from a pack, and get the same answer.
 */
export function linksBetween(E: TieSet, of: number[]): { links: GroupLink[]; between: Map<string, GroupLink> } {
  const between = new Map<string, GroupLink>();
  E.list.forEach((t) => {
    const a = of[t.a];
    const b = of[t.b];
    if (a < 0 || b < 0 || a === b) return;
    const k = key(a, b);
    let e = between.get(k);
    if (!e) {
      e = { a: Math.min(a, b), b: Math.max(a, b), w: 0, ties: [], papers: 0, recent: 0 };
      between.set(k, e);
    }
    e.w += t.w;
    e.ties.push(t);
    e.papers += t.co;
    e.recent += t.recent;
  });
  const links = Array.from(between.values()).sort((x, y) => y.w - x.w || x.a - y.a || x.b - y.b);
  return { links, between };
}

/**
 * Who links groups. For each pair of groups (one of `links`, strongest
 * first) the person who carries most of what joins them is its main link.
 * For each person: `lead`, the groups they are the main link to; `reach`,
 * every other group they are connected into. `bridges` lists the people who
 * reach two or more, those who lead most first. It works on any set of
 * links, so a map that shows part of the network gets its own answer. It
 * writes each link's `top` and `share`.
 */
export function bridging(n: number, of: number[], links: GroupLink[]): { bridge: Bridge[]; bridges: number[] } {
  const bridge: Bridge[] = Array.from({ length: n }, () => ({ reach: new Set<number>(), lead: [], out: 0, outN: 0 }));
  links.forEach((l) => {
    const carry = new Map<number, number>();
    l.ties.forEach((t) => {
      carry.set(t.a, (carry.get(t.a) || 0) + t.w);
      carry.set(t.b, (carry.get(t.b) || 0) + t.w);
      bridge[t.a].reach.add(of[t.b]);
      bridge[t.b].reach.add(of[t.a]);
      bridge[t.a].out += t.w;
      bridge[t.b].out += t.w;
      bridge[t.a].outN++;
      bridge[t.b].outN++;
    });
    const top = Array.from(carry.entries()).sort((x, y) => y[1] - x[1] || x[0] - y[0])[0];
    l.top = top[0];
    l.share = top[1] / l.w;
    bridge[top[0]].lead.push({ with: of[top[0]] === l.a ? l.b : l.a, share: l.share, papers: l.papers });
  });
  const bridges = bridge
    .map((_, i) => i)
    .filter((i) => bridge[i].reach.size >= 2)
    .sort((x, y) => bridge[y].lead.length - bridge[x].lead.length || bridge[y].reach.size - bridge[x].reach.size || bridge[y].out - bridge[x].out || x - y);
  return { bridge, bridges };
}

// ---------------------------------------------------------------------------
// Groups, who links them, what is new, and where subjects are shared without papers
// ---------------------------------------------------------------------------

export function groups(input: NetInput, E: Evidence): Groups {
  const D = input.people;
  const n = E.n;
  const at = new Map<string, number>(D.map((p, i) => [p.id, i]));
  // Each pair Atlas worked out, by place. A pair that names someone who is not loaded is left out.
  const X: Array<{ i: number; j: number; sim: number; st: number }> = [];
  for (const q of input.pairs) {
    const i = at.get(q.a);
    const j = at.get(q.b);
    if (i == null || j == null || i === j) continue;
    X.push({ i, j, sim: q.sim, st: q.shared.length });
  }
  let of = louvain(
    n,
    E.list.map((t) => [t.a, t.b, t.w]),
  );
  const sim = new Map<string, number>();
  X.forEach((q) => {
    if (q.sim) sim.set(key(q.i, q.j), q.sim);
  });
  const simOf = (a: number, b: number) => sim.get(key(a, b)) || 0;
  // A group of one or two is not a group: its people go where their strongest connection is.
  for (let pass = 0; pass < 4; pass++) {
    const size = new Map<number, number>();
    of.forEach((g) => size.set(g, (size.get(g) || 0) + 1));
    let changed = false;
    for (let i = 0; i < n; i++) {
      if ((size.get(of[i]) || 0) > 2 || !E.adj[i].length) continue;
      const pull = new Map<number, number>();
      E.adj[i].forEach((t) => {
        const g = of[E.other(t, i)];
        if (g !== of[i] && (size.get(g) || 0) > 2) pull.set(g, (pull.get(g) || 0) + t.w);
      });
      const best = Array.from(pull.entries()).sort((x, y) => y[1] - x[1] || x[0] - y[0])[0];
      if (best) {
        size.set(of[i], (size.get(of[i]) || 0) - 1);
        of[i] = best[0];
        size.set(best[0], (size.get(best[0]) || 0) + 1);
        changed = true;
      }
    }
    if (!changed) break;
  }
  // Someone with no connection here sits with the group whose subjects are closest to theirs, marked as unconnected.
  const loose = D.map((_, i) => !E.adj[i].length);
  const sizeNow = new Map<number, number>();
  of.forEach((g, i) => {
    if (!loose[i]) sizeNow.set(g, (sizeNow.get(g) || 0) + 1);
  });
  for (let i = 0; i < n; i++) {
    if (!loose[i] && (sizeNow.get(of[i]) || 0) > 2) continue;
    const near = new Map<number, number>();
    for (let j = 0; j < n; j++) if (j !== i && !loose[j] && (sizeNow.get(of[j]) || 0) > 2) near.set(of[j], (near.get(of[j]) || 0) + simOf(i, j));
    const sizes = (g: number) => sizeNow.get(g) || 1;
    const best = Array.from(near.entries())
      .map(([g, s]): [number, number] => [g, s / sizes(g)])
      .sort((x, y) => y[1] - x[1] || x[0] - y[0])[0];
    if (best && best[1] > 0) {
      of[i] = best[0];
      loose[i] = true;
    } else of[i] = -1;
  }
  // Number the groups largest first, so the same data always gives the same numbers.
  const members = new Map<number, number[]>();
  of.forEach((g, i) => {
    if (g < 0) return;
    const list = members.get(g);
    if (list) list.push(i);
    else members.set(g, [i]);
  });
  const order = Array.from(members.entries()).sort((x, y) => y[1].length - x[1].length || x[1][0] - y[1][0]);
  const renum = new Map<number, number>(order.map(([g], k) => [g, k]));
  of = of.map((g) => (g < 0 ? -1 : (renum.get(g) as number)));
  const deg = D.map((_, i) => E.adj[i].length);
  const strength = D.map((_, i) => E.adj[i].reduce((s, t) => s + t.w, 0));
  const G: Group[] = order.map(([, ms], k) => ({ id: k, members: ms.slice().sort((x, y) => strength[y] - strength[x] || x - y), n: ms.length, subjects: [], hubs: [], inside: 0, papers: 0 }));
  // Each group is named after the subjects that many of its people publish on and few others do. Laboratory methods
  // (the ones the themes already set apart) never name a group, and a second name that repeats the first is skipped.
  const methods = new Set<string>();
  D.forEach((p) => p.methods.forEach((m) => methods.add(m)));
  const everyone = new Map<string, number>();
  const per = G.map(() => new Map<string, number>());
  D.forEach((p, i) =>
    p.subjects.forEach((s) => {
      if (methods.has(s)) return;
      everyone.set(s, (everyone.get(s) || 0) + 1);
      if (of[i] >= 0) per[of[i]].set(s, (per[of[i]].get(s) || 0) + 1);
    }),
  );
  const SMALL = new Set(["and", "the", "for", "with", "non", "type", "cell", "cells"]);
  const stem = (s: string) =>
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !SMALL.has(w))
      .map((w) => w.slice(0, 5));
  G.forEach((g) => {
    const ranked = Array.from(per[g.id].entries())
      .filter(([, who]) => who >= 2 && who / g.n >= 0.25)
      .map(([s, who]): [string, number] => [s, (who / g.n) * Math.log2(1 + who / g.n / ((everyone.get(s) as number) / n))])
      .sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1));
    const used = new Set<string>();
    for (const [s] of ranked) {
      const st = stem(s);
      if (st.some((w) => used.has(w))) continue;
      st.forEach((w) => used.add(w));
      g.subjects.push(s);
      if (g.subjects.length === 4) break;
    }
    g.hubs = g.members.filter((i) => !loose[i]).slice(0, 3);
  });
  // Inside groups, and between them.
  E.list.forEach((t) => {
    const a = of[t.a];
    if (a < 0 || a !== of[t.b]) return;
    G[a].inside++;
    G[a].papers += t.co;
  });
  const { links, between } = linksBetween(E, of);
  const { bridge, bridges } = bridging(n, of, links);
  // Where subjects are shared and papers are few: pairs of groups, by how alike their subjects are against what joins them.
  const alike = new Map<string, { a: number; b: number; sum: number; st: number }>();
  X.forEach((q) => {
    const a = of[q.i];
    const b = of[q.j];
    if (a < 0 || b < 0 || a === b || !q.sim) return;
    const k = key(a, b);
    let e = alike.get(k);
    if (!e) {
      e = { a: Math.min(a, b), b: Math.max(a, b), sum: 0, st: 0 };
      alike.set(k, e);
    }
    e.sum += q.sim;
    if (q.st) e.st++;
  });
  const gaps: Gap[] = Array.from(alike.values())
    .map((e) => {
      const pairs = G[e.a].n * G[e.b].n;
      const l = between.get(key(e.a, e.b));
      return { a: e.a, b: e.b, sim: e.sum / pairs, st: e.st, ties: l ? l.ties.length : 0, pairs, density: (l ? l.ties.length : 0) / pairs };
    })
    .filter((e) => e.st > 0)
    .sort((x, y) => (y.st / y.pairs) * (1 - y.density) - (x.st / x.pairs) * (1 - x.density) || x.a - y.a || x.b - y.b);
  const fresh = E.list.filter((t) => t.isNew).sort((x, y) => y.w - x.w);
  return { of, loose, G, links, between, bridge, bridges, gaps, fresh, deg, strength };
}

// ---------------------------------------------------------------------------
// Where things sit on the map of everyone
// ---------------------------------------------------------------------------

/** The radius of a group's disc: its area follows how many people it holds. */
export const discRadius = (n: number): number => 0.62 * Math.sqrt(n) + 0.55;

/**
 * Units are abstract: two neighbouring points of a group sit about 1 apart.
 * Groups are separate discs whose area follows their size; groups joined by
 * more papers sit closer. Inside a disc the most connected people are at
 * the centre, and people with connections to another group face that group.
 *
 * show: which people to place (a community filter leaves some out).
 * wide: the map's width over its height.
 */
export function mapLayout(E: TieSet, S: Pick<Groups, "G" | "of" | "between">, show: boolean[], wide: number): { pos: Array<[number, number] | null>; discs: Array<{ id: number; x: number; y: number; r: number; n: number }> } {
  const n = E.n;
  const ids = S.G.map((g) => g.id).filter((g) => S.G[g].members.some((i) => show[i]));
  const seen = new Map<number, number[]>(ids.map((g) => [g, S.G[g].members.filter((i) => show[i])]));
  const R = new Map<number, number>(ids.map((g) => [g, discRadius((seen.get(g) as number[]).length)]));
  const rad = (g: number) => R.get(g) as number;
  const link = (a: number, b: number) => {
    const l = S.between.get(key(a, b));
    return l ? l.w : 0;
  };
  const most = Math.max(1e-9, ...ids.flatMap((a) => ids.filter((b) => b > a).map((b) => link(a, b))));
  // Start on a circle, each group beside the one it is most joined to; then pull linked groups together.
  const order: number[] = [];
  const left = new Set<number>(ids);
  if (ids.length) {
    order.push(ids[0]);
    left.delete(ids[0]);
  }
  while (left.size) {
    const last = order[order.length - 1];
    const next = Array.from(left).sort((a, b) => link(last, b) - link(last, a) || a - b)[0];
    order.push(next);
    left.delete(next);
  }
  const C = new Map<number, [number, number]>();
  const at = (g: number) => C.get(g) as [number, number];
  const spread = 1.1 * Math.sqrt(ids.reduce((s, g) => s + rad(g) * rad(g), 0));
  order.forEach((g, k) => {
    const a = (2 * Math.PI * k) / order.length - Math.PI / 2;
    C.set(g, [Math.cos(a) * spread * (wide || 1), Math.sin(a) * spread]);
  });
  // TALL: discs keep a little more room above and below than beside each other, for the name written over each.
  const gap = 1.1;
  const TALL = 0.86;
  for (let it = 0; it < 500; it++) {
    const step = 0.06 * (1 - it / 500) + 0.01;
    for (const a of ids) {
      let fx = 0;
      let fy = 0;
      const pa = at(a);
      for (const b of ids) {
        if (a === b) continue;
        const pb = at(b);
        const dx = pb[0] - pa[0];
        const dy = pb[1] - pa[1];
        const d = Math.hypot(dx, dy) || 1e-6;
        const touch = rad(a) + rad(b) + gap;
        const s = link(a, b) / most;
        const want = touch * (1 + 0.9 * (1 - Math.sqrt(s)));
        let f = ((s > 0 ? 0.35 + s : 0.04) * (d - want)) / d; // a spring to the wanted distance: stiffer the more joins them
        const dv = Math.hypot(dx, dy * TALL);
        if (dv < touch) f -= (3 * (touch - dv)) / d; // discs never overlap
        fx += dx * f;
        fy += dy * f;
      }
      // a wide page lets the map spread sideways
      fx -= (pa[0] * 0.02) / (wide || 1);
      fy -= pa[1] * 0.02 * (wide || 1);
      pa[0] += fx * step;
      pa[1] += fy * step;
    }
  }
  const apart = (share: number) => {
    for (let it = 0; it < 40; it++)
      for (const a of ids)
        for (const b of ids) {
          if (a >= b) continue;
          const pa = at(a);
          const pb = at(b);
          const dx = pb[0] - pa[0];
          const dy = pb[1] - pa[1];
          const d = Math.hypot(dx, dy * TALL) || 1e-6;
          const touch = rad(a) + rad(b) + gap * share;
          if (d < touch) {
            const m = (touch - d) / 2 / d;
            pa[0] -= dx * m;
            pa[1] -= dy * m;
            pb[0] += dx * m;
            pb[1] += dy * m;
          }
        }
  };
  const shape = (): [number, number, number, number] => {
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    C.forEach((c, g) => {
      const r = rad(g);
      x0 = Math.min(x0, c[0] - r);
      x1 = Math.max(x1, c[0] + r);
      y0 = Math.min(y0, c[1] - r);
      y1 = Math.max(y1, c[1] + r);
    });
    return [x0, x1, y0, y1];
  };
  apart(0.8);
  // Squeeze toward the shape of the page, a little at a time, never letting discs overlap.
  for (let it = 0; it < 80 && ids.length > 1; it++) {
    const [x0, x1, y0, y1] = shape();
    const now = (x1 - x0) / Math.max(1e-6, y1 - y0);
    const goal = wide || 1;
    if (Math.abs(now / goal - 1) < 0.06) break;
    const k = now < goal ? 0.95 : 1 / 0.95;
    C.forEach((c) => {
      c[1] *= k;
      c[0] *= 1 / Math.sqrt(k);
    });
    apart(0.8);
  }
  {
    const [x0, x1, y0, y1] = shape();
    if (C.size)
      C.forEach((c) => {
        c[0] -= (x0 + x1) / 2;
        c[1] -= (y0 + y1) / 2;
      });
  }
  const pos: Array<[number, number] | null> = Array.from({ length: n }, () => null);
  type Pt = { x: number; y: number; hx: number; hy: number; pull: number };
  for (const g of ids) {
    const ms = seen.get(g) as number[];
    const c = at(g);
    const r = rad(g);
    const inside = new Map<number, number>(ms.map((i) => [i, 0]));
    const within = (i: number) => inside.get(i) as number;
    E.list.forEach((t) => {
      if (inside.has(t.a) && inside.has(t.b)) {
        inside.set(t.a, within(t.a) + t.w);
        inside.set(t.b, within(t.b) + t.w);
      }
    });
    const ranked = ms.slice().sort((x, y) => within(y) - within(x) || x - y);
    const pts = new Map<number, Pt>();
    const pt = (i: number) => pts.get(i) as Pt;
    // The direction each person leans: toward the groups their outside connections are in.
    const lean = (i: number): [number, number] => {
      let x = 0;
      let y = 0;
      E.adj[i].forEach((t) => {
        const o = E.other(t, i);
        const og = S.of[o];
        if (og !== g && C.has(og) && show[o]) {
          const q = at(og);
          const d = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1;
          x += ((q[0] - c[0]) / d) * t.w;
          y += ((q[1] - c[1]) / d) * t.w;
        }
      });
      return [x, y];
    };
    ranked.forEach((i, k) => {
      const rho = ms.length === 1 ? 0 : (r - 0.55) * Math.sqrt((k + 0.35) / ms.length);
      const l = lean(i);
      const pull = Math.hypot(l[0], l[1]);
      const a = pull > 1e-6 ? Math.atan2(l[1], l[0]) : k * 2.39996; // no outside connection: the golden angle fills the disc evenly
      pts.set(i, { x: Math.cos(a) * rho, y: Math.sin(a) * rho, hx: Math.cos(k * 2.39996) * rho, hy: Math.sin(k * 2.39996) * rho, pull: Math.min(1, pull / (within(i) + pull + 1e-9)) });
    });
    // Settle: keep apart, stay in the disc, and drift between "evenly spread" and "facing their outside connections".
    for (let it = 0; it < 120; it++) {
      for (const i of ms) {
        const p = pt(i);
        let fx = 0;
        let fy = 0;
        for (const j of ms) {
          if (i === j) continue;
          const q = pt(j);
          const dx = p.x - q.x;
          const dy = p.y - q.y;
          const d = Math.hypot(dx, dy) || 1e-3;
          if (d < 1) {
            fx += (dx / d) * (1 - d) * 0.5;
            fy += (dy / d) * (1 - d) * 0.5;
          }
        }
        // keep the ring it was given
        const rho = Math.hypot(p.hx, p.hy);
        const a = Math.atan2(p.y, p.x);
        const tx = Math.cos(a) * rho;
        const ty = Math.sin(a) * rho;
        fx += (tx - p.x) * 0.12 + (p.hx - p.x) * 0.02 * (1 - p.pull);
        fy += (ty - p.y) * 0.12 + (p.hy - p.y) * 0.02 * (1 - p.pull);
        p.x += fx;
        p.y += fy;
        const d = Math.hypot(p.x, p.y);
        const lim = r - 0.5;
        if (d > lim) {
          p.x *= lim / d;
          p.y *= lim / d;
        }
      }
    }
    ms.forEach((i) => {
      const p = pt(i);
      pos[i] = [c[0] + p.x, c[1] + p.y];
    });
  }
  // People in no group at all (no accepted paper to place them by) wait in a row under the map.
  const none: number[] = [];
  for (let i = 0; i < n; i++) if (show[i] && S.of[i] < 0) none.push(i);
  let lo = Infinity;
  let hi = -Infinity;
  let bottom = -Infinity;
  C.forEach((c, g) => {
    lo = Math.min(lo, c[0] - rad(g));
    hi = Math.max(hi, c[0] + rad(g));
    bottom = Math.max(bottom, c[1] + rad(g));
  });
  if (!C.size) {
    lo = 0;
    hi = 0;
    bottom = 0;
  }
  none.forEach((i, k) => {
    pos[i] = [(lo + hi) / 2 + (k - (none.length - 1) / 2) * 1.2, bottom + 1.4];
  });
  return { pos, discs: ids.map((g) => ({ id: g, x: at(g)[0], y: at(g)[1], r: rad(g), n: (seen.get(g) as number[]).length })) };
}

// ---------------------------------------------------------------------------
// One person's map: rings around them
// ---------------------------------------------------------------------------

/**
 * rows: the people on the map, in the order to walk round the circle
 * (sectors kept together), each on ring 0, 1 or 2. second: people shown
 * because a connection of theirs was opened up, each beyond their `parent`.
 *
 * Returns where each sits, the radius of each ring, the radius of the outer
 * orbit, each one's angle, and the outermost ring that has someone on it.
 */
export function egoLayout(rows: Array<{ k: number; ring: number; sector: number }>, second: Array<{ k: number; parent: number }>): { pos: Map<number, [number, number]>; rings: number[]; outer: number; angle: Map<number, number>; last: number } {
  const pos = new Map<number, [number, number]>();
  const n = rows.length;
  const ang = new Map<number, number>();
  const angle = (k: number) => ang.get(k) as number;
  // The three rings keep their places unless one is too crowded for its names: then it, and the rings outside it, move out.
  const count = [0, 0, 0];
  rows.forEach((r) => {
    count[r.ring]++;
  });
  const rings: number[] = [];
  RINGS.forEach((base, k) => {
    rings.push(Math.max(base, k ? rings[k - 1] + 0.9 : 0, (count[k] * ROOM) / (2 * Math.PI)));
  });
  // The map reaches only as far as the outermost ring that has someone on it.
  const last = rows.reduce((m, r) => Math.max(m, r.ring), 0);
  const outerR = rings[last] + 1;
  // Each person takes an equal share of the circle; a sector's people are neighbours, starting from the top.
  rows.forEach((r, k) => {
    ang.set(r.k, -Math.PI / 2 + (2 * Math.PI * (k + 0.5)) / Math.max(n, 1));
  });
  // On one ring two neighbours can still be too close for their names: let them slide along the ring.
  for (let it = 0; it < 80; it++) {
    for (const a of rows)
      for (const b of rows) {
        if (a.k >= b.k || a.ring !== b.ring) continue;
        let d = angle(b.k) - angle(a.k);
        d = Math.atan2(Math.sin(d), Math.cos(d));
        const min = Math.min(ROOM / rings[a.ring], (2 * Math.PI) / Math.max(1, count[a.ring]));
        if (Math.abs(d) < min) {
          const push = ((min - Math.abs(d)) / 2) * (d >= 0 ? 1 : -1);
          ang.set(a.k, angle(a.k) - push * 0.5);
          ang.set(b.k, angle(b.k) + push * 0.5);
        }
      }
  }
  rows.forEach((r) => {
    const a = angle(r.k);
    const rad = rings[r.ring];
    pos.set(r.k, [Math.cos(a) * rad, Math.sin(a) * rad]);
  });
  // Opened-up people fan out beyond their own connection, on the outer orbit.
  const by = new Map<number, number[]>();
  second.forEach((s) => {
    const kids = by.get(s.parent);
    if (kids) kids.push(s.k);
    else by.set(s.parent, [s.k]);
  });
  const outer: Array<{ k: number; a: number }> = [];
  const gap = Math.min(0.24, (ROOM / outerR) * 1.15);
  by.forEach((kids, parent) => {
    const a0 = ang.get(parent) || 0;
    kids.forEach((k, q) => outer.push({ k, a: a0 + (q - (kids.length - 1) / 2) * gap }));
  });
  for (let it = 0; it < 80; it++)
    for (const a of outer)
      for (const b of outer) {
        if (a.k >= b.k) continue;
        let d = b.a - a.a;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        if (Math.abs(d) < gap * 0.85) {
          const push = ((gap * 0.85 - Math.abs(d)) / 2) * (d >= 0 ? 1 : -1);
          a.a -= push * 0.5;
          b.a += push * 0.5;
        }
      }
  outer.forEach((o) => {
    ang.set(o.k, o.a);
    pos.set(o.k, [Math.cos(o.a) * outerR, Math.sin(o.a) * outerR]);
  });
  return { pos, rings, outer: outerR, angle: ang, last };
}

// ---------------------------------------------------------------------------
// Which lines the map of everyone draws
// ---------------------------------------------------------------------------

/** Each person's heaviest `k` connections, taken together: the lines drawn at detail level `k`. `keep` leaves people out. */
export function backbone(E: TieSet, k: number, keep?: (i: number) => boolean): Set<Tie> {
  const out = new Set<Tie>();
  E.adj.forEach((a, i) => {
    if (keep && !keep(i)) return;
    let c = 0;
    for (const t of a) {
      if (keep && !keep(E.other(t, i))) continue;
      out.add(t);
      if (++c >= k) break;
    }
  });
  return out;
}

/** The smallest `k` at which everyone with a connection hangs together in one piece (never more than 3). */
export function wholeAt(E: TieSet): number {
  for (let k = 1; k <= 3; k++) {
    const par = Array.from({ length: E.n }, (_, i) => i);
    const find = (x: number) => {
      while (par[x] !== x) {
        par[x] = par[par[x]];
        x = par[x];
      }
      return x;
    };
    backbone(E, k).forEach((t) => {
      par[find(t.a)] = find(t.b);
    });
    const parts = new Set<number>();
    for (let i = 0; i < E.n; i++) if (E.adj[i].length) parts.add(find(i));
    if (parts.size <= 1) return k;
  }
  return 3;
}
