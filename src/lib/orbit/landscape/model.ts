/**
 * Landscape (spec section 9): a community seen whole, in five views. Pure:
 * records in, a view out. No Supabase, no clock.
 *
 *   - The community: each person's ring, placed by the first year a verified
 *     paper of theirs is on record;
 *   - Themes in sight: research themes against the month an opportunity's
 *     sponsor date falls in;
 *   - Award years: the last year in each person's award record;
 *   - Gaps: people nobody has written to, and watched opportunities with
 *     nobody in range;
 *   - Connections: the map of everyone Atlas holds, by who publishes with
 *     whom. Its rules are Atlas's own (`lib/orbit/connections`).
 *
 * Every picture has a table or a list with the same facts.
 *
 * Three things the prototype shows are not in the live data, and are said
 * here as they are and not made up:
 *
 *   - which theme a match rests on is not stored. A theme is listed for an
 *     opportunity when someone in range for it has that theme in their
 *     papers, and the view says so;
 *   - why nobody is in range is not stored. The gap says only that the
 *     opportunity was assessed and nobody came out in range. One that has
 *     not been assessed is counted apart, since no assessment does not mean
 *     a poor fit;
 *   - a last funded year is the last year on record. It does not say when
 *     funding ends.
 */
import { oppAddress } from "@/lib/orbit/opportunities/address";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import type { MapScope } from "@/lib/orbit/connections/model";
import type { Pack } from "@/lib/orbit/connections/pack";
import { DEFAULT_REQUEST } from "@/lib/orbit/opportunities/request";
import { countOf } from "@/lib/orbit/dates";
import { ORBIT_LABELS, ORBIT_ROOT, opportunityHref, personHref, withCommunity } from "@/lib/orbit/paths";
import { namedThemes, RING_MIN_PAPERS, SMALL_RING_DASHES, THEME_SOURCE, type SmallRing } from "@/lib/orbit/ring";

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

export const LANDSCAPE_VIEWS = ["community", "themes", "awards", "gaps", "connections"] as const;
export type LandscapeView = (typeof LANDSCAPE_VIEWS)[number];

export const VIEW_WORD: Record<LandscapeView, string> = { community: "The community", themes: "Themes in sight", awards: "Award years", gaps: "Gaps", connections: "Connections" };

/** Pure. The view a request asks for. Anything unknown is the community. */
export function landscapeViewOf(param: string | string[] | null | undefined): LandscapeView {
  return typeof param === "string" && (LANDSCAPE_VIEWS as readonly string[]).includes(param) ? (param as LandscapeView) : "community";
}

/** Pure. The address of one view, keeping the chosen community. */
export function landscapeHref(view: LandscapeView, slug: string | null): string {
  return withCommunity(`${ORBIT_ROOT}/landscape${view === "community" ? "" : `?view=${view}`}`, slug);
}

export type Matching = "ready" | "not_set_up" | "unavailable";

/** The most people whose rings are drawn at once. Past it, the view asks for a community. */
export const MAX_RINGS = 160;

type Scope = { today: string; community: { label: string; slug: string } | null };
type Person = { id: string; name: string };

// ---------------------------------------------------------------------------
// The community
// ---------------------------------------------------------------------------

export type CommunityFacts = Scope & {
  view: "community";
  /** Everyone in scope. Null when the directory could not be read. */
  people: readonly Person[] | null;
  /**
   * Each person's ring. A null ring could not be read. A person who is not
   * in the map was not read this time: a first visit reads for a few seconds
   * and keeps what it read, so the next visit goes further. Null as a whole
   * when there are too many people to draw.
   */
  rings: ReadonlyMap<string, SmallRing | null> | null;
};

/** How wide one person's ring and label are, in pixels. The lanes are packed for it. */
export const ITEM_WIDTH = 260;
export const LANE_HEIGHT = 92;
/** The share of the picture one item takes, on a screen at least 1280 pixels wide, and on a narrower one. */
const SHARE_WIDE = 0.23;
const SHARE = 0.34;

export type Placed = {
  id: string;
  name: string;
  href: string;
  firstYear: number;
  /** "since 2006 · Pediatric diabetes". */
  line: string;
  /** Where along the years the ring sits, from 0 to 1. */
  x: number;
  /** The row it sits in, on a wide screen and on a narrower one. */
  laneWide: number;
  lane: number;
  /** Null when too few papers are indexed for a ring. */
  ring: SmallRing | null;
  /** The picture in one sentence. */
  label: string;
};

export type CommunityRow = { id: string; name: string; href: string; firstYear: string; papers: string; themes: string };

export type CommunityView = {
  view: "community";
  caption: string;
  placed: Placed[];
  lanes: number;
  lanesWide: number;
  ticks: Array<{ year: number; x: number }>;
  /** The same facts as a table: everyone in scope, placed or not. */
  table: CommunityRow[];
  notes: string[];
  empty: string | null;
};

/**
 * Pure. A row for each item so that none overlaps another. `xs` are the
 * items' places from 0 to 1, in rising order, and each item takes `share` of
 * the width, starting at `x * (1 - share)`. Each goes in the first row where
 * it fits.
 */
export function packLanes(xs: readonly number[], share: number, gap = 0.012): number[] {
  const ends: number[] = [];
  return xs.map((x) => {
    const start = x * (1 - share);
    let lane = ends.findIndex((end) => start >= end + gap);
    if (lane < 0) lane = ends.length;
    ends[lane] = start + share;
    return lane;
  });
}

/** Pure. Round years across a span: every 2, 5 or 10, so there are a handful. */
export function yearTicks(first: number, last: number): number[] {
  const span = Math.max(1, last - first);
  const step = span <= 12 ? 2 : span <= 30 ? 5 : 10;
  const out: number[] = [];
  for (let y = Math.ceil(first / step) * step; y <= last; y += step) out.push(y);
  return out;
}

const unreadWord = (waiting: boolean): string => (waiting ? "Not read this time" : "Could not be read");
const themeNames = (ring: SmallRing): string => namedThemes(ring).map((s) => `${s.name} (${s.papers})`).join(", ");

/** Pure. The community as rings. */
export function buildCommunity(facts: CommunityFacts): CommunityView {
  const slug = facts.community?.slug ?? null;
  const base = { view: "community" as const, caption: `Each ring is a person, placed by the year of their first verified paper on record. It is a small copy of the ring on the person’s page, with a part for each theme. Past ${SMALL_RING_DASHES} papers it draws a sample of them, and the table has the counts.`, placed: [], lanes: 0, lanesWide: 0, ticks: [], table: [], notes: [] };
  if (facts.people == null) return { ...base, empty: "The directory could not be read, so there is nobody to place." };
  if (!facts.people.length) return { ...base, empty: facts.community ? `Nobody is on file in ${facts.community.label}.` : "Nobody is on file yet." };
  if (facts.rings == null) return { ...base, empty: `There are ${facts.people.length.toLocaleString("en-US")} people on file. Choose a community to see its rings. Drawing more than ${MAX_RINGS} at once would mean reading every paper on file.` };

  const rings = facts.rings;
  const known = facts.people
    .map((p) => ({ ...p, ring: rings.get(p.id) ?? null, waiting: !rings.has(p.id) }))
    .sort((a, b) => (a.ring?.counts.firstYear ?? 9999) - (b.ring?.counts.firstYear ?? 9999) || a.name.localeCompare(b.name));
  const dated = known.filter((p): p is Person & { ring: SmallRing; waiting: boolean } => p.ring?.counts.firstYear != null);
  const first = dated.length ? dated[0]!.ring.counts.firstYear! : 0;
  const last = dated.length ? dated[dated.length - 1]!.ring.counts.firstYear! : 0;
  const share = (year: number): number => (last > first ? (year - first) / (last - first) : 0.5);
  const xs = dated.map((p) => share(p.ring.counts.firstYear!));
  const lanes = packLanes(xs, SHARE);
  const lanesWide = packLanes(xs, SHARE_WIDE);

  const placed: Placed[] = dated.map((p, i) => {
    const year = p.ring.counts.firstYear!;
    const themes = namedThemes(p.ring);
    const drawn = p.ring.drawable;
    return {
      id: p.id,
      name: p.name,
      href: personHref(p.id, slug),
      firstYear: year,
      line: `since ${year}${themes[0] ? ` · ${themes[0].name}` : ""}`,
      x: xs[i]!,
      lane: lanes[i]!,
      laneWide: lanesWide[i]!,
      ring: drawn ? p.ring : null,
      label: drawn ? `${p.name}, first paper on record ${year}. ${themes.map((s) => `${s.name}, ${countOf(s.papers, "paper")}`).join("; ")}.` : `${p.name}, first paper on record ${year}. Too few papers are indexed to draw a ring.`,
    };
  });

  const table: CommunityRow[] = known.map((p) => {
    const c = p.ring?.counts;
    return {
      id: p.id,
      name: p.name,
      href: personHref(p.id, slug),
      firstYear: !p.ring ? unreadWord(p.waiting) : c!.firstYear != null ? String(c!.firstYear) : c!.verified ? "No date on file" : "No verified papers on file",
      papers: !p.ring ? unreadWord(p.waiting) : c!.verified ? countOf(c!.verified, "verified paper") : "None",
      themes: !p.ring ? "" : p.ring.drawable ? themeNames(p.ring) : c!.verified ? `Fewer than ${RING_MIN_PAPERS} indexed papers, so no themes are drawn` : "",
    };
  });

  const notes: string[] = [];
  const waiting = known.filter((p) => p.waiting).length;
  const unread = known.filter((p) => !p.ring && !p.waiting).length;
  const undated = known.length - dated.length - unread - waiting;
  if (waiting) notes.push(`${countOf(waiting, "person’s papers were", "people’s papers were")} not read this time, to keep the page quick. Open this view again, or choose a community, to see them.`);
  if (unread) notes.push(`${countOf(unread, "person’s papers", "people’s papers")} could not be read. They are in the table and not in the picture.`);
  if (undated) notes.push(`${countOf(undated, "person has", "people have")} no dated, verified paper on file. They are in the table and not in the picture.`);
  notes.push(`Themes are ${THEME_SOURCE}. The rings are read from the papers once a day.`);

  return { ...base, placed, lanes: Math.max(0, ...lanes) + (lanes.length ? 1 : 0), lanesWide: Math.max(0, ...lanesWide) + (lanesWide.length ? 1 : 0), ticks: dated.length ? yearTicks(first, last).map((year) => ({ year, x: share(year) })) : [], table, notes, empty: null };
}

// ---------------------------------------------------------------------------
// Themes in sight
// ---------------------------------------------------------------------------

export type ThemesFacts = Scope & {
  view: "themes";
  matching: Matching;
  /** Everyone in range for a notice, in scope, in a state that is still open. */
  pairs: ReadonlyArray<{ opportunityId: string; personId: string }>;
  noticeOf: (opportunityId: string) => Pick<CatalogNotice, "title" | "due" | "bucket"> | undefined;
  nameOf: (personId: string) => string | undefined;
  /** The rings of the people in those pairs. A null ring could not be read. A person who is not in the map was not read this time. */
  rings: ReadonlyMap<string, SmallRing | null>;
};

/** How many months the table spans. */
export const THEME_MONTHS = 6;

export type ThemeCell = Array<{ id: string; title: string; href: string; who: string }>;

export type ThemesView = {
  view: "themes";
  caption: string;
  months: Array<{ key: string; word: string }>;
  rows: Array<{ theme: string; cells: ThemeCell[] }>;
  notes: string[];
  empty: string | null;
};

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Pure. `count` months as "2027-01" keys, from the month of `from`. */
export function monthsFrom(from: string, count: number): string[] {
  const year = Number(from.slice(0, 4));
  const month = Number(from.slice(5, 7)) - 1;
  return Array.from({ length: count }, (_, i) => `${year + Math.floor((month + i) / 12)}-${String(((month + i) % 12) + 1).padStart(2, "0")}`);
}

const monthWord = (key: string, withYear: boolean): string => `${MONTH_SHORT[Number(key.slice(5, 7)) - 1] ?? ""}${withYear ? ` ${key.slice(0, 4)}` : ""}`;

function names(list: readonly string[]): string {
  const unique = Array.from(new Set(list)).sort((a, b) => a.localeCompare(b));
  if (unique.length <= 2) return unique.join(" and ");
  return `${unique[0]} and ${unique.length - 1} more`;
}

/** Pure. Themes against months. */
export function buildThemes(facts: ThemesFacts): ThemesView {
  const slug = facts.community?.slug ?? null;
  const caption = `Each row is a theme in the papers of someone in range for an opportunity, ${THEME_SOURCE}. The column is the month of the sponsor date. Prospera does not record which theme a match rests on, so every theme of a person in range is listed. Themes with the most opportunities come first.`;
  const base = { view: "themes" as const, caption, months: [], rows: [], notes: [] };
  if (facts.matching === "not_set_up") return { ...base, empty: "Matching is not set up for this team, so nobody is in range for anything." };
  if (facts.matching === "unavailable") return { ...base, empty: "The assessments could not be read, so nothing can be shown here." };

  // The pairs with a sponsor date ahead.
  const dated: Array<{ opportunityId: string; personId: string; title: string; month: string }> = [];
  const undated = new Set<string>();
  for (const p of facts.pairs) {
    const notice = facts.noticeOf(p.opportunityId);
    if (!notice || notice.bucket !== "open") continue;
    if (!notice.due || notice.due < facts.today) {
      undated.add(p.opportunityId);
      continue;
    }
    dated.push({ ...p, title: notice.title, month: notice.due.slice(0, 7) });
  }
  if (!dated.length) return { ...base, empty: facts.pairs.length ? "Nobody is in range for an opportunity with a sponsor date ahead." : `Nobody${facts.community ? ` in ${facts.community.label}` : ""} is in range for an open opportunity.` };

  const firstMonth = dated.map((d) => d.month).sort()[0]!;
  const keys = monthsFrom(`${firstMonth}-01`, THEME_MONTHS);
  const crossesYear = new Set(keys.map((k) => k.slice(0, 4))).size > 1;
  const later = new Set(dated.filter((d) => !keys.includes(d.month)).map((d) => d.opportunityId));

  // theme → month → notice → the people whose theme it is.
  const grid = new Map<string, Map<string, Map<string, { title: string; who: string[] }>>>();
  const themeless = new Set<string>();
  const unread = new Set<string>();
  const waiting = new Set<string>();
  for (const d of dated) {
    if (!keys.includes(d.month)) continue;
    const ring = facts.rings.get(d.personId);
    if (ring == null) {
      (facts.rings.has(d.personId) ? unread : waiting).add(d.personId);
      continue;
    }
    const themes = ring.drawable ? namedThemes(ring) : [];
    if (!themes.length) {
      themeless.add(d.personId);
      continue;
    }
    for (const t of themes) {
      const byMonth = grid.get(t.name) ?? new Map();
      const byNotice = byMonth.get(d.month) ?? new Map();
      const cell = byNotice.get(d.opportunityId) ?? { title: d.title, who: [] };
      cell.who.push(facts.nameOf(d.personId) ?? "Someone in range");
      byNotice.set(d.opportunityId, cell);
      byMonth.set(d.month, byNotice);
      grid.set(t.name, byMonth);
    }
  }

  // The themes with the most opportunities come first. A directory has far more themes than fit on a screen.
  const breadth = (theme: string): number => new Set(Array.from(grid.get(theme)!.values()).flatMap((m) => Array.from(m.keys()))).size;
  const rows = Array.from(grid.keys())
    .sort((a, b) => breadth(b) - breadth(a) || a.localeCompare(b))
    .map((theme) => ({
      theme,
      cells: keys.map((k) =>
        Array.from(grid.get(theme)!.get(k) ?? [])
          .map(([id, cell]) => ({ id, title: cell.title, href: opportunityHref(id, slug), who: names(cell.who) }))
          .sort((a, b) => a.title.localeCompare(b.title)),
      ),
    }));

  const notes: string[] = [];
  if (themeless.size) notes.push(`${countOf(themeless.size, "person in range has", "people in range have")} too few indexed papers for themes, so ${themeless.size === 1 ? "is" : "are"} not in this table.`);
  if (unread.size) notes.push(`${countOf(unread.size, "person’s papers", "people’s papers")} could not be read.`);
  if (waiting.size) notes.push(`${countOf(waiting.size, "person’s papers were", "people’s papers were")} not read this time, to keep the page quick. Open this view again to see their themes.`);
  if (later.size) notes.push(`${countOf(later.size, "opportunity is", "opportunities are")} due after ${monthWord(keys[keys.length - 1]!, true)}, and ${later.size === 1 ? "is" : "are"} not shown.`);
  if (undated.size) notes.push(`${countOf(undated.size, "opportunity with someone in range has", "opportunities with someone in range have")} no sponsor date published, and ${undated.size === 1 ? "is" : "are"} not shown.`);

  return { ...base, months: keys.map((k) => ({ key: k, word: monthWord(k, crossesYear) })), rows, notes, empty: rows.length ? null : waiting.size && !themeless.size && !unread.size ? "The papers of the people in range were not read this time. Open this view again." : "Nobody in range has enough indexed papers for themes yet." };
}

// ---------------------------------------------------------------------------
// Award years
// ---------------------------------------------------------------------------

export type AwardsFacts = Scope & {
  view: "awards";
  /** Null when the directory could not be read. */
  /** `awardsWord`: the words to show where there is no year, when the record comes from Atlas ("Not in Atlas yet"). */
  people: ReadonlyArray<Person & { lastFundedYear: number | null; awardsWord?: string }> | null;
};

/** How many years the strip spans. */
export const AWARD_YEARS = 5;

export type AwardRow = {
  id: string;
  name: string;
  href: string;
  /** "2025", "None on record", or why there is no record to read. */
  word: string;
  /** Which year of the strip the mark sits in. -1: before the strip. Null: nothing on record. */
  column: number | null;
};

export type AwardsView = { view: "awards"; caption: string; years: number[]; rows: AwardRow[]; notes: string[]; empty: string | null };

const NO_AWARD = "None on record";

/** Pure. Last funded years. */
export function buildAwards(facts: AwardsFacts): AwardsView {
  const slug = facts.community?.slug ?? null;
  const base = { view: "awards" as const, caption: "The last year each person’s most recent award shows on record. It does not say when funding ends.", years: [], rows: [], notes: [] };
  if (facts.people == null) return { ...base, empty: "The directory could not be read, so no award years can be shown." };
  if (!facts.people.length) return { ...base, empty: facts.community ? `Nobody is on file in ${facts.community.label}.` : "Nobody is on file yet." };
  const thisYear = Number(facts.today.slice(0, 4));
  const end = Math.max(thisYear, ...facts.people.map((p) => p.lastFundedYear ?? 0));
  const years = Array.from({ length: AWARD_YEARS }, (_, i) => end - AWARD_YEARS + 1 + i);
  const rows: AwardRow[] = [...facts.people]
    // Longest ago first, since that is where to look. People with nothing on record come last.
    .sort((a, b) => (a.lastFundedYear ?? 99_999) - (b.lastFundedYear ?? 99_999) || a.name.localeCompare(b.name))
    .map((p) => ({ id: p.id, name: p.name, href: personHref(p.id, slug), word: p.lastFundedYear != null ? String(p.lastFundedYear) : (p.awardsWord ?? NO_AWARD), column: p.lastFundedYear == null ? null : p.lastFundedYear < years[0]! ? -1 : years.indexOf(p.lastFundedYear) }));
  const none = rows.filter((r) => r.word === NO_AWARD).length;
  // People whose record was not there to read are counted apart: it says nothing about their awards.
  const unread = rows.filter((r) => r.column == null).length - none;
  return { ...base, years, rows, notes: [...(unread ? [`${countOf(unread, "person has", "people have")} no award record to read, so their year is not known.`] : []), none ? `${countOf(none, "person has", "people have")} no award on record. That is not the same as no funding: the record comes from NIH RePORTER, so awards from other funders are not in it.` : "The record comes from NIH RePORTER, so awards from other funders are not in it."], empty: null };
}

// ---------------------------------------------------------------------------
// Gaps
// ---------------------------------------------------------------------------

export type GapsFacts = Scope & {
  view: "gaps";
  /** Null when the directory could not be read. */
  people: readonly Person[] | null;
  /** People this team has a message to on record. Null when that could not be read. */
  written: ReadonlySet<string> | null;
  matching: Matching;
  /** How many notices are open for each person, as People counts them. */
  openFor: ReadonlyMap<string, number>;
  /** The watched notices with nobody in range. Null when they could not be read. */
  watched: { total: number; nobody: ReadonlyArray<{ id: string; title: string; date: string }>; unassessed: number; unknown: number } | null;
};

export type GapsView = {
  view: "gaps";
  people: { heading: string; rows: Array<{ id: string; name: string; href: string; open: string }>; empty: string | null; note: string | null };
  notices: { heading: string; rows: Array<{ id: string; title: string; href: string; why: string; date: string }>; empty: string | null; notes: string[]; allHref: string };
};

/** Pure. The gaps. */
export function buildGaps(facts: GapsFacts): GapsView {
  const slug = facts.community?.slug ?? null;
  const where = facts.community ? ` in ${facts.community.label}` : "";

  const idle = facts.people && facts.written ? facts.people.filter((p) => !facts.written!.has(p.id)) : [];
  const everyone = facts.people != null && facts.people.length > 0 && idle.length === facts.people.length;
  const openCount = (id: string): number => (facts.matching === "ready" ? (facts.openFor.get(id) ?? 0) : 0);
  const openWord = (id: string): string => {
    if (facts.matching !== "ready") return "Not counted";
    const n = openCount(id);
    return n ? `${countOf(n, "opportunity", "opportunities")} open for them` : "None in range";
  };
  const people: GapsView["people"] = {
    heading: everyone ? "Nobody has been written to yet" : "Nobody has written to them yet",
    rows: [...idle]
      // Whoever has the most open comes first: that is where a first message is most likely to land.
      .sort((a, b) => openCount(b.id) - openCount(a.id) || a.name.localeCompare(b.name))
      .map((p) => ({ id: p.id, name: p.name, href: personHref(p.id, slug), open: openWord(p.id) })),
    empty: facts.people == null ? "The directory could not be read." : facts.written == null ? "The messages on record could not be read, so nobody is listed." : !facts.people.length ? `Nobody is on file${where}.` : idle.length ? null : `Everyone${where} has a message from this office on record.`,
    note: facts.people && facts.written && idle.length ? "On record means a message sent from Prospera, or an answer someone logged. A message sent from your own mail and never logged is not known here." : null,
  };

  const w = facts.watched;
  const notes: string[] = [];
  if (w) {
    if (w.unassessed) notes.push(`${countOf(w.unassessed, "watched opportunity has", "watched opportunities have")} not been assessed yet. That is not the same as nobody in range.`);
    if (w.unknown) notes.push(`For ${countOf(w.unknown, "watched opportunity", "watched opportunities")}, who is in range could not be read.`);
  }
  const notices: GapsView["notices"] = {
    heading: "Opportunities with nobody in range",
    rows: (w?.nobody ?? []).map((n) => ({ id: n.id, title: n.title, href: opportunityHref(n.id, slug), why: `Assessed. Nobody${where} came out in range.`, date: n.date })),
    empty: !w ? "The watched opportunities could not be read." : facts.matching === "not_set_up" ? "Matching is not set up for this team, so nobody is in range for anything." : !w.total ? "This list is drawn from the opportunities this team is watching, and nothing is watched yet." : w.nobody.length ? null : `Every assessed opportunity this team is watching has someone${where} in range.`,
    notes: w && w.total ? [`Drawn from the ${countOf(w.total, "opportunity", "opportunities")} this team is watching.`, ...notes] : notes,
    allHref: oppAddress({ ...DEFAULT_REQUEST, view: "unmatched" }, slug),
  };
  return { view: "gaps", people, notices };
}

// ---------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------

/**
 * The map of everyone Atlas holds (owner's request, 2026-12-25): who
 * publishes with whom, as Atlas draws it. The facts are a pack worked out
 * from Prospera's copy of Atlas, and what this viewer may see and open
 * (`lib/orbit/connections`). `state` says why there is no map, where there
 * is none.
 */
export type ConnectionsFacts = Scope & {
  view: "connections";
  state: "ready" | "off" | "unavailable";
  pack: Pack | null;
  map: MapScope | null;
};

export type ConnectionsView = { view: "connections"; pack: Pack; map: MapScope; empty: null } | { view: "connections"; pack: null; map: null; empty: string };

/** The page's headline over the map of everyone. The other views share Landscape's own. */
export const CONNECTIONS_HEADLINE = "Who works with whom.";

export const CONNECTIONS_EMPTY = {
  off: "The Connections map is drawn from Atlas, and the Atlas pages are not switched on for this site.",
  unavailable: "Prospera’s copy of Atlas could not be read just now, so there is no map to draw. The other views do not depend on it.",
  nobody: "Atlas holds nobody yet, so there is no map to draw.",
} as const;

/** Pure. The map, or the sentence that stands in its place. */
export function buildConnections(facts: ConnectionsFacts): ConnectionsView {
  const none = (empty: string): ConnectionsView => ({ view: "connections", pack: null, map: null, empty });
  if (facts.state === "off") return none(CONNECTIONS_EMPTY.off);
  if (facts.state === "unavailable" || !facts.pack || !facts.map) return none(CONNECTIONS_EMPTY.unavailable);
  if (!facts.pack.people.length) return none(CONNECTIONS_EMPTY.nobody);
  return { view: "connections", pack: facts.pack, map: facts.map, empty: null };
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

export type LandscapeFacts = CommunityFacts | ThemesFacts | AwardsFacts | GapsFacts | ConnectionsFacts;

export type LandscapePage = {
  overline: string;
  headline: string;
  tabs: Array<{ view: LandscapeView; word: string; href: string; current: boolean }>;
  body: CommunityView | ThemesView | AwardsView | GapsView | ConnectionsView;
};

/** Pure. Landscape, for the view the facts were read for. */
export function buildLandscape(facts: LandscapeFacts): LandscapePage {
  const slug = facts.community?.slug ?? null;
  const body = facts.view === "community" ? buildCommunity(facts) : facts.view === "themes" ? buildThemes(facts) : facts.view === "awards" ? buildAwards(facts) : facts.view === "connections" ? buildConnections(facts) : buildGaps(facts);
  return {
    overline: `${ORBIT_LABELS.landscape} · ${facts.community?.label ?? "All communities"}`,
    headline: facts.view === "connections" ? CONNECTIONS_HEADLINE : "Where the gaps are.",
    tabs: LANDSCAPE_VIEWS.map((view) => ({ view, word: VIEW_WORD[view], href: landscapeHref(view, slug), current: view === facts.view })),
    body,
  };
}
