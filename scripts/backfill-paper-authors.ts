/**
 * Reads from PubMed who wrote each paper Atlas counts for an investigator,
 * and keeps the names in `paper_authors`. It is what "All co-authors" on an
 * investigator's Connections is counted from.
 *
 * Two things are read of a paper. Its summary gives each author as a family
 * name and initials ("Chen M"): that is what people are counted by, and a
 * paper that already has it keeps it untouched. Its full record gives the
 * first name too, on most papers from 2002 on: that is only how a name is
 * written on the page. A paper is read again while it has no full names.
 *
 *   npm run backfill-paper-authors -- --counts          # how many papers have a list, how many have full names, and how many are left (no network)
 *   npm run backfill-paper-authors -- --dry-run --limit 20   # ask PubMed for 20, print what would be kept, write nothing
 *   npm run backfill-paper-authors                      # every paper without a list; rerun to carry on where it stopped
 *   npm run backfill-paper-authors -- --limit 2000
 *   npm run backfill-paper-authors -- --force --pmid 39808693,41197250
 *
 * PubMed is sent paper numbers and nothing else: no name, no investigator.
 * A paper PubMed does not return is left without a row and asked for again
 * on the next run. Needs supabase/migrations/20270120100000_paper_authors.sql
 * and 20270125100000_paper_author_full_names.sql applied; --dry-run reads
 * Atlas's papers and works without either.
 */
import { config } from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { parsePubmedArticleAuthors } from "../src/lib/community/pubmed-author-match";
import { EFETCH_MAX_BATCH, fetchPubmedRecordsXml, fetchPubmedSummaries } from "../src/lib/community/pubmed-ingest";
import { alignFullNames, authorsFromSummary } from "../src/lib/orbit/coauthors/model";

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

/** Every paper number in a table. `named`: only the rows whose full names have been read. Null where it cannot be read. */
async function everyPmid(db: SupabaseClient, table: string, named = false): Promise<Set<string> | null> {
  const out = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    const all = db.from(table).select("pmid");
    const { data, error } = await (named ? all.not("full_names", "is", null) : all).order("pmid", { ascending: true }).range(from, from + PAGE - 1);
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
  const have = await everyPmid(db, "paper_authors");
  if (!have && !DRY_RUN) throw new Error("paper_authors could not be read. Apply supabase/migrations/20270120100000_paper_authors.sql first.");
  const named = have ? await everyPmid(db, "paper_authors", true) : null;
  if (have && !named && !DRY_RUN && !COUNTS) throw new Error("paper_authors has no full_names column. Apply supabase/migrations/20270125100000_paper_author_full_names.sql first.");
  const wanted = (ONLY.length ? ONLY : Array.from(counted)).filter((p) => /^\d{1,12}$/.test(p) && (FORCE || !named?.has(p)));
  console.log(`${counted.size} papers counted by Atlas · ${have ? have.size : "no"} author lists kept · ${named ? named.size : "none"} with full names read · ${wanted.length} to read`);
  if (COUNTS) return;

  const todo = wanted.slice(0, LIMIT);
  let kept = 0;
  let absent = 0;
  let people = 0;
  let withFirst = 0;
  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    // What is already kept of these papers: the names people are counted by are not read again, and not changed.
    const stored = new Map<string, { authors: string[]; collectives: string[]; count: number }>();
    if (have && !FORCE) {
      const { data, error } = await db.from("paper_authors").select("pmid, authors, collectives, author_count").in("pmid", batch).limit(BATCH);
      if (error) throw new Error(`Stopped at paper ${i + 1} of ${todo.length}: ${error.message}. Run again to carry on.`);
      for (const row of (data ?? []) as Array<{ pmid: string; authors: string[] | null; collectives: string[] | null; author_count: number | null }>) stored.set(row.pmid, { authors: row.authors ?? [], collectives: row.collectives ?? [], count: row.author_count ?? (row.authors ?? []).length });
    }
    const fresh = batch.filter((p) => !stored.has(p));
    const found = fresh.length ? ((await fetchPubmedSummaries(fresh)) ?? {}) : {};
    for (const pmid of fresh) {
      const record = (found as Record<string, unknown>)[pmid];
      if (record && typeof record === "object" && !("error" in record)) stored.set(pmid, authorsFromSummary(record));
    }
    const records = stored.size ? await fetchPubmedRecordsXml(Array.from(stored.keys()), { batchSize: EFETCH_MAX_BATCH }) : new Map<string, string>();
    const rows = batch.flatMap((pmid) => {
      const a = stored.get(pmid);
      if (!a) return [];
      // A paper PubMed gives no full record for is kept with no first names, so that it is not asked for on every run.
      const full_names = alignFullNames(a.authors, parsePubmedArticleAuthors(records.get(pmid) ?? ""));
      return [{ pmid, authors: a.authors, collectives: a.collectives, author_count: a.count, full_names, fetched_at: new Date().toISOString() }];
    });
    absent += batch.length - rows.length;
    for (const r of rows) {
      people += r.authors.length;
      withFirst += r.full_names.filter(Boolean).length;
    }
    if (DRY_RUN)
      for (const r of rows.slice(0, 20)) {
        const shown = r.authors.slice(0, 4).map((a, k) => r.full_names[k] || a);
        console.log(`${r.pmid} · ${r.author_count} authors · ${r.full_names.filter(Boolean).length} with a first name · ${shown.join(", ")}${r.authors.length > 4 ? " …" : ""}${r.collectives.length ? ` · ${r.collectives.join("; ")}` : ""}`);
      }
    else if (rows.length) {
      const { error } = await db.from("paper_authors").upsert(rows, { onConflict: "pmid" });
      if (error) throw new Error(`Stopped at paper ${i + 1} of ${todo.length}: ${error.message}. Run again to carry on.`);
    }
    kept += rows.length;
    console.log(`${Math.min(i + BATCH, todo.length)} of ${todo.length} · ${kept} ${DRY_RUN ? "read" : "kept"} · ${absent} not returned · ${withFirst} of ${people} names with a first name`);
  }
  if (DRY_RUN) console.log("Dry run: nothing was written.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
