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
import { addDays, calendarDaysBetween, countOf, shortDate, workingDaysBetween, type HolidayCalendar } from "@/lib/orbit/dates";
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
  PAIR_FINDINGS,
  PERIOD_MONTHS,
  QUIET_FINDINGS,
  ROWS_SHOWN,
  SHARE_WORDS,
  SHORT_RECORD_WEEKS,
  SOON_START_DAYS,
  TEAM_FINDINGS,
  THIN_FINDINGS,
  UNASKED_MIN,
  YEAR_SHOWN_MONTHS,
} from "@/lib/orbit/insights/rules";
import { branchesOf, dateOf, dueLine, fieldHref, fieldMap, fieldParam, inSentence, noticeMarks, noticeWhy, personWhy, pictureOf, plainKey, quietFields, quietKnown, reachMark, runupDays, thinFields, type FieldFacts, type FieldHere, type FieldMap, type FieldPicture, type FitMark, type ReachMark } from "@/lib/orbit/insights/field";
import { continuityOf, type Awards, type Continuity } from "@/lib/orbit/insights/continuity";
import { asideLine, noveltyOf, scopeKeyOf, seenMark, settleReader, signatureOf, standsAside, type AsideLine, type Item, type SetAside, type Settle, type SettleReader, type SettleTarget } from "@/lib/orbit/insights/settle";
import { isTeamAward, lineOf, papersWhy, subjectsWhy, type TeamLine } from "@/lib/orbit/insights/teams";
import { joinKey, joinOf, type Join, type Together } from "@/lib/orbit/connections/together";
import { timingOf } from "@/lib/orbit/opportunity/model";
import { oppAddress } from "@/lib/orbit/opportunities/address";
import { listedOpen, type CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { factsLine } from "@/lib/orbit/opportunities/model";
import { isParentAnnouncement } from "@/lib/orbit/opportunities/parent";
import { DEFAULT_REQUEST } from "@/lib/orbit/opportunities/request";
import type { ShelfKey } from "@/lib/orbit/insights/fields";
import type { RenewalCycle } from "@/lib/orbit/people/nih-dates";
import type { OwnAward } from "@/lib/orbit/people/profile";
import { RENEWAL_WINDOW_MONTHS, SOON_DAYS } from "@/lib/orbit/people/profile-rules";
import { RUNWAY_CAVEAT } from "@/lib/orbit/people/research";
import { connectionsHref, ORBIT_ROOT, opportunityHref, personHref, withCommunity } from "@/lib/orbit/paths";
import { matchHref } from "@/lib/orbit/pipeline/model";
import { campusBlock, type CampusCheck, type PublishedOverlay } from "@/lib/orbit/opportunity/campus";
import { RUNUP_DAYS, startByOf, type RunupSize } from "@/lib/orbit/runup";
import { OPEN_STATES, STATE_WORD, type OrbitState } from "@/lib/orbit/state";
import type { StripStage } from "@/lib/orbit/today";
import { orbitTier, type OrbitTier } from "@/lib/orbit/tiers";
import { numberWord } from "@/lib/orbit/today-words";
import { matchKey } from "@/lib/review/decisions";

// ---------------------------------------------------------------------------
// What the page can ask for. It lives in the address.
// ---------------------------------------------------------------------------

/** The lenses, in the order of their chips. */
export const LENSES = ["teams", "continuity", "unasked", "positioning", "attention"] as const;
export type Lens = (typeof LENSES)[number];
export const LENS_WORD: Record<Lens, string> = { teams: "Teams", continuity: "Continuity", unasked: "Unasked fits", positioning: "Positioning", attention: "Attention" };

export type PeriodMonths = (typeof PERIOD_MONTHS)[number];
export type BriefingRequest = { lens: Lens | null; funder: string | null; /** A field of science, by its key. */ field: string | null; months: PeriodMonths };
export const DEFAULT_BRIEFING: BriefingRequest = { lens: null, funder: null, field: null, months: DEFAULT_PERIOD_MONTHS };

type Params = Record<string, string | string[] | undefined> | null | undefined;
const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

/** Pure. What an address asks for. Anything outside the lists is the default, so a mistyped address still opens the page. */
export function readBriefingRequest(params: Params): BriefingRequest {
  const lens = one(params?.lens);
  const months = Number(one(params?.months));
  return {
    lens: (LENSES as readonly string[]).includes(lens) ? (lens as Lens) : null,
    funder: one(params?.funder).slice(0, 120) || null,
    field: fieldParam(params?.field),
    months: (PERIOD_MONTHS as readonly number[]).includes(months) ? (months as PeriodMonths) : DEFAULT_PERIOD_MONTHS,
  };
}

/** Pure. The address of a filtered Briefing. A value at its default is left out. */
export function briefingHref(request: BriefingRequest, slug: string | null): string {
  const query = new URLSearchParams();
  if (request.lens) query.set("lens", request.lens);
  if (request.funder) query.set("funder", request.funder);
  if (request.field) query.set("field", request.field);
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
  /** Everyone's NIH awards still running. */
  awards: Awards;
  /** What joins each pair, as the Connections maps draw it. "off" where this site does not read Atlas, null when the copy could not be read. */
  together: Together | "off" | null;
  /** Which field of science each person and notice stands in. "off" where this site does not read Atlas, null when it could not be worked out. */
  fields: FieldFacts | "off" | null;
  /** The notices with a possible lead in scope. Null for a viewer who has not turned them on. */
  leads: ReadonlySet<string> | null;
  /** What the team set aside here, and what this viewer last saw. */
  settle: Settle;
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

/** A person or notice inside a finding that can be set aside alone. `target` is null where nothing can be. `back` says why one that was set aside is here again. */
export type Part = { target: SettleTarget | null; back: string | null };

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
} & Part;

export type AskedRow = { id: string; name: string; href: string | null; role: string; asks: number; count: string; stands: string } & Part;
export type AlsoRow = { id: string; name: string; href: string | null; role: string; line: string; last: string } & Part;
export type SilentList = { heading: string; rows: Array<{ id: string; name: string; href: string | null; open: string } & Part> };

/** One person whose own NIH awards all end inside the renewal window. */
export type RenewRow = {
  id: string;
  name: string;
  href: string | null;
  role: string;
  /** "R01 ends Mar 31, 2027.", once for each of their own awards still running. */
  awards: string;
  /** The gap after the last one, as their own page words it. */
  gap: string | null;
  /** An application the office is already working on with them, from Outreach. */
  fact: string | null;
  end: string;
} & Part;
/** One bar from today to the day the last award ends, as a share of the drawing. `gold` ends within a year. */
export type RunwayRow = RenewRow & { x: number; label: string; gold: boolean };

/** One person on the line, with the shape of their fit. */
export type LinePerson = { id: string; name: string; tier: OrbitTier; /** Their communities in scope. */ place: string | null };
export type AssessedRow = { id: string; name: string; /** Their Connections tab, or their page where Connections has nothing on them. */ href: string | null; role: string; tier: OrbitTier };

export type FieldPerson = { id: string; name: string; href: string | null; role: string; why: string; mark: ReachMark };
export type FieldNotice = { id: string; title: string; href: string; facts: string; date: string; fit: FitMark; /** Null where that could not be read. */ asked: boolean | null; why: string };
/** One field in full: its picture, everyone in it and every open notice. */
export type FieldDetail = {
  key: string;
  name: string;
  /** Its page in the Field view. */
  href: string;
  picture: FieldPicture;
  people: FieldPerson[];
  notices: FieldNotice[];
  /** What is left out of the count of notices. */
  left: string[];
  /** Which parts of the subject tree make the field, or how it came to be a field. */
  defined: string;
};

export type Evidence =
  | { kind: "field"; detail: FieldDetail }
  | { kind: "team"; noticeId: string; line: (Omit<TeamLine, "order"> & { people: LinePerson[] }) | null; /** Why there is no line. */ unread: string | null; rows: AssessedRow[]; more: string | null }
  | { kind: "continuity"; heading: string; today: string; years: Array<{ year: string; x: number }>; mark: { x: number; label: string }; rows: RunwayRow[]; past: RenewRow[]; undated: RenewRow[] }
  | { kind: "unasked"; reach: ReachLine[]; heading: string; rows: FitRow[] }
  | { kind: "asking"; heading: string; people: AskedRow[]; also: { rows: AlsoRow[]; more: string | null } | null; silent: SilentList | null };

export type Finding = {
  /** The finding's stable name. */
  key: string;
  lens: Lens;
  figure: { value: string; label: string; /** A date presses. */ amber: boolean };
  overline: string;
  headline: string;
  /** The notice a finding is about, where it is about one. */
  notice?: { title: string; href: string; facts: string };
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
  also?: { label: string; href: string } | null;
  /** What "Not a gap" would set aside. Null where nothing can be kept. */
  target: SettleTarget | null;
  /** Why a finding that was set aside is here again. */
  back: string | null;
  /** Against this viewer's last visit on an earlier day. */
  novelty: "New" | "Changed" | null;
  /** The people and notices set aside inside it. Its counts leave them out. */
  asides: AsideLine[];
};

/** What a builder returns: `because` follows "Here" or "First", and `items` are the ids and dates it rests on. */
export type Draft = Omit<Finding, "because" | "target" | "back" | "novelty"> & { because: { lead: string | null; reason: string }; items: Item[]; signature: string; /** What it is called once set aside. Its overline, unless there can be several. */ about?: string };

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
  /** Said when the chosen field has no open notice. */
  note: string | null;
  lenses: Array<{ lens: Lens | null; word: string; /** Null when what it counts could not be read. */ count: number | null; href: string; current: boolean }>;
  filters: { funder: string | null; funders: Array<{ value: string; href: string }>; anyHref: string; /** Empty where fields could not be worked out. */ fields: Array<{ value: string; word: string; href: string }>; field: string | null; anyFieldHref: string; months: PeriodMonths; periods: Array<{ months: PeriodMonths; word: string; href: string }> };
  findings: Finding[];
  /** Findings set aside whole, each a line in the place it would have had: before the finding at `at`. */
  settled: Array<AsideLine & { key: string; at: number }>;
  /** People and notices set aside inside a finding that no longer shows, so there is still a way back. */
  loose: AsideLine[];
  /** What to note as shown today. Null for a filtered view, or one that could not be read in full. */
  seen: { scope: string; findings: Record<string, string> } | null;
  order: string | null;
  blind: BlindSpot[];
};

export const NOTHING_STANDS_OUT = "Nothing stands out in this view.";
export const ALL_SETTLED = "Everything here is settled.";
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
  awards: "NIH awards could not be read just now, so nothing here is about when they end.",
  together: "Papers together could not be read just now, so nothing here says who has published together.",
  fields: "Fields of science could not be worked out just now, so nothing here is about them.",
  settle: "What your team set aside could not be read just now, so it is listed here again.",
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
export const listOf = (parts: readonly string[]): string => (parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);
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

/** Pure. The scope, as a finding's key names it. */
export const scopeKey = (facts: BriefingFacts): string => scopeKeyOf(facts.community, facts.communities);
/** Pure. "One set aside." */
export const asideCount = (n: number): string => `${Word(n)} set aside.`;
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

/** The dates the office works to are known only when the internal deadlines were read. */
const datesKnown = (facts: BriefingFacts): boolean => facts.internal != null;

/** Pure. Whether the team set a notice aside in Ahead, and why it is back where that no longer holds. It holds while the notice keeps its date. */
export function noticeAside(facts: BriefingFacts, reader: SettleReader, id: string, date: string): { held: SetAside | null; back: string | null } {
  return standsAside(reader.whole(noticeKey(id)), noticeItems(id, date), facts.today, datesKnown(facts));
}
export const noticeKey = (id: string): string => `notice:${id}`;
export const noticeItems = (id: string, date: string): Item[] => [{ id, day: date }];

/** Pure. The notices in motion: someone in scope is past "not asked" on one, or outreach on it has begun by Today's rule. */
export function movingNotices(facts: BriefingFacts): Set<string> {
  const people = new Set((facts.people ?? []).map((p) => p.id));
  const out = new Set(facts.pairs.filter((p) => p.state !== "new" && OPEN_STATES.has(p.state) && people.has(p.personId)).map((p) => p.opportunityId));
  for (const [id, m] of Array.from(facts.motion ?? [])) if (m.stage !== "none" || m.queued) out.add(id);
  return out;
}

type SplitFits = { kept: Fit[]; aside: Array<{ fit: Fit; by: SetAside; /** Set aside with its whole notice. */ whole: boolean }>; back: Map<string, string> };

/** Pure. The close fits nobody has asked about, on notices open with a date in the period, and the ones among them this team set aside. The nearest date first. */
export function splitFits(facts: BriefingFacts, request: { funder: string | null; months: number }): SplitFits {
  const reader = settleReader(facts.settle);
  // Once someone has been chosen or asked, the notice is being pursued whatever was said before, here as in Ahead.
  const moving = movingNotices(facts);
  const split: SplitFits = { kept: [], aside: [], back: new Map() };
  for (const fit of openFits(facts, request)) {
    const notice = moving.has(fit.notice.id) ? null : noticeAside(facts, reader, fit.notice.id, fit.date).held;
    const key = matchKey(fit.notice.id, fit.person.id);
    const pair = standsAside(reader.part("unasked", { kind: "pair", id: key }), [fitItem(fit)], facts.today, datesKnown(facts));
    if (pair.back) split.back.set(key, pair.back);
    const by = notice ?? pair.held;
    if (by) split.aside.push({ fit, by, whole: notice != null });
    else split.kept.push(fit);
  }
  return split;
}

/** Pure. The close fits nobody has asked about, less what this team set aside. */
export const unaskedFits = (facts: BriefingFacts, request: { funder: string | null; months: number }): Fit[] => splitFits(facts, request).kept;

const fitItem = (f: Fit): Item => ({ id: matchKey(f.notice.id, f.person.id), day: f.date, funder: f.notice.funder });

/** Pure. What was set aside inside Unasked fits, a line for each pair and one for each whole notice. */
function fitAsides(split: SplitFits, today: string): AsideLine[] {
  const out = new Map<string, AsideLine>();
  for (const { fit, by, whole } of split.aside) out.set(by.id, whole ? asideLine(by, fit.notice.title, today, "Not pursuing") : asideLine(by, `${fit.person.name}, ${fit.notice.title}`, today));
  return Array.from(out.values());
}

function openFits(facts: BriefingFacts, request: { funder: string | null; months: number }): Fit[] {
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

function fitRow(f: Fit, facts: BriefingFacts, months: number, part: (id: string, item: Item) => Part): FitRow {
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
    ...part(matchKey(f.notice.id, f.person.id), fitItem(f)),
  };
}

/** Pure. The finding, or null when too few pairs meet the rule. */
export function buildUnasked(facts: BriefingFacts, request: Pick<BriefingRequest, "funder" | "months">): Draft | null {
  const split = splitFits(facts, request);
  const fits = split.kept;
  if (fits.length < UNASKED_MIN) return null;
  const key = `unasked:${scopeKey(facts)}`;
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

  if (split.aside.length) why.push(asideCount(split.aside.length));

  const ahead = fits.filter((f) => f.slack >= 0).map((f) => f.start).sort();
  const start = ahead[0] ?? fits.map((f) => f.start).sort()[0]!;
  const about = cluster?.community ?? chosen ?? null;
  const weeks = about?.since ? Math.floor(calendarDaysBetween(about.since, facts.today) / 7) : null;
  const shortRecord = about && weeks != null && weeks >= 0 && weeks < SHORT_RECORD_WEEKS ? ` ${about.label} has been in Prospera since ${shortDate(about.since!, facts.today)}, so its record is ${weeks < 1 ? "less than a week" : countOf(weeks, "week")} long.` : "";

  const rows = base.slice(0, ROWS_SHOWN).map((f) =>
    fitRow(f, facts, request.months, (id, item) => ({ target: facts.settle.state === "ready" ? { key, subject: { kind: "pair", id }, signature: signatureOf([item]) } : null, back: split.back.get(id) ?? null })),
  );
  const items = fits.map(fitItem);
  const rest = fits.length - rows.length;
  return {
    key,
    items,
    signature: signatureOf(items, { until: monthsOn(facts.today, request.months), funder: request.funder }),
    asides: fitAsides(split, facts.today),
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

/**
 * Pure. The people this team set aside in this finding, and why any of them
 * are back. A person is held while the last ask on record is the one that was
 * there when they were set aside.
 */
function splitPeople(facts: BriefingFacts): { held: Map<string, SetAside>; back: Map<string, string>; itemOf: (id: string) => Item } {
  const last = asksByPerson(facts.messages?.sends ?? [], new Set((facts.people ?? []).map((p) => p.id)));
  const itemOf = (id: string): Item => ({ id, day: last.get(id)?.last.day ?? null });
  const reader = settleReader(facts.settle);
  const held = new Map<string, SetAside>();
  const back = new Map<string, string>();
  for (const p of facts.people ?? []) {
    const a = standsAside(reader.part("asking", { kind: "person", id: p.id }), [itemOf(p.id)], facts.today);
    if (a.held) held.set(p.id, a.held);
    if (a.back) back.set(p.id, a.back);
  }
  return { held, back, itemOf };
}

function peopleAsides(facts: BriefingFacts): AsideLine[] {
  const { held } = splitPeople(facts);
  return (facts.people ?? []).flatMap((p) => (held.has(p.id) ? [asideLine(held.get(p.id)!, p.name, facts.today)] : []));
}

/** Pure. The finding, or null when neither half has anything to say, or messages could not be read. */
export function buildAsking(given: BriefingFacts, request: Pick<BriefingRequest, "funder">): Draft | null {
  if (!given.messages || !given.people?.length) return null;
  const { held, back, itemOf } = splitPeople(given);
  // Someone set aside is left out of every count here, on both sides.
  const facts = { ...given, messages: given.messages, people: given.people.filter((p) => !held.has(p.id)) };
  if (!facts.people.length) return null;
  const key = `asking:${scopeKey(facts)}`;
  const part = (id: string): Part => ({ target: facts.settle.state === "ready" ? { key, subject: { kind: "person", id }, signature: signatureOf([itemOf(id)]) } : null, back: back.get(id) ?? null });
  const asideWhy = held.size ? [asideCount(held.size)] : [];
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
      { heading: silentLine, rows: [...quiet].sort((a, b) => (b.open ?? 0) - (a.open ?? 0) || a.name.localeCompare(b.name)).map((p) => ({ id: p.id, name: p.name, href: hrefOf(p, slug), open: openWord(p), ...part(p.id) })) }
    : null;
  const filtered = request.funder ? ["This finding counts every ask, whichever funder is chosen."] : [];
  const rests = (items: Item[]) => ({ items, signature: signatureOf(items) });
  const frame = { key, asides: peopleAsides(given), lens: "attention" as const, overline: "Where the asking goes", start: null, careful: false, move: null, because: { lead: "No date presses.", reason: "because it shapes who hears from this office at all." } };

  if (!lean) {
    return {
      ...frame,
      ...rests(quiet.map((p) => ({ id: `quiet:${p.id}` }))),
      figure: { value: String(quiet.length), label: "People, no message on record", amber: false },
      headline: silentLine,
      why: asideWhy,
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

  // Someone set aside in Continuity is in hand, so it is not said of them here.
  const ending = new Map([...splitRenewals(facts).all].map((r) => [r.person.id, r.at.last.end]));
  const both = lean.people.filter((c) => ending.has(c.personId)).sort((a, b) => ending.get(a.personId)!.localeCompare(ending.get(b.personId)!));
  if (both.length === 1) why.push(`${nameOf(both[0]!.personId)}, asked ${word(both[0]!.asks)} times, has an NIH award ending in ${monthOf(ending.get(both[0]!.personId)!)}.`);
  else if (both.length) why.push(`${Word(both.length)} of them have NIH awards of their own that all end within ${RENEWAL_WINDOW_MONTHS} months, the first in ${monthOf(ending.get(both[0]!.personId)!)}.`);

  why.push(...asideWhy);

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
    ...rests(lean.people.map((p) => ({ id: `asked:${p.personId}`, day: p.last.day }))),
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
        return { id: p.id, name: p.name, href: hrefOf(p, slug), role: roleOf(p, facts), asks: c.asks, count: countOf(c.asks, "ask"), stands: standsOf(c.last), ...part(p.id) };
      }),
      also: alsoIds.length
        ? {
            rows: alsoIds.slice(0, ALSO_IN_RANGE_SHOWN).map((id) => {
              const p = people.get(id)!;
              return { id, name: p.name, href: hrefOf(p, slug), role: roleOf(p, facts), line: `In range for ${facts.cutShort ? "at least " : ""}${word(beside.get(id)!)} of those notices.`, last: lastOf(id), ...part(id) };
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
// Continuity (3.5)
// ---------------------------------------------------------------------------

const SHORT = MONTHS.map((m) => m.slice(0, 3));
/** Pure. "Nov 2027". */
const monthOf = (iso: string): string => `${SHORT[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const yearDay = (iso: string): string => `${shortDate(iso)}, ${iso.slice(0, 4)}`;
/** Pure. Everyone's awards, where they were read. */
const awardsOf = (facts: BriefingFacts) => (typeof facts.awards === "object" ? facts.awards : null);
export const awardsKnown = (facts: BriefingFacts): boolean => Boolean(facts.people && awardsOf(facts));

export type Renewer = { person: BriefingPerson; at: Continuity };
export type RenewalGroup = { by: RenewalCycle; people: Renewer[] };
type SplitRenewals = {
  /** Everyone below, less those set aside. */
  all: Renewer[];
  /** By the last renewal date without a gap, the nearest first. */
  groups: RenewalGroup[];
  /** Every date still ahead leaves a gap. */
  past: Renewer[];
  /** Their last award is of a type with no renewal date here. */
  undated: Renewer[];
  held: Map<string, SetAside>;
  back: Map<string, string>;
};

const renewItem = (r: Renewer): Item => ({ id: `renew:${r.person.id}`, day: r.at.last.end });

/** Pure. The people in scope whose own NIH awards all end inside the renewal window, by the last date a renewal could be sent without a gap, and the ones this team set aside. */
export function splitRenewals(facts: BriefingFacts): SplitRenewals {
  const out: SplitRenewals = { all: [], groups: [], past: [], undated: [], held: new Map(), back: new Map() };
  const awards = awardsOf(facts);
  if (!awards) return out;
  const reader = settleReader(facts.settle);
  for (const person of facts.people ?? []) {
    const at = continuityOf(awards.get(person.id), facts.today);
    if (!at) continue;
    const { held, back } = standsAside(reader.part("continuity", { kind: "person", id: person.id }), [renewItem({ person, at })], facts.today);
    if (held) out.held.set(person.id, held);
    else out.all.push({ person, at });
    if (back) out.back.set(person.id, back);
  }
  out.all.sort((a, b) => a.at.last.end.localeCompare(b.at.last.end) || a.person.name.localeCompare(b.person.name));
  for (const r of out.all) {
    const { by, gap } = r.at;
    if (by) {
      const group = out.groups.find((g) => g.by.due === by.due);
      if (group) group.people.push(r);
      else out.groups.push({ by, people: [r] });
    } else (gap ? out.past : out.undated).push(r);
  }
  out.groups.sort((a, b) => a.by.due.localeCompare(b.by.due));
  return out;
}

const renewAsides = (facts: BriefingFacts, held: ReadonlyMap<string, SetAside>): AsideLine[] => (facts.people ?? []).flatMap((p) => (held.has(p.id) ? [asideLine(held.get(p.id)!, p.name, facts.today)] : []));

const investigators = (n: number): string => (n === 1 ? "investigator" : "investigators");
const awardLine = (a: OwnAward): string => `${a.types.join(" / ") || "An NIH award"} ends ${yearDay(a.end)}.`;

/** Pure. "Six investigators would need to renew by Mar 5 to avoid a gap in NIH funding." */
export const renewalHeadline = (g: RenewalGroup, facts: BriefingFacts, months: number): string =>
  `${Word(g.people.length)} ${investigators(g.people.length)}${facts.community ? ` in ${facts.community.label}` : ""} would need to renew by ${dateIn(g.by.due, facts.today, months)} to avoid a gap in NIH funding.`;

/** Pure. When their awards end, and when a renewal sent on the date can start. */
export function renewalWhy(g: RenewalGroup, facts: BriefingFacts, months: number): string {
  const ends = g.people.map((r) => r.at.last.end).sort();
  const [first, last] = [monthOf(ends[0]!), monthOf(ends[ends.length - 1]!)];
  const starts = g.by.starts.map((s) => `${MONTHS[Number(s.slice(5, 7)) - 1]}`).join(" or ");
  return `${g.people.length === 1 ? "The last NIH award of their own ends" : "The last NIH awards of their own end"} ${first === last ? `in ${first}` : `between ${first} and ${last}`}. A renewal sent on ${dateIn(g.by.due, facts.today, months)} can start in ${starts} ${g.by.starts[0]!.slice(0, 4)}.`;
}

/** Pure. The day work on a renewal would usually start. An R01 or U01 is a large application. */
export const renewalStart = (by: RenewalCycle, facts: BriefingFacts): string => startByOf(by.due, "large", facts.calendar);

/** Pure. One person as both views list them. The link opens their own Funding section, which holds the same dates. */
export function renewRow(r: Renewer, facts: BriefingFacts, back: ReadonlyMap<string, string>): RenewRow {
  const slug = slugOf(facts);
  const { person: p, at } = r;
  // Developing and Submitted are facts from Outreach. Neither is taken to be a renewal.
  const working = Array.from(facts.stands).flatMap(([key, state]) => {
    const [noticeId, personId] = key.split(":") as [string, string];
    const title = facts.notices?.get(noticeId)?.title;
    return personId === p.id && (state === "developing" || state === "submitted") ? [`${STATE_WORD[state]} in Outreach: ${title ?? "a notice that is no longer listed"}.`] : [];
  });
  return {
    id: p.id,
    name: p.name,
    href: p.page === false ? null : withCommunity(`${ORBIT_ROOT}/people/${p.id}?tab=funding`, slug),
    role: roleOf(p, facts),
    awards: at.running.map(awardLine).join(" "),
    gap: at.gap,
    fact: working.sort().join(" ") || null,
    end: at.last.end,
    target: facts.settle.state === "ready" ? { key: `continuity:${scopeKey(facts)}`, subject: { kind: "person", id: p.id }, signature: signatureOf([renewItem(r)]) } : null,
    back: back.get(p.id) ?? null,
  };
}

/** Pure. The finding, or null when no renewal date without a gap falls in the period, or awards could not be read. */
export function buildContinuity(facts: BriefingFacts, request: Pick<BriefingRequest, "funder" | "months">): Draft | null {
  const { groups, past, undated, held, back } = splitRenewals(facts);
  const [near, ...later] = groups;
  if (!near || near.by.due > monthsOn(facts.today, request.months)) return null;
  const slug = slugOf(facts);
  const { months } = request;
  const { today } = facts;
  const due = dateIn(near.by.due, today, months);
  const start = renewalStart(near.by, facts);
  const n = near.people.length;
  const row = (r: Renewer) => renewRow(r, facts, back);

  const why = [renewalWhy(near, facts, months)];
  if (past.length) why.push(`${Word(past.length)} more ${past.length === 1 ? "is" : "are"} already past that point: their awards end before a renewal sent on the next date could start.`);
  if (held.size) why.push(asideCount(held.size));

  // The drawing runs from today to the last end date in it.
  const ends = near.people.map((r) => r.at.last.end).sort();
  const span = calendarDaysBetween(today, ends[ends.length - 1]!);
  const x = (iso: string) => calendarDaysBetween(today, iso) / span;
  const years: Array<{ year: string; x: number }> = [];
  for (let y = Number(today.slice(0, 4)) + 1; `${y}-01-01` <= ends[ends.length - 1]!; y++) years.push({ year: String(y), x: x(`${y}-01-01`) });

  // Whoever is past the date is part of what was set aside. Later dates are not: each is a finding when its turn comes.
  const items = [...near.people, ...past].map(renewItem);
  return {
    key: `continuity:${scopeKey(facts)}`,
    items,
    signature: signatureOf(items, { until: [...ends, ...past.map((r) => r.at.last.end)].sort().pop() }),
    asides: renewAsides(facts, held),
    lens: "continuity",
    figure: { value: String(n), label: `Renew by ${due}`, amber: calendarDaysBetween(today, start) <= SOON_START_DAYS },
    overline: "Funding continuity · NIH awards on record",
    headline: renewalHeadline(near, facts, months),
    why,
    grades: [
      { kind: "record", short: "Award end dates from NIH RePORTER", text: "Award end dates, as NIH RePORTER lists them." },
      { kind: "inferred", short: "The last date without a gap", text: "The last date without a gap, worked out from NIH’s standard renewal dates and earliest start dates." },
      { kind: "absent", short: "Renewals under review, other funders", text: "Whether a renewal is being prepared or is under review. A no-cost extension. Money from foundations or industry." },
    ],
    because: { lead: null, reason: start < today ? `because the date is fixed, and the usual start for an application this size was ${dateIn(start, today, months)}.` : `because the date is fixed, and an application this size usually starts by ${dateIn(start, today, months)}.` },
    start,
    careful: false,
    evidence: {
      kind: "continuity",
      heading: "When their last award ends",
      today: `Today, ${shortDate(today)}`,
      years,
      mark: { x: x(near.by.due), label: `${due}, the last renewal date without a gap` },
      rows: near.people.map((r) => ({ ...row(r), x: x(r.at.last.end), label: `Ends ${yearDay(r.at.last.end)}`, gold: calendarDaysBetween(today, r.at.last.end) < SOON_DAYS })),
      past: past.map(row),
      undated: undated.map(row),
    },
    notes: [
      "These are people whose own NIH awards on record all end inside the window.",
      "A no-cost extension keeps an award open and adds no money.",
      ...later.map((g) => `${Word(g.people.length)} more ${g.people.length === 1 ? "has" : "have"} until ${dateIn(g.by.due, today, months)}.`),
      ...(request.funder ? ["This finding counts NIH awards, whichever funder is chosen."] : []),
    ],
    move: { label: "See these on the calendar", href: withCommunity(`${ORBIT_ROOT}/landscape?view=ahead${months > DEFAULT_PERIOD_MONTHS ? `&months=${months}` : ""}`, slug) },
  };
}

// ---------------------------------------------------------------------------
// Teams (3.6, 3.7)
// ---------------------------------------------------------------------------

type NoticeRange = { notice: CatalogNotice; time: NoticeTime; pairs: BriefingPair[]; moving: boolean };

/** Pure. The notices open with a date in the period, each with the people in scope in range for it whom nobody has asked. The nearest start still ahead comes first, then the ones whose usual start has passed. */
function unaskedRange(facts: BriefingFacts, request: { funder: string | null; months: number }): NoticeRange[] {
  if (!facts.notices || !facts.standingRead || facts.matching !== "ready") return [];
  const people = peopleById(facts);
  const until = monthsOn(facts.today, request.months);
  const moving = movingNotices(facts);
  const byNotice = new Map<string, BriefingPair[]>();
  for (const p of facts.pairs) if (p.state === "new" && people.has(p.personId)) byNotice.set(p.opportunityId, [...(byNotice.get(p.opportunityId) ?? []), p]);
  const out: NoticeRange[] = [];
  for (const [id, pairs] of Array.from(byNotice)) {
    const notice = facts.notices.get(id);
    if (!notice || (request.funder && notice.funder !== request.funder)) continue;
    const time = timeOf(notice, facts, until);
    if (time) out.push({ notice, time, pairs: pairs.sort((a, b) => people.get(a.personId)!.name.localeCompare(people.get(b.personId)!.name) || a.personId.localeCompare(b.personId)), moving: moving.has(id) });
  }
  const past = (n: NoticeRange) => n.time.start < facts.today;
  return out.sort((a, b) => Number(past(a)) - Number(past(b)) || (past(a) ? -1 : 1) * a.time.start.localeCompare(b.time.start) || a.notice.title.localeCompare(b.notice.title) || a.notice.id.localeCompare(b.notice.id));
}

const togetherIn = (facts: BriefingFacts): Together | null => (facts.together && facts.together !== "off" ? facts.together : null);

/** Pure. "They sit in two communities." Null where that cannot be said of all of them. */
function placesOf(people: readonly BriefingPerson[], facts: BriefingFacts): string | null {
  if (facts.communities.length < 2 || facts.communities.some((c) => !c.members)) return null;
  const every = facts.communities.filter((c) => people.every((p) => c.members!.has(p.id)));
  if (every.length) return `All are in ${listOf(every.map((c) => c.label))}.`;
  if (people.some((p) => !facts.communities.some((c) => c.members!.has(p.id)))) return null;
  return `They sit in ${word(facts.communities.filter((c) => people.some((p) => c.members!.has(p.id))).length)} communities.`;
}

/** Pure. The people on a line, and their assessments under it. */
function teamEvidence(range: NoticeRange, people: readonly BriefingPerson[], facts: BriefingFacts): Evidence {
  const slug = slugOf(facts);
  const t = togetherIn(facts);
  const tier = new Map(range.pairs.map((p) => [p.personId, orbitTier(p.tier)]));
  const by = new Map(people.map((p) => [p.id, p]));
  const { order, ...line } = t ? lineOf(people, t) : { order: [], links: [], says: [], note: null };
  const rest = people.length - ROWS_SHOWN;
  return {
    kind: "team",
    noticeId: range.notice.id,
    line: t ? { ...line, people: order.map(({ id, name }) => ({ id, name, tier: tier.get(id)!, place: facts.communities.filter((c) => c.members?.has(id)).map((c) => c.label).join(" · ") || by.get(id)!.role })) } : null,
    unread: t ? null : facts.together === "off" ? "This site does not read Atlas, so papers together are not shown." : "Papers together could not be read just now, so no line is drawn between them.",
    rows: people.slice(0, ROWS_SHOWN).map((p) => ({ id: p.id, name: p.name, href: p.page !== false && t?.held.has(p.id) ? connectionsHref(slug)(p.id) : hrefOf(p, slug), role: roleOf(p, facts), tier: tier.get(p.id)! })),
    more: rest > 0 ? `${facts.cutShort ? `At least ${word(rest)}` : Word(rest)} more ${rest === 1 ? "is" : "are"} on the notice’s page.` : null,
  };
}

const noticeOf = ({ notice, time }: NoticeRange, facts: BriefingFacts, months: number): NonNullable<Finding["notice"]> => ({
  title: notice.title,
  href: opportunityHref(notice.id, slugOf(facts)),
  facts: `${factsLine(notice, { limited: facts.internal?.has(notice.id) ?? false, today: facts.today })} · ${dateIn(time.date, facts.today, months)}`,
});

const NO_PAPER_NOTE = "No paper together is a fact about the record. It does not say whether two people have met.";
const soon = (start: string, facts: BriefingFacts): boolean => calendarDaysBetween(facts.today, start) <= SOON_START_DAYS;

/** Pure. One team award with several people in range, none of them asked. */
function teamDraft(range: NoticeRange, facts: BriefingFacts, months: number): Draft {
  const { notice, time, pairs } = range;
  const byId = peopleById(facts);
  const people = pairs.map((p) => byId.get(p.personId)!);
  const n = people.length;
  const t = togetherIn(facts);
  const past = time.start < facts.today;
  const day = dateIn(time.start, facts.today, months);
  const usual = time.size === "letter" ? `a letter of intent usually takes ${countOf(time.usual, "working day")}` : `a team award usually takes ${countOf(time.usual, "working day")} to bring together`;
  const items = pairs.map((p): Item => ({ id: matchKey(notice.id, p.personId), day: time.date, funder: notice.funder }));
  const count = facts.cutShort ? `At least ${word(n)}` : Word(n);
  const about = noticeOf(range, facts, months);
  return {
    key: `team:${notice.id}`,
    about: `A team, ${notice.title}`,
    items,
    signature: signatureOf(items),
    asides: [],
    lens: "teams",
    figure: past ? { value: String(time.working), label: "Working days left", amber: true } : { value: String(workingDaysBetween(facts.today, time.start, facts.calendar)), label: "Working days to start", amber: true },
    overline: "A team nobody has convened",
    headline: `${count} people ${facts.community ? `in ${facts.community.label}` : "here"} are in range for one team award. None has been asked.`,
    notice: about,
    why: [placesOf(people, facts), ...(t ? papersWhy(people, t) : [])].filter((s): s is string => s != null),
    grades: [
      { kind: "record", short: t ? "Assessments, and papers together" : "Assessments", text: `${Word(n)} assessments, each with its cited records.${t ? " Papers together, counted from Atlas." : ""}` },
      { kind: "absent", short: "Who could lead what, or is planning this", text: "Which part of the award each person could lead. Whether any of them is planning this already, or has met the others." },
    ],
    because: { lead: null, reason: `because ${usual}. ${past ? `That put the start at ${day}, so what is left is short of that.` : `That puts the start at ${day}.`}` },
    start: time.start,
    careful: false,
    evidence: teamEvidence(range, people, facts),
    notes: t ? [NO_PAPER_NOTE] : [],
    move: { label: "Open the notice", href: about.href },
  };
}

type Duo = { a: BriefingPerson; b: BriefingPerson; join: Join; notices: NoticeRange[] };

/** Pure. Two people in range for one notice who share subjects and no paper. */
function pairDraft(duo: Duo, facts: BriefingFacts, months: number): Draft {
  const { a, b, join, notices } = duo;
  const range = notices[0]!;
  const more = notices.length - 1;
  const items = notices.map(({ notice, time }): Item => ({ id: `pair:${notice.id}`, day: time.date, funder: notice.funder }));
  const about = noticeOf(range, facts, months);
  const { start } = range.time;
  const linked = [a, b].find((p) => p.page !== false);
  return {
    key: `pair:${[a.id, b.id].sort().join(".")}`,
    about: `${a.name} and ${b.name}`,
    items,
    signature: "",
    asides: [],
    lens: "teams",
    figure: { value: "2", label: "People, no joint paper", amber: soon(start, facts) },
    overline: "Two people, one notice",
    headline: `${a.name} and ${b.name} are both in range for one notice. No paper on record names both.`,
    notice: about,
    why: [subjectsWhy(join), ...(more ? [`They are both in range for ${word(more)} more ${more === 1 ? "notice" : "notices"} in this period.`] : [])],
    grades: [
      { kind: "record", short: "Two assessments, and the subjects they share", text: "Two assessments. No paper in Atlas names both. The subjects they share." },
      { kind: "absent", short: "Whether their work would fit together", text: "Whether their work would fit together on this notice. Whether they know each other, or want to work together." },
    ],
    because: { lead: null, reason: `because work on this notice would usually ${start < facts.today ? "have started" : "start"} by ${dateIn(start, facts.today, months)}.` },
    start,
    careful: false,
    evidence: teamEvidence({ ...range, pairs: range.pairs.filter((p) => p.personId === a.id || p.personId === b.id) }, [a, b], facts),
    notes: [NO_PAPER_NOTE],
    move: { label: "Open the notice", href: about.href },
    also: linked ? { label: "See how they connect", href: connectionsHref(slugOf(facts))(linked.id) } : null,
  };
}

/**
 * Pure. The findings about several people: at most `TEAM_FINDINGS` team
 * awards and `PAIR_FINDINGS` pairs, beside any the team has set aside.
 * `passed` is each notice left out because the team is not pursuing it.
 */
export function buildTeams(facts: BriefingFacts, request: Pick<BriefingRequest, "funder" | "months">): { drafts: Draft[]; passed: AsideLine[] } {
  const reader = settleReader(facts.settle);
  const passed: AsideLine[] = [];
  const open: NoticeRange[] = [];
  const isTeam = (r: NoticeRange) => !r.moving && isTeamAward(r.notice.code, r.pairs.length);
  for (const r of unaskedRange(facts, request)) {
    const by = r.moving ? null : noticeAside(facts, reader, r.notice.id, r.time.date).held;
    if (!by) open.push(r);
    else if (isTeam(r)) passed.push(asideLine(by, r.notice.title, facts.today, "Not pursuing"));
  }
  const drafts: Draft[] = [];
  /** Takes each in turn until enough are listed. One set aside takes no place. */
  const take = <T,>(from: readonly T[], most: number, draft: (x: T) => Draft): T[] => {
    let left = most;
    const taken: T[] = [];
    for (const x of from) {
      if (!left) break;
      const d = draft(x);
      if (!standsAside(reader.whole(d.key), d.items, facts.today, datesKnown(facts)).held) left -= 1;
      drafts.push(d);
      taken.push(x);
    }
    return taken;
  };
  const teams = new Set(take(open.filter(isTeam), TEAM_FINDINGS, (r) => teamDraft(r, facts, request.months)));

  const t = togetherIn(facts);
  if (t) {
    const byId = peopleById(facts);
    const duos = new Map<string, Duo>();
    for (const r of open)
      r.pairs.forEach((x, i) => r.pairs.slice(i + 1).forEach((y) => {
        const join = joinOf(t, x.personId, y.personId);
        if (!join?.subjects.length || join.papers) return;
        const key = joinKey(x.personId, y.personId);
        const duo = duos.get(key) ?? { a: byId.get(x.personId)!, b: byId.get(y.personId)!, join, notices: [] };
        duo.notices.push(r);
        duos.set(key, duo);
      }));
    const reach = { until: monthsOn(facts.today, request.months), funder: request.funder };
    // A pair whose only notices are drawn as teams above is on the line there already.
    const own = Array.from(duos.values()).flatMap((d) => {
      const elsewhere = d.notices.filter((r) => !teams.has(r));
      return elsewhere.length ? [{ ...d, notices: elsewhere }] : [];
    });
    own.sort((a, b) => b.join.subjects.length - a.join.subjects.length || open.indexOf(a.notices[0]!) - open.indexOf(b.notices[0]!) || a.a.name.localeCompare(b.a.name) || a.b.name.localeCompare(b.b.name));
    take(own, PAIR_FINDINGS, (d) => {
      const draft = pairDraft(d, facts, request.months);
      return { ...draft, signature: signatureOf(draft.items, reach) };
    });
  }
  return { drafts, passed };
}

// ---------------------------------------------------------------------------
// Positioning (3.8)
// ---------------------------------------------------------------------------

export const fieldsIn = (facts: BriefingFacts): FieldFacts | null => (facts.fields && facts.fields !== "off" ? facts.fields : null);

/** Pure. Everyone and everything in their fields, or null where people, notices or fields could not be read. */
export function fieldMapOf(facts: BriefingFacts): FieldMap | null {
  const had = MAPS.get(facts);
  if (had !== undefined) return had;
  const f = fieldsIn(facts);
  const open = openNotices(facts);
  const map = f && open && facts.people ? fieldMap(facts, f, open) : null;
  MAPS.set(facts, map);
  return map;
}
/** The findings, the filter and the blind spots of one page all ask for the same map. Facts are never changed once read. */
const MAPS = new WeakMap<BriefingFacts, FieldMap | null>();

/** Pure. One field in full, for a finding and for the Field view alike. */
export function fieldDetail(field: FieldHere, facts: BriefingFacts): FieldDetail {
  const f = fieldsIn(facts)!;
  const slug = slugOf(facts);
  const people = peopleById(facts);
  const marksOf = noticeMarks(facts, movingNotices(facts));
  const branches = branchesOf(field.key);
  return {
    key: field.key,
    name: field.name,
    href: fieldHref({ lens: null, field: field.key }, slug),
    picture: pictureOf(field, facts, marksOf, runupDays(facts)),
    people: field.people.map(({ id, name }) => ({ id, name, href: hrefOf(people.get(id)!, slug), role: roleOf(people.get(id)!, facts), why: personWhy(f.people.get(id), field.key), mark: reachMark(facts, id) })),
    notices: field.notices.map((n) => ({ id: n.id, title: n.title, href: opportunityHref(n.id, slug), facts: factsLine(n, { limited: facts.internal?.has(n.id) ?? false, today: facts.today }), date: dueLine(n, facts), ...marksOf(n.id), why: noticeWhy(f.notices.get(n.id)) })),
    left: [
      field.services ? `${Word(field.services)} more open ${field.services === 1 ? "notice pays" : "notices pay"} for services or programs and not for research. ${field.services === 1 ? "It is" : "They are"} not counted here.` : null,
      field.forecasts ? `${Word(field.forecasts)} ${field.forecasts === 1 ? "is" : "are"} announced and not open yet.` : null,
    ].filter((s): s is string => s != null),
    defined: branches ? `${field.name} holds these parts of the National Library of Medicine’s subject list, and what stands under them: ${branches.join("; ")}.` : `${field.name} is a part of the National Library of Medicine’s subject list. Subjects that no named field holds are shown under the part they belong to.`,
  };
}

/** "federal notice" while that is true of all of them. */
const noticeKind = (notices: readonly CatalogNotice[]): string => (notices.some((n) => n.foundation) ? "notice" : "federal notice");
const NOT_BY_SUBJECT = "A notice is placed by what it is chiefly about. One about a disease may still call for this work.";

/** Pure. The caveat every quiet field carries (3.8). It names foundations as absent only while the catalog holds none of theirs. */
export const quietCaveat = (foundations: number): string => `This may be a gap in the catalog and not in the funding. ${foundations ? `Prospera holds ${foundations} foundation or industry ${foundations === 1 ? "notice" : "notices"} and the rest are federal` : "Prospera holds federal notices only"}, and foundations and industry pay for much of this field. NIH parent announcements are always open and are not counted here.`;

/** Pure. What fields rest on that is not on record. */
function unplacedLine(map: FieldMap): string {
  const { unread, unsettled } = map.notices;
  const nobody = map.people.notInAtlas + map.people.unplaced;
  return [
    unread ? `${Word(unread)} open ${unread === 1 ? "notice has" : "notices have"} not been read for ${unread === 1 ? "its" : "their"} subjects.` : null,
    unsettled ? `${Word(unsettled)} could not be settled.` : null,
    nobody ? `${Word(nobody)} ${nobody === 1 ? "investigator is" : "investigators are"} in no field.` : null,
    NOT_BY_SUBJECT,
  ].filter(Boolean).join(" ");
}

function positioningDraft(kind: "thin" | "quiet", field: FieldHere, map: FieldMap, facts: BriefingFacts, request: Pick<BriefingRequest, "funder">): Draft {
  const { people, notices } = field;
  const detail = fieldDetail(field, facts);
  const about = inSentence(field.name);
  const where = facts.community ? `in ${facts.community.label}` : "here";
  const open = notices.length;
  const kindWord = noticeKind(notices);
  const items: Item[] = [{ id: `field:${field.key}` }, ...notices.map((n) => ({ id: n.id }))];
  const why: string[] = [];
  if (kind === "thin") {
    const near = dateOf(notices[0]!, facts);
    if (near) why.push(`The nearest date is ${dateIn(near, facts.today, 12)}.`);
    // Said only when it is known of every one of them.
    if (detail.notices.every((n) => n.fit !== "unknown")) {
      const nobody = detail.notices.filter((n) => n.fit === "nobody").length;
      const waiting = detail.notices.filter((n) => n.fit === "not_assessed").length;
      if (nobody) why.push(nobody === open ? "Nobody is in range for any of them." : `Nobody is in range for ${word(nobody)} of them.`);
      if (waiting) why.push(waiting === open ? "None has been assessed yet." : `${Word(waiting)} ${have(waiting)} not been assessed.`);
    }
    if (detail.notices.every((n) => n.asked === false)) why.push("Nobody has been asked or shortlisted for any of them.");
  } else why.push(quietCaveat((openNotices(facts) ?? []).filter((n) => n.foundation).length));
  const n = people.length;
  return {
    key: `${kind}:${scopeKey(facts)}.${plainKey(field.key)}`,
    about: `${field.name}, ${kind === "thin" ? "many notices and few people" : "a quiet strength"}`,
    items,
    signature: signatureOf(items),
    asides: [],
    lens: "positioning",
    figure: kind === "thin" ? { value: String(open), label: `Open notices, ${countOf(n, "person", "people")}`, amber: false } : { value: String(n), label: `People, ${countOf(open, "open notice")}`, amber: false },
    overline: kind === "thin" ? "Many notices, few people" : "A quiet strength",
    headline:
      kind === "thin"
        ? `${Word(open)} ${kindWord}s on ${about} are open. ${Word(n)} ${n === 1 ? "person" : "people"} ${where} ${n === 1 ? "works" : "work"} on it.`
        : `${Word(n)} people ${where === "here" ? "" : `${where} `}work on ${about}. ${open ? `${Word(open)} ${kindWord}${open === 1 ? " is" : "s are"} open for them.` : "No open notice in the catalog is about it."}`,
    why,
    grades: [
      { kind: "record", short: "What each notice is about, and published papers", text: "What each notice was read to be about, with its own words. The papers behind each person’s themes, counted from Atlas." },
      { kind: "inferred", short: "Who works in the field", text: "Who works in the field: a theme of theirs belongs to it, with at least three papers in ten years. A rule places them. Nobody has confirmed it." },
      kind === "thin"
        ? { kind: "absent", short: "Work not published yet, and notices placed elsewhere", text: `Work that is not published yet. ${unplacedLine(map)}` }
        : { kind: "absent", short: "Foundations, industry, and notices placed elsewhere", text: `What foundations and industry have open. ${unplacedLine(map)}` },
    ],
    because: { lead: null, reason: kind === "thin" ? "because many notices are open in it for each person who works on it." : "because it rests on what the catalog holds, which is not all there is." },
    start: null,
    careful: kind === "quiet",
    evidence: { kind: "field", detail },
    notes: request.funder ? ["This finding counts every open notice, whichever funder is chosen."] : [],
    move: { label: "See it in the Field", href: detail.href },
  };
}

/** Pure. At most `THIN_FINDINGS` fields with many notices and few people (across all communities only: a community built around one field has few people in every other, and that is no finding), and `QUIET_FINDINGS` quiet ones, beside any the team has set aside. */
export function buildPositioning(facts: BriefingFacts, request: Pick<BriefingRequest, "funder" | "field">): Draft[] {
  const map = fieldMapOf(facts);
  if (!map) return [];
  const reader = settleReader(facts.settle);
  const take = (kind: "thin" | "quiet", fields: readonly FieldHere[], most: number): Draft[] => {
    const out: Draft[] = [];
    let left = most;
    for (const field of fields) {
      if (!left) break;
      if (request.field && field.key !== request.field) continue;
      const d = positioningDraft(kind, field, map, facts, request);
      if (!standsAside(reader.whole(d.key), d.items, facts.today).held) left -= 1;
      out.push(d);
    }
    return out;
  };
  return [...take("thin", slugOf(facts) ? [] : thinFields(map), THIN_FINDINGS), ...take("quiet", quietFields(map), QUIET_FINDINGS)];
}

/** Pure. The facts with only the notices of one field, for the findings a field narrows. */
export function inField(facts: BriefingFacts, field: string | null): BriefingFacts {
  const f = fieldsIn(facts);
  if (!field || !f || !facts.notices) return facts;
  return { ...facts, notices: new Map(Array.from(facts.notices).filter(([id]) => (f.notices.get(id)?.shelves as string[] | undefined)?.includes(field))) };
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
export const briefingHeadline = (n: number, settled = 0): string => (n === 0 ? (settled ? ALL_SETTLED : NOTHING_STANDS_OUT) : `${Word(n)} ${n === 1 ? "thing" : "things"} you may be missing.`);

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

/** Pure. The notices someone could apply to now. A sponsor may list a notice as open when nothing can be sent in, and that one is not counted. A parent announcement is always open and is matched to nobody, so it is not one of them either. */
export function openNotices(facts: BriefingFacts): CatalogNotice[] | null {
  return facts.notices ? Array.from(facts.notices.values()).filter((n) => n.bucket === "open" && !isParentAnnouncement(n.title, n.scope)) : null;
}

/** Pure. How many notices the sponsor lists as open that `openNotices` leaves out, because nothing can be sent in now or the dates need checking. */
const listedOnly = (facts: BriefingFacts): number => Array.from(facts.notices?.values() ?? []).filter((n) => listedOpen(n) && n.bucket !== "open" && !isParentAnnouncement(n.title, n.scope)).length;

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
    const listed = listedOnly(facts);
    if (listed) add("listed-only", listed, `${listed === 1 ? "notice is" : "notices are"} listed as open by the sponsor and not counted here, because nothing can be sent in now or the dates need checking.`);
  }
  // An award that could not be read, or was never loaded, is not known. It is never none.
  const awards = awardsOf(facts);
  if (awards && facts.people) {
    out.push({ key: "awards", count: null, text: RUNWAY_CAVEAT, link: null, list: [] });
    const n = facts.people.filter((p) => !awards.get(p.id)).length;
    if (n) add("no-awards", n, `${n === 1 ? "investigator’s NIH awards are" : "investigators’ NIH awards are"} not loaded, so nothing here says when they end.`);
  } else if (!awards) out.push({ key: "awards", count: null, text: "Awards and papers together could not be read.", link: null, list: [] });
  if (awards && facts.together === null) out.push({ key: "together", count: null, text: "Papers together could not be read.", link: null, list: [] });
  const map = fieldMapOf(facts);
  if (map) {
    if (slug) out.push({ key: "thin-scope", count: null, text: "Fields with many notices and few people are looked for across all communities, and not inside one.", link: null, list: [] });
    const { unread } = map.notices;
    if (unread) add("not-read", unread, `open ${unread === 1 ? "notice has" : "notices have"} not been read for what ${unread === 1 ? "it is" : "they are"} about, so no field counts ${unread === 1 ? "it" : "them"}.${quietKnown(map) ? "" : " Until more are read, no field here is called quiet."}`);
    const nobody = map.people.notInAtlas + map.people.unplaced;
    if (nobody) add("no-field", nobody, `${nobody === 1 ? "investigator is" : "investigators are"} in no field, because ${nobody === 1 ? "that person is" : "they are"} not in Atlas or ${nobody === 1 ? "has" : "have"} too few recent papers in any one of them.`);
  }
  out.push({ key: "mail", count: null, text: "Only mail sent from Prospera, or logged in it, is counted. Messages written inside the Investigator view are not.", link: null, list: [] });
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
  const map = fieldMapOf(facts);
  // A field with nothing open is not offered, but an address may still name one. It is then the chosen field, and the page says it is empty.
  const named = asked.field ? fieldsIn(facts)?.names.get(asked.field as ShelfKey) : undefined;
  const fields = (map?.fields ?? []).filter((f) => f.notices.length || f.services || f.key === asked.field).map((f) => ({ key: f.key as string, name: f.name, open: f.notices.length }));
  if (map && named && !fields.some((f) => f.key === asked.field)) fields.push({ key: asked.field!, name: named, open: 0 });
  fields.sort((a, b) => a.name.localeCompare(b.name));
  // A funder or a field that is no longer there reads as none chosen, so an old link still opens the page.
  const request: BriefingRequest = { ...asked, funder: asked.funder && funders.includes(asked.funder) ? asked.funder : null, field: fields.some((f) => f.key === asked.field) ? asked.field : null };
  const narrowed = inField(facts, request.field);
  const bare = fields.find((f) => f.key === request.field && !f.open);

  const empty = facts.people != null && facts.people.length === 0;
  const teams = empty ? { drafts: [], passed: [] } : buildTeams(narrowed, request);
  const drafts = empty ? [] : [buildUnasked(narrowed, request), buildAsking(facts, request), buildContinuity(facts, request), ...teams.drafts, ...buildPositioning(facts, request)].filter((d): d is Draft => d != null);
  const reader = settleReader(facts.settle);
  const seen = facts.settle.state === "ready" ? facts.settle.seen : null;
  // What was seen is noted for the view as it opens, so only that view is compared with it.
  const asOpened = !request.funder && !request.field && request.months === DEFAULT_PERIOD_MONTHS;
  const judged = drafts.map((d) => ({ ...d, ...standsAside(reader.whole(d.key), d.items, facts.today, (d.lens !== "unasked" && d.lens !== "teams") || datesKnown(facts)) }));
  const listed = judged.filter((d) => !d.held);
  const findings: Finding[] = [];
  const settled: BriefingView["settled"] = [];
  for (const { held, back, items, signature, because, about, ...d } of inOrder(judged.filter((x) => !request.lens || x.lens === request.lens))) {
    if (held) {
      settled.push({ ...asideLine(held, about ?? d.overline, facts.today), key: d.key, at: findings.length });
      continue;
    }
    findings.push({
      ...d,
      overline: d.careful ? `${d.overline} · read with care` : d.overline,
      notes: request.field && (d.lens === "attention" || d.lens === "continuity") ? [...d.notes, "This finding is about people, so the chosen field does not narrow it."] : d.notes,
      because: [because.lead, `${findings.length ? "Here" : "First"} ${because.reason}`].filter(Boolean).join(" "),
      // An answer given to part of a finding would stand for all of it, so a whole one is set aside only with no field chosen.
      target: reader.ready && (!request.field || (d.lens !== "unasked" && d.lens !== "teams")) ? { key: d.key, subject: null, signature } : null,
      back,
      // A count that is only "at least" cannot be said to have changed.
      novelty: back || !asOpened || (facts.cutShort && d.lens !== "continuity") ? null : noveltyOf(d.key, items, seen),
    });
  }
  const without = (lens: Lens) => !empty && (!request.lens || request.lens === lens) && !drafts.some((d) => d.lens === lens);
  const loose = [...(without("unasked") ? fitAsides(splitFits(narrowed, request), facts.today) : []), ...(without("attention") && facts.messages ? peopleAsides(facts) : []), ...(without("continuity") ? renewAsides(facts, splitRenewals(facts).held) : [])];
  // A team award the team is not pursuing is named here unless a finding above already says so.
  if (!request.lens || request.lens === "teams") for (const line of teams.passed) if (![...loose, ...findings.flatMap((f) => f.asides)].some((l) => l.id === line.id)) loose.push(line);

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
  if (facts.awards === null) unread.push(UNREAD.awards);
  if (facts.together === null) unread.push(UNREAD.together);
  if (facts.fields === null) unread.push(UNREAD.fields);
  if (facts.settle.state === "unread") unread.push(UNREAD.settle);

  const blind = !facts.people || !facts.notices || !facts.standingRead || !facts.messages || facts.matching === "unavailable" || facts.awards === null || facts.together === null || facts.fields === null || facts.cutShort;
  // A lens with nothing under it counts zero only when everything it needs was read.
  const fitsKnown = Boolean(facts.people && facts.notices && facts.standingRead && facts.matching === "ready" && !facts.cutShort);
  const known: Record<Lens, boolean> = {
    teams: fitsKnown && togetherIn(facts) != null,
    continuity: awardsKnown(facts),
    unasked: fitsKnown,
    // With much of the catalog unread, none listed is not none there.
    positioning: map != null && (quietKnown(map) || !map.notices.open),
    attention: Boolean(facts.people && facts.messages),
  };
  const countUnder = (lens: Lens | null) => listed.filter((d) => !lens || d.lens === lens).length || (empty || (lens ? known[lens] : LENSES.every((l) => known[l] || (l === "continuity" && facts.awards === "off") || (l === "positioning" && facts.fields === "off") || (l === "teams" && fitsKnown && facts.together === "off"))) ? 0 : null);
  return {
    view: "briefing",
    headline: !findings.length && blind ? NOT_READ_IN_FULL : briefingHeadline(findings.length, settled.length + loose.length),
    lead: briefingLead(findings, facts.today),
    ahead,
    readFrom: readFromLine(facts),
    unread,
    note: bare ? `No open research notice is placed in ${bare.name}.` : null,
    lenses: [null, ...LENSES].map((lens) => ({ lens, word: lens ? LENS_WORD[lens] : "Everything", count: countUnder(lens), href: briefingHref({ ...request, lens }, slug), current: lens === request.lens })),
    filters: {
      funder: request.funder,
      funders: funders.map((value) => ({ value, href: briefingHref({ ...request, funder: value }, slug) })),
      anyHref: briefingHref({ ...request, funder: null }, slug),
      field: request.field,
      fields: fields.map((f) => ({ value: f.key, word: f.name, href: briefingHref({ ...request, field: f.key }, slug) })),
      anyFieldHref: briefingHref({ ...request, field: null }, slug),
      months: request.months,
      periods: PERIOD_MONTHS.map((months) => ({ months, word: `Next ${months} months`, href: briefingHref({ ...request, months }, slug) })),
    },
    findings,
    settled,
    loose,
    seen: facts.settle.state === "ready" && asOpened && !request.lens && !facts.cutShort && known.attention && facts.awards !== null && facts.together !== null && facts.fields !== null && (known.unasked || facts.matching === "not_set_up") ? { scope: scopeKey(facts), findings: Object.fromEntries(drafts.map((d) => [d.key, seenMark(d.items)])) } : null,
    order: findings.length ? ORDER_NOTE : null,
    blind: buildBlindSpots(facts),
  };
}
