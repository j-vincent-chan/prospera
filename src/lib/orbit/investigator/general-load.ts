/**
 * NIH's general announcements as the catalog has them now, for the list of
 * them on an investigator's Opportunities (`general.ts`). Server only.
 *
 * The same for everyone: nothing about the person is read, and nothing is
 * written. Null where the catalog could not be read, and the page is shown
 * without the list.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { generalDates, generalNotices, type GeneralDates } from "@/lib/orbit/investigator/general";
import { buildGeneralTime } from "@/lib/orbit/investigator/general-time";
import type { TimeItem } from "@/lib/orbit/investigator/time-layout";
import { noticeUrlsOf } from "@/lib/orbit/investigator/notice-urls";
import type { SavedNotice } from "@/lib/orbit/investigator/opportunities";
import { getCatalogIndex } from "@/lib/orbit/opportunities/cached-catalog";
import { loadOverlays } from "@/lib/orbit/today-load";

export async function loadGeneralNotices(admin: SupabaseClient, today: string): Promise<SavedNotice[] | null> {
  try {
    const [index, overlays] = await Promise.all([getCatalogIndex("current", today), loadOverlays(admin).catch(() => new Map<string, unknown>())]);
    const notices = generalNotices(index.entries.map((e) => e.notice), today);
    const urlOf = await noticeUrlsOf(admin, notices.map((n) => n.id)).catch(() => new Map<string, string | null>());
    return notices.map((notice) => ({ notice, noticeUrl: urlOf.get(notice.id) ?? null, limited: overlays.has(notice.id) }));
  } catch {
    return null;
  }
}

/** Their next dates alone, for the line on the front of Opportunities. Reads the catalog and nothing else. */
export async function loadGeneralDates(today: string): Promise<GeneralDates | null> {
  try {
    const index = await getCatalogIndex("current", today);
    return generalDates(index.entries.map((e) => e.notice), today);
  } catch {
    return null;
  }
}

/** Their dates as marks on the chart of a person's time (`general-time.ts`). Reads the catalog and nothing else; none where it could not be read. */
export async function loadGeneralTime(today: string, token: string): Promise<TimeItem[]> {
  try {
    const index = await getCatalogIndex("current", today);
    return buildGeneralTime(index.entries.map((e) => e.notice), today, token);
  } catch {
    return [];
  }
}
