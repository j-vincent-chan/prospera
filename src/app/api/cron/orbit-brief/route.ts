import { NextResponse } from "next/server";
import { authorizeCronRequest } from "@/lib/cron/authorize-cron-request";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { sendBriefs, type BriefRunResult } from "@/lib/orbit/brief/run";
import { teamsWithBriefOn } from "@/lib/orbit/brief/store";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

export const maxDuration = 300;

/**
 * The brief's scheduled run (plan PR 9), once a week.
 *
 * It looks only at teams with Orbit on and `teams.orbit_brief = 'on'`. That
 * switch is off for every team until someone sets it by hand, so on a
 * database where nobody has, this route reads the list of teams, finds none
 * and stops.
 *
 * For such a team it sends to investigators whose first brief a person
 * approved, who are due, may be contacted and have not said never.
 *
 * `?dry=1` counts who would be sent to and sends nothing: no link is made,
 * no email goes, nothing is written but the run's log line.
 */
async function handle(req: Request) {
  const denied = authorizeCronRequest(req);
  if (denied) return denied;
  const admin = createServiceRoleClient();
  if (!admin) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not configured" }, { status: 503 });
  const dryRun = new URL(req.url).searchParams.get("dry") === "1";
  try {
    const teams = await teamsWithBriefOn(admin);
    const now = new Date();
    const runs: BriefRunResult[] = [];
    for (const teamId of teams) runs.push(await sendBriefs(admin, { teamId, now, today: isoToday(), dryRun }));
    const sent = runs.reduce((n, r) => n + r.sent, 0);
    const failed = runs.reduce((n, r) => n + r.failed, 0);
    if (teams.length) {
      await admin.from("sync_job_logs").insert({ job_type: "orbit_brief", status: failed ? "partial" : "success", message: dryRun ? `Dry run over ${teams.length} team(s). Nothing sent.` : `${sent} brief(s) sent, ${failed} failed, over ${teams.length} team(s)`, details: { dryRun, runs } });
    }
    return NextResponse.json({ ok: true, dryRun, teams: teams.length, runs });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export async function GET(req: Request) {
  return handle(req);
}
export async function POST(req: Request) {
  return handle(req);
}
