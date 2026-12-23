"use server";

import { claudeSetup } from "@/lib/fit/anthropic";
import { gateReviewPage } from "@/lib/fit/review/guard";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";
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
  const db = createServiceRoleClient();
  const number = input?.dossier?.notice;
  if (!db || typeof number !== "string") return { ok: false as const, error: "Cannot verify opportunity." };
  const check = await db
    .from("fit_v3_inventory")
    .select("id")
    .eq("opportunity_number", number.trim())
    .eq("browser_only", true)
    .limit(1);
  if (check.error || check.data.length)
    return {
      ok: false as const,
      error: "Use the browser review for this opportunity until the coverage check is complete.",
    };
  return assess(input);
}
