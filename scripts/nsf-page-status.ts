/**
 * What NSF's own program pages say about the NSF notices in the catalog.
 *
 *   npm run catalog:nsf-status                          # DRY RUN: reads the pages and the catalog, prints what would change, writes nothing
 *   npm run catalog:nsf-status -- --apply               # the same run the nightly job makes
 *   npm run catalog:nsf-status -- --apply --allow-large # allowed past the limit on notices held in one run
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { syncNsfPageStatus } from "../src/lib/services/nsf-page-status-sync";

config({ path: ".env.local", quiet: true });

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (.env.local).");
  const dryRun = !process.argv.includes("--apply");
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const r = await syncNsfPageStatus(db, { dryRun, allowLarge: process.argv.includes("--allow-large"), timeBudgetMs: 20 * 60_000 });
  console.log(dryRun ? "DRY RUN, nothing written\n" : "APPLIED\n");
  for (const o of r.outcomes) {
    if (o.action === "none" || o.action === "keep") continue;
    console.log(`${o.action.padEnd(15)}${o.newlyHeld ? "* " : "  "}${(o.number ?? "").padEnd(12)} ${(o.title ?? "").slice(0, 60).padEnd(60)}  ${o.reason ?? o.error ?? ""}`);
  }
  console.log("\n* shown as open today\n");
  console.log(r.message);
  console.log(JSON.stringify(r.counts));
  for (const e of r.errors) console.error(e);
  if (!r.ok) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
