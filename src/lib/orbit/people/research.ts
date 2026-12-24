/**
 * A person's research record as the Atlas-style People pages show it
 * (owner's request, 2026-12-24). Pure: records in, a page out. No Supabase,
 * no clock.
 *
 * The record has one shape and two possible sources:
 *
 *   - "atlas": the copy of Atlas's read-only share that Prospera keeps
 *     (`lib/atlas-share`). Atlas confirms the identity, accepts the papers
 *     and groups them into themes;
 *   - "prospera": Prospera's own records, for a person who is not in Atlas
 *     or is not linked to it yet. Verified papers stand in for accepted
 *     ones, and PubMed subject headings for themes. What only Atlas holds
 *     (education, methods, connections) is said to be not there.
 *
 * The page always says which one it is reading. Nothing here measures fit.
 */
import { geo, glyph, hexOf, PLAIN_GLYPH, themeRgb, type AtlasPaper, type AtlasTheme, type FingerprintPerson, type Rgb } from "@/lib/orbit/atlas/geometry";
import { netModel, surnameOf, type Net } from "@/lib/orbit/atlas/network";

export type ResearchSource = "atlas" | "prospera";

export type ResearchTheme = AtlasTheme & {
  /** The subjects that make the theme, most characteristic first. */
  subjects: readonly string[];
  methods: readonly string[];
  /** A paragraph on the theme, where the source wrote one. */
  summary: string | null;
};

export type ResearchPaper = AtlasPaper & {
  /** "First author", "Last author", "Sole author", "Co-author", "Group member", "Role unverified". */
  role: string;
  /** The subjects of its theme that this paper carries. */
  tags: readonly string[];
  /** A correction notice or a retracted paper is listed and left out of every count. */
  uncounted?: boolean;
};

export type EducationRow = { label: string | null; detail: string | null; organization: string | null; years: string | null; source: string };

export type GrantRow = {
  key: string;
  title: string;
  /** "2011–2013". */
  years: string | null;
  status: "active" | "ended" | "unknown";
  /** The project's end date, YYYY-MM-DD. */
  end: string | null;
  lastYear: number | null;
  roles: readonly string[];
  organization: string | null;
  href: string | null;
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
};

export type ResearchRecord = {
  source: ResearchSource;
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
  /** Null: the source does not hold education. Empty: it holds none for this person. */
  education: EducationRow[] | null;
  themes: ResearchTheme[];
  papers: ResearchPaper[];
  /** Null: not loaded yet, which is not the same as none. */
  grants: GrantRow[] | null;
  trials: TrialRow[] | null;
  /** The map around this person. Null where the source holds no connections. */
  net: { net: Net; me: number; hrefs: ReadonlyArray<string | null> } | null;
};

const ACTIVE_TRIAL = new Set(["RECRUITING", "NOT_YET_RECRUITING", "ENROLLING_BY_INVITATION", "ACTIVE_NOT_RECRUITING"]);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const monthYear = (iso: string): string => `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""} ${iso.slice(0, 4)}`.trim();
const listOf = (a: readonly string[]): string => (a.length > 2 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a.join(" and "));
const count = (n: number, one: string, many: string): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const NUM = ["No", "One", "Two", "Three", "Four", "Five"] as const;
const firstSentence = (t: string | null | undefined): string => /^.*?[.!?](?=\s|$)/.exec((t ?? "").trim())?.[0] ?? "";
const lower = (s: string): string => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);

// ---------------------------------------------------------------------------
// Funding runway
// ---------------------------------------------------------------------------

export type Runway = {
  /** Whole months from today to the latest end date among awards still running. Null when none is running or no date is on record. */
  months: number | null;
  /** "~14 mo", "None active", "Unknown". */
  value: string;
  /** "Latest NIH award ends Aug 2027 · Outreach recommended". */
  subtext: string;
  /** "Ends Aug 2027", "Ended Jun 2026". Null when no date is on record. */
  ends: string | null;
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
 * `grants` null means the awards were not loaded, which is "Unknown" and
 * never "None".
 */
export function fundingRunway(grants: ReadonlyArray<Pick<GrantRow, "end" | "status">> | null, today: string): Runway {
  if (grants == null) return { months: null, value: "Unknown", subtext: "NIH awards not loaded yet", ends: null, outreach: false, tone: "unknown" };
  const dated = grants.map((g) => g.end).filter((e): e is string => !!e && /^\d{4}-\d{2}-\d{2}/.test(e)).map((e) => e.slice(0, 10)).sort();
  const running = dated.filter((e) => e >= today);
  if (running.length) {
    const end = running[running.length - 1]!;
    const months = Math.max(0, (Number(end.slice(0, 4)) - Number(today.slice(0, 4))) * 12 + (Number(end.slice(5, 7)) - Number(today.slice(5, 7))) - (Number(end.slice(8, 10)) < Number(today.slice(8, 10)) ? 1 : 0));
    const soon = months <= 18;
    return { months, value: months < 1 ? "< 1 mo" : `~${months} mo`, subtext: `Latest NIH award ends ${monthYear(end)}${soon ? " · Outreach recommended" : ""}`, ends: `Ends ${monthYear(end)}`, outreach: soon, tone: soon ? "critical" : months <= 24 ? "warning" : "neutral" };
  }
  if (dated.length) return { months: null, value: "None active", subtext: `Latest NIH award ended ${monthYear(dated[dated.length - 1]!)} · Outreach recommended`, ends: `Ended ${monthYear(dated[dated.length - 1]!)}`, outreach: true, tone: "critical" };
  if (grants.some((g) => g.status === "active")) return { months: null, value: "Unknown", subtext: "An NIH award is active, with no end date on record", ends: null, outreach: false, tone: "unknown" };
  if (!grants.length) return { months: null, value: "None active", subtext: "No NIH award on record · Outreach recommended", ends: null, outreach: true, tone: "critical" };
  return { months: null, value: "Unknown", subtext: "No end date on record", ends: null, outreach: false, tone: "unknown" };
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
  /** One cell for each year from the first to the last: how strongly it is filled, 0 to 1. */
  strip: number[];
};

export type ConnectionRow = { index: number; name: string; href: string | null; line: string };

export type ResearchView = {
  source: ResearchSource;
  /** "Research record from Atlas, results of Dec 20, 2026." */
  sourceLine: string;
  /** Said on the tabs that only Atlas can fill, for a person who is not in Atlas. */
  notInAtlas: string | null;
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
    sentence: string;
    years: number[];
    rows: ThemeRow[];
    /** How many drawn papers the person led, and how many they did not. */
    who: { all: number; led: number; other: number };
    alt: string;
  };
  connections: {
    sentence: string;
    core: ConnectionRow[];
    fresh: ConnectionRow[];
    net: { net: Net; me: number; hrefs: ReadonlyArray<string | null> } | null;
    caption: string;
  };
  papers: { rows: Array<{ pmid: string; year: number | null; title: string; journal: string | null; theme: string; themeK: number; role: string; led: boolean; note: string | null }>; line: string };
  grants: { rows: GrantRow[] | null; line: string };
  trials: { rows: TrialRow[] | null; line: string };
};

export type ResearchFacts = { id: string; name: string; today: string; record: ResearchRecord };

const dayWords = (iso: string): string => `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;

/** Pure. A person's research pages from their record. */
export function buildResearch(facts: ResearchFacts): ResearchView {
  const { record, name } = facts;
  const last = surnameOf(name);
  const atlas = record.source === "atlas";
  const counted = record.papers.filter((p) => !p.uncounted);
  const fingerprint: FingerprintPerson = { id: facts.id, themes: record.themes, papers: counted };
  const G = geo(fingerprint);
  const accepted = counted.filter((p) => p.decision === "accept");
  const ledAll = accepted.filter((p) => p.led).length;
  const years = accepted.map((p) => p.year).filter((y): y is number => !!y);
  const firstYear = years.length ? Math.min(...years) : null;
  const lastYear = years.length ? Math.max(...years) : null;
  const paperWord = atlas ? "accepted" : "verified";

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
    { label: atlas ? "Accepted papers" : "Verified papers", value: accepted.length.toLocaleString("en-US"), big: true, tab: "papers" },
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
      return { k, name: t.name, rgb: t.rgb, other: !!t.other, papers: G.n[k]!, led: G.led[k]!, line: firstSentence(t.summary) || (t.subjects.length ? `${listOf(t.subjects.slice(0, 3))}.` : ""), strip: G.years.map((y) => G.cnt(k, y) / maxC) };
    });
  const namedRows = rows.filter((r) => !r.other);
  const researchSentence = !accepted.length
    ? `${name} has no ${paperWord} paper, so there is nothing to group into themes.`
    : !G.live.length
      ? `These ${paperWord} papers are not grouped into themes yet.`
      : `The work falls into ${(NUM[namedRows.length] ?? String(namedRows.length)).toLowerCase()} ${namedRows.length === 1 ? "theme" : "themes"}${namedRows.length ? `: ${listOf(namedRows.map((r) => lower(r.name)))}` : ""}.${rows.some((r) => r.other) ? " Papers outside them are grouped as other topics." : ""}`;
  const drawnLed = G.live.filter((p) => p.led).length;

  // ---- Connections
  let core: ConnectionRow[] = [];
  let fresh: ConnectionRow[] = [];
  let connSentence = atlas ? `Atlas holds no connections for ${last} yet.` : `Connections come from Atlas, and ${name} is not in Atlas yet.`;
  if (record.net) {
    const { net, me, hrefs } = record.net;
    const model = netModel(net, me);
    core = model.core.map(({ j, co }) => {
      const shared = model.pair(me, j)?.shared ?? [];
      return { index: j, name: net.people[j]!.name, href: hrefs[j] ?? null, line: `${count(co, "paper", "papers")} together${shared.length ? ` · both publish on ${listOf(shared.slice(0, 2).map(lower))}` : ""}` };
    });
    fresh = model.fresh.map(({ j, shared }) => ({ index: j, name: net.people[j]!.name, href: hrefs[j] ?? null, line: `Both publish on ${listOf(shared.slice(0, 3).map(lower))}` }));
    const others = net.people.length - 1;
    connSentence = `${last} has ${paperWord} papers with ${core.length} of the other ${count(others, "investigator", "investigators")} in Atlas.${fresh.length ? ` ${fresh.length} more share subjects with ${last} and have no joint paper.` : ""}`;
  }

  // ---- Papers, grants, trials
  const paperRows = [...record.papers]
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || b.pmid.localeCompare(a.pmid))
    .map((p) => ({ pmid: p.pmid, year: p.year, title: p.title, journal: p.journal, theme: p.k >= 0 && record.themes[p.k] ? record.themes[p.k]!.name : "Not grouped", themeK: p.k, role: p.role, led: p.led, note: p.uncounted ? "Not counted" : null }));
  const grants = record.grants;
  const lastFunded = grants?.map((g) => g.lastYear).filter((y): y is number => y != null).sort((a, b) => b - a)[0] ?? null;
  const trials = record.trials;
  const activeTrials = trials?.filter((t) => t.status != null && ACTIVE_TRIAL.has(t.status)).length ?? 0;
  const latestStart = trials?.map((t) => t.start?.slice(0, 4)).filter((y): y is string => !!y).sort().pop() ?? null;

  return {
    source: record.source,
    sourceLine: atlas ? `Research record from Atlas${record.asOf ? `, results of ${dayWords(record.asOf)}` : ""}. Atlas confirms the identity and accepts each paper.` : "Research record from Prospera’s own files: verified papers, grouped by PubMed subject headings.",
    notInAtlas: atlas ? null : `${name} is not in Atlas yet, so this comes from Prospera’s own records.`,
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
      overview: brief ? { text: brief, from: record.profile.briefSource === "profile" ? "From their UCSF profile" : record.profile.briefSource === "publications" ? "Written by Atlas from their accepted papers" : atlas ? "From Atlas" : "From the directory" } : null,
      worksOn,
      methods,
      recent,
    },
    research: {
      sentence: researchSentence,
      years: G.years,
      rows,
      who: { all: G.live.length, led: drawnLed, other: G.live.length - drawnLed },
      alt: `Fingerprint of ${name}. Each theme is a slice of the circle and each ring a year, oldest at the centre. The themes list gives the same information in text.`,
    },
    connections: { sentence: connSentence, core, fresh, net: record.net, caption: `The ring is ${last}. People who publish on similar subjects sit closer. Point size follows ${paperWord} papers.` },
    papers: { rows: paperRows, line: `${count(accepted.length, `${paperWord} paper`, `${paperWord} papers`)}${firstYear != null ? `, ${firstYear === lastYear ? firstYear : `${firstYear} to ${lastYear}`}` : ""}. ${ledAll.toLocaleString("en-US")} led as first or last author.` },
    grants: {
      rows: grants,
      line: grants == null ? "NIH awards are not loaded yet for this person. That is not the same as having none." : grants.length ? `${count(grants.length, "award family", "award families")}, ${active} active by project end date.${lastFunded != null ? ` Last funded in ${lastFunded}.` : ""}` : "No NIH award on record.",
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
  source: ResearchSource;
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
  runway: Runway;
};

/** Pure. What the list shows of a person, from their record. */
export function listResearch(id: string, record: ResearchRecord, communities: readonly string[], today: string): ListResearch {
  const person: FingerprintPerson = { id, themes: record.themes, papers: record.papers.filter((p) => !p.uncounted) };
  const G = geo(person);
  const accepted = person.papers.filter((p) => p.decision === "accept");
  const years = accepted.map((p) => p.year).filter((y): y is number => !!y);
  return {
    source: record.source,
    title: record.profile.title?.trim() || null,
    department: record.profile.department?.trim() || null,
    communities,
    themes: G.named.slice(0, 3).map((k) => ({ name: record.themes[k]!.name, hex: hexOf(record.themes[k]!.rgb) })),
    glyph: glyph(person),
    papers: accepted.length,
    years: years.length ? `${Math.min(...years)}–${Math.max(...years)}` : null,
    grants: record.grants ? record.grants.length : null,
    trials: record.trials ? record.trials.length : null,
    runway: fundingRunway(record.grants, today),
  };
}

/** A person the research record says nothing about: nothing is counted, and nothing is claimed. */
export const NO_RESEARCH: ListResearch = { source: "prospera", title: null, department: null, communities: [], themes: [], glyph: PLAIN_GLYPH, papers: null, years: null, grants: null, trials: null, runway: fundingRunway(null, "0000-00-00") };

/** Pure. The list's rows with each person's research beside them, and the words the search box reads widened to their themes. */
export function withResearch<R extends { id: string; hay: string }>(rows: readonly R[], research: ReadonlyMap<string, ListResearch>): Array<R & { research: ListResearch }> {
  return rows.map((r) => {
    const mine = research.get(r.id) ?? NO_RESEARCH;
    return { ...r, research: mine, hay: [r.hay, mine.title ?? "", mine.department ?? "", ...mine.communities, ...mine.themes.map((t) => t.name)].join(" ").toLowerCase() };
  });
}

export const PEOPLE_ORDERS = [
  ["office", "Needs this office first"],
  ["name", "Last name, A to Z"],
  ["runway", "Funding runway, shortest first"],
] as const;
export type PeopleOrder = (typeof PEOPLE_ORDERS)[number][0];

/** Pure. Where a runway falls when the list is put shortest first: nothing running, then by months, then the unknown. */
export const runwayRank = (r: Runway): number => (r.months != null ? 1 + r.months : r.value === "None active" ? 0 : 100000);

/** Pure. A list in the order asked for. "office" is the order the rows arrive in. */
export function orderPeople<R extends { name: string; research: ListResearch }>(rows: readonly R[], order: PeopleOrder): R[] {
  if (order === "name") return [...rows].sort((a, b) => surnameOf(a.name).localeCompare(surnameOf(b.name)) || a.name.localeCompare(b.name));
  if (order === "runway") return [...rows].sort((a, b) => runwayRank(a.research.runway) - runwayRank(b.research.runway) || a.name.localeCompare(b.name));
  return [...rows];
}

/** Pure. NIH award rows as award families: one for each project, with its years, its latest end date and whether it is still running. */
export function grantRowsFrom(
  rows: ReadonlyArray<{ project_num: string | null; project_title: string | null; org_name?: string | null; fiscal_year: number | string | null; start?: string | null; end?: string | null; role?: string | null }>,
  today: string,
  coreOf: (projectNum: string) => string,
): GrantRow[] {
  const by = new Map<string, { title: string | null; titleYear: number; first: number | null; last: number | null; end: string | null; org: string | null; roles: Set<string> }>();
  for (const r of rows) {
    const num = r.project_num?.trim();
    if (!num) continue;
    const key = coreOf(num);
    const fy = r.fiscal_year == null ? NaN : Number(r.fiscal_year);
    const y = Number.isFinite(fy) ? fy : null;
    const have = by.get(key) ?? { title: null, titleYear: -1, first: null, last: null, end: null, org: null, roles: new Set<string>() };
    if (y != null) {
      have.first = have.first == null ? y : Math.min(have.first, y);
      have.last = have.last == null ? y : Math.max(have.last, y);
    }
    const title = r.project_title?.trim();
    if (title && (y ?? 0) >= have.titleYear) {
      have.title = title;
      have.titleYear = y ?? 0;
    }
    const end = r.end && /^\d{4}-\d{2}-\d{2}/.test(r.end) ? r.end.slice(0, 10) : null;
    if (end && (!have.end || end > have.end)) have.end = end;
    if (r.org_name?.trim()) have.org = r.org_name.trim();
    if (r.role?.trim()) have.roles.add(r.role.trim());
    by.set(key, have);
  }
  const thisYear = Number(today.slice(0, 4));
  return Array.from(by.entries())
    .map(([key, g]): GrantRow => ({
      key,
      title: g.title ?? key,
      years: g.first == null ? null : g.first === g.last ? String(g.first) : `${g.first}–${g.last}`,
      status: g.end ? (g.end >= today ? "active" : "ended") : g.last != null ? (g.last >= thisYear - 1 ? "active" : "ended") : "unknown",
      end: g.end,
      lastYear: g.last,
      roles: Array.from(g.roles),
      organization: g.org,
      href: null,
    }))
    .sort((a, b) => (b.end ?? "").localeCompare(a.end ?? "") || (b.lastYear ?? 0) - (a.lastYear ?? 0) || a.title.localeCompare(b.title));
}

/** Pure. "Active to Jun 2027", "Ended Jun 2019", "Unknown". */
export const grantStatusWord = (g: Pick<GrantRow, "status" | "end">): string => (g.status === "unknown" ? "Unknown" : g.status === "active" ? (g.end ? `Active to ${monthYear(g.end)}` : "Active") : g.end ? `Ended ${monthYear(g.end)}` : "Ended");

// ---------------------------------------------------------------------------
// Prospera's own records, shaped as a research record
// ---------------------------------------------------------------------------

const ROLE_WORD: Record<string, string> = { first: "First author", last: "Last author", sole: "Sole author", corresponding: "Corresponding author", middle: "Co-author", consortium: "Group member" };
export const roleWord = (role: string | null | undefined): string => ROLE_WORD[(role ?? "").toLowerCase()] ?? "Role unverified";
export const ledRole = (role: string | null | undefined): boolean => ["first", "last", "sole"].includes((role ?? "").toLowerCase());

export type OwnPaper = { pmid: string; title: string | null; journal: string | null; year: number | null; position: string | null; /** The paper's main PubMed subject headings. */ majors: readonly string[] };

/**
 * Pure. Themes for a person who is not in Atlas: their most common main
 * subject headings, up to `max`, each paper in the first of them it carries,
 * and the rest in "Other topics". It is a stand-in, and the page says so.
 */
export function ownRecord(input: { papers: readonly OwnPaper[]; title: string | null; department: string | null; degrees: string | null; profileUrl: string | null; grants: GrantRow[] | null; trials: TrialRow[] | null; max?: number }): ResearchRecord {
  const tally = new Map<string, number>();
  for (const p of input.papers) for (const m of new Set(p.majors)) tally.set(m, (tally.get(m) ?? 0) + 1);
  const chosen = Array.from(tally.entries()).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, input.max ?? 4).map(([name]) => name);
  const themes: ResearchTheme[] = chosen.map((name, k) => ({ name, rgb: themeRgb(k), subjects: [name], methods: [], summary: null }));
  const otherAt = themes.length;
  let anyOther = false;
  const papers: ResearchPaper[] = input.papers.map((p) => {
    const at = chosen.findIndex((name) => p.majors.includes(name));
    if (at < 0) anyOther = true;
    return { pmid: p.pmid, title: p.title?.trim() || `PubMed ${p.pmid}`, journal: p.journal, year: p.year, k: at < 0 ? otherAt : at, led: ledRole(p.position), decision: "accept", role: roleWord(p.position), tags: p.majors.slice(0, 4) };
  });
  if (anyOther) themes.push({ name: "Other topics", rgb: [169, 180, 204], other: true, subjects: [], methods: [], summary: null });
  return {
    source: "prospera",
    asOf: null,
    profile: { degrees: input.degrees, title: input.title, department: input.department, brief: null, briefSource: null, profileUrl: input.profileUrl },
    education: null,
    themes,
    papers: anyOther ? papers : papers.map((p) => ({ ...p, k: p.k >= otherAt ? -1 : p.k })),
    grants: input.grants,
    trials: input.trials,
    net: null,
  };
}
