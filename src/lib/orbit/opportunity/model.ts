/**
 * One opportunity, as its Orbit page shows it (spec sections 4 and 5). Pure:
 * the records the loader read go in, the page comes out. No Supabase, no
 * clock, nothing stored.
 *
 * The page is: the notice's facts, a block for its kind, then the people.
 *
 * What it will not do:
 *
 *   - show a score, a percentage or a probability. A person has a tier, in
 *     Orbit's words, or "Not assessed yet" and no tier at all;
 *   - call someone a poor fit because nothing is on file. "Ruled out" is only
 *     for a stored Poor grade or a person's own ruling (trap 7);
 *   - say anything about a person or a notice that the records do not hold.
 *     The reason is the assessment's own sentence, the records are the ones
 *     it cites, and a value that is not on file is left out or named as such;
 *   - propose a campus deadline. See `campus.ts`.
 *
 * A decision made here is the same record Discover and Outreach read
 * (`fit_match_decisions`), so this model only reads where a match stands. It
 * never changes the assessment.
 */
import { OWN_COMMUNITIES } from "@/lib/orbit/served";
import { isParentAnnouncement, PARENT_KIND, PARENT_PAGE } from "@/lib/orbit/opportunities/parent";
import { fill, type Reading } from "@/lib/fit/v3/reader";
import type { FitAccount } from "@/lib/orbit/opportunity/account";
import { noticeStanding } from "@/lib/funding-opportunities/source-status";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { calendarDaysBetween, countOf, shortDate, workingDaysBetween, type HolidayCalendar } from "@/lib/orbit/dates";
import { aboutOf, type About, type AboutFacts } from "@/lib/orbit/opportunity/about";
import { askDraft, campusBlock, LSP, type AskDraft, type CampusCheck, type CampusResult, type PublishedOverlay } from "@/lib/orbit/opportunity/campus";
import { buildBrief, type Brief } from "@/lib/orbit/opportunity/brief";
import type { NoticeReading } from "@/lib/orbit/opportunity/notice-reading";
import type { ReceiptCycle } from "@/lib/funding-opportunities/receipt-cycles";
import type { LimitFinding } from "@/lib/orbit/opportunity/limited-detect";
import { RUNUP_DAYS, runupSizeOf, type RunupSize } from "@/lib/orbit/runup";
import { matchState, STATE_WORD, type OrbitState, type RecipientRecord, type StoredTier } from "@/lib/orbit/state";
import { WRITE_VERB, writeStanding, type WriteMode } from "@/lib/orbit/write/mode";
import type { BeatEvidence } from "@/lib/outreach/beats";
import { orbitTier, TIER_LOOK, type OrbitTier } from "@/lib/orbit/tiers";
import type { MatchDecision } from "@/lib/review/decisions";
import { reasonWords, REVIEW_REASONS } from "@/lib/review/reasons";

// ---------------------------------------------------------------------------
// What goes in
// ---------------------------------------------------------------------------

/** A record an assessment cites, as the existing fit surfaces resolve it (`PanelEvidence`). */
export type CitedInput = { id: string; title: string; meta?: string | null; source?: string | null; href?: string | null };

/** One line of a conversation, as the Outreach board composes it (`ThreadEntry`). */
export type ThreadLine = { when: string; kind: "sent" | "reply" | "note"; head: string; body: string | null };

export type PersonRecipient = RecipientRecord & {
  id: string;
  contactedAt: string | null;
  repliedAt: string | null;
  /** The day the strategist said to look again, when one was set. */
  nextStepDate?: string | null;
  /** How many messages Prospera has sent this person about the notice. Zero on someone who stands at Asked means they were contacted outside Prospera. */
  sentCount?: number | null;
};

/** Pure. The person stands at Asked because the office recorded a contact made outside Prospera, and nothing has followed from it yet. */
export function contactedOutside(r: PersonRecipient | null | undefined): boolean {
  return Boolean(r && !r.removedAt && r.status === "contacted" && r.sentCount === 0 && !r.pursuitStage);
}

export type PersonFacts = {
  id: string;
  name: string;
  /** The line under the name: department, community, rank. */
  role: string | null;
  /** The stored tier of the current assessment. Null when the pair has none. */
  tier: StoredTier | null;
  /** The assessment exists but is not one to act on, because the notice text on file is incomplete. */
  cannotAssess: boolean;
  /** The verdict label the classic screens carry for the pair, kept on a decision for calibration. */
  label: string | null;
  /** The assessment's reason, in its own words. */
  why: string | null;
  /** The assessment's main gap. */
  gap: string | null;
  /** Further gaps the assessment lists. */
  gaps: readonly string[];
  /** What the assessment says about eligibility; `settled` is false when it is unknown or against. */
  eligibility: { text: string; settled: boolean } | null;
  cited: readonly CitedInput[];
  /** The stored Fit-v3 answer as an account, where the pair has one: findings, caveats, what would change the grade. */
  account?: FitAccount | null;
  /** The plain-English reading of that answer, where one is on file for exactly this answer and passed every check. The person is `{first}` and `{name}` in it. */
  reading?: Reading | null;
  /** The first record the assessment cites, as the classic draft reads it for the "why you" line. Null when nothing is cited. */
  lead?: BeatEvidence | null;
  /** The team's decision as stored. Whether a snooze is over is worked out here. */
  decision: MatchDecision | null;
  recipient: PersonRecipient | null;
  doNotContact: boolean;
  /** A teammate's standing flag that this match is wrong. */
  flag: { reason: string; by: string | null } | null;
  /** The latest year in the award record; null when the record holds none. */
  lastFundedYear: number | null;
  /** False when the award record could not be read, which is not the same as holding nothing. */
  awardsRead: boolean;
  /** The words to show where there is no year, when the record comes from Atlas ("Not in Atlas yet"). */
  awardsWord?: string;
  thread: readonly ThreadLine[];
};

export type Matching =
  | "ready"
  /** The team is on the legacy engine: there are no assessments to read. */
  | "not_set_up"
  /** The results could not be read. */
  | "unavailable"
  /** A closed notice: closed notices are not assessed. */
  | "closed"
  /** Open, and nobody has been read against it yet. */
  | "unassessed";

export type PageFacts = {
  today: string;
  calendar: HolidayCalendar;
  notice: CatalogNotice;
  /** The notice's own summary, as stored. */
  summary: string | null;
  /** The notice's further stored fields, for "About this opportunity". Absent on a record that holds none. */
  about?: AboutFacts | null;
  /** What the notice's stored text says about money, length and what it turns away. Absent where no sectioned text is on file. */
  reading?: NoticeReading | null;
  /** Every receipt date on file, with its review round. */
  cycles?: readonly ReceiptCycle[];
  /** Stored facts that name the notice's kind. */
  standing: boolean;
  teamAward: boolean;
  targeted: boolean;
  /** The day the office routes to OSR, from the team's own rule; null where there is no sponsor date or no rule. */
  routing: string | null;
  links: { notice: string | null; classic: string | null };
  watched: boolean;
  matching: Matching;
  /** Decisions can be recorded: the table is there, and the team has assessments. */
  canDecide: boolean;
  /** Everyone with an assessment in range or a place on the notice in Outreach, best first. */
  people: readonly PersonFacts[];
  /** Stored Poor grades, nearest first, with the assessment's reason. `considered` is what in the record brought the person up for this notice, where the assessment says. */
  ruledOut: ReadonlyArray<{ id: string; name: string; reason: string; considered?: string | null }>;
  /** There are more ruled-out pairs than were read. */
  ruledOutMore: boolean;
  /** Investigators who asked their strategist about this notice themselves. */
  askedThemselves: ReadonlyArray<{ id: string; name: string; on: string; note: string | null }>;
  overlay: PublishedOverlay | null;
  check: CampusCheck | null;
  finding: LimitFinding | null;
  viewer: { id: string; name: string | null };
  office: string | null;
  /** Links into the classic Outreach screens can work. */
  outreachLinks: boolean;
  /** The notice's Outreach item, once it has one. */
  itemId: string | null;
  community: { label: string; members: ReadonlySet<string> } | null;
  /** Early looks on file for a notice with no assessment yet (`forecast_early_looks`). Absent where there are none, or the table is not there. */
  early?: EarlyFacts | null;
};

/** One person an early look flags: the grade word it gave and its one sentence. */
export type EarlyLookFacts = { id: string; name: string; role: string | null; grade: "Strong" | "Moderate"; why: string };

/**
 * What is on file from early looks at one notice. An early look is made from
 * the sponsor's short summary while the notice is a forecast. It is not an
 * assessment: it has no evidence and no eligibility reading.
 */
export type EarlyFacts = {
  /** The people flagged Strong or Moderate who are still in the directory. */
  looks: readonly EarlyLookFacts[];
  /** How many people were looked at, whatever the answer. */
  looked: number;
  /** The day of the latest look. */
  on: string | null;
  /** The sponsor's summary no longer reads as it did when the looks were made. */
  revised: boolean;
};

// ---------------------------------------------------------------------------
// What comes out
// ---------------------------------------------------------------------------

export type CitedKind = "paper" | "award" | "trial" | "record";

export type CitedRecord = { title: string; meta: string | null; kind: CitedKind; kindWord: string; href: string | null };

export type SetAsideReason = { id: string; label: string; hint: string | null };

/** One point for the match: the notice's own words, what the record shows for them, and the records behind it. */
export type AccountPoint = { asks: string | null; shows: string; cited: CitedRecord[] };

/**
 * The assessment laid out as an answer to "why is this person this fit for
 * this notice": the verdict in a sentence, why they fit, what holds the grade
 * back, and what would change it. Every sentence is the assessment's own.
 */
export type EvidenceAccount = {
  /** "Why Maya is a close fit", "Why it is not a close fit", "What would make it stronger". */
  headings: { verdict: string; fits: string; caveats: string; stronger: string };
  fits: AccountPoint[];
  caveats: string[];
  /** Empty for a first-pass assessment, which does not say. */
  stronger: string[];
};

/** One point of a reading: a plain claim, a few sentences, and what it rests on. */
export type ReadingPoint = {
  head: string;
  text: string;
  /** The notice's own words under the point, in quotation marks. */
  quote: string | null;
  cited: CitedRecord[];
  /** What the pill under the point says: "The notice, 2 papers". Null when the point rests on neither. */
  sources: string | null;
};

/** What the fit turns on: the grade it would move to, and the kind of project that would move it. */
export type ReadingTurn = { tier: OrbitTier | null; head: string; text: string };

/**
 * The assessment rewritten for a reader (`fit/v3/reader.ts`): the answer
 * first, why the match could work, what holds it back, and what it depends
 * on. It says only what the stored answer says, and never changes the grade.
 */
export type EvidenceReading = {
  /** "Is Maya Lin a good fit for …?" */
  question: string;
  answer: string;
  summary: string;
  headings: { reasons: string; caveats: string; depends: string };
  reasons: ReadingPoint[];
  /** The reading's own, then what speaks against the match from outside the assessment. */
  caveats: ReadingPoint[];
  stronger: ReadingTurn | null;
  weaker: ReadingTurn | null;
  askFirst: string | null;
  nextSteps: string | null;
};

export type Evidence = {
  /** The assessment's reason. */
  reason: string;
  /** The plain-English reading, for a pair in range that has one on file for the answer shown. Null otherwise, and the panel shows the account. */
  reading: EvidenceReading | null;
  /** The four-part account, for a pair with a Fit-v3 answer in range or ruled out. Null otherwise, and the panel shows the reason and its records. */
  account: EvidenceAccount | null;
  cited: CitedRecord[];
  /** What the reason rests on, in words. Says so when no paper is cited. */
  rests: string;
  /** Against, or to check: the gap, unsettled eligibility, days short of the usual run-up. */
  against: string[];
  conversation: Array<{ head: string; body: string | null }>;
  /** Which decisions the panel offers. They never change the assessment. `back` is the way back from one, named for what it takes back. */
  decide: { shortlist: boolean; snooze: boolean; setAside: boolean; back: "Back to New" | "Undo shortlist" | null };
  /** Why no decision is offered, when none is. */
  undecidable: string | null;
  /** The message this person can be sent from here, or the sentence that says why none can. */
  write: { mode: WriteMode; label: string } | null;
  notWritable: string | null;
  /** The classic Outreach item, for the parts of a conversation Orbit does not hold yet. */
  outreachHref: string | null;
  /** They have been written to, so an answer that came by email or in person can be recorded. */
  recordAnswer: boolean;
  /** Nobody has written to them from Prospera yet, so a first contact made outside it (the strategist's own email, a call) can be recorded. */
  recordOutside: boolean;
  /** They stand at Asked only because such a contact was recorded, so it can be taken back. */
  undoOutside: boolean;
};

export type PersonRow = {
  id: string;
  name: string;
  firstName: string;
  role: string | null;
  tier: OrbitTier;
  /** Under the tier: "Eligibility not settled". */
  tierNote: string | null;
  /** The verdict label a decision records. */
  label: string | null;
  why: string;
  /** The assessment's main gap, for the research check. */
  gap: string | null;
  eligibility: { text: string; settled: boolean } | null;
  /** What the team's own records say about asking them. */
  contact: { blocked: boolean; flagged: boolean; talking: boolean };
  /** "2027", or "None on record". */
  lastFunded: string;
  state: OrbitState | null;
  stateWord: string;
  stateNote: string | null;
  /** The row's one main action. `write` opens the composer; it is the main button only when the next move is the office's. */
  next: { kind: "shortlist" } | { kind: "write"; mode: WriteMode; label: string; primary: boolean } | { kind: "link"; label: string; href: string } | null;
  /** Can be ticked to write to several people together: someone nobody has written to yet. */
  select: boolean;
  evidence: Evidence;
};

/** One person an early look flags. `word` is never a tier's own word, so it cannot be taken for an assessment. */
export type EarlyRow = { id: string; name: string; role: string | null; word: string; strong: boolean; why: string };

export type OpportunityPage = {
  id: string;
  title: string;
  /** "NIH · NIDDK · R01 · Targeted". */
  eyebrow: string;
  /** The opening of the notice's own summary. */
  lead: string | null;
  /** "NIH · NIDDK · R01", "Up to $500,000", the date the office works to. */
  facts: string[];
  /** True when the working days left are fewer than the usual run-up. */
  short: boolean;
  /** Stored rules that hold for everyone: the trial rule, the career stage. */
  rule: string | null;
  links: { notice: string | null; classic: string | null };
  watched: boolean;
  /** A sentence for a kind that has one: a letter first, a standing announcement. */
  kindNotes: string[];
  campus: CampusPayload;
  askedThemselves: Array<{ id: string; line: string; note: string | null }>;
  people: {
    heading: string;
    /** Said under the heading: why nobody is listed, or which community is shown. */
    note: string | null;
    /** Said in the panel beside the title in place of the note, where the note is about a list further down. */
    panel?: string | null;
    /** A value that is the same for everyone, said once. */
    same: string | null;
    showFit: boolean;
    showStands: boolean;
    rows: PersonRow[];
  };
  /** People an early look flags, on a notice with no assessment yet. Null where there is none to show. */
  early: { rows: EarlyRow[] } | null;
  /** Set aside or snoozed, with Bring back. */
  put: PersonRow[];
  /** `considered` is what brought the person up for this notice. `note` says how anyone comes to be read against a notice at all. */
  ruledOut: { rows: Array<{ id: string; name: string; reason: string; considered: string | null }>; more: boolean; note: string };
  /** Whether it is open, and the notice's stored facts in groups. */
  about: About;
  /** The decision view: the call, the facts, the six checks and the dates. */
  brief: Brief;
  reasons: SetAsideReason[];
  canDecide: boolean;
};

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const NUMBER_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
const money = (n: number): string => `$${Math.round(n).toLocaleString("en-US")}`;
const firstNameOf = (full: string): string => full.trim().split(/\s+/)[0] || full;
const sentence = (s: string): string => {
  const t = s.trim();
  return /[.!?…”"]$/.test(t) ? t : `${t}.`;
};

const LEAD_MAX = 320;

/** Pure. The opening of the notice's own summary: whole sentences up to a few lines, never text of ours. */
export function leadOf(summary: string | null | undefined): string | null {
  const text = summary?.replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (text.length <= LEAD_MAX) return text;
  const head = text.slice(0, LEAD_MAX);
  const stop = Math.max(head.lastIndexOf(". "), head.lastIndexOf("? "), head.lastIndexOf("! "));
  return stop > 80 ? head.slice(0, stop + 1) : `${head.slice(0, head.lastIndexOf(" ")).trim()}…`;
}

/** The reasons a person can give for setting a match aside: the classic vocabulary, without the two that are about the whole notice. */
export const SET_ASIDE_REASONS: readonly SetAsideReason[] = REVIEW_REASONS.filter((r) => r.scope !== "notice").map((r) => ({ id: r.id, label: r.label, hint: r.scope === "person" ? "Saved to the profile. It applies to every notice." : null }));

/** Pure. What kind of record a citation is, from where it came. */
export function citedKind(item: CitedInput): CitedKind {
  const where = `${item.source ?? ""} ${item.href ?? ""}`.toLowerCase();
  const text = `${item.id} ${item.title}`;
  if (/pubmed|publication|paper/.test(where) || /\bPMID\b/i.test(text) || /^pub/i.test(item.id)) return "paper";
  if (/clinicaltrials|trial/.test(where) || /\bNCT\d{6,}/.test(text)) return "trial";
  if (/reporter|grant|award/.test(where) || /^grant/i.test(item.id)) return "award";
  return "record";
}

const KIND_WORD: Record<CitedKind, string> = { paper: "Paper", award: "Award", trial: "Trial", record: "Record" };
const KIND_MANY: Record<CitedKind, [string, string]> = { paper: ["paper", "papers"], award: ["award", "awards"], trial: ["trial", "trials"], record: ["record", "records"] };

/** Pure. "Rests on two papers and an award." With no paper among them, it says so. */
export function restsOn(cited: readonly CitedRecord[]): string {
  if (!cited.length) return "No record is cited for this reading.";
  const parts: string[] = [];
  for (const kind of ["paper", "award", "trial", "record"] as const) {
    const n = cited.filter((c) => c.kind === kind).length;
    if (n) parts.push(n === 1 ? `${kind === "award" ? "an" : "a"} ${KIND_MANY[kind][0]}` : `${(NUMBER_WORDS[n] ?? String(n)).toLowerCase()} ${KIND_MANY[kind][1]}`);
  }
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0]!;
  return cited.some((c) => c.kind === "paper") ? `Rests on ${list}.` : `Rests on ${list}. No paper is cited.`;
}

export type Timing = { control: string | null; internal: boolean; size: RunupSize; working: number | null; slack: number | null };

/** Pure. The date the office works to: the internal deadline where the campus program gave one that is still ahead, else the sponsor's. */
export function controlOf(notice: Pick<CatalogNotice, "due">, internalDue: string | null, today: string): { control: string | null; internal: boolean } {
  const internal = Boolean(internalDue && internalDue >= today);
  return { control: internal ? internalDue : notice.due, internal };
}

/** Pure. That date, with the working days left to it and to spare. */
export function timingOf(notice: CatalogNotice, internalDue: string | null, today: string, calendar: HolidayCalendar): Timing {
  const { control, internal } = controlOf(notice, internalDue, today);
  const size: RunupSize = notice.loi != null && notice.loi === notice.due ? "letter" : runupSizeOf(notice);
  const working = control && notice.bucket !== "closed" ? workingDaysBetween(today, control, calendar) : null;
  return { control, internal, size, working, slack: working == null ? null : working - RUNUP_DAYS[size] };
}

/** Pure. The date fact: whose date it is, the day, the days and the working days left. */
export function dateFact(notice: CatalogNotice, t: Timing, today: string): string {
  if (notice.bucket === "closed") {
    // The sponsor's word and Prospera's reading of the dates are said apart, so neither hides the other.
    const standing = noticeStanding(notice);
    if (standing.source === "open") return `Listed as open by the sponsor · ${standing.actionability === "verify" ? "dates need checking" : "not actionable now"}${standing.reason ? `: ${standing.reason}` : ""}`;
    const said = notice.dueNote ?? "Closed";
    return standing.reason && standing.source !== "closed" ? `${said} · ${standing.reason}` : said;
  }
  if (!t.control) return notice.dueNote ?? "No sponsor date listed";
  const days = calendarDaysBetween(today, t.control);
  const label = t.internal ? "Internal deadline" : notice.loi != null && notice.loi === notice.due ? "Letter of intent" : "Sponsor date";
  return `${label} ${shortDate(t.control, today)} · ${days === 0 ? "today" : countOf(days, "day")} · ${t.working ?? 0} working`;
}

/**
 * Pure. The start of the facts line, the same on every Orbit screen (spec
 * section 2): sponsor and mechanism, the amount, and the date the office works
 * to with days and working days. A part that is not on file is left out.
 */
export function noticeFacts(n: CatalogNotice, timing: Timing, today: string): string[] {
  const sponsor = n.ics.length && n.ics.length <= 2 ? `${n.funder} · ${n.ics.join(", ")}` : n.funder;
  return [[sponsor, n.code ?? n.mechanism].filter(Boolean).join(" · "), n.ceiling != null ? `Up to ${money(n.ceiling)}` : null, dateFact(n, timing, today)].filter((x): x is string => Boolean(x));
}

/** What the campus block component is given: the block, the draft that asks the program, and the program's own name. */
export type CampusPayload = CampusResult & { ask: AskDraft | null; sponsorDate: string | null; program: { name: string; how: string } };

/** Pure. The campus block with the draft that asks the program, where asking is on offer. */
export function campusPayload(n: CatalogNotice, campus: CampusResult, opts: { cap: number | null; viewerName: string | null; office: string | null; today: string }): CampusPayload {
  const sponsor = { date: n.due, letter: n.loi != null && n.loi === n.due };
  return { ...campus, ask: campus.block?.canAsk ? askDraft({ title: n.title, number: n.number, cap: opts.cap, sponsor, sender: { name: opts.viewerName, office: opts.office }, today: opts.today }) : null, sponsorDate: n.due, program: { name: LSP.name, how: LSP.how } };
}

/** The latest message the office sent after a given moment, from the conversation on file. */
function lastSentAfter(p: PersonFacts, after: string | null): string | null {
  if (!after) return null;
  const sent = p.thread.filter((t) => t.kind === "sent" && t.when > after).map((t) => t.when).sort();
  return sent.length ? sent[sent.length - 1]! : null;
}

function stateNoteOf(p: PersonFacts, state: OrbitState | null, ms: ReturnType<typeof matchState>, today: string): string | null {
  const first = firstNameOf(p.name);
  const since = (iso: string | null): string | null => {
    if (!iso) return null;
    const d = calendarDaysBetween(iso.slice(0, 10), today);
    return d <= 0 ? "since today" : countOf(d, "day");
  };
  if (p.doNotContact && (state === "new" || state == null)) return "Do not contact · on the profile";
  // The day the strategist said to look again, where one was set from the composer or the classic board.
  const again = p.recipient?.nextStepDate ? ` · look again ${shortDate(p.recipient.nextStepDate.slice(0, 10), today)}` : "";
  switch (state) {
    case "shortlisted":
      return "Not written to yet";
    case "asked": {
      const d = since(p.recipient?.contactedAt ?? null);
      return `${d ? `Waiting on ${first}, ${d}` : `Waiting on ${first}`}${contactedOutside(p.recipient) ? " · contacted outside Prospera" : ""}${again}`;
    }
    case "question":
    case "interested": {
      // A message sent after their answer means the office has replied. Whose move it is next, Prospera cannot see.
      const answered = lastSentAfter(p, p.recipient?.repliedAt ?? null);
      if (answered) return `You replied ${shortDate(answered.slice(0, 10), today)}${again}`;
      const d = since(p.recipient?.repliedAt ?? null);
      return d ? `Waiting on you, ${d}` : "Waiting on you";
    }
    case "not_now":
    case "not_for_me":
      return p.recipient?.repliedAt ? `Answered ${shortDate(p.recipient.repliedAt.slice(0, 10), today)}` : null;
    case "address_failed":
      return "The message did not arrive";
    case "snoozed":
      return ms?.resurfaceOn ? `Comes back ${shortDate(ms.resurfaceOn, today)}` : "Until someone brings it back";
    case "set_aside": {
      const words = reasonWords(ms?.reason);
      return words ? `Reason: ${words}` : null;
    }
    case "outcome":
      return ms?.outcome ? String(ms.outcome).replace(/_/g, " ") : ms?.note ?? null;
    case "parked":
    case "closed":
    case "developing":
    case "submitted":
      return ms?.note ?? null;
    default:
      return null;
  }
}

const citedRecord = (c: CitedInput): CitedRecord => {
  const kind = citedKind(c);
  return { title: c.title.trim(), meta: c.meta?.trim() || null, kind, kindWord: KIND_WORD[kind], href: c.href && /^https:\/\//i.test(c.href) ? c.href : null };
};

/** "is a close fit for", as the verdict sentence says a tier. */
const TIER_IS: Partial<Record<OrbitTier, string>> = { close_fit: "is a close fit for", worth_checking: "is worth checking for", possible_lead: "is a possible lead for", ruled_out: "was ruled out for" };
const FITS_HEAD: Partial<Record<OrbitTier, (first: string) => string>> = {
  close_fit: (f) => `Why ${f} is a close fit`,
  worth_checking: (f) => `Why ${f} is worth checking`,
  possible_lead: (f) => `Why ${f} is a possible lead`,
  ruled_out: (f) => `Why ${f} was considered`,
};
const CAVEATS_HEAD: Partial<Record<OrbitTier, string>> = { close_fit: "What to check first", worth_checking: "Why it is not a close fit", possible_lead: "Why it is only a possible lead", ruled_out: "Why it was ruled out" };

/**
 * Pure. The assessment as a four-part account. `extra` is what speaks against
 * the match from outside the assessment (days short, do not contact, a
 * teammate's flag): it joins the caveats, after the assessment's own.
 */
export function accountOf(a: FitAccount, who: { name: string; firstName: string }, tier: OrbitTier, title: string, opts: { eligibility: { text: string; settled: boolean } | null; extra: readonly string[] }): EvidenceAccount | null {
  const is = TIER_IS[tier];
  if (!is) return null;
  const cite = (r: { id: string; title: string; source: string; href: string | null }): CitedRecord => citedRecord({ id: r.id, title: r.title, source: r.source, href: r.href });
  const quote = (q: string) => (q ? `“${q.replace(/^[“"]|[”"]$/g, "")}”` : null);

  // A fuller answer gives a finding for each thing the notice asks. A first pass gives one: the capability, and how it meets the requirement.
  const fits: AccountPoint[] = a.full
    ? a.findings.map((f) => ({ asks: quote(f.noticeQuote), shows: sentence(f.finding), cited: f.records.map(cite) }))
    : [{ asks: [a.requirement ? sentence(a.requirement) : null, quote(a.noticeQuote)].filter(Boolean).join(" ") || null, shows: [a.capability, a.bridge].filter(Boolean).map(sentence).join(" "), cited: a.records.map(cite) }].filter((f) => f.shows);

  const caveats: string[] = [];
  const add = (list: string[], s: string | null | undefined) => {
    const t = s?.trim();
    if (t && !list.some((x) => x.toLowerCase() === sentence(t).toLowerCase())) list.push(sentence(t));
  };
  add(caveats, a.gap);
  add(caveats, a.uncertainty);
  add(caveats, a.boundary);
  add(caveats, a.counterargument);
  if (opts.eligibility && !opts.eligibility.settled) add(caveats, `Eligibility is not settled: ${(a.eligibilityReason ?? opts.eligibility.text).replace(/[.]$/, "")}`);
  for (const e of opts.extra) add(caveats, e);

  const stronger: string[] = [];
  add(stronger, a.wouldChange);
  add(stronger, a.nextStep);

  return {
    headings: { verdict: `${who.name} ${is} ${title}.`, fits: FITS_HEAD[tier]!(who.firstName), caveats: CAVEATS_HEAD[tier]!, stronger: tier === "ruled_out" ? "What would change this" : "What would make it stronger" },
    fits,
    caveats,
    stronger,
  };
}

const READING_REASONS: Partial<Record<OrbitTier, (first: string) => string>> = {
  close_fit: (f) => `Why ${f} is a strong match`,
  worth_checking: (f) => `Why ${f} could be a strong match`,
  possible_lead: (f) => `Why ${f} could be a match`,
};
const READING_CAVEATS: Partial<Record<OrbitTier, string>> = { close_fit: "What to check first", worth_checking: "What holds the match back", possible_lead: "What holds the match back" };
const GRADE_TIER: Record<string, OrbitTier> = { Strong: "close_fit", Moderate: "worth_checking", Exploratory: "possible_lead", Poor: "ruled_out" };

/** "The notice, 2 papers, 1 NIH award". Null when the point rests on neither the notice's words nor a record. */
function sourcesWord(quote: string | null, cited: readonly CitedRecord[]): string | null {
  const parts: string[] = quote ? ["The notice"] : [];
  for (const kind of ["paper", "award", "trial", "record"] as const) {
    const n = cited.filter((c) => c.kind === kind).length;
    if (n) parts.push(`${n} ${kind === "award" ? "NIH " : ""}${KIND_MANY[kind][n === 1 ? 0 : 1]}`);
  }
  return parts.length ? parts.join(", ") : null;
}

/**
 * Pure. The stored reading as the panel shows it: the names put in, each
 * point's records resolved the way the account resolves them, and what
 * speaks against the match from outside the assessment added after the
 * reading's own caveats. Null for a pair out of range, since a reading is
 * written only for a pair someone might act on.
 */
export function readingOf(r: Reading, a: FitAccount, who: { name: string; firstName: string }, tier: OrbitTier, title: string, opts: { eligibility: { text: string; settled: boolean } | null; extra: ReadonlyArray<{ head: string; text: string }> }): EvidenceReading | null {
  const reasons = READING_REASONS[tier];
  const caveatsHead = READING_CAVEATS[tier];
  if (!reasons || !caveatsHead) return null;
  const t = fill(r, { name: who.name, first: who.firstName });
  const byId = new Map([...a.records, ...a.findings.flatMap((f) => f.records)].map((x) => [x.id, x] as const));
  const point = (p: Reading["reasons"][number]): ReadingPoint => {
    const cited = p.record_ids.flatMap((id) => {
      const x = byId.get(id);
      return x ? [citedRecord({ id: x.id, title: x.title, source: x.source, href: x.href })] : [];
    });
    const quote = p.notice_quote ? `“${p.notice_quote.replace(/^[“"]|[”"]$/g, "")}”` : null;
    return { head: p.head, text: p.text, quote, cited, sources: sourcesWord(quote, cited) };
  };
  const caveats = t.caveats.map(point);
  const outside = (head: string, text: string) => caveats.push({ head, text: sentence(text), quote: null, cited: [], sources: null });
  // The reading says so itself when the assessment leaves eligibility open. This covers a screening or a person's ruling made since.
  if (opts.eligibility && !opts.eligibility.settled && !t.caveats.some((c) => /eligib/i.test(`${c.head} ${c.text}`))) outside("Eligibility is not settled", opts.eligibility.text);
  for (const e of opts.extra) outside(e.head, e.text);
  const turn = (text: string, grade: string | null, word: string): ReadingTurn | null => {
    if (!text) return null;
    const to = grade ? (GRADE_TIER[grade] ?? null) : null;
    return { tier: to, head: to ? `${TIER_LOOK[to].word} if` : `${word} if`, text: sentence(text) };
  };
  return {
    question: `Is ${who.name} a good fit for ${title.replace(/[.?!]+$/, "")}?`,
    answer: t.answer,
    summary: t.summary,
    headings: { reasons: reasons(who.firstName), caveats: caveatsHead, depends: `It depends on the project ${who.firstName} proposes` },
    reasons: t.reasons.map(point),
    caveats,
    stronger: turn(t.stronger_if, t.stronger_grade, "Stronger"),
    weaker: turn(t.weaker_if, t.weaker_grade, "Weaker"),
    askFirst: t.ask_first || null,
    nextSteps: t.next_steps || null,
  };
}

function evidenceOf(p: PersonFacts, state: OrbitState | null, ms: ReturnType<typeof matchState>, facts: PageFacts, timing: Timing, tier: OrbitTier): Evidence {
  const first = firstNameOf(p.name);
  const cited: CitedRecord[] = p.cited.map(citedRecord);
  const assessed = p.tier != null;
  const reason = !assessed
    ? `Prospera has not read this notice against ${first}’s record. Nothing here says whether it fits.`
    : p.cannotAssess
      ? "The notice text on file is incomplete, so this reading is not one to act on yet."
      : p.why?.trim()
        ? sentence(p.why)
        : "The assessment gives no reason in words.";

  const against: string[] = [];
  const add = (s: string | null | undefined) => {
    const t = s?.trim();
    if (t && !against.some((a) => a.toLowerCase() === sentence(t).toLowerCase())) against.push(sentence(t));
  };
  if (assessed) {
    add(p.gap);
    for (const g of p.gaps) add(g);
    if (p.eligibility && !p.eligibility.settled) add(`Eligibility is not settled: ${p.eligibility.text.replace(/[.]$/, "")}`);
  }
  // What speaks against it from outside the assessment. The account lists these after the assessment's own caveats.
  const outsideNotes = [
    timing.slack != null && timing.slack < 0 ? { head: "Short on time", text: `${countOf(-timing.slack, "working day")} short of the ${RUNUP_DAYS[timing.size]} an application like this usually takes` } : null,
    p.doNotContact ? { head: "Marked do not contact", text: `${first} is marked do not contact on the profile` } : null,
    p.flag ? { head: "Flagged by a teammate", text: `A teammate flagged this match${p.flag.by ? ` (${p.flag.by})` : ""}: ${p.flag.reason.replace(/_/g, " ")}` } : null,
  ].filter((x): x is { head: string; text: string } => Boolean(x));
  const outside = outsideNotes.map((o) => o.text);
  for (const o of outside) add(o);
  const usable = assessed && !p.cannotAssess && p.account;
  const account = usable ? accountOf(p.account!, { name: p.name, firstName: first }, tier, facts.notice.title, { eligibility: p.eligibility, extra: outside }) : null;
  const reading = usable && p.reading ? readingOf(p.reading, p.account!, { name: p.name, firstName: first }, tier, facts.notice.title, { eligibility: p.eligibility, extra: outsideNotes }) : null;

  // A decision is offered only on a pair the assessment placed in range, and only before a conversation has started.
  const inRange = p.tier === "strong" || p.tier === "moderate" || p.tier === "exploratory";
  const talking = Boolean(p.recipient && !p.recipient.removedAt && p.recipient.status !== "selected") || Boolean(p.recipient?.pursuitStage);
  const decided = ms?.source === "decision" || state === "shortlisted";
  const open = facts.canDecide && inRange && !p.cannotAssess && !talking;
  // A shortlist can be taken back for as long as nobody has been written to, whoever made it and wherever: by a decision
  // here, or by putting the person on the notice in Outreach. It asks nothing of the assessment.
  const unshortlist = state === "shortlisted" && !talking;
  const undecidable = !facts.canDecide
    ? "Decisions cannot be recorded here yet."
    : !assessed
      ? "There is no assessment to decide on."
      : p.cannotAssess
        ? "This reading has to be completed before it can be decided on."
        : !inRange
          ? "The assessment ruled this pair out."
          : talking
            ? `The conversation with ${first} has started, so this is no longer a decision.`
            : null;

  const live = p.recipient && !p.recipient.removedAt ? p.recipient : null;
  const standing = writeStanding({ firstName: first, tier: p.tier, cannotAssess: p.cannotAssess, doNotContact: p.doNotContact, state, recipient: live, canDecide: facts.canDecide });
  const verb = standing.mode ? WRITE_VERB[standing.mode] : null;

  return {
    reason,
    reading,
    account,
    cited,
    rests: assessed ? restsOn(cited) : "No record is cited, because there is no assessment.",
    against,
    conversation: p.thread.map((t) => ({ head: t.head, body: t.body })),
    decide: { shortlist: open && !decided && !p.doNotContact, snooze: open && !decided, setAside: open && !decided, back: unshortlist ? "Undo shortlist" : open && decided ? "Back to New" : null },
    undecidable,
    write: standing.mode ? { mode: standing.mode, label: standing.mode === "nudge" ? `${verb} ${first}` : `${verb} to ${first}` } : null,
    notWritable: standing.blocked,
    outreachHref: live && facts.outreachLinks && facts.itemId ? `/outreach?item=${facts.itemId}` : null,
    recordAnswer: Boolean(live && live.status !== "selected" && live.status !== "bounced" && (live.pursuitStage == null || live.pursuitStage === "pursuing")),
    recordOutside: standing.mode === "first",
    undoOutside: contactedOutside(live),
  };
}

function rowOf(p: PersonFacts, facts: PageFacts, timing: Timing): { row: PersonRow; fold: "range" | "put" | "out" } {
  // Everyone listed counts, leads included: the loader has already left out the leads this person chose not to see.
  const ms = matchState({ tier: p.tier, decision: p.decision, recipient: p.recipient }, { today: facts.today, includeLeads: true });
  const state = ms?.state ?? null;
  const live = p.recipient && !p.recipient.removedAt ? p.recipient : null;
  const flaggedOut = Boolean(p.flag) && !live && ms?.source !== "decision";
  const tier: OrbitTier = p.cannotAssess ? "not_assessed" : orbitTier(p.tier, { ruledOutByPerson: flaggedOut });
  const evidence = evidenceOf(p, state, ms, facts, timing, tier);

  // One main action: decide on someone new, write to someone shortlisted, answer someone who is waiting on the office.
  const mode = evidence.write?.mode ?? null;
  let next: PersonRow["next"] = null;
  if (evidence.decide.shortlist) next = { kind: "shortlist" };
  else if (mode && live) next = { kind: "write", mode, label: WRITE_VERB[mode], primary: mode === "first" || state === "question" || state === "interested" };
  else if (evidence.outreachHref) next = { kind: "link", label: "Open in Outreach", href: evidence.outreachHref };

  const row: PersonRow = {
    id: p.id,
    name: p.name,
    firstName: firstNameOf(p.name),
    role: p.role?.trim() || null,
    tier,
    tierNote: p.tier != null && !p.cannotAssess && p.eligibility && !p.eligibility.settled ? "Eligibility not settled" : null,
    label: p.label,
    why: p.tier == null ? "Not assessed against this notice." : p.cannotAssess ? "The notice text on file is incomplete." : p.why?.trim() ? sentence(p.why) : "No reason on file.",
    gap: p.account?.gap?.trim() || p.gap?.trim() || null,
    eligibility: p.eligibility,
    contact: { blocked: p.doNotContact, flagged: Boolean(p.flag), talking: Boolean(live && live.status !== "selected") },
    lastFunded: p.lastFundedYear != null ? String(p.lastFundedYear) : p.awardsWord ? p.awardsWord : p.awardsRead ? "None on record" : "Could not be read",
    state,
    stateWord: state ? STATE_WORD[state] : "No place yet",
    stateNote: stateNoteOf(p, state, ms, facts.today),
    next,
    select: mode === "first",
    evidence,
  };
  const put = ms?.source === "decision" && (state === "set_aside" || state === "snoozed");
  return { row, fold: flaggedOut || (p.tier === "poor" && !live) ? "out" : put ? "put" : "range" };
}

/** Said once over the ruled-out list: how a person comes to be read against a notice at all. */
export const RULED_OUT_NOTE = "Each person here was read against this notice because their papers, awards or trials are among the closest in the directory to its subject. The assessment then found a reason it does not fit, given beside each name.";

const peopleCount = (n: number): string => `${NUMBER_WORDS[n] ?? String(n)} ${n === 1 ? "person" : "people"} in range`;

const EMPTY_NOTE: Record<Exclude<Matching, "ready">, { heading: string; note: string }> = {
  not_set_up: { heading: "Matching is not set up", note: "This team has no assessments to read, so nobody is listed here." },
  unavailable: { heading: "The assessments could not be read", note: "Nothing is wrong with the notice. Try again in a moment." },
  closed: { heading: "Not assessed", note: "This notice is closed, and closed notices are not read against anyone." },
  unassessed: { heading: "Not assessed yet", note: "Nobody has been read against this notice yet. That is not the same as nobody fitting it." },
};

/** What an early look's grade is called. Not a tier's word: "Close fit" is said only of an assessment. */
export const EARLY_WORD = { Strong: "Likely close fit", Moderate: "May be worth checking" } as const;

/** Said wherever an early look is shown. */
export const EARLY_LOOK_NOTE = "An early look from the sponsor’s short summary, not a full assessment. It reads the science only, not eligibility.";

/**
 * Pure. The early looks for a notice nobody has been assessed against: who
 * is flagged, and what the section says. Null where none is on file, where
 * the notice has assessments (they replace an early look), and for a parent
 * announcement, which recommends nobody by design.
 */
function earlyOf(facts: PageFacts, members: ReadonlySet<string> | null): { heading: string; note: string; panel: string | null; rows: EarlyRow[] } | null {
  const e = facts.early;
  const n = facts.notice;
  if (!e || !e.looked || facts.matching !== "unassessed" || isParentAnnouncement(n.title, n.scope)) return null;
  const forecast = n.bucket === "forecasted";
  const inCommunity = facts.community ? ` in ${facts.community.label}` : "";
  const flagged = e.looks.filter((l) => !members || members.has(l.id));
  const rows = [...flagged.filter((l) => l.grade === "Strong"), ...flagged.filter((l) => l.grade !== "Strong")].map((l) => ({ id: l.id, name: l.name, role: l.role, word: EARLY_WORD[l.grade], strong: l.grade === "Strong", why: l.why }));
  const made = e.on ? ` Made ${shortDate(e.on.slice(0, 10), facts.today)}.` : "";
  const next = !forecast
    ? " This notice has opened and has not been assessed in full yet, so these stand until it is."
    : e.revised
      ? " The sponsor has revised the summary since, and nobody has been looked at again."
      : " Each person is assessed in full once the notice opens.";
  if (rows.length) {
    const who = `${NUMBER_WORDS[rows.length] ?? String(rows.length)} ${rows.length === 1 ? "person is" : "people are"}`;
    return {
      heading: forecast ? "People to watch when this opens" : "People flagged while this was a forecast",
      note: `${EARLY_LOOK_NOTE}${made}${next}`,
      panel: `${who} flagged${inCommunity} by an early look at the sponsor’s short summary, listed below. Nobody has been assessed in full yet.`,
      rows,
    };
  }
  const looked = `${e.looked} ${e.looked === 1 ? "person" : "people"}`;
  return { heading: `Nobody flagged to watch yet${inCommunity}`, note: `An early look from the sponsor’s short summary flagged nobody${inCommunity}, of the ${looked} whose records are closest to its subject. It is not a full assessment.${made}${next}`, panel: null, rows };
}

/** Pure. The page for one opportunity. */
export function buildOpportunityPage(facts: PageFacts): OpportunityPage {
  const n = facts.notice;
  const { today } = facts;
  const members = facts.community?.members ?? null;
  const letterFirst = n.loi != null && n.loi >= today;
  const sponsor = { date: n.due, letter: n.loi != null && n.loi === n.due };

  const peopleAsked = facts.people.some((p) => p.recipient && !p.recipient.removedAt && p.recipient.status !== "selected");
  const campus = campusBlock({ overlay: facts.overlay, check: facts.check, finding: facts.finding, sponsor, peopleAsked, viewerId: facts.viewer.id, today, calendar: facts.calendar });
  const block = campus.block;
  const timing = timingOf(n, block?.step === "known" ? block.internalDue : null, today, facts.calendar);

  // The kinds, from stored fields only. A limit read from the notice's words is a suggestion, so it is not named as a kind.
  const cap = facts.overlay?.cap ?? null;
  const limitedKind = block && block.basis !== "notice" ? (cap === 1 ? "One per institution" : cap && cap > 1 ? `${NUMBER_WORDS[cap] ?? cap} per institution` : "Limited submission") : null;
  const kinds = [limitedKind, letterFirst ? "Letter first" : null, facts.standing ? "Standing announcement" : null, facts.teamAward ? "Team award" : null, isParentAnnouncement(n.title, n.scope) ? PARENT_KIND : facts.targeted ? "Targeted" : null, n.early ? "Early-career" : null].filter((k): k is string => Boolean(k));
  const sponsorPart = n.ics.length && n.ics.length <= 2 ? `${n.funder} · ${n.ics.join(", ")}` : n.funder;
  const mechanism = n.code ?? n.mechanism;

  const kindNotes: string[] = [];
  if (!block && letterFirst) kindNotes.push(n.loi === n.due ? `The first step is small: a letter of intent by ${shortDate(n.loi!, today)}. A full proposal comes later.` : `A letter of intent is due ${shortDate(n.loi!, today)}, ahead of the application.`);
  if (facts.standing) kindNotes.push(n.due ? `This announcement stays open and takes applications on the sponsor’s standard dates. ${shortDate(n.due, today)} is the next one.` : "This announcement stays open and takes applications on the sponsor’s standard dates.");

  const rules = [n.trial === "required" ? "A clinical trial is required." : n.trial === "not_allowed" ? "Clinical trials are not allowed." : null, n.early ? "For early-stage or new investigators." : null].filter(Boolean);

  const factsLine = [...noticeFacts(n, timing, today), block && timing.internal && n.due ? `${sponsor.letter ? "Letter of intent" : "Sponsor date"} ${shortDate(n.due, today)}` : null, facts.routing && n.bucket !== "closed" ? `OSR routing ${shortDate(facts.routing, today)}` : null].filter((f): f is string => Boolean(f));

  const lead = leadOf(facts.summary);

  // The people.
  const shown = facts.people.filter((p) => !members || members.has(p.id));
  const range: PersonRow[] = [];
  const put: PersonRow[] = [];
  const flagged: Array<{ id: string; name: string; reason: string; considered: string | null }> = [];
  for (const p of shown) {
    const { row, fold } = rowOf(p, facts, timing);
    if (fold === "range") range.push(row);
    else if (fold === "put") put.push(row);
    else flagged.push({ id: p.id, name: p.name, reason: p.flag ? `A teammate flagged this match${p.flag.by ? ` (${p.flag.by})` : ""}: ${p.flag.reason.replace(/_/g, " ")}.` : row.why, considered: p.account?.capability ? sentence(p.account.capability) : null });
  }
  // Shortlisted first, then the order the assessments came in.
  const rows = [...range.filter((r) => r.state === "shortlisted"), ...range.filter((r) => r.state !== "shortlisted")];

  const listedIds = new Set([...range, ...put, ...flagged].map((r) => r.id));
  const ruledOut = [...flagged, ...facts.ruledOut.filter((r) => !listedIds.has(r.id) && (!members || members.has(r.id))).map((r) => ({ id: r.id, name: r.name, reason: r.reason, considered: r.considered?.trim() ? sentence(r.considered) : null }))];

  const sameTier = rows.length > 1 && new Set(rows.map((r) => `${r.tier}|${r.tierNote ?? ""}`)).size === 1;
  const sameState = rows.length > 1 && new Set(rows.map((r) => `${r.stateWord}|${r.stateNote ?? ""}`)).size === 1;
  const sameParts = [sameTier ? `${TIER_LOOK[rows[0]!.tier].word}${rows[0]!.tierNote ? `, ${rows[0]!.tierNote.toLowerCase()}` : ""}.` : null, sameState ? `${rows[0]!.stateWord}${rows[0]!.stateNote ? `, ${rows[0]!.stateNote.toLowerCase()}` : ""}.` : null].filter(Boolean);

  const inCommunity = facts.community ? ` in ${facts.community.label}` : "";
  let heading: string;
  let note: string | null = null;
  if (facts.matching !== "ready") {
    ({ heading, note } = EMPTY_NOTE[facts.matching]);
    const standing = noticeStanding(n);
    if (facts.matching === "closed" && standing.source === "open" && standing.actionability !== "actionable") {
      const why = standing.reason ? `: ${standing.reason}` : "";
      note = standing.actionability === "verify"
        ? `The sponsor lists this notice as open, and its dates need checking${why}. It is read against people once the dates are settled.`
        : `The sponsor lists this notice as open, and nothing can be sent in now${why}. A notice that is not actionable is not read against anyone.`;
    }
  } else if (rows.length) {
    heading = `${peopleCount(rows.length)}${inCommunity}`;
    note = facts.community ? `Only people in ${facts.community.label} are listed.${facts.community.label === OWN_COMMUNITIES.label ? "" : " Choose all communities to see everyone."}` : null;
  } else {
    heading = `Nobody is in range${inCommunity}`;
    note = put.length ? "Everyone in range has been set aside or snoozed." : ruledOut.length ? "Everyone who was read against this notice was ruled out." : facts.community ? `Nobody in ${facts.community.label} has been placed in range for this notice.` : "Nobody has been placed in range for this notice.";
  }
  // Where nobody has been assessed and early looks are on file, the section says what they found.
  const early = earlyOf(facts, members);
  if (early) ({ heading, note } = early);
  // A parent announcement has nobody recommended for it by design. Its page says why, where the list would be.
  if (!rows.length && !put.length && isParentAnnouncement(n.title, n.scope) && (facts.matching === "ready" || facts.matching === "unassessed")) ({ heading, note } = PARENT_PAGE);

  return {
    id: n.id,
    title: n.title,
    eyebrow: [sponsorPart, mechanism, n.number && n.number !== mechanism ? n.number : null, ...kinds].filter(Boolean).join(" · "),
    lead,
    facts: factsLine,
    short: timing.slack != null && timing.slack < 0,
    rule: rules.length ? rules.join(" ") : null,
    links: facts.links,
    watched: facts.watched,
    kindNotes,
    campus: campusPayload(n, campus, { cap, viewerName: facts.viewer.name, office: facts.office, today }),
    askedThemselves: facts.askedThemselves.filter((a) => !members || members.has(a.id)).map((a) => ({ id: a.id, line: `${a.name} found this and asked about it, ${shortDate(a.on.slice(0, 10), today)}.`, note: a.note?.trim() || null })),
    people: { heading, note, panel: early?.panel ?? null, same: sameParts.length ? sameParts.join(" ") : null, showFit: !sameTier, showStands: !sameState, rows },
    early: early?.rows.length ? { rows: early.rows } : null,
    put,
    ruledOut: { rows: ruledOut, more: facts.ruledOutMore, note: RULED_OUT_NOTE },
    about: aboutOf(n, facts.summary, lead, facts.about, today),
    brief: buildBrief({ today, calendar: facts.calendar, notice: n, about: facts.about ?? null, reading: facts.reading ?? null, cycles: facts.cycles ?? [], timing, routing: facts.routing, block, cap, matching: facts.matching, lead, rows, early: early ? { flagged: early.rows.length } : null, institution: "UCSF" }),
    reasons: [...SET_ASIDE_REASONS],
    canDecide: facts.canDecide,
  };
}
