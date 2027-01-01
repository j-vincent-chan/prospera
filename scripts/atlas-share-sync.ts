/**
 * Prospera's copy of Atlas's read-only share.
 *
 *   npm run atlas:sync                          # DRY RUN: reads Atlas, compares it with the copy, prints what a sync would do, writes nothing
 *   npm run atlas:sync -- --apply               # a real sync, logged like the daily one
 *   npm run atlas:sync -- --apply --force       # replace the copy even when Atlas shows the same fingerprints
 *   npm run atlas:sync -- --apply --allow-large # let through a run that would shrink the copy sharply
 *
 * It opens one connection to Atlas, reads the version row, and stops there
 * when both fingerprints are the ones the copy holds. Otherwise it reads
 * every view in one read-only transaction. `--apply` then replaces the copy
 * in a single step and ties Atlas people to Prospera's investigators.
 * Each successful applied link check also fills missing Fit evidence in
 * Prospera, even when the existing share is current.
 *
 * The dry run works before the migration is applied: it then shows what
 * Atlas holds and says the copy is not set up.
 *
 * Needs ATLAS_SHARE_DATABASE_URL in .env.local (the address is never
 * printed), plus NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. It
 * makes no model calls and sends nothing to Atlas.
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { ATLAS_VIEW_NAMES } from "../src/lib/atlas-share/contract";
import { atlasShareConfigured } from "../src/lib/atlas-share/reader";
import { MAX_NEW_PEOPLE_PER_RUN } from "../src/lib/atlas-share/new-people";
import { runAtlasShareSyncJob, type AtlasSyncReport } from "../src/lib/atlas-share/sync";
import { afterPeopleSync } from "../src/lib/fit/v3/profile-gaps";

config({ path: ".env.local", quiet: true });

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const APPLY = flag("--apply");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (.env.local).");
  process.exit(1);
}
if (!atlasShareConfigured()) {
  console.error("ATLAS_SHARE_DATABASE_URL is needed (.env.local). It is the read-only connection address for Atlas, from 1Password.");
  process.exit(1);
}

const n = (value: number | null | undefined) => (value == null ? "—" : value.toLocaleString("en-US"));

function printReport(r: AtlasSyncReport) {
  const v = r.version;
  console.log(`\nAtlas serves contract ${v.contract_version}, results generation ${v.generation}.`);
  console.log(`  Results stored ${v.stored_at}${r.changed.results ? "  (changed since the copy)" : "  (same as the copy)"}`);
  console.log(`  Page data built ${v.page_built_at ?? "never"}${r.changed.page ? "  (changed since the copy)" : "  (same as the copy)"}`);
  if (r.copyNotSetUp) console.log("\nProspera's copy is not set up in this database yet: apply the migration 20261231100000_atlas_share_copy.sql.");
  if (r.reason) console.log(`\n${r.reason}`);
  if (r.after) {
    console.log(`\n  View                    In the copy     In Atlas`);
    for (const view of ATLAS_VIEW_NAMES) {
      console.log(`  ${view.padEnd(20)} ${n(r.before?.[view]).padStart(14)} ${n(r.after[view]).padStart(12)}`);
    }
  }
  const links = r.links;
  if (!links) return;
  if ("error" in links) {
    console.log(`\nPeople could not be linked: ${links.error}`);
    return;
  }
  console.log(`\nPeople: ${links.summary}${r.dryRun ? "  (nothing stored: dry run)" : ""}`);
  const made = links.newPeople;
  if (made.created.length) {
    console.log(`\n  New Prospera records made (${made.created.length}):`);
    for (const p of made.created) console.log(`    ${p.person_id.padEnd(22)} ${p.name}  ${p.investigator_id}`);
  }
  if (made.wouldCreate.length) {
    console.log(`\n  New Prospera records a real run would make (${made.wouldCreate.length}):`);
    for (const p of made.wouldCreate) console.log(`    ${p.person_id.padEnd(22)} ${p.name}`);
  }
  if (made.held.length) {
    console.log(`\n  Held for a person (${made.held.length}). Link with --set, or make a record with: npm run atlas:link -- --new <person_id>`);
    for (const p of made.held) console.log(`    ${p.person_id.padEnd(22)} ${p.name ?? "(no name)"}: ${p.reason}`);
  }
  for (const p of made.failed) console.log(`\n  Could not make a record for ${p.name} (${p.person_id}): ${p.error}`);
  if (made.deferred) console.log(`\n  ${made.deferred} more wait for the next run (at most ${MAX_NEW_PEOPLE_PER_RUN} records are made at a time).`);
  if (made.unmappedCommunities.length) console.log(`\n  Atlas communities with no Prospera community: ${made.unmappedCommunities.join(", ")}.`);
  const waiting = new Set([...made.wouldCreate.map((p) => p.person_id), ...made.held.map((p) => p.person_id)]);
  for (const [title, list] of [["Ambiguous", links.report.ambiguous], ["Unmatched", links.report.unmatched.filter((u) => !waiting.has(u.person_id))]] as const) {
    if (!list.length) continue;
    console.log(`\n  ${title} (${list.length}). Settle with: npm run atlas:link -- --set <person_id> <investigator id>`);
    for (const u of list) {
      console.log(`    ${u.person_id.padEnd(22)} ${u.name ?? "(no name)"}: ${u.reason}`);
      for (const c of u.candidates) console.log(`        ${c.why}: ${c.name}  ${c.id}`);
    }
  }
}

async function main() {
  const db = createClient(url!, key!, { auth: { persistSession: false } });
  console.log(APPLY ? "Atlas share → Prospera's copy · APPLYING." : "Atlas share → Prospera's copy · DRY RUN. Nothing is written.");
  const result = await runAtlasShareSyncJob(db, { source: "script", dryRun: !APPLY, force: flag("--force"), allowLargeChange: flag("--allow-large") });
  if (!result.ok) {
    console.error(`\n${result.error}`);
    process.exit(1);
  }
  console.log(result.summary);
  printReport(result);
  if (result.state === "held") process.exit(2);
  if (APPLY) console.log("Fit profiles", await afterPeopleSync(db, result));
}

main().catch((e) => {
  // Never print the error object itself: a driver error can carry connection details.
  console.error(e instanceof Error ? e.message : "The sync failed.");
  process.exit(1);
});
