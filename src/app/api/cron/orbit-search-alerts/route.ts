import { NextResponse } from "next/server";
import { authorizeCronRequest } from "@/lib/cron/authorize-cron-request";
import { isoToday } from "@/lib/funding-opportunities/receipt-cycles";
import { searchAlertsOn, SEARCH_ALERTS_ENV } from "@/lib/orbit/search-alerts/model";
import { sendSearchAlerts } from "@/lib/orbit/search-alerts/run";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

export const maxDuration = 300;

/**
 * The saved-search alert's scheduled run, once a day (owner's request,
 * 2026-12-31).
 *
 * It sends only when `ORBIT_SEARCH_ALERTS=1` is set. That is set by hand,
 * and until it is this route answers "off" without reading anything.
 *
 * `?dry=1` counts who would be written to and sends nothing, whatever the
 * setting: no email goes, and nothing is written but the run's log line.
 */
async function handle(req: Request) {
  const denied = authorizeCronRequest(req);
  if (denied) return denied;
  const dryRun = new URL(req.url).searchParams.get("dry") === "1";
  if (!dryRun && !searchAlertsOn()) return NextResponse.json({ ok: true, off: true, note: `Nothing sent: ${SEARCH_ALERTS_ENV} is not set to 1.` });
  const admin = createServiceRoleClient();
  if (!admin) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not configured" }, { status: 503 });
  try {
    const run = await sendSearchAlerts(admin, { now: new Date(), today: isoToday(), dryRun });
    if (run.searches) {
      await admin.from("sync_job_logs").insert({ job_type: "orbit_search_alerts", status: run.failed ? "partial" : "success", message: dryRun ? `Dry run over ${run.searches} saved search(es). Nothing sent.` : `${run.sent} alert(s) sent, ${run.failed} failed, over ${run.people} people`, details: run });
    }
    return NextResponse.json({ ok: true, ...run });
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
