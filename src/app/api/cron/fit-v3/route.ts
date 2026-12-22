import { NextResponse } from "next/server";
import { authorizeCronRequest } from "@/lib/cron/authorize-cron-request";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";
import { worker } from "@/lib/fit/v3/worker";
export const maxDuration = 300;
export async function GET(req: Request) {
  const denied = authorizeCronRequest(req);
  if (denied) return denied;
  const db = createServiceRoleClient();
  if (!db) return NextResponse.json({ error: "Configuration missing" }, { status: 503 });
  try {
    return NextResponse.json(await worker(db, "poll"));
  } catch {
    return NextResponse.json({ error: "Check Fit-v3 batch reconciliation." }, { status: 502 });
  }
}
