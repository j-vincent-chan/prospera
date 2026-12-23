import Link from "next/link";
import { redirect } from "next/navigation";
import { assessFitV3 } from "@/app/actions/fit-v3-actions";
import { ReviewSummary } from "@/components/fit/review-summary";
import { ScienceDecision } from "@/components/fit/science-decision";
import { FitV3 } from "@/components/fit/fit-v3";
import { claudeSetup } from "@/lib/fit/anthropic";
import { EligibilityEvidence } from "@/components/fit/eligibility-evidence";
import { EligibilityDecision } from "@/components/fit/eligibility-decision";
import { directEvidence } from "@/lib/fit/v3/display";
import { canDecideAtRole, gateReviewPage } from "@/lib/fit/review/guard";
import { loadPair } from "@/lib/fit/v2/load";
import { availability } from "@/lib/fit/v3/availability";
import { production, readBudget } from "@/lib/fit/v3/budget";
import { openReview, start } from "@/lib/fit/v3/review";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export default async function FitV3Page({
  searchParams,
}: {
  searchParams: { investigator?: string; opportunity?: string };
}) {
  const client = createClient();
  const gate = await gateReviewPage(client);
  if (!gate.ok) redirect(gate.redirect);
  const browser = !production() || !(await readBudget())?.ready;
  const setup = browser ? undefined : claudeSetup(gate.teamId);
  let pair, error, saved, assessment;
  if (searchParams.investigator && searchParams.opportunity) {
    try {
      pair = await loadPair(client, searchParams.investigator, searchParams.opportunity);
      const { data } = await client
        .from("fit_v3_jobs")
        .select("run,structured,challenge")
        .eq("active", true)
        .eq("investigator_id", searchParams.investigator)
        .eq("opportunity_id", searchParams.opportunity)
        .maybeSingle();
      if (data?.run) {
        saved = await openReview({
          ...start(pair.evidence),
          runs: [data.run, data.structured?.run, data.challenge?.run].filter(Boolean),
        });
        const result = await client
          .from("fit_v3_results")
          .select("token,components,review_version")
          .eq("investigator_id", searchParams.investigator)
          .eq("opportunity_id", searchParams.opportunity)
          .eq("token", data.run.token)
          .maybeSingle();
        if (result.error) throw Error("Eligibility information unavailable.");
        const value = result.data && directEvidence(result.data);
        if (value) assessment = { value, token: data.run.token, version: result.data!.review_version };
      }
    } catch (e) {
      error = e instanceof Error ? e.message : "Unable to load pair.";
    }
  }
  return (
    <>
      <Link className="text-teal" href="/team/fit-review">
        ← Fit review
      </Link>
      {pair && (
        <Link className="ml-4 text-teal" href={{ pathname: "/team/fit-review/v2", query: searchParams }}>
          Open pair in Fit-v2
        </Link>
      )}
      <Link className="ml-4 text-teal" href="/team/fit-review/eligibility">
        Parent announcements &amp; eligibility
      </Link>
      {assessment && pair && (
        <>
          <h2 className="mt-5 font-semibold">
            {pair.name} · {pair.evidence.notice} · {assessment.value.answer.grade} scientific fit
          </h2>
          <ReviewSummary value={assessment.value} />
          {canDecideAtRole(gate.role) && (
            <ScienceDecision
              investigator={searchParams.investigator!}
              opportunity={searchParams.opportunity!}
              token={assessment.token}
              reviews={assessment.value.reviews}
            />
          )}
          <EligibilityEvidence value={assessment.value} />
          {canDecideAtRole(gate.role) && (
            <EligibilityDecision
              investigator={searchParams.investigator!}
              opportunity={searchParams.opportunity!}
              token={assessment.token}
              version={assessment.version}
              career={/\(Parent\s+K\d\d\b/i.test(pair.evidence.title)}
            />
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <FitV3
        key={pair?.evidence.case}
        preferred={assessment?.value.reviews?.selected}
        initial={saved ?? (pair ? start(pair.evidence) : undefined)}
        name={pair?.name}
        limited={pair?.limited}
        availability={pair ? availability(pair.availability, new Date()) : undefined}
        setup={setup}
        browser={browser}
        action={browser || setup ? undefined : assessFitV3}
      />
    </>
  );
}
