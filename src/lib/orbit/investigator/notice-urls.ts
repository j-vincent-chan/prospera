/**
 * The sponsor's own page for a notice, for the rows an investigator's
 * search shows and for the alert email. Server only. One rule, the one every
 * other screen uses (`resolveNoticeLinks`): never a stored address read raw.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveNoticeLinks } from "@/lib/funding-opportunities/notice-links";

export async function noticeUrlsOf(admin: SupabaseClient, ids: readonly string[]): Promise<Map<string, string | null>> {
  if (!ids.length) return new Map();
  const { data } = await admin.from("funding_opportunities").select("id, guide_url, guide_fetch_status, source_system, source_opportunity_id, raw_payload_json").in("id", ids);
  return new Map(((data ?? []) as Array<Parameters<typeof resolveNoticeLinks>[0] & { id: string }>).map((row) => [row.id, resolveNoticeLinks(row).primary?.url ?? null]));
}

/** Fills in each row's address in place. */
export async function addNoticeUrls(admin: SupabaseClient, rows: Array<{ id: string; noticeUrl: string | null }>): Promise<void> {
  const urlOf = await noticeUrlsOf(admin, rows.map((r) => r.id));
  for (const row of rows) row.noticeUrl = urlOf.get(row.id) ?? null;
}
