/**
 * What an Opportunities request can ask for (spec §3). Pure, and small on
 * purpose: the browser imports this file, so it imports nothing else.
 */
export const OPP_VIEWS = ["matched", "unmatched", "all", "forecast", "watching"] as const;
export type OppView = (typeof OPP_VIEWS)[number];

export const VIEW_WORD: Record<OppView, string> = { matched: "Matched", unmatched: "Unmatched", all: "All", forecast: "Forecast", watching: "Watching" };

export const OPP_SORTS = ["attention", "date", "fit", "amount"] as const;
export type OppSort = (typeof OPP_SORTS)[number];

/** The catalog does not say whether an amount is for a year, so the last order is "Largest amount", not "Largest yearly amount". */
export const SORT_WORD: Record<OppSort, string> = { attention: "Needs attention first", date: "Soonest date", fit: "Best fit", amount: "Largest amount" };

export const PAGE_STEP = 25;
export const MAX_SHOWN = 500;

export type OppRequest = {
  q: string;
  view: OppView;
  sort: OppSort;
  /** How many rows to show. Starts at 25 and grows by 25. */
  shown: number;
  /** Closed and dismissed notices stay out unless this asks for them. */
  closed: boolean;
};

export const DEFAULT_REQUEST: OppRequest = { q: "", view: "matched", sort: "attention", shown: PAGE_STEP, closed: false };
