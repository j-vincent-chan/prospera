import type { PersonRow } from "@/lib/orbit/opportunity/model";

/** Why the evidence panel offers nothing but reading: one line for deciding, one for writing. */
export type ReadOnlyWords = { undecidable: string; notWritable: string };

/** A general NIH notice's own page recommends nobody, so its evidence can be read and nothing more. */
export const GENERAL_READ_ONLY: ReadOnlyWords = {
  undecidable: "Nothing is decided on a general NIH notice.",
  notWritable: "Prospera recommends nobody for a general NIH notice, so there is nobody to write to from here.",
};

/** While the campus process holds a notice, its matches can be read and nothing more. `hold` is the page's own reason. */
export const heldReadOnly = (hold: string): ReadOnlyWords => ({ undecidable: "You can read the evidence, and nothing more for now.", notWritable: `Outreach on hold. ${hold}` });

/**
 * Pure. A person's row with the decisions and the message taken out of its
 * evidence, and the reason said in their place. What the assessment says,
 * the records and the conversation are left as they are, and so is
 * recording an answer the person has already given. A contact made outside
 * Prospera is outreach too, so it cannot be recorded, or taken back, here.
 */
export function readOnlyRow(row: PersonRow, words: ReadOnlyWords): PersonRow {
  return { ...row, next: null, select: false, evidence: { ...row.evidence, decide: { shortlist: false, snooze: false, setAside: false, back: null }, undecidable: words.undecidable, write: null, notWritable: words.notWritable, recordOutside: false, undoOutside: false } };
}
