/**
 * Ahead (Insights spec, section 4). Pure: records in, a view out. No
 * Supabase, no clock.
 *
 * It answers one question: when would work have to start? It lists what is
 * not in motion, by the day it would start.
 *
 * A date, its working days and where outreach stands come from the functions
 * Today uses (`timingOf`, `standingReader`), so the two never disagree about
 * a notice. A start is the date less the usual run-up, which is a working
 * assumption and is always said with "usual" or "usually".
 *
 * A forecast never carries a fit: nobody is read against one.
 *
 * Renewals come from the same rule as the Briefing's Continuity finding
 * (`splitRenewals`), one row for each date. Nothing on record says whether a
 * renewal is being prepared, so they are never "in motion".
 */
import { addDays, calendarDaysBetween, countOf, shortDate, workingDaysBetween } from "@/lib/orbit/dates";
import { awardsKnown, buildBlindSpots, dateIn, fieldsIn, renewalHeadline, renewalStart, renewalWhy, renewRow, splitRenewals, hrefOf, monthsOn, movingNotices, noticeAside, noticeItems, noticeKey, NOT_READ_IN_FULL, peopleById, roleOf, slugOf, timeOf, splitFits, UNREAD, word, Word, type RenewalGroup, type RenewRow, type BlindSpot, type BriefingFacts, type BriefingPair, type NoticeMotion, type NoticeTime } from "@/lib/orbit/insights/briefing";
import { AHEAD_MONTHS, AXIS_BEFORE, DEFAULT_AHEAD_MONTHS, START_AMBER_WORKING_DAYS, START_JUST_PASSED, START_NEXT_MONTH, START_THIS_WEEK, START_THREE_MONTHS, STRIP_GAP, STRIP_LANES, YEAR_SHOWN_MONTHS } from "@/lib/orbit/insights/rules";
import type { ShelfKey } from "@/lib/orbit/insights/fields";
import { renewalDates } from "@/lib/orbit/insights/continuity";
import { isTeamAward } from "@/lib/orbit/insights/teams";
import { asideLine, settleReader, signatureOf, type AsideLine, type SetAside, type SettleReader, type SettleTarget } from "@/lib/orbit/insights/settle";
import { noticeFacts } from "@/lib/orbit/opportunity/model";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { isParentAnnouncement } from "@/lib/orbit/opportunities/parent";
import { ORBIT_ROOT, opportunityHref, withCommunity } from "@/lib/orbit/paths";
import { matchHref } from "@/lib/orbit/pipeline/model";
import { RUNUP_DAYS } from "@/lib/orbit/runup";
import { OPEN_STATES, STATE_WORD } from "@/lib/orbit/state";
import { orbitTier, type OrbitTier } from "@/lib/orbit/tiers";
import { standingReader, type TodayFacts } from "@/lib/orbit/today";
import { matchKey } from "@/lib/review/decisions";

// ---------------------------------------------------------------------------
// What the page can ask for. It lives in the address.
// ---------------------------------------------------------------------------

export type AheadMonths = (typeof AHEAD_MONTHS)[number];
export const AHEAD_GROUPINGS = ["start", "community", "field", "funder"] as const;
export type AheadGrouping = (typeof AHEAD_GROUPINGS)[number];
export const GROUPING_WORD: Record<AheadGrouping, string> = { start: "By start date", community: "By community", field: "By field", funder: "By funder" };
export type AheadRequest = { months: AheadMonths; group: AheadGrouping; motion: boolean };
export const DEFAULT_AHEAD: AheadRequest = { months: DEFAULT_AHEAD_MONTHS, group: "start", motion: false };

const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

/** Pure. What an address asks for. Anything outside the lists is the default. */
export function readAheadRequest(params: Record<string, string | string[] | undefined> | null | undefined): AheadRequest {
  const months = Number(one(params?.months));
  const group = one(params?.group);
  return {
    months: (AHEAD_MONTHS as readonly number[]).includes(months) ? (months as AheadMonths) : DEFAULT_AHEAD_MONTHS,
    group: (AHEAD_GROUPINGS as readonly string[]).includes(group) ? (group as AheadGrouping) : "start",
    motion: one(params?.motion) === "1",
  };
}

/** Pure. The address of Ahead as asked for. A value at its default is left out. */
export function aheadHref(request: AheadRequest, slug: string | null): string {
  const query = new URLSearchParams({ view: "ahead" });
  if (request.months !== DEFAULT_AHEAD_MONTHS) query.set("months", String(request.months));
  if (request.group !== "start") query.set("group", request.group);
  if (request.motion) query.set("motion", "1");
  return withCommunity(`${ORBIT_ROOT}/landscape?${query.toString()}`, slug);
}

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------

export type InvolvedRow = {
  key: string;
  personId: string;
  opportunityId: string;
  name: string;
  /** Their evidence on this notice. Null for an invented person with no page. */
  href: string | null;
  role: string;
  tier: OrbitTier;
  /** "Not asked", or where they stand. */
  stands: string;
  canShortlist: boolean;
};

export type AheadRow = {
  id: string;
  title: string;
  href: string;
  /** "Application", "Letter of intent", "Team award", "Renewals" or "Forecast". */
  kind: string;
  line: string;
  /** The best fit among the people in range. Null on a forecast, which is read against nobody. */
  tier: OrbitTier | null;
  motion: boolean;
  /** The day to start by. Null on a forecast. */
  start: string | null;
  date: string;
  /** "Mar 5", "Dec 29 · internal deadline", "Expected Apr". */
  dateLabel: string;
  when: { main: string; sub: string | null; amber: boolean };
  /** Shares of the axis, from 0 to 1. `gone` is how far along it the run-up is already behind today. */
  bar: { from: number; gone: number | null } | null;
  at: number;
  why: string;
  people: InvolvedRow[];
  /** On renewals: who, and the tail of the bar from the renewal date to the last award's end. `ends` are the end dates inside the window. */
  renewal?: { people: RenewRow[]; tail: number; ends: number[] };
  /** On a forecast: whether this team watches it. Null when that could not be read. */
  watched?: boolean | null;
  /** What "Not pursuing" would set aside. Null in motion, and where nothing can be kept. */
  target: SettleTarget | null;
  /** Why a notice that was set aside is here again. */
  back: string | null;
};

export type AheadGroup = { key: string; title: string; note: string | null; /** "4", or "at least 4". */ count: string; folded: boolean; rows: AheadRow[] };

export type StripShape = { x: number; lane: number; tier: OrbitTier | null; motion: boolean; forecast: boolean; renewal?: boolean };
export type AheadAxis = { today: number; /** NIH's renewal dates in view. */ renewals: number[]; ticks: Array<{ x: number; label: string | null }> };

export type AheadView = {
  view: "ahead";
  headline: string;
  /** What passes if nothing changes. Null when it cannot be known. */
  sentence: string | null;
  unread: string[];
  windows: Array<{ months: AheadMonths; word: string; href: string; current: boolean }>;
  groupings: Array<{ group: AheadGrouping; word: string; href: string; current: boolean }>;
  /** The switch, and how many it would add. Null when that is not known in full. */
  motion: { on: boolean; count: number | null; href: string };
  axis: AheadAxis;
  strip: { marks: StripShape[]; more: Array<{ x: number; count: number }>; lanes: number; says: string };
  groups: AheadGroup[];
  /** Notices the team is not pursuing. They are in no group, count or mark. */
  asides: Array<AsideLine & { href: string }>;
  foot: string;
  blind: BlindSpot[];
};

export const NOTHING_TO_START = "Nothing needs starting in this view.";
export const AHEAD_FOOT = "A start date is the date less the usual run-up: 30 working days for a large application, 15 for a smaller one, 5 for a letter of intent. These are working assumptions, not measurements. Nothing here is a score.";
export const FORECAST_NOTE = "Dates are the sponsors’ estimates.";

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// ---------------------------------------------------------------------------
// What is listed (4.1)
// ---------------------------------------------------------------------------

/** Pure. Where outreach on each notice stands, by Today's own rule. */
export function motionsOf(facts: Pick<TodayFacts, "today" | "matches" | "pairs">): Map<string, NoticeMotion> {
  const { standingOf } = standingReader(facts);
  const queued = new Set(facts.matches.map((m) => m.opportunityId));
  return new Map(Array.from(new Set([...facts.pairs.map((p) => p.opportunityId), ...Array.from(queued)])).map((id) => {
    const { stage, standing } = standingOf(id);
    return [id, { stage, standing, queued: queued.has(id) }];
  }));
}

type Listed = { notice: CatalogNotice; time: NoticeTime; pairs: BriefingPair[]; motion: boolean; /** Not being pursued, on this team's word. */ aside: SetAside | null; back: string | null };

/** Whether the page can say who has been asked at all. Without it no notice is listed: calling one "nobody asked" would be a guess. */
export const canSay = (facts: BriefingFacts): boolean => Boolean(facts.people && facts.notices && facts.matching === "ready" && facts.standingRead && facts.motion);

/** Pure. The notices open with a date in the window and someone in scope in range, each in motion or not. */
export function listedAhead(facts: BriefingFacts, months: number): Listed[] {
  if (!canSay(facts)) return [];
  const people = peopleById(facts);
  const until = monthsOn(facts.today, months);
  const inRange = new Map<string, BriefingPair[]>();
  for (const p of facts.pairs) if (OPEN_STATES.has(p.state) && people.has(p.personId)) inRange.set(p.opportunityId, [...(inRange.get(p.opportunityId) ?? []), p]);
  const reader = settleReader(facts.settle);
  const moving = movingNotices(facts);
  const out: Listed[] = [];
  for (const [id, pairs] of Array.from(inRange)) {
    const notice = facts.notices!.get(id);
    const time = notice && timeOf(notice, facts, until);
    if (!notice || !time) continue;
    // Shortlisted is in motion too: someone chose a person for it. Today words such a notice "nobody asked", which is also so.
    const motion = moving.has(id);
    const { held, back } = motion ? { held: null, back: null } : noticeAside(facts, reader, id, time.date);
    out.push({ notice, time, pairs, motion, aside: held, back });
  }
  return out;
}

/** Pure. The forecasts the sponsor expects to open in the window. */
export function listedForecasts(facts: BriefingFacts, months: number): Array<{ notice: CatalogNotice; opens: string }> {
  const until = monthsOn(facts.today, months);
  return Array.from(facts.notices?.values() ?? []).flatMap((notice) => {
    const opens = notice.opens?.slice(0, 10);
    return notice.bucket === "forecasted" && opens && opens >= facts.today && opens <= until && !isParentAnnouncement(notice.title, notice.scope) ? [{ notice, opens }] : [];
  });
}

// ---------------------------------------------------------------------------
// The sentence (4.2). The Briefing says it too.
// ---------------------------------------------------------------------------

/** What of a person's own funding passes in the window. Empty where nothing does, or awards could not be read: the page says the second apart. */
function renewalLapses(facts: BriefingFacts, until: string): { parts: string[]; aside: boolean } {
  const { groups, past, held } = splitRenewals(facts);
  const people = groups.filter((g) => g.by.due <= until).reduce((n, g) => n + g.people.length, 0);
  const awards = past.filter((r) => r.at.last.end <= until).length;
  return {
    parts: [people ? `${word(people)} ${people === 1 ? "investigator passes" : "investigators pass"} the last renewal date without a gap` : null, awards ? `${word(awards)} ${awards === 1 ? "award ends" : "awards end"} before a renewal could start` : null].filter((p): p is string => p != null),
    aside: held.size > 0,
  };
}

/** Pure. "If nothing changes by Jun 21: twelve close fits pass unasked and nine dates pass with nobody asked or shortlisted." Null when what it counts could not be read. */
export function lapseSentence(facts: BriefingFacts, months: AheadMonths): string | null {
  if (!facts.people?.length) return null;
  const until = monthsOn(facts.today, months);
  const by = dateIn(until, facts.today, months);
  const renewals = renewalLapses(facts, until);
  if (!canSay(facts)) return renewals.parts.length ? `If nothing changes by ${by}: ${renewals.parts.join(" and ")}.${renewals.aside ? " What was set aside is left out." : ""}` : null;
  const { kept, aside } = splitFits(facts, { funder: null, months });
  const fits = kept.length;
  const listed = listedAhead(facts, months);
  const passing = listed.filter((l) => !l.motion && !l.aside);
  const dates = passing.length;
  const teams = passing.filter((l) => isTeamAward(l.notice.code, l.pairs.length)).length;
  const left = aside.length || renewals.aside || listed.some((l) => l.aside) ? " What was set aside is left out." : "";
  const n = (count: number) => `${facts.cutShort ? "at least " : ""}${word(count)}`;
  const parts = [
    fits ? `${n(fits)} close ${fits === 1 ? "fit passes" : "fits pass"} unasked` : null,
    dates ? `${n(dates)} ${dates === 1 ? "date passes" : "dates pass"} with nobody asked or shortlisted${teams ? (teams === dates ? ` (${dates === 1 ? "a team award" : "all team awards"})` : ` (${n(teams)} of them ${teams === 1 ? "a team award" : "team awards"})`) : ""}` : null,
    ...renewals.parts,
  ].filter((p): p is string => p != null);
  // With awards that could not be read, something may lapse that is not seen here.
  if (!parts.length) return facts.cutShort || facts.awards === null ? null : `Nothing in this view lapses by ${by}.${left}`;
  return `If nothing changes by ${by}: ${parts.length > 2 ? `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}` : parts.join(" and ")}.${left}`;
}

// ---------------------------------------------------------------------------
// The axis and the strip (4.3)
// ---------------------------------------------------------------------------

type Scale = Omit<AheadAxis, "renewals"> & { from: string; at: (iso: string) => number };

/** Pure. One axis for the strip and every bar: a little before today to the end of the window, with a line at each month. */
export function axisOf(today: string, months: number): Scale {
  const until = monthsOn(today, months);
  const span = calendarDaysBetween(today, until);
  const from = addDays(today, -Math.round(span * AXIS_BEFORE));
  const whole = calendarDaysBetween(from, until);
  const at = (iso: string) => Math.min(1, Math.max(0, calendarDaysBetween(from, iso) / whole));
  const every = months > 12 ? 3 : months > 6 ? 2 : 1;
  const ticks: AheadAxis["ticks"] = [];
  for (let d = monthsOn(`${from.slice(0, 7)}-01`, 1); d <= until; d = monthsOn(d, 1)) {
    const m = Number(d.slice(5, 7)) - 1;
    // A name too near the end has no room. The year stands on January.
    const label = m % every === 0 && at(d) < 0.95 ? (m === 0 ? `Jan ’${d.slice(2, 4)}` : MONTH[m]!) : null;
    ticks.push({ x: at(d), label });
  }
  return { from, at, today: at(today), ticks };
}

/** Pure. Each mark in the first lane where it touches nothing. Past the last lane a count stands for the rest, so none is dropped unsaid. */
export function lanesOf(marks: ReadonlyArray<Omit<StripShape, "lane">>): { marks: StripShape[]; more: Array<{ x: number; count: number }>; lanes: number } {
  const ends: number[] = [];
  const out: StripShape[] = [];
  const more: Array<{ x: number; count: number }> = [];
  for (const m of [...marks].sort((a, b) => a.x - b.x || Number(a.motion) - Number(b.motion) || Number(a.forecast) - Number(b.forecast))) {
    let lane = ends.findIndex((x) => m.x - x >= STRIP_GAP);
    if (lane < 0 && ends.length < STRIP_LANES) lane = ends.length;
    if (lane >= 0) {
      ends[lane] = m.x;
      out.push({ ...m, lane });
    } else {
      const last = more[more.length - 1];
      if (last && m.x - last.x < 2 * STRIP_GAP) last.count += 1;
      else more.push({ x: m.x, count: 1 });
    }
  }
  return { marks: out, more, lanes: ends.length };
}

// ---------------------------------------------------------------------------
// Rows (4.4)
// ---------------------------------------------------------------------------

const SIZE_WORD = { large: "An application this size", small: "An application this size", letter: "A letter of intent" } as const;

function whenOf(l: { motion: boolean; time: Pick<NoticeTime, "start"> }, facts: BriefingFacts, months: number): AheadRow["when"] {
  const { today, calendar } = facts;
  if (l.motion) return { main: "In motion", sub: null, amber: false };
  const { start } = l.time;
  const day = dateIn(start, today, months);
  const away = calendarDaysBetween(today, start);
  if (away > 0) {
    const working = workingDaysBetween(today, start, calendar);
    return { main: `Start by ${day}`, sub: `In ${countOf(working, "working day")}`, amber: working <= START_AMBER_WORKING_DAYS };
  }
  if (away >= -START_JUST_PASSED) return { main: "Start now", sub: `Usual start ${away === 0 ? "today" : day}`, amber: true };
  return { main: `Usual start ${day}`, sub: `${countOf(workingDaysBetween(start, today, calendar), "working day")} ago`, amber: true };
}

function whyOf(l: Listed, facts: BriefingFacts, months: number): string {
  const { date, internal, size, usual, start, working } = l.time;
  const due = internal ? `The internal deadline is ${dateIn(date, facts.today, months)}.` : `The ${size === "letter" ? "letter of intent" : "application"} is due ${dateIn(date, facts.today, months)}.`;
  const runup = `${SIZE_WORD[size]} usually takes ${usual} working days, which puts the start at ${dateIn(start, facts.today, months)}.`;
  const left = start < facts.today ? ` That day has passed, so what is left is ${working ? countOf(working, "working day") : "today"}.` : "";
  return `${due} ${runup}${left}`;
}

const TIER_ORDER = { strong: 0, moderate: 1 } as const;

const targetOf = (facts: BriefingFacts, id: string, date: string): SettleTarget | null => (facts.settle.state === "ready" ? { key: noticeKey(id), subject: null, signature: signatureOf(noticeItems(id, date)) } : null);

function noticeRow(l: Listed, facts: BriefingFacts, months: number, axis: Scale): AheadRow {
  const { today } = facts;
  const slug = slugOf(facts);
  const people = peopleById(facts);
  const { notice, time, pairs } = l;
  const strong = pairs.some((p) => p.tier === "strong");
  const kind = isTeamAward(notice.code, pairs.length) ? "Team award" : time.size === "letter" ? "Letter of intent" : "Application";
  const [sponsor] = noticeFacts(notice, { control: time.date, internal: time.internal, size: time.size, working: time.working, slack: time.slack }, today);
  const standing = l.motion ? (facts.motion?.get(notice.id)?.standing ?? null) : `${facts.cutShort ? "at least " : ""}${word(pairs.length)} ${pairs.length === 1 ? "person" : "people"} in range, nobody asked`;
  return {
    id: notice.id,
    title: notice.title,
    href: opportunityHref(notice.id, slug),
    kind,
    line: [kind, sponsor, standing].filter(Boolean).join(" · "),
    tier: orbitTier(strong ? "strong" : "moderate"),
    motion: l.motion,
    start: time.start,
    date: time.date,
    dateLabel: `${dateIn(time.date, today, months)}${time.internal ? " · internal deadline" : ""}`,
    when: whenOf(l, facts, months),
    bar: { from: axis.at(time.start), gone: !l.motion && time.start < today ? axis.at(time.date < today ? time.date : today) : null },
    at: axis.at(time.date),
    why: whyOf(l, facts, months),
    target: l.motion ? null : targetOf(facts, notice.id, time.date),
    back: l.back,
    people: [...pairs]
      .sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || people.get(a.personId)!.name.localeCompare(people.get(b.personId)!.name))
      .map((p): InvolvedRow => {
        const person = people.get(p.personId)!;
        return {
          key: matchKey(notice.id, p.personId),
          personId: p.personId,
          opportunityId: notice.id,
          name: person.name,
          href: hrefOf(person, slug) && matchHref(notice.id, p.personId, slug),
          role: roleOf(person, facts),
          tier: orbitTier(p.tier),
          stands: p.state === "new" ? "Not asked" : STATE_WORD[p.state],
          canShortlist: p.state === "new",
        };
      }),
  };
}

/** Pure. The people who share a last renewal date without a gap, as one row. */
function renewalRow(g: RenewalGroup, back: ReadonlyMap<string, string>, facts: BriefingFacts, months: number, axis: Scale): AheadRow {
  const { today } = facts;
  const { due } = g.by;
  const start = renewalStart(g.by, facts);
  const names = g.people.map((r) => r.person.name);
  const day = dateIn(start, today, months);
  const working = workingDaysBetween(today, due, facts.calendar);
  const ends = g.people.map((r) => r.at.last.end).sort();
  return {
    id: `renewal:${due}`,
    title: renewalHeadline(g, facts, months).replace(/\.$/, ""),
    href: withCommunity(`${ORBIT_ROOT}/landscape?lens=continuity${due > monthsOn(today, DEFAULT_AHEAD_MONTHS) ? "&months=12" : ""}`, slugOf(facts)),
    kind: "Renewals",
    line: ["Renewals", "NIH awards on record", names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(", ")].join(" · "),
    tier: null,
    motion: false,
    start,
    date: due,
    dateLabel: dateIn(due, today, months),
    when: whenOf({ motion: false, time: { start } }, facts, months),
    bar: { from: axis.at(start), gone: start < today ? axis.at(today) : null },
    at: axis.at(due),
    why: `${renewalWhy(g, facts, months)} ${SIZE_WORD.large} usually takes ${RUNUP_DAYS.large} working days, which puts the start at ${day}.${start < today ? ` That day has passed, so what is left is ${working ? countOf(working, "working day") : "today"}.` : ""}`,
    people: [],
    renewal: { people: g.people.map((r) => renewRow(r, facts, back)), tail: axis.at(ends[ends.length - 1]!), ends: ends.filter((e) => e <= monthsOn(today, months)).map(axis.at) },
    target: null,
    back: null,
  };
}

function forecastRow({ notice, opens }: { notice: CatalogNotice; opens: string }, back: string | null, facts: BriefingFacts, months: number, axis: Scale): AheadRow {
  const m = Number(opens.slice(5, 7)) - 1;
  const year = opens.slice(0, 4);
  const [sponsor] = noticeFacts(notice, { control: null, internal: false, size: "small", working: null, slack: null }, facts.today);
  return {
    id: notice.id,
    title: notice.title,
    href: opportunityHref(notice.id, slugOf(facts)),
    kind: "Forecast",
    line: ["Forecast", sponsor, "not open yet"].join(" · "),
    tier: null,
    motion: false,
    start: null,
    date: opens,
    dateLabel: `Expected ${MONTH[m]}${months > YEAR_SHOWN_MONTHS ? ` ${year}` : ""}`,
    when: { main: "Nothing to start", sub: "Assessed when it opens", amber: false },
    bar: null,
    at: axis.at(opens),
    why: `The sponsor has said this is coming and has given ${MONTH_LONG[m]} ${year} as its estimate. Estimates move.`,
    people: [],
    target: targetOf(facts, notice.id, opens),
    back,
    watched: facts.watching ? facts.watching.has(notice.id) : null,
  };
}

// ---------------------------------------------------------------------------
// Groups (4.4)
// ---------------------------------------------------------------------------

export const START_GROUPS = [
  { key: "week", title: "Start this week", note: "The usual run-up begins now, or began a few days ago." },
  { key: "month", title: "Start in the next month", note: "Starting by the day shown leaves the usual run-up." },
  { key: "past", title: "Past its usual start", note: "What is left is short of the usual run-up. Some can still be done, and each is a choice." },
  { key: "quarter", title: "Start in the next three months", note: "Starting by the day shown leaves the usual run-up." },
  { key: "later", title: "Later", note: "More than three months until the usual start." },
] as const;
export type StartGroup = (typeof START_GROUPS)[number]["key"];

/** Pure. Which group a start day falls in. */
export function startGroupOf(start: string, today: string): StartGroup {
  const days = calendarDaysBetween(today, start);
  if (days < -START_JUST_PASSED) return "past";
  if (days <= START_THIS_WEEK) return "week";
  if (days <= START_NEXT_MONTH) return "month";
  return days <= START_THREE_MONTHS ? "quarter" : "later";
}

const byStart = (a: AheadRow, b: AheadRow) => (a.start ?? a.date).localeCompare(b.start ?? b.date) || a.date.localeCompare(b.date) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);

function groupsOf(rows: readonly AheadRow[], facts: BriefingFacts, group: AheadGrouping): Array<Omit<AheadGroup, "count">> {
  if (group === "start") return START_GROUPS.map((g) => ({ ...g, folded: g.key === "later", rows: rows.filter((r) => startGroupOf(r.start!, facts.today) === g.key) }));
  if (group === "funder") {
    const of = (r: AheadRow) => (r.renewal ? "NIH" : facts.notices!.get(r.id)!.funder);
    return Array.from(new Set(rows.map(of))).sort((a, b) => a.localeCompare(b)).map((funder) => ({ key: `funder:${funder}`, title: funder, note: null, folded: false, rows: rows.filter((r) => of(r) === funder) }));
  }
  if (group === "field") {
    const f = fieldsIn(facts)!;
    const under = new Map<ShelfKey, AheadRow[]>();
    const open: AheadRow[] = [];
    const none: AheadRow[] = [];
    for (const r of rows) {
      const read = f.notices.get(r.id);
      const keys = new Set(r.renewal ? r.renewal.people.flatMap((p) => f.people.get(p.id)?.placed.map((x) => x.field) ?? []) : (read?.shelves ?? []));
      for (const key of Array.from(keys)) under.set(key, [...(under.get(key) ?? []), r]);
      if (!keys.size) (read?.kind === "any" ? open : none).push(r);
    }
    const nameOf = (key: ShelfKey) => f.names.get(key) ?? key;
    return [
      ...Array.from(under).sort((a, b) => nameOf(a[0]).localeCompare(nameOf(b[0]))).map(([key, mine]) => ({ key: `field:${key}`, title: nameOf(key), note: "A row is listed under each field it belongs to.", folded: false, rows: mine })),
      { key: "field:any", title: "Open to any subject", note: null, folded: false, rows: open },
      { key: "field:none", title: "No field on record", note: null, folded: false, rows: none },
    ];
  }
  const note = facts.communities.length > 1 ? "A row is listed under each community with someone in it." : null;
  const placed = new Set<string>();
  const out: Array<Omit<AheadGroup, "count">> = facts.communities.flatMap((c) => {
    if (!c.members) return [];
    const mine = rows.filter((r) => r.people.some((p) => c.members!.has(p.personId)) || r.renewal?.people.some((p) => c.members!.has(p.id)));
    mine.forEach((r) => placed.add(r.id));
    return [{ key: `community:${c.slug}`, title: c.label, note, folded: false, rows: mine }];
  });
  const unread = facts.communities.some((c) => !c.members);
  out.push({ key: "community:none", title: unread ? "Community could not be read" : "No community on record", note: null, folded: false, rows: rows.filter((r) => !placed.has(r.id)) });
  return out;
}

/** Pure. "Four things should start this week, and three more in the next month." */
export function aheadHeadline(counts: { week: number; month: number; past: number; rest: number }, atLeast = false): string {
  const { week, month, past, rest } = counts;
  const n = (count: number) => (atLeast ? `At least ${word(count)}` : Word(count));
  const things = (count: number) => (count === 1 ? "thing" : "things");
  if (week) return `${n(week)} ${things(week)} should start this week${month ? `, and ${atLeast ? "at least " : ""}${word(month)} more in the next month` : ""}.`;
  if (month) return `${n(month)} ${things(month)} should start in the next month.`;
  if (past) return `${n(past)} ${things(past)} ${past === 1 ? "is past its" : "are past their"} usual start.`;
  // With starts listed further on, "nothing in this view" would be untrue.
  return rest ? "Nothing needs starting in the next month." : NOTHING_TO_START;
}

/** Pure. Ahead, for one request. */
export function buildAhead(facts: BriefingFacts, asked: AheadRequest): AheadView {
  const { today } = facts;
  const byField = fieldsIn(facts) != null;
  // Without fields there is nothing to group by, so the page opens as it does by itself.
  const request: AheadRequest = asked.group === "field" && !byField ? { ...asked, group: "start" } : asked;
  const slug = slugOf(facts);
  const { months } = request;
  const axis = axisOf(today, months);
  const listed = listedAhead(facts, months);
  const reader: SettleReader = settleReader(facts.settle);
  const expected = listedForecasts(facts, months).map((f) => ({ ...f, ...noticeAside(facts, reader, f.notice.id, f.opens) }));
  const rows = listed.filter((l) => !l.aside).map((l) => noticeRow(l, facts, months, axis)).sort(byStart);
  const until = monthsOn(today, months);
  const renewing = splitRenewals(facts);
  const renewals = renewing.groups.filter((g) => g.by.due <= until).map((g) => renewalRow(g, renewing.back, facts, months, axis));
  const waiting = [...rows.filter((r) => !r.motion), ...renewals].sort(byStart);
  const moving = rows.filter((r) => r.motion).sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  const forecasts = expected.filter((f) => !f.held).map((f) => forecastRow(f, f.back, facts, months, axis)).sort(byStart);

  const asides = [...listed.map((l) => ({ notice: l.notice, by: l.aside })), ...expected.map((f) => ({ notice: f.notice, by: f.held }))].flatMap(({ notice, by }) => (by ? [{ ...asideLine(by, notice.title, today, "Not pursuing"), href: opportunityHref(notice.id, slug) }] : []));

  const empty = facts.people != null && facts.people.length === 0;
  const unread: string[] = [];
  if (empty) unread.push(facts.community?.slug ? UNREAD.nobody : "Nobody is on file yet.");
  if (!facts.people) unread.push(UNREAD.directory);
  if (facts.matching !== "ready") unread.push(UNREAD[facts.matching]);
  if (!facts.notices) unread.push(UNREAD.catalog);
  if (!facts.standingRead || !facts.motion) unread.push(UNREAD.standing);
  if (facts.cutShort) unread.push(UNREAD.cutShort);
  if (!facts.internal) unread.push(UNREAD.internal);
  if (facts.awards === null) unread.push(UNREAD.awards);
  if (facts.fields === null && asked.group === "field") unread.push(UNREAD.fields);
  if (facts.settle.state === "unread") unread.push(UNREAD.settle);

  const count = (n: number) => (facts.cutShort ? `at least ${n}` : String(n));
  const groups: AheadGroup[] = groupsOf(waiting, facts, request.group).filter((g) => g.rows.length).map((g) => ({ ...g, count: count(g.rows.length) }));
  if (request.motion && moving.length) groups.push({ key: "motion", title: "Already in motion", note: "Someone has been shortlisted or asked.", count: count(moving.length), folded: false, rows: moving });
  if (forecasts.length) groups.push({ key: "expected", title: "Expected, not yet open", note: FORECAST_NOTE, count: String(forecasts.length), folded: false, rows: forecasts });

  const of = (key: StartGroup) => waiting.filter((r) => startGroupOf(r.start!, today) === key).length;
  const counts = { week: of("week"), month: of("month"), past: of("past"), rest: of("quarter") + of("later") };
  const known = canSay(facts) && !facts.cutShort;
  const shown = [...waiting, ...(request.motion ? moving : []), ...forecasts];
  const strip = lanesOf(shown.map((r) => ({ x: r.at, tier: r.tier, motion: r.motion, forecast: r.kind === "Forecast", ...(r.renewal ? { renewal: true } : {}) })));
  const last = shown.map((r) => r.date).sort();

  return {
    view: "ahead",
    headline: !empty && !known && !(counts.week + counts.month + counts.past) && !(facts.cutShort && waiting.length) ? NOT_READ_IN_FULL : aheadHeadline(counts, !empty && !known),
    sentence: lapseSentence(facts, months),
    unread,
    windows: AHEAD_MONTHS.map((m) => ({ months: m, word: `${m} months`, href: aheadHref({ ...request, months: m }, slug), current: m === months })),
    groupings: AHEAD_GROUPINGS.filter((group) => group !== "field" || byField).map((group) => ({ group, word: GROUPING_WORD[group], href: aheadHref({ ...request, group }, slug), current: group === request.group })),
    motion: { on: request.motion, count: known || empty ? moving.length : null, href: aheadHref({ ...request, motion: !request.motion }, slug) },
    axis: { today: axis.today, ticks: axis.ticks, renewals: awardsKnown(facts) ? renewalDates(today, until).map(axis.at) : [] },
    strip: { ...strip, says: last.length ? `${countOf(last.length, "date")} from ${shortDate(last[0]!, today)} to ${shortDate(last[last.length - 1]!, today)}. Each is listed below.` : "No dates in view." },
    groups,
    asides,
    foot: AHEAD_FOOT,
    blind: buildBlindSpots(facts),
  };
}
