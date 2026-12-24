/**
 * Three separate facts about a notice, which the catalog used to fold into
 * one word ("open" or "closed"):
 *
 *   1. Source status: what the sponsor's listing says. Simpler.Grants.gov is
 *      the authority, and the stored `status` column holds its word (posted,
 *      forecasted, closed, archived). "removed" is Prospera's own word for a
 *      record Simpler no longer publishes at all.
 *   2. Actionability: whether someone could apply now. Prospera works this
 *      out from deadlines, receipt cycles and what the sponsor's documents
 *      say (`funding_catalog.availability` and `window_reason`).
 *   3. Fit assessment: whether the notice has been read against people.
 *      That lives with the fit engine and is not decided here.
 *
 * None of them overrides another. A notice the sponsor lists as open stays
 * in the catalog and can be found, even when Prospera cannot say it is
 * actionable; the reason is shown beside it. The safeguards that keep
 * assessments and outreach away from notices that are not actionable read
 * `availability`, and are unchanged.
 *
 * Pure: a stored row in, words out.
 */

/** Simpler's status words for a notice it lists as current. */
export const SOURCE_ACTIVE_STATUSES = ["posted", "forecasted"] as const;

export type SourceStatus = "open" | "forecasted" | "closed" | "archived" | "removed";

export type StatusRow = { status: string | null; forecasted?: boolean | null };

/** Pure. The sponsor's official status, from the stored columns. A row with no status word is read as open, as the sync only ever stored current notices before statuses were reconciled. */
export function sourceStatusOf(row: StatusRow): SourceStatus {
  switch (row.status) {
    case "closed":
    case "archived":
    case "removed":
    case "forecasted":
      return row.status;
    default:
      return row.forecasted === true ? "forecasted" : "open";
  }
}

/** Pure. Whether the sponsor lists the notice as current: open or forecast. */
export function isSourceActive(row: StatusRow): boolean {
  const s = sourceStatusOf(row);
  return s === "open" || s === "forecasted";
}

/** Pure. Whether a stored status word means the sponsor no longer lists the notice as current. */
export function isInactiveStatusWord(status: string | null | undefined): boolean {
  return status === "closed" || status === "archived" || status === "removed";
}

/**
 * Whether someone could apply now, as Prospera reads it:
 *   - actionable: an application date is ahead, or the sponsor takes applications at any time;
 *   - forecast: not out yet;
 *   - verify: the sponsor lists it as open, and its dates need a person to check them;
 *   - not_actionable: nothing can be sent in now, for the reason given.
 */
export type Actionability = "actionable" | "forecast" | "verify" | "not_actionable";

export type Standing = {
  source: SourceStatus;
  actionability: Actionability;
  /** Why the notice is not actionable or needs checking, as a sentence without a full stop. Null when it is actionable or a forecast. */
  reason: string | null;
};

export type StandingRow = StatusRow & {
  /** `funding_catalog.availability`. Absent on a row that did not come from the catalog view. */
  availability?: "open" | "forecasted" | "review" | "closed" | null;
  window_reason?: string | null;
};

const SOURCE_REASON: Record<Exclude<SourceStatus, "open" | "forecasted">, string> = {
  closed: "Closed on Simpler.Grants.gov",
  archived: "Archived on Simpler.Grants.gov",
  removed: "No longer listed on Simpler.Grants.gov",
};

/** The short reasons the database gives, as the sentences people read. A reason not listed here was written by a person or a sponsor check and is shown as it is. */
const REASON_WORDS: Record<string, string> = {
  Closed: "Its application deadline has passed",
  Expired: "The notice has expired",
  "Closed by sponsor": "Closed by the sponsor",
  "No future application cycle": "Every application date listed has passed",
  "Missing application date": "No application date is on file",
  "Verify distant deadline": "The deadline listed is more than ten years away",
  "Conflicting dates": "The dates on file disagree with each other",
  "Sponsor is not accepting applications": "The sponsor says it is not accepting applications",
  "No longer listed by the sponsor": SOURCE_REASON.removed,
};

/** Pure. A stored reason as a sentence without a full stop. */
export function reasonWords(reason: string | null | undefined): string | null {
  const text = reason?.trim().replace(/\.$/, "");
  if (!text) return null;
  return REASON_WORDS[text] ?? text;
}

/** Pure. Where a notice stands on the first two facts. */
export function standingOf(row: StandingRow): Standing {
  const source = sourceStatusOf(row);
  if (source === "closed" || source === "archived" || source === "removed") return { source, actionability: "not_actionable", reason: SOURCE_REASON[source] };
  if (source === "forecasted") return { source, actionability: "forecast", reason: null };
  if (row.availability === "review") return { source, actionability: "verify", reason: reasonWords(row.window_reason) ?? "Its dates need checking" };
  if (row.availability === "closed") return { source, actionability: "not_actionable", reason: reasonWords(row.window_reason) ?? "No application date is ahead" };
  return { source, actionability: "actionable", reason: null };
}

/** A record that already carries its standing, or only the older single word (`bucket`). */
export type StandingRecord = { bucket: "open" | "forecasted" | "closed"; source?: SourceStatus; standing?: Actionability; reason?: string | null };

/**
 * Pure. Where a catalog record stands on its first two facts. A record built
 * without them (a fixture, an older cached page) is read from its bucket.
 */
export function noticeStanding(n: StandingRecord): Standing {
  if (n.source && n.standing) return { source: n.source, actionability: n.standing, reason: n.reason ?? null };
  if (n.bucket === "open") return { source: "open", actionability: "actionable", reason: null };
  if (n.bucket === "forecasted") return { source: "forecasted", actionability: "forecast", reason: null };
  return { source: "closed", actionability: "not_actionable", reason: null };
}

/** Pure. Whether the sponsor lists the notice as open, whatever Prospera makes of its dates. */
export const listedOpen = (n: StandingRecord): boolean => noticeStanding(n).source === "open";

/** The source status in the words the screens use. */
export const SOURCE_WORD: Record<SourceStatus, string> = { open: "Open", forecasted: "Forecast", closed: "Closed", archived: "Archived", removed: "Removed" };
