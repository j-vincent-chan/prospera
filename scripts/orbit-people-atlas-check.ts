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
 * What to look for: every person "ready", the page's paper count equal to
 * the list's, and no person without themes who has papers.
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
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
  console.log("  #  state        papers list  themes  ungrouped  awards  trials  map  with  suggested  ms");
  const links = { mayOpen: () => true, hrefOf: (id: string) => `/orbit/people/${id}?tab=connections` };
  const problems: string[] = [];
  let n = 0;
  for (const id of some) {
    n++;
    const started = Date.now();
    const answer = await readAtlasRecord(db, id, links);
    const ms = Date.now() - started;
    if (answer.state !== "ready") {
      console.log(`${String(n).padStart(3)}  ${answer.state}`);
      problems.push(`#${n}: ${answer.state}`);
      continue;
    }
    const { record } = answer;
    const view = buildResearch({ id, name: answer.name ?? "Name not on file", today, record });
    const papers = record.papers.length;
    const listed = list.get(id)!.papers;
    const ungrouped = record.papers.filter((p) => p.k < 0).length;
    const cell = (v: number | string | null, w: number) => String(v ?? "not loaded").padStart(w);
    console.log(`${String(n).padStart(3)}  ready       ${cell(papers, 7)}${cell(listed, 5)}${cell(record.themes.length, 8)}${cell(ungrouped, 11)}${cell(record.grants?.length ?? null, 8)}${cell(record.trials?.length ?? null, 8)}${cell(record.net ? record.net.net.people.length : "none", 5)}${cell(view.connections.core.length, 6)}${cell(view.connections.fresh.length, 11)}${cell(ms, 5)}`);
    if (papers !== listed) problems.push(`#${n}: the page counts ${papers} papers and the list ${listed}`);
    if (papers && !record.themes.length) problems.push(`#${n}: papers and no themes`);
    if (!record.net) problems.push(`#${n}: not on the map`);
  }
  console.log(problems.length ? `\n${problems.length} to look at:\n  ${problems.join("\n  ")}` : "\nNothing to look at: every page built, and every count agrees with the list.");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
