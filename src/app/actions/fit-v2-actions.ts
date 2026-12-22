"use server";

import { gateReviewPage } from "@/lib/fit/review/guard";
import { callClaude, checkClaudeModel, claudeSetup } from "@/lib/fit/v2/claude";
import type { ClaudeInput } from "@/lib/fit/v2/claude-review";
import { createClient } from "@/lib/supabase/server";

async function checkAccess() {
  const gate = await gateReviewPage(createClient());
  if (!gate.ok) return { ok: false as const, error: "Sign in to a Prospera team to use Claude." };
  const setup = claudeSetup(gate.teamId);
  if (setup) return { ok: false as const, error: setup };
}

export async function checkClaudeConnection() {
  return (await checkAccess()) ?? checkClaudeModel();
}

export async function interpretFitEvidence(input: ClaudeInput) {
  return (await checkAccess()) ?? callClaude(input);
}
