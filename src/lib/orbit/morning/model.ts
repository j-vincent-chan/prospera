/**
 * The morning brief: a few decisions to open the day with, out of the same
 * records Today is built from. Pure: facts in, page out. No Supabase, no
 * fetch, no clock.
 *
 * It ranks nothing itself. The order is `buildToday`'s, with these rules on
 * top (docs/today-brief/DECISIONS.md, O1 and T5 to T8):
 *
 *   - a reminder that is due comes first, and counts toward the three;
 *   - every campus question is one decision, where the first of them falls;
 *   - a notice is in the brief once, however many of Today's rows it has;
 *   - what the person dealt with today keeps its place until tomorrow, so
 *     the brief can be finished and does not refill as it is worked;
 *   - a notice with a reminder ahead is out of the brief from the day after
 *     the reminder was set until the day it falls, unless someone on it
 *     answers in between or a deadline turns out to come first;
 *   - a call the program closed, or gave to another team, is out.
 *
 * Notes, actions and reminders never move a notice up or down.
 *
 * The campus reply is the team's. The note, the actions, the questions and
 * the reminder belong to the person, and the caller passes only theirs.
 */
import { isoToday, type RoutingRule } from "@/lib/funding-opportunities/receipt-cycles";
import { calendarDaysBetween, countOf, shortDate } from "@/lib/orbit/dates";
import { LSP, type CampusStep } from "@/lib/orbit/opportunity/campus";
import type { LimitFinding } from "@/lib/orbit/opportunity/limited-detect";
import { opportunityHref } from "@/lib/orbit/paths";
import { morningLimits } from "@/lib/orbit/morning/limits";
import { morningHeadline, type ReminderCutoff } from "@/lib/orbit/morning/words";
import { OPEN_STATES, type OrbitState } from "@/lib/orbit/state";
import { orbitTier, TIER_LOOK, type OrbitTier } from "@/lib/orbit/tiers";
import type { SettledUndo } from "@/lib/orbit/today-settled";
import { ASK_FLOOR_DAYS, buildToday, type TodayAction, type TodayFacts, type TodayNotice, type TodayRow, type TodaySub } from "@/lib/orbit/today";

// ---------------------------------------------------------------------------
// What goes in
// ---------------------------------------------------------------------------

/** The person's own note and reminder on one notice. */
export type MorningRecord = {
  opportunityId: string;
  note: string | null;
  /** When the note was last changed. */
  noteAt?: string | null;
  remindOn: string | null;
  /** The day the reminder was set. The notice stays in the brief that day (T6). */
  remindSetOn: string | null;
  /** The row's `updated_at`, exactly as stored. */
  updatedAt: string;
};

/** One of the person's own actions. With an investigator it is a private question for them, and it is never sent from here. */
export type MorningAction = {
  id: string;
  opportunityId: string;
  label: string;
  doneAt: string | null;
  question: { investigatorId: string; text: string; /** The internal deadline on file when the question was saved. */ internalDue: string | null } | null;
  createdAt: string;
  updatedAt: string;
};

export type MorningFacts = {
  /**
   * Today's own facts. `notices` also has to hold every notice the person has
   * a record on, in range or not. `buildToday` lists only notices with
   * someone in range or on the board, so the extra ones raise no row there.
   */
  today: TodayFacts;
  /** The team's rule for OSR routing. Null where it has none. */
  routing: RoutingRule | null;
  records: readonly MorningRecord[];
  actions: readonly MorningAction[];
};

/** The brief is this many decisions. */
export const MORNING_DECISIONS = 3;
/** One decision names this many notices at most. The rest are counted, and are in All. */
export const MORNING_NOTICES = 5;

// ---------------------------------------------------------------------------
// What comes out
// ---------------------------------------------------------------------------

/** A date's own word, and the line under it. `iso` is null where there is no date. */
export type MorningDate = { iso: string | null; word: string; sub: string };

/** Which of its wordings the internal deadline takes. */
export type InternalState = "unreported" | "date" | "none_separate" | "passed" | "not_needed";

export type MorningDates = {
  sponsor: MorningDate;
  routing: MorningDate;
  /** Null on a notice that is not limited: there is no such date to report. */
  internal: (MorningDate & { state: InternalState }) | null;
  reminder: MorningDate & { state: "none" | "ahead" | "due" };
};

/** What the notice's one main button does. */
export type MorningMain =
  /** Opens the campus reply in the row. */
  | { do: "reply"; label: string }
  /** Opens the same editor at the reminder. */
  | { do: "remind"; label: string }
  /** Opens the people in range. */
  | { do: "review"; label: string }
  /** Opens the note and actions. */
  | { do: "note"; label: string }
  /** One of Today's own controls. */
  | { do: "row"; rowId: string; action: TodayAction };

export type MorningPerson = { id: string; name: string; tier: OrbitTier };

export type MorningActionView = {
  id: string;
  label: string;
  done: boolean;
  question: { investigatorId: string; text: string } | null;
  /** The internal deadline has changed since the question was written. */
  stale: string | null;
};

export type MorningNotice = {
  id: string;
  title: string;
  href: string;
  number: string | null;
  limited: boolean;
  /** Where the campus process stands; null on a notice that is not limited. */
  campus: {
    step: CampusStep;
    word: string;
    /** The team's own note on the reply. Not the person's. */
    teamNote: string | null;
    /** The deadline is the published one, which a recorded reply does not change. */
    published: boolean;
    /** No published record lists the notice as limited, so "Not limited" can be recorded. */
    canDismiss: boolean;
    /** "Limited submission · one goes forward". */
    limit: string;
    /** The notice's sentence, where that is all there is to go on. */
    quote: LimitFinding | null;
  } | null;
  dates: MorningDates;
  /** The last day a reminder may fall on. */
  cutoff: ReminderCutoff | null;
  people: MorningPerson[];
  /** "Maya Chen and 2 others". */
  who: string | null;
  /** "2 close fit · 1 worth checking". */
  tally: string;
  /** Today's own rows on this notice, in Today's order. */
  rows: TodayRow[];
  /** The notice's part of the New row. */
  sub: TodaySub | null;
  why: string | null;
  main: MorningMain;
  /** Reviewing people and writing to them. `hold` says why neither is offered; `flags` say what to check first. */
  review: { allowed: boolean; hold: string | null; flags: string[] };
  /** Something was recorded today, or a reminder is ahead. */
  handled: boolean;
  /** Said in place of the notice's detail once it has left the brief today. */
  left: string | null;
  /** Why the notice is back. */
  back: string | null;
  note: string | null;
  actions: MorningActionView[];
};

export type MorningDecision = {
  id: string;
  kind: "campus" | "returned" | "settled" | TodayRow["kind"];
  over: string;
  title: string;
  why: string;
  notices: MorningNotice[];
  /** Notices this decision also covers and does not show. */
  more: number;
  /** The stored line, for a decision settled from the brief today, with its way back. */
  settled: { id: string; text: string; undo: SettledUndo | null } | null;
};

export type MorningReturn = { id: string; title: string; href: string; tag: "returned" | "not_returned" | "not_yet"; why: string };

export type MorningPage = {
  /** "Monday, December 21 · All communities". */
  dateLine: string;
  headline: string;
  /** What could not be read, as Today says it. */
  notes: string[];
  decisions: MorningDecision[];
  progress: { handled: number; total: number };
  /** Reminders, and what became of each. */
  returns: MorningReturn[];
  /** Decisions waiting behind the ones shown. */
  next: number;
  /** The person's unfinished actions, on every notice. */
  openActions: number;
};

// ---------------------------------------------------------------------------
// A decision settled from the brief
// ---------------------------------------------------------------------------

const SLOT = /^morning:(\d+):(.+)$/;

/** Pure. The `row_id` a line settled from the brief is kept under. It carries the decision's place, counted from 0, so the line is still there after a reload. */
export const morningRowId = (place: number, rowId: string): string => `morning:${place}:${rowId}`;

/** Pure. The place and row of a line settled from the brief; null for one settled anywhere else. */
export function morningPlaceOf(rowId: string): { place: number; rowId: string } | null {
  const m = SLOT.exec(rowId);
  return m ? { place: Number(m[1]), rowId: m[2]! } : null;
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

export const CAMPUS_WORD: Record<CampusStep, string> = {
  not_asked: "Not checked",
  asked: "Waiting for the program",
  open: "Open to UCSF teams",
  known: "Open to UCSF teams",
  none: "Open, no selection planned",
  passed: "Closed to new teams",
  selected: "Team already selected",
};

const TIER_ORDER: readonly OrbitTier[] = ["close_fit", "worth_checking", "possible_lead"];

function whoOf(people: readonly MorningPerson[]): string | null {
  if (!people.length) return null;
  const rest = people.length - 1;
  return rest ? `${people[0]!.name} and ${countOf(rest, "other")}` : people[0]!.name;
}

const tallyOf = (people: readonly MorningPerson[]): string =>
  TIER_ORDER.map((t) => ({ t, n: people.filter((p) => p.tier === t).length }))
    .filter((x) => x.n)
    .map((x) => `${x.n} ${TIER_LOOK[x.t].word.toLowerCase()}`)
    .join(" · ");

// ---------------------------------------------------------------------------
// The brief
// ---------------------------------------------------------------------------

/** Rows that ask for a new message. They wait while a campus reply does. A reply to someone who wrote to the office does not. */
const WRITES: ReadonlySet<TodayRow["kind"]> = new Set<TodayRow["kind"]>(["write", "quiet"]);

/**
 * Pure. One person's records, read by notice: what the brief and the Activity
 * page both ask. Neither decides anything about a notice on its own, so the
 * two say the same about it.
 */
export function morningReader(facts: MorningFacts) {
  const { today: base, routing } = facts;
  const { today } = base;
  const slug = base.community?.slug ?? null;
  /** The Pacific day of a stored moment, which is how `today` is counted. */
  const dayOf = (stamp: string): string => isoToday(new Date(stamp));
  const isToday = (stamp: string | null | undefined): boolean => Boolean(stamp) && dayOf(stamp!) === today;

  const recordOf = new Map(facts.records.map((r) => [r.opportunityId, r]));
  const actionsOf = new Map<string, MorningAction[]>();
  for (const a of facts.actions) actionsOf.set(a.opportunityId, [...(actionsOf.get(a.opportunityId) ?? []), a]);
  for (const list of Array.from(actionsOf.values())) list.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

  const limitsOf = (entry: TodayNotice) => morningLimits(entry, { routing, today, calendar: base.calendar, viewerId: base.viewer.id });
  const campusOf = (entry: TodayNotice) => limitsOf(entry).block;

  /** This person recorded the campus reply today. */
  const repliedToday = (entry: TodayNotice | undefined): boolean => Boolean(entry?.check && entry.check.updatedBy === base.viewer.id && isToday(entry.check.updatedAt));

  const isGone = (id: string): boolean => Boolean(base.notices.get(id) && limitsOf(base.notices.get(id)!).gone);

  const reminderState = (id: string): "none" | "ahead" | "due" => {
    const on = recordOf.get(id)?.remindOn;
    return !on ? "none" : on <= today ? "due" : "ahead";
  };

  /** A reminder set for a day that is now too late: a deadline was given, or moved, since. */
  const isLate = (id: string): boolean => {
    const entry = base.notices.get(id);
    const cutoff = entry ? limitsOf(entry).cutoff : null;
    return Boolean(cutoff && reminderState(id) === "ahead" && recordOf.get(id)!.remindOn! > cutoff.date);
  };

  const noticeOf = (id: string, rows: TodayRow[], sub: TodaySub | null): MorningNotice => {
    const entry = base.notices.get(id);
    const n = entry?.notice;
    const limits = entry ? limitsOf(entry) : null;
    const block = limits?.block ?? null;
    const step = block?.step ?? null;
    const record = recordOf.get(id) ?? null;
    const gone = isGone(id);
    const remind = gone ? "none" : reminderState(id);
    const open = actionsOf.get(id) ?? [];
    const short = (iso: string) => shortDate(iso, today);

    // Four dates, each from its own record.
    const internalDue = limits?.internal ?? null;
    const routed = limits?.routing ?? null;
    const late = isLate(id) && !gone;
    const internal: MorningDates["internal"] = !block
      ? null
      : gone
        ? { iso: null, state: "not_needed", word: "Not needed", sub: "The call left Today" }
        : step === "passed"
          ? { iso: internalDue, state: "passed", word: internalDue ? short(internalDue) : "Passed", sub: "Has passed" }
          : internalDue
            ? { iso: internalDue, state: "date", word: short(internalDue), sub: entry?.overlay?.internalDue ? "From the published campus record" : "Given by the program" }
            : step === "none"
              ? { iso: null, state: "none_separate", word: "None separate", sub: "No selection is planned" }
              : { iso: null, state: "unreported", word: "Not reported yet", sub: "Unknown for now" };
    const remindOn = gone ? null : (record?.remindOn ?? null);
    const dates: MorningDates = {
      sponsor: n?.due ? { iso: n.due, word: short(n.due), sub: n.loi === n.due ? "Letter of intent" : n.bucket === "forecasted" ? "The sponsor’s estimate" : "Application" } : { iso: null, word: n?.dueNote ?? "No date listed", sub: "" },
      routing: routed ? { iso: routed, word: short(routed), sub: "This office’s day, not a deadline" } : { iso: null, word: "None", sub: routing ? "No sponsor date to count from" : "No routing rule on file" },
      internal,
      reminder: remindOn ? { iso: remindOn, state: remind as "ahead" | "due", word: short(remindOn), sub: remind === "due" ? "Due · personal" : "Personal · returns to Today" } : { iso: null, state: "none", word: "None", sub: "Personal · optional" },
    };

    const rank = (t: OrbitTier) => (TIER_ORDER.includes(t) ? TIER_ORDER.indexOf(t) : TIER_ORDER.length);
    const people: MorningPerson[] = base.pairs
      .filter((p) => p.opportunityId === id && OPEN_STATES.has(p.state as OrbitState))
      .map((p) => ({ id: p.investigatorId, name: p.name, tier: orbitTier(p.tier) }))
      .sort((a, b) => rank(a.tier) - rank(b.tier) || a.name.localeCompare(b.name));

    // Fit alone never opens this: on a limited call the program's answer does.
    let hold: string | null = null;
    if (step === "not_asked") hold = "The campus program has not been asked about this call yet.";
    else if (step === "asked") hold = "Still waiting to hear from the campus program about this call.";
    else if (step === "selected") hold = "A campus team has already been selected. No new outreach.";
    else if (step === "passed") hold = internalDue ? `The internal deadline passed on ${short(internalDue)}.` : "The program has closed this call. No new outreach.";
    const flags: string[] = [];
    if (!hold) {
      if (step === "open") flags.push("No internal deadline reported yet. Confirm it with the program before any outreach.");
      if (step === "known" && internalDue === today) flags.push("The internal deadline is today. Check the cutoff time before any outreach.");
      // The office's own floor, as Today applies it: an internal deadline is exempt, and so is a notice someone has already been asked about.
      const left = n?.due ? calendarDaysBetween(today, n.due) : null;
      const unasked = !base.matches.some((m) => m.opportunityId === id && m.state !== "ready");
      if (step !== "known" && left != null && left >= 0 && left < ASK_FLOOR_DAYS && unasked) flags.push(`The sponsor’s date is ${left === 0 ? "today" : `${countOf(left, "day")} away`}. A new ask is not usually started inside the last ${ASK_FLOOR_DAYS} days.`);
    }

    const touched = repliedToday(entry) || isToday(record?.updatedAt) || open.some((a) => isToday(a.updatedAt));
    const unfinished = open.filter((a) => !a.doneAt).length;

    const row = rows.find((r) => r.main && r.kind !== "whom" && !(hold && WRITES.has(r.kind)));
    let main: MorningMain;
    if (gone) main = { do: "reply", label: "Correct this reply" };
    else if (row) main = { do: "row", rowId: row.id, action: row.main! };
    else if (remind === "ahead") main = { do: "remind", label: "Change reminder" };
    else if (block && hold && !entry?.overlay?.internalDue) main = { do: "reply", label: step === "not_asked" ? "Record the reply" : "Update the reply" };
    else if (people.length) main = { do: "review", label: block ? "Review potential teams" : people.length === 1 ? "Review the match" : "Review the matches" };
    else main = { do: "note", label: "Note and actions" };

    return {
      id,
      title: n?.title ?? rows.find((r) => r.notice)?.notice?.title ?? "This notice",
      href: opportunityHref(id, slug),
      number: n?.number ?? null,
      limited: block != null,
      campus: block ? { step: block.step, word: CAMPUS_WORD[block.step], teamNote: block.note, published: Boolean(entry?.overlay?.internalDue), canDismiss: block.basis !== "published", limit: block.eyebrow, quote: block.quote } : null,
      dates,
      cutoff: limits?.cutoff ?? null,
      people,
      who: whoOf(people),
      tally: tallyOf(people),
      rows,
      sub,
      // "Nothing is on file" was true when the row was raised, and stops being true with this morning's reply.
      why: rows[0] && !(rows[0].kind === "campus" && step !== "not_asked") ? rows[0].why : null,
      main,
      review: { allowed: hold == null && people.length > 0, hold, flags },
      handled: touched || (remind === "ahead" && !late),
      left: gone ? `Left Today: ${CAMPUS_WORD[step!].toLowerCase()}. No new outreach. Your record stays in Activity.` : null,
      back:
        remind === "due"
          ? `Back in Today because your reminder for ${short(remindOn!)} is due.${block ? ` The record still reads “${CAMPUS_WORD[block.step]}”. Nothing here means the program has replied.` : ""}${unfinished ? ` ${countOf(unfinished, "action")} still open.` : ""}`
          : late
            ? `Your reminder for ${short(remindOn!)} falls after the ${limits!.cutoff!.whose} (${short(limits!.cutoff!.date)}), so this did not wait for it. Choose an earlier day or clear it.`
            : null,
      note: record?.note?.trim() || null,
      actions: open.map((a) => ({
        id: a.id,
        label: a.label,
        done: a.doneAt != null,
        question: a.question ? { investigatorId: a.question.investigatorId, text: a.question.text } : null,
        stale: a.question && a.question.internalDue !== internalDue ? `The internal deadline changed after this question was saved (it was ${a.question.internalDue ? short(a.question.internalDue) : "not reported"}). Check the wording before you use it.` : null,
      })),
    };
  };

  return { slug, dayOf, isToday, recordOf, actionsOf, limitsOf, campusOf, repliedToday, isGone, reminderState, isLate, noticeOf };
}

/** Pure. The morning brief from the records on file. */
export function buildMorning(facts: MorningFacts): MorningPage {
  const base = facts.today;
  const { today } = base;
  const { slug, dayOf, isToday, recordOf, actionsOf, limitsOf, campusOf, repliedToday, isGone, reminderState, isLate, noticeOf } = morningReader(facts);

  // The order as it stood before today's campus replies: a call answered this morning still has its row, and so its place.
  const asOpened = new Map(base.notices);
  for (const [id, entry] of Array.from(base.notices)) if (repliedToday(entry) && entry.check?.state !== "not_limited") asOpened.set(id, { ...entry, check: null });
  const list = buildToday({ ...base, notices: asOpened });

  // Today's rows name their notice in different ways.
  const matchOf = new Map(base.matches.map((m) => [m.recipientId, m]));
  const noticeIdOf = (row: TodayRow): string | null => {
    if (row.kind === "new") return null;
    if (row.kind === "campus" || row.kind === "whom" || row.kind === "fact") return row.id.split(":")[1] ?? null;
    return matchOf.get(row.id.slice(row.id.indexOf(":") + 1))?.opportunityId ?? null;
  };

  const inScope = new Set<string>([...base.pairs.map((p) => p.opportunityId), ...base.matches.map((m) => m.opportunityId)]);
  /** Whether a notice, through this row, belongs in the brief today. */
  const belongs = (id: string, row: TodayRow | null): boolean => {
    if (isGone(id)) return repliedToday(base.notices.get(id));
    const record = recordOf.get(id);
    if (reminderState(id) !== "ahead" || record!.remindSetOn == null || record!.remindSetOn >= today || isLate(id)) return true;
    // Scheduled on an earlier day, for a later one. Only an answer that came after it was set brings it back early.
    const repliedAt = row?.kind === "reply" ? matchOf.get(row.id.slice("reply:".length))?.repliedAt : null;
    return Boolean(repliedAt && dayOf(repliedAt) > record!.remindSetOn);
  };

  // Reminders that are due. One on a notice outside the chosen community waits for "All communities".
  const reaches = (id: string) => base.community == null || inScope.has(id);
  const standing = facts.records.filter((r) => r.remindOn && base.notices.has(r.opportunityId) && reaches(r.opportunityId)).sort((a, b) => a.remindOn!.localeCompare(b.remindOn!) || a.opportunityId.localeCompare(b.opportunityId));
  const closed = (id: string) => base.notices.get(id)!.notice.bucket === "closed";
  const due = standing.filter((r) => r.remindOn! <= today && !isGone(r.opportunityId) && !closed(r.opportunityId)).map((r) => r.opportunityId);

  // What each decision is about, before it is drawn. A notice is taken once, by the first thing that reaches it.
  type Draft = { id: string; kind: MorningDecision["kind"]; over: string; title: string; why: string; ids: string[]; subs: Map<string, TodaySub> };
  const drafts: Draft[] = [];
  const holder = new Set<string>();
  const rowsOf = new Map<string, TodayRow[]>();
  for (const row of list.rows) {
    const id = noticeIdOf(row);
    if (id && belongs(id, row)) rowsOf.set(id, [...(rowsOf.get(id) ?? []), row]);
  }
  const take = (draft: Omit<Draft, "subs">, subs: Map<string, TodaySub> = new Map()) => {
    const ids = draft.ids.filter((id) => !holder.has(id));
    if (!ids.length) return;
    ids.forEach((id) => holder.add(id));
    drafts.push({ ...draft, ids, subs });
  };
  const isLimited = (id: string): boolean => Boolean(base.notices.get(id) && campusOf(base.notices.get(id)!));

  /** A campus question: nothing heard yet, or answered by this person today. */
  const asks = (id: string): boolean => {
    const entry = base.notices.get(id);
    return Boolean(entry && isLimited(id) && (campusOf(entry)!.step === "not_asked" || repliedToday(entry)));
  };
  const questions = Array.from(rowsOf.keys()).filter(asks);
  const takeCampus = (returned: readonly string[]) =>
    take({
      id: "campus",
      kind: "campus",
      over: returned.length ? "Follow-up due" : "Campus selection",
      title: returned.length ? "Follow up with the campus program." : "Check limited submissions.",
      why: returned.length
        ? `Your reminder brought ${countOf(returned.length, "call")} back. Follow up with ${LSP.short} on what is still waiting. Each call keeps its own outcome.`
        : `Only a limited number can go forward from UCSF. Ask ${LSP.short} which calls are still open and when internal applications are due.`,
      ids: [...returned, ...questions],
    });

  const limitedDue = due.filter(isLimited);
  let campusTaken = false;
  for (const id of due) {
    if (isLimited(id)) {
      if (!campusTaken) takeCampus(limitedDue);
      campusTaken = true;
    } else {
      const row = rowsOf.get(id)?.[0];
      take({ id: `returned:${id}`, kind: "returned", over: "Reminder due", title: row?.headline ?? `Back to ${base.notices.get(id)!.notice.title}.`, why: row?.why ?? "Here because your own reminder is due.", ids: [id] });
    }
  }
  for (const row of list.rows) {
    if (row.kind === "new") {
      const subs = row.subs.filter((s) => belongs(s.id, null));
      take({ id: row.id, kind: "new", over: row.over, title: row.headline, why: row.why, ids: subs.map((s) => s.id) }, new Map(subs.map((s) => [s.id, s])));
      continue;
    }
    const id = noticeIdOf(row);
    if (!id || !belongs(id, row)) continue;
    // An answer that is waiting on the office is its own decision, also on a limited call. The campus question is then recorded on that notice.
    if (asks(id) && row.kind !== "reply") {
      takeCampus([]);
      continue;
    }
    take({ id: row.id, kind: row.kind, over: row.over, title: row.headline, why: row.why, ids: [id] });
  }

  const drawn = drafts.map((d): MorningDecision => {
    const shown = d.ids.slice(0, MORNING_NOTICES);
    return { id: d.id, kind: d.kind, over: d.over, title: d.title, why: d.why, notices: shown.map((id) => noticeOf(id, rowsOf.get(id) ?? [], d.subs.get(id) ?? null)), more: d.ids.length - shown.length, settled: null };
  });

  // A line settled from the brief today keeps its place, and the rest fill the places around it.
  const places = new Map<number, MorningDecision>();
  for (const s of base.settled ?? []) {
    const at = morningPlaceOf(s.rowId);
    if (!at || at.place >= MORNING_DECISIONS || places.has(at.place) || !isToday(s.settledAt)) continue;
    places.set(at.place, { id: s.rowId, kind: "settled", over: "Settled", title: s.line, why: "", notices: [], more: 0, settled: { id: s.id, text: s.line, undo: s.undo } });
  }
  const waiting = drawn.slice();
  const decisions: MorningDecision[] = [];
  for (let place = 0; place < MORNING_DECISIONS; place++) {
    const next = places.get(place) ?? waiting.shift();
    if (next) decisions.push(next);
  }

  const returns = standing.flatMap((r): MorningReturn[] => {
    const id = r.opportunityId;
    const n = base.notices.get(id)!.notice;
    const line = { id, title: n.title, href: opportunityHref(id, slug) };
    const day = shortDate(r.remindOn!, today);
    if (isLate(id) && !isGone(id) && !closed(id)) return [{ ...line, tag: "returned", why: `Your reminder for ${day} falls after the ${limitsOf(base.notices.get(id)!).cutoff!.whose}, so it did not wait for it.` }];
    if (r.remindOn! > today) return isGone(id) || closed(id) || r.remindSetOn === today ? [] : [{ ...line, tag: "not_yet", why: `Your reminder is set for ${day}, so it waits outside Today until then.` }];
    if (isGone(id)) return [{ ...line, tag: "not_returned", why: `${CAMPUS_WORD[campusOf(base.notices.get(id)!)!.step]}, so it stays out of Today. Your record is kept in Activity.` }];
    if (closed(id)) return [{ ...line, tag: "not_returned", why: "The sponsor no longer takes applications, so it stays out of Today. Your record is kept in Activity." }];
    const unfinished = (actionsOf.get(id) ?? []).filter((a) => !a.doneAt).length;
    return [{ ...line, tag: "returned", why: `Your reminder for ${day} is due. ${unfinished ? `${countOf(unfinished, "action")} still open.` : "No open actions."}` }];
  });

  const all = decisions.flatMap((d) => (d.settled ? [true] : d.notices.map((n) => n.handled)));
  const left = decisions.filter((d) => !d.settled && d.notices.some((n) => !n.left)).length;
  return {
    dateLine: list.dateLine,
    headline: morningHeadline(left),
    notes: list.notes,
    decisions,
    progress: { handled: all.filter(Boolean).length, total: all.length },
    returns,
    next: waiting.length,
    openActions: facts.actions.filter((a) => !a.doneAt).length,
  };
}
