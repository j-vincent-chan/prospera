/**
 * What would change if pair-fit grading read its records from Prospera's
 * copy of Atlas instead of Prospera's own evidence tables.
 *
 *   npm run fit:evidence-compare             # counts only
 *   npm run fit:evidence-compare -- --names  # also who loses or gains records
 *
 * It reads both sources for every investigator and counts the difference.
 * It calls no model, writes nothing, and does not read or change the
 * setting (`fit_evidence_source`).
 */
import { resolve } from "node:path";
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { loadAtlasPublicRecords } from "../src/lib/atlas-share/fit-records";
import { poolSize } from "../src/lib/fit/v3/candidates";
import { loadProsperaPublicRecords } from "../src/lib/fit/v2/load";

config({ path: resolve(process.cwd(), ".env.local") });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (.env.local).");
  process.exit(1);
}
const names = process.argv.includes("--names");
const n = (v: number) => v.toLocaleString("en-US");
const kinds = (records: Record<string, string>) => ({ P: 0, G: 0, T: 0, ...Object.keys(records).reduce<Record<string, number>>((acc, k) => ((acc[k[0]!] = (acc[k[0]!] ?? 0) + 1), acc), {}) });

async function main() {
  const db = createClient(url!, key!, { auth: { persistSession: false } });
  const people: Array<{ id: string; full_name: string }> = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await db.from("investigators").select("id, full_name").is("archived_at", null).order("id").range(from, from + 499);
    if (error) throw new Error(error.message);
    people.push(...(data as typeof people));
    if (data.length < 500) break;
  }
  const active = new Map<string, number>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("fit_v3_jobs").select("investigator_id").eq("active", true).order("investigator_id").order("opportunity_id").range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data as Array<{ investigator_id: string }>) active.set(r.investigator_id, (active.get(r.investigator_id) ?? 0) + 1);
    if (data.length < 1000) break;
  }
  const { count: openNotices } = await db.from("fit_v3_inventory").select("*", { count: "exact", head: true }).eq("availability", "open").eq("copy_number", 1).eq("has_sections", true);

  const rows: Array<{ name: string; id: string; prospera: Record<string, string>; atlas: Record<string, string>; jobs: number }> = [];
  for (let i = 0; i < people.length; i += 6) {
    rows.push(
      ...(await Promise.all(
        people.slice(i, i + 6).map(async (p) => ({
          name: p.full_name,
          id: p.id,
          prospera: (await loadProsperaPublicRecords(db, p.id)).records,
          atlas: (await loadAtlasPublicRecords(db, p.id)).records,
          jobs: active.get(p.id) ?? 0,
        })),
      )),
    );
  }

  const has = (r: Record<string, string>) => Object.keys(r).length > 0;
  const both = rows.filter((r) => has(r.prospera) && has(r.atlas));
  const lose = rows.filter((r) => has(r.prospera) && !has(r.atlas));
  const gain = rows.filter((r) => !has(r.prospera) && has(r.atlas));
  const neither = rows.filter((r) => !has(r.prospera) && !has(r.atlas));
  const total = (side: "prospera" | "atlas") => rows.reduce((acc, r) => { const k = kinds(r[side]); return { P: acc.P + k.P, G: acc.G + k.G, T: acc.T + k.T }; }, { P: 0, G: 0, T: 0 });
  const [tp, ta] = [total("prospera"), total("atlas")];
  const sum = (list: typeof rows) => list.reduce((acc, r) => acc + r.jobs, 0);

  console.log("Grading records: Prospera's own tables against the copy of Atlas. Nothing is written and no model is called.\n");
  console.log(`Investigators (not archived):            ${n(rows.length)}`);
  console.log(`  with records today:                    ${n(rows.filter((r) => has(r.prospera)).length)}`);
  console.log(`  with records from Atlas:               ${n(rows.filter((r) => has(r.atlas)).length)}`);
  console.log(`  in both (their text changes):          ${n(both.length)}`);
  console.log(`  would lose every record:               ${n(lose.length)}   (not in Atlas, or nothing accepted there)`);
  console.log(`  would gain records:                    ${n(gain.length)}`);
  console.log(`  none either way:                       ${n(neither.length)}`);
  console.log(`\nRecord lines sent to grading            today      from Atlas`);
  console.log(`  papers (at most 100 a person)      ${n(tp.P).padStart(9)}   ${n(ta.P).padStart(11)}`);
  console.log(`  awards (at most 50)                ${n(tp.G).padStart(9)}   ${n(ta.G).padStart(11)}`);
  console.log(`  trials (at most 50)                ${n(tp.T).padStart(9)}   ${n(ta.T).padStart(11)}`);
  const pool = { today: poolSize(rows.filter((r) => has(r.prospera)).length), atlas: poolSize(rows.filter((r) => has(r.atlas)).length) };
  console.log(`\nGraded pairs in use today:               ${n(sum(rows))}`);
  console.log(`  for people whose text changes:         ${n(sum(both))}   (set aside, graded again)`);
  console.log(`  for people who lose every record:      ${n(sum(lose))}   (set aside, not graded again)`);
  console.log(`Open notices that are graded:            ${n(openNotices ?? 0)}`);
  console.log(`People shortlisted per notice:           ${pool.today} today, ${pool.atlas} from Atlas`);
  console.log(`Pairs to grade after a switch, about:    ${n((openNotices ?? 0) * pool.atlas)}   (open notices × shortlist)`);
  if (names) {
    for (const [title, list] of [["Would lose every record", lose], ["Would gain records", gain]] as const) {
      console.log(`\n${title} (${list.length}):`);
      for (const r of [...list].sort((a, b) => a.name.localeCompare(b.name))) console.log(`  ${r.name}  (${Object.keys(r.prospera).length} lines today, ${Object.keys(r.atlas).length} from Atlas, ${r.jobs} graded pairs)`);
    }
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
