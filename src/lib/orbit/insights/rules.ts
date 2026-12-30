/**
 * The working assumptions behind Insights (Insights spec). Pure.
 *
 * These are judgments about when something is worth saying, not
 * measurements. They live in this one file, the way the usual run-up lives
 * in `runup.ts`, so a change of mind is one edit. Nothing here is stored,
 * and nothing here changes how a match is assessed.
 *
 * Rules another screen already owns are not repeated here: the usual run-up
 * is `runup.ts`, and which awards renew, and when, is
 * `people/profile-rules.ts` and `people/nih-dates.ts`.
 */

// ---------------------------------------------------------------------------
// Findings (spec section 2)
// ---------------------------------------------------------------------------

/** A finding's start day is "soon" within this many calendar days. Its figure is then amber, and the lead counts it. */
export const SOON_START_DAYS = 31;

/** The periods the Briefing offers, in months from today, and the one it opens on. */
export const PERIOD_MONTHS = [3, 6, 12] as const;
export const DEFAULT_PERIOD_MONTHS = 6;

/** An ask counts for this many days after it was sent. */
export const ASK_DAYS = 365;

/** A window longer than this many months writes its dates with the year. */
export const YEAR_SHOWN_MONTHS = 9;

// ---------------------------------------------------------------------------
// Unasked fits (3.2)
// ---------------------------------------------------------------------------

/** The finding shows at this many pairs or more. */
export const UNASKED_MIN = 3;

/** A community is named as the place they cluster when it holds at least this many. */
export const CLUSTER_MIN = 4;

/** A community whose people were first added less than this many weeks ago has a short record, and the finding says so. */
export const SHORT_RECORD_WEEKS = 30;

/** Above this many people, a community's reach is a line without dots. */
export const DOTS_MAX = 120;

/** Rows of evidence shown at first. */
export const ROWS_SHOWN = 8;

// ---------------------------------------------------------------------------
// Where the asking goes (3.3)
// ---------------------------------------------------------------------------

/** The people with the most asks who are looked at. */
export const LEAN_TOP = 9;

/** Of those, the ones asked at least this often are kept. */
export const LEAN_MIN_ASKS = 4;

/** The finding needs at least this many of them. */
export const LEAN_MIN_PEOPLE = 4;

/** It also needs at least this many asks on record in all. */
export const LEAN_MIN_TOTAL = 20;

/** And those people must hold at least this share of the asks. */
export const LEAN_MIN_SHARE = 0.2;

/** A share of the asks as words, never a percentage: the first line whose floor it reaches. */
export const SHARE_WORDS: ReadonlyArray<{ from: number; words: string }> = [
  // Not in the spec, which stops at "Nearly half": above a half those words would be untrue.
  { from: 0.505, words: "More than half" },
  { from: 0.45, words: "Nearly half" },
  { from: 0.36, words: "More than a third" },
  { from: 0.29, words: "A third" },
  { from: 0.22, words: "A quarter" },
  { from: LEAN_MIN_SHARE, words: "A fifth" },
];

/** How many people in range for the same notices and not asked are listed. */
export const ALSO_IN_RANGE_SHOWN = 5;

/** Without the first half, the finding still shows when at least this many people have no message on record. */
export const NO_MESSAGE_MIN = 10;

/** Names listed at first under "No message on record". */
export const NO_MESSAGE_SHOWN = 40;

// ---------------------------------------------------------------------------
// Continuity (3.5)
// ---------------------------------------------------------------------------

/** How many people already past the last date without a gap are listed at first. */
export const PAST_RENEWAL_SHOWN = 8;

// ---------------------------------------------------------------------------
// Teams (3.6, 3.7)
// ---------------------------------------------------------------------------

/** The families of NIH award type that are team awards, by first letter. */
export const TEAM_FAMILIES = ["P", "U"] as const;

/** A team award is a finding with at least this many people in range. */
export const TEAM_MIN = 3;

/** At most this many team findings, and at most this many about two people. */
export const TEAM_FINDINGS = 2;
export const PAIR_FINDINGS = 2;

/** The line of people draws at most this many. Everyone is listed under it. */
export const LINE_PEOPLE = 6;

/** How many shared subjects are named for two people. */
export const SHARED_SUBJECTS_NAMED = 3;

// ---------------------------------------------------------------------------
// Positioning (3.8). "Rising demand" is not built: it needs two full years of
// notices, and the catalog cannot compare two fairly before mid 2028.
// ---------------------------------------------------------------------------

/** A thin bench is at most this many people, and at least one. */
export const THIN_BENCH = 5;

/** It is a finding where at least this many notices are open. */
export const THIN_NOTICES = 5;

/** At most this many findings of each kind. The Field lists every field. */
export const THIN_FINDINGS = 2;
export const QUIET_FINDINGS = 2;

/** No field is called quiet while more than this share of the open notices has not been read for its subjects. */
export const QUIET_UNREAD_SHARE = 0.05;

/** A quiet strength has at least this many people, and at most this many open federal notices. */
export const QUIET_PEOPLE = 12;
export const QUIET_NOTICES = 1;

// ---------------------------------------------------------------------------
// Ahead (4)
// ---------------------------------------------------------------------------

/** How far ahead the page can look, in months, and where it opens. */
export const AHEAD_MONTHS = [3, 6, 12, 18] as const;
export const DEFAULT_AHEAD_MONTHS = 6;

/** The groups by start day, in calendar days from today. "Start this week" also holds a day that passed within `START_JUST_PASSED`. */
export const START_THIS_WEEK = 6;
export const START_JUST_PASSED = 7;
export const START_NEXT_MONTH = 34;
export const START_THREE_MONTHS = 93;

/** A start is amber with this many working days left, or fewer. */
export const START_AMBER_WORKING_DAYS = 15;

/** Marks on the strip are kept this far apart, as a share of its width. One that would touch another goes to the next lane. */
export const STRIP_GAP = 0.03;

/** The strip has at most this many lanes. Past that, a count stands for the rest. */
export const STRIP_LANES = 8;

/** The strip and the bars begin this share of the window before today, so a run-up that has already begun can be seen. */
export const AXIS_BEFORE = 0.12;

/** Rows a group shows at first. */
export const AHEAD_ROWS_SHOWN = 25;

/** A person is in a field with this many papers in it, published in this many years up to this one. */
export const FIELD_PAPERS = 3;
export const FIELD_YEARS = 10;

/** What it takes for a theme to belong to a field: its name counts twice, each of its subjects once. */
export const FIELD_VOTES = 2;

/** A shelf the subject tree names is put to the owner, to keep, rename or merge, once this many people are on it. */
export const SHELF_PEOPLE = 3;

// ---------------------------------------------------------------------------
// The Field (5)
// ---------------------------------------------------------------------------

/** Two fields are a bridge where at least this many pairs, one person from each, share subjects and no paper... */
export const BRIDGE_PAIRS = 5;

/** ...and pairs with a paper together are at most this share of those. */
export const BRIDGE_PAPER_SHARE = 0.2;

/** ...and each field has at least this many people. With fewer, one person's record makes the bridge. */
export const BRIDGE_PEOPLE = 3;

/** Pairs named under each bridge. */
export const BRIDGE_PAIRS_SHOWN = 5;

/** A notice this many days off, or with no date, stands on the outer edge of a picture. */
export const PICTURE_DAYS = 365;

/** Notices listed at first under a field. */
export const FIELD_ROWS_SHOWN = 25;
