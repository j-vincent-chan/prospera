import type { Candidate } from "./candidates";
import { openReview, requestFor, runSchema, start, type Run } from "./review";
import { instructions } from "./prompt";

export type Stage = "structured" | "challenge";
export function nextRequest(p: Candidate, structured?: Run) {
  return requestFor(
    { ...start(p.evidence), runs: structured ? [runSchema.parse(structured)] : [] },
    structured ? "challenge" : "structured",
  );
}
export async function verifiedStage(p: Candidate, run: Run, structured?: Run, browser = false) {
  const mode = structured ? "challenge" : "structured";
  if (
    run.mode !== mode ||
    run.instructions !== instructions(mode) ||
    (run.mode === "challenge" && run.focus !== "Overall judgment")
  )
    throw Error("Unexpected review stage");
  const runs = structured ? [structured, run] : [run];
  if (
    browser &&
    runs.some((r) => r.inputTokens !== null || r.outputTokens !== null || !r.model.startsWith("Claude "))
  )
    throw Error("Browser assessment required");
  const parsed = await openReview({ ...start(p.evidence), runs });
  const answer = parsed.runs.at(-1)!.answer;
  if (!("evidence" in answer)) throw Error("Missing review findings");
  const ids = new Set([...answer.record_ids, ...answer.evidence.flatMap((e) => e.record_ids)]);
  return {
    run: parsed.runs.at(-1)!,
    citations: Object.fromEntries([...ids].map((id) => [id, p.evidence.records[id]])),
  };
}
