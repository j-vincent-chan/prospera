/**
 * The forecasts an early look flags for one investigator, as the catalog
 * has them now (`coming.ts`). Server only.
 *
 * Reads the person's own early looks that came back Strong, and nothing of
 * anyone else's. Nothing is written. Null where they could not be read (a
 * database without the table among them), and the page is shown without
 * the list.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ComingNotice } from "@/lib/orbit/investigator/coming";
import { noticeUrlsOf } from "@/lib/orbit/investigator/notice-urls";
import { getCatalogIndex } from "@/lib/orbit/opportunities/cached-catalog";

/** An investigator is told of a forecast only where the early look came back Strong. */
const SHOWN_GRADE = "Strong";

export async function loadComing(admin: SupabaseClient, investigatorId: string, today: string): Promise<ComingNotice[] | null> {
  try {
    const { data, error } = await admin.from("forecast_early_looks").select("opportunity_id").eq("investigator_id", investigatorId).eq("grade", SHOWN_GRADE).limit(200);
    if (error) return null;
    const ids = Array.from(new Set(((data ?? []) as Array<{ opportunity_id: string }>).map((r) => r.opportunity_id)));
    if (!ids.length) return [];
    const index = await getCatalogIndex("current", today);
    const notices = ids.flatMap((id) => {
      const notice = index.byId.get(id)?.notice;
      return notice && notice.bucket === "forecasted" ? [notice] : [];
    });
    const urlOf = await noticeUrlsOf(admin, notices.map((n) => n.id)).catch(() => new Map<string, string | null>());
    return notices.map((notice) => ({ notice, noticeUrl: urlOf.get(notice.id) ?? null }));
  } catch {
    return null;
  }
}
