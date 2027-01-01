/**
 * The decision view at the top of an opportunity's page: is it worth
 * pursuing, for whom, and by when. Pure: the page's own facts go in, words
 * come out.
 *
 * Two voices, kept apart all the way to the screen:
 *
 *   - the funder's: the strip of facts, what the notice wants, what it turns
 *     away, its dates. Each is a stored field or a rule `readNotice` found;
 *   - Prospera's: the call, the six checks and the readings of people. The
 *     call and the shared checks are worked out from stored facts by the
 *     rules in this file. What is said about a person is the stored
 *     assessment's own sentence. No model is called here.
 *
 * The page opens with nobody chosen. Opening on the best match would steer
 * people toward one name before they had read what the notice asks for.
 */
import type { ReceiptCycle } from "@/lib/funding-opportunities/receipt-cycles";
import type { AboutFacts } from "@/lib/orbit/opportunity/about";
import type { CampusBlock } from "@/lib/orbit/opportunity/campus";
import type { Matching, PersonRow, Timing } from "@/lib/orbit/opportunity/model";
import type { NoticeReading } from "@/lib/orbit/opportunity/notice-reading";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { addDays, calendarDaysBetween, countOf, shortDate, workingDaysBetween, type HolidayCalendar } from "@/lib/orbit/dates";
import { RUNUP_DAYS } from "@/lib/orbit/runup";

export type Tone = "good" | "check" | "plain";

export type Call = { headline: string; points: Array<{ head: string; text: string; tone: Exclude<Tone, "plain"> }> };

export type StripFact = { label: string; value: string; note: string | null; tone: Tone };

/** `open` is a check that waits for a person, or that nothing on file answers. */
export type CheckStatus = "met" | "confirm" | "no" | "open";

export const CHECKS = ["research", "eligibility", "trial", "institution", "time", "contact"] as const;
export type CheckKey = (typeof CHECKS)[number];

export type Check = { key: CheckKey; /** On the ring. */ label: string; asks: string; /** Where the left side comes from. */ from: string; detail: string[]; status: CheckStatus; word: string; text: string };

export type DateMark = { iso: string; day: string; text: string; kind: "sponsor" | "office"; urgent: boolean };

export type CycleRow = { due: string; renewal: string | null; call: string | null; review: string | null; start: string | null };

export type Brief = {
  call: Call | null;
  strip: StripFact[];
  /** The six checks with nobody chosen. */
  checks: Check[];
  /** The six checks for each person in range, by id. */
  byPerson: Record<string, Check[]>;
  topics: NoticeReading["topics"];
  turnedAway: string[];
  turnedAwayMore: boolean;
  dates: DateMark[];
  cycles: CycleRow[];
  /** The note the Share panel opens with. */
  share: string;
};

export type BriefInput = {
  today: string;
  calendar: HolidayCalendar;
  notice: CatalogNotice;
  about: AboutFacts | null;
  reading: NoticeReading | null;
  cycles: readonly ReceiptCycle[];
  timing: Timing;
  routing: string | null;
  block: CampusBlock | null;
  cap: number | null;
  matching: Matching;
  lead: string | null;
  rows: readonly PersonRow[];
  /** How many people early looks flag, on a notice nobody has been assessed against. Absent where no early look is on file. */
  early?: { flagged: number } | null;
  institution: string;
};

/** What the funder's side of the page needs: the notice, and nothing about any person. */
export type NoticeInput = Omit<BriefInput, "rows" | "matching" | "lead" | "early">;

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const count = (n: number): string => WORDS[n] ?? String(n);
const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
const stop = (s: string): string => (/[.!?…”"]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
const and = (list: readonly string[]): string => (list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);
const MONTH = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
const monthOf = (iso: string): string => MONTH.format(new Date(`${iso}T00:00:00Z`));

/** NIH's standing rule for a large request: agree to it with program staff six weeks ahead. It does not cover an RFA, or a notice with its own limit. */
export const LARGE_REQUEST = { amount: "$500,000", days: 42 } as const;

/** Pure. Whether the large-request rule is worth raising on this notice. */
export const largeRequestApplies = (n: CatalogNotice, reading: NoticeReading | null): boolean => n.funder === "NIH" && n.bucket === "open" && reading?.budget?.unlimited === true && !/^RFA-/i.test(n.number ?? "");

/** Pure. The dates new applications can still be sent on, soonest first. */
function newDates(input: NoticeInput): ReceiptCycle[] {
  const seen = new Set<string>();
  return input.cycles
    .filter((c) => c.kind === "new" && c.due >= input.today && (!input.about?.expirationDate || c.due <= input.about.expirationDate))
    .sort((a, b) => a.due.localeCompare(b.due))
    .filter((c) => !seen.has(c.due) && Boolean(seen.add(c.due)));
}

/** The first later date that leaves the usual run-up. Only on the sponsor's own calendar: a campus deadline for one round says nothing about the next. */
export function laterDate(input: NoticeInput): string | null {
  const { timing, today, calendar, notice } = input;
  if (timing.internal || timing.size === "letter" || !notice.due) return null;
  return newDates(input).find((c) => c.due > notice.due! && workingDaysBetween(today, c.due, calendar) >= RUNUP_DAYS[timing.size])?.due ?? null;
}

/** Pure. A career or training award, which has its own rules on who may hold it. */
export const isCareerAward = (code: string | null): boolean => /\b[KFT]\d\d\b|\bR(?:00|25)\b/i.test(code ?? "");

/** Whether the institution is among the applicants the sponsor lists. Null when the list does not settle it. */
export function institutionListed(applicantTypes: string | null | undefined): boolean | null {
  const t = applicantTypes?.toLowerCase().replace(/_/g, " ").trim();
  if (!t) return null;
  if (/\bunrestricted\b/.test(t)) return true;
  const parts = t.split(/[,;]+/).map((p) => p.trim());
  if (parts.some((p) => /higher education|universit|college/.test(p) && !/^(?:non-?profits?|for-?profit)\b/.test(p) && (!/^private\b/.test(p) || /\bpublic\b/.test(p)))) return true;
  return parts.includes("other") ? null : false;
}

// ---------------------------------------------------------------------------
// The call
// ---------------------------------------------------------------------------

function callOf(input: BriefInput, large: boolean): Call | null {
  const { notice, timing, today, rows, matching, reading, block, cap, early } = input;
  if (notice.bucket === "closed") return null;
  const n = (tier: PersonRow["tier"]) => rows.filter((r) => r.tier === tier).length;
  const close = n("close_fit"), check = n("worth_checking"), leads = n("possible_lead");
  const inRange = close + check + leads;
  const points: Call["points"] = [];

  let first: string;
  let worth = false;
  // An early look is not a reading, so it never says a notice is worth pursuing. It says who to watch.
  if (matching === "unassessed" && early) first = early.flagged ? `An early look flags ${lower(count(early.flagged))} ${early.flagged === 1 ? "person" : "people"} to watch.` : "An early look flags nobody to watch.";
  else if (matching !== "ready") first = matching === "unassessed" ? "Nobody has been read against this yet." : "There is no reading to go on.";
  else if (!inRange) first = "Nobody here is in range.";
  else {
    worth = true;
    first = close ? "Worth pursuing." : check ? "Worth a closer look." : "A stretch for the people here.";
    const best = close ? (close === inRange ? (inRange === 1 ? "a close fit" : "each a close fit") : `${lower(count(close))} a close fit`) : check ? (inRange === 1 ? "worth checking" : `${check === inRange ? "each" : lower(count(check))} worth checking`) : "each a possible lead";
    points.push({ head: "In its favor", text: `${inRange === 1 ? "One person here is" : `${count(inRange)} people here are`} in range, ${best}.${reading?.several && !block ? " More than one team can apply." : ""}`, tone: "good" });
  }

  let second = "";
  const later = laterDate(input);
  if (notice.bucket === "forecasted") second = "It is not open yet.";
  else if (timing.control && timing.working != null && timing.slack != null) {
    const usual = `${countOf(timing.working, "working day")} ${timing.working === 1 ? "is" : "are"} left. ${timing.size === "letter" ? "A letter" : "An application like this"} usually takes ${RUNUP_DAYS[timing.size]}.`;
    const when = timing.internal ? "The internal deadline" : timing.size === "letter" ? "The letter" : monthOf(timing.control);
    if (timing.slack >= 0) {
      second = `Aim for ${shortDate(timing.control, today)}.`;
      points.push({ head: "There is time", text: usual, tone: "good" });
    } else {
      second = later ? `Aim for ${shortDate(later, today)}.` : "Time is short.";
      points.push({ head: `${when} is tight`, text: usual, tone: "check" });
    }
  }

  if (block?.step === "selected") points.push({ head: "Campus has chosen a team", text: "Nobody new is asked unless campus says otherwise.", tone: "check" });
  else if (block?.step === "open") points.push({ head: "Open to UCSF teams", text: "Confirm the internal deadline with campus before asking anyone.", tone: "check" });
  else if (block) points.push({ head: cap === 1 ? "One application from campus" : "Campus chooses first", text: block.step === "known" ? "Campus runs an internal selection before anyone can apply." : "This looks like a limited submission. Settle it with campus before asking anyone.", tone: "check" });
  if (large && notice.due) {
    const by = addDays(notice.due, -LARGE_REQUEST.days);
    points.push({ head: "A big budget means an early call", text: by < today ? `It is too late to ask NIH about ${LARGE_REQUEST.amount} or more a year for ${shortDate(notice.due, today)}.` : `At ${LARGE_REQUEST.amount} or more a year in direct costs, contact NIH by ${by === today ? "today" : shortDate(by, today)}.`, tone: "check" });
  }
  // A date to aim for is advice only when there is someone to aim it at.
  return { headline: worth && second ? `${first} ${second}` : first, points };
}

// ---------------------------------------------------------------------------
// The strip of facts
// ---------------------------------------------------------------------------

function stripOf(input: NoticeInput, large: boolean): StripFact[] {
  const { notice: n, timing, today, reading, block, cap, about, institution } = input;
  const out: StripFact[] = [];

  const then = newDates(input).filter((c) => !n.due || c.due > n.due).slice(0, 2).map((c) => shortDate(c.due, today));
  if (n.bucket === "closed") out.push({ label: "Next due date", value: "Closed", note: n.dueNote, tone: "check" });
  else if (!timing.control) out.push({ label: "Next due date", value: n.bucket === "forecasted" ? "Not open yet" : n.rolling ? "Rolling" : "Not listed", note: n.rolling ? "Applications are accepted at any time. There is no deadline." : n.dueNote, tone: "plain" });
  else {
    const days = calendarDaysBetween(today, timing.control);
    out.push({
      label: timing.internal ? "Internal deadline" : timing.size === "letter" ? "Letter of intent due" : "Next due date",
      value: shortDate(timing.control, today),
      note: `${days === 0 ? "Today" : `${countOf(days, "day")} away`}, ${timing.working ?? 0} of them working.${timing.internal && n.due ? ` The sponsor’s date is ${shortDate(n.due, today)}.` : then.length ? ` Then ${and(then)}.` : ""}`,
      tone: timing.slack != null && timing.slack < 0 ? "check" : "plain",
    });
  }

  if (reading?.budget?.unlimited) out.push({ label: "Funding", value: "No set limit", note: large ? `At ${LARGE_REQUEST.amount} or more a year in direct costs, NIH wants a call first.` : "The budget has to match the work.", tone: "plain" });
  else if (reading?.budget?.cap) out.push({ label: "Funding", value: `Up to ${reading.budget.cap}`, note: reading.budget.sentence, tone: "plain" });
  else if (n.ceiling != null) out.push({ label: "Funding", value: `Up to $${Math.round(n.ceiling).toLocaleString("en-US")}`, note: "The listing does not say whether this is for a year or for the whole award.", tone: "plain" });
  else out.push({ label: "Funding", value: "Not listed", note: null, tone: "plain" });

  const next = input.cycles.find((c) => c.kind === "new" && c.due === n.due);
  const start = next?.start ? `Work could start in ${next.start}.` : about?.earliestStart ? `Work could start ${shortDate(about.earliestStart.slice(0, 10), today)}.` : null;
  out.push({ label: "Length", value: reading?.period ? `Up to ${countOf(reading.period.years, "year")}` : "Not listed", note: start, tone: "plain" });

  // The invitation to "any individual" is NIH's standard wording, and it is also on career awards, whose rules are elsewhere in the notice.
  const career = isCareerAward(n.code);
  out.push(
    n.early
      ? { label: "Who can lead", value: "Early-stage or new", note: "Check each person’s status before asking.", tone: "check" }
      : reading?.anyLead && !career
        ? { label: "Who can lead", value: "Any career stage", note: "Any qualified researcher. The eligibility text names no stage.", tone: "plain" }
        : { label: "Who can lead", value: "See the notice", note: career ? "A career or training award has its own rules on who may hold it." : "The text on file does not settle it.", tone: "plain" },
  );

  const listed = institutionListed(about?.applicantTypes);
  const abroad = reading?.domesticOnly ? "No part of the work can be abroad." : null;
  out.push({
    label: `Can ${institution} apply?`,
    value: block ? (cap ? `Yes, ${lower(count(cap))} from campus` : "Ask campus first") : listed ? "Yes" : listed === false ? "Not listed" : "Not settled",
    note: [block ? null : reading?.several ? "More than one team may apply." : null, listed === false && !block ? "The listing does not name public universities." : listed == null && !block ? "The listing does not say who may apply." : null, abroad].filter(Boolean).join(" ") || null,
    tone: block || listed === false ? "check" : "plain",
  });
  return out;
}

// ---------------------------------------------------------------------------
// The six checks
// ---------------------------------------------------------------------------

type Side = Pick<Check, "status" | "word" | "text">;

function sharedChecks(input: BriefInput): Pick<Record<CheckKey, Side>, "institution" | "time"> {
  const { notice: n, timing, block, about, reading, institution, today } = input;
  const listed = institutionListed(about?.applicantTypes);
  const side = (status: CheckStatus, text: string, word?: string): Side => ({ status, text, word: word ?? { met: "Met", confirm: "To confirm", no: "Not met", open: "Not on file" }[status] });
  const later = laterDate(input);
  return {
    institution: block
      ? side("confirm", stop(block.headline))
      : listed
        ? side("met", `Public universities are among the applicants listed.${reading?.domesticOnly ? " Keep all of the work in the United States." : ""}`)
        : listed === false
          ? side("confirm", `The listing does not name public universities. Read who may apply before going further with ${institution}.`)
          : side("open", "The listing does not say who may apply."),
    time:
      n.bucket === "closed"
        ? side("no", "The notice is closed.")
        : timing.slack == null || !timing.control
          ? side("open", "There is no date to count from.")
          : timing.slack >= 0
            ? side("met", `${countOf(timing.working ?? 0, "working day")} to ${shortDate(timing.control, today)}. The usual run-up is ${RUNUP_DAYS[timing.size]}.`)
            : side("confirm", `${countOf(timing.working ?? 0, "working day")} to ${shortDate(timing.control, today)}, against a usual ${RUNUP_DAYS[timing.size]}.${later ? ` ${shortDate(later, today)} leaves enough.` : ""}`),
  };
}

const LABEL: Record<CheckKey, string> = { research: "Research", eligibility: "Eligibility", trial: "Trial rule", institution: "Campus", time: "Time", contact: "Contact" };

function askedOf(input: BriefInput): Record<CheckKey, Pick<Check, "asks" | "from" | "detail">> {
  const { notice: n, reading, lead, institution, about } = input;
  const trial = { required: "A clinical trial is required", not_allowed: "Clinical trials are not allowed", allowed: "A clinical trial is allowed, not required", unknown: "The notice gives no trial rule on file" }[n.trial];
  return {
    research: { asks: "The research has to answer what the notice asks for", from: "The notice", detail: lead ? [lead] : [] },
    eligibility: { asks: n.early ? "The lead has to be early-stage or new" : reading?.anyLead ? "Any qualified researcher may lead" : "The lead has to meet the notice’s rules", from: "The notice", detail: [] },
    trial: { asks: trial, from: "The notice", detail: about?.clinicalTrialNote?.trim() ? [stop(about.clinicalTrialNote.trim())] : [] },
    institution: { asks: `${institution} has to be able to apply`, from: "The listing", detail: reading?.several ? ["One organization may submit more than one application."] : [] },
    time: { asks: "There has to be time to write it", from: "Working days on the campus calendar", detail: [] },
    contact: { asks: "The person has to be free to ask", from: "The team’s own records", detail: [] },
  };
}

function checksFor(input: BriefInput, row: PersonRow | null): Check[] {
  const { notice: n } = input;
  const asked = askedOf(input);
  const shared = sharedChecks(input);
  const waiting = (text: string): Side => ({ status: "open", word: "Look for", text });
  const met = (text: string): Side => ({ status: "met", word: "Met", text });
  const confirm = (text: string): Side => ({ status: "confirm", word: "To confirm", text });

  let mine: Omit<Record<CheckKey, Side>, "institution" | "time">;
  if (!row) {
    mine = {
      research: waiting("Papers, awards or trials on the question the notice asks, not only in the same field."),
      eligibility: waiting(n.early ? "Someone with no earlier R01-equivalent award, still inside the early-stage window." : "Someone who can hold the award: an appointment that allows it, and the sponsor account it needs."),
      trial: n.trial === "required" ? waiting("Someone who has led or run a trial, or a partner who has.") : n.trial === "not_allowed" ? waiting("A project that answers the question without a trial.") : n.trial === "allowed" ? met("A project can include a trial or leave it out.") : { status: "open", word: "Not on file", text: "Read the notice before planning a trial." },
      contact: waiting("Someone nobody on the team has already asked, or marked as not to be contacted."),
    };
  } else {
    const e = row.evidence;
    const gap = row.gap ? stop(row.gap) : null;
    const trialCited = e.cited.some((c) => c.kind === "trial") || Boolean(e.account?.fits.some((f) => f.cited.some((c) => c.kind === "trial")));
    const read = row.tier !== "not_assessed";
    mine = {
      research: !read ? { status: "open", word: "Not read yet", text: e.reason } : row.tier === "ruled_out" ? { status: "no", word: "Not met", text: e.reason } : row.tier === "close_fit" ? met(e.reason) : confirm([e.reason, gap].filter(Boolean).join(" ")),
      eligibility: !read ? { status: "open", word: "Not read yet", text: "Nobody has checked this person against the notice’s rules." } : row.eligibility ? (row.eligibility.settled ? met(row.eligibility.text === "Eligible" ? "Nothing on file rules this person out." : stop(row.eligibility.text)) : confirm(stop(row.eligibility.text.charAt(0).toUpperCase() + row.eligibility.text.slice(1)))) : { status: "open", word: "Not on file", text: "The assessment says nothing about eligibility." },
      trial: n.trial === "required" ? (trialCited ? met("A trial is among the records this reading cites.") : confirm("No trial is among the records this reading cites. Ask who would run it.")) : n.trial === "not_allowed" ? confirmTrial(row) : n.trial === "allowed" ? met("A project can include a trial or leave it out.") : { status: "open", word: "Not on file", text: "Read the notice before planning a trial." },
      contact: row.contact.blocked ? { status: "no", word: "Do not contact", text: "The profile says not to contact this person." } : row.contact.flagged ? confirm("A teammate flagged this match. Read why before asking.") : row.contact.talking ? met(`Already on this notice: ${lower(row.stateWord)}${row.stateNote ? `. ${row.stateNote}` : ""}.`) : met("Nobody has asked them about this notice, and nothing on the profile says not to."),
    };
  }
  const sides = { ...mine, ...shared };
  return CHECKS.map((key) => {
    const a = asked[key];
    // With a person chosen, the left side of the research check is the notice's own words that the reading answered.
    const quotes = key === "research" && row?.evidence.account ? row.evidence.account.fits.flatMap((f) => (f.asks ? [f.asks] : [])) : [];
    return { key, label: LABEL[key], ...a, detail: quotes.length ? quotes : a.detail, ...sides[key] };
  });
}

/** A notice that forbids trials is met by the project, which nobody has seen, so this stays a question. */
const confirmTrial = (row: PersonRow): Side => ({ status: "confirm", word: "To confirm", text: `Ask ${row.firstName} whether the project can stay clear of a trial.` });

// ---------------------------------------------------------------------------
// Dates, and the note to share
// ---------------------------------------------------------------------------

function datesOf(input: NoticeInput, large: boolean): DateMark[] {
  const { notice: n, timing, today, routing, cycles, block } = input;
  if (n.bucket !== "open") return [];
  const marks: Array<Omit<DateMark, "day" | "urgent">> = [];
  if (large && n.due) marks.push({ iso: addDays(n.due, -LARGE_REQUEST.days), text: `Last day to contact NIH about ${LARGE_REQUEST.amount} or more a year. NIH asks for six weeks.`, kind: "office" });
  if (block?.step === "known" && block.internalDue) marks.push({ iso: block.internalDue, text: "Internal applications due. Campus sets this date.", kind: "office" });
  if (n.loi && n.loi !== n.due) marks.push({ iso: n.loi, text: "Letter of intent due.", kind: "sponsor" });
  if (routing) marks.push({ iso: routing, text: "Send it to OSR for the campus review. This date is ours, not the sponsor’s.", kind: "office" });
  if (n.due) {
    marks.push({ iso: n.due, text: timing.size === "letter" ? "Letter of intent due." : "Applications due.", kind: "sponsor" });
    const renewal = cycles.filter((c) => c.kind === "renewal" && c.due > n.due!).sort((a, b) => a.due.localeCompare(b.due))[0];
    if (renewal && newDates(input).some((c) => c.due === n.due)) marks.push({ iso: renewal.due, text: "Renewals and resubmissions due.", kind: "sponsor" });
    const next = newDates(input).find((c) => c.due > n.due!);
    if (next) marks.push({ iso: next.due, text: `The next chance for new applications, ${countOf(calendarDaysBetween(today, next.due), "day")} away.`, kind: "sponsor" });
  }
  return marks
    .filter((m) => m.iso >= today)
    .sort((a, b) => a.iso.localeCompare(b.iso))
    .map((m) => ({ ...m, day: m.iso === today ? `Today, ${shortDate(m.iso, today)}` : shortDate(m.iso, today), urgent: m.iso === today }));
}

function cycleRows(input: NoticeInput, large: boolean): CycleRow[] {
  const fresh = newDates(input).slice(0, 3);
  if (fresh.length < 2) return [];
  return fresh.map((c, i) => {
    const until = newDates(input)[i + 1]?.due ?? "9999";
    const renewal = input.cycles.filter((r) => r.kind === "renewal" && r.due >= c.due && r.due < until).sort((a, b) => a.due.localeCompare(b.due))[0];
    const by = large ? addDays(c.due, -LARGE_REQUEST.days) : null;
    return { due: shortDate(c.due, input.today), renewal: renewal ? shortDate(renewal.due, input.today) : null, call: by ? (by < input.today ? "Passed" : by === input.today ? "Today" : shortDate(by, input.today)) : null, review: c.review ?? null, start: c.start ?? null };
  });
}

function shareOf(input: BriefInput, strip: readonly StripFact[]): string {
  const { notice: n } = input;
  const by = (label: string) => strip.find((f) => f.label === label)?.value;
  const money = by("Funding"), length = by("Length");
  const facts = [money && money !== "Not listed" ? (money === "No set limit" ? "No set budget limit" : money) : null, length && length !== "Not listed" ? lower(length) : null].filter(Boolean).join(", ");
  const due = strip[0]!;
  return [`${n.title}${n.number ? ` (${n.number})` : ""}, ${[n.funder, n.code ?? n.mechanism].filter(Boolean).join(" ")}.`, facts ? `${facts}.` : null, input.timing.control && n.bucket !== "closed" ? `${due.label} ${due.value}.` : null].filter(Boolean).join(" ");
}

/** Pure. The funder's side alone, for a reader who is not on the team: the facts, what the notice wants and turns away, and its dates. It takes no person and says nothing about one. */
export function sponsorSide(input: NoticeInput): Pick<Brief, "strip" | "topics" | "turnedAway" | "turnedAwayMore" | "dates"> {
  const large = largeRequestApplies(input.notice, input.reading);
  return { strip: stripOf(input, large), topics: input.reading?.topics ?? [], turnedAway: input.reading?.turnedAway ?? [], turnedAwayMore: input.reading?.turnedAwayMore ?? false, dates: datesOf(input, large) };
}

/** Pure. The decision view for one notice. */
export function buildBrief(input: BriefInput): Brief {
  const large = largeRequestApplies(input.notice, input.reading);
  const { strip, topics, turnedAway, turnedAwayMore, dates } = sponsorSide(input);
  return {
    call: callOf(input, large),
    strip,
    checks: checksFor(input, null),
    byPerson: Object.fromEntries(input.rows.map((r) => [r.id, checksFor(input, r)])),
    topics,
    turnedAway,
    turnedAwayMore,
    dates,
    cycles: cycleRows(input, large),
    share: shareOf(input, strip),
  };
}
