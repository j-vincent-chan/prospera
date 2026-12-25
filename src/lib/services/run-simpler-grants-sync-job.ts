import type { SupabaseClient } from "@supabase/supabase-js";
import { createSimplerGrantsClient } from "@/lib/ingestion/simpler-grants/client";
import type { ReconciliationReport } from "@/lib/services/simpler-grants-reconcile";
import {
  DEFAULT_MAX_NOFOS_PER_SYNC,
  syncSimplerGrantsToSupabase,
  type SimplerSyncResult,
} from "@/lib/services/simpler-grants-sync";
import { reconcileAnnouncementScopes, type ScopeReconcileResult } from "@/lib/services/announcement-scope-sync";
import { finishSyncJobLog, startSyncJobLog } from "@/lib/services/sync-job-log";

const SYNC_PAGE_SIZE = 100;
/** How many error lines a log row keeps. */
const LOGGED_ERRORS = 40;

export type SimplerGrantsSyncJobResult =
  | ({ ok: true } & SimplerSyncResult & { maxNofosPerRun: number; summary: string; announcementScope: Pick<ScopeReconcileResult, "migrated" | "checked" | "written"> & { changed: number } })
  | { ok: false; error: string };

function clampSyncMaxNofos(requested?: number): number {
  if (requested == null || Number.isNaN(requested)) return DEFAULT_MAX_NOFOS_PER_SYNC;
  return Math.min(DEFAULT_MAX_NOFOS_PER_SYNC, Math.max(1, Math.floor(requested)));
}

const n = (value: number) => value.toLocaleString("en-US");

/** Pure. One line on what a run did, for the run log and the toast. */
export function syncSummary(result: Pick<SimplerSyncResult, "upserted" | "errors" | "reconciliation">): string {
  const r: ReconciliationReport = result.reconciliation;
  const retired = r.closed + r.archived + r.removed;
  const parts = [
    `${n(result.upserted)} listed`,
    r.added ? `${n(r.added)} new` : null,
    r.opened ? `${n(r.opened)} forecast${r.opened === 1 ? "" : "s"} opened` : null,
    r.deadlineChanged ? `${n(r.deadlineChanged)} deadline${r.deadlineChanged === 1 ? "" : "s"} changed` : null,
    retired ? `${n(retired)} no longer current (${[r.closed ? `${n(r.closed)} closed` : null, r.archived ? `${n(r.archived)} archived` : null, r.removed ? `${n(r.removed)} removed` : null].filter(Boolean).join(", ")})` : null,
    r.state === "complete" ? (r.parity ? "catalog matches the source" : r.parity === false ? "catalog does not match the source" : null) : null,
    r.state === "held" ? `${n(r.absent)} changes held for an admin` : null,
    r.state === "partial" ? `${n(r.unresolved)} not settled` : null,
    r.state === "skipped" ? "statuses not reconciled" : null,
    result.errors.length ? `${n(result.errors.length)} error${result.errors.length === 1 ? "" : "s"}` : null,
  ];
  return parts.filter(Boolean).join(" · ");
}

/**
 * Pull federal notices from Simpler.Grants.gov into `funding_opportunities`
 * and reconcile the stored statuses against the source (cron or admin).
 *
 * `enrichWithDetailFetch` defaults to `true` (one extra `GET /opportunities/{id}` per notice for
 * complete dates/instruments/award bounds). Automated cron runs should pass `false`: enriching
 * thousands of notices can take 10+ minutes and exceed Vercel's function `maxDuration`.
 *
 * The log row is "success" when the source's listing arrived whole and was
 * written; a run that could not read the listing, or could not write it, is
 * an "error". A run that synced and then held or could not finish retiring
 * absent notices is a success whose message says so: the catalog is fresh,
 * and Data sources shows what is waiting.
 */
export async function runSimplerGrantsSyncJob(
  supabase: SupabaseClient,
  opts: { maxNofosPerRun?: number; source?: string; enrichWithDetailFetch?: boolean; allowLargeChange?: boolean; runBudgetMs?: number; statusCheckBudgetMs?: number } = {}
): Promise<SimplerGrantsSyncJobResult> {
  const client = createSimplerGrantsClient();
  if (!client) {
    return { ok: false, error: "SIMPLER_GRANTS_API_KEY is not configured" };
  }

  const cap = clampSyncMaxNofos(opts.maxNofosPerRun);
  const enrichWithDetailFetch = opts.enrichWithDetailFetch ?? true;
  const logId = await startSyncJobLog(supabase, "simpler_grants_sync", {
    maxNofosPerRun: cap,
    source: opts.source ?? "cron",
    enrichWithDetailFetch,
  });

  try {
    const result = await syncSimplerGrantsToSupabase(supabase, client, {
      pageSize: SYNC_PAGE_SIZE,
      maxNofosPerRun: cap,
      enrichWithDetailFetch,
      runId: logId,
      allowLargeChange: opts.allowLargeChange === true,
      runBudgetMs: opts.runBudgetMs,
      statusCheckBudgetMs: opts.statusCheckBudgetMs,
    });
    // Newly listed notices get their scope here, so a parent announcement is one from its first night.
    const scope = await reconcileAnnouncementScopes(supabase, { apply: true });
    for (const e of scope.errors) result.errors.push(`announcement scope: ${e}`);
    const announcementScope = { migrated: scope.migrated, checked: scope.checked, changed: scope.changes.length, written: scope.written };
    const summary = [syncSummary(result), scope.changes.length ? `${n(scope.changes.length)} announcement scope${scope.changes.length === 1 ? "" : "s"} set` : null].filter(Boolean).join(" · ");
    if (logId) {
      const { changes: _changes, errors, ...counters } = result;
      void _changes;
      // A run that could not reconcile is a failed run, except on a database that does not have the
      // reconciliation columns yet: there it did all it could, which is what the sync did before.
      const ok = result.reconciliation.state !== "skipped" || (!result.migrated && result.errors.length === 0);
      const message = [summary, result.reconciliation.reason].filter(Boolean).join("\n");
      await finishSyncJobLog(supabase, logId, ok, message, {
        ...counters,
        announcementScope,
        errors: errors.slice(0, LOGGED_ERRORS),
        errorCount: errors.length,
        source: opts.source ?? "cron",
        enrichWithDetailFetch,
        maxNofosPerRun: cap,
      });
    }
    return { ok: true, ...result, maxNofosPerRun: cap, summary, announcementScope };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (logId) await finishSyncJobLog(supabase, logId, false, msg);
    return { ok: false, error: msg };
  }
}
