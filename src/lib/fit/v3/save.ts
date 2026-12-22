import type { SupabaseClient } from "@supabase/supabase-js";
import { openReview, start, type Run } from "./review";
import type { Candidate } from "./candidates";
export function jobRef({ investigator_id, opportunity_id, token }: Candidate) {
  return { investigator_id, opportunity_id, token };
}
export async function verifiedRow(pair: Candidate, run: Run, browser: boolean) {
  if (
    run.mode !== "direct" ||
    run.token !== pair.token ||
    (run.answer.eligibility === "excluded" && run.answer.grade !== "Poor")
  )
    throw Error("Inconsistent assessment");
  if (browser && (run.inputTokens !== null || run.outputTokens !== null))
    throw Error("Browser results required");
  await openReview({ ...start(pair.evidence), runs: [run] });
  const citations = Object.fromEntries(run.answer.record_ids.map((id) => [id, pair.evidence.records[id]]));
  return { ...jobRef(pair), run, citations };
}
export async function save(
  db: SupabaseClient,
  results: Awaited<ReturnType<typeof verifiedRow>>[],
  browser_only: boolean,
) {
  const { data, error } = await db.rpc("fit_v3_save", { results, browser_only });
  if (error) throw Error(error.message);
  return Number(data);
}
