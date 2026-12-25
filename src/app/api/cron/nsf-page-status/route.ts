import { NextResponse } from "next/server";
import { authorizeCronRequest } from "@/lib/cron/authorize-cron-request";
import { syncNsfPageStatus } from "@/lib/services/nsf-page-status-sync";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

export const maxDuration = 300;

/**
 * 08:10 and 08:56 UTC (vercel.json): read NSF's own program pages and hold the
 * notices NSF is not taking proposals for. The first run follows the Simpler
 * sync (08:00); the second follows the announcement refresh (08:50), because a
 * finding lapses when either one changes the notice.
 *
 * Headers: Authorization: Bearer <CRON_SECRET>
 */
export async function GET(req: Request) {
  const denied = authorizeCronRequest(req);
  if (denied) return denied;
  const supabase = createServiceRoleClient();
  if (!supabase) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not configured" }, { status: 503 });
  const { outcomes: _outcomes, ...summary } = await syncNsfPageStatus(supabase);
  void _outcomes;
  return NextResponse.json(summary, { status: summary.ok ? 200 : 500 });
}
