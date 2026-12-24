/**
 * The catalog against Simpler.Grants.gov, notice by notice.
 *
 *   npm run catalog:reconcile                          # DRY RUN: reads the source and the catalog, prints what a sync would change, writes nothing
 *   npm run catalog:reconcile -- --list 40             # dry run, printing up to 40 changes of each kind (default 12)
 *   npm run catalog:reconcile -- --apply               # a real sync and reconciliation, logged like the nightly one
 *   npm run catalog:reconcile -- --apply --allow-large # the same, allowed to retire more notices than the unattended limit
 *
 * The dry run runs the same code as the nightly sync with writing switched
 * off: it reads Simpler's full listing of open and forecast notices, compares
 * it with every stored notice, asks Simpler about each stored notice that is
 * no longer listed, and reports what it found. It makes no model calls and
 * reads no investigator data.
 *
 * `--apply` writes source statuses and the change record. It deletes
 * nothing. The first run after this change has months of stale statuses to
 * settle, which is more than the unattended limit, so it needs
 * `--allow-large` (or "Apply held changes" in Data sources).
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { createSimplerGrantsClient } from "../src/lib/ingestion/simpler-grants/client";
import { runSimplerGrantsSyncJob, syncSummary } from "../src/lib/services/run-simpler-grants-sync-job";
import type { CatalogChange, ReconciliationReport } from "../src/lib/services/simpler-grants-reconcile";
import { syncSimplerGrantsToSupabase } from "../src/lib/services/simpler-grants-sync";

config({ path: ".env.local", quiet: true });

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const valueOf = (name: string): string | null => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1]! : null;
};
const APPLY = flag("--apply");
const ALLOW_LARGE = flag("--allow-large");
const LIST = valueOf("--list") == null ? 12 : Number(valueOf("--list"));

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (.env.local).");
  process.exit(1);
}
if (!(LIST >= 0)) {
  console.error("--list expects a non-negative number");
  process.exit(1);
}

const n = (value: number | null | undefined) => (value == null ? "—" : value.toLocaleString("en-US"));

function printReport(r: ReconciliationReport, errors: string[]) {
  console.log(`\nState: ${r.state}${r.reason ? `\n  ${r.reason}` : ""}`);
  console.log(`\n                    Source   Catalog${r.dryRun ? " (after, projected)" : " (after)"}`);
  console.log(`  Open             ${n(r.upstream.posted).padStart(7)}   ${n(r.prospera?.posted).padStart(7)}`);
  console.log(`  Forecast         ${n(r.upstream.forecasted).padStart(7)}   ${n(r.prospera?.forecasted).padStart(7)}`);
  console.log(`  Closed                     ${n(r.prospera?.closed).padStart(7)}`);
  console.log(`  Archived                   ${n(r.prospera?.archived).padStart(7)}`);
  console.log(`  Removed                    ${n(r.prospera?.removed).padStart(7)}`);
  if (r.prospera?.other) console.log(`  No status word             ${n(r.prospera.other).padStart(7)}`);
  console.log(`  Matches the source: ${r.parity == null ? "not known (the listing did not arrive whole)" : r.parity ? "yes" : "NO"}`);
  console.log(`\n  New ${n(r.added)} · forecasts opened ${n(r.opened)} · listed again ${n(r.reappeared)} · revised by the source ${n(r.updated)} (deadline moved on ${n(r.deadlineChanged)})`);
  console.log(`  Stored as current but not listed: ${n(r.absent)} → closed ${n(r.closed)}, archived ${n(r.archived)}, removed ${n(r.removed)}, still current when asked ${n(r.stillActive)}, not settled ${n(r.unresolved)}`);
  if (errors.length) {
    console.log(`\n  Errors (${errors.length}):`);
    for (const e of errors.slice(0, 20)) console.log(`    ${e}`);
  }
}

function printChanges(changes: CatalogChange[]) {
  if (!LIST) return;
  const groups = new Map<string, CatalogChange[]>();
  for (const c of changes) {
    const label = c.kind === "added" ? "New" : c.kind === "updated" ? ("close_date" in c.details ? "Deadline moved" : "Revised by the source") : `${c.from ?? "none"} → ${c.to ?? "none"}`;
    groups.set(label, [...(groups.get(label) ?? []), c]);
  }
  for (const [label, list] of Array.from(groups).sort((a, b) => b[1].length - a[1].length)) {
    console.log(`\n  ${label} (${n(list.length)})`);
    for (const c of list.slice(0, LIST)) {
      const moved = c.details.close_date as { from: string | null; to: string | null } | undefined;
      console.log(`    ${(c.number ?? "(no number)").padEnd(34)} ${c.sourceId}${moved ? `  ${moved.from ?? "none"} → ${moved.to ?? "none"}` : ""}${typeof c.details.note === "string" ? `  ${c.details.note}` : ""}`);
    }
    if (list.length > LIST) console.log(`    … and ${n(list.length - LIST)} more`);
  }
}

/** A script is not cut off at five minutes the way a cron function is, so a first, large reconciliation can finish in one go. */
const NO_FUNCTION_LIMIT = { runBudgetMs: 30 * 60_000, statusCheckBudgetMs: 20 * 60_000 };

async function main() {
  const db = createClient(url!, key!, { auth: { persistSession: false } });
  const client = createSimplerGrantsClient();
  if (!client) {
    console.error("SIMPLER_GRANTS_API_KEY is needed (.env.local).");
    process.exit(1);
  }

  if (!APPLY) {
    console.log("Catalog reconciliation against Simpler.Grants.gov · DRY RUN. Nothing is written.");
    const result = await syncSimplerGrantsToSupabase(db, client, { pageSize: 100, enrichWithDetailFetch: false, dryRun: true, allowLargeChange: true, ...NO_FUNCTION_LIMIT });
    console.log(syncSummary(result));
    printReport(result.reconciliation, result.errors);
    printChanges(result.changes);
    return;
  }

  console.log(`Catalog reconciliation against Simpler.Grants.gov · APPLYING${ALLOW_LARGE ? " (large change allowed)" : ""}.`);
  const result = await runSimplerGrantsSyncJob(db, { source: "script", enrichWithDetailFetch: false, allowLargeChange: ALLOW_LARGE, ...NO_FUNCTION_LIMIT });
  if (!result.ok) {
    console.error(result.error);
    process.exit(1);
  }
  console.log(result.summary);
  printReport(result.reconciliation, result.errors);
  printChanges(result.changes);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
