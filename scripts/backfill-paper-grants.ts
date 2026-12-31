/**
 * Reads from PubMed which grants each paper Atlas counts for an
 * investigator acknowledges, and keeps the numbers in `paper_grants`. It is
 * what colours a grant on an investigator's Overview: a grant takes the
 * leading theme among the papers that acknowledge it.
 *
 *   npm run backfill-paper-grants -- --counts          # how many papers have been read, and how many have not (no network)
 *   npm run backfill-paper-grants -- --dry-run --limit 20   # ask PubMed for 20, print what would be kept, write nothing
 *   npm run backfill-paper-grants                      # every paper not read yet; rerun to carry on where it stopped
 *   npm run backfill-paper-grants -- --limit 2000
 *   npm run backfill-paper-grants -- --force --pmid 39808693,41197250
 *
 * PubMed is sent paper numbers and nothing else: no name, no investigator.
 * A paper PubMed does not return is left without a row and asked for again
 * on the next run. A paper that names no grant gets a row with none, which
 * says it was read. Needs supabase/migrations/20270123100000_paper_grants.sql
 * applied; --dry-run reads Atlas's papers and works without it.
 */
import { config } from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { fetchPubmedRecordsXml } from "../src/lib/community/pubmed-ingest";
import { grantsFromXml } from "../src/lib/orbit/investigator/grant-themes";

config({ path: ".env.local", quiet: true });

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const opt = (name: string): string | null => {
  const i = args.indexOf(name);
  return i >= 0 ? (args[i + 1] ?? null) : null;
};
const DRY_RUN = flag("--dry-run");
const COUNTS = flag("--counts");
const FORCE = flag("--force");
const LIMIT = opt("--limit") ? Number(opt("--limit")) : Infinity;
const ONLY = (opt("--pmid") ?? "").split(",").map((s) => s.trim()).filter((s) => /^\d+$/.test(s));
const BATCH = 200;
const PAGE = 1000;

async function everyPmid(db: SupabaseClient, table: string): Promise<Set<string> | null> {
  const out = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from(table).select("pmid").order("pmid", { ascending: true }).range(from, from + PAGE - 1);
    if (error) return null;
    for (const row of data ?? []) out.add(String((row as { pmid: unknown }).pmid));
    if ((data ?? []).length < PAGE) return out;
  }
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (.env.local).");
  const db = createClient(url, key, { auth: { persistSession: false } });

  const counted = await everyPmid(db, "atlas_papers");
  if (!counted) throw new Error("Atlas's papers could not be read.");
  const have = await everyPmid(db, "paper_grants");
  if (!have && !DRY_RUN) throw new Error("paper_grants could not be read. Apply supabase/migrations/20270123100000_paper_grants.sql first.");
  const wanted = (ONLY.length ? ONLY : Array.from(counted)).filter((p) => /^\d{1,12}$/.test(p) && (FORCE || !have?.has(p)));
  console.log(`${counted.size} papers counted by Atlas · ${have ? have.size : "no"} read for their grants · ${wanted.length} to read`);
  if (COUNTS) return;

  const todo = wanted.slice(0, LIMIT);
  let kept = 0;
  let absent = 0;
  let naming = 0;
  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    const found = await fetchPubmedRecordsXml(batch, { batchSize: BATCH });
    const rows = batch.flatMap((pmid) => {
      const xml = found.get(pmid);
      return xml ? [{ pmid, grants: grantsFromXml(xml), fetched_at: new Date().toISOString() }] : [];
    });
    absent += batch.length - rows.length;
    naming += rows.filter((r) => r.grants.length).length;
    if (DRY_RUN) for (const r of rows.slice(0, 20)) console.log(`${r.pmid} · ${r.grants.length ? r.grants.slice(0, 6).join(", ") + (r.grants.length > 6 ? " …" : "") : "names no grant"}`);
    else if (rows.length) {
      const { error } = await db.from("paper_grants").upsert(rows, { onConflict: "pmid" });
      if (error) throw new Error(`Stopped at paper ${i + 1} of ${todo.length}: ${error.message}. Run again to carry on.`);
    }
    kept += rows.length;
    console.log(`${Math.min(i + BATCH, todo.length)} of ${todo.length} · ${kept} ${DRY_RUN ? "read" : "kept"} · ${naming} name a grant · ${absent} not returned`);
  }
  if (DRY_RUN) console.log("Dry run: nothing was written.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
