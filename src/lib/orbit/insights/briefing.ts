/**
 * The Briefing (Insights spec, sections 2 and 3). Pure: records in, a view
 * out. No Supabase, no clock.
 *
 * Its unit is a finding: one sentence that says what may be missed, what it
 * rests on, who is in it, and one move. An absence in the record is not a
 * fact about the world, so three rules hold for everything here:
 *
 *   - every finding carries grades, and at least one line says what is not on
 *     record;
 *   - a source that could not be read removes a sentence. It never becomes a
 *     zero, and a read that came back full is "at least";
 *   - nothing is a score. Fit never decides the order of findings.
 *
 * Every sentence is fixed words around a counted number, a stored name or
 * title, or a date.
 */
import { addDays, calendarDaysBetween, countOf, shortDate, type HolidayCalendar } from "@/lib/orbit/dates";
import {
  ALSO_IN_RANGE_SHOWN,
  CLUSTER_MIN,
  DEFAULT_PERIOD_MONTHS,
  DOTS_MAX,
  LEAN_MIN_ASKS,
  LEAN_MIN_PEOPLE,
  LEAN_MIN_SHARE,
  LEAN_MIN_TOTAL,
  LEAN_TOP,
  NO_MESSAGE_MIN,
  PERIOD_MONTHS,
  ROWS_SHOWN,
  SHARE_WORDS,
  SHORT_RECORD_WEEKS,
  SOON_START_DAYS,
  UNASKED_MIN,
  YEAR_SHOWN_MONTHS,
} from "@/lib/orbit/insights/rules";
import { timingOf } from "@/lib/orbit/opportunity/model";
import { oppAddress } from "@/lib/orbit/opportunities/address";
import { listedOpen, type CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { factsLine } from "@/lib/orbit/opportunities/model";
import { isParentAnnouncement } from "@/lib/orbit/opportunities/parent";
import { DEFAULT_REQUEST } from "@/lib/orbit/opportunities/request";
import { ORBIT_ROOT, opportunityHref, personHref, withCommunity } from "@/lib/orbit/paths";
import { matchHref } from "@/lib/orbit/pipeline/model";
import { campusBlock, type CampusCheck, type PublishedOverlay } from "@/lib/orbit/opportunity/campus";
import { RUNUP_DAYS, startByOf, type RunupSize } from "@/lib/orbit/runup";
import { STATE_WORD, type OrbitState } from "@/lib/orbit/state";
import type { StripStage } from "@/lib/orbit/today";
import { numberWord } from "@/lib/orbit/today-words";
import { matchKey } from "@/lib/review/decisions";

// ---------------------------------------------------------------------------
// What the page can ask for. It lives in the address.
// ---------------------------------------------------------------------------

/** The lenses that are built, in the order findings that tie are listed. Teams, Continuity and Positioning come with their steps. */
export const LENSES = ["unasked", "attention"] as const;
export type Lens = (typeof LENSES)[number];
export const LENS_WORD: Record<Lens, string> = { unasked: "Unasked fits", attention: "Attention" };

export type PeriodMonths = (typeof PERIOD_MONTHS)[number];
export type BriefingRequest = { lens: Lens | null; funder: string | null; months: PeriodMonths };
export const DEFAULT_BRIEFING: BriefingRequest = { lens: null, funder: null, months: DEFAULT_PERIOD_MONTHS };

type Params = Record<string, string | string[] | undefined> | null | undefined;
const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

/** Pure. What an address asks for. Anything outside the lists is the default, so a mistyped address still opens the page. */
export function readBriefingRequest(params: Params): BriefingRequest {
  const lens = one(params?.lens);
  const months = Number(one(params?.months));
  return {
    lens: (LENSES as readonly string[]).includes(lens) ? (lens as Lens) : null,
    funder: one(params?.funder).slice(0, 120) || null,
    months: (PERIOD_MONTHS as readonly number[]).includes(months) ? (months as PeriodMonths) : DEFAULT_PERIOD_MONTHS,
  };
}

/** Pure. The address of a filtered Briefing. A value at its default is left out. */
export function briefingHref(request: BriefingRequest, slug: string | null): string {
  const query = new URLSearchParams();
  if (request.lens) query.set("lens", request.lens);
  if (request.funder) query.set("funder", request.funder);
  if (request.months !== DEFAULT_PERIOD_MONTHS) query.set("months", String(request.months));
  const text = query.toString();
  return withCommunity(`${ORBIT_ROOT}/landscape${text ? `?${text}` : ""}`, slug);
}

// ---------------------------------------------------------------------------
// The facts
// ---------------------------------------------------------------------------

export type BriefingPerson = {
  id: string;
  name: string;
  /** Department and division, as People lists them. */
  role: string | null;
  /** How many opportunities are open for them, as People counts it. Null when matching could not be read. */
  open: number | null;
  /** False for an invented person who has no page. Everyone in a live directory has one. */
  page?: false;
};

export type BriefingCommunity = { slug: string; label: string; /** Null when the members could not be read. */ members: ReadonlySet<string> | null; /** The day the first member was added. */ since: string | null };
export type BriefingPair = { opportunityId: string; personId: string; tier: "strong" | "moderate"; state: OrbitState };
export type SentAsk = { personId: string; itemId: string; noticeId: string | null; day: string };

/** Where outreach on a notice stands, by Today's own rule, and whether anyone was put on it at all. */
export type NoticeMotion = { stage: StripStage; standing: string; /** Someone is on the Outreach board for it, whether or not they have been written to. */ queued: boolean };

export type BriefingFacts = {
  today: string;
  calendar: HolidayCalendar;
  /** The scope, as the page names it. Null is everyone. A person with communities of their own and none chosen has a label and no slug. */
  community: { label: string; slug: string } | null;
  /** Everyone in scope: not archived, not marked do not contact. Null when that could not be read. */
  people: readonly BriefingPerson[] | null;
  /** The communities in scope: the chosen one, or each one this viewer serves. */
  communities: readonly BriefingCommunity[];
  matching: "ready" | "not_set_up" | "unavailable";
  /** Close fits and Worth checking in scope. Possible leads are never here. */
  pairs: readonly BriefingPair[];
  /** The read of pairs came back full, so there may be more. */
  cutShort: boolean;
  /** Whether everyone's place on every notice was read. Without it nobody can be called not asked. */
  standingRead: boolean;
  /** By notice, for each one with someone in range. Null when the Outreach records could not be read. */
  motion: ReadonlyMap<string, NoticeMotion> | null;
  /** The catalog's current notices, less the ones this team dismissed. Null when it could not be read. */
  notices: ReadonlyMap<string, CatalogNotice> | null;
  /** The notices the campus program limits, with the internal deadline Today works to: the published one, or the one this team recorded. Null when they could not be read. */
  internal: ReadonlyMap<string, string | null> | null;
  /** Null when messages could not be read. */
  messages: { written: ReadonlySet<string>; sends: readonly SentAsk[] } | null;
  /** Where a person stands on a notice, by match. */
  stands: ReadonlyMap<string, OrbitState>;
  /** From the coverage view: assessments stored, and the notices still waiting for a first one. Null when it could not be read. */
  coverage: { assessments: number; waiting: ReadonlySet<string> } | null;
  /** People who hold a record matching can read. Null when that could not be read. */
  withRecord: ReadonlySet<string> | null;
  watched: { total: number; nobody: ReadonlyArray<{ id: string; title: string; date: string }>; unassessed: number; unknown: number } | null;
  /** The forecasts this team watches. Null when that could not be read. */
  watching: ReadonlySet<string> | null;
  /** The day Atlas was last copied. */
  atlasAsOf: string | null;
  /** Whether a link to a classic screen can work. */
  classic: boolean;
};

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------

export type GradeKind = "record" | "inferred" | "absent";
export const GRADE_WORD: Record<GradeKind, string> = { record: "On record", inferred: "Inferred", absent: "Not on record" };
/** `short` stands on the finding. `text` stands at the foot of its evidence. */
export type Grade = { kind: GradeKind; short: string; text: string };

/** One investigator in a picture of a count: a message on record, and one of the finding's fits. */
export type Dot = { message: boolean; fit: boolean };
export type ReachLine = { slug: string; label: string; line: string; holds: string | null; dots: Dot[] | null };

export type FitRow = {
  key: string;
  personId: string;
  opportunityId: string;
  name: string;
  href: string | null;
  role: string;
  title: string;
  noticeHref: string;
  facts: string;
  left: string;
  /** Fewer working days than the usual run-up are left. */
  short: boolean;
  date: string;
};

export type AskedRow = { id: string; name: string; href: string | null; role: string; asks: number; count: string; stands: string };
export type AlsoRow = { id: string; name: string; href: string | null; role: string; line: string; last: string };
export type SilentList = { heading: string; rows: Array<{ id: string; name: string; href: string | null; open: string }> };

export type Evidence =
  | { kind: "unasked"; reach: ReachLine[]; heading: string; rows: FitRow[] }
  | { kind: "asking"; heading: string; people: AskedRow[]; also: { rows: AlsoRow[]; more: string | null } | null; silent: SilentList | null };

export type Finding = {
  /** The finding's stable name. */
  key: string;
  lens: Lens;
  figure: { value: string; label: string; /** A date presses. */ amber: boolean };
  overline: string;
  headline: string;
  why: string[];
  grades: Grade[];
  because: string;
  /** The day work would start. Null for a finding with no date. */
  start: string | null;
  /** Rests on an incomplete record: listed last, and its overline says so. */
  careful: boolean;
  evidence: Evidence;
  notes: string[];
  move: { label: string; href: string } | null;
};

/** What a builder returns: `because` follows "Here" or "First". */
export type Draft = Omit<Finding, "because"> & { because: { lead: string | null; reason: string } };

export type BlindSpot = { key: string; count: string | null; text: string; link: { label: string; href: string } | null; list: Array<{ id: string; title: string; href: string; date: string }> };

export type BriefingView = {
  view: "briefing";
  headline: string;
  lead: string | null;
  /** What passes if nothing changes, in Ahead's own words, and the way there. */
  ahead: { text: string; href: string } | null;
  readFrom: string | null;
  /** What could not be read, and what that takes away. */
  unread: string[];
  lenses: Array<{ lens: Lens | null; word: string; /** Null when what it counts could not be read. */ count: number | null; href: string; current: boolean }>;
  filters: { funder: string | null; funders: Array<{ value: string; href: string }>; anyHref: string; months: PeriodMonths; periods: Array<{ months: PeriodMonths; word: string; href: string }> };
  findings: Finding[];
  order: string | null;
  blind: BlindSpot[];
};

export const NOTHING_STANDS_OUT = "Nothing stands out in this view.";
/** With nothing to list and something unread, "nothing stands out" would be a claim about what was not seen. */
export const NOT_READ_IN_FULL = "This view could not be read in full.";
export const ORDER_NOTE = "The briefing is ordered by what must start first, then by what has no date. Whatever rests on an incomplete record comes last. Fit never decides the order, and nothing here is a score.";
export const UNREAD = {
  not_set_up: "Matching is not set up for this team, so nothing here is about fit.",
  unavailable: "Fit results could not be read just now, so nothing here is about fit.",
  directory: "The list of investigators could not be read just now, so nobody is counted here.",
  catalog: "The catalog could not be read just now, so nothing here is about open notices.",
  messages: "Messages could not be read.",
  standing: "Where people stand on each notice could not be read just now, so nothing here says who has not been asked.",
  cutShort: "There were more assessments than one read holds, so there may be more.",
  internal: "Internal deadlines could not be read just now, so the dates here are the sponsors’.",
  nobody: "Nobody is listed in this community yet.",
} as const;

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** Pure. "Twelve", and digits past twelve. Zero is "None", for the start of a sentence about people or fits. */
export const Word = (n: number): string => (n === 0 ? "None" : numberWord(n));
/** Pure. The same inside a sentence. */
export const word = (n: number): string => Word(n).toLowerCase();
const have = (n: number): string => (n <= 1 ? "has" : "have");
/** Pure. "A", "A and B", "A, B and C". */
const listOf = (parts: readonly string[]): string => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Pure. The same day some months on, or the last day of a shorter month. */
export function monthsOn(iso: string, months: number): string {
  const [y, m, d] = [Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + months, Number(iso.slice(8, 10))];
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
}

/** Pure. "Mar 5", with the year where the window is long enough to be misread. */
export function dateIn(iso: string, today: string, months: number): string {
  return months > YEAR_SHOWN_MONTHS ? `${shortDate(iso)}, ${iso.slice(0, 4)}` : shortDate(iso, today);
}

/** Pure. A share of the asks in words, never a percentage. */
export function shareWords(share: number): string {
  return SHARE_WORDS.find((s) => share >= s.from)?.words ?? SHARE_WORDS[SHARE_WORDS.length - 1]!.words;
}

// ---------------------------------------------------------------------------
// Unasked fits (3.2)
// ---------------------------------------------------------------------------

export const slugOf = (facts: BriefingFacts): string | null => facts.community?.slug || null;
export const peopleById = (facts: BriefingFacts): Map<string, BriefingPerson> => new Map((facts.people ?? []).map((p) => [p.id, p]));
export const hrefOf = (p: BriefingPerson, slug: string | null): string | null => (p.page === false ? null : personHref(p.id, slug));

/** Pure. A person's department, then the communities in scope they belong to. */
export function roleOf(p: BriefingPerson, facts: BriefingFacts): string {
  const where = facts.communities.filter((c) => c.members?.has(p.id)).map((c) => c.label);
  return [p.role?.trim() || "Department not on file", ...where].join(" · ");
}

/**
 * Pure. The notices the campus program limits, each with the internal
 * deadline Today and the notice's page work to (`campusBlock`): the published
 * one, or else the one this team recorded. Null where neither gives one that
 * is still ahead.
 */
export function campusDates(input: { overlays: ReadonlyMap<string, PublishedOverlay>; checks: ReadonlyMap<string, CampusCheck>; noticeOf: (id: string) => CatalogNotice | undefined; today: string; calendar: BriefingFacts["calendar"] }): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const id of Array.from(new Set([...Array.from(input.overlays.keys()), ...Array.from(input.checks.keys())]))) {
    const n = input.noticeOf(id);
    const { block } = campusBlock({ overlay: input.overlays.get(id) ?? null, check: input.checks.get(id) ?? null, finding: null, sponsor: { date: n?.due ?? null, letter: n?.loi != null && n.loi === n.due }, peopleAsked: false, viewerId: null, today: input.today, calendar: input.calendar });
    if (block) out.set(id, block.step === "known" ? block.internalDue : null);
  }
  return out;
}

/** A notice's date, and the day its usual run-up begins. */
export type NoticeTime = { date: string; internal: boolean; size: RunupSize; working: number; usual: number; slack: number; start: string };

/** Pure. A notice that is open with a date from today to `until`, by the date the office works to. Null for anything else. A parent announcement is matched to nobody, so it is never one. */
export function timeOf(notice: CatalogNotice, facts: Pick<BriefingFacts, "today" | "calendar" | "internal">, until: string): NoticeTime | null {
  if (notice.bucket === "closed" || notice.bucket === "forecasted" || isParentAnnouncement(notice.title, notice.scope)) return null;
  const t = timingOf(notice, facts.internal?.get(notice.id) ?? null, facts.today, facts.calendar);
  if (!t.control || t.working == null || t.slack == null || t.control < facts.today || t.control > until) return null;
  return { date: t.control, internal: t.internal, size: t.size, working: t.working, usual: RUNUP_DAYS[t.size], slack: t.slack, start: startByOf(t.control, t.size, facts.calendar) };
}

type Fit = { pair: BriefingPair; person: BriefingPerson; notice: CatalogNotice; date: string; working: number; usual: number; slack: number; start: string };

/** Pure. The close fits nobody has asked about, on notices open with a date in the period. The nearest date first. */
export function unaskedFits(facts: BriefingFacts, request: { funder: string | null; months: number }): Fit[] {
  if (!facts.notices || !facts.standingRead || facts.matching !== "ready") return [];
  const people = peopleById(facts);
  const until = monthsOn(facts.today, request.months);
  const out: Fit[] = [];
  for (const pair of facts.pairs) {
    if (pair.tier !== "strong" || pair.state !== "new") continue;
    const person = people.get(pair.personId);
    const notice = facts.notices.get(pair.opportunityId);
    if (!person || !notice) continue;
    if (request.funder && notice.funder !== request.funder) continue;
    const time = timeOf(notice, facts, until);
    if (time) out.push({ pair, person, notice, date: time.date, working: time.working, usual: time.usual, slack: time.slack, start: time.start });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.person.name.localeCompare(b.person.name) || a.notice.title.localeCompare(b.notice.title));
}

/** Pure. The community that holds enough of the fits, and more for its size than any other. Null when none does, or when a community's members could not be read. */
export function clusterOf(fits: readonly Fit[], communities: readonly BriefingCommunity[], people: ReadonlySet<string>): { community: BriefingCommunity; fits: Fit[] } | null {
  if (communities.length < 2 || communities.some((c) => !c.members)) return null;
  const held = communities.map((community) => {
    const size = Array.from(community.members!).filter((id) => people.has(id)).length;
    const mine = fits.filter((f) => community.members!.has(f.person.id));
    return { community, fits: mine, density: size ? mine.length / size : 0 };
  });
  const most = Math.max(...held.map((h) => h.density));
  const first = held.filter((h) => h.density === most);
  return first.length === 1 && first[0]!.fits.length >= CLUSTER_MIN ? { community: first[0]!.community, fits: first[0]!.fits } : null;
}

/** Pure. The two people who hold the most of the fits, when they are clearly two: at least two each, more than anyone else, and not all of them. */
export function twoHolders(fits: readonly Fit[]): { names: [string, string]; count: number } | null {
  const held = new Map<string, { name: string; n: number }>();
  for (const f of fits) held.set(f.person.id, { name: f.person.name, n: (held.get(f.person.id)?.n ?? 0) + 1 });
  const [a, b, c] = Array.from(held.values()).sort((x, y) => y.n - x.n || x.name.localeCompare(y.name));
  if (!a || !b || b.n < 2 || (c && c.n === b.n) || a.n + b.n >= fits.length) return null;
  return { names: [a.name, b.name], count: a.n + b.n };
}

function reachLines(facts: BriefingFacts, fits: readonly Fit[]): ReachLine[] {
  const written = facts.messages?.written;
  if (!written || !facts.people) return [];
  const holders = new Set(fits.map((f) => f.person.id));
  const out: ReachLine[] = [];
  for (const c of facts.communities) {
    if (!c.members) continue;
    const mine = facts.people.filter((p) => c.members!.has(p.id));
    if (!mine.length) continue;
    const dots = mine.map((p): Dot => ({ message: written.has(p.id), fit: holders.has(p.id) }));
    const reached = dots.filter((d) => d.message).length;
    const holding = dots.filter((d) => d.fit).length;
    // Messages first, then the people who hold one of the fits, so the picture reads as the count beside it.
    dots.sort((a, b) => Number(b.message) - Number(a.message) || Number(b.fit) - Number(a.fit));
    out.push({ slug: c.slug, label: c.label, line: `${reached} of ${mine.length} ${have(reached)} a message on record`, holds: holding ? `${facts.cutShort ? "At least " : ""}${holding} ${holding === 1 ? "holds" : "hold"} one of these fits` : null, dots: mine.length > DOTS_MAX ? null : dots });
  }
  return out;
}

function fitRow(f: Fit, facts: BriefingFacts, months: number): FitRow {
  const slug = slugOf(facts);
  const linked = f.person.page !== false;
  const days = `${countOf(f.working, "working day")} left`;
  return {
    key: matchKey(f.notice.id, f.person.id),
    personId: f.person.id,
    opportunityId: f.notice.id,
    name: f.person.name,
    href: hrefOf(f.person, slug),
    role: roleOf(f.person, facts),
    title: f.notice.title,
    noticeHref: linked ? matchHref(f.notice.id, f.person.id, slug) : opportunityHref(f.notice.id, slug),
    facts: `${factsLine(f.notice, { limited: facts.internal?.has(f.notice.id) ?? false, today: facts.today })} · ${dateIn(f.date, facts.today, months)}`,
    left: f.slack < 0 ? `${days}, usual ${f.usual}` : days,
    short: f.slack < 0,
    date: f.date,
  };
}

/** Pure. The finding, or null when too few pairs meet the rule. */
export function buildUnasked(facts: BriefingFacts, request: Pick<BriefingRequest, "funder" | "months">): Draft | null {
  const fits = unaskedFits(facts, request);
  if (fits.length < UNASKED_MIN) return null;
  const slug = slugOf(facts);
  const inScope = new Set((facts.people ?? []).map((p) => p.id));
  // After a read that was cut short nothing is said about shares or places: only that there are at least this many.
  const cluster = facts.cutShort || facts.community?.slug ? null : clusterOf(fits, facts.communities, inScope);
  const base = cluster?.fits ?? fits;
  const written = facts.messages?.written ?? null;
  const reached = (ids: Iterable<string>) => {
    const all = Array.from(ids).filter((id) => inScope.has(id));
    return { n: all.filter((id) => written!.has(id)).length, of: all.length };
  };

  const total = facts.cutShort ? `At least ${word(fits.length)}` : Word(fits.length);
  let headline = `${total} close fits${facts.community ? ` in ${facts.community.label}` : ""} have not been asked.`;
  if (cluster) headline += cluster.fits.length === fits.length ? ` All are in ${cluster.community.label}.` : ` ${Word(cluster.fits.length)} are in ${cluster.community.label}.`;

  const why: string[] = [];
  if (facts.cutShort) why.push(UNREAD.cutShort);
  if (!written) why.push(UNREAD.messages);
  const chosen = facts.community?.slug ? facts.communities.find((c) => c.slug === facts.community!.slug) : undefined;
  if (written && !facts.cutShort) {
    if (cluster) {
      const here = reached(cluster.community.members!);
      const everyone = reached(inScope);
      why.push(`${Word(here.n)} of that community’s ${here.of} investigators ${have(here.n)} a message from this office on record, against ${everyone.n} of ${everyone.of} across ${facts.community?.label ?? "all communities"}.`);
    } else if (chosen?.members) {
      const here = reached(chosen.members);
      why.push(`${Word(here.n)} of its ${here.of} investigators ${have(here.n)} a message from this office on record.`);
    }
  }
  if (!facts.cutShort) {
    if (!cluster && !chosen && facts.communities.every((c) => c.members)) {
      const places = facts.communities.filter((c) => fits.some((f) => c.members!.has(f.person.id))).length;
      if (places > 1) why.push(`They are spread across ${word(places)} communities, with no one place standing out.`);
    }
    const timely = base.filter((f) => f.slack >= 0).length;
    why.push(timely === base.length ? "All still have their usual run-up." : `${Word(timely)} of the ${word(base.length)} still ${have(timely)} ${timely <= 1 ? "its" : "their"} usual run-up.`);
    const two = twoHolders(base);
    if (two) why.push(`${Word(two.count)} belong to two people, ${listOf(two.names)}.`);
  }

  const ahead = fits.filter((f) => f.slack >= 0).map((f) => f.start).sort();
  const start = ahead[0] ?? fits.map((f) => f.start).sort()[0]!;
  const about = cluster?.community ?? chosen ?? null;
  const weeks = about?.since ? Math.floor(calendarDaysBetween(about.since, facts.today) / 7) : null;
  const shortRecord = about && weeks != null && weeks >= 0 && weeks < SHORT_RECORD_WEEKS ? ` ${about.label} has been in Prospera since ${shortDate(about.since!, facts.today)}, so its record is ${weeks < 1 ? "less than a week" : countOf(weeks, "week")} long.` : "";

  const rows = base.slice(0, ROWS_SHOWN).map((f) => fitRow(f, facts, request.months));
  const rest = fits.length - rows.length;
  return {
    key: `unasked:${facts.community?.slug || "all"}`,
    lens: "unasked",
    figure: { value: String(fits.length), label: facts.cutShort ? "At least. Close fits, not asked" : "Close fits, not asked", amber: calendarDaysBetween(facts.today, start) <= SOON_START_DAYS },
    overline: "Unasked fits · where they cluster",
    headline,
    why,
    grades: [
      written ? { kind: "record", short: "Assessments, and messages sent from Prospera", text: "The assessments, and every message sent from Prospera." } : { kind: "record", short: "Assessments", text: "The assessments, and where each person stands on each notice." },
      { kind: "absent", short: "Mail sent from your own account", text: `Mail sent from your own account.${shortRecord}` },
      { kind: "absent", short: "Whether they would say yes", text: "Whether any of them would say yes." },
    ],
    because: { lead: null, reason: ahead.length ? `because the nearest of these with time left would usually start by ${dateIn(start, facts.today, request.months)}.` : "because none of these dates has its usual run-up left." },
    start,
    careful: false,
    evidence: { kind: "unasked", reach: reachLines(facts, fits), heading: cluster ? `In ${cluster.community.label}, soonest first` : "Soonest first", rows },
    notes: [...(written ? ["On record means a message sent from Prospera, or an answer someone logged."] : []), ...(rest > 0 ? [`${facts.cutShort ? `At least ${word(rest)}` : Word(rest)} more ${rest === 1 ? "is" : "are"} in Funding, under Matched.`] : [])],
    move: { label: "Compare them in Funding", href: oppAddress({ ...DEFAULT_REQUEST, view: "matched", sort: "date" }, slug) },
  };
}

// ---------------------------------------------------------------------------
// Where the asking goes (3.3)
// ---------------------------------------------------------------------------

export type AskCount = { personId: string; asks: number; notices: Set<string>; last: SentAsk };

/** Pure. Asks by person. An ask is one person written to about one notice: a follow-up is not a second ask. */
export function asksByPerson(sends: readonly SentAsk[], people: ReadonlySet<string>): Map<string, AskCount> {
  const items = new Map<string, Set<string>>();
  const out = new Map<string, AskCount>();
  for (const s of sends) {
    if (!people.has(s.personId)) continue;
    const seen = items.get(s.personId) ?? new Set<string>();
    items.set(s.personId, seen.add(s.itemId));
    const had = out.get(s.personId) ?? { personId: s.personId, asks: 0, notices: new Set<string>(), last: s };
    if (s.noticeId) had.notices.add(s.noticeId);
    out.set(s.personId, { ...had, asks: seen.size, last: s.day > had.last.day ? s : had.last });
  }
  return out;
}

/** Pure. The people the asking leans on, or null when the record does not show it leaning on anyone. */
export function leanOf(counts: ReadonlyMap<string, AskCount>, nameOf: (id: string) => string): { people: AskCount[]; held: number; total: number } | null {
  const all = Array.from(counts.values());
  const total = all.reduce((n, c) => n + c.asks, 0);
  const people = all
    .sort((a, b) => b.asks - a.asks || nameOf(a.personId).localeCompare(nameOf(b.personId)))
    .slice(0, LEAN_TOP)
    .filter((c) => c.asks >= LEAN_MIN_ASKS);
  const held = people.reduce((n, c) => n + c.asks, 0);
  return people.length >= LEAN_MIN_PEOPLE && total >= LEAN_MIN_TOTAL && held / total >= LEAN_MIN_SHARE ? { people, held, total } : null;
}

const ABSENT_MAIL: Grade = { kind: "absent", short: "Mail sent from your own account", text: "Mail sent from your own account." };

/** Pure. The finding, or null when neither half has anything to say, or messages could not be read. */
export function buildAsking(facts: BriefingFacts, request: Pick<BriefingRequest, "funder">): Draft | null {
  if (!facts.messages || !facts.people?.length) return null;
  const slug = slugOf(facts);
  const people = peopleById(facts);
  const nameOf = (id: string) => people.get(id)?.name ?? "";
  const { written, sends } = facts.messages;
  const counts = asksByPerson(sends, new Set(people.keys()));
  const lean = leanOf(counts, nameOf);
  const quiet = facts.people.filter((p) => !written.has(p.id));
  if (!lean && quiet.length < NO_MESSAGE_MIN) return null;

  const silentLine = quiet.length === facts.people.length ? `None of the ${facts.people.length} investigators has a message from this office on record.` : `${quiet.length} of ${facts.people.length} investigators ${have(quiet.length)} no message from this office on record.`;
  // In a read that was cut short, none found is not none there.
  const openWord = (p: BriefingPerson) => (p.open == null || (facts.cutShort && !p.open) ? "Not counted" : facts.cutShort ? `At least ${countOf(p.open, "opportunity", "opportunities")} open for them` : p.open ? `${countOf(p.open, "opportunity", "opportunities")} open for them` : "None in range");
  const silent: SilentList | null = quiet.length
    ? // Whoever has the most open comes first, as Gaps listed them: that is where a first message is most likely to land.
      { heading: silentLine, rows: [...quiet].sort((a, b) => (b.open ?? 0) - (a.open ?? 0) || a.name.localeCompare(b.name)).map((p) => ({ id: p.id, name: p.name, href: hrefOf(p, slug), open: openWord(p) })) }
    : null;
  const filtered = request.funder ? ["This finding counts every ask, whichever funder is chosen."] : [];
  const frame = { key: `asking:${facts.community?.slug || "all"}`, lens: "attention" as const, overline: "Where the asking goes", start: null, careful: false, move: null, because: { lead: "No date presses.", reason: "because it shapes who hears from this office at all." } };

  if (!lean) {
    return {
      ...frame,
      figure: { value: String(quiet.length), label: "People, no message on record", amber: false },
      headline: silentLine,
      why: [],
      grades: [{ kind: "record", short: "Messages sent, and answers logged", text: "Every message sent from Prospera, and every answer someone logged." }, ABSENT_MAIL, { kind: "absent", short: "Whether they would want to hear", text: "Whether any of them would want to hear from this office." }],
      evidence: { kind: "asking", heading: "", people: [], also: null, silent },
      notes: ["On record means a message sent from Prospera, or an answer someone logged.", ...filtered],
    };
  }

  const most = lean.people[0]!.asks;
  const least = lean.people[lean.people.length - 1]!.asks;
  const why = [most === least ? `Each was asked ${word(most)} times.` : `Each was asked ${word(least)} ${most - least === 1 ? "or" : "to"} ${word(most)} times.`];

  // In range is Close fit or Worth checking, among notices that are still open.
  const leaned = new Set(lean.people.map((p) => p.personId));
  const about = new Set(lean.people.flatMap((p) => Array.from(p.notices)));
  const beside = new Map<string, number>();
  if (facts.standingRead && facts.matching === "ready" && facts.notices) {
    for (const p of facts.pairs) if (p.state === "new" && about.has(p.opportunityId) && !leaned.has(p.personId) && people.has(p.personId) && facts.notices.get(p.opportunityId)?.bucket === "open") beside.set(p.personId, (beside.get(p.personId) ?? 0) + 1);
  }
  if (beside.size) why.push(`For the notices they were asked about, ${facts.cutShort ? "at least " : ""}${word(beside.size)} other ${beside.size === 1 ? "person was" : "people were"} in range and ${beside.size === 1 ? "was" : "were"} not asked.`);

  const standsOf = (last: SentAsk): string => {
    const state = last.noticeId ? facts.stands.get(matchKey(last.noticeId, last.personId)) : undefined;
    // An ask was sent, so a state from before one is out of date: say the day it was sent.
    return state && state !== "asked" && state !== "new" && state !== "shortlisted" ? STATE_WORD[state] : `Asked ${shortDate(last.day, facts.today)}`;
  };
  const lastOf = (id: string): string => {
    const last = counts.get(id)?.last.day;
    return last ? `Last message ${shortDate(last, facts.today)}` : written.has(id) ? "A message on record" : "No message on record";
  };
  const alsoIds = Array.from(beside.keys()).sort((a, b) => beside.get(b)! - beside.get(a)! || nameOf(a).localeCompare(nameOf(b)));
  const more = alsoIds.length - ALSO_IN_RANGE_SHOWN;
  return {
    ...frame,
    figure: { value: String(lean.people.length), label: `People, ${lean.held} of ${lean.total} asks`, amber: false },
    headline: `${shareWords(lean.held / lean.total)} of the asks in the last twelve months went to ${word(lean.people.length)} people.`,
    why,
    grades: [
      { kind: "record", short: "Messages sent, counted by person", text: "Messages sent from Prospera in the last twelve months, counted by person." },
      ABSENT_MAIL,
      { kind: "absent", short: "How each ask landed", text: "How each ask landed, beyond an answer someone logged." },
    ],
    evidence: {
      kind: "asking",
      heading: `The ${word(lean.people.length)}`,
      people: lean.people.map((c) => {
        const p = people.get(c.personId)!;
        return { id: p.id, name: p.name, href: hrefOf(p, slug), role: roleOf(p, facts), asks: c.asks, count: countOf(c.asks, "ask"), stands: standsOf(c.last) };
      }),
      also: alsoIds.length
        ? {
            rows: alsoIds.slice(0, ALSO_IN_RANGE_SHOWN).map((id) => {
              const p = people.get(id)!;
              return { id, name: p.name, href: hrefOf(p, slug), role: roleOf(p, facts), line: `In range for ${facts.cutShort ? "at least " : ""}${word(beside.get(id)!)} of those notices.`, last: lastOf(id) };
            }),
            more: more > 0 ? `${facts.cutShort ? `At least ${word(more)}` : Word(more)} more ${more === 1 ? "is" : "are"} in range for the same notices.` : null,
          }
        : null,
      silent,
    },
    notes: ["Asking the same people often is not wrong in itself. It is here so the choice is a choice.", ...filtered],
  };
}

// ---------------------------------------------------------------------------
// Order and head (2.2, 3.1)
// ---------------------------------------------------------------------------

/** Pure. The day to start by, the earliest first; then what has no date; then what rests on an incomplete record. Ties keep the order they came in. Fit is never read here. */
export function inOrder<T extends { start: string | null; careful: boolean }>(findings: readonly T[]): T[] {
  const rank = (f: T) => (f.careful ? 2 : f.start ? 0 : 1);
  return findings.map((f, i) => ({ f, i })).sort((a, b) => rank(a.f) - rank(b.f) || (rank(a.f) === 0 ? a.f.start!.localeCompare(b.f.start!) : 0) || a.i - b.i).map((x) => x.f);
}

/** Pure. "Two things you may be missing." */
export const briefingHeadline = (n: number): string => (n === 0 ? NOTHING_STANDS_OUT : `${Word(n)} ${n === 1 ? "thing" : "things"} you may be missing.`);

/** Pure. What presses, then what rests on an incomplete record. Null when nothing is listed. */
export function briefingLead(findings: ReadonlyArray<{ start: string | null; careful: boolean }>, today: string): string | null {
  if (!findings.length) return null;
  const starts = findings.map((f) => f.start).filter((s): s is string => s != null);
  const past = starts.filter((s) => s < today).length;
  const soon = starts.filter((s) => s >= today && s <= addDays(today, SOON_START_DAYS));
  const months = new Set(soon.map((s) => s.slice(0, 7)));
  const out: string[] = [];
  if (past) out.push(`${Word(past)} ${past === 1 ? "is past its" : "are past their"} usual start.`);
  if (soon.length) out.push(`${Word(soon.length)} should start ${months.size === 1 ? `in ${MONTHS[Number(soon[0]!.slice(5, 7)) - 1]}` : "within a month"}.`);
  if (!out.length) out.push("No date presses this month.");
  const careful = findings.filter((f) => f.careful).length;
  if (careful) out.push(careful === 1 ? "One rests on an incomplete record, and says so." : `${Word(careful)} rest on an incomplete record, and say so.`);
  return out.join(" ");
}

/** Pure. What the page was read from. A count that could not be read leaves its clause out. */
export function readFromLine(facts: BriefingFacts): string | null {
  const open = openNotices(facts);
  const parts = [
    facts.people?.length ? countOf(facts.people.length, "investigator") : null,
    open ? countOf(open.length, "open notice") : null,
    facts.matching === "ready" && facts.coverage ? countOf(facts.coverage.assessments, "assessment") : null,
    facts.messages ? "twelve months of outreach" : null,
  ].filter((p): p is string => p != null);
  const atlas = facts.atlasAsOf ? `Atlas as of ${shortDate(facts.atlasAsOf, facts.today)}.` : null;
  return [parts.length ? `Read from ${listOf(parts)}.` : null, atlas].filter(Boolean).join(" ") || null;
}

/** Pure. The notices the sponsors list as open, as Funding counts them. A parent announcement is always open and is matched to nobody, so it is not one of them. */
function openNotices(facts: BriefingFacts): CatalogNotice[] | null {
  return facts.notices ? Array.from(facts.notices.values()).filter((n) => listedOpen(n) && !isParentAnnouncement(n.title, n.scope)) : null;
}

// ---------------------------------------------------------------------------
// What this briefing cannot see (3.4)
// ---------------------------------------------------------------------------

/** Pure. One line for each thing the page cannot see. A line whose source could not be read is left out. */
export function buildBlindSpots(facts: BriefingFacts): BlindSpot[] {
  const slug = slugOf(facts);
  const out: BlindSpot[] = [];
  const add = (key: string, n: number, text: string, link: BlindSpot["link"] = null, list: BlindSpot["list"] = []) => out.push({ key, count: String(n), text, link, list });
  const open = openNotices(facts);
  const ready = facts.matching === "ready";

  if (ready && facts.people && facts.withRecord) {
    const n = facts.people.filter((p) => !facts.withRecord!.has(p.id)).length;
    if (n) add("no-record", n, `${n === 1 ? "investigator has" : "investigators have"} no verified record, so nobody has read them against a notice.`, { label: "Open Investigators", href: withCommunity(`${ORBIT_ROOT}/people`, slug) });
  }
  if (ready && facts.coverage && open) {
    const n = open.filter((o) => facts.coverage!.waiting.has(o.id)).length;
    if (n) add("not-assessed", n, `${n === 1 ? "open notice has" : "open notices have"} not been assessed. That is not the same as nobody in range.`, facts.classic ? { label: "Open Fit review", href: "/team/fit-review/coverage" } : null);
  }
  if (ready && facts.watched) {
    const { unassessed } = facts.watched;
    // The person in range could be in what a cut-short read left out.
    const nobody = facts.cutShort ? [] : facts.watched.nobody;
    const link = { label: "Open Watching", href: oppAddress({ ...DEFAULT_REQUEST, view: "watching" }, slug) };
    const where = facts.community ? ` in ${facts.community.label}` : "";
    if (nobody.length) add("watched", nobody.length, `${nobody.length === 1 ? "notice you watch has" : "notices you watch have"} nobody${where} in range.${unassessed ? ` ${Word(unassessed)} more ${have(unassessed)} not been assessed.` : ""}`, link, nobody.map((n) => ({ id: n.id, title: n.title, href: opportunityHref(n.id, slug), date: n.date })));
    else if (unassessed) add("watched", unassessed, `${unassessed === 1 ? "notice you watch has" : "notices you watch have"} not been assessed. That is not the same as nobody in range.`, link);
  }
  if (open) {
    const n = open.filter((o) => o.foundation).length;
    add("foundations", n, `foundation or industry ${n === 1 ? "notice is" : "notices are"} in the catalog. ${n ? "The rest are federal." : "Every count of open funding here is a count of federal notices."}`);
  }
  out.push({ key: "mail", count: null, text: "Only mail sent from Prospera, or logged in it, is counted.", link: null, list: [] });
  return out;
}

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------

/** Pure. The Briefing, for one request. */
export function buildBriefing(facts: BriefingFacts, asked: BriefingRequest, ahead: BriefingView["ahead"] = null): BriefingView {
  const slug = slugOf(facts);
  const open = openNotices(facts);
  const funders = Array.from(new Set((open ?? []).map((n) => n.funder))).sort((a, b) => a.localeCompare(b));
  // A funder the catalog no longer has reads as none chosen, so an old link still opens the page.
  const request: BriefingRequest = { ...asked, funder: asked.funder && funders.includes(asked.funder) ? asked.funder : null };

  const empty = facts.people != null && facts.people.length === 0;
  const drafts = empty ? [] : [buildUnasked(facts, request), buildAsking(facts, request)].filter((d): d is Draft => d != null);
  const shown = inOrder(drafts.filter((d) => !request.lens || d.lens === request.lens));
  const findings = shown.map((d, i): Finding => ({ ...d, overline: d.careful ? `${d.overline} · read with care` : d.overline, because: [d.because.lead, `${i === 0 ? "First" : "Here"} ${d.because.reason}`].filter(Boolean).join(" ") }));

  const unread: string[] = [];
  if (empty) unread.push(facts.community?.slug ? UNREAD.nobody : "Nobody is on file yet.");
  if (!facts.people) unread.push(UNREAD.directory);
  if (facts.matching !== "ready") unread.push(UNREAD[facts.matching]);
  if (!facts.notices) unread.push(UNREAD.catalog);
  if (!facts.standingRead) unread.push(UNREAD.standing);
  // Unasked fits says this itself, where it shows.
  if (!facts.messages && facts.standingRead && !findings.some((f) => f.lens === "unasked")) unread.push(UNREAD.messages);
  if (facts.cutShort && !findings.some((f) => f.lens === "unasked")) unread.push(UNREAD.cutShort);
  if (!facts.internal) unread.push(UNREAD.internal);

  const blind = !facts.people || !facts.notices || !facts.standingRead || !facts.messages || facts.matching === "unavailable" || facts.cutShort;
  // A lens with nothing under it counts zero only when everything it needs was read.
  const known: Record<Lens, boolean> = {
    unasked: Boolean(facts.people && facts.notices && facts.standingRead && facts.matching === "ready" && !facts.cutShort),
    attention: Boolean(facts.people && facts.messages),
  };
  const countUnder = (lens: Lens | null) => drafts.filter((d) => !lens || d.lens === lens).length || (empty || (lens ? known[lens] : LENSES.every((l) => known[l])) ? 0 : null);
  return {
    view: "briefing",
    headline: !findings.length && blind ? NOT_READ_IN_FULL : briefingHeadline(findings.length),
    lead: briefingLead(findings, facts.today),
    ahead,
    readFrom: readFromLine(facts),
    unread,
    lenses: [null, ...LENSES].map((lens) => ({ lens, word: lens ? LENS_WORD[lens] : "Everything", count: countUnder(lens), href: briefingHref({ ...request, lens }, slug), current: lens === request.lens })),
    filters: {
      funder: request.funder,
      funders: funders.map((value) => ({ value, href: briefingHref({ ...request, funder: value }, slug) })),
      anyHref: briefingHref({ ...request, funder: null }, slug),
      months: request.months,
      periods: PERIOD_MONTHS.map((months) => ({ months, word: `Next ${months} months`, href: briefingHref({ ...request, months }, slug) })),
    },
    findings,
    order: findings.length ? ORDER_NOTE : null,
    blind: buildBlindSpots(facts),
  };
}
