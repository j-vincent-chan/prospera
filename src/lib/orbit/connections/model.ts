/**
 * Connections: the shapes the pieces share.
 *
 * The two Connections maps (one investigator's, on their page; everyone's,
 * on Landscape) are Atlas's own maps, rebuilt in Atlas on 2026-12-25 and
 * brought here the same day. Atlas's page works everything out in the
 * browser from its page data. Prospera holds the same facts as rows
 * (`lib/atlas-share`), so here the work is split:
 *
 *   the copy's rows ─ from-atlas.ts ─▶ NetInput
 *   NetInput ─ netcalc.ts ─▶ Evidence and Groups      (Atlas's arithmetic)
 *   those ─ pack.ts ─▶ Pack                           (small, cached, sent to the browser)
 *   Pack ─ pack.ts ─▶ Net                             (in the browser)
 *   Net ─ view.ts ─▶ Scene, and what the panel says   (Atlas's rules for what to show)
 *   Scene ─ the engine ─▶ the drawing
 *
 * Nothing here scores anyone. A connection's weight decides only which
 * lines are drawn first and how wide; it is never shown as a number. Every
 * count a screen prints is a count of accepted records.
 *
 * Types only: no code lives here, so the browser and the server can both
 * import it.
 */
import type { Rgb } from "@/lib/orbit/atlas/geometry";

// ---------------------------------------------------------------------------
// What the arithmetic reads
// ---------------------------------------------------------------------------

/** An accepted paper of one person that names at least one other loaded person as an author. Papers shared only through a study group are left out. */
export type InputPaper = {
  pmid: string;
  year: number | null;
  /** How many authors the paper has; null where Atlas does not know. */
  authors: number | null;
  /** This person was first, last or sole author. */
  led: boolean;
  title: string | null;
  /** The Atlas ids of the other loaded people named as authors. */
  with: string[];
};

/** One NIH award family of one person. */
export type InputAward = {
  cores: string[];
  /** The fiscal years this person is named on it. Empty where Atlas holds no yearly record. */
  fiscalYears: number[];
  /** Atlas's "2019–2024" text, used only when there is no yearly record. */
  yearsText: string | null;
  lastYear: number | null;
  /** Contact PI or PI on it (not only a component lead). */
  lead: boolean;
  title: string | null;
};

/** One accepted clinical trial of one person. */
export type InputTrial = { nct: string; title: string | null; start: string | null };

export type InputPerson = {
  /** Atlas's id for them. */
  id: string;
  name: string;
  /** Prospera's record for them; null where there is none yet. */
  investigatorId: string | null;
  /** One line on their position, for the card beside the map. */
  role: string | null;
  papers: InputPaper[];
  /** "none": Atlas found no NIH profile, so their awards join nobody. "derived": found, not yet confirmed. Null: awards not loaded. */
  nihProfile: "confirmed" | "derived" | "none" | null;
  awards: InputAward[];
  trials: InputTrial[];
  /** The subjects they publish on (Atlas's first set for them), and the laboratory methods their themes set apart. */
  subjects: string[];
  methods: string[];
};

/** What Atlas's own page worked out for one pair. `a` and `b` are Atlas ids. */
export type InputPair = {
  a: string;
  b: string;
  /** Accepted papers that name both as authors: the count Atlas prints everywhere. */
  co: number;
  /** How alike their subjects are (Atlas's figure). Orders things; never shown. */
  sim: number;
  /** Shared subjects with no joint paper, under Atlas's rule: the subject, then each one's accepted papers on it. Empty for most pairs. */
  shared: Array<{ subject: string; a: number; b: number }>;
};

export type NetInput = {
  /** The year of the results in the copy. "New" and "recent" count back from it. */
  resultsYear: number | null;
  /** In Atlas's order (`sortPeople`): positions and tie-breaks depend on it. */
  people: InputPerson[];
  pairs: InputPair[];
};

// ---------------------------------------------------------------------------
// What the arithmetic works out
// ---------------------------------------------------------------------------

/** "subjects" is not a connection: it is a pair who publish on the same subjects and have no paper together. */
export type TieKind = "papers" | "award" | "trial" | "subjects";

export type TiePaper = { pmid: string; year: number; n: number; la: boolean; lb: boolean; title: string };

/** kind: "pi" both lead it (this makes a connection); "programme" and "centre" are listed for context only. open: an NIH profile here is not yet confirmed. */
export type TieAward = { core: string; title: string; first: number; last: number; kind: "pi" | "programme" | "centre"; open: boolean };

export type TieTrial = { nct: string; title: string; year: number };

/** One pair and what joins them. `a` and `b` are places in `people`, `a` the lower. */
export type Tie = {
  a: number;
  b: number;
  kind: TieKind;
  /** Accepted papers together. */
  co: number;
  /** Orders connections and sets line width. Never shown. */
  w: number;
  level: 1 | 2 | 3;
  /** The years of their first and latest paper together; 0 where no year is known. */
  first: number;
  last: number;
  /** Papers together in the results year and the two before it. */
  recent: number;
  /** Papers both led, and papers exactly one of them led. */
  led2: number;
  led1: number;
  small: number;
  /** Their first paper together is recent. */
  isNew: boolean;
  /** Papers together by year, oldest first: [year, papers]. Papers with no year are left out. */
  years: Array<[number, number]>;
  awards: TieAward[];
  trials: TieTrial[];
  /** Awards both are named on that do not make a connection (centres, training, programmes). */
  context: TieAward[];
  /** The papers themselves. On the server only: the browser asks for them when a pair is opened. */
  papers?: TiePaper[];
  /** For "subjects" only: how alike (orders; never shown) and the shared subjects with each one's papers on them. */
  sim?: number;
  shared?: Array<[subject: string, a: number, b: number]>;
};

/** Ties by pair, and by person. `list` and every `adj[i]` are heaviest first. */
export type TieSet = {
  n: number;
  ties: Map<string, Tie>;
  list: Tie[];
  adj: Tie[][];
  other: (t: Tie, i: number) => number;
};

export type Evidence = TieSet & {
  /** The results year, and the two yardsticks taken from the joint papers: the typical age and the typical number of authors. */
  now: number;
  half: number;
  typical: number;
  /** Context awards by pair, for pairs with and without a connection. */
  context: Map<string, TieAward[]>;
};

export type Group = { id: number; n: number; members: number[]; subjects: string[]; hubs: number[]; inside: number; papers: number };

export type GroupLink = { a: number; b: number; w: number; ties: Tie[]; papers: number; recent: number; top?: number; share?: number };

export type Bridge = { reach: Set<number>; lead: Array<{ with: number; share: number; papers: number }>; out: number; outN: number };

export type Gap = { a: number; b: number; sim: number; st: number; ties: number; pairs: number; density: number };

export type Groups = {
  /** Each person's group, or -1 for someone in none. */
  of: number[];
  /** No connection here: placed beside the group whose subjects are closest. */
  loose: boolean[];
  G: Group[];
  links: GroupLink[];
  between: Map<string, GroupLink>;
  bridge: Bridge[];
  bridges: number[];
  gaps: Gap[];
  fresh: Tie[];
  deg: number[];
  strength: number[];
};

// ---------------------------------------------------------------------------
// What the browser holds
// ---------------------------------------------------------------------------

export type NetPerson = {
  id: string;
  name: string;
  /** The last word of the name, and a name short enough for a map (an initial or first name added where two share a last name). */
  last: string;
  short: string;
  investigatorId: string | null;
  role: string | null;
};

/** Everything the maps need, rebuilt in the browser from a `Pack`. */
export type Net = {
  generation: number | null;
  resultsDate: string | null;
  people: NetPerson[];
  E: Evidence;
  /** Shared subjects with no joint paper: Atlas's "potential", kept apart from connections. */
  P: TieSet;
  S: Groups;
  /** The fewest lines a person that keep everyone with a connection in one piece (never more than 3). */
  k0: number;
  /** A group's name: its first `k` subjects (two unless said), or "Around A and B" where it has none. */
  title: (g: number, k?: number) => string;
};

/** A community as the viewer is offered it (Prospera's own), with who on the map belongs to it. */
export type MapCommunity = { id: string; name: string; members: boolean[] };

/** What one viewer may see and open. Made for each request; never cached with the pack. */
export type MapScope = {
  /** The communities the viewer's picker offers, in its order. */
  communities: MapCommunity[];
  /** The community chosen in the page header (an id above), or null for none. */
  chosen: string | null;
  /** The viewer serves a list of communities: "all" then means those together, not everyone Atlas holds. */
  ownOnly: boolean;
  /** Each person's page in Orbit, by place in `people`; null where there is no page the viewer can open. Everyone is still named. */
  hrefs: Array<string | null>;
};

// ---------------------------------------------------------------------------
// What the engine draws
// ---------------------------------------------------------------------------

export type SceneNode = {
  /** The person's place in `people`. */
  k: number;
  /** Their group, or -1. */
  g: number;
  x: number;
  y: number;
  r: number;
  tone: Rgb;
  tone2: Rgb | null;
  hollow: boolean;
  dotted?: boolean;
  ring: boolean;
  chosen?: boolean;
  label: string;
  sub: string;
  lit: boolean;
  /** Which names are written first where there is not room for all. */
  pri: number;
  /** The person the map is about: drawn as their own fingerprint. */
  ego?: boolean;
  open?: boolean;
  second?: boolean;
};

export type SceneEdge = {
  a: number;
  b: number;
  kind: TieKind;
  level: number;
  co: number;
  /** Drawn at all. A line that is not `on` still exists, and comes up when someone points at one of its two people. */
  on: boolean;
  lit: boolean;
  fresh?: boolean;
  tone: Rgb | null;
  focus?: boolean;
  bridge?: boolean;
  among?: boolean;
  second?: boolean;
};

export type SceneDisc = { id: number; x: number; y: number; r: number; n: number; ghost: boolean; tone: Rgb; /** The colour's number, for the particles. */ ti: number; title: string; short: string; sub: string; lit: boolean };

export type SceneBand = { a: number; b: number; w: number; lit: boolean; n: number; papers: number; dotted: boolean };

export type SceneRing = { r: number; label: string; n: number };

export type Box4 = [x0: number, y0: number, x1: number, y1: number];

/** One picture of a map, in map units (two neighbours in a group sit about 1 apart). */
export type Scene = {
  kind: "web" | "ego";
  /** Changes when the picture is a different one, not a step from the last. */
  key: string;
  nodes: SceneNode[];
  edges: SceneEdge[];
  discs: SceneDisc[];
  bands: SceneBand[];
  rings: SceneRing[];
  /** The person at the centre of a person's own map, or -1. */
  ego: number;
  /** What the camera frames, and the whole map. */
  fit: Box4;
  home: Box4;
  pad: number;
  quiet?: boolean;
  /** The pair whose evidence is open. miss: they have no paper together. */
  focus: { a: number; b: number; miss: boolean } | null;
  /** The line above the map when nothing is pointed at. */
  say: string;
};

/** What the pointer is on, or what was selected. dbl: selected twice. */
export type Hit = { kind: "node"; k: number; dbl?: boolean } | { kind: "edge"; a: number; b: number } | { kind: "disc"; id: number } | { kind: "band"; a: number; b: number };

/** Something a row of a list beside the map points at. */
export type Pointed = Hit | { kind: "pair"; a: number; b: number };
