/**
 * What a search is understood as: the Orbit handoff's search cases, ported
 * (plan, PR 2). "Today" is fixed at 2026-12-21, and the catalog and the
 * people are the invented ones in `lib/orbit/fixtures/`.
 *
 * One thing differs from the handoff, on purpose. Its amount labels say
 * "a year" ("At least $150,000 a year"). The live catalog holds an award
 * ceiling and does not say whether it is for a year or for the whole award,
 * so Orbit's label says "At least $150,000" and claims no period.
 *
 * The handoff's result counts belong to its own invented notices and are not
 * ported. `model.test.ts` pins the counts this repository's invented catalog
 * gives.
 */
export const SEARCH_CASES_TODAY = "2026-12-21";

export type SearchCase = {
  query: string;
  /** The chips, in the order they are shown. */
  filters: string[];
  topicWords: string[];
  corrected: Array<{ from: string; to: string }>;
  partial: boolean;
};

export const SEARCH_CASES: readonly SearchCase[] = [
  { query: "islet", filters: [], topicWords: ["islet"], corrected: [], partial: false },
  { query: "R01 due before March", filters: ["Due before March", "R01"], topicWords: [], corrected: [], partial: false },
  { query: "early-career over $150k", filters: ["At least $150,000", "Early-career"], topicWords: [], corrected: [], partial: false },
  { query: "for Theo", filters: ["In range for Theo Shah"], topicWords: [], corrected: [], partial: false },
  { query: "heart failure", filters: [], topicWords: ["heart", "failure"], corrected: [], partial: false },
  { query: "one per institution", filters: ["One per institution"], topicWords: [], corrected: [], partial: false },
  { query: "diabetis", filters: [], topicWords: ["diabetis"], corrected: [{ from: "diabetis", to: "diabetes" }], partial: false },
  { query: "maya chen R01", filters: ["R01", "In range for Maya Chen"], topicWords: [], corrected: [], partial: false },
  { query: "kids diabetes", filters: [], topicWords: ["kids", "diabetes"], corrected: [], partial: false },
  { query: "R01 or R21 heart due in april", filters: ["Due in April", "R01", "R21"], topicWords: ["heart"], corrected: [], partial: false },
  { query: "NIH foundations", filters: ["NIH", "Foundations and societies"], topicWords: [], corrected: [], partial: false },
  { query: "quantum zebra", filters: [], topicWords: ["quantum", "zebra"], corrected: [], partial: true },
  { query: "immune tolerance under $400k", filters: ["Up to $400,000"], topicWords: ["immune", "tolerance"], corrected: [], partial: true },
  { query: "cancer next 60 days", filters: ["Due by Feb 19"], topicWords: ["cancer"], corrected: [], partial: false },
  { query: "without a clinical trial", filters: ["No clinical trial"], topicWords: [], corrected: [], partial: false },
  { query: "alzheimer's", filters: [], topicWords: ["alzheimer's"], corrected: [], partial: false },
  { query: "may", filters: ["Due in May"], topicWords: [], corrected: [], partial: false },
  { query: "$", filters: [], topicWords: [], corrected: [], partial: false },
  { query: "c++ (", filters: [], topicWords: [], corrected: [], partial: false },
  { query: "letter of intent due by january", filters: ["Due by the end of January", "Letter first"], topicWords: [], corrected: [], partial: false },
  { query: "T cell memory", filters: [], topicWords: ["cell", "memory"], corrected: [], partial: false },
  { query: "zzzzqq", filters: [], topicWords: ["zzzzqq"], corrected: [], partial: false },
];
