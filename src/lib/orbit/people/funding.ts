/**
 * The Funding and trials section of a person's profile (profile spec,
 * section 8). Pure: records in, a chart and two tables out. No database, no
 * network, no model.
 *
 *   - A person's own grants are drawn apart from the programs they help run.
 *     Which is which is `isSharedProgram`'s call, and which are still
 *     running is `ownFunding`'s: the header, the key facts and the People
 *     list ask the same two, so none of them can disagree with this page.
 *   - The gap after a grant ends is worked out only for an award that renews
 *     on NIH's R01 cycle (`RENEWABLE_TYPES`, as `ownFunding` reads it), from
 *     the dates in
 *     `nih-dates.ts`. Any other award gets no renewal date and no gap.
 *   - "Supports": an award or a trial says it supports a notice only where
 *     the stored answer for a notice in the person's list cites it, matched
 *     by NIH award number or trial number. Never by title.
 *
 * Every sentence is fixed words around a stored title, date or count.
 */
import { addDays, calendarDaysBetween } from "@/lib/orbit/dates";
import { sharedAward } from "@/lib/orbit/people/award-kind";
import { nextRenewal, type RenewalCycle } from "@/lib/orbit/people/nih-dates";
import { supportsBy, type ListedNotice, type Support } from "@/lib/orbit/people/papers";
import { ownFunding, ownFundingWords, wholeMonths, type OwnFunding } from "@/lib/orbit/people/profile";
import { RENEWAL_WINDOW_MONTHS, SOON_DAYS, SUPPORTS_SHOWN } from "@/lib/orbit/people/profile-rules";
import { ACTIVE_TRIAL, nextR01Date, runwayScale, RUNWAY_CAVEAT, type GrantRow, type ResearchView, type TrialRow } from "@/lib/orbit/people/research";

const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const yearOf = (iso: string): number => Number(iso.slice(0, 4));
const monthOf = (iso: string): number => Number(iso.slice(5, 7)) - 1;
const dayOf = (iso: string): number => Number(iso.slice(8, 10));
const isDay = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}/.test(s);
/** "Mar 31, 2027". */
const shortDay = (iso: string): string => `${SHORT[monthOf(iso)] ?? ""} ${dayOf(iso)}, ${yearOf(iso)}`;
/** "March 31, 2027". */
const fullDay = (iso: string): string => `${LONG[monthOf(iso)] ?? ""} ${dayOf(iso)}, ${yearOf(iso)}`;
/** "May 2031". */
const monthYear = (iso: string): string => `${LONG[monthOf(iso)] ?? ""} ${yearOf(iso)}`;
const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const listOf = (a: readonly string[], last = "and"): string => (a.length > 2 ? `${a.slice(0, -1).join(", ")} ${last} ${a[a.length - 1]}` : a.join(` ${last} `));

// ---------------------------------------------------------------------------
// The gap between a grant's end and a renewal's earliest start
// ---------------------------------------------------------------------------

export type RenewalGap = {
  /** Whole months without the grant, for the earliest start NIH gives and for the latest. Zero where a start comes on or before the day after the grant ends. */
  low: number;
  high: number;
  /** True where a start leaves some days without the grant, even if fewer than a month. */
  lowAny: boolean;
  highAny: boolean;
  /** The latest of the earliest starts: where the hatched bar ends. */
  latestStart: string;
  /** "A gap of 5 to 8 months, even if a March renewal is funded." */
  sentence: string;
};

const months = (n: number): string => (n < 1 ? "less than a month" : n === 1 ? "1 month" : `${n} months`);

/**
 * Pure. The time between the day a grant ends and the earliest a renewal
 * sent in for `cycle` can start, if it is funded. A grant pays through its
 * end date, and a renewal pays from its start date, so a start on the next
 * day leaves no gap. Where the earliest start comes before the grant ends,
 * there may be no gap, and the sentence says so.
 */
export function renewalGap(end: string, cycle: RenewalCycle): RenewalGap {
  const after = addDays(end, 1);
  const gaps = cycle.starts.map((start) => ({ any: calendarDaysBetween(after, start) > 0, months: start > after ? wholeMonths(after, start) : 0 }));
  const first = gaps[0]!;
  const last = gaps[gaps.length - 1]!;
  const funded = `a ${cycle.month} renewal is funded`;
  const sentence = !last.any
    ? `There may be no gap if ${funded}.`
    : !first.any
      ? `A gap of ${last.months < 1 ? months(0) : `up to ${months(last.months)}`}, or none, if ${funded}.`
      : first.months === last.months
        ? `A gap of ${months(last.months)}, even if ${funded}.`
        : first.months < 1
          ? `A gap of up to ${months(last.months)}, even if ${funded}.`
          : `A gap of ${first.months} to ${months(last.months)}, even if ${funded}.`;
  return { low: first.months, high: last.months, lowAny: first.any, highAny: last.any, latestStart: cycle.starts[cycle.starts.length - 1]!, sentence };
}

// ---------------------------------------------------------------------------
// A person's part in an award, and a trial's kind and status, in plain words
// ---------------------------------------------------------------------------

const AWARD_PART: Record<string, string> = {
  "Contact PI": "Lead investigator",
  "PI (not contact)": "One of several lead investigators",
  "Component Contact PI": "Leads one part",
};
/** Pure. Atlas's word for a person's part in an award, in plain words. A word that is not known is shown as Atlas has it. */
export const awardPartWord = (role: string): string => AWARD_PART[role] ?? role;

/** Pure. A trial's kind, from its phases: "Phase 1 and 2 trial", "Early phase 1 trial". "Study" where the registry gives no phase. */
export function trialKind(phases: readonly string[]): string {
  const early = phases.some((p) => /early/i.test(p));
  const numbers = Array.from(new Set(phases.flatMap((p) => (/early/i.test(p) ? [] : (p.match(/\d/g) ?? []))))).sort();
  if (numbers.length) return `Phase ${listOf(numbers)} trial`;
  return early ? "Early phase 1 trial" : "Study";
}

const TRIAL_STATUS: Record<string, string> = {
  RECRUITING: "Recruiting",
  NOT_YET_RECRUITING: "Not yet recruiting",
  ENROLLING_BY_INVITATION: "Enrolling by invitation",
  ACTIVE_NOT_RECRUITING: "Running, not recruiting",
  COMPLETED: "Finished",
  TERMINATED: "Stopped early",
  WITHDRAWN: "Withdrawn before it began",
  SUSPENDED: "Paused",
  UNKNOWN: "Status not known",
};
/** Pure. The registry's status in plain words. A status that is not known here is shown as the registry writes it, in lower case. */
export function trialStatusWord(status: string | null): string {
  if (!status) return "Not on record";
  const known = TRIAL_STATUS[status.trim().toUpperCase().replace(/[\s-]+/g, "_")];
  return known ?? `${status[0]!.toUpperCase()}${status.slice(1).toLowerCase().replaceAll("_", " ")}`;
}

/** Pure. "2010 to 2027", "Since 2025", "To 2013". Null where the registry gives neither date. */
export function trialYears(start: string | null, end: string | null): string | null {
  const from = start && /^\d{4}/.test(start) ? start.slice(0, 4) : null;
  const to = end && /^\d{4}/.test(end) ? end.slice(0, 4) : null;
  if (from && to) return from === to ? from : `${from} to ${to}`;
  return from ? `Since ${from}` : to ? `To ${to}` : null;
}

// ---------------------------------------------------------------------------
// The section
// ---------------------------------------------------------------------------

export type FundingBar = {
  key: string;
  title: string;
  /** "R01XX924001 · Lead investigator". Null where neither is on record. */
  meta: string | null;
  /** Where the bar ends, from 0 (the left of the chart) to 1. Null: the award is running with no end date on record, and no bar is drawn. */
  x: number | null;
  /** Their own, and ends within a year. */
  gold: boolean;
  /** Where the hatched bar ends: the latest of the earliest starts for a renewal. Null where no gap is drawn. */
  gapX: number | null;
  /** "Ends Mar 31, 2027. A gap of 5 to 8 months, even if a March renewal is funded." */
  note: string;
};

export type FundingNote = { id: "gap" | "bridge" | "unseen"; head: string; text: string };

export type AwardRow = {
  key: string;
  title: string;
  number: string | null;
  href: string | null;
  /** Said under the number of a center, a training program or a campus-wide program. */
  shared: boolean;
  part: string;
  years: string | null;
  /** "Ends March 31, 2027", "Ended February 2020", "Running, no end date on record". */
  ends: string;
  /** How the end date is set: gold for their own grant ending within a year, running for any other still running. */
  tone: "gold" | "running" | "ended";
  /** "Corrected by Maya, Dec 28", where the person changed it on their own record page. */
  corrected?: string;
  supports: Support[];
  supportsMore: number;
};

export type StudyRow = {
  nct: string;
  title: string;
  href: string | null;
  /** The person's part, as the registry writes it. Null where it gives none. */
  part: string | null;
  kind: string;
  years: string | null;
  status: string;
  running: boolean;
  /** "Corrected by Maya, Dec 28". See `AwardRow.corrected`. */
  corrected?: string;
  supports: Support[];
  supportsMore: number;
};

export type FundingView = {
  /** When the person's own grants end, in the same words as "Prospera's reading". */
  sentence: string;
  /** What is said of the programs they help run. Null where the sentence above names them, or none is running. */
  shared: string | null;
  /** Null: the awards are not loaded, or nothing is running to draw. */
  chart: {
    own: FundingBar[];
    /** Said in place of bars where no grant of their own is running. */
    ownNone: string | null;
    shared: FundingBar[];
    years: Array<{ year: number; x: number }>;
    today: { x: number; label: string };
    /** The next renewal date, or the next date for a new R01 where there is nothing to renew. */
    mark: { x: number; label: string; renewal: boolean };
    /** Which of the legend's entries apply. */
    legend: { gold: boolean; gap: boolean; shared: boolean };
  } | null;
  notes: FundingNote[];
  awards: { line: string; rows: AwardRow[] | null };
  trials: { line: string; rows: StudyRow[] | null };
};

const numbersOf = (g: Pick<GrantRow, "number" | "key">): string[] => [...(g.number ?? "").split("/"), g.key].map((n) => n.trim().toUpperCase()).filter(Boolean);

function supportsOf(by: ReadonlyMap<string, Support[]>, numbers: readonly string[]): { supports: Support[]; supportsMore: number } {
  const seen = new Set<string>();
  const all: Support[] = [];
  for (const n of numbers)
    for (const s of by.get(n) ?? []) {
      if (seen.has(s.opportunityId)) continue;
      seen.add(s.opportunityId);
      all.push(s);
    }
  return { supports: all.slice(0, SUPPORTS_SHOWN), supportsMore: Math.max(0, all.length - SUPPORTS_SHOWN) };
}

/** Whether an own award's end falls inside the renewal window. */
const inWindow = (today: string, end: string): boolean => wholeMonths(today, end) <= RENEWAL_WINDOW_MONTHS;

/**
 * Pure. The Funding and trials section. `funding` is what `ownFunding` says
 * of the awards, passed in by a caller that has it already; it is worked out
 * here when it is not.
 */
export function buildFunding(input: { research: Pick<ResearchView, "grants" | "trials">; listed: readonly ListedNotice[]; firstName: string; today: string; funding?: OwnFunding; /** The page is the person's own: the words speak to them, and `firstName` is not used. */ you?: boolean }): FundingView {
  const { today } = input;
  const you = input.you === true;
  const first = you ? "you" : input.firstName;
  const grants = input.research.grants.rows;
  const funding = input.funding ?? ownFunding(grants, today);
  const words = ownFundingWords(first, funding, today, you);
  const byKey = new Map((grants ?? []).map((g) => [g.key, g] as const));
  const metaOf = (key: string): string | null => {
    const g = byKey.get(key);
    return g ? [g.number, g.roles.map(awardPartWord).join(", ")].filter(Boolean).join(" · ") || null : null;
  };

  // ---- The chart.
  const cycle = nextRenewal(today);
  const renewing = funding.renewable.length > 0;
  const renewableKeys = new Set(funding.renewable.map((g) => g.key));
  const gaps = new Map(funding.renewable.map((g) => [g.key, renewalGap(g.end, cycle)] as const));
  const markDay = renewing ? cycle.due : nextR01Date(today);
  const drawn = [...funding.running.map((g) => g.end), ...funding.shared.map((g) => g.end).filter(isDay), ...Array.from(gaps.values(), (g) => g.latestStart)];
  const { at, years } = runwayScale(drawn, today);

  const own: FundingBar[] = funding.running.map((g) => {
    const gap = gaps.get(g.key) ?? null;
    const other = !renewableKeys.has(g.key) && inWindow(today, g.end);
    const why = other ? (g.types.length === 1 ? ` No renewal date is given: ${g.types[0]} awards follow another NIH cycle.` : " No renewal date is given for this kind of award.") : "";
    return {
      key: g.key,
      title: g.title,
      meta: metaOf(g.key),
      x: at(g.end),
      gold: calendarDaysBetween(today, g.end) < SOON_DAYS,
      gapX: gap?.highAny ? at(gap.latestStart) : null,
      note: `Ends ${shortDay(g.end)}.${gap ? ` ${gap.sentence}` : why}`,
    };
  });
  const shared: FundingBar[] = funding.shared.map((g) => ({ key: g.key, title: g.title, meta: metaOf(g.key), x: g.end ? at(g.end) : null, gold: false, gapX: null, note: g.end ? `Runs to ${monthYear(g.end)}.` : "Running. No end date is on record." }));
  const chart: FundingView["chart"] =
    funding.loaded && (own.length || shared.length)
      ? {
          own,
          ownNone: own.length ? null : `No grant of ${you ? "your" : `${first}’s`} own is running with an end date on record.`,
          shared,
          years,
          today: { x: at(today), label: `Today, ${shortDay(today)}` },
          mark: { x: at(markDay), label: `${renewing ? "Next renewal date" : "Next date for a new R01"}, ${shortDay(markDay)}`, renewal: renewing },
          legend: { gold: own.some((b) => b.gold), gap: own.some((b) => b.gapX != null), shared: shared.length > 0 },
        }
      : null;

  // ---- The notes under it.
  const notes: FundingNote[] = [];
  const ending = funding.running.filter((g) => inWindow(today, g.end));
  if (renewing) {
    const startYears = Array.from(new Set(cycle.starts.map(yearOf)));
    const starts = startYears.length === 1 ? `${listOf(cycle.starts.map((s) => LONG[monthOf(s)]!), "or")} ${startYears[0]}` : listOf(cycle.starts.map(monthYear), "or");
    // "Still leaves" is said only where even the earliest start leaves a gap for some grant.
    const sure = Array.from(gaps.values()).some((g) => g.lowAny);
    const may = Array.from(gaps.values()).some((g) => g.highAny);
    notes.push({
      id: "gap",
      head: sure ? `A ${cycle.month} renewal still leaves a gap` : may ? `A ${cycle.month} renewal may still leave a gap` : `A ${cycle.month} renewal may leave no gap`,
      text: `If a renewal sent in by ${fullDay(cycle.due)} is funded, the earliest start NIH gives is ${starts}. Each gap is counted from the day the grant ends, and is written with its bar.`,
    });
  } else if (ending.length) {
    notes.push({ id: "gap", head: "No renewal date is given", text: "Only R01 and U01 renewals follow the dates used here. Other awards follow other NIH cycles, so no renewal date or gap is worked out for them." });
  }
  // Advice to the office on what to ask. The person knows their own bridge money.
  if (ending.length && !you) notes.push({ id: "bridge", head: "Ask about bridge money", text: "Carryover, an extension, or a renewal already in review." });
  if (funding.loaded) notes.push({ id: "unseen", head: "What this chart cannot see", text: `${RUNWAY_CAVEAT} No dollar amounts are held or shown.` });

  // ---- The awards.
  const awardSupports = supportsBy(input.listed, (n) => n.awards ?? []);
  const runningOwn = new Map(funding.running.map((g, i) => [g.key, i] as const));
  const runningShared = new Map(funding.shared.map((g, i) => [g.key, i] as const));
  // Their own running grants first, the first to end first; then the programs still running; then the rest, the latest to end first.
  const rank = (g: GrantRow): [number, number | string] => (runningOwn.has(g.key) ? [0, runningOwn.get(g.key)!] : runningShared.has(g.key) ? [1, runningShared.get(g.key)!] : [2, isDay(g.end) ? g.end.slice(0, 10) : ""]);
  const awardRows: AwardRow[] | null = grants
    ? [...grants]
        .sort((a, b) => {
          const [ga, va] = rank(a);
          const [gb, vb] = rank(b);
          if (ga !== gb) return ga - gb;
          if (typeof va === "number" && typeof vb === "number") return va - vb;
          return String(vb).localeCompare(String(va)) || a.title.localeCompare(b.title);
        })
        .map((g) => {
          const running = runningOwn.has(g.key) || runningShared.has(g.key);
          const end = isDay(g.end) ? g.end.slice(0, 10) : null;
          return {
            key: g.key,
            title: g.title,
            number: g.number,
            href: g.href && /^https:\/\//i.test(g.href) ? g.href : null,
            shared: sharedAward(g),
            part: g.roles.length ? g.roles.map(awardPartWord).join(", ") : "Not on record",
            years: g.years?.replace("–", " to ") ?? null,
            ends: running ? (end ? `Ends ${fullDay(end)}` : "Running, no end date on record") : end ? `Ended ${monthYear(end)}` : g.status === "ended" ? "Ended" : g.status === "active" ? "Active, no end date on record" : "Not on record",
            tone: running ? (runningOwn.has(g.key) && end != null && calendarDaysBetween(today, end) < SOON_DAYS ? "gold" : "running") : "ended",
            ...(g.corrected ? { corrected: g.corrected } : {}),
            ...supportsOf(awardSupports, numbersOf(g)),
          } satisfies AwardRow;
        })
    : null;
  const runningCount = funding.running.length + funding.shared.length;
  const awardsLine = grants == null ? `NIH awards are not loaded yet for ${first}. That is not the same as having none.` : grants.length ? `${count(grants.length, "NIH award")} on record, ${runningCount ? runningCount.toLocaleString("en-US") : "none"} still running by end date.` : "No NIH award on record.";

  // ---- The trials.
  const trialSupports = supportsBy(input.listed, (n) => n.trials ?? []);
  const trials = input.research.trials.rows;
  const isRunning = (t: TrialRow): boolean => t.status != null && ACTIVE_TRIAL.has(t.status);
  const studyRows: StudyRow[] | null = trials
    ? [...trials]
        .sort((a, b) => Number(isRunning(b)) - Number(isRunning(a)) || (b.start ?? "").localeCompare(a.start ?? "") || a.nct.localeCompare(b.nct))
        .map((t) => ({
          nct: t.nct,
          title: t.title,
          href: /^NCT\d+$/.test(t.nct) ? `https://clinicaltrials.gov/study/${t.nct}` : null,
          part: t.role?.trim() || null,
          kind: trialKind(t.phases),
          years: trialYears(t.start, t.end),
          status: trialStatusWord(t.status),
          running: isRunning(t),
          ...(t.corrected ? { corrected: t.corrected } : {}),
          ...supportsOf(trialSupports, [t.nct.trim().toUpperCase()]),
        }))
    : null;
  const runningTrials = studyRows?.filter((t) => t.running).length ?? 0;
  const trialsLine = trials == null ? `Clinical trials are not loaded yet for ${first}. That is not the same as having none.` : trials.length ? `${count(trials.length, "study", "studies")} on record, ${runningTrials ? runningTrials.toLocaleString("en-US") : "none"} still running by registry status.` : "No clinical trial on record.";

  return { sentence: words.own, shared: words.shared, chart, notes, awards: { line: awardsLine, rows: awardRows }, trials: { line: trialsLine, rows: studyRows } };
}
