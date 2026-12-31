/**
 * A person's research record as the Atlas-style People pages show it
 * (owner's request, 2026-12-24). Pure: records in, a page out. No Supabase,
 * no clock.
 *
 * The record comes from Atlas and from nowhere else: Atlas confirms the
 * identity, accepts the papers and groups them into themes, and Prospera
 * keeps a copy of its read-only share (`lib/atlas-share`). A person Atlas
 * does not hold has no research record here, and their page says so.
 * `people/atlas-map.ts` shapes the copy's rows into this record.
 *
 * Nothing here measures fit.
 */
import { sharedAward } from "@/lib/orbit/people/award-kind";
import { geo, glyph, hexOf, type AtlasPaper, type AtlasTheme, type FingerprintPerson, type Rgb } from "@/lib/orbit/atlas/geometry";
import { addDays, calendarDaysBetween } from "@/lib/orbit/dates";
import { buildChapters, type ThemeChapter } from "@/lib/orbit/people/chapters";
import { nextNewDate } from "@/lib/orbit/people/nih-dates";
import { isPlace, placeLine, type ThemePlace } from "@/lib/orbit/people/places";
import { shownOverview } from "@/lib/orbit/people/research-overview";

export type ResearchTheme = AtlasTheme & {
  /** The subjects that make the theme, most characteristic first. */
  subjects: readonly string[];
  methods: readonly string[];
  /** A paragraph on the theme, where the source wrote one. */
  summary: string | null;
  /** The places its papers are about, the most papers first (`people/places.ts`). */
  places?: readonly ThemePlace[];
  /** The papers Atlas marks as typical of the theme, by PubMed number, in its order. */
  typical?: readonly string[];
  /** Atlas's plain description of a subject, by subject, where it wrote one. */
  notes?: Readonly<Record<string, string>>;
};

export type ResearchPaper = AtlasPaper & {
  /** "First author", "Last author", "Sole author", "Co-author", "Group member", "Role unverified". */
  role: string;
  /** The subjects of its theme that this paper carries. */
  tags: readonly string[];
  /** A correction notice or a retracted paper is listed and left out of every count. */
  uncounted?: boolean;
  /** "Corrected by Maya, Dec 28": the person changed this on their own record page, and Atlas has not taken it in yet. */
  corrected?: string;
};

export type EducationRow = { label: string | null; detail: string | null; organization: string | null; years: string | null; source: string };

export type GrantRow = {
  key: string;
  title: string;
  /** The award's NIH number without its year: "R01DK133645". A family with more than one has them all: "UG3DK142187 / UH3DK142187". Null where none is on record. */
  number: string | null;
  /** "2011–2013". */
  years: string | null;
  status: "active" | "ended" | "unknown";
  /** The project's end date, YYYY-MM-DD. */
  end: string | null;
  lastYear: number | null;
  roles: readonly string[];
  organization: string | null;
  href: string | null;
  /** How the person says the award should be counted, where they have said so on their own record page. It wins over the award's type (`sharedAward`). */
  counted?: "own" | "shared";
  /** "Corrected by Maya, Dec 28". See `ResearchPaper.corrected`. */
  corrected?: string;
};

export type TrialRow = {
  nct: string;
  title: string;
  /** As the registry writes it: RECRUITING, COMPLETED. */
  status: string | null;
  phases: readonly string[];
  start: string | null;
  end: string | null;
  role: string | null;
  sponsor: string | null;
  conditions: readonly string[];
  /** "Corrected by Maya, Dec 28". See `ResearchPaper.corrected`. */
  corrected?: string;
};

export type ResearchRecord = {
  /** What Atlas seeds this person's drawing with, so the fingerprint here is the one Atlas draws. */
  seed?: number;
  /** When the source last built its results, YYYY-MM-DD. */
  asOf: string | null;
  profile: {
    degrees: string | null;
    title: string | null;
    department: string | null;
    /** One or two sentences on the research, and whether they are the person's own words. */
    brief: string | null;
    briefSource: "profile" | "publications" | null;
    profileUrl: string | null;
  };
  education: EducationRow[] | null;
  themes: ResearchTheme[];
  papers: ResearchPaper[];
  /** Every subject heading of each paper, by PubMed number: all of them, where `tags` holds only those of the paper's own theme. A paper PubMed has not indexed has none. Read only to find the themes that share subjects (`chapters.ts`). */
  headings?: Readonly<Record<string, readonly string[]>>;
  /** What was written for a theme, by theme key (`theme-writeups.ts`), as stored. Checked against the papers where it is shown. Not from Atlas. */
  writeups?: Readonly<Record<string, unknown>>;
  /** The Research overview written for the person (`research-overview.ts`), as stored. Checked against the themes where it is shown. Not from Atlas. */
  overview?: unknown;
  /** Null: not loaded yet, which is not the same as none. */
  grants: GrantRow[] | null;
  trials: TrialRow[] | null;
};

/** The registry's words for a study that is still running. */
export const ACTIVE_TRIAL: ReadonlySet<string> = new Set(["RECRUITING", "NOT_YET_RECRUITING", "ENROLLING_BY_INVITATION", "ACTIVE_NOT_RECRUITING"]);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const monthYear = (iso: string): string => `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""} ${iso.slice(0, 4)}`.trim();
const listOf = (a: readonly string[]): string => (a.length > 2 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a.join(" and "));
const count = (n: number, one: string, many: string): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const NUM = ["No", "One", "Two", "Three", "Four", "Five"] as const;
const firstSentence = (t: string | null | undefined): string => /^.*?[.!?](?=\s|$)/.exec((t ?? "").trim())?.[0] ?? "";
/** A subject inside a sentence: "Islet repair" is "islet repair". A place keeps its capital: "Uganda". */
const lower = (s: string): string => (!isPlace(s) && /^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);

// ---------------------------------------------------------------------------
// Funding runway
// ---------------------------------------------------------------------------

export type Runway = {
  /** Whole months from today to the latest end date among the person's own awards still running. Null when none is running or no date is on record. */
  months: number | null;
  /** "~14 mo", "None active", "None of their own", "Unknown". */
  value: string;
  /** "Latest NIH award ends Aug 2027 · Outreach recommended". */
  subtext: string;
  /** "Ends Aug 2027", "Ended Jun 2026". Null when no date is on record. */
  ends: string | null;
  /** The shared programs still running, which the number leaves out: "Not counted: 2 shared programs, to Jun 2033". Null when there is none. */
  shared: string | null;
  outreach: boolean;
  /** 18 months or less, or nothing running: critical. 19 to 24: warning. */
  tone: "critical" | "warning" | "neutral" | "unknown";
};

/** What the runway cannot see, said wherever it is shown. */
export const RUNWAY_CAVEAT = "From NIH project end dates. Awards from other funders are not in the record, and a renewal may not be yet.";

/**
 * Pure. How long a person's NIH funding runs, from the end dates on record:
 * the tile the owner asked to have back, now read from real project end
 * dates and not from an assumed award length.
 *
 * Only the person's own awards count. A center, a training program or a
 * campus-wide program they help lead (`isSharedProgram`) is named beside the
 * number and never lengthens it: it does not pay for their research.
 *
 * `grants` null means the awards were not loaded, which is "Unknown" and
 * never "None".
 */
export function fundingRunway(grants: readonly RunwayAward[] | null, today: string): Runway {
  if (grants == null) return { months: null, value: "Unknown", subtext: "NIH awards not loaded yet", ends: null, shared: null, outreach: false, tone: "unknown" };
  const programs = grants.filter((g) => sharedAward(g) && g.status !== "ended" && (g.end == null ? g.status === "active" : g.end.slice(0, 10) >= today));
  const own = ownRunway(grants.filter((g) => !sharedAward(g)), today);
  if (!programs.length) return { ...own, shared: null };
  const last = programs.map((g) => g.end?.slice(0, 10)).filter((e): e is string => !!e).sort().pop();
  const shared = `Not counted: ${count(programs.length, "shared program", "shared programs")}${last ? `, to ${monthYear(last)}` : ""}`;
  if (own.months == null && own.tone === "critical") return { ...own, value: "None of their own", subtext: "No NIH award of their own is running · Outreach recommended", shared };
  return { ...own, shared };
}

/** What the runway reads of an award. Without a number it counts as the person's own. */
export type RunwayAward = Pick<GrantRow, "end" | "status" | "counted"> & { number?: string | null };

function ownRunway(grants: readonly RunwayAward[], today: string): Omit<Runway, "shared"> {
  const ends = (rows: readonly RunwayAward[]) => rows.map((g) => g.end).filter((e): e is string => !!e && /^\d{4}-\d{2}-\d{2}/.test(e)).map((e) => e.slice(0, 10)).sort();
  const dated = ends(grants);
  // An award the record calls ended is not running, whatever its last date says.
  const running = ends(grants.filter((g) => g.status !== "ended")).filter((e) => e >= today);
  if (running.length) {
    const end = running[running.length - 1]!;
    const months = Math.max(0, (Number(end.slice(0, 4)) - Number(today.slice(0, 4))) * 12 + (Number(end.slice(5, 7)) - Number(today.slice(5, 7))) - (Number(end.slice(8, 10)) < Number(today.slice(8, 10)) ? 1 : 0));
    const soon = months <= 18;
    return { months, value: months < 1 ? "< 1 mo" : `~${months} mo`, subtext: `Latest NIH award ends ${monthYear(end)}${soon ? " · Outreach recommended" : ""}`, ends: `Ends ${monthYear(end)}`, outreach: soon, tone: soon ? "critical" : months <= 24 ? "warning" : "neutral" };
  }
  if (dated.length) return { months: null, value: "None active", subtext: `Latest NIH award ended ${monthYear(dated[dated.length - 1]!)} · Outreach recommended`, ends: `Ended ${monthYear(dated[dated.length - 1]!)}`, outreach: true, tone: "critical" };
  if (grants.some((g) => g.status === "active")) return { months: null, value: "Unknown", subtext: "An NIH award is active, with no end date on record", ends: null, outreach: false, tone: "unknown" };
  if (!grants.length) return { months: null, value: "None active", subtext: "No NIH award on record · Outreach recommended", ends: null, outreach: true, tone: "critical" };
  if (grants.every((g) => g.status === "ended")) return { months: null, value: "None active", subtext: "Every NIH award on record has ended · Outreach recommended", ends: null, outreach: true, tone: "critical" };
  return { months: null, value: "Unknown", subtext: "No end date on record", ends: null, outreach: false, tone: "unknown" };
}

// ---------------------------------------------------------------------------
// Funding runway, drawn: one bar for each award still running
// ---------------------------------------------------------------------------

const GRANT_ROLE_WORD: Record<string, string> = { "PI (not contact)": "PI, not contact", "Component Contact PI": "Leads a component" };
/** Pure. Atlas's word for a person's part in an award, said plainly. */
export const grantRoleWord = (role: string): string => GRANT_ROLE_WORD[role] ?? role;

const fullDay = (iso: string): string => `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;

/** Pure. The next day NIH takes new R01 applications, on or after `today`. The dates themselves are in `nih-dates.ts`. */
export const nextR01Date = (today: string): string => nextNewDate(today);

export type RunwayBar = {
  key: string;
  title: string;
  /** "R01DK133645 · Contact PI". Null where neither is on record. */
  meta: string | null;
  /** A center, training program or campus-wide program: drawn, and not part of the runway's number. */
  shared: boolean;
  /** The project's end date, YYYY-MM-DD. */
  end: string;
  /** "Ends Dec 31, 2026" on the first bar, which says what the dates are; "Apr 30, 2027" after it. */
  label: string;
  /** Ends within a year of today. */
  soon: boolean;
  /** Where the bar ends, from 0 (the left of the chart) to 1. */
  x: number;
  /** Where its date is written: past the bar, and past the two marked days when the bar stops short of them. */
  labelX: number;
};

export type RunwayChart = {
  /** Awards still running, the first to end first. Empty when none is running with an end date on record. */
  bars: RunwayBar[];
  years: Array<{ year: number; x: number }>;
  today: { x: number; label: string };
  /** The next day NIH takes new R01 applications. */
  next: { x: number; label: string };
};

/**
 * Pure. The time a runway chart covers, and where a day falls on it from 0
 * (the left) to 1. The chart starts half a year back, so today is a line
 * with room on its left, and runs to the January after the last end date
 * (at least four years out, so one short award is not stretched across the
 * page). Both runway charts use it, so they are drawn to the same scale.
 */
export function runwayScale(ends: readonly string[], today: string): { at: (iso: string) => number; years: Array<{ year: number; x: number }> } {
  const from = addDays(today, -183);
  const lastYear = Math.max(Number(today.slice(0, 4)) + 3, ...ends.map((e) => Number(e.slice(0, 4))));
  const span = calendarDaysBetween(from, `${lastYear + 1}-01-01`);
  const at = (iso: string): number => Math.min(1, Math.max(0, calendarDaysBetween(from, iso) / span));
  const years: Array<{ year: number; x: number }> = [];
  for (let y = Number(from.slice(0, 4)) + 1; y <= lastYear + 1; y++) years.push({ year: y, x: at(`${y}-01-01`) });
  return { at, years };
}

/**
 * Pure. The runway as a chart: each NIH award still running, as a bar that
 * stops on the day the project ends. The chart starts half a year back, so
 * today is a line with room on its left, and runs to the January after the
 * last award ends (at least four years out, so one short award is not
 * stretched across the page).
 *
 * Null when the awards were not loaded, which is not the same as none.
 */
export function runwayChart(grants: readonly GrantRow[] | null, today: string): RunwayChart | null {
  if (grants == null) return null;
  // The same rule as the runway's number: an award the record calls ended is not running, whatever its last date says.
  const running = grants
    .filter((g) => g.status !== "ended" && !!g.end && /^\d{4}-\d{2}-\d{2}/.test(g.end) && g.end.slice(0, 10) >= today)
    .map((g) => ({ ...g, end: g.end!.slice(0, 10) }))
    .sort((a, b) => a.end.localeCompare(b.end) || a.title.localeCompare(b.title) || a.key.localeCompare(b.key));
  const { at, years } = runwayScale(running.map((g) => g.end), today);
  const next = nextR01Date(today);
  const withinYear = addDays(today, 365);
  return {
    bars: running.map((g, i) => ({
      key: g.key,
      title: g.title,
      meta: [g.number, g.roles.map(grantRoleWord).join(", "), sharedAward(g) ? "Shared program" : null].filter(Boolean).join(" · ") || null,
      shared: sharedAward(g),
      end: g.end,
      label: `${i === 0 ? "Ends " : ""}${fullDay(g.end)}`,
      soon: g.end <= withinYear,
      x: at(g.end),
      labelX: Math.max(at(g.end), g.end <= next ? at(next) : 0),
    })),
    years,
    today: { x: at(today), label: `Today, ${fullDay(today)}` },
    next: { x: at(next), label: `Next R01 date, ${fullDay(next)}` },
  };
}

// ---------------------------------------------------------------------------
// The person's page
// ---------------------------------------------------------------------------

export const PERSON_TABS = [
  ["summary", "Summary"],
  ["research", "Research"],
  ["connections", "Connections"],
  ["papers", "Papers"],
  ["grants", "Grants"],
  ["trials", "Trials"],
  ["recommendations", "Recommendations"],
] as const;
export type PersonTab = (typeof PERSON_TABS)[number][0];
/** Pure. The tab an address names; Summary for anything else. */
export const personTabOf = (value: string | string[] | null | undefined): PersonTab => {
  const v = Array.isArray(value) ? value[0] : value;
  return PERSON_TABS.find(([id]) => id === v)?.[0] ?? "summary";
};

export type GlanceItem = { label: string; value: string; /** A real number, set large. Words such as "Not loaded yet" are set smaller. */ big: boolean; tab: PersonTab };

export type ThemeRow = {
  k: number;
  name: string;
  rgb: Rgb;
  other: boolean;
  papers: number;
  led: number;
  /** The first sentence of the theme's summary, or its first subjects. */
  line: string;
  /** "Places: Nigeria (9 papers), Kenya (5), Uganda (4)", where its papers are about any. */
  places: string | null;
  /** One cell for each year from the first to the last: how strongly it is filled, 0 to 1. */
  strip: number[];
};

/** Where the Research overview's words are from: a model, the person's own UCSF profile, or Atlas. */
export type ResearchOverview = { text: string; source: "ai" | "profile" | "publications" | "atlas"; /** For a model's: what wrote it, and the day, as an ISO date. */ model?: string; on?: string };

export type ResearchView = {
  /** "Research record from Atlas, results of Dec 20, 2026." */
  sourceLine: string;
  /** "PhD". */
  degrees: string | null;
  roleLine: string | null;
  profileUrl: string | null;
  /** The paragraph under the name. */
  lead: string | null;
  fingerprint: FingerprintPerson;
  summary: {
    title: string | null;
    department: string | null;
    education: EducationRow[] | null;
    glance: GlanceItem[];
    runway: Runway;
    overview: { text: string; from: string } | null;
    worksOn: string[];
    methods: string[];
    recent: { sentence: string; latest: { year: number; title: string; pmid: string } | null } | null;
  };
  research: {
    /** The paragraph over the themes: a model's, where one was written and still fits the themes, and otherwise the record's own. Null where there is neither. */
    overview: ResearchOverview | null;
    sentence: string;
    /** "228 papers in four themes, 2001 to 2027", beside the heading. Empty where there is no theme. */
    count: string;
    years: number[];
    rows: ThemeRow[];
    /** Each theme of `rows` as a chapter, in the same order (`chapters.ts`). */
    chapters: ThemeChapter[];
    /** How many drawn papers the person led, and how many they did not. */
    who: { all: number; led: number; other: number };
    alt: string;
  };
  papers: { rows: Array<{ pmid: string; year: number | null; title: string; journal: string | null; theme: string; themeK: number; role: string; led: boolean; note: string | null; /** "Corrected by Maya, Dec 28", where the person changed it on their own record page. */ corrected?: string }>; line: string };
  grants: { rows: GrantRow[] | null; line: string; /** Null: the awards are not loaded yet. */ runway: RunwayChart | null };
  trials: { rows: TrialRow[] | null; line: string };
};

export type ResearchFacts = { id: string; name: string; today: string; record: ResearchRecord };

/** "Chen" from "Maya Chen", and "Bell" from "Bell, Theo". */
export const surnameOf = (name: string): string => (name.split(",")[0] ?? name).trim().split(/\s+/).pop() ?? name;

const dayWords = (iso: string): string => `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;

/** Pure. A person's research pages from their record. */
export function buildResearch(facts: ResearchFacts): ResearchView {
  const { record, name } = facts;
  const counted = record.papers.filter((p) => !p.uncounted);
  const fingerprint: FingerprintPerson = { id: facts.id, seed: record.seed, themes: record.themes, papers: counted };
  const G = geo(fingerprint);
  const accepted = counted.filter((p) => p.decision === "accept");
  const ledAll = accepted.filter((p) => p.led).length;
  const years = accepted.map((p) => p.year).filter((y): y is number => !!y);
  const firstYear = years.length ? Math.min(...years) : null;
  const lastYear = years.length ? Math.max(...years) : null;
  const paperWord = "accepted";

  // ---- Summary
  const named = G.named.map((k) => record.themes[k]!);
  const worksOn: string[] = [];
  for (const t of named) if (!worksOn.includes(t.name)) worksOn.push(t.name);
  for (const t of named) for (const s of t.subjects) if (worksOn.length < 5 && !worksOn.some((w) => w.toLowerCase() === s.toLowerCase())) worksOn.push(s);
  const methods: string[] = [];
  for (const t of named) for (const m of t.methods) if (methods.length < 5 && !methods.includes(m)) methods.push(m);

  let recent: ResearchView["summary"]["recent"] = null;
  if (lastYear != null) {
    const decade = Math.floor(lastYear / 10) * 10;
    const inPeriod = accepted.filter((p) => p.year != null && (decade < 2000 ? p.year < 2000 : p.year >= decade));
    const tally = new Map<string, number>();
    for (const p of inPeriod) for (const s of p.tags) tally.set(s, (tally.get(s) ?? 0) + 1);
    const top = Array.from(tally.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([s]) => lower(s));
    const newest = [...accepted].filter((p) => p.year != null).sort((a, b) => b.year! - a.year! || b.pmid.localeCompare(a.pmid))[0] ?? null;
    recent = {
      sentence: `${decade < 2000 ? "Before 2000" : `In the ${decade}s`}: ${count(inPeriod.length, `${paperWord} paper`, `${paperWord} papers`)}${top.length ? `, most often on ${listOf(top)}` : ""}.`,
      latest: newest ? { year: newest.year!, title: newest.title, pmid: newest.pmid } : null,
    };
  }

  const active = record.grants?.filter((g) => g.status === "active").length ?? 0;
  const glance: GlanceItem[] = [
    { label: "Accepted papers", value: accepted.length.toLocaleString("en-US"), big: true, tab: "papers" },
    { label: "Active years", value: firstYear != null ? (firstYear === lastYear ? String(firstYear) : `${firstYear}–${lastYear}`) : "No dated paper", big: firstYear != null, tab: "research" },
    { label: "Papers they led", value: ledAll.toLocaleString("en-US"), big: true, tab: "papers" },
    { label: "NIH award families", value: record.grants == null ? "Not loaded yet" : record.grants.length ? String(record.grants.length) : "None found", big: !!record.grants?.length, tab: "grants" },
    { label: "Clinical trials", value: record.trials == null ? "Not loaded yet" : record.trials.length ? String(record.trials.length) : "None found", big: !!record.trials?.length, tab: "trials" },
  ];

  const brief = record.profile.brief?.trim() || null;
  const topNames = named.slice(0, 3).map((t) => lower(t.name));
  const lead = brief ?? (topNames.length ? `Research focuses on ${listOf(topNames)}.` : null);

  // ---- Research
  const maxC = Math.max(1, ...G.th.flatMap((_, k) => G.years.map((y) => G.cnt(k, y))));
  const rows: ThemeRow[] = G.order
    .filter((k) => G.n[k]! > 0)
    .map((k) => {
      const t = record.themes[k]!;
      return { k, name: t.name, rgb: t.rgb, other: !!t.other, papers: G.n[k]!, led: G.led[k]!, line: firstSentence(t.summary) || (t.subjects.length ? `${listOf(t.subjects.slice(0, 3))}.` : ""), places: placeLine(t.name, t.places), strip: G.years.map((y) => G.cnt(k, y) / maxC) };
    });
  const namedRows = rows.filter((r) => !r.other);
  const researchSentence = !accepted.length
    ? `${name} has no ${paperWord} paper, so there is nothing to group into themes.`
    : !G.live.length
      ? `These ${paperWord} papers are not grouped into themes yet.`
      : `The work falls into ${(NUM[namedRows.length] ?? String(namedRows.length)).toLowerCase()} ${namedRows.length === 1 ? "theme" : "themes"}${namedRows.length ? `: ${listOf(namedRows.map((r) => lower(r.name)))}` : ""}.${rows.some((r) => r.other) ? " Papers outside them are grouped as other topics." : ""}`;
  const drawnLed = G.live.filter((p) => p.led).length;
  const inRows = rows.reduce((n, r) => n + r.papers, 0);
  const researchCount = rows.length ? `${count(inRows, "paper", "papers")} in ${(NUM[rows.length] ?? String(rows.length)).toLowerCase()} ${rows.length === 1 ? "theme" : "themes"}${G.years.length ? `, ${G.years[0] === G.years[G.years.length - 1] ? G.years[0] : `${G.years[0]} to ${G.years[G.years.length - 1]}`}` : ""}` : "";
  const written = shownOverview(record.overview, namedRows.map((r) => r.name));
  const researchOverview: ResearchOverview | null = written ? { text: written.text, source: "ai", model: written.model, on: written.on } : brief ? { text: brief, source: record.profile.briefSource ?? "atlas" } : null;

  // ---- Papers, grants, trials
  const paperRows = [...record.papers]
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || b.pmid.localeCompare(a.pmid))
    .map((p) => ({ pmid: p.pmid, year: p.year, title: p.title, journal: p.journal, theme: p.k >= 0 && record.themes[p.k] ? record.themes[p.k]!.name : "Not grouped", themeK: p.k, role: p.role, led: p.led, note: p.uncounted ? "Not counted" : null, ...(p.corrected ? { corrected: p.corrected } : {}) }));
  const grants = record.grants;
  const lastFunded = grants?.map((g) => g.lastYear).filter((y): y is number => y != null).sort((a, b) => b - a)[0] ?? null;
  const trials = record.trials;
  const activeTrials = trials?.filter((t) => t.status != null && ACTIVE_TRIAL.has(t.status)).length ?? 0;
  const latestStart = trials?.map((t) => t.start?.slice(0, 4)).filter((y): y is string => !!y).sort().pop() ?? null;

  return {
    sourceLine: `Research record from Atlas${record.asOf ? `, results of ${dayWords(record.asOf)}` : ""}. Atlas confirms the identity and accepts each paper.`,
    degrees: record.profile.degrees?.trim() || null,
    roleLine: [record.profile.title, record.profile.department].map((s) => s?.trim()).filter(Boolean).join(" · ") || null,
    profileUrl: record.profile.profileUrl,
    lead,
    fingerprint,
    summary: {
      title: record.profile.title?.trim() || null,
      department: record.profile.department?.trim() || null,
      education: record.education,
      glance,
      runway: fundingRunway(grants, facts.today),
      overview: brief ? { text: brief, from: record.profile.briefSource === "profile" ? "From their UCSF profile" : record.profile.briefSource === "publications" ? "Written by Atlas from their accepted papers" : "From Atlas" } : null,
      worksOn,
      methods,
      recent,
    },
    research: {
      overview: researchOverview,
      sentence: researchSentence,
      count: researchCount,
      years: G.years,
      rows,
      chapters: buildChapters(record, rows.map((r) => r.k)),
      who: { all: G.live.length, led: drawnLed, other: G.live.length - drawnLed },
      alt: `Fingerprint of ${name}. Each theme is a slice of the circle and each ring a year, oldest at the centre. The themes list gives the same information in text.`,
    },
    papers: { rows: paperRows, line: `${count(accepted.length, `${paperWord} paper`, `${paperWord} papers`)}${firstYear != null ? `, ${firstYear === lastYear ? firstYear : `${firstYear} to ${lastYear}`}` : ""}. ${ledAll.toLocaleString("en-US")} led as first or last author.` },
    grants: {
      rows: grants,
      line: grants == null ? "NIH awards are not loaded yet for this person. That is not the same as having none." : grants.length ? `${count(grants.length, "award family", "award families")}, ${active} active by project end date.${lastFunded != null ? ` Last funded in ${lastFunded}.` : ""}` : "No NIH award on record.",
      runway: runwayChart(grants, facts.today),
    },
    trials: {
      rows: trials,
      line: trials == null ? "Clinical trials are not loaded yet for this person. That is not the same as having none." : trials.length ? `${count(trials.length, "study", "studies")}, ${activeTrials} active by registry status.${latestStart ? ` Latest study start: ${latestStart}.` : ""}` : "No clinical trial on record.",
    },
  };
}

// ---------------------------------------------------------------------------
// The People list
// ---------------------------------------------------------------------------

/** What the list shows of one person's research. */
export type ListResearch = {
  title: string | null;
  department: string | null;
  communities: readonly string[];
  /** The largest named themes, largest first. */
  themes: ReadonlyArray<{ name: string; hex: string }>;
  /** The static ring: a CSS background. */
  glyph: string;
  /** Null: not counted. */
  papers: number | null;
  years: string | null;
  grants: number | null;
  trials: number | null;
  /** The last year an NIH award was funded, and the words to show where there is none. */
  lastFunded: string | null;
  lastFundedWord: string;
  runway: Runway;
};

/** Pure. What the list shows of a person, from their record. */
/** Pure. The list's "Last funded": the latest year among a person's awards. Not loaded is not the same as none. */
export function lastFundedOf(years: ReadonlyArray<number | null> | null): Pick<ListResearch, "lastFunded" | "lastFundedWord"> {
  if (years == null) return { lastFunded: null, lastFundedWord: "Not loaded yet" };
  const known = years.filter((y): y is number => y != null);
  return { lastFunded: known.length ? String(Math.max(...known)) : null, lastFundedWord: "None on record" };
}

export function listResearch(id: string, record: ResearchRecord, communities: readonly string[], today: string): ListResearch {
  const person: FingerprintPerson = { id, themes: record.themes, papers: record.papers.filter((p) => !p.uncounted) };
  const G = geo(person);
  const accepted = person.papers.filter((p) => p.decision === "accept");
  const years = accepted.map((p) => p.year).filter((y): y is number => !!y);
  return {
    title: record.profile.title?.trim() || null,
    department: record.profile.department?.trim() || null,
    communities,
    themes: G.named.slice(0, 3).map((k) => ({ name: record.themes[k]!.name, hex: hexOf(record.themes[k]!.rgb) })),
    glyph: glyph(person),
    papers: accepted.length,
    years: years.length ? `${Math.min(...years)}–${Math.max(...years)}` : null,
    grants: record.grants ? record.grants.length : null,
    trials: record.trials ? record.trials.length : null,
    ...lastFundedOf(record.grants ? record.grants.map((g) => g.lastYear) : null),
    runway: fundingRunway(record.grants, today),
  };
}

/** Pure. The list's rows with each person's research beside them (null for a person Atlas does not hold), and the words the search box reads widened to their themes. */
export function withResearch<R extends { id: string; hay: string }>(rows: readonly R[], research: ReadonlyMap<string, ListResearch>): Array<R & { research: ListResearch | null }> {
  return rows.map((r) => {
    const mine = research.get(r.id) ?? null;
    return mine ? { ...r, research: mine, hay: [r.hay, mine.title ?? "", mine.department ?? "", ...mine.communities, ...mine.themes.map((t) => t.name)].join(" ").toLowerCase() } : { ...r, research: null };
  });
}

export const PEOPLE_ORDERS = [
  ["office", "Needs this office first"],
  ["name", "Last name, A to Z"],
  ["runway", "Funding runway, shortest first"],
] as const;
export type PeopleOrder = (typeof PEOPLE_ORDERS)[number][0];

/** Pure. Where a runway falls when the list is put shortest first: nothing running, then by months, then the unknown. */
export const runwayRank = (r: Runway): number => (r.months != null ? 1 + r.months : r.tone === "critical" ? 0 : 100000);

/** Pure. A list in the order asked for. "office" is the order the rows arrive in. A person with no research record goes last by runway. */
export function orderPeople<R extends { name: string; research: ListResearch | null }>(rows: readonly R[], order: PeopleOrder): R[] {
  if (order === "name") return [...rows].sort((a, b) => surnameOf(a.name).localeCompare(surnameOf(b.name)) || a.name.localeCompare(b.name));
  const rank = (r: R) => (r.research ? runwayRank(r.research.runway) : 200000);
  if (order === "runway") return [...rows].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  return [...rows];
}

/** Pure. "Active to Jun 2027", "Ended Jun 2019", "Unknown". */
export const grantStatusWord = (g: Pick<GrantRow, "status" | "end">): string => (g.status === "unknown" ? "Unknown" : g.status === "active" ? (g.end ? `Active to ${monthYear(g.end)}` : "Active") : g.end ? `Ended ${monthYear(g.end)}` : "Ended");

// ---------------------------------------------------------------------------
// Authorship, in words
// ---------------------------------------------------------------------------

const ROLE_WORD: Record<string, string> = { first: "First author", last: "Last author", sole: "Sole author", middle: "Co-author", consortium: "Group member" };
/** Pure. Atlas's word for a person's place on a paper. */
export const roleWord = (role: string | null | undefined): string => ROLE_WORD[(role ?? "").toLowerCase()] ?? "Role unverified";
/** Pure. Led means first, last or sole author, as on Atlas's own page. */
export const ledRole = (role: string | null | undefined): boolean => ["first", "last", "sole"].includes((role ?? "").toLowerCase());
