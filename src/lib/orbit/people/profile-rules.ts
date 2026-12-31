/**
 * The working assumptions behind the redesigned profile (profile spec,
 * sections 3 and 4). Pure.
 *
 * These are judgments about when something is worth saying, not
 * measurements. They live in this one file, the way the usual run-up lives
 * in `runup.ts`, so a change of mind is one edit. Nothing here is stored,
 * and nothing here changes how a match is assessed.
 */

/**
 * A person's own grants are "ending" when the last of them ends within this
 * many whole months. The same point the funding runway turns critical at
 * (`fundingRunway`), and a test holds the two together.
 */
export const RENEWAL_WINDOW_MONTHS = 18;

/**
 * The award types whose renewal follows NIH's R01 cycle (`nih-dates.ts`).
 * Any other type follows another cycle, so no renewal date is given for it.
 */
export const RENEWABLE_TYPES: ReadonlySet<string> = new Set(["R01", "U01"]);

/** A close fit is "coming up" when its date is this many working days away or fewer, and the usual run-up still fits. */
export const CLOSE_FIT_WORKING_DAYS = 60;

/** How many sentences of the stored research brief stand under the name. */
export const BRIEF_SENTENCES = 2;

/** How many end months the "own grants end" fact names before it says "and later". */
export const FACT_MONTHS = 2;

/** An own grant that ends within this many days is set in gold, as on the funding runway's chart. */
export const SOON_DAYS = 365;

/** How many stored readings are checked for one person's page. Each check reads one stored answer. */
export const MOST_READINGS = 8;

/** How many notices each group under "What to raise" shows before "Show the other" (decision 5). */
export const RAISE_GROUP_SHOWN = 3;

/** How many other people in range a notice's opened row names. */
export const RAISE_HELPERS = 2;

/** How many of the notice's own exclusions an opened row quotes. */
export const RAISE_INSISTS = 3;

/** How many notices left out of the list are named under "How the list was made". The count above them is of all of them. */
export const LEFT_OUT_LISTED = 60;

/** How many papers "Read these first" holds on the Research section. */
export const READ_FIRST_MOST = 12;

/** How many notices a paper's "Supports" line names before it says "and {n} more". */
export const SUPPORTS_SHOWN = 3;

/** How long a notice's own title may run on a "Supports" line before it is cut at a word. */
export const SUPPORT_TITLE_CHARS = 48;

/** How many papers a theme's chapter shows before anything more is asked for. */
export const CHAPTER_PAPERS = 6;

/** Two themes are related when at least this many papers of one carry a subject of the other. */
export const RELATED_MIN_PAPERS = 3;

/** How many related themes a chapter names. */
export const RELATED_SHOWN = 2;

/** How many shared subjects are named for a related theme. */
export const RELATED_NAMED = 2;

// ---------------------------------------------------------------------------
// Overview: the career line and where the work is heading (profile spec, section 9)
// ---------------------------------------------------------------------------

/** A year with more papers than this has its dashes shrunk, so the tallest year still fits the lane. */
export const CAREER_DASHES_A_YEAR = 25;

/** How many rows of bars a lane of the career line shows before "and {n} more". */
export const CAREER_LANE_ROWS = 3;

/** With fewer dated records than this, the career line is a list and not a drawing. */
export const CAREER_MIN_RECORDS = 5;

/** How many notices "Read the record against" offers, beside "Everything". */
export const CAREER_NOTICES = 7;

/** "Recent" is this many full calendar years before today's, and today's year so far. */
export const HEADING_RECENT_YEARS = 5;

/** "Where the work is heading" is left out below this many dated papers. */
export const HEADING_MIN_PAPERS = 20;

/** It is also left out where either period, recent or earlier, holds fewer dated papers than this: there is nothing to compare. */
export const HEADING_PERIOD_PAPERS = 5;

/** A theme is "Growing" only with at least this many recent papers, and "Quieter" only with at least this many earlier ones. */
export const HEADING_THEME_PAPERS = 5;

/** How many points a theme's share of the papers must move by to be called growing or quieter. */
export const HEADING_SHARE_POINTS = 10;

/** How many themes "Where the work is heading" shows: the ones that moved most. */
export const HEADING_THEMES = 3;

// ---------------------------------------------------------------------------
// Connections: also in range (spec section 11)
// ---------------------------------------------------------------------------

/** At most this many people are listed as also in range for what might be raised. */
export const ALSO_PEOPLE = 6;
/** The list is read from at most this many of the person's listed notices, the ones "What to raise" shows first. Each is read the way its own page reads it, so the number is kept small. */
export const ALSO_NOTICES = 7;
/** A person in the list names at most this many notices; the rest are counted. */
export const ALSO_NOTICES_NAMED = 2;

