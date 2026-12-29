/**
 * Pipeline (spec section 9): every pursuit from the first message to the
 * outcome, by stage or by date. Pure: records in, a page out. No Supabase,
 * no clock.
 *
 * Orbit keeps no stage of its own. The four moving columns are the Outreach
 * board's own rows, each placed by the state the board gave it
 * (`matchView`), so a column's count is the count of the board's rows in
 * those states and the two screens cannot disagree:
 *
 *   - Asked:      sent, waiting or past the reply window, or the address failed;
 *   - Answered:   replied interested, with a question, or not now;
 *   - Developing: pursuing;
 *   - Submitted:  submitted.
 *
 * A match the board calls "Ready to send" has not been asked. It is in no
 * column, and the page says how many there are, so the columns and that
 * number add up to the board's total.
 *
 * The board lists nothing that is finished. The Outcome column holds those:
 * an outcome recorded, a match closed for this round, and a person who said
 * it is not for them. A parked match is set down and not finished, so it is
 * listed under the columns and not counted as an outcome. `endOf` decides
 * which of these a record is, and it leaves a match out of the columns in
 * exactly the cases where the board leaves it out.
 */
import { calendarDaysBetween, countOf, shortDate } from "@/lib/orbit/dates";
import { EVIDENCE_PARAM, ORBIT_LABELS, ORBIT_ROOT, opportunityHref, personHref, withCommunity } from "@/lib/orbit/paths";
import { STATE_WORD, type OrbitState } from "@/lib/orbit/state";
import type { MatchState as BoardState, PursuitStage } from "@/lib/outreach/matches";
import { OUTCOME_LABEL, type Outcome, type OutreachStage, type RecipientStatus } from "@/lib/outreach/types";

// ---------------------------------------------------------------------------
// Stages
// ---------------------------------------------------------------------------

export const PIPELINE_STAGES = ["asked", "answered", "developing", "submitted", "outcome"] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export const STAGE_WORD: Record<PipelineStage, string> = { asked: "Asked", answered: "Answered", developing: "Developing", submitted: "Submitted", outcome: "Outcome" };

/** The column a row of the Outreach board sits in. Null: ready to send, so not asked yet. */
export const BOARD_STAGE: Record<BoardState, Exclude<PipelineStage, "outcome"> | null> = {
  ready: null,
  sent_waiting: "asked",
  sent_no_reply: "asked",
  bounced: "asked",
  replied_interested: "answered",
  replied_maybe: "answered",
  replied_not_now: "answered",
  pursuing: "developing",
  submitted: "submitted",
};

/** The board's state in Orbit's words. */
export const BOARD_STATE: Record<BoardState, OrbitState> = {
  ready: "shortlisted",
  sent_waiting: "asked",
  sent_no_reply: "asked",
  bounced: "address_failed",
  replied_interested: "interested",
  replied_maybe: "question",
  replied_not_now: "not_now",
  pursuing: "developing",
  submitted: "submitted",
};

/** How a match left the Outreach board. */
export type EndKind = "outcome" | "closed" | "not_for_me" | "parked";

const END_STATE: Record<EndKind, OrbitState> = { outcome: "outcome", closed: "closed", not_for_me: "not_for_me", parked: "parked" };

/**
 * Pure. Why the Outreach board does not list a match, or null when it does.
 * The tests are the board's own (`matchView`): the notice is parked, the
 * match is parked, closed or has an outcome, or the person declined. Where
 * several apply, the match's own stage is said first.
 */
export function endOf(r: { status: RecipientStatus; pursuitStage: PursuitStage | null; itemStage: OutreachStage }): EndKind | null {
  if (r.pursuitStage === "outcome") return "outcome";
  if (r.pursuitStage === "closed") return "closed";
  if (r.pursuitStage === "parked") return "parked";
  if (r.status === "declined") return "not_for_me";
  if (r.itemStage === "parked") return "parked";
  return null;
}

// ---------------------------------------------------------------------------
// Facts
// ---------------------------------------------------------------------------

/** A step the strategist set for a match, with its day where one was given. */
export type OwnStep = { text: string; date: string | null };

/** One row of the Outreach board. */
export type LiveFacts = {
  recipientId: string;
  opportunityId: string;
  investigatorId: string;
  name: string;
  title: string;
  state: BoardState;
  contactedAt: string | null;
  repliedAt: string | null;
  /** When the match's stage last moved. */
  stageChangedAt: string | null;
  /** The sponsor's next date, as the Outreach board shows it. */
  due: string | null;
  step: OwnStep | null;
  thread: ReadonlyArray<{ head: string; body: string | null }>;
};

/** One match the Outreach board leaves out. */
export type EndedFacts = {
  recipientId: string;
  opportunityId: string;
  investigatorId: string;
  name: string;
  title: string;
  end: EndKind;
  outcome: Outcome | null;
  note: string | null;
  /** When it ended, where a day was stored. */
  changedAt: string | null;
};

export type DateKind = "internal" | "routing" | "letter" | "sponsor" | "expires" | "follow" | "step" | "entry";

export const DATE_WORD: Record<DateKind, string> = {
  internal: "Internal deadline",
  routing: "OSR routing",
  letter: "Letter of intent",
  sponsor: "Sponsor date",
  expires: "Notice expires",
  follow: "Follow up",
  step: "Next step",
  entry: "Calendar entry",
};

/** A date on one notice. A follow-up names the one match it belongs to. */
export type DateFacts = { date: string; kind: DateKind; opportunityId: string; recipientId?: string | null; text?: string | null };

export type PipelineView = "stage" | "dates";

export type PipelineFacts = {
  today: string;
  view: PipelineView;
  community: { label: string; slug: string } | null;
  /** The chosen community's members. Null for all communities. */
  members: ReadonlySet<string> | null;
  /** The Outreach board's rows. Null when they could not be read. */
  live: readonly LiveFacts[] | null;
  /** The matches the board leaves out. Null when they could not be read. */
  ended: readonly EndedFacts[] | null;
  replyWindowDays: number;
  /** False where the database cannot hold a stage yet: rows list, and nothing can be moved. */
  canMove: boolean;
  /** By date only. Null when the dates could not be read. */
  dates: readonly DateFacts[] | null;
};

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

export type Tone = "amber" | "mint" | "blue" | "violet" | "red" | "muted";

/** The outcomes that can be recorded for a submitted application. "Not submitted" and "Pending" are not outcomes of one. */
export const SUBMITTED_OUTCOMES = ["funded", "not_funded", "withdrawn"] as const;
export type SubmittedOutcome = (typeof SUBMITTED_OUTCOMES)[number];

/** A stage a row can be moved to. */
export type Move = {
  id: "developing" | "submitted" | "park" | "close" | SubmittedOutcome;
  label: string;
  stage: PursuitStage;
  outcome: SubmittedOutcome | null;
  primary: boolean;
  /** What the toast says once it is done. */
  said: string;
};

export type PipelineRow = {
  id: string;
  recipientId: string;
  opportunityId: string;
  investigatorId: string;
  name: string;
  firstName: string;
  personHref: string;
  title: string;
  /** The notice's page, with this person's evidence open. */
  matchHref: string;
  state: OrbitState;
  stateWord: string;
  tone: Tone;
  /** "Waiting on Omar, 9 days". */
  wait: string;
  /** Something is overdue: past the reply window, or a step past its day. */
  late: boolean;
  /** The strategist's own step, in words: "Next: call about aims, Jan 5". */
  next: string | null;
  step: OwnStep | null;
  /** The record in sentences, for the panel. */
  lines: string[];
  thread: Array<{ head: string; body: string | null }>;
  moves: Move[];
  /** The outcomes that can be recorded: a submitted match only. */
  outcomes: Move[];
  /** A step can be set: the match is still moving, and the database can hold one. */
  canStep: boolean;
};

export type PipelineColumn = { stage: PipelineStage; word: string; count: number; rows: PipelineRow[] };

export type DateRow = {
  id: string;
  date: string;
  /** "Jan 5". */
  day: string;
  /** "January 2027", for the heading over the first row of a month. */
  month: string;
  kind: DateKind;
  word: string;
  /** Not the sponsor's own date: an office date, said in the warning color as well as in words. */
  office: boolean;
  /** "in 15 days", "today", "5 days ago". */
  when: string;
  past: boolean;
  /** "Omar Bell", "Maya Chen and Theo Shah", "Maya Chen and 2 more". */
  who: string;
  title: string;
  href: string;
  text: string | null;
};

export type LogPerson = { id: string; name: string; places: Array<{ recipientId: string; title: string; stateWord: string }> };

export type PipelinePage = {
  view: PipelineView;
  overline: string;
  headline: string;
  hrefs: { stage: string; dates: string };
  /** Said above the list when something could not be read or cannot be changed. */
  notes: string[];
  columns: PipelineColumn[];
  /** Parked matches: set down, and not counted as an outcome. */
  parked: PipelineRow[];
  /** Matches the Outreach board lists as ready to send, which are in no column. */
  notAsked: number;
  /** One sentence that makes the columns add up to the Outreach board. */
  tally: string | null;
  /** By date. Null on the stage view. */
  dates: DateRow[] | null;
  datesEmpty: string | null;
  /** The people a conversation can be filed under, with their places. */
  log: LogPerson[];
};

const firstNameOf = (full: string): string => full.trim().split(/\s+/)[0] || full;
const dayOf = (iso: string): string => iso.slice(0, 10);
const daysSince = (iso: string | null, today: string): number | null => (iso ? Math.max(0, calendarDaysBetween(dayOf(iso), today)) : null);
const forDays = (n: number): string => (n === 0 ? "since today" : countOf(n, "day"));

const TONE: Partial<Record<OrbitState, Tone>> = {
  asked: "amber",
  address_failed: "red",
  interested: "mint",
  question: "amber",
  not_now: "muted",
  developing: "blue",
  submitted: "violet",
};

/** The address of one match on its notice's page, with the evidence panel open. */
export function matchHref(opportunityId: string, investigatorId: string, slug: string | null): string {
  const href = opportunityHref(opportunityId, slug);
  return `${href}${href.includes("?") ? "&" : "?"}${EVIDENCE_PARAM}=${investigatorId}`;
}

/** Pure. The address of the Pipeline, by stage or by date, keeping the chosen community. */
export function pipelineHref(view: PipelineView, slug: string | null): string {
  return withCommunity(`${ORBIT_ROOT}/pipeline${view === "dates" ? "?view=dates" : ""}`, slug);
}

/** Pure. The view a request asks for. Anything but "dates" is by stage. */
export const pipelineViewOf = (param: string | string[] | null | undefined): PipelineView => (param === "dates" ? "dates" : "stage");

/** Pure. The strategist's own step in words, and whether its day has passed. */
export function stepWords(step: OwnStep | null, today: string): { text: string; late: boolean } | null {
  const text = step?.text.trim();
  if (!step || !text) return null;
  if (!step.date) return { text: `Next: ${text}`, late: false };
  const late = step.date < today;
  return { text: `Next: ${text}, ${late ? `was due ${shortDate(step.date, today)}` : shortDate(step.date, today)}`, late };
}

const MOVE: Record<"developing" | "submitted" | "park" | "close", Pick<Move, "label" | "stage">> = {
  developing: { label: "Mark developing", stage: "pursuing" },
  submitted: { label: "Record submitted", stage: "submitted" },
  park: { label: "Park", stage: "parked" },
  close: { label: "Close for this round", stage: "closed" },
};

function movesFor(state: BoardState, name: string, title: string): Move[] {
  const said: Record<keyof typeof MOVE, string> = {
    developing: `${name} is now developing ${title}.`,
    submitted: `Recorded as submitted: ${name}, ${title}.`,
    park: `Parked ${name} on ${title}.`,
    close: `Closed ${name} on ${title} for this round.`,
  };
  const make = (ids: Array<keyof typeof MOVE>, primary: keyof typeof MOVE | null): Move[] => ids.map((id) => ({ id, ...MOVE[id], outcome: null, primary: id === primary, said: said[id] }));
  switch (state) {
    case "sent_waiting":
    case "sent_no_reply":
      return make(["park"], null);
    case "bounced":
      return make(["close", "park"], null);
    case "replied_interested":
      return make(["developing", "close"], "developing");
    case "replied_maybe":
      return make(["developing", "close"], null);
    case "replied_not_now":
      return make(["close", "park"], "close");
    case "pursuing":
      return make(["submitted", "park", "close"], "submitted");
    default:
      return [];
  }
}

function liveRow(m: LiveFacts, facts: PipelineFacts): PipelineRow {
  const { today } = facts;
  const slug = facts.community?.slug ?? null;
  const first = firstNameOf(m.name);
  const state = BOARD_STATE[m.state];
  const asked = daysSince(m.contactedAt, today);
  const answered = daysSince(m.repliedAt, today);
  const moved = daysSince(m.stageChangedAt, today);
  const own = stepWords(m.step, today);

  let wait: string;
  let late = false;
  switch (m.state) {
    case "sent_waiting":
      wait = asked == null ? `Waiting on ${first}` : `Waiting on ${first}, ${forDays(asked)}`;
      break;
    case "sent_no_reply":
      wait = asked == null ? "No answer yet" : `No answer yet, ${countOf(asked, "day")}`;
      late = true;
      break;
    case "bounced":
      wait = "The message did not arrive";
      late = true;
      break;
    case "replied_interested":
    case "replied_maybe":
    case "replied_not_now":
      wait = answered == null ? "Waiting on you" : `Waiting on you, ${forDays(answered)}`;
      break;
    case "pursuing":
      wait = m.due ? `Sponsor date ${shortDate(m.due, today)}` : "No sponsor date published";
      break;
    case "submitted":
      wait = m.stageChangedAt ? `Submitted ${shortDate(dayOf(m.stageChangedAt), today)}` : "The day was not recorded";
      break;
    default:
      wait = "Not asked yet";
  }

  const lines: string[] = [];
  if (m.contactedAt) lines.push(`Asked ${shortDate(dayOf(m.contactedAt), today)}.`);
  if (m.repliedAt && BOARD_STAGE[m.state] === "answered") lines.push(`Answered ${shortDate(dayOf(m.repliedAt), today)}.`);
  if (m.state === "sent_no_reply") lines.push(`The team waits ${countOf(facts.replyWindowDays, "day")} for an answer, and ${asked == null ? "longer has" : `${asked} have`} passed.`);
  if (m.state === "bounced") lines.push("The address failed, so nothing reached them.");
  if (m.state === "pursuing" && moved != null) lines.push(`Developing since ${shortDate(dayOf(m.stageChangedAt!), today)}.`);
  if (m.state === "submitted" && m.stageChangedAt) lines.push(`Submitted ${shortDate(dayOf(m.stageChangedAt), today)}.`);
  if (m.due) {
    const away = calendarDaysBetween(today, m.due);
    lines.push(`The sponsor’s next date is ${shortDate(m.due, today)}${away > 0 ? `, ${countOf(away, "day")} from now` : away === 0 ? ", today" : ""}.`);
  }

  const outcomes: Move[] = m.state === "submitted" && facts.canMove ? SUBMITTED_OUTCOMES.map((o) => ({ id: o, label: OUTCOME_LABEL[o], stage: "outcome", outcome: o, primary: false, said: `Recorded for ${m.name}, ${m.title}: ${OUTCOME_LABEL[o].toLowerCase()}.` })) : [];

  return {
    id: m.recipientId,
    recipientId: m.recipientId,
    opportunityId: m.opportunityId,
    investigatorId: m.investigatorId,
    name: m.name,
    firstName: first,
    personHref: personHref(m.investigatorId, slug),
    title: m.title,
    matchHref: matchHref(m.opportunityId, m.investigatorId, slug),
    state,
    stateWord: STATE_WORD[state],
    tone: TONE[state] ?? "muted",
    wait,
    late: late || Boolean(own?.late),
    next: own?.text ?? null,
    step: m.step?.text.trim() ? m.step : null,
    lines,
    thread: m.thread.map((t) => ({ head: t.head, body: t.body })),
    moves: facts.canMove ? movesFor(m.state, m.name, m.title) : [],
    outcomes,
    canStep: facts.canMove,
  };
}

const END_WAIT: Record<Exclude<EndKind, "outcome">, string> = { closed: "Closed for this round", not_for_me: "They said it is not for them", parked: "Set down for now" };

function endedRow(e: EndedFacts, facts: PipelineFacts): PipelineRow {
  const { today } = facts;
  const slug = facts.community?.slug ?? null;
  const state = END_STATE[e.end];
  const on = e.changedAt ? shortDate(dayOf(e.changedAt), today) : null;
  const word = e.end === "outcome" ? (e.outcome ? OUTCOME_LABEL[e.outcome] : "Outcome recorded") : STATE_WORD[state];
  const wait = e.end === "outcome" ? (on ? `Recorded ${on}` : "The day was not recorded") : on ? `${END_WAIT[e.end]}, ${on}` : END_WAIT[e.end];
  const note = e.note?.trim() || null;
  return {
    id: e.recipientId,
    recipientId: e.recipientId,
    opportunityId: e.opportunityId,
    investigatorId: e.investigatorId,
    name: e.name,
    firstName: firstNameOf(e.name),
    personHref: personHref(e.investigatorId, slug),
    title: e.title,
    matchHref: matchHref(e.opportunityId, e.investigatorId, slug),
    state,
    stateWord: word,
    tone: e.end === "outcome" && e.outcome === "funded" ? "mint" : "muted",
    wait,
    late: false,
    next: null,
    step: null,
    lines: [`${wait}.`, ...(note ? [`The note that went with it: ${note}`] : [])],
    thread: [],
    moves: [],
    outcomes: [],
    canStep: false,
  };
}

const ANSWER_ORDER: readonly BoardState[] = ["replied_interested", "replied_maybe", "replied_not_now"];
const old = (iso: string | null): string => iso ?? "9999";
const recent = (a: string | null, b: string | null): number => (b ?? "").localeCompare(a ?? "");

/** Pure. The names on one date: one, two, or the first and how many more. */
export function namesLine(names: readonly string[]): string {
  const unique = Array.from(new Set(names));
  if (unique.length <= 1) return unique[0] ?? "";
  if (unique.length === 2) return `${unique[0]} and ${unique[1]}`;
  return `${unique[0]} and ${unique.length - 1} more`;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthOf = (iso: string): string => `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""} ${iso.slice(0, 4)}`;

function whenOf(date: string, today: string): string {
  const n = calendarDaysBetween(today, date);
  return n === 0 ? "today" : n > 0 ? `in ${countOf(n, "day")}` : `${countOf(-n, "day")} ago`;
}

/** An office date before the sponsor's own, where two fall on one day. */
const KIND_ORDER: readonly DateKind[] = ["internal", "routing", "letter", "sponsor", "expires", "follow", "step", "entry"];
const OFFICE_KINDS: ReadonlySet<DateKind> = new Set<DateKind>(["internal", "routing", "follow", "step"]);

/**
 * Pure. The dates of the pursuits that are moving, soonest first. A date is
 * listed only for a notice that has someone asked, answered, developing or
 * submitted. A date that has passed is dropped, except a follow-up, which
 * stays until someone clears it.
 */
export function buildDates(dates: readonly DateFacts[], moving: readonly LiveFacts[], opts: { today: string; slug: string | null }): DateRow[] {
  const byNotice = new Map<string, LiveFacts[]>();
  for (const m of moving) byNotice.set(m.opportunityId, [...(byNotice.get(m.opportunityId) ?? []), m]);
  const byPlace = new Map(moving.map((m) => [m.recipientId, m]));
  const seen = new Set<string>();
  const out: DateRow[] = [];
  for (const d of dates) {
    const date = dayOf(d.date);
    const one = d.recipientId ? byPlace.get(d.recipientId) : undefined;
    const on = one ? [one] : d.recipientId ? [] : (byNotice.get(d.opportunityId) ?? []);
    if (!on.length || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const past = date < opts.today;
    if (past && d.kind !== "follow") continue;
    const text = d.text?.trim() || null;
    const id = `${date}:${d.kind}:${d.opportunityId}:${d.recipientId ?? ""}:${text ?? ""}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      date,
      day: shortDate(date, opts.today),
      month: monthOf(date),
      kind: d.kind,
      word: DATE_WORD[d.kind],
      office: OFFICE_KINDS.has(d.kind),
      when: whenOf(date, opts.today),
      past,
      who: namesLine(on.map((m) => m.name).sort((a, b) => a.localeCompare(b))),
      title: on[0]!.title,
      href: one ? matchHref(one.opportunityId, one.investigatorId, opts.slug) : opportunityHref(d.opportunityId, opts.slug),
      text,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}

/** Pure. The Pipeline. */
export function buildPipeline(facts: PipelineFacts): PipelinePage {
  const slug = facts.community?.slug ?? null;
  const inScope = (id: string): boolean => !facts.members || facts.members.has(id);
  const live = (facts.live ?? []).filter((m) => inScope(m.investigatorId));
  const ended = (facts.ended ?? []).filter((e) => inScope(e.investigatorId));
  const moving = live.filter((m) => BOARD_STAGE[m.state] != null);
  const notAsked = live.length - moving.length;

  const stageRows = (stage: Exclude<PipelineStage, "outcome">): PipelineRow[] => {
    const mine = moving.filter((m) => BOARD_STAGE[m.state] === stage);
    const byName = (a: LiveFacts, b: LiveFacts) => a.name.localeCompare(b.name) || a.title.localeCompare(b.title);
    if (stage === "asked") mine.sort((a, b) => Number(b.state !== "sent_waiting") - Number(a.state !== "sent_waiting") || old(a.contactedAt).localeCompare(old(b.contactedAt)) || byName(a, b));
    else if (stage === "answered") mine.sort((a, b) => ANSWER_ORDER.indexOf(a.state) - ANSWER_ORDER.indexOf(b.state) || old(a.repliedAt).localeCompare(old(b.repliedAt)) || byName(a, b));
    else if (stage === "developing") mine.sort((a, b) => old(a.due).localeCompare(old(b.due)) || byName(a, b));
    else mine.sort((a, b) => recent(a.stageChangedAt, b.stageChangedAt) || byName(a, b));
    return mine.map((m) => liveRow(m, facts));
  };

  const finished = ended.filter((e) => e.end !== "parked").sort((a, b) => recent(a.changedAt, b.changedAt) || a.name.localeCompare(b.name));
  const parked = ended.filter((e) => e.end === "parked").sort((a, b) => recent(a.changedAt, b.changedAt) || a.name.localeCompare(b.name));

  const columns: PipelineColumn[] = PIPELINE_STAGES.map((stage) => {
    const rows = stage === "outcome" ? finished.map((e) => endedRow(e, facts)) : stageRows(stage);
    return { stage, word: STAGE_WORD[stage], count: rows.length, rows };
  });

  const notes: string[] = [];
  if (facts.live == null) notes.push("The Outreach records could not be read, so nothing is listed here.");
  else if (!facts.canMove) notes.push("This database cannot hold a stage yet, so nothing can be moved from here.");
  if (facts.live != null && facts.ended == null) notes.push("Finished and parked matches could not be read, so the Outcome column is empty.");

  const held = `Asked, Answered, Developing and Submitted hold ${notAsked ? `the other ${moving.length} of the ${countOf(live.length, "match", "matches")}` : `the ${countOf(live.length, "match", "matches")}`} Outreach lists.`;
  const tally = facts.live == null || live.length === 0 ? null : notAsked ? `${countOf(notAsked, "shortlisted match is", "shortlisted matches are")} not sent yet and in no column. ${held}` : held;

  const places = new Map<string, LogPerson>();
  const put = (id: string, name: string, place: LogPerson["places"][number]) => {
    const person = places.get(id) ?? { id, name, places: [] };
    person.places.push(place);
    places.set(id, person);
  };
  for (const m of live) put(m.investigatorId, m.name, { recipientId: m.recipientId, title: m.title, stateWord: STATE_WORD[BOARD_STATE[m.state]] });
  for (const e of ended) put(e.investigatorId, e.name, { recipientId: e.recipientId, title: e.title, stateWord: e.end === "outcome" && e.outcome ? OUTCOME_LABEL[e.outcome] : STATE_WORD[END_STATE[e.end]] });
  const log = Array.from(places.values())
    .map((p) => ({ ...p, places: [...p.places].sort((a, b) => a.title.localeCompare(b.title)) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const dates = facts.view === "dates" && facts.dates ? buildDates(facts.dates, moving, { today: facts.today, slug }) : null;
  if (facts.view === "dates" && facts.live != null && facts.dates == null) notes.push("The dates could not be read.");

  return {
    view: facts.view,
    overline: `${ORBIT_LABELS.pipeline} · ${facts.community?.label ?? "All communities"}`,
    headline: "Where everything stands.",
    hrefs: { stage: pipelineHref("stage", slug), dates: pipelineHref("dates", slug) },
    notes,
    columns,
    parked: parked.map((e) => endedRow(e, facts)),
    notAsked,
    tally,
    dates,
    datesEmpty: facts.view === "dates" && dates != null && dates.length === 0 ? "No dates yet. They appear when someone is asked." : null,
    log,
  };
}

// ---------------------------------------------------------------------------
// Logging a conversation
// ---------------------------------------------------------------------------

const fold = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Pure. Whom a pasted note reads as being about: the one person whose whole
 * name is in it, else the one whose family name is, else the one whose first
 * name is. Null when nobody is named or more than one person could be meant.
 * It is a suggestion for a person to confirm, and nothing is filed by it.
 */
export function suggestPerson(text: string, people: ReadonlyArray<{ id: string; name: string }>): string | null {
  const hay = ` ${fold(text)} `;
  if (hay.trim().length < 3) return null;
  const named = (part: (words: string[]) => string): Array<{ id: string }> =>
    people.filter((p) => {
      const words = fold(p.name).split(" ").filter(Boolean);
      const needle = words.length ? part(words) : "";
      return needle.length >= 3 && hay.includes(` ${needle} `);
    });
  for (const part of [(w: string[]) => w.join(" "), (w: string[]) => w[w.length - 1]!, (w: string[]) => w[0]!]) {
    const found = named(part);
    if (found.length === 1) return found[0]!.id;
    if (found.length > 1) return null;
  }
  return null;
}

/** The most a conversation filed on a notice can hold: the Outreach board's own limit for a logged call. */
export const LOG_ON_NOTICE_MAX = 1000;
/** The most a note about a person in general can hold. */
export const LOG_ON_PERSON_MAX = 2000;
