import { accept, type Dossier, type Findings, type Stage } from "./evidence";
import { append, latest, revisionLimit, type Review } from "./review";

// Shared by the browser and CLI. Only the server and CLI import the actual client.
export type ClaudeInput = {
  dossier: Dossier;
  stage: Stage;
  profiles?: Pick<Findings, "capabilities" | "requirements">;
};
export type ClaudeAction = (
  input: ClaudeInput,
) => Promise<{ ok: true; raw: string; model: string; effort: string } | { ok: false; error: string }>;

export const claudeNote = (stage: Stage, model: string, effort: string) => `${stage} · ${model} · ${effort} effort`;

export async function reviewStage(review: Review, stage: Stage, action: ClaudeAction): Promise<Review> {
  if (review.history.length >= revisionLimit) throw Error("Revision limit reached. Export this review.");
  const draft = latest(review);
  const input: ClaudeInput = { dossier: review.dossier, stage };
  if (stage === "alignment") {
    const { capabilities, requirements } = draft;
    if (!capabilities || !requirements) throw Error("Complete both evidence profiles first.");
    input.profiles = { capabilities, requirements };
  }
  const result = await action(input).catch(() => {
    throw Error("Lost the connection to Prospera. Check the latest completed stage before retrying.");
  });
  if (!result.ok) throw Error(result.error);
  // Bind the reply to this working copy as well as the server's validated input.
  const findings = await accept(review.dossier, draft, stage, result.raw);
  return append(review, findings, "Claude API", claudeNote(stage, result.model, result.effort));
}
