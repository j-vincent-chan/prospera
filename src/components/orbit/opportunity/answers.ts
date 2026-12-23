/** The four answers the classic screens record for a match, and what each reads as in Orbit. */
export type AnswerKind = "replied_interested" | "replied_maybe" | "replied_not_now" | "declined";

export const ANSWER_WORD: Record<AnswerKind, string> = { replied_interested: "Interested", replied_maybe: "A question, or maybe", replied_not_now: "Not now", declined: "Not for them" };
