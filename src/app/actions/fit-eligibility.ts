"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStrategist, refusesOwnProfile } from "@/lib/fit/review/guard";
import { statuses } from "@/lib/fit/v3/eligibility";

const decision = z.object({
  investigator: z.uuid(),
  opportunity: z.uuid(),
  token: z.string().regex(/^[a-f0-9]{24}$/),
  version: z.coerce.number().int().nonnegative(),
  status: z.enum(statuses),
  reason: z.string().trim().min(12).max(1200),
  career_timing: z.string().trim().max(600).default(""),
  confirm: z.literal("on"),
});
export async function decideEligibility(_previous: string, form: FormData) {
  const input = decision.safeParse(Object.fromEntries(form));
  if (!input.success) return "Choose a status, give the source for your decision and confirm the change.";
  const guard = await requireStrategist();
  if (!guard.ok) return guard.error;
  const { investigator, opportunity, token, version, status, reason, career_timing } = input.data;
  const { data, error } = await guard.session
    .from("fit_v3_jobs")
    .select("eligibility_reviews,investigators!inner(email),funding_opportunities!inner(title)")
    .eq("investigator_id", investigator)
    .eq("opportunity_id", opportunity)
    .eq("token", token)
    .eq("active", true)
    .single();
  if (error || !data) return "This assessment is unavailable. Refresh the page.";
  const row = data as unknown as {
    eligibility_reviews: unknown[];
    investigators: { email: string | null };
    funding_opportunities: { title: string };
  };
  const refusal = refusesOwnProfile(guard.actor, row.investigators);
  if (refusal) return refusal;
  if (
    career_timing &&
    (status !== "Confirmed" ||
      career_timing.length < 12 ||
      !/\(Parent\s+K\d\d\b/i.test(row.funding_opportunities.title))
  )
    return "A career exception requires confirmed Parent K eligibility and evidence of current timing.";
  const stale = "The assessment changed. Reload the page before deciding.";
  if (row.eligibility_reviews.length !== version) return stale;
  const entry = { at: new Date().toISOString(), by: guard.actor.userId, status, reason, career_timing };
  const result = await guard.admin
    .from("fit_v3_jobs")
    .update({ eligibility_reviews: [...row.eligibility_reviews, entry] })
    .eq("investigator_id", investigator)
    .eq("opportunity_id", opportunity)
    .eq("token", token)
    .eq("active", true)
    .eq("eligibility_reviews", JSON.stringify(row.eligibility_reviews))
    .select("token")
    .maybeSingle();
  if (result.error) return "Unable to record this decision. No change was confirmed.";
  if (!result.data) return stale;
  revalidatePath("/team/fit-review/v3");
  revalidatePath("/team/fit-review/eligibility");
  revalidatePath("/review");
  return "Decision recorded. The scientific rating is unchanged.";
}
