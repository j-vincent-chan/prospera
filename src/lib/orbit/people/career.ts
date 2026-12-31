/**
 * The career line on a person's Overview (profile spec, section 9). Pure:
 * records in, a drawing and a list of the same facts out. No database, no
 * network, no model.
 *
 *   - One time axis, from the year of the first dated record to the year the
 *     last one ends (or this year, if that is later).
 *   - Papers are one dash each, stacked by year. Grants, shared programs and
 *     studies are bars over the years they ran.
 *   - "Read the record against" a notice lights exactly the records the
 *     stored answer for that notice cites: a paper by its PubMed number, an
 *     award by its NIH number, a study by its registry number. Never by
 *     title. Which records an answer cites was decided when the notice was
 *     read against the record, and is stored. Nothing here judges one.
 *
 * The same line is drawn on the person's own My research, spoken to them
 * (`you`). Only words change with it: what is drawn, where, and every count
 * are the same.
 *
 * Which awards are the person's own is `isSharedProgram`'s call, and which
 * are still running is `ownFunding`'s, as on Funding and trials.
 *
 * Every sentence is fixed words around a stored title, date or count.
 */
import type { Rgb } from "@/lib/orbit/atlas/geometry";
import { calendarDaysBetween } from "@/lib/orbit/dates";
import { awardTypesOf, sharedAward } from "@/lib/orbit/people/award-kind";
import { awardPartWord, trialStatusWord } from "@/lib/orbit/people/funding";
import type { ListedNotice } from "@/lib/orbit/people/papers";
import { ownFunding, type OwnFunding } from "@/lib/orbit/people/profile";
import { CAREER_DASHES_A_YEAR, CAREER_LANE_ROWS, CAREER_MIN_RECORDS, CAREER_NOTICES, SOON_DAYS } from "@/lib/orbit/people/profile-rules";
import type { RaiseView } from "@/lib/orbit/people/raise";
import { ACTIVE_TRIAL, type GrantRow, type ResearchView, type TrialRow } from "@/lib/orbit/people/research";

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const yearOf = (iso: string): number => Number(iso.slice(0, 4));
const isDay = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}/.test(s);
const shortDay = (iso: string): string => `${SHORT[Number(iso.slice(5, 7)) - 1] ?? ""} ${Number(iso.slice(8, 10))}, ${yearOf(iso)}`;
const monthYear = (iso: string): string => `${LONG[Number(iso.slice(5, 7)) - 1] ?? ""} ${yearOf(iso)}`;
const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------------------
// What is drawn
// ---------------------------------------------------------------------------

/** One paper: a dash in its year's stack. Its title and the person's part are read from the paper's own row, by PubMed number. */
export type CareerDash = {
  /** "p:{PubMed number}". */
  key: string;
  pmid: string;
  year: number;
  /** Its place in the year's stack, from the bottom. */
  i: number;
  themeK: number;
  led: boolean;
};

export type CareerLaneId = "own" | "programs" | "studies";

/** One grant, shared program or study: a bar over the years it ran. */
export type CareerBar = {
  /** "g:{award key}" or "t:{registry number}". */
  key: string;
  /** What is written on the bar: "R01 {title}". It is cut to fit where it is drawn. */
  label: string;
  title: string;
  /** "R01XX… · 2022 to August 2027 · Lead investigator". */
  meta: string;
  href: string | null;
  /** Where the bar starts and ends, from 0 (the left of the axis) to 1. Null: no date is on record, and it is listed and not drawn. */
  x0: number | null;
  x1: number | null;
  /** The row it is drawn in, from 0. A row past `CAREER_LANE_ROWS` is not drawn unless a chosen notice cites the bar. */
  row: number;
  /** A grant of the person's own, still running, that ends within a year. */
  gold: boolean;
};

export type CareerLane = {
  id: CareerLaneId;
  label: string;
  sub: string;
  /** Every bar with a date, in the order they start. */
  bars: CareerBar[];
  /** How many of them are past the last row drawn. */
  more: number;
};

export type CareerListItem = { key: string; kind: "Paper" | "Grant" | "Shared program" | "Study"; title: string; meta: string; href: string | null };

export type CareerView = {
  /** A drawing, or with fewer than `CAREER_MIN_RECORDS` dated records the list alone. */
  mode: "drawing" | "list";
  heading: string;
  sentence: string;
  /** Null where no record has a date. */
  axis: { first: number; last: number; ticks: number[]; today: { x: number; label: string } } | null;
  papers: { label: string; sub: string; dashes: CareerDash[]; /** The most papers in one year. */ max: number };
  /** The lanes with something to draw, in order: the person's own grants, shared programs, studies. */
  lanes: CareerLane[];
  /** The themes the dashes are coloured by, with how many dashes each has. `rgb` null: not grouped into a theme. */
  legend: Array<{ k: number; name: string; rgb: Rgb | null; count: number }>;
  /** A gold bar is drawn, and the legend says what gold means. */
  gold: boolean;
  /** What is said under the drawing about what it leaves out. */
  notes: string[];
  /** The notices "Read the record against" offers, in the order of the person's list. */
  offered: Array<{ opportunityId: string; title: string }>;
  /** For every notice in the person's list, the keys of the marks its stored answer cites. */
  lit: Record<string, string[]>;
  /** The same facts in words: papers by year, then every grant, program and study. */
  list: {
    years: Array<{ year: number; papers: number; led: number }>;
    items: CareerListItem[];
    /** In the list alone: how many papers there are beyond the ones named. */
    papersMore: number;
  };
  /** How many records have a date. */
  dated: number;
};

/** Pure. How tall the papers lane is and how tall each dash, in pixels, for the busiest year. A year with more than `CAREER_DASHES_A_YEAR` papers has its dashes shrunk to fit the same lane. */
export function dashSize(max: number): { lane: number; pitch: number; height: number } {
  const PITCH = 7;
  const lane = Math.max(8, Math.min(max, CAREER_DASHES_A_YEAR)) * PITCH;
  const pitch = max > CAREER_DASHES_A_YEAR ? lane / max : PITCH;
  const height = pitch >= 6 ? pitch - 2 : pitch >= 3 ? pitch - 1 : Math.max(1, pitch * 0.7);
  return { lane, pitch, height };
}

/**
 * Pure. Rows for bars that overlap in time: each bar, in the order given,
 * takes the first row where it touches no bar already there. The order is
 * the priority: what comes first is drawn highest.
 */
export function packRows(spans: ReadonlyArray<{ x0: number; x1: number }>): number[] {
  const MIN = 0.012;
  const GAP = 0.004;
  const rows: Array<Array<[number, number]>> = [];
  return spans.map((s) => {
    const a = s.x0 - GAP;
    const b = Math.max(s.x1, s.x0 + MIN) + GAP;
    let r = rows.findIndex((row) => row.every(([c, d]) => b <= c || a >= d));
    if (r < 0) {
      r = rows.length;
      rows.push([]);
    }
    rows[r]!.push([a, b]);
    return r;
  });
}

/**
 * Pure. The bars of one lane that are drawn, each with the row to draw it
 * in: the first `CAREER_LANE_ROWS` rows, and below them any bar a chosen
 * notice cites that would otherwise be left out, so what is cited can always
 * be seen.
 */
export function shownBars(lane: Pick<CareerLane, "bars">, lit: ReadonlySet<string> | null): { bars: Array<CareerBar & { at: number }>; rows: number } {
  const first = lane.bars.filter((b) => b.row < CAREER_LANE_ROWS).map((b) => ({ ...b, at: b.row }));
  const extra = lit ? lane.bars.filter((b) => b.row >= CAREER_LANE_ROWS && lit.has(b.key)) : [];
  const rows = packRows(extra.map((b) => ({ x0: b.x0 ?? 0, x1: b.x1 ?? 0 })));
  const base = first.length ? Math.max(...first.map((b) => b.at)) + 1 : 0;
  const more = extra.map((b, i) => ({ ...b, at: base + rows[i]! }));
  const all = [...first, ...more];
  return { bars: all, rows: all.length ? Math.max(...all.map((b) => b.at)) + 1 : 0 };
}

/** Pure. What is said when a notice is chosen: how many marks in the drawing its stored answer cites. */
export function litSentence(n: number): string {
  if (!n) return "The stored answer for this notice cites no record in the drawing.";
  return `The stored answer for this notice cites ${count(n, "record")} in the drawing. ${n === 1 ? "It is" : "They are"} outlined above, and what the answer rests on is listed below.`;
}

/**
 * Pure. The notices "Read the record against" offers: the ones each group
 * under "What to raise" shows first, in the list's order, then the rest, at
 * most `CAREER_NOTICES`.
 */
export function offeredNotices(raise: Pick<RaiseView, "groups" | "shown">, most: number = CAREER_NOTICES): string[] {
  const out: string[] = [];
  const add = (id: string) => {
    if (!out.includes(id)) out.push(id);
  };
  for (const g of raise.groups) for (const r of g.rows.slice(0, raise.shown)) add(r.opportunityId);
  for (const g of raise.groups) for (const r of g.rows.slice(raise.shown)) add(r.opportunityId);
  return out.slice(0, most);
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/** A registry date as a day: "2025-03" is the first of that month, "2025" the first of that year. Null where it is neither. */
function dayOf(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  if (/^\d{4}-\d{2}$/.test(v)) return `${v}-01`;
  if (/^\d{4}$/.test(v)) return `${v}-01-01`;
  return null;
}

type Span = { start: string; end: string };

/** The years an award ran: from its first funded year to its end date, or to the end of its last funded year where no end date is on record. Null where neither a year nor a date is on record. */
function grantSpan(g: GrantRow): Span | null {
  const years = (g.years ?? "").match(/\d{4}/g)?.map(Number) ?? [];
  if (g.lastYear != null) years.push(g.lastYear);
  const end = isDay(g.end) ? g.end.slice(0, 10) : years.length ? `${Math.max(...years)}-12-31` : null;
  if (!end) return null;
  const from = years.length ? Math.min(...years) : yearOf(end);
  const start = `${Math.min(from, yearOf(end))}-01-01`;
  return { start, end };
}

/** The years a study ran. One still running with no end date runs to today. Null where no date is on record. */
function trialSpan(t: TrialRow, today: string): Span | null {
  const start = dayOf(t.start);
  const end = dayOf(t.end);
  if (!start && !end) return null;
  const from = start ?? end!;
  const to = end ?? (t.status != null && ACTIVE_TRIAL.has(t.status) && today > from ? today : from);
  return { start: from, end: to < from ? from : to };
}

const spanWords = (s: Span): string => (yearOf(s.start) === yearOf(s.end) ? String(yearOf(s.start)) : `${yearOf(s.start)} to ${yearOf(s.end)}`);

/** Pure. The years an award ran, in words: "2023 to August 2027", or "No dates on record". */
export function awardWhen(g: GrantRow): string {
  const span = grantSpan(g);
  const ends = isDay(g.end) ? monthYear(g.end) : null;
  const from = span ? yearOf(span.start) : null;
  return from != null && ends ? `${from} to ${ends}` : span ? spanWords(span) : "No dates on record";
}

/** Pure. The years a study ran, in words: "2021 to 2026", or "No dates on record". */
export function trialWhen(t: TrialRow, today: string): string {
  const span = trialSpan(t, today);
  return span ? spanWords(span) : "No dates on record";
}

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------

const upper = (s: string): string => s.trim().toUpperCase();
/** The numbers an award can be cited by: each of its NIH numbers, and its key. */
const awardNumbers = (g: Pick<GrantRow, "number" | "key">): string[] => [...(g.number ?? "").split("/"), g.key].map(upper).filter(Boolean);

/**
 * Pure. The career line: every dated paper, grant, shared program and study
 * on one axis, the list of the same facts, and for each notice in the
 * person's list the marks its stored answer cites.
 *
 * `chosen` is the notice the address names. It is offered even where it is
 * not among the first few, as long as it is in the person's list.
 */
export function buildCareer(input: { research: Pick<ResearchView, "papers" | "research" | "grants" | "trials">; listed: readonly ListedNotice[]; offered: readonly string[]; chosen?: string | null; firstName: string; today: string; funding?: OwnFunding; /** The page is the person's own: the words speak to them, and `firstName` is not used. */ you?: boolean }): CareerView {
  const { research, today, you } = input;
  const first = input.firstName;
  const grants = research.grants.rows;
  const trials = research.trials.rows;
  const funding = input.funding ?? ownFunding(grants, today);

  // ---- Papers: the counted ones with a year, stacked by year in the order of the theme list.
  const themeOrder = new Map(research.research.rows.map((t, i) => [t.k, i] as const));
  const counted = research.papers.rows.filter((p) => !p.note);
  const datedPapers = counted.filter((p): p is typeof p & { year: number } => p.year != null && p.year > 1900);
  const byYear = new Map<number, typeof datedPapers>();
  for (const p of datedPapers) {
    const had = byYear.get(p.year);
    if (had) had.push(p);
    else byYear.set(p.year, [p]);
  }
  const dashes: CareerDash[] = [];
  const years: CareerView["list"]["years"] = [];
  for (const year of Array.from(byYear.keys()).sort((a, b) => a - b)) {
    const stack = [...byYear.get(year)!].sort((a, b) => (themeOrder.get(a.themeK) ?? 999) - (themeOrder.get(b.themeK) ?? 999) || Number(b.led) - Number(a.led) || a.pmid.localeCompare(b.pmid));
    stack.forEach((p, i) => dashes.push({ key: `p:${p.pmid}`, pmid: p.pmid, year, i, themeK: p.themeK, led: p.led }));
    years.push({ year, papers: stack.length, led: stack.filter((p) => p.led).length });
  }
  const max = years.length ? Math.max(...years.map((y) => y.papers)) : 0;

  // ---- Bars: what each is, and the years it ran.
  type Raw = { lane: CareerLaneId; key: string; label: string; title: string; meta: string; href: string | null; span: Span | null; running: boolean; gold: boolean; kind: CareerListItem["kind"]; cite: string[] };
  const soonOwn = new Set(funding.running.filter((g) => calendarDaysBetween(today, g.end) < SOON_DAYS).map((g) => g.key));
  const raw: Raw[] = [];
  for (const g of grants ?? []) {
    const shared = sharedAward(g);
    const span = grantSpan(g);
    const types = awardTypesOf(g.number).join("/");
    const when = awardWhen(g);
    raw.push({
      lane: shared ? "programs" : "own",
      key: `g:${g.key}`,
      label: types ? `${types} ${g.title}` : g.title,
      title: g.title,
      meta: [g.number, when, g.roles.map(awardPartWord).join(", ")].filter(Boolean).join(" · "),
      href: g.href,
      span,
      running: g.status !== "ended" && span != null && span.end >= today,
      gold: !shared && soonOwn.has(g.key),
      kind: shared ? "Shared program" : "Grant",
      cite: awardNumbers(g),
    });
  }
  for (const t of trials ?? []) {
    const span = trialSpan(t, today);
    raw.push({
      lane: "studies",
      key: `t:${t.nct}`,
      label: t.title,
      title: t.title,
      meta: [t.nct, trialWhen(t, today), trialStatusWord(t.status), t.role].filter(Boolean).join(" · "),
      href: /^NCT\d+$/i.test(t.nct) ? `https://clinicaltrials.gov/study/${t.nct}` : null,
      span,
      running: t.status != null && ACTIVE_TRIAL.has(t.status),
      gold: false,
      kind: "Study",
      cite: [upper(t.nct)],
    });
  }

  // ---- The axis: from the first dated record to the last end date, or this year.
  const startYears = [...years.map((y) => y.year), ...raw.flatMap((r) => (r.span ? [yearOf(r.span.start)] : []))];
  const endYears = [...years.map((y) => y.year), ...raw.flatMap((r) => (r.span ? [yearOf(r.span.end)] : []))];
  const dated = datedPapers.length + raw.filter((r) => r.span).length;
  const firstYear = startYears.length ? Math.min(...startYears) : null;
  const lastYear = firstYear != null ? Math.max(yearOf(today), ...endYears) : null;
  const n = firstYear != null && lastYear != null ? lastYear - firstYear + 1 : 1;
  // Every year takes the same width, so a paper's column and a bar's edge agree.
  const at = (iso: string): number => {
    const y = yearOf(iso);
    const days = calendarDaysBetween(`${y}-01-01`, iso);
    const inYear = calendarDaysBetween(`${y}-01-01`, `${y + 1}-01-01`);
    return Math.min(1, Math.max(0, (y - (firstYear ?? y) + days / inYear) / n));
  };
  const step = n <= 8 ? 1 : n <= 16 ? 2 : n <= 40 ? 5 : 10;
  const ticks: number[] = [];
  if (firstYear != null && lastYear != null) for (let y = firstYear; y <= lastYear + 1; y++) if (y % step === 0) ticks.push(y);

  // ---- Lanes: bars packed into rows. What is still running is placed first, then the most recent.
  const words: Record<CareerLaneId, [label: string, sub: string]> = {
    own: you ? ["Your own grants", "Money for your own research"] : [`${first}’s own grants`, "Money for their own research"],
    programs: ["Programs", you ? "Shared: you help run them" : `Shared: ${first} helps run them`],
    studies: ["Studies", "From the public registry"],
  };
  const lanes: CareerLane[] = [];
  for (const id of ["own", "programs", "studies"] as const) {
    const mine = raw.filter((r) => r.lane === id && r.span);
    if (!mine.length) continue;
    const order = [...mine].sort((a, b) => Number(b.running) - Number(a.running) || (a.running ? a.span!.end.localeCompare(b.span!.end) : b.span!.end.localeCompare(a.span!.end)) || a.title.localeCompare(b.title) || a.key.localeCompare(b.key));
    const spans = order.map((r) => ({ x0: at(r.span!.start), x1: at(r.span!.end) }));
    const rows = packRows(spans);
    const bars: CareerBar[] = order.map((r, i) => ({ key: r.key, label: r.label, title: r.title, meta: r.meta, href: r.href, x0: spans[i]!.x0, x1: spans[i]!.x1, row: rows[i]!, gold: r.gold }));
    bars.sort((a, b) => a.x0! - b.x0! || a.row - b.row || a.key.localeCompare(b.key));
    lanes.push({ id, label: words[id][0], sub: words[id][1], bars, more: bars.filter((b) => b.row >= CAREER_LANE_ROWS).length });
  }

  // ---- The legend: the themes of the dashes, in the order of the theme list.
  const perTheme = new Map<number, number>();
  for (const d of dashes) perTheme.set(d.themeK, (perTheme.get(d.themeK) ?? 0) + 1);
  const legend: CareerView["legend"] = research.research.rows.filter((t) => perTheme.has(t.k)).map((t) => ({ k: t.k, name: t.name, rgb: t.rgb, count: perTheme.get(t.k)! }));
  const listedThemes = new Set(legend.map((l) => l.k));
  const loose = dashes.filter((d) => !listedThemes.has(d.themeK)).length;
  if (loose) legend.push({ k: -1, name: "Not grouped", rgb: null, count: loose });

  // ---- What each notice's stored answer cites, as marks.
  const dashByPmid = new Map(dashes.map((d) => [d.pmid, d.key] as const));
  const barsByNumber = new Map<string, string[]>();
  for (const r of raw) {
    if (!r.span) continue;
    for (const number of r.cite) barsByNumber.set(number, [...(barsByNumber.get(number) ?? []), r.key]);
  }
  const lit: Record<string, string[]> = {};
  for (const notice of input.listed) {
    const keys = new Set<string>();
    for (const pmid of notice.pmids) {
      const key = dashByPmid.get(pmid.trim());
      if (key) keys.add(key);
    }
    for (const number of [...(notice.awards ?? []), ...(notice.trials ?? [])]) for (const key of barsByNumber.get(upper(number)) ?? []) keys.add(key);
    lit[notice.opportunityId] = Array.from(keys);
  }
  const titles = new Map(input.listed.map((l) => [l.opportunityId, l.title] as const));
  const offeredIds = input.offered.filter((id) => titles.has(id));
  if (input.chosen && titles.has(input.chosen) && !offeredIds.includes(input.chosen)) offeredIds.push(input.chosen);
  const offered = offeredIds.map((id) => ({ opportunityId: id, title: titles.get(id)! }));

  // ---- The same facts in words.
  const mode: CareerView["mode"] = dated >= CAREER_MIN_RECORDS ? "drawing" : "list";
  const PAPERS_NAMED = 12;
  const named = mode === "list" ? counted.slice(0, PAPERS_NAMED) : [];
  const items: CareerListItem[] = [
    ...named.map((p): CareerListItem => ({ key: `p:${p.pmid}`, kind: "Paper", title: p.title, meta: [p.year ?? "No year on record", p.theme].join(" · "), href: `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(p.pmid)}/` })),
    ...(["own", "programs", "studies"] as const).flatMap((id) => raw.filter((r) => r.lane === id).sort((a, b) => (b.span?.end ?? "").localeCompare(a.span?.end ?? "") || a.title.localeCompare(b.title)).map((r): CareerListItem => ({ key: r.key, kind: r.kind, title: r.title, meta: r.meta, href: r.href }))),
  ];

  // ---- What the drawing leaves out, said under it.
  const notes: string[] = [];
  const undatedPapers = counted.length - datedPapers.length;
  if (undatedPapers) notes.push(`${count(undatedPapers, "paper has", "papers have")} no year on record and ${undatedPapers === 1 ? "is" : "are"} not drawn.`);
  const undatedBars = raw.filter((r) => !r.span).length;
  if (undatedBars) notes.push(`${count(undatedBars, "award or study has", "awards and studies have")} no date on record. ${undatedBars === 1 ? "It is" : "They are"} in the list below.`);
  if (grants == null) notes.push(`NIH awards are not loaded yet for ${you ? "you" : "this person"}, so no grant is drawn. That is not the same as having none.`);
  if (trials == null) notes.push(`Clinical trials are not loaded yet for ${you ? "you" : "this person"}, so no study is drawn.`);

  const hasBars = lanes.length > 0;
  const sentence =
    mode === "list"
      ? dated
        ? `${you ? "You have" : `${first} has`} ${count(dated, "dated record")} ${you ? "on file" : "in Atlas"}, which is too few to draw. ${dated === 1 ? "It is" : "They are"} listed here.`
        : you
          ? "No dated paper, award or study of yours is on file."
          : `No dated paper, award or study is on record for ${first} in Atlas.`
      : `${datedPapers.length ? `Each dash is a paper, and the bright ones ${you ? "you" : first} led.` : `No dated paper is on record for ${you ? "you" : first}.`}${hasBars ? ` ${datedPapers.length ? "Below them are" : "These are"} the grants and studies from the same years.` : ""}${offered.length ? (you ? " Choose an opportunity to light up the records that connected you with it." : " Choose a notice to outline the records its stored answer cites.") : ""}`;

  return {
    mode,
    heading: you ? "Your career so far" : `${first}’s career on one line`,
    sentence,
    axis: firstYear != null && lastYear != null ? { first: firstYear, last: lastYear, ticks, today: { x: at(today), label: `Today, ${shortDay(today)}` } } : null,
    papers: { label: "Papers", sub: `${datedPapers.length.toLocaleString("en-US")}, by year`, dashes, max },
    lanes,
    legend,
    gold: lanes.some((l) => l.bars.some((b) => b.gold && b.row < CAREER_LANE_ROWS)),
    notes,
    offered,
    lit,
    list: { years: [...years].reverse(), items, papersMore: mode === "list" ? counted.length - named.length : 0 },
    dated,
  };
}
