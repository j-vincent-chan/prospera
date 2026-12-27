/**
 * A reading on its way in and out of storage (`fit_v3_readings`).
 *
 * `reader.ts` is the pure part: the instructions, the shape and the checks.
 * This file ties a reading to the answer it was written from, lays out the
 * request for a browser chat the way `browser.ts` lays out a grading request,
 * takes the chat's reply back, and decides whether a stored reading may be
 * shown.
 *
 * Nothing here calls a model. A reading is collected through browser chats
 * (`scripts/fit-v3-readings.ts`), so it costs nothing against the matching
 * budget in `budget.ts`. A paid route would need its own entry there.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { reading, readingInput, readingInstructions, readingProtocol, readingSchema, verifyReading, type Reading, type StoredAnswer } from "./reader";

/** Keys in a fixed order, so the same answer gives the same text whichever way it was read. */
const ordered = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(ordered)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.keys(v as object)
            .sort()
            .map((k) => [k, ordered((v as Record<string, unknown>)[k])]),
        )
      : v;

/**
 * Which answer a reading belongs to: 24 hex characters from the answer's own
 * text and the records it cites. A new grade, a second review or a person's
 * ruling changes the answer the panel holds, so the key changes with it and a
 * reading written from the old answer is no longer shown.
 */
export function readingKey(answer: StoredAnswer, citations: Record<string, string>): string {
  return createHash("sha256")
    .update(JSON.stringify(ordered({ answer, citations })))
    .digest("hex")
    .slice(0, 24);
}

/** The request for one browser chat: the instructions, the shape, then the answer and its cited records. No name and no notice text. */
export function readingPrompt(answer: StoredAnswer, citations: Record<string, string>, noticeTitle: string) {
  const of = readingKey(answer, citations);
  const prompt = [
    readingInstructions,
    "Use no external sources or tools. Return one JSON object satisfying the schema. No Markdown.",
    "Response schema",
    JSON.stringify(readingSchema()),
    "Assessment",
    JSON.stringify(readingInput(of, answer, citations, noticeTitle)),
  ].join("\n");
  return { of, prompt };
}

/** Throws unless the chat's reply is the reading of this answer and passes every check. */
export function acceptReading(answer: StoredAnswer, citations: Record<string, string>, raw: string): Reading {
  const body = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = JSON.parse(body.replace(/[“”]/g, '"'));
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw Error("The reply is not one JSON object.");
  const { request, ...rest } = parsed as Record<string, unknown>;
  if (request !== readingKey(answer, citations)) throw Error("Check which prompt Claude answered.");
  return verifyReading(answer, citations, rest);
}

/** One row of `fit_v3_readings`. */
export const storedReading = z.object({
  investigator_id: z.string(),
  opportunity_id: z.string(),
  of: z.string().regex(/^[0-9a-f]{24}$/),
  protocol: z.string().min(1),
  model: z.string().min(1),
  at: z.string(),
  text: reading,
});
export type StoredReading = z.infer<typeof storedReading>;

export function readingRow(pair: { investigator_id: string; opportunity_id: string }, answer: StoredAnswer, citations: Record<string, string>, text: Reading, model: string, at = new Date().toISOString()): StoredReading {
  return { investigator_id: pair.investigator_id, opportunity_id: pair.opportunity_id, of: readingKey(answer, citations), protocol: readingProtocol, model, at, text };
}

/**
 * Pure. The stored reading, if it may be shown for the answer the panel holds:
 * it was written from exactly this answer, the grade on show is that answer's
 * own (a person's ruling can differ), and it still passes every check as the
 * checks stand today. Anything else gives null, and the panel shows the
 * assessment as it did before readings existed.
 */
export function currentReading(row: unknown, v: { answer?: unknown; citations?: Record<string, string> } | null | undefined, tier: string | null | undefined): Reading | null {
  const answer = v?.answer as StoredAnswer | undefined;
  if (!row || !answer || typeof answer.grade !== "string" || !Array.isArray(answer.record_ids)) return null;
  const citations = v?.citations ?? {};
  const got = z.object({ of: z.string(), text: z.unknown() }).safeParse(row);
  if (!got.success || got.data.of !== readingKey(answer, citations)) return null;
  if (!tier || answer.grade.toLowerCase() !== tier.toLowerCase()) return null;
  try {
    return verifyReading(answer, citations, got.data.text);
  } catch {
    return null;
  }
}
