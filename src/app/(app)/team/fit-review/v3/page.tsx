import Link from "next/link";
import { redirect } from "next/navigation";
import { assessFitV3 } from "@/app/actions/fit-v3-actions";
import { FitV3 } from "@/components/fit/fit-v3";
import { claudeSetup } from "@/lib/fit/anthropic";
import { gateReviewPage } from "@/lib/fit/review/guard";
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
  let pair, error, saved;
  if (searchParams.investigator && searchParams.opportunity) {
    try {
      pair = await loadPair(client, searchParams.investigator, searchParams.opportunity);
      const { data } = await client
        .from("fit_v3_jobs")
        .select("run")
        .eq("active", true)
        .eq("investigator_id", searchParams.investigator)
        .eq("opportunity_id", searchParams.opportunity)
        .maybeSingle();
      if (data?.run) saved = await openReview({ ...start(pair.evidence), runs: [data.run] });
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
      {error && <p role="alert">{error}</p>}
      <FitV3
        key={pair?.evidence.case}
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
