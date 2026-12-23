/**
 * Where a match stands, in Orbit's words (live map, "Where a match stands").
 * Pure: records in, a state out. No Supabase, no clock.
 *
 * The match is one investigator on one notice, for one team. Orbit stores no
 * state of its own. It reads the three records Discover and Outreach already
 * keep, so a decision made in one interface shows in the other:
 *
 *   - the assessment's tier, as the existing loaders return it;
 *   - the team's decision (`fit_match_decisions`);
 *   - the recipient row (`outreach_recipients`), with its pursuit stage.
 *
 * Precedence when several apply: pursuit stage, then recipient status, then
 * decision, then result. That is the Outreach board's own order
 * (`matchView` in `lib/outreach/matches.ts`), extended downward to the
 * matches that have no recipient yet. A removed recipient does not count.
 *
 * Two rules are not Orbit's and are reused as they stand:
 *
 *   - a snooze whose day has come is over (`effectiveDecision`), so the match
 *     is undecided again;
 *   - possible leads stay out unless the person turned them on
 *     (`profiles.review_exploratory`, R32). The caller passes that switch.
 *
 * A pair with no row in any of the three has no state. No row does not mean
 * a poor fit: Fit-v3 assesses about ten candidates for each notice, and
 * everyone else has simply not been assessed.
 */
import type { PursuitStage } from "@/lib/outreach/matches";
import type { Outcome, RecipientStatus } from "@/lib/outreach/types";
import { effectiveDecision, type MatchDecision } from "@/lib/review/decisions";

export const ORBIT_STATES = [
  "new",
  "shortlisted",
  "snoozed",
  "set_aside",
  "asked",
  "question",
  "interested",
  "not_now",
  "not_for_me",
  "address_failed",
  "developing",
  "submitted",
  "outcome",
  "parked",
  "closed",
] as const;

export type OrbitState = (typeof ORBIT_STATES)[number];

/** The word a state shows on screen. */
export const STATE_WORD: Record<OrbitState, string> = {
  new: "New",
  shortlisted: "Shortlisted",
  snoozed: "Snoozed",
  set_aside: "Set aside",
  asked: "Asked",
  question: "Question",
  interested: "Interested",
  not_now: "Not now",
  not_for_me: "Not for me",
  address_failed: "Address failed",
  developing: "Developing",
  submitted: "Submitted",
  outcome: "Outcome",
  parked: "Parked",
  closed: "Closed",
};

/** States in which a notice is still open for a person: in range, and not set aside, snoozed or finished with. Today and People count the same ones. */
export const OPEN_STATES: ReadonlySet<OrbitState> = new Set<OrbitState>(["new", "shortlisted", "asked", "question", "interested", "not_now", "address_failed", "developing", "submitted"]);

/** The stored tiers a current assessment can carry. Anything else, or no assessment, is null. */
export type StoredTier = "strong" | "moderate" | "exploratory" | "poor";

const STORED_TIERS: readonly StoredTier[] = ["strong", "moderate", "exploratory", "poor"];

/** Pure. A tier string from a result row, lower-cased; null for no assessment or a value outside the list. */
export function storedTier(v: unknown): StoredTier | null {
  if (typeof v !== "string") return null;
  const t = v.trim().toLowerCase();
  return (STORED_TIERS as readonly string[]).includes(t) ? (t as StoredTier) : null;
}

/** The recipient row's columns the state turns on (`outreach_recipients`). */
export type RecipientRecord = {
  status: RecipientStatus;
  removedAt: string | null;
  pursuitStage: PursuitStage | null;
  pursuitOutcome?: Outcome | null;
  pursuitNote?: string | null;
};

/** The decision's fields the state turns on (`fit_match_decisions`, as `fromDecisionRow` returns it). */
export type DecisionRecord = Pick<MatchDecision, "status" | "reason" | "resurfaceOn">;

export type MatchRecords = {
  /** The current assessment's tier as the existing loaders return it; null when the pair has none. */
  tier: StoredTier | null;
  decision: DecisionRecord | null;
  recipient: RecipientRecord | null;
};

/** Which record placed the match in its state. An action that changes or undoes a state writes to this record. */
export type StateSource = "pursuit" | "recipient" | "decision" | "result";

export type MatchState = {
  state: OrbitState;
  source: StateSource;
  /** Outcome: what was recorded (funded, not funded…), when anything was. */
  outcome: Outcome | null;
  /** Parked, Closed, Outcome: the note that went with it. */
  note: string | null;
  /** Set aside: the reason id from `lib/review/reasons.ts`. */
  reason: string | null;
  /** Snoozed: the day the match comes back; null for a snooze that does not end by itself. */
  resurfaceOn: string | null;
};

export type StateOptions = {
  /** ISO day. A snooze is over on and after its `resurfaceOn`. */
  today: string;
  /** The viewer's own switch for possible leads (R32). Off: an undecided Exploratory result has no state. */
  includeLeads: boolean;
};

const PURSUIT_STATE: Record<PursuitStage, OrbitState> = {
  pursuing: "developing",
  submitted: "submitted",
  outcome: "outcome",
  parked: "parked",
  closed: "closed",
};

const RECIPIENT_STATE: Record<RecipientStatus, OrbitState> = {
  selected: "shortlisted",
  contacted: "asked",
  replied_maybe: "question",
  replied_interested: "interested",
  replied_not_now: "not_now",
  declined: "not_for_me",
  bounced: "address_failed",
};

const DECISION_STATE: Record<DecisionRecord["status"], OrbitState> = {
  confirmed: "shortlisted",
  watch: "snoozed",
  rejected: "set_aside",
};

const none = { outcome: null, note: null, reason: null, resurfaceOn: null } as const;

/** Pure. The recipient row that counts: null for none, and for one that was removed. */
export function liveRecipient(r: RecipientRecord | null | undefined): RecipientRecord | null {
  return r && !r.removedAt ? r : null;
}

/** Pure. Where the match stands, or null when nothing places it: no assessment in range, no decision in force, no live recipient. */
export function matchState(records: MatchRecords, opts: StateOptions): MatchState | null {
  const recipient = liveRecipient(records.recipient);

  if (recipient?.pursuitStage) {
    const state = PURSUIT_STATE[recipient.pursuitStage];
    return { ...none, state, source: "pursuit", outcome: state === "outcome" ? (recipient.pursuitOutcome ?? null) : null, note: recipient.pursuitNote?.trim() || null };
  }

  if (recipient) return { ...none, state: RECIPIENT_STATE[recipient.status], source: "recipient" };

  // `effectiveDecision` reads only the status and the day, so the three fields are all it needs.
  const decision = effectiveDecision(records.decision as MatchDecision | null, opts.today);
  if (decision) {
    const state = DECISION_STATE[decision.status];
    return { ...none, state, source: "decision", reason: state === "set_aside" ? (decision.reason ?? null) : null, resurfaceOn: state === "snoozed" ? (decision.resurfaceOn ?? null) : null };
  }

  if (records.tier === "strong" || records.tier === "moderate") return { ...none, state: "new", source: "result" };
  if (records.tier === "exploratory" && opts.includeLeads) return { ...none, state: "new", source: "result" };
  return null;
}

/** Pure. The state alone, for callers that need only the word or a count. */
export function orbitState(records: MatchRecords, opts: StateOptions): OrbitState | null {
  return matchState(records, opts)?.state ?? null;
}
