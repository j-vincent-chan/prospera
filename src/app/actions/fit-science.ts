"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStrategist, refusesOwnProfile } from "@/lib/fit/review/guard";
import { grades } from "@/lib/fit/v3/review";

const input = z.object({
  investigator: z.uuid(),
  opportunity: z.uuid(),
  token: z.string().regex(/^[a-f0-9]{24}$/),
  version: z.coerce.number().int().nonnegative(),
  grade: z.enum(grades),
  reason: z.string().trim().min(12).max(1200),
  confirm: z.literal("on"),
});
export async function resolveScience(_previous: string, form: FormData) {
  const parsed = input.safeParse(Object.fromEntries(form));
  if (!parsed.success) return "Choose a rating, explain your decision and confirm the change.";
  const guard = await requireStrategist();
  if (!guard.ok) return guard.error;
  const { investigator, opportunity, token, grade, version, reason } = parsed.data;
  const { data, error } = await guard.session
    .from("fit_v3_jobs")
    .select("run,structured,challenge,science_reviews,investigators!inner(email)")
    .eq("investigator_id", investigator)
    .eq("opportunity_id", opportunity)
    .eq("token", token)
    .eq("active", true)
    .single();
  const stale = "This review has changed. Reload the page before deciding.";
  if (error || !data?.challenge || data.science_reviews.length !== version) return stale;
  const refusal = refusesOwnProfile(guard.actor, data.investigators as unknown as { email: string | null });
  if (refusal) return refusal;
  const opinions = [data.run, data.structured.run, data.challenge.run].map((x) => x.answer.grade);
  if (!opinions.includes(grade) || !opinions.some((g) => g === "Exploratory" || g === "Poor"))
    return "Choose one of the ratings under review.";
  const entry = { at: new Date().toISOString(), by: guard.actor.userId, grade, reason };
  const saved = await guard.admin
    .from("fit_v3_jobs")
    .update({ science_reviews: [...data.science_reviews, entry] })
    .eq("investigator_id", investigator)
    .eq("opportunity_id", opportunity)
    .eq("token", token)
    .eq("active", true)
    .eq("science_reviews", JSON.stringify(data.science_reviews))
    .select("token")
    .maybeSingle();
  if (saved.error) return "Could not confirm the decision. Reload the review.";
  if (!saved.data) return stale;
  for (const path of ["/team/fit-review/v3", "/team/fit-review/eligibility", "/review"]) revalidatePath(path);
  return "Scientific decision saved. Eligibility and Parent rules still apply.";
}
