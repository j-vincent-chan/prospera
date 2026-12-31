import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { authorizeCronRequest } from "@/lib/cron/authorize-cron-request";
import { runPhotoUpkeep, upkeepSummary } from "@/lib/orbit/photos-upkeep";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

export const maxDuration = 300;

/**
 * 10:25 UTC (vercel.json), after the Atlas copy has made its new people:
 * keep people's UCSF Profiles photos (`lib/orbit/photos-upkeep.ts`). It fills
 * in the photo address of anyone whose Profiles page is on file and whose
 * address is not, then copies into Prospera's own private bucket every photo
 * it has no copy of yet. What it could not fetch waits for the next night.
 *
 * It reads the photo and nothing else from Profiles, and never touches a
 * photo someone uploaded. One line goes to `sync_job_logs` as
 * `investigator_photos`.
 *
 * Vercel Cron uses GET; manual runs may use POST. `?dry=1` asks and fetches
 * and writes nothing.
 * Headers: Authorization: Bearer <CRON_SECRET>
 */
async function handle(req: Request) {
  const denied = authorizeCronRequest(req);
  if (denied) return denied;
  const db = createServiceRoleClient();
  if (!db) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY not configured" }, { status: 503 });
  const dryRun = new URL(req.url).searchParams.get("dry") === "1";

  try {
    // Time for about 60 people's pages and, after them, as many photos as fit: the run stops starting new work at four minutes.
    const tally = await runPhotoUpkeep(db, { dryRun, addressLimit: 60, copyLimit: 150, budgetMs: 240_000 });
    const message = upkeepSummary(tally, dryRun);
    if (!dryRun) {
      await db.from("sync_job_logs").insert({ job_type: "investigator_photos", status: "success", message, details: tally, finished_at: new Date().toISOString() });
      // A face that changed is shown wherever faces are.
      if (tally.addresses.kept || tally.copies.kept || tally.copies.removed) revalidatePath("/orbit", "layout");
    }
    return NextResponse.json({ ok: true, dryRun, message, ...tally });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (!dryRun) await db.from("sync_job_logs").insert({ job_type: "investigator_photos", status: "error", message, finished_at: new Date().toISOString() });
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function GET(req: Request) {
  return handle(req);
}

export async function POST(req: Request) {
  return handle(req);
}
