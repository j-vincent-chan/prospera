import { NextResponse } from "next/server";
import { runAtlasShareSyncJob } from "@/lib/atlas-share/sync";
import { afterPeopleSync } from "@/lib/fit/v3/profile-gaps";
import { revalidateDirectory } from "@/lib/investigators/cached-directory";
import { authorizeCronRequest } from "@/lib/cron/authorize-cron-request";
import { runRecordOutbox } from "@/lib/orbit/record/atlas-send";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

export const maxDuration = 300;

/**
 * Daily: copy Atlas's read-only share into Prospera's `atlas_*` tables, tie
 * Atlas people to Prospera's own investigator records, and make a record for
 * an Atlas person who has none.
 *
 * Even an unchanged copy can acquire new links. After reconciliation,
 * fill only missing Fit profiles. If Atlas cannot be reached, the old
 * copy stays in place and the run is logged as an error.
 *
 * Vercel Cron uses GET; manual runs may use POST.
 * Headers: Authorization: Bearer <CRON_SECRET>
 * Requires SUPABASE_SERVICE_ROLE_KEY and ATLAS_SHARE_DATABASE_URL, and the
 * copy and link migrations. The Fit check also needs 20270127100000.
 */
async function handle(req: Request) {
  const denied = authorizeCronRequest(req);
  if (denied) return denied;

  const supabase = createServiceRoleClient();
  if (!supabase) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not configured" }, { status: 503 });

  // Corrections investigators made to their own record, waiting to go to Atlas. Off unless ORBIT_RECORD_SEND and the
  // address of Atlas's way in for corrections are both set, and then it never uses the read-only login. A failure here
  // never stops the copy below, and a correction that could not be sent stays in Prospera for the next run.
  const corrections = await runRecordOutbox(supabase).catch(() => ({ state: "failed" as const }));

  const result = await runAtlasShareSyncJob(supabase, { source: "vercel_cron" });
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error, kind: result.kind }, { status: result.kind === "config" ? 503 : 500 });
  }
  const made = result.links && !("error" in result.links) ? result.links.newPeople : null;
  // A new investigator belongs in the directory at once, not when its five-minute cache runs out.
  if (made?.created.length) revalidateDirectory();
  const fitProfiles = await afterPeopleSync(supabase, result);
  const links =
    result.links && !("error" in result.links)
      ? { summary: result.links.summary, stored: result.links.stored, unmatched: result.links.report.unmatched.length, ambiguous: result.links.report.ambiguous.length, newRecords: made!.created.length, held: made!.held.length, failed: made!.failed.length }
      : result.links;
  return NextResponse.json({
    ok: true,
    state: result.state,
    summary: result.summary,
    reason: result.reason,
    changed: result.changed,
    contractVersion: result.version.contract_version,
    generation: result.version.generation,
    before: result.before,
    after: result.after,
    links,
    fitProfiles,
    corrections,
  });
}

export async function GET(req: Request) {
  return handle(req);
}

export async function POST(req: Request) {
  return handle(req);
}
