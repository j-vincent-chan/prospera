/**
 * The catalog for Orbit's Opportunities, read once and kept (plan, PR 2:
 * "one cached, slim read of the catalog, in the style of
 * `funding-catalog-cache.ts`").
 *
 * The slim records are kept in Next's data cache in pages of a thousand: an
 * entry over 2 MB is not cached at all, and a page of slim records is well
 * under that. They carry the same tag the classic catalog answers do, so a
 * sync that lands new notices drops them, and the day is part of the key
 * because "open" and "closed" are read against today.
 *
 * The cached read runs with the service-role client, as the classic one
 * does: every signed-in user may read the catalog, and a cached function
 * cannot read a request's cookies. Without a service key the request's own
 * client reads it, uncached.
 *
 * `getCatalogIndex` is wrapped in React's `cache`, so however many parts of
 * one page ask, the catalog is read once for that request.
 */
import { unstable_cache } from "next/cache";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FUNDING_CATALOG_CACHE_TAG } from "@/lib/funding-opportunities/funding-catalog-cache";
import { buildCatalogIndex, CATALOG_COLUMNS, CATALOG_SOURCE, toCatalogNotice, type CatalogIndex, type CatalogNotice, type CatalogRow } from "@/lib/orbit/opportunities/catalog";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";
import { createClient } from "@/lib/supabase/server";

/**
 * "current": every notice the sponsor lists as open or forecast, which is
 * all the page shows unless closed ones are asked for. That is decided by
 * the source status alone, so a notice whose dates need checking, or that
 * has not been assessed, is still in the catalog and can be found. "all":
 * every notice, the closed, archived and removed ones too.
 */
export type CatalogScope = "current" | "all";

/** Keeps the notices the source lists as current. A row with no status word predates status reconciliation and is read as current. */
export function applySourceCurrentFilter<T>(query: { or: (filter: string) => T }): T {
  return query.or("status.is.null,status.in.(posted,forecasted)");
}

export const CATALOG_PAGE_SIZE = 1000;
/** Pages asked for at once. Four covers the catalog today in one round. */
const ROUND = 4;
/** A ceiling on pages, so a read can never run away. */
const MAX_PAGES = 40;
const TTL_SECONDS = 10 * 60;

async function readPage(db: SupabaseClient, scope: CatalogScope, today: string, page: number): Promise<CatalogNotice[]> {
  const base = db.from(CATALOG_SOURCE).select(CATALOG_COLUMNS);
  const query = scope === "current" ? applySourceCurrentFilter(base) : base;
  const from = page * CATALOG_PAGE_SIZE;
  const { data, error } = await query.order("id", { ascending: true }).range(from, from + CATALOG_PAGE_SIZE - 1);
  if (error) throw new Error(`${CATALOG_SOURCE}: ${error.message}`);
  return ((data ?? []) as unknown as CatalogRow[]).map((row) => toCatalogNotice(row, today));
}

const cachedPage = unstable_cache(
  async (scope: CatalogScope, today: string, page: number): Promise<CatalogNotice[]> => {
    const db = createServiceRoleClient();
    if (!db) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not configured");
    return readPage(db, scope, today, page);
  },
  ["orbit-catalog-page-v2"],
  { revalidate: TTL_SECONDS, tags: [FUNDING_CATALOG_CACHE_TAG] },
);

/** Every page of the catalog, a round at a time, until a page comes back short. */
export async function readCatalog(page: (n: number) => Promise<CatalogNotice[]>): Promise<CatalogNotice[]> {
  const out: CatalogNotice[] = [];
  for (let start = 0; start < MAX_PAGES; start += ROUND) {
    const pages = await Promise.all(Array.from({ length: ROUND }, (_, i) => page(start + i)));
    for (const rows of pages) out.push(...rows);
    if (pages.some((rows) => rows.length < CATALOG_PAGE_SIZE)) break;
  }
  return out;
}

/**
 * The index of the last catalog this server built, kept between requests.
 * The data cache hands back the same records as fresh objects each time, so
 * without this every keystroke would rebuild the search text of every
 * notice. The stamp says whether the records are the ones already indexed.
 */
const kept = new Map<CatalogScope, { stamp: string; index: CatalogIndex }>();

/**
 * A fingerprint of everything the index is built from: a changed title, date,
 * amount or sponsor gives a different stamp, so a kept index is never used
 * for records it was not built from. FNV-1a, a few milliseconds for the
 * whole catalog and far less than building the index again.
 */
export function stampOf(scope: CatalogScope, today: string, notices: readonly CatalogNotice[]): string {
  let h = 0x811c9dc5;
  const mix = (text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x1f;
    h = Math.imul(h, 0x01000193);
  };
  for (const n of notices) {
    mix(n.id);
    mix(n.title);
    mix(n.funder);
    mix(n.ics.join(","));
    mix(n.number ?? "");
    mix(n.code ?? "");
    mix(n.mechanism ?? "");
    mix(n.bucket);
    mix(`${n.source ?? ""}|${n.standing ?? ""}|${n.reason ?? ""}`);
    mix(n.due ?? "");
    mix(n.dueNote ?? "");
    mix(n.opens ?? "");
    mix(String(n.ceiling ?? ""));
    mix(n.loi ?? "");
    mix(`${n.early ? 1 : 0}${n.trial ?? ""}${n.foundation ? 1 : 0}`);
  }
  return `${scope}:${today}:${notices.length}:${(h >>> 0).toString(16)}`;
}

/** The catalog, ready to search. One read for each request, however many callers. */
export const getCatalogIndex = cache(async (scope: CatalogScope, today: string): Promise<CatalogIndex> => {
  let notices: CatalogNotice[];
  try {
    notices = await readCatalog((n) => cachedPage(scope, today, n));
  } catch {
    const db = createClient();
    notices = await readCatalog((n) => readPage(db, scope, today, n));
  }
  const stamp = stampOf(scope, today, notices);
  let have = kept.get(scope);
  if (have?.stamp !== stamp) kept.set(scope, (have = { stamp, index: buildCatalogIndex(notices) }));
  return have.index;
});
