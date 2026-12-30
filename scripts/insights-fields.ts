/**
 * How many people fall in each field of science? (Insights, step 7a)
 *
 *   npm run insights:fields
 *   npm run insights:fields -- --env ../../../.env.local   # from a worktree, name the settings file
 *
 * READ ONLY. It reads Prospera's copy of Atlas (`atlas_*`) and the MeSH
 * headings, places each person by the rule in
 * `src/lib/orbit/insights/fields.ts`, and prints counts. It writes nothing,
 * makes no model calls and never connects to Atlas. No person is named. The
 * only words printed from the data are community names, and the subject
 * headings of themes that no field holds, where two people or more have one.
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import type { AtlasPaper, AtlasPaperTheme, AtlasTheme } from "../src/lib/atlas-share/contract";
import { fetchMeshDescriptorRows } from "../src/lib/fit/classify/mesh-db";
import { foldMeshName } from "../src/lib/fit/topic/notice-mesh";
import { KEPT_SHELVES } from "../src/lib/orbit/insights/field-list";
import { checkFields, fieldsOfPerson, fieldsOfTheme, headingIndex, shelfNames, tallyFields } from "../src/lib/orbit/insights/fields";
import { FIELD_PAPERS, FIELD_YEARS, QUIET_PEOPLE, SHELF_PEOPLE, THIN_BENCH } from "../src/lib/orbit/insights/rules";
import { fetchAllRows } from "../src/lib/supabase/fetch-all-rows";

const args = process.argv.slice(2);
const envAt = args.indexOf("--env");
config({ path: envAt >= 0 ? args[envAt + 1] : ".env.local", quiet: true });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (.env.local, or --env <file>).");
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false } });

/** Every row of a table. A read that fails or is cut short stops the script: a count from part of the record would mislead. */
async function every<T>(table: string, columns: string, order: readonly string[]): Promise<T[]> {
  const { data, error, truncated } = await fetchAllRows<T>(async (from, to) => {
    let q = db.from(table).select(columns);
    for (const c of order) q = q.order(c, { ascending: true });
    const r = await q.range(from, to);
    return { data: r.data as T[] | null, error: r.error };
  });
  if (error || truncated) throw new Error(`${table} could not be read in full: ${error ?? "too many rows"}`);
  return data;
}

function byPerson<T extends { person_id: string }>(rows: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const list = out.get(r.person_id);
    if (list) list.push(r);
    else out.set(r.person_id, [r]);
  }
  return out;
}

async function main() {
  const [mesh, people, members, themes, paperThemes, papers, directory] = await Promise.all([
    fetchMeshDescriptorRows(db),
    every<{ person_id: string; investigator_id: string | null }>("atlas_people_summary", "person_id, investigator_id", ["person_id"]),
    every<{ person_id: string; community: string; community_name: string | null; left_community: boolean }>("atlas_community_members", "person_id, community, community_name, left_community", ["person_id", "community"]),
    every<AtlasTheme>("atlas_themes", "*", ["person_id", "community", "theme_index"]),
    every<AtlasPaperTheme>("atlas_paper_themes", "person_id, community, is_primary, pmid, theme_index, theme_subjects", ["person_id", "community", "pmid"]),
    every<AtlasPaper>("atlas_papers", "person_id, pmid, year, is_correction_notice, retracted", ["person_id", "pmid"]),
    db.from("investigators").select("id", { count: "exact", head: true }),
  ]);
  if (!people.length) throw new Error("The copy of Atlas has never been filled.");

  const moved = checkFields(mesh);
  if (moved.length) {
    console.log(`The list does not match the headings on file in ${moved.length} place${moved.length === 1 ? "" : "s"}. Counts below may be off:`);
    for (const m of moved) console.log(`  ${m.field}: ${m.tree} "${m.heading}" is now ${m.now ? `"${m.now}"` : "not there"}`);
    console.log("");
  }

  const index = headingIndex(mesh);
  const today = new Date().toISOString().slice(0, 10);
  const [themesOf, placesOf, papersOf, membersOf] = [byPerson(themes), byPerson(paperThemes), byPerson(papers), byPerson(members.filter((m) => !m.left_community))];
  const communities = Array.from(new Map(members.filter((m) => !m.left_community).map((m) => [m.community, m.community_name ?? m.community]))).sort((a, b) => a[1].localeCompare(b[1]));
  const placed = people.map(({ person_id: id }) => ({
    communities: (membersOf.get(id) ?? []).map((m) => m.community),
    fields: fieldsOfPerson({ id, themes: themesOf.get(id) ?? [], paperThemes: placesOf.get(id) ?? [], papers: papersOf.get(id) ?? [] }, today, index),
  }));
  const t = tallyFields(placed, communities.map(([id]) => id), shelfNames(mesh));

  console.log(`${t.people} people in Atlas. ${t.placed} are in at least one field.`);
  const linked = people.filter((p) => p.investigator_id).length;
  console.log(directory.error || directory.count == null ? "Prospera's directory could not be counted." : `Prospera's directory holds ${directory.count}. ${directory.count - linked} of them are not in Atlas, so they have no field.`);
  console.log(`Not placed: ${t.why.no_field} whose themes match no field, ${t.why.few_recent} with fewer than ${FIELD_PAPERS} papers there in ${FIELD_YEARS} years, ${t.why.no_themes} with no themes.`);
  console.log(`Fields each: ${Array.from(t.spread).sort((a, b) => a[0] - b[0]).map(([n, k]) => `${k} in ${n}`).join(", ") || "none"}.`);

  const names = communities.map(([, name]) => name);
  console.log(`\nPeople in each field, in all and by community. A person can be in several.\n`);
  names.forEach((name, i) => console.log(`  [${i + 1}] ${name}`));
  console.log(`\n  ${"Field".padEnd(48)}${"All".padStart(5)}${names.map((_, i) => `[${i + 1}]`.padStart(6)).join("")}`);
  const NOTE = { nobody: "nobody", thin: `thin (${THIN_BENCH} or fewer)`, full: `${QUIET_PEOPLE} or more`, between: "" };
  for (const r of t.rows.filter((x) => !x.field.startsWith("mesh:"))) console.log(`  ${r.name.padEnd(48)}${String(r.people).padStart(5)}${r.by.map((n) => String(n).padStart(6)).join("")}   ${NOTE[r.size]}`);
  const grown = t.rows.filter((x) => x.field.startsWith("mesh:"));
  if (grown.length) {
    console.log(`\n  Shelves the vocabulary names, for medical work outside the list:`);
    for (const r of grown) console.log(`  ${r.name.padEnd(48)}${String(r.people).padStart(5)}${r.by.map((n) => String(n).padStart(6)).join("")}   ${r.field in KEPT_SHELVES ? "kept" : r.people >= SHELF_PEOPLE ? "keep, rename or merge?" : ""}`);
  }

  const own = themes.filter((x) => x.is_primary && !x.is_other);
  const homeless = own.filter((x) => !fieldsOfTheme(x, index).length);
  const who = new Map<string, Set<string>>();
  for (const x of homeless) who.set(x.name, (who.get(x.name) ?? new Set()).add(x.person_id));
  const shared = Array.from(who).map(([name, ids]) => [name, ids.size] as const).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  console.log(`\n${homeless.length} of ${own.length} themes belong to no field. ${own.filter((x) => !index.has(foldMeshName(x.name))).length} have a name that is not a heading on file.`);
  if (shared.length) console.log(`The ones two people or more have, with how many people:\n${shared.slice(0, 40).map(([name, n]) => `  ${name}: ${n}`).join("\n")}`);
  console.log("\nNothing was written.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
