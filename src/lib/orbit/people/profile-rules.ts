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
