/**
 * Do the Atlas-style People pages build for everyone Atlas holds?
 *
 *   npm run orbit:people-check                 # the first 20 people
 *   npm run orbit:people-check -- --all        # everyone
 *   npm run orbit:people-check -- --env ../../../.env.local   # from a worktree, name the settings file
 *
 * READ ONLY. It reads Prospera's copy of Atlas (`atlas_*`) through the same
 * functions the pages call, builds each person's page in memory and prints
 * counts. It writes nothing, never connects to Atlas, makes no model calls,
 * and prints no names: one numbered line a person, and totals.
 *
 * It then works out the Connections maps from the same copy, as the pages
 * do, and prints their size: how many people, connections and groups.
 *
 * What to look for: every person "ready", the page's paper count equal to
 * the list's, no person without themes who has papers, and everyone with a
 * page standing on the map.
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { readAtlasNetworkRows } from "../src/lib/atlas-share/people";
import { netInputFromAtlas } from "../src/lib/orbit/connections/from-atlas";
import { buildPack } from "../src/lib/orbit/connections/pack";
import { readAtlasList, readAtlasRecord } from "../src/lib/orbit/people/atlas-source";
import { buildResearch } from "../src/lib/orbit/people/research";

const args = process.argv.slice(2);
const after = (name: string): string | null => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] && !args[i + 1]!.startsWith("--") ? args[i + 1]! : null;
};
config({ path: after("--env") ?? ".env.local", quiet: true });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (.env.local, or --env <file>).");
  process.exit(1);
}

async function main() {
  const db = createClient(url!, key!, { auth: { persistSession: false } });
  const today = new Date().toISOString().slice(0, 10);
  const list = await readAtlasList(db, today);
  if (!list) {
    console.log("The copy of Atlas could not be read, or has never been filled.");
    process.exit(1);
  }
  const ids = Array.from(list.keys());
  const tones: Record<string, number> = {};
  for (const r of Array.from(list.values())) tones[r.runway.tone] = (tones[r.runway.tone] ?? 0) + 1;
  console.log(`List: ${ids.length} people with a Prospera record.`);
  console.log(`  no themes: ${Array.from(list.values()).filter((r) => !r.themes.length).length} · awards not loaded: ${Array.from(list.values()).filter((r) => r.grants == null).length} · trials not loaded: ${Array.from(list.values()).filter((r) => r.trials == null).length}`);
  console.log(`  runway: ${Object.entries(tones).map(([k, n]) => `${k} ${n}`).join(" · ")}`);

  const some = args.includes("--all") ? ids : ids.slice(0, 20);
  console.log(`\nPages: building ${some.length} of ${ids.length}.`);
  console.log("  #  state        papers list  themes  ungrouped  awards  trials  ms");
  const problems: string[] = [];
  let n = 0;
  for (const id of some) {
    n++;
    const started = Date.now();
    const answer = await readAtlasRecord(db, id);
    const ms = Date.now() - started;
    if (answer.state !== "ready") {
      console.log(`${String(n).padStart(3)}  ${answer.state}`);
      problems.push(`#${n}: ${answer.state}`);
      continue;
    }
    const { record } = answer;
    buildResearch({ id, name: answer.name ?? "Name not on file", today, record });
    const papers = record.papers.length;
    const listed = list.get(id)!.papers;
    const ungrouped = record.papers.filter((p) => p.k < 0).length;
    const cell = (v: number | string | null, w: number) => String(v ?? "not loaded").padStart(w);
    console.log(`${String(n).padStart(3)}  ready       ${cell(papers, 7)}${cell(listed, 5)}${cell(record.themes.length, 8)}${cell(ungrouped, 11)}${cell(record.grants?.length ?? null, 8)}${cell(record.trials?.length ?? null, 8)}${cell(ms, 5)}`);
    if (papers !== listed) problems.push(`#${n}: the page counts ${papers} papers and the list ${listed}`);
    if (papers && !record.themes.length) problems.push(`#${n}: papers and no themes`);
  }

  // The Connections maps: one pack of facts for everyone, worked out from the same copy the pages read.
  const started = Date.now();
  const rows = await readAtlasNetworkRows(db);
  if (!rows) {
    console.log("\nConnections maps: the copy could not be read.");
    problems.push("the Connections maps could not be worked out");
  } else {
    const read = Date.now() - started;
    const pack = buildPack(netInputFromAtlas({ ...rows, resultsDate: rows.asOf.resultsDate }), { generation: rows.asOf.generation, resultsDate: rows.asOf.resultsDate });
    const kinds = [0, 0, 0];
    for (const tie of pack.ties) kinds[tie[2]]! += 1;
    const joined = new Set<number>();
    for (const tie of pack.ties) joined.add(tie[0]).add(tie[1]);
    const onMap = new Set(pack.people.map((p) => p[2]).filter(Boolean));
    const missing = ids.filter((id) => !onMap.has(id)).length;
    console.log(`\nConnections maps: ${pack.people.length} people, ${joined.size} of them with a connection.`);
    console.log(`  connections: ${pack.ties.length} (papers together ${kinds[0]} · an NIH project and no joint paper ${kinds[1]} · a trial and no joint paper ${kinds[2]})`);
    console.log(`  shared subjects and no joint paper: ${pack.shared.length} pairs`);
    console.log(`  collaboration groups: ${pack.groups.G.length} (sizes ${pack.groups.G.map((g) => g[0].length).join(", ")}) · in no group: ${pack.groups.loose.filter(Boolean).length}`);
    console.log(`  lines drawn for each person before more are asked for: ${pack.k0}`);
    console.log(`  read ${read} ms · worked out ${Date.now() - started - read} ms · sent to the browser as ${Math.round(JSON.stringify(pack).length / 1024)} KB before compression`);
    if (missing) problems.push(`${missing} of ${ids.length} people with a page are not on the map`);
  }
  console.log(problems.length ? `\n${problems.length} to look at:\n  ${problems.join("\n  ")}` : "\nNothing to look at: every page built, and every count agrees with the list.");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
