"use server";

import { claudeSetup } from "@/lib/fit/anthropic";
import { gateReviewPage } from "@/lib/fit/review/guard";
import { assess } from "@/lib/fit/v3/claude";
import type { Request } from "@/lib/fit/v3/review";
import { createClient } from "@/lib/supabase/server";

export async function assessFitV3(input: Request) {
  const gate = await gateReviewPage(createClient());
  if (!gate.ok) return { ok: false as const, error: "Sign in to a Prospera team to use Claude." };
  if (process.env.VERCEL !== "1")
    return { ok: false as const, error: "Local Fit-v3 uses Claude in the browser." };
  const error = claudeSetup(gate.teamId);
  if (error) return { ok: false as const, error };
  return assess(input);
}
