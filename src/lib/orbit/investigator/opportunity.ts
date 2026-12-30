/**
 * One opportunity, as the investigator it is for reads it (investigator
 * plan, step 2). Pure.
 *
 * It is built from two things: the person's own card, which already holds
 * only what they may see (`model.ts`), and the notice's stored text. The
 * funder's side (facts, dates, what it wants and turns away) comes from the
 * same rules as the strategists' page, so both say the same about a notice.
 *
 * The six checks say what the notice settles and what only the person can:
 *
 *   - `settled`: a stored fact answers it, and the sentence says which;
 *   - `look`: a stored fact stands in the way, or may;
 *   - `yours`: only the person knows. It is asked and not guessed. Where
 *     their plans are kept (step 8) they can answer it for themselves: yes
 *     settles it, no makes it one to look at, and nobody else sees either;
 *   - `unknown`: nothing on file.
 *
 * What is deliberately not said: how close the fit is, what the assessment
 * found missing, that nothing they hold overlaps, or what a cited record
 * says. Prospera either should not show those here or does not know them.
 */
import type { CheckAnswer, CheckCode } from "@/lib/orbit/investigator/plan";
import { awayWords } from "@/lib/orbit/investigator/time";
import type { ReceiptCycle } from "@/lib/funding-opportunities/receipt-cycles";
import { countOf, shortDate, type HolidayCalendar } from "@/lib/orbit/dates";
import { buildInvestigatorPage, cardFor, MAX_CITED, type Card, type CitedFact, type InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { aboutStatus, type AboutFacts } from "@/lib/orbit/opportunity/about";
import { institutionListed, isCareerAward, laterDate, sponsorSide, type DateMark, type NoticeInput, type StripFact } from "@/lib/orbit/opportunity/brief";
import { campusBlock } from "@/lib/orbit/opportunity/campus";
import type { LimitFinding } from "@/lib/orbit/opportunity/limited-detect";
import { leadOf, timingOf } from "@/lib/orbit/opportunity/model";
import type { NoticeReading } from "@/lib/orbit/opportunity/notice-reading";
import { RUNUP_DAYS } from "@/lib/orbit/runup";
import { numberWord } from "@/lib/orbit/today-words";

export const INSTITUTION = "UCSF";

/** What the notice's own row holds beyond the card. `read` is false when the row could not be read just now. */
export type NoticeDetail = {
  read: boolean;
  summary: string | null;
  about: AboutFacts | null;
  reading: NoticeReading | null;
  cycles: readonly ReceiptCycle[];
  finding: LimitFinding | null;
  /** What the office has on file about the campus limit, as one of three words. Not its date, its note or who wrote it. */
  office: "limited" | "not_limited" | null;
};
export const NO_DETAIL: NoticeDetail = { read: false, summary: null, about: null, reading: null, cycles: [], finding: null, office: null };

export type MeCheckStatus = "settled" | "look" | "yours" | "unknown";

export type MeCheck = { key: "record" | "lead" | "trial" | "campus" | "time" | "room"; label: string; status: MeCheckStatus; text: string; /** The notice's own words, where they are what the person has to judge. */ quote: string | null; /** Set where the person can answer it here. `code` names the question as it is asked now. */ ask?: { code: CheckCode; mine: CheckAnswer | null } };

export type MeOpportunity = {
  card: Card;
  /** The opening of the notice's own summary. */
  lead: string | null;
  /** Said of a notice that cannot be applied to now, or whose dates need checking. */
  standing: string | null;
  strip: StripFact[];
  checks: MeCheck[];
  settled: number;
  verdict: string;
  /** The person's own records the opportunity was connected with, also where a strategist's note stands in their place on the card. */
  cited: CitedFact[];
  topics: NoticeReading["topics"];
  turnedAway: string[];
  turnedAwayMore: boolean;
  dates: DateMark[];
  /** The notice's text could not be read just now. */
  unread: boolean;
};

export type OneInput = { facts: InvestigatorFacts; id: string; detail: NoticeDetail; calendar: HolidayCalendar; /** The day the campus office sends it on, where the team has a rule. */ routing: string | null };

/** Pure. Null when this person has no such opportunity on their pages: the same answer whether the notice exists or not. */
export function buildMeOpportunity({ facts, id, detail, calendar, routing }: OneInput): MeOpportunity | null {
  const c = cardFor(facts, id);
  const card = c ? buildInvestigatorPage(facts).cards.find((x) => x.id === id) : undefined;
  if (!c || !card) return null;
  const { today, office } = facts;
  const { about, reading } = detail;
  const n = c.notice;

  // A published campus record stands first. Then the office's word, then the notice's own.
  const finding = detail.office === "not_limited" ? null : detail.finding;
  const overlay = c.limited ? { ...c.limited, listUrl: null } : detail.office === "limited" ? { cap: null, internalDue: null, listUrl: null } : null;
  const block = campusBlock({ overlay, check: null, finding, sponsor: { date: n.due, letter: n.loi != null && n.loi === n.due }, peopleAsked: false, viewerId: null, today, calendar }).block;
  const cap = c.limited?.cap ?? null;
  const timing = timingOf(n, block?.step === "known" ? block.internalDue : null, today, calendar);
  const input: NoticeInput = { today, calendar, notice: n, about, reading, cycles: detail.cycles, timing, routing, block, cap, institution: INSTITUTION };
  const side = sponsorSide(input);

  const check = (key: MeCheck["key"], label: string, status: MeCheckStatus, text: string, quote: string | null = null): MeCheck => ({ key, label, status, text, quote });
  /** A question for the person, with their own answer to it where one is kept. */
  const ask = (code: CheckCode, label: string, text: string, quote: string | null = null): MeCheck => {
    const key = code.split(":")[0] as MeCheck["key"];
    const mine = c.plan?.checks[code] ?? null;
    const status = mine === "yes" ? "settled" : mine === "no" ? "look" : "yours";
    return { ...check(key, label, status, text, quote), ...(c.plan ? { ask: { code, mine } } : {}) };
  };

  const cited = c.cited.slice(0, MAX_CITED);
  const cites = cited.length;
  const record = cites ? check("record", "Your record", "settled", `${cites === 1 ? "One record" : `${numberWord(cites)} records`} of yours ${cites === 1 ? "is" : "are"} cited below.`) : ask("record", "Your record", "No record of yours is cited. Going by the notice, is it close to your work?");

  const career = isCareerAward(n.code);
  const words = reading?.leadWords ?? null;
  const unread = "The notice’s text could not be read just now.";
  const lead = n.early
    ? ask("lead:early", "You may lead", "The lead has to be an early-stage or new investigator. Are you one?", words)
    : reading?.anyLead && !career
      ? check("lead", "You may lead", "settled", "Any qualified researcher may lead. The eligibility text names no career stage.")
      : !detail.read
        ? check("lead", "You may lead", "unknown", unread)
        : ask(career ? "lead:career" : "lead:text", "You may lead", career ? "A career or training award has its own rules on who may hold it. Do they fit you?" : "The text on file does not settle who may lead. Do the notice’s rules fit you?", words);

  const trial =
    n.trial === "allowed"
      ? check("trial", "Trial rule", "settled", "A project can include a clinical trial or leave it out.")
      : n.trial === "not_allowed"
        ? ask("trial:not_allowed", "Trial rule", "Clinical trials are not allowed. Can your project stay clear of one?")
        : n.trial === "required"
          ? ask("trial:required", "Trial rule", "A clinical trial is required. Could you run one, or work with someone who does?")
          : check("trial", "Trial rule", "unknown", "The notice gives no trial rule on file.");

  const listed = institutionListed(about?.applicantTypes);
  const due = c.limited?.internalDue?.slice(0, 10) ?? null;
  const campus = c.limited
    ? check("campus", "Campus", "look", `${cap === 1 ? `Only one application can go in from ${INSTITUTION}` : cap && cap > 1 ? `Only ${cap} applications can go in from ${INSTITUTION}` : `${INSTITUTION} can send a limited number of applications`}, so the campus chooses who applies.${due ? (due >= today ? ` The campus deadline is ${shortDate(due, today)}.` : ` The campus deadline was ${shortDate(due, today)}.`) : ` Ask ${office} for the campus deadline.`}`)
    : block
      ? check("campus", "Campus", "look", `${INSTITUTION} may be able to send only so many applications. Ask ${office} before you start.`, finding?.sentence ?? null)
      : listed === false
        ? check("campus", "Campus", "look", `The listing does not name public universities. Read who may apply, or ask ${office}.`)
        : listed
          ? check("campus", "Campus", "settled", reading?.several ? `${INSTITUTION} can apply, and more than one team may.` : `${INSTITUTION} can apply, and no campus limit is on file.`)
          : check("campus", "Campus", "unknown", detail.read ? "The listing does not say who may apply." : unread);

  let time: MeCheck;
  if (n.rolling && !timing.control) time = check("time", "Time to write", "settled", "Applications are accepted at any time, so there is no deadline to meet.");
  else if (timing.slack == null || !timing.control) time = check("time", "Time to write", "unknown", "There is no date to count from yet.");
  else {
    const left = `${countOf(timing.working ?? 0, "working day")} to ${timing.internal ? "the campus deadline, " : ""}${shortDate(timing.control, today)}.`;
    const away = awayWords(today, timing.control.slice(0, 10), calendar);
    const tail = away ? ` ${away}` : "";
    const usual = `${timing.size === "letter" ? "A letter" : "One like this"} usually takes ${RUNUP_DAYS[timing.size]}`;
    const later = laterDate(input);
    time = timing.slack >= 0 ? check("time", "Time to write", "settled", `${left} ${usual}.${tail}`) : check("time", "Time to write", "look", `${left} ${usual}.${tail}${later ? ` The round due ${shortDate(later, today)} leaves enough.` : ""}`);
  }

  // Always a question. Prospera does not know what the person has room for, or whether the work is already paid for.
  const room = ask("room", "Room for it", "Do you have room for it, and would it be separate from work you are already funded for?");

  const checks = [record, lead, trial, campus, time, room];
  const look = checks.filter((k) => k.status === "look").length;
  return {
    card,
    lead: leadOf(detail.summary),
    standing: aboutStatus(n, about ?? {}, today).note,
    // The strategists' note on this fact speaks about other people.
    strip: side.strip.map((f) => (n.early && f.label === "Who can lead" ? { ...f, note: "Check that you qualify." } : f)),
    checks,
    settled: checks.filter((k) => k.status === "settled").length,
    verdict: look ? `${look === 1 ? "One thing needs" : `${numberWord(look)} things need`} a closer look.` : checks.every((k) => k.status === "settled") ? "Nothing is left to settle." : "The rest is for you to judge.",
    cited,
    topics: side.topics,
    turnedAway: side.turnedAway,
    turnedAwayMore: side.turnedAwayMore,
    // "Ours" is the office speaking. To the investigator it is the campus's date.
    dates: side.dates.map((d) => ({ ...d, text: d.text.replace("This date is ours, not the sponsor’s.", `This is ${INSTITUTION}’s date, not the sponsor’s.`) })),
    unread: !detail.read,
  };
}
