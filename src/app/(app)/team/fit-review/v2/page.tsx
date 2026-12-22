import Link from "next/link";
import { redirect } from "next/navigation";
import { checkClaudeConnection, interpretFitEvidence } from "@/app/actions/fit-v2-actions";
import { gateReviewPage } from "@/lib/fit/review/guard";
import { claudeSetup } from "@/lib/fit/v2/claude";
import { loadPair } from "@/lib/fit/v2/load";
import { start } from "@/lib/fit/v2/review";
import { FitPilot } from "@/components/fit/fit-pilot";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export default async function FitPilotPage({
  searchParams,
}: {
  searchParams: { investigator?: string; opportunity?: string };
}) {
  const client = createClient();
  const gate = await gateReviewPage(client);
  if (!gate.ok) redirect(gate.redirect);
  const setup = claudeSetup(gate.teamId);
  let pair;
  let error;
  if (searchParams.investigator && searchParams.opportunity) {
    try {
      pair = await loadPair(client, searchParams.investigator, searchParams.opportunity);
    } catch (e) {
      error = e instanceof Error ? e.message : "Unable to load pair.";
    }
  }
  return (
    <>
      <Link href="/team/fit-review" className="text-teal">
        ← Fit review
      </Link>
      {error && <p role="alert">{error}</p>}
      {pair?.limited && (
        <p>
          Evidence was limited to 100 publications, 50 grants and 50 trials. Check the sources before interpreting gaps.
        </p>
      )}
      <FitPilot
        key={pair?.evidence.case}
        initial={pair ? start(pair.evidence) : undefined}
        name={pair?.name}
        claudeSetup={setup}
        claudeAction={setup ? undefined : interpretFitEvidence}
        checkClaudeAction={setup ? undefined : checkClaudeConnection}
      />
    </>
  );
}
