/**
 * The campus process for a limited submission, as one opportunity's page
 * shows it (spec section 4, "Limited submissions"; decision S4). Pure:
 * records in, words out.
 *
 * UCSF's Limited Submission Program runs the selection and sets the internal
 * deadline. Prospera asks and records. It never proposes a date, and nothing
 * here computes one: every date on screen is one the program gave.
 *
 * Three records can say a notice is limited, in this order:
 *
 *   1. a published overlay (`limited_submission_overlays`), entered by a
 *      curator. It always wins: its date is the one shown, whatever the team
 *      recorded;
 *   2. the team's own record (`limited_submission_checks`): asked, open with no
 *      date yet, a date the program gave, passed, a team already selected, or
 *      no selection planned;
 *   3. the notice's own words (`limited-detect.ts`). That is a suggestion, so
 *      the page quotes the sentence and offers "Not limited".
 *
 * "Internal deadline" in Orbit only ever means this deadline. The date the
 * classic screens call internal is OSR routing, and is named so (trap 5).
 */
import { calendarDaysBetween, countOf, shortDate, workingDaysBetween, type HolidayCalendar } from "@/lib/orbit/dates";
import type { LimitFinding } from "@/lib/orbit/opportunity/limited-detect";

/** The campus program. Its mailbox and pages are the institution's own, not a person's. InfoReady refuses automated reading, so its link is only ever opened by a person. */
export const LSP = {
  name: "UCSF’s Limited Submission Program",
  short: "the Limited Submission Program",
  mail: "limitedsubmissions@ucsf.edu",
  how: "https://osr.ucsf.edu/limited-submission-program-lsp",
  list: "https://ucsf.infoready4.com/",
} as const;

/** `open` is "UCSF teams can apply, and no internal deadline was given yet"; `selected` is "a campus team is already chosen". Both need migration 20270113100000 before they can be saved. */
export const CHECK_STATES = ["asked", "known", "passed", "none", "not_limited", "open", "selected"] as const;
export type CheckState = (typeof CHECK_STATES)[number];
export const isCheckState = (v: unknown): v is CheckState => typeof v === "string" && (CHECK_STATES as readonly string[]).includes(v);

/** The team's own record, as `limited_submission_checks` holds it. */
export type CampusCheck = {
  state: CheckState;
  reportedDue: string | null;
  note: string | null;
  updatedBy: string | null;
  updatedByName: string | null;
  /** The row's `updated_at`, exactly as stored. Undo refuses when it has moved. */
  updatedAt: string;
};

/** What a published overlay says about the notice. */
export type PublishedOverlay = { internalDue: string | null; cap: number | null; listUrl: string | null };

export type CampusStep = "not_asked" | "asked" | "open" | "known" | "passed" | "none" | "selected";

export type CampusBlock = {
  /** Which record says the notice is limited. */
  basis: "published" | "recorded" | "notice";
  step: CampusStep;
  /** The internal deadline on file, also when it has passed. */
  internalDue: string | null;
  eyebrow: string;
  headline: string;
  body: string;
  progress: Array<{ label: string; done: boolean }>;
  /** The notice's own sentence, shown when that is all there is to go on. */
  quote: LimitFinding | null;
  /** Who recorded what is shown, and when. */
  recorded: string | null;
  note: string | null;
  canAsk: boolean;
  /** The label of the control that records an answer; null where a published date leaves nothing to record. */
  record: "Record what they said" | "Update what they said" | null;
  /** "Not limited": only for a suggestion read from the notice. */
  canDismiss: boolean;
  /** The team has a record that can be cleared. */
  canClear: boolean;
  listUrl: string;
};

export type CampusResult = {
  block: CampusBlock | null;
  /** Said in place of the block when a person marked the notice as not limited. */
  dismissed: string | null;
  /** The team record's `updated_at`, for Undo. */
  stamp: string | null;
};

export type CampusInput = {
  overlay: PublishedOverlay | null;
  check: CampusCheck | null;
  finding: LimitFinding | null;
  sponsor: { date: string | null; letter: boolean };
  /** Someone on this notice has been written to. */
  peopleAsked: boolean;
  viewerId: string | null;
  today: string;
  calendar: HolidayCalendar;
};

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const numberWord = (n: number): string => NUMBER_WORDS[n] ?? String(n);

const SETS_IT = `${LSP.name} sets this date and chooses who goes forward.`;

function by(check: CampusCheck, viewerId: string | null): string {
  if (check.updatedBy && check.updatedBy === viewerId) return " by you";
  return check.updatedByName?.trim() ? ` by ${check.updatedByName.trim()}` : "";
}

/** Pure. The campus block for one notice, or why there is none. */
export function campusBlock(input: CampusInput): CampusResult {
  const { overlay, check, finding, today, sponsor } = input;
  const stamp = check?.updatedAt ?? null;
  const day = check ? shortDate(check.updatedAt.slice(0, 10), today) : "";

  if (!overlay) {
    if (check?.state === "not_limited") return { block: null, dismissed: `Marked as not a limited submission${by(check, input.viewerId)}, ${day}.`, stamp };
    if (!check && !finding) return { block: null, dismissed: null, stamp };
  }

  const basis: CampusBlock["basis"] = overlay ? "published" : check ? "recorded" : "notice";
  // The published date wins. The team's own date stands only where no overlay gives one.
  const published = overlay?.internalDue ?? null;
  const teamDue = check?.state === "known" ? check.reportedDue : null;
  const internalDue = published ?? teamDue;
  const heard = check && check.state !== "not_limited" && check.state !== "known" ? check.state : null;
  const step: CampusStep = internalDue ? (internalDue < today ? "passed" : "known") : (heard ?? "not_asked");

  const sponsorLine = sponsor.date ? ` The ${sponsor.letter ? "letter of intent" : "application"} is due to the sponsor on ${shortDate(sponsor.date, today)}.` : "";
  let headline: string;
  let body: string;
  if (step === "known") {
    const days = calendarDaysBetween(today, internalDue!);
    headline = `Internal applications are due ${shortDate(internalDue!, today)}.`;
    body = `${days === 0 ? "That is today." : `${countOf(days, "day")} away, ${workingDaysBetween(today, internalDue!, input.calendar)} of them working.`} ${SETS_IT}${sponsorLine}`;
  } else if (step === "passed") {
    headline = internalDue ? `The internal deadline was ${shortDate(internalDue, today)}, and it has passed.` : "The internal deadline has passed.";
    body = `If nobody applied, the program can set an extended deadline. It is worth asking. ${LSP.name} sets the date and chooses who goes forward.${sponsorLine}`;
  } else if (step === "asked") {
    headline = `Waiting to hear from ${LSP.short}.`;
    body = `Asked${check ? `${by(check, input.viewerId)}, ${day}` : ""}. ${LSP.name} runs the selection and sets the internal deadline.${sponsorLine}`;
  } else if (step === "open") {
    headline = "UCSF teams can still apply.";
    body = `The program has not given an internal deadline yet. ${SETS_IT}${sponsorLine}`;
  } else if (step === "selected") {
    headline = "A campus team has already been selected.";
    body = `The program has chosen who goes forward, so nobody new is asked. If that changes, update what they said.${sponsorLine}`;
  } else if (step === "none") {
    headline = "Campus is not planning a selection.";
    body = `The program said no internal selection is planned for this notice.${sponsorLine}`;
  } else {
    headline = "Campus has not been asked yet.";
    body =
      basis === "notice"
        ? `The notice’s own words suggest a limit for each institution. If that is right, ${LSP.name} runs the selection and sets the internal deadline.${sponsorLine}`
        : `Only a limited number can go forward. ${LSP.name} runs the selection and sets the internal deadline. Nothing from them is on file here.${sponsorLine}`;
  }

  const cap = overlay?.cap ?? null;
  const eyebrow = basis === "notice" ? "May be a limited submission" : cap && cap > 0 ? `Limited submission · ${numberWord(cap)} ${cap === 1 ? "goes" : "go"} forward` : "Limited submission";
  const fromTeam = Boolean(check) && check!.state !== "not_limited" && !published;
  const recorded = published ? "This date is from the published campus record." : fromTeam && step !== "asked" ? `Recorded${by(check!, input.viewerId)}, ${day}.` : null;

  return {
    stamp,
    dismissed: null,
    block: {
      basis,
      step,
      internalDue,
      eyebrow,
      headline,
      body,
      progress: [
        { label: "Program asked", done: step !== "not_asked" },
        // Once a team is chosen the date no longer matters, so nothing is said to be missing.
        ...(step === "selected" ? [] : [{ label: "Internal deadline known", done: step === "known" || step === "passed" || step === "none" }]),
        { label: "People asked", done: input.peopleAsked },
      ],
      quote: basis === "notice" ? finding : null,
      recorded,
      note: fromTeam ? (check!.note?.trim() || null) : null,
      canAsk: step === "not_asked" || step === "passed" || step === "none",
      record: published ? null : step === "not_asked" || step === "asked" ? "Record what they said" : "Update what they said",
      canDismiss: basis === "notice",
      canClear: fromTeam,
      listUrl: overlay?.listUrl && /^https:\/\//i.test(overlay.listUrl) ? overlay.listUrl : LSP.list,
    },
  };
}

// ---------------------------------------------------------------------------
// Asking the program
// ---------------------------------------------------------------------------

export type AskDraft = { to: string; subject: string; body: string };

const clip = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, s.lastIndexOf(" ", max - 1)).trim()}…`);

/**
 * Pure. The starting text of a question to the campus program. A person
 * edits it and sends it from their own mail: Prospera sends nothing.
 */
export function askDraft(input: { title: string; number: string | null; cap: number | null; sponsor: { date: string | null; letter: boolean }; sender: { name: string | null; office: string | null }; today: string }): AskDraft {
  const named = `“${input.title.trim()}”${input.number ? ` (${input.number})` : ""}`;
  const limit = input.cap === 1 ? "The sponsor accepts one from each institution" : input.cap && input.cap > 1 ? `The sponsor accepts ${numberWord(input.cap)} from each institution` : "The notice appears to limit how many each institution may send";
  const due = input.sponsor.date ? `, and the ${input.sponsor.letter ? "letter of intent" : "application"} is due ${shortDate(input.sponsor.date, input.today)}` : "";
  const sign = [input.sender.name?.trim(), input.sender.office?.trim()].filter(Boolean).join("\n");
  return {
    to: LSP.mail,
    subject: clip(`Internal selection for ${input.number ?? input.title.trim()}?`, 120),
    body: `Hello,\n\nIs UCSF running an internal selection for ${named}? ${limit}${due}.\n\nIf so, what is the internal deadline, and has anyone been chosen? If not, how should an interested investigator proceed?\n\nThank you${sign ? `,\n${sign}` : "."}`,
  };
}

/** Pure. The address that opens the draft in the person's own mail program. */
export function mailtoHref(draft: AskDraft): string {
  return `mailto:${draft.to}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;
}

// ---------------------------------------------------------------------------
// Recording what they said
// ---------------------------------------------------------------------------

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Pure. A real calendar day in ISO form. */
export function isIsoDay(v: unknown): v is string {
  if (typeof v !== "string" || !ISO_DAY.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

/**
 * Pure. Whether a date can be recorded as the internal deadline the program
 * gave: a real day, not behind us, and not after the sponsor's own date.
 * Returns the sentence to show when it cannot.
 */
export function reportedDueError(value: string, opts: { today: string; sponsorDate: string | null }): string | null {
  if (!isIsoDay(value)) return "Enter the date the program gave.";
  if (value < opts.today) return "That date has passed. If the deadline has passed, use “It has already passed”.";
  if (opts.sponsorDate && value > opts.sponsorDate) return `An internal deadline comes before the sponsor’s date, ${shortDate(opts.sponsorDate, opts.today)}. Check the date.`;
  return null;
}
