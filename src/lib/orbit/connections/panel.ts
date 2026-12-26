/**
 * Connections: what is said beside and around a map.
 *
 * Atlas builds these as pieces of its page. Here they are plain data, so a
 * screen can draw them without knowing a single rule: every sentence is
 * already worded, every count already made, and every control carries the
 * change of state it makes (`patch`). They are built from the same view as
 * the map (`view.ts`), so the words and the picture cannot disagree.
 *
 * The rules are Atlas's own:
 *   - a weight is never worded or handed over: the lists are only ordered;
 *   - every count is recounted from the people and connections shown;
 *   - connections (a paper, an NIH project both lead, a trial) and
 *     shared-subject pairs are kept apart, in what is said and in what is drawn;
 *   - nothing ranks people or advises anyone.
 *
 * One thing is not here. The browser holds no paper titles, so the lists of
 * a pair's papers are asked for when a pair is opened: a "slot" block marks
 * where each goes, and `pairWords` (`words.ts`) has Atlas's wording for them.
 *
 * Pure: no React, no page, no markup.
 */
import type { Rgb } from "@/lib/orbit/atlas/geometry";
import type { MapScope, Net, Pointed, Tie } from "@/lib/orbit/connections/model";
import { key, RECENT } from "@/lib/orbit/connections/netcalc";
import {
  bridgesIn,
  coOf,
  drawnGroup,
  EGO_STEP,
  egoSay,
  egoView,
  focusOf,
  gapsIn,
  groupsIn,
  groupTone,
  indexOfId,
  linksIn,
  mainLinkTo,
  matchesIn,
  mostWord,
  namedPairs,
  pairOpen,
  pairsIn,
  pairsSay,
  personTones,
  seenIn,
  tieOf,
  viaOf,
  webSay,
  webView,
  type MapState,
  type Mode,
  type PairLists,
  type Patch,
  type WebView,
} from "@/lib/orbit/connections/view";
import { accN, awardBy, awardRole, cap, fmt, listOf, matches, nn, pairWords, papersN, sharedNames, spanOf, tieLine, tieShort, TONES, toneOf } from "@/lib/orbit/connections/words";

// ---------------------------------------------------------------------------
// The shapes
// ---------------------------------------------------------------------------

/** A row of a list: a person, a pair or a group, with what the record says of it. Pressing it applies `patch`. */
export type PanelRow = {
  key: string;
  /** Colour dots before the name: a group's, a person's, or two. */
  dots: Rgb[];
  name: string;
  why: string;
  /** Shared subjects, not a connection: the row wears the same broken rule as the map's dotted lines. */
  dashed: boolean;
  patch: Patch;
  /** What lights up on the map while the row is pointed at or has the keyboard. */
  point: Pointed | null;
};

export type PanelButton = {
  kind: "button";
  key: string;
  label: string;
  patch: Patch;
  /** A switch that is on. */
  pressed?: boolean;
  /** Quieter words after the label: what joins the two, or "×". */
  aside?: string;
  /** Drawn as a text link, not a boxed button. */
  quiet?: boolean;
  /** A colour dot before the label: the group the button opens. */
  dots?: Rgb[];
  point?: Pointed | null;
};

/**
 * A way to another page in Orbit. `to`: the person's own Connections map, or
 * their profile. `href` is the person's entry in `MapScope.hrefs` either
 * way (the address of their Connections map), so a link is only ever made
 * where the viewer may open the page.
 */
export type PanelLink = { kind: "link"; key: string; label: string; href: string; to: "connections" | "profile" };

export type PanelChip = { key: string; label: string; count: number | null; on: boolean; patch: Patch; tone: Rgb | null };

export type PanelOption = { key: string; label: string; count: number | null; on: boolean; patch: Patch };

export type PanelTab = { key: string; label: string; count: number; on: boolean; disabled: boolean; patch: Patch };

/** One award or trial: the quiet line over it, its title, and a line under it. */
export type PanelRecord = { key: string; by: string; text: string; href: string | null; note: string | null };

/** The years two people published together, one bar a year from the first to the results year. `read`: the same for a screen reader. */
export type PanelYears = { first: number; end: number; most: number; cells: Array<[year: number, papers: number]>; read: string };

export type PanelBlock =
  | { type: "back"; key: string; label: string; patch: Patch }
  | { type: "heading"; key: string; level: 2 | 3; parts: Array<{ text: string; dots: Rgb[]; quiet?: boolean }> }
  | { type: "text"; key: string; voice: "sub" | "small"; text: string; /** Read out when it changes. */ status?: boolean }
  | { type: "pills"; key: string; items: string[] }
  | { type: "years"; key: string; years: PanelYears }
  | { type: "rows"; key: string; rows: PanelRow[] }
  | { type: "buttons"; key: string; items: Array<PanelButton | PanelLink> }
  | { type: "facts"; key: string; items: Array<{ label: string; value: string }> }
  | { type: "tabs"; key: string; label: string; tabs: PanelTab[] }
  | { type: "switch"; key: string; label: string; options: PanelOption[] }
  | { type: "chip"; key: string; chip: PanelChip }
  | { type: "records"; key: string; items: PanelRecord[] }
  | { type: "search"; key: string; field: "wq" | "pq"; label: string; placeholder: string; value: string; /** What the text found, under the field. */ results: PanelBlock[] }
  | { type: "fold"; key: string; title: string; aside: string | null; blocks: PanelBlock[] }
  /** Where a list of the open pair's papers goes once the screen has fetched it. */
  | { type: "slot"; key: string; slot: "papers" | "group" | "subjects" | "only" };

/** Blocks that belong together, top to bottom. */
export type PanelSection = { key: string; blocks: PanelBlock[] };

/** The controls above the map of everyone. */
export type PanelTools = {
  /** "Communities": All, then one chip a community. Empty where there are fewer than two. */
  communities: PanelChip[];
  /** The label of that row of chips. */
  communitiesLabel: string;
  /** Each only when it applies. */
  outside: PanelChip | null;
  compare: PanelChip | null;
  between: PanelChip | null;
  /** What a line means. */
  lines: { label: string; options: PanelOption[] };
  /** How many lines are drawn. A step with no patch cannot be taken. */
  detail: { label: string; status: string; fewer: { label: string; patch: Patch | null }; more: { label: string; patch: Patch | null } };
};

export type PanelKeyItem = { key: string; tone: Rgb; label: string; count: number; point: Pointed | null };

/** The map, and what is written round it. */
export type PanelMap = {
  /** The line above the map while nothing is pointed at. */
  readout: string;
  /** What a screen reader hears in place of the picture. */
  alt: string;
  caption: string;
  /** A person's own map: the collaboration groups of the people on it. */
  key: PanelKeyItem[];
  keyLabel: string;
};

/**
 * The pair whose evidence is open. The screen fetches their papers with the
 * two ids and puts each list in its slot, in Atlas's words (`pairWords`).
 */
export type PanelPair = {
  /** Places in `people`: `a` is the person the pair is seen from. */
  a: number;
  b: number;
  /** `short`: the last name, or the full name where the two share one. */
  first: { id: string; name: string; short: string; href: string | null };
  second: { id: string; name: string; short: string; href: string | null };
  /** Accepted papers together. */
  co: number;
  /** Where, among the tags, a "through a group" tag goes once the count is known (`pairWords.groupTag`). */
  groupTagAt: number;
  /**
   * Which sentence to add to the "pair-why" text once the subjects found in both people's papers are known:
   * "both", `pairWords.bothPublish`; "touch", `pairWords.touch`; null, none.
   */
  whyMore: "both" | "touch" | null;
  /**
   * Whether Atlas lists the two under shared subjects. True: the tags and the sentence under the names already
   * say so. Null: the map does not hold it, which is so for a pair with no paper together that an NIH project or
   * a trial joins. Whoever reads their papers may then say it (`pairWords.listedTag` at `groupTagAt`, and
   * `pairWords.listed` in place of the "pair-why" text) or, when they are not listed, add `pairWords.touch`.
   */
  listed: boolean | null;
};

export type Panel = {
  mode: Mode;
  /** The map of everyone: the page's heading and the line under it. */
  head: { title: string; also: string } | null;
  /** The map of everyone: the controls above the map. */
  tools: PanelTools | null;
  /** Null where there is nothing to draw: the words say so, and there is no empty map. */
  map: PanelMap | null;
  /** Beside the map, top to bottom. */
  sections: PanelSection[];
  pair: PanelPair | null;
};

// ---------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------

const text = (k: string, voice: "sub" | "small", words: string, status?: boolean): PanelBlock => (status ? { type: "text", key: k, voice, text: words, status: true } : { type: "text", key: k, voice, text: words });

const heading = (k: string, level: 2 | 3, words: string, dots: Rgb[] = []): PanelBlock => ({ type: "heading", key: k, level, parts: [{ text: words, dots }] });

const gdots = (V: WebView, g: number): Rgb[] => {
  const t = groupTone(V, g);
  return t ? [t] : [];
};

const commName = (scope: MapScope, id: string): string => scope.communities.find((c) => c.id === id)?.name ?? "";

function personRow(net: Net, scope: MapScope, V: WebView, i: number, why: string, patch: Patch, k: string): PanelRow {
  return { key: k, dots: personTones(scope, V, i), name: net.people[i].name, why, dashed: false, patch, point: { kind: "node", k: i } };
}

function pairRow(net: Net, t: { a: number; b: number }, why: string, k: string, dashed = false): PanelRow {
  const D = net.people;
  return { key: k, dots: [], name: `${D[t.a].name} and ${D[t.b].name}`, why, dashed, patch: { pid: D[t.a].id, np: D[t.b].id }, point: { kind: "pair", a: t.a, b: t.b } };
}

const shownRows = (st: MapState): number => st.wn || 8;

function moreButton(st: MapState, total: number): PanelBlock[] {
  const wn = shownRows(st);
  return total > wn ? [{ type: "buttons", key: "pairs-more", items: [{ kind: "button", key: "pairs-more", label: `Show ${Math.min(20, total - wn)} more of ${fmt(total)}`, patch: { wn: wn + 20 } }] }] : [];
}

/** People taken off a map, each with a way back. */
function hiddenSection(net: Net, ids: readonly string[], field: "wh" | "eh"): PanelSection[] {
  const list = ids.filter((id) => net.people.some((p) => p.id === id));
  if (!list.length) return [];
  const set = (v: string[] | null): Patch => (field === "wh" ? { wh: v } : { eh: v });
  const items: PanelButton[] = list.map((id) => ({ kind: "button", key: `unhide-${id}`, label: net.people[indexOfId(net, id)].name, aside: "×", patch: set(list.length > 1 ? list.filter((x) => x !== id) : null) }));
  if (list.length > 1) items.push({ kind: "button", key: "unhide-all", label: "Show all again", quiet: true, patch: set(null) });
  return [{ key: "hidden", blocks: [text("hidden-say", "small", `${nn(list.length, "person is", "people are")} hidden from the map. Select a name to show it again.`), { type: "buttons", key: "hidden-names", items }] }];
}

/** How the maps decide what to draw first, in words. */
function howSection(net: Net, k: string): PanelSection {
  const E = net.E;
  const paragraphs = [
    "Atlas reads the accepted papers, NIH award records and accepted clinical trials of the investigators it holds. Two people are connected when an accepted paper names both as authors, when both are principal investigators of the same NIH project in the same year, or when an accepted trial names both. A paper that lists one or both only as members of a study group is shown apart, when you open the pair, and is not counted. Being named on the same centre, training or resource grant is listed when you open a pair and does not make a connection.",
    `There are too many connections to draw at once, so the maps draw the ones that weigh most first. A connection weighs more the more papers there are, the more recent they are, the fewer authors share them, and when one or both of the two led them as first or last author. The yardsticks come from the papers themselves: among the joint papers in Atlas the typical one is ${E.half} years old and has ${E.typical} authors, and such a paper counts half as much as a new one written by the two alone. A shared NIH project or trial counts like a paper the two led together. The weight only puts connections in order. It is never shown as a number, and every line can be opened to see the papers behind it.`,
    "Groups are worked out from the connections alone: a group is a set of people who publish with each other more than with everyone else. Each is named after the subjects many of its people publish on and few others do. Someone with no connection in Atlas sits beside the group whose subjects are closest to theirs, as an open point. Groups are not communities: a community is a list a person is on.",
    "Atlas lists a pair under shared subjects when both publish regularly on two or more of the same subjects and no accepted paper names both, through a study group or otherwise.",
    "This is what the published record shows. It does not say whether two people know each other or should work together: that judgement belongs elsewhere.",
  ];
  return { key: k, blocks: [{ type: "fold", key: k, title: "How this map is made", aside: null, blocks: paragraphs.map((p, n) => text(`${k}-${n}`, "small", p)) }] };
}

// ---------------------------------------------------------------------------
// The map of everyone
// ---------------------------------------------------------------------------

/** The controls above the map: which communities, and what the lines mean. */
function webTools(net: Net, scope: MapScope, st: MapState, V: WebView): PanelTools {
  const all = scope.communities;
  const many = all.length > 1;
  const since = net.E.now - RECENT + 1;
  const off: Patch = { np: null, ws: null, wg: null, wn: 8 };
  // "All" is everyone Atlas holds; for someone who serves a list of communities it is those together, and the people outside them stay on offer.
  const keepOut = (full: boolean): 0 | 1 => (full && !scope.ownOnly ? 0 : st.wx ? 1 : 0);
  const pickOne = (id: string): Patch => {
    const now = V.all ? [] : V.cs || [];
    const next = now.indexOf(id) >= 0 ? now.filter((x) => x !== id) : now.concat([id]);
    const full = !next.length || next.length === all.length;
    return { ...off, wc: full ? null : next, wx: keepOut(full) };
  };
  const everyone = scope.ownOnly ? net.people.filter((_, i) => all.some((c) => c.members[i])).length : net.people.length;
  const communities: PanelChip[] = !many
    ? []
    : [{ key: "net-c-all", label: "All", count: everyone, on: V.all, patch: { ...off, wc: null, wx: keepOut(true) }, tone: null } as PanelChip].concat(
        all.map((c, i) => ({ key: `net-c-${c.id}`, label: c.name, count: c.members.filter(Boolean).length, on: !V.all && !!V.cs && V.cs.indexOf(c.id) >= 0, patch: pickOne(c.id), tone: V.compare ? toneOf(i) : null })),
      );
  const outside: PanelChip | null = V.cs && (V.nOut || st.wx) ? { key: "net-out", label: "Closest collaborators outside", count: V.nOut, on: !!st.wx, patch: { ...off, wx: st.wx ? 0 : 1 }, tone: null } : null;
  const compare: PanelChip | null = V.scope.length > 1 ? { key: "net-compare", label: "Colour by community", count: null, on: V.compare, patch: { wk: st.wk ? 0 : 1, wt: 0 }, tone: null } : null;
  const between: PanelChip | null = V.compare ? { key: "net-between", label: "Only between communities", count: null, on: V.between, patch: { ...off, wt: st.wt ? 0 : 1 }, tone: null } : null;
  const shut: Patch = { np: null, wn: 8 };
  const lines = {
    label: "Lines",
    options: [
      { key: "net-v0", label: "Worked together", count: null, on: V.lens === 0, patch: { ...shut, wv: 0 } as Patch },
      { key: "net-v1", label: `New since ${since}`, count: null, on: V.lens === 1, patch: { ...shut, wv: 1 } as Patch },
      { key: "net-v2", label: "Shared subjects, no joint paper", count: null, on: V.lens === 2, patch: { ...shut, wv: 2 } as Patch },
    ],
  };
  const all1 = V.drawn.size >= V.among.length;
  const status = !V.among.length ? "No lines to draw" : all1 ? `Every line · ${fmt(V.among.length)}` : `Each person’s ${V.k} closest · ${fmt(V.drawn.size)} of ${fmt(V.among.length)} lines`;
  const step = (to: number): Patch => ({ wd: Math.max(0, Math.min(3, to)) as 0 | 1 | 2 | 3 });
  const detail = {
    label: "How many lines are drawn",
    status,
    fewer: { label: "Draw fewer lines", patch: V.level === 0 ? null : step(V.level - 1) },
    more: { label: "Draw more lines", patch: V.level === 3 || all1 ? null : step(V.level + 1) },
  };
  return { communities, communitiesLabel: "Communities", outside, compare, between, lines, detail };
}

/** Every pair among the people chosen, as lists that never overlap: the complete record behind the map. */
function pairLists(net: Net, st: MapState, C: PairLists, prefix: string): { total: number; blocks: PanelBlock[] } {
  // st.wl: 0 papers together, 1 shared subjects with no joint paper, 2 an NIH project or a trial and no joint paper.
  // A list with nothing in it cannot be opened: the first one that has pairs is shown in its place.
  const now = net.E.now;
  const wn = shownRows(st);
  const kinds = ([
    [0, "Papers together", C.co],
    [2, "NIH project or trial, no joint paper", C.other],
    [1, "Shared subjects, no joint paper", C.top],
  ] as Array<[0 | 1 | 2, string, PairLists["co"]]>).filter((x) => x[0] !== 2 || C.other.length);
  const asked = kinds.find((x) => x[0] === (st.wl === 2 ? 2 : st.wl === 1 ? 1 : 0));
  const full = kinds.find((x) => x[2].length);
  const shown = asked && asked[2].length ? asked : full || kinds[0];
  const wl = shown[0];
  const src = shown[2];
  const total = C.co.length + C.other.length + C.top.length;
  const tabs: PanelTab[] = kinds.map((x) => ({ key: `wl-${x[0]}`, label: x[1], count: x[2].length, on: wl === x[0], disabled: !x[2].length, patch: { wl: x[0], wn: 8, np: null } }));
  const why = (t: Tie) => (wl === 1 ? `Both publish on ${listOf(sharedNames(t).slice(0, 3))}` : wl === 2 ? tieLine(now, t, 3) : `${accN(t.co)} together`);
  const rows = src.slice(0, wn).map((o) => pairRow(net, o, why(o.t), `${prefix}-${o.a}-${o.b}`, wl === 1));
  const blocks: PanelBlock[] = [{ type: "tabs", key: `${prefix}-tabs`, label: "Which pairs to list", tabs }];
  if (rows.length) blocks.push({ type: "rows", key: `${prefix}-rows`, rows });
  blocks.push(...moreButton(st, src.length));
  if (rows.length)
    blocks.push(
      text(
        `${prefix}-order`,
        "small",
        `${wl === 1 ? "Listed by number of shared subjects." : wl === 2 ? "No accepted paper names both; an NIH project both lead, or an accepted trial that names both, joins them." : "Listed by number of papers together."} Select a pair for the evidence.`,
      ),
    );
  return { total, blocks };
}

/** What the panel says before anything is chosen: the groups, who links them, what is new, and where subjects are shared. */
function webOverview(net: Net, scope: MapScope, st: MapState, V: WebView): PanelSection[] {
  const D = net.people;
  const S = net.S;
  const E = net.E;
  const GS = groupsIn(V);
  const big = GS.filter((x) => x.seen.length >= 3);
  const since = E.now - RECENT + 1;
  const out: PanelSection[] = [];
  // nothing joins the people shown: say so, and what was looked for, instead of leaving the space empty
  if (!V.among.length && V.nShown > 1)
    out.push({
      key: "net-none",
      blocks: [
        text(
          "net-none",
          "sub",
          V.lens === 2
            ? "No two of the people shown share enough subjects to be listed, under the rule explained below."
            : V.lens === 1
              ? `No two of the people shown began publishing together since ${since}.`
              : "No two of the people shown are connected: no accepted paper, NIH project or clinical trial names two of them.",
        ),
      ],
    });
  if (big.length) {
    const hubs = (x: (typeof GS)[number]) =>
      x.seen
        .filter((i) => V.deg[i])
        .slice(0, 3)
        .map((i) => D[i].short);
    const apart = GS.filter((x) => x.seen.length < 3).reduce((s, x) => s + x.seen.length, 0) + D.filter((_, i) => V.show[i] && S.of[i] < 0).length;
    out.push({
      key: "groups",
      blocks: [
        heading("groups-h", 2, nn(big.length, "collaboration group", "collaboration groups")),
        text("groups-say", "small", `People who publish with each other more than with everyone else, named after the subjects that set them apart.${apart ? ` ${nn(apart, "person sits", "people sit")} apart from these.` : ""}`),
        {
          type: "rows",
          key: "groups-rows",
          rows: big.map((x) => {
            const h = hubs(x);
            return { key: `net-g-${x.g.id}`, dots: gdots(V, x.g.id), name: net.title(x.g.id, 2), why: nn(x.seen.length, "investigator", "investigators") + (h.length ? ` · ${mostWord(V)}: ${h.join(", ")}` : ""), dashed: false, patch: { wg: [x.g.id], ws: null, np: null, wn: 8 }, point: { kind: "disc", id: x.g.id } };
          }),
        },
      ],
    });
  }
  // the communities side by side: how many pairs sit inside each, and how many join people who share none
  const comms = V.scope.map((id) => scope.communities.find((c) => c.id === id)).filter((c): c is MapScope["communities"][number] => !!c);
  if (comms.length > 1) {
    const inside = (id: string) => V.among.filter((t) => V.inComm(t.a, id) && V.inComm(t.b, id)).length;
    const across = V.among.filter((t) => !comms.some((c) => V.inComm(t.a, c.id) && V.inComm(t.b, c.id))).length;
    const multi = D.filter((_, i) => V.member[i] && comms.filter((c) => V.inComm(i, c.id)).length > 1).length;
    const kind = V.lens === 2 ? ["pair shares subjects", "pairs share subjects"] : V.lens === 1 ? ["new collaboration", "new collaborations"] : ["connected pair", "connected pairs"];
    const blocks: PanelBlock[] = [
      heading("comms-h", 2, "Across communities"),
      {
        type: "facts",
        key: "comms-facts",
        items: comms
          .map((c) => ({ label: c.name, value: `${nn(D.filter((_, i) => V.member[i] && V.inComm(i, c.id)).length, "investigator", "investigators")} · ${nn(inside(c.id), kind[0], kind[1])} inside` }))
          .concat([{ label: "Between them", value: `${nn(across, "pair joins", "pairs join")} people who share no community${multi ? ` · ${nn(multi, "investigator belongs", "investigators belong")} to more than one` : ""}` }]),
      },
    ];
    if (across && !V.between) blocks.push({ type: "buttons", key: "net-cross", items: [{ kind: "button", key: "net-cross", label: "Show only these on the map", quiet: true, patch: { wk: 1, wt: 1, ws: null, wg: null, np: null, wn: 8 } }] });
    out.push({ key: "comms", blocks });
  }
  const B = bridgesIn(V);
  const bridges = V.lens === 0 && !V.between ? B.bridges.filter((i) => V.member[i] && B.bridge[i].lead.length >= 2).slice(0, 5) : [];
  if (bridges.length)
    out.push({
      key: "bridges",
      blocks: [
        heading("bridges-h", 2, "Who links the groups"),
        text("bridges-say", "small", `For each pair of groups, Atlas finds who carries most of what joins them. These people do so for two or more pairs${V.compare ? "" : ", and are ringed on the map"}.`),
        { type: "rows", key: "bridges-rows", rows: bridges.map((i) => personRow(net, scope, V, i, `In ${net.title(S.of[i], 1)} · ${mainLinkTo(B.bridge[i])}`, { ws: D[i].id, np: null, wn: 8 }, `net-b-${D[i].id}`)) },
      ],
    });
  const fresh = V.lens !== 2 ? V.among.filter((t) => t.isNew) : [];
  if (fresh.length) {
    const blocks: PanelBlock[] = [
      heading("new-h", 2, "New collaborations"),
      text("new-say", "small", `${nn(fresh.length, "pair", "pairs")} published together for the first time since ${since}.`),
      { type: "rows", key: "new-rows", rows: fresh.slice(0, 4).map((t) => pairRow(net, t, tieLine(E.now, t, 3), `newp-${t.a}-${t.b}`)) },
    ];
    if (V.lens !== 1) blocks.push({ type: "buttons", key: "net-new", items: [{ kind: "button", key: "net-new", label: "Show only these on the map", quiet: true, patch: { wv: 1, ws: null, wg: null, np: null, wn: 8 } }] });
    out.push({ key: "new", blocks });
  }
  const gaps = V.lens === 1 ? [] : gapsIn(V).slice(0, 3);
  if (gaps.length)
    out.push({
      key: "gaps",
      blocks: [
        heading("gaps-h", 2, "Shared subjects, few papers together"),
        text("gaps-say", "small", "Pairs of groups whose people publish on the same subjects more often than they work together."),
        {
          type: "rows",
          key: "gaps-rows",
          rows: gaps.map((g) => ({
            key: `net-gap-${g.a}-${g.b}`,
            dots: gdots(V, g.a).concat(gdots(V, g.b)),
            name: `${net.title(g.a, 1)} and ${net.title(g.b, 1)}`,
            why: `${nn(g.st, "pair shares subjects and has no joint paper", "pairs share subjects and have no joint paper")} · ${nn(g.ties, "connected pair", "connected pairs")}`,
            dashed: true,
            patch: { wg: [g.a, g.b], wv: 2, ws: null, np: null, wn: 8 },
            point: null,
          })),
        },
      ],
    });
  const lists = pairLists(net, st, pairsIn(net, scope, V), "allp");
  if (lists.total) out.push({ key: "net-all", blocks: [{ type: "fold", key: "net-all", title: "Every pair", aside: fmt(lists.total), blocks: lists.blocks }] });
  return out;
}

/** One group, or two groups and what joins them. */
function webGroup(net: Net, scope: MapScope, st: MapState, V: WebView, focus: number[]): PanelSection[] {
  const D = net.people;
  const S = net.S;
  const E = net.E;
  const all = scope.communities;
  const since = E.now - RECENT + 1;
  const back: PanelSection = { key: "back", blocks: [{ type: "back", key: "net-back", label: "All groups", patch: { wg: null, ws: null, wn: 8 } }] };
  const wn = shownRows(st);
  if (focus.length === 2) {
    const [a, b] = focus;
    const cross = V.among.filter((t) => (S.of[t.a] === a && S.of[t.b] === b) || (S.of[t.a] === b && S.of[t.b] === a));
    const papers = cross.reduce((s, t) => s + t.co, 0);
    const carry = new Map<number, number>();
    cross.forEach((t) => {
      carry.set(t.a, (carry.get(t.a) || 0) + t.w);
      carry.set(t.b, (carry.get(t.b) || 0) + t.w);
    });
    const lead = Array.from(carry.entries())
      .sort((x, y) => y[1] - x[1] || x[0] - y[0])
      .slice(0, 3)
      .map((x) => D[x[0]].short);
    const what =
      V.lens === 2
        ? cross.length
          ? `${nn(cross.length, "pair across these two groups shares", "pairs across these two groups share")} subjects and ${cross.length === 1 ? "has" : "have"} no joint paper.`
          : "No pair across these two groups shares enough subjects to be listed."
        : V.lens === 1
          ? cross.length
            ? `${nn(cross.length, "pair has", "pairs have")} begun publishing together since ${since} across these two groups, ${papersN(papers)} in all.`
            : `No pair across these two groups has begun publishing together since ${since}.`
          : cross.length
            ? `${nn(cross.length, "pair is", "pairs are")} connected across these two groups${papers ? `, with ${papersN(papers)} in all` : ""}.${lead.length > 1 ? ` ${listOf(lead)} carry most of it.` : ""}`
            : "Nobody shown in one group is connected to anybody shown in the other.";
    const rows = cross.slice(0, wn).map((t) => pairRow(net, t, tieLine(E.now, t, 3), `pair-${t.a}-${t.b}`, V.lens === 2));
    const head: PanelBlock[] = [
      {
        type: "heading",
        key: "two-h",
        level: 2,
        parts: [
          { text: net.title(a, 2), dots: gdots(V, a) },
          { text: " and ", dots: [], quiet: true },
          { text: net.title(b, 2), dots: gdots(V, b) },
        ],
      },
      text("two-say", "sub", what),
    ];
    const out: PanelSection[] = [back, { key: "two", blocks: head }];
    if (rows.length) out.push({ key: "two-pairs", blocks: [{ type: "rows", key: "two-rows", rows }, ...moreButton(st, cross.length)] });
    out.push({
      key: "two-only",
      blocks: [
        {
          type: "buttons",
          key: "two-only",
          items: [
            { kind: "button", key: "net-ga", label: `Only ${net.title(a, 1)}`, patch: { wg: [a], ws: null, wn: 8 } },
            { kind: "button", key: "net-gb", label: `Only ${net.title(b, 1)}`, patch: { wg: [b], ws: null, wn: 8 } },
          ],
        },
      ],
    });
    return out;
  }
  const g = focus[0];
  const G = S.G[g];
  const seen = seenIn(V, g);
  const inside = V.among.filter((t) => S.of[t.a] === g && S.of[t.b] === g);
  const here = (i: number) => inside.filter((t) => t.a === i || t.b === i).length;
  const outOf = (i: number) => V.among.filter((t) => (t.a === i || t.b === i) && S.of[t.a] !== S.of[t.b]).length;
  const mix = all.length > 1 ? all.map((c) => [c.name, seen.filter((i) => V.inComm(i, c.id)).length] as const).filter((x) => x[1]) : [];
  const word = V.lens === 2 ? "Shares subjects with " : V.lens === 1 ? "New collaborations with " : "Connected to ";
  const people = seen
    .slice(0, wn)
    .map((i) =>
      personRow(
        net,
        scope,
        V,
        i,
        !V.deg[i] ? (S.loose[i] ? "No paper with anyone here yet · placed by subject" : "No connection of this kind among the people shown") : `${word}${here(i)} in this group and ${outOf(i)} outside it`,
        { ws: D[i].id, np: null, wn: 8 },
        `net-p-${D[i].id}`,
      ),
    );
  const links = linksIn(V)
    .filter((l) => l.a === g || l.b === g)
    .slice(0, 5)
    .map((l): PanelRow => {
      const o = l.a === g ? l.b : l.a;
      return { key: `net-l-${o}`, dots: gdots(V, o), name: net.title(o, 2), why: nn(l.n, "pair", "pairs") + (V.lens === 2 ? " sharing subjects" : ` · ${papersN(l.papers)}`), dashed: false, patch: { wg: [g, o], ws: null, np: null, wn: 8 }, point: { kind: "disc", id: o } };
    });
  const say = ((G.subjects.length ? `Many of them publish on ${listOf(G.subjects.slice(0, 4))}.` : "") + (mix.length ? ` ${mix.map((x) => `${x[1]} in ${x[0]}`).join(", ")}.` : "")).trim();
  const groupHead: PanelBlock[] = [heading("group-h", 2, net.title(g, 2), gdots(V, g)), { type: "pills", key: "group-pills", items: [nn(seen.length, "investigator", "investigators"), pairsSay(V, inside.length)] }];
  if (say) groupHead.push(text("group-say", "sub", say));
  const out: PanelSection[] = [
    back,
    { key: "group", blocks: groupHead },
    { key: "group-people", blocks: [heading("group-people-h", 3, `${cap(mostWord(V))} in this group`), { type: "rows", key: "group-people-rows", rows: people }, ...moreButton(st, seen.length)] },
  ];
  if (links.length)
    out.push({
      key: "group-links",
      blocks: [heading("group-links-h", 3, V.lens === 2 ? "Other groups with shared subjects" : V.lens === 1 ? "Other groups they have begun publishing with" : "Other groups they work with"), { type: "rows", key: "group-links-rows", rows: links }],
    });
  return out;
}

/** One person chosen on the map of everyone. */
function webPerson(net: Net, scope: MapScope, st: MapState, V: WebView, k: number, focus: number[]): PanelSection[] {
  const D = net.people;
  const S = net.S;
  const E = net.E;
  const p = D[k];
  const src = V.src;
  const g = S.of[k];
  const all = scope.communities;
  const mine = V.among.filter((t) => t.a === k || t.b === k);
  const inG = mine.filter((t) => S.of[src.other(t, k)] === g).length;
  const reach = new Set(mine.map((t) => S.of[src.other(t, k)]).filter((x) => x !== g && x >= 0)).size;
  const cm =
    all.length > 1
      ? all
          .filter((c) => c.members[k])
          .map((c) => c.name)
          .join(" · ")
      : "";
  const named = g >= 0 && S.G[g].subjects.length > 0;
  const what =
    V.lens === 2
      ? mine.length
        ? `Shares subjects with ${nn(mine.length, "person", "people")} shown here and has no paper with them.`
        : `No one shown here shares enough subjects with ${p.last}, under the rule used.`
      : mine.length
        ? `${V.lens === 1 ? `${nn(mine.length, "collaboration", "collaborations")} began since ${E.now - RECENT + 1}` : `Connected to ${mine.length} of the other ${V.nShown - 1} people shown`}${named ? `: ${inG} in this group${reach ? ` and ${mine.length - inG} in ${nn(reach, "other group", "other groups")}` : ""}` : ""}.`
        : S.loose[k]
          ? `${p.last} has no accepted paper with anyone else in Atlas, and sits beside the group whose subjects are closest.`
          : "No connection of this kind among the people shown.";
  const lead = V.lens === 0 && !V.compare ? bridgesIn(V).bridge[k].lead : [];
  const bridge = lead.length >= 2 ? ` The main link between this group and ${listOf(lead.slice(0, 3).map((l) => net.title(l.with, 1)).concat(lead.length > 3 ? [`${lead.length - 3} more`] : []))}.` : "";
  const rows = mine.slice(0, shownRows(st)).map((t): PanelRow => {
    const o = src.other(t, k);
    return { key: `pair-${t.a}-${t.b}`, dots: personTones(scope, V, o), name: D[o].name, why: tieLine(E.now, t, 4), dashed: t.kind === "subjects", patch: { pid: p.id, np: D[o].id }, point: { kind: "pair", a: t.a, b: t.b } };
  });
  const head: PanelBlock[] = [heading("person-h", 2, p.name)];
  const line = [p.role || "", cm].filter(Boolean).join(" · ");
  if (line) head.push(text("person-line", "small", line));
  if (named && drawnGroup(V, g)) head.push({ type: "buttons", key: "net-pg", items: [{ kind: "button", key: "net-pg", label: `${net.title(g, 2)} group`, quiet: true, dots: gdots(V, g), patch: { wg: [g], ws: null, wn: 8 } }] });
  head.push(text("person-say", "sub", what + bridge));
  const out: PanelSection[] = [{ key: "back", blocks: [{ type: "back", key: "net-back", label: focus.length ? "Back to the group" : "All groups", patch: { ws: null, wn: 8 } }] }, { key: "person", blocks: head }];
  if (rows.length) out.push({ key: "person-pairs", blocks: [heading("person-pairs-h", 3, V.lens === 2 ? "Most shared subjects first" : "Closest collaborators first"), { type: "rows", key: "person-rows", rows }, ...moreButton(st, mine.length)] });
  const href = scope.hrefs[k];
  const items: Array<PanelButton | PanelLink> = [];
  if (href) {
    items.push({ kind: "link", key: "net-open", label: `Open ${p.last}'s own map`, href, to: "connections" });
    items.push({ kind: "link", key: "net-profile", label: "Open profile", href, to: "profile" });
  }
  items.push({ kind: "button", key: "net-hide", label: "Hide from the map", patch: { wh: (st.wh || []).concat([p.id]), ws: null, wn: 8 } });
  out.push({ key: "person-do", blocks: [{ type: "buttons", key: "person-do", items }] });
  return out;
}

/** The status line under the search field, and what the panel says under it. */
function webBody(net: Net, scope: MapScope, st: MapState, V: WebView): { count: string; sections: PanelSection[] } {
  const D = net.people;
  const n = V.nShown;
  const q = (st.wq || "").trim();
  const focus = focusOf(st, V);
  const si = indexOfId(net, st.ws);
  const hidden = hiddenSection(net, Array.from(V.hidden), "wh");
  const how = howSection(net, "network-rule");
  if (!q) {
    const words = V.lens === 2 ? ["pair sharing subjects", "pairs sharing subjects"] : V.lens === 1 ? ["new collaboration", "new collaborations"] : ["connected pair", "connected pairs"];
    const count =
      n === 1
        ? "With one investigator there is no pair to list."
        : `${nn(V.cs ? V.nMember : n, "investigator", "investigators")}${V.cs ? ` in ${listOf(V.cs.map((id) => commName(scope, id)))}${st.wx && V.nOut ? `, with ${nn(V.nOut, "close collaborator", "close collaborators")} from outside` : ""}` : ""} · ${nn(V.among.length, words[0], words[1])}${V.between ? " between communities" : ""}`;
    const body = si >= 0 && V.show[si] ? webPerson(net, scope, st, V, si, focus) : focus.length ? webGroup(net, scope, st, V, focus) : webOverview(net, scope, st, V);
    return { count, sections: [...body, ...hidden, how] };
  }
  // a name typed: the people it names, then the pairs, as lists a keyboard can reach
  const C = matchesIn(net, scope, V, q);
  const lists = pairLists(net, st, C, "pair");
  const loose = lists.total || C.people.length ? [] : namedPairs(net, V, q);
  const looseRows = loose.map(([a, b]) => {
    const t = tieOf(net, a, b);
    return pairRow(net, { a, b }, t ? tieLine(net.E.now, t, 3) : "No accepted paper, NIH project or trial together, and too few shared subjects to list", `pair-${a}-${b}`, !(t && t.kind !== "subjects"));
  });
  const count = nn(lists.total + loose.length, "matching pair", "matching pairs") + (C.people.length ? ` · ${nn(C.people.length, "matching investigator", "matching investigators")}` : "");
  const sections: PanelSection[] = [];
  if (C.people.length) {
    const found: PanelBlock = { type: "buttons", key: "net-found", items: C.people.map((i) => ({ kind: "button", key: `net-person-${D[i].id}`, label: D[i].name, patch: { ws: D[i].id, wq: "", np: null, wn: 8 }, point: { kind: "node", k: i } })) };
    sections.push({ key: "found", blocks: [C.people.length > 6 ? { type: "fold", key: "net-people", title: "Matching investigators", aside: fmt(C.people.length), blocks: [found] } : found] });
  }
  if (looseRows.length) sections.push({ key: "loose", blocks: [{ type: "rows", key: "loose-rows", rows: looseRows }, text("loose-say", "small", "Select a pair to see the two side by side.")] });
  else if (!lists.total && !C.people.length) sections.push({ key: "none", blocks: [text("net-nomatch", "sub", "No investigator or pair matches. To compare any two people, type both last names.")] });
  else if (!lists.total) sections.push({ key: "none", blocks: [text("net-pickname", "sub", "Select a name to see that person on the map.")] });
  if (lists.total) sections.push({ key: "pairs", blocks: lists.blocks });
  return { count, sections: [...sections, ...hidden, how] };
}

// ---------------------------------------------------------------------------
// One pair in detail
// ---------------------------------------------------------------------------

/**
 * What joins two people: the tags beside their names, the years they
 * published together, the sentence that says why they are listed, the NIH
 * projects and trials they share, and who connects them when nothing does.
 * `web`: opened from the map of everyone, not from the first person's own.
 */
function pairSections(net: Net, scope: MapScope, st: MapState, e: number, bi: number, web: boolean): { sections: PanelSection[]; pair: PanelPair } {
  const D = net.people;
  const E = net.E;
  const P = D[e];
  const B = D[bi];
  const t = E.ties.get(key(e, bi)) ?? null;
  const co = t ? t.co : 0;
  const flip = e > bi;
  // the subject, then each one's accepted papers on it: the first person's, then the second's
  const shared = (tieOf(net, e, bi)?.shared ?? []).map((x) => [x[0], flip ? x[2] : x[1], flip ? x[1] : x[2]] as const);
  const strict = shared.length > 0;
  const sameName = P.last === B.last;
  const P0 = sameName ? P.name : P.last;
  const B0 = sameName ? B.name : B.last;
  const span = t && co ? spanOf(t) : "";
  const since = E.now - RECENT + 1;
  const context = E.context.get(key(e, bi)) ?? [];
  const first = co ? [`${accN(co)} together`].concat(span ? [span] : []) : ["No accepted paper together"].concat(strict ? [pairWords.listedTag(shared.length)] : []);
  const tags = first
    .concat(t && t.co && t.isNew ? ["A new collaboration"] : t && t.recent ? [`${t.recent} since ${since}`] : [])
    .concat(t && t.led2 ? [t.co === 1 ? "Both lead authors" : `Both lead authors on ${t.led2}`] : [])
    .concat(t && t.awards.length ? [`${nn(t.awards.length, "NIH project", "NIH projects")} together`] : [])
    .concat(t && t.trials.length ? [`${nn(t.trials.length, "clinical trial", "clinical trials")} together`] : []);
  const why = co ? `${accN(co)} together${t && span ? (t.first === t.last ? `, in ${t.first}` : `, ${t.first} to ${t.last}`) : ""}.` : strict ? pairWords.listed(shared, P0, B0) : "No accepted paper together.";
  // the years they published together, one bar a year from the first to the results year: gaps and recency at a glance
  let years: PanelYears | null = null;
  if (t && t.first && t.co > 1 && E.now - t.first <= 60 && t.years.length) {
    const by = new Map(t.years);
    const most = Math.max(...t.years.map((x) => x[1]));
    const end = Math.max(t.last, E.now);
    const cells: Array<[number, number]> = [];
    for (let y = t.first; y <= end; y++) cells.push([y, by.get(y) || 0]);
    years = {
      first: t.first,
      end,
      most,
      cells,
      read: `Papers together by year: ${t.years
        .slice()
        .sort((a, b) => a[0] - b[0])
        .map((x) => `${x[0]}, ${x[1]}`)
        .join("; ")}.`,
    };
  }
  const sections: PanelSection[] = [{ key: "back", blocks: [{ type: "back", key: "pair-back", label: web ? (st.wq ? "Back to matches" : "Back to the map") : "All connections", patch: { np: null } }] }];
  const head: PanelBlock[] = [heading("pair-h", 2, `${P.name} and ${B.name}`), { type: "pills", key: "pair-tags", items: tags }];
  if (years) head.push({ type: "years", key: "pair-years", years });
  sections.push({ key: "pair", blocks: head }, { key: "pair-why", blocks: [text("pair-why", "sub", why)] });
  // on a person's own map: open this connection up, or take it off the map
  if (!web) {
    const ex = st.ex || [];
    const eh = st.eh || [];
    const isOpen = ex.indexOf(B.id) >= 0;
    const canOpen = E.adj[bi].some((x) => E.other(x, bi) !== e);
    const items: PanelButton[] = [];
    if (canOpen) items.push({ kind: "button", key: "pair-open", label: isOpen ? `Take ${B0}'s connections off the map` : `Add ${B0}'s closest connections to the map`, pressed: isOpen, patch: { ex: isOpen ? ex.filter((x) => x !== B.id) : ex.concat([B.id]), np: null } });
    items.push({ kind: "button", key: "pair-hide", label: `Hide ${B0} from the map`, patch: { eh: eh.concat([B.id]), ex: ex.filter((x) => x !== B.id), np: null } });
    sections.push({ key: "pair-tools", blocks: [{ type: "buttons", key: "pair-tools", items }] });
  }
  if (co) sections.push({ key: "pair-papers", blocks: [{ type: "slot", key: "pair-papers", slot: "papers" }] });
  // awards and trials: the ones that connect them, then the centre and training grants both are named on (context only)
  if (t && t.awards.length)
    sections.push({
      key: "pair-awards",
      blocks: [heading("pair-awards-h", 3, "NIH projects together"), { type: "records", key: "pair-awards", items: t.awards.map((a, n) => ({ key: `${a.core}-${n}`, by: awardBy(a), text: a.title || "Title not given", href: null, note: awardRole(a) })) }],
    });
  if (t && t.trials.length)
    sections.push({
      key: "pair-trials",
      blocks: [
        heading("pair-trials-h", 3, "Clinical trials together"),
        { type: "records", key: "pair-trials", items: t.trials.map((x, n) => ({ key: `${x.nct}-${n}`, by: x.nct + (x.year ? ` · ${x.year}` : ""), text: x.title || x.nct, href: `https://clinicaltrials.gov/study/${encodeURIComponent(x.nct)}`, note: null })) },
      ],
    });
  sections.push({ key: "pair-group", blocks: [{ type: "slot", key: "pair-group", slot: "group" }] }, { key: "pair-subjects", blocks: [{ type: "slot", key: "pair-subjects", slot: "subjects" }] }, { key: "pair-only", blocks: [{ type: "slot", key: "pair-only", slot: "only" }] });
  if (!co) {
    const via = viaOf(net, scope, e, bi);
    const says = via.length
      ? `${D[via[0]].name} has accepted papers with both: ${coOf(net, e, via[0])} with ${P0} and ${coOf(net, via[0], bi)} with ${B0}.${via.length > 1 ? ` So ${via.length > 2 ? "have " : "has "}${listOf(via.slice(1).map((k) => D[k].name))}.` : ""}`
      : "No one in Atlas has accepted papers with both.";
    sections.push({ key: "pair-via", blocks: [heading("pair-via-h", 3, "Co-authors in common across Atlas"), text("pair-via", "sub", says)] });
  }
  if (context.length)
    sections.push({
      key: "pair-also",
      blocks: [
        heading("pair-also-h", 3, "Also named on the same award"),
        text("pair-also-say", "small", "Listed for context. Sharing a programme, centre or training grant does not by itself make a connection here."),
        { type: "records", key: "pair-also", items: context.map((a, n) => ({ key: `${a.core}-${n}`, by: awardBy(a), text: a.title || "Title not given", href: null, note: awardRole(a) })) },
      ],
    });
  const links: PanelLink[] = [];
  const hrefP = scope.hrefs[e] ?? null;
  const hrefB = scope.hrefs[bi] ?? null;
  if (web && hrefP) links.push({ kind: "link", key: "pair-first", label: `Open ${P0}'s connections`, href: hrefP, to: "connections" });
  if (hrefB) links.push({ kind: "link", key: "pair-centre", label: `Open ${B0}'s connections`, href: hrefB, to: "connections" });
  if (links.length) sections.push({ key: "pair-links", blocks: [{ type: "buttons", key: "pair-links", items: links }] });
  // What their papers have in common is said once the papers are read. For a pair joined only by an NIH project or a
  // trial the map does not hold whether the two are listed under shared subjects, so nothing is said either way.
  const whyMore = co ? "both" : strict || t ? null : "touch";
  const listed = strict ? true : !co && t ? null : false;
  return {
    sections,
    pair: { a: e, b: bi, first: { id: P.id, name: P.name, short: P0, href: hrefP }, second: { id: B.id, name: B.name, short: B0, href: hrefB }, co, groupTagAt: first.length, whyMore, listed },
  };
}

// ---------------------------------------------------------------------------
// The two panels
// ---------------------------------------------------------------------------

/** The map of everyone: the groups the people fall into, or those of the communities chosen. */
function webPanel(net: Net, scope: MapScope, st: MapState): Panel {
  const V = webView(net, scope, st);
  const D = net.people;
  const pair = pairOpen(net, st, V);
  const names = (V.cs || []).map((id) => commName(scope, id));
  let also: string;
  if (V.cs && V.cs.length === 1) {
    // "12 investigators in Atlas belong to X. 3 also belong to another community."
    const id = V.cs[0];
    const mine = D.map((_, i) => i).filter((i) => V.inComm(i, id));
    const more = mine.filter((i) => scope.communities.some((c) => c.id !== id && c.members[i])).length;
    also = `${nn(mine.length, "investigator in Atlas belongs", "investigators in Atlas belong")} to ${names[0]}.${more ? ` ${fmt(more)}${more === 1 ? " also belongs" : " also belong"} to another community.` : ""}`;
  } else if (V.cs) also = `${listOf(names)} · ${nn(V.nMember, "investigator", "investigators")}`;
  else also = `${scope.communities.length ? "All communities · " : ""}${nn(D.length, "investigator", "investigators")} in Atlas`;
  const alt = `Map of the collaboration groups${V.cs ? ` in ${listOf(names)}` : ""}. The lists beside the map give the same groups, people and pairs in text.`;
  const caption =
    `${V.compare ? "Colours are communities, and a point in two colours belongs to two." : "Colours are collaboration groups."} Point size follows how many of the people shown a person is connected to.` +
    (V.compare || V.lens ? "" : " A ring marks someone who links groups.") +
    " A dotted point has no connection here." +
    (V.lens !== 2 && V.among.some((t) => !t.co) ? " A dashed line is an NIH project or a trial together, with no joint paper." : "") +
    (st.wx && V.nOut ? ` An open point is a collaborator from outside the chosen ${V.cs && V.cs.length === 1 ? "community" : "communities"}.` : "");
  const base = { mode: "web" as const, head: { title: "Connections", also }, tools: webTools(net, scope, st, V), map: { readout: webSay(net, scope, st, V), alt, caption, key: [], keyLabel: "" } };
  if (pair) {
    const open = pairSections(net, scope, st, pair[0], pair[1], true);
    return { ...base, sections: open.sections, pair: open.pair };
  }
  const body = webBody(net, scope, st, V);
  const find: PanelSection = {
    key: "find",
    blocks: [
      { type: "search", key: "atlas-network", field: "wq", label: "Find an investigator or a pair", placeholder: "One name or two last names", value: st.wq || "", results: [] },
      text("network-count", "small", body.count, true),
    ],
  };
  return { ...base, sections: [find, ...body.sections], pair: null };
}

/** What a typed name finds on a person's own map: every match stays within reach of the keyboard, with or without a line on the map. */
function pairFound(net: Net, st: MapState, e: number): PanelBlock[] {
  const q = (st.pq || "").trim();
  if (!q) return [];
  const D = net.people;
  const found = D.map((_, i) => i).filter((i) => i !== e && matches(q, D[i].name));
  if (!found.length) return [text("pair-nomatch", "sub", "No other investigator matches that name.")];
  const says = (k: number) => {
    const t = tieOf(net, e, k);
    return t ? tieShort(t) : "no paper together";
  };
  const buttons = (rows: number[], k: string): PanelBlock => ({ type: "buttons", key: k, items: rows.map((i) => ({ kind: "button", key: `found-${D[i].id}`, label: D[i].name, aside: says(i), patch: { np: D[i].id } })) });
  const out: PanelBlock[] = [buttons(found.slice(0, 5), "found-first")];
  if (found.length > 5) out.push({ type: "fold", key: "more-matches", title: `Show ${nn(found.length - 5, "more match", "more matches")}`, aside: null, blocks: [buttons(found.slice(5), "found-rest")] });
  return out;
}

/** One person's own map: their closest connections as rings around them, and the same people as a list. */
function egoPanel(net: Net, scope: MapScope, st: MapState): Panel {
  const D = net.people;
  const e = indexOfId(net, st.pid);
  if (e < 0) return { mode: "ego", head: null, tools: null, map: null, sections: [], pair: null };
  const E = net.E;
  const S = net.S;
  const n = D.length;
  const P = D[e];
  const P0 = P.last;
  const W = egoView(net, st, e);
  const bi = W.bi;
  const brief = bi >= 0 && bi !== e;
  const mineT = E.adj[e];
  const tied = mineT.filter((t) => t.co).length;
  const extra = mineT.length - tied;
  const nf = W.total.st;
  const since = E.now - RECENT + 1;
  const byGroup = new Map<number, number>();
  mineT.forEach((t) => {
    const g = S.of[E.other(t, e)];
    byGroup.set(g, (byGroup.get(g) || 0) + 1);
  });
  const mine = S.of[e];
  const inMine = byGroup.get(mine) || 0;
  const others = Array.from(byGroup.keys()).filter((g) => g !== mine).length;
  const fresh = mineT.filter((t) => t.isNew).length;
  const where =
    !inMine || mine < 0 || !S.G[mine].subjects.length
      ? ""
      : ` ${inMine === mineT.length ? (inMine === 1 ? "That person is" : "All of them are") : `${inMine} of them ${inMine === 1 ? "is" : "are"}`} in the ${net.title(mine, 1)} group${others ? `, and ${mineT.length - inMine} in ${nn(others, "other group", "other groups")}` : ""}.`;
  const lead =
    P0 +
    (tied ? ` has accepted papers with ${tied} of the other ${n - 1} investigators in Atlas` : ` has no accepted paper with any of the other ${n - 1} investigators in Atlas`) +
    (extra ? `, and an NIH project or a clinical trial with ${extra}${tied ? " more" : " of them"}` : "") +
    "." +
    where +
    (fresh ? ` ${nn(fresh, "collaboration", "collaborations")} began since ${since}.` : "") +
    (nf ? ` ${mineT.length ? `${nf} more` : nn(nf, "investigator", "investigators")}${nf === 1 ? ` shares subjects with ${P0} and has` : ` share subjects with ${P0} and have`} no joint paper.` : "");

  // the lists beside the map (not built while a pair is open in their place)
  const listSections = (): PanelSection[] => {
    const total = W.open.length;
    const shownN = Math.min(W.n, total);
    const rows: PanelRow[] = [];
    W.shown.forEach((o) => {
      const t = o.t;
      if (!t || o.picked) return;
      rows.push({
        key: `${W.view ? "sh" : "co"}-${D[o.k].id}`,
        dots: [toneOf(S.of[o.k])],
        name: D[o.k].name,
        why: t.kind === "subjects" ? `Both publish on ${listOf(sharedNames(t).slice(0, 3))}` : tieLine(E.now, t, 4),
        dashed: t.kind === "subjects",
        patch: { np: D[o.k].id },
        point: { kind: "pair", a: e, b: o.k },
      });
    });
    const step: PanelButton[] = [];
    if (shownN < total) step.push({ kind: "button", key: "ego-more", label: `Show ${Math.min(EGO_STEP, total - shownN)} more`, patch: { en: Math.min(total, shownN + EGO_STEP) } });
    if (total - shownN > EGO_STEP) step.push({ kind: "button", key: "ego-all", label: `Show all ${fmt(total)}`, patch: { en: total } });
    if (shownN > W.first) step.push({ kind: "button", key: "ego-fewer", label: "Show fewer", patch: { en: 0 } });
    const count = !total
      ? ""
      : shownN < total
        ? W.view
          ? `The ${shownN} who share the most subjects, of ${total}, are on the map and in this list.`
          : `The ${shownN} ${P0} has worked with most, of ${total}, are on the map and in this list.`
        : total === 1
          ? "This one person is on the map."
          : `All ${total} are on the map and in this list.`;
    const empty = W.view ? "None among the investigators in Atlas, under the rule explained below." : `${P0} has no accepted paper with anyone else in Atlas.`;
    const list: PanelBlock[] = [heading("ego-h", 2, W.view ? "Shared subjects, no joint paper" : "Closest collaborators")];
    if (rows.length) {
      list.push(text("ego-count", "small", count, true), { type: "rows", key: "ego-rows", rows });
      if (step.length) list.push({ type: "buttons", key: "ego-step", items: step });
    } else list.push(text("ego-empty", "sub", empty));
    if (!W.view && W.shown.length > 2) list.push({ type: "chip", key: "ego-among", chip: { key: "ego-among", label: "Also draw the papers these people have with each other", count: null, on: !!st.el, patch: { el: st.el ? 0 : 1 }, tone: null } });
    const out: PanelSection[] = [
      {
        key: "egohead",
        blocks: [
          text("ego-lead", "sub", lead, true),
          {
            type: "switch",
            key: "ego-show",
            label: "Show",
            options: [
              { key: "ego-v0", label: "Worked with", count: mineT.length, on: !W.view, patch: { ev: 0, en: 0, np: null, ex: null } },
              { key: "ego-v1", label: "Shared subjects, no joint paper", count: nf, on: !!W.view, patch: { ev: 1, en: 0, np: null, ex: null } },
            ],
          },
        ],
      },
      { key: "ego-list", blocks: list },
      ...hiddenSection(
        net,
        W.hidden.map((o) => D[o.k].id),
        "eh",
      ),
      { key: "ego-find", blocks: [{ type: "search", key: "atlas-pair", field: "pq", label: "Find or compare with another investigator", placeholder: "Type a name", value: st.pq || "", results: pairFound(net, st, e) }] },
      howSection(net, "c-rule"),
    ];
    return out;
  };

  const alt = `Map of ${P.name}'s ${W.view ? "shared subjects" : "connections"}. ${lead} The list beside the map gives the same people in text.`;
  const caption = !W.shown.length
    ? `${P0} is at the centre, drawn from their own research themes.`
    : W.view
      ? `${P0} is at the centre, drawn from their own research themes. The closer a person sits, the more subjects the two share.`
      : `${P0} is at the centre, drawn from their own research themes. The closer a person sits, the more the two have worked together. Point size follows papers together${W.shown.some((o) => o.t && !o.t.co) ? ", and a dashed line is an NIH project or a trial with no joint paper." : "."}`;
  // the key: the collaboration groups the people on the map belong to (colours past the eighth group are one plain tone)
  const here = new Map<number, number>();
  [...W.shown, ...W.second].forEach((o) => {
    const g = S.of[o.k] >= TONES.length ? TONES.length : S.of[o.k];
    if (g >= 0) here.set(g, (here.get(g) || 0) + 1);
  });
  const keyItems: PanelKeyItem[] = Array.from(here.entries())
    .sort((a, b) => Number(a[0] === TONES.length) - Number(b[0] === TONES.length) || b[1] - a[1] || a[0] - b[0])
    .map(([g, c]) => ({ key: `key-${g}`, tone: toneOf(g), label: g < TONES.length ? net.title(g, 1) : "Other groups", count: c, point: g < TONES.length ? { kind: "disc", id: g } : null }));
  // nobody to draw in either view: the page says so in words, and there is no empty map
  if (!mineT.length && !nf && !brief) return { mode: "ego", head: null, tools: null, map: null, sections: listSections(), pair: null };
  const map: PanelMap = { readout: egoSay(net, W, e), alt, caption, key: keyItems, keyLabel: "Collaboration groups of the people on this map" };
  if (brief) {
    const open = pairSections(net, scope, st, e, bi, false);
    return { mode: "ego", head: null, tools: null, map, sections: open.sections, pair: open.pair };
  }
  return { mode: "ego", head: null, tools: null, map, sections: listSections(), pair: null };
}

/** Everything beside and around a map, as plain data. */
export function panelOf(mode: Mode, net: Net, scope: MapScope, st: MapState): Panel {
  return mode === "web" ? webPanel(net, scope, st) : egoPanel(net, scope, st);
}
