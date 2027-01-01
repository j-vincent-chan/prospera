/**
 * Which Prospera investigator is each Atlas person?
 *
 *   npm run atlas:link                                    # DRY RUN: prints who would be linked, who is ambiguous and who is unmatched
 *   npm run atlas:link -- --apply                         # stores the links that are certain (the daily sync does the same)
 *   npm run atlas:link -- --set <person_id> <investigator id>   # link one Atlas person by hand
 *   npm run atlas:link -- --unset <person_id>             # remove one link
 *   npm run atlas:link -- --new <person_id>               # make a Prospera record for an Atlas person held for a decision
 *   npm run atlas:link -- --prospera-only                 # also list Prospera investigators no Atlas person is tied to
 *   npm run atlas:link -- --atlas-file people.json        # dry run against a saved list of Atlas people instead of the copy
 *
 * The rule, in order: the same ORCID iD, else the same UCSF Profiles page,
 * else the same name when nobody else in either list has it. Anything that
 * does not point one way is listed for a person to settle and is never
 * linked automatically. A link, once made, is not changed by a later run.
 *
 * Reads Prospera's copy of Atlas (`atlas_investigators`) and Prospera's
 * `investigators`. It never connects to Atlas, makes no model calls and
 * creates a person only with --new. New links also check for a missing
 * dated Fit profile. Unlinking never deletes a grading record.
 */
import { readFileSync } from "node:fs";
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { supabaseCopyStore } from "../src/lib/atlas-share/copy-store";
import { linkPeople, linkSummary, type AtlasPerson, type Unsettled } from "../src/lib/atlas-share/link";
import { planNewPeople } from "../src/lib/atlas-share/new-people";
import { afterInvestigatorAdd } from "../src/lib/fit/v3/profile-gaps";

config({ path: ".env.local", quiet: true });

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const after = (name: string, offset = 1): string | null => {
  const i = args.indexOf(name);
  const value = i >= 0 ? args[i + offset] : undefined;
  return value && !value.startsWith("--") ? value : null;
};

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (.env.local).");
  process.exit(1);
}

function printUnsettled(title: string, list: Unsettled[]) {
  if (!list.length) return;
  console.log(`\n${title} (${list.length})`);
  for (const u of list) {
    console.log(`  ${u.person_id.padEnd(22)} ${u.name ?? "(no name)"}`);
    console.log(`      ${u.reason}`);
    for (const c of u.candidates) console.log(`      ${c.why}: ${c.name}  ${c.id}`);
  }
}

function atlasPeopleFrom(path: string): AtlasPerson[] {
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(parsed)) throw new Error("--atlas-file expects a JSON list of { person_id, name, orcid, profile_url }");
  return parsed.map((p) => {
    const r = p as Record<string, unknown>;
    if (typeof r.person_id !== "string") throw new Error("--atlas-file: every entry needs a person_id");
    const text = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
    return { person_id: r.person_id, name: text(r.name), orcid: text(r.orcid), profile_url: text(r.profile_url) };
  });
}

async function main() {
  const db = createClient(url!, key!, { auth: { persistSession: false } });
  const store = supabaseCopyStore(db);

  if (flag("--unset")) {
    const personId = after("--unset");
    if (!personId) throw new Error("--unset expects an Atlas person_id");
    const { error, count } = await db.from("atlas_person_links").delete({ count: "exact" }).eq("person_id", personId);
    if (error) throw new Error(error.message);
    console.log(count ? `Removed the link for ${personId}.` : `There was no link for ${personId}.`);
    return;
  }

  if (flag("--set")) {
    const personId = after("--set");
    const investigatorId = after("--set", 2);
    if (!personId || !investigatorId) throw new Error("--set expects an Atlas person_id and a Prospera investigator id");
    const [atlas, prospera] = await Promise.all([store.readAtlasPeople(), store.readProsperaPeople()]);
    const person = atlas.find((a) => a.person_id === personId);
    const investigator = prospera.find((p) => p.id === investigatorId);
    if (!person) throw new Error(`${personId} is not in Prospera's copy of Atlas.`);
    if (!investigator) throw new Error(`${investigatorId} is not a Prospera investigator (or is archived).`);
    const { error } = await db.from("atlas_person_links").upsert({ person_id: personId, investigator_id: investigatorId, method: "manual", detail: "Linked by hand", linked_at: new Date().toISOString() }, { onConflict: "person_id" });
    if (error) throw new Error(/atlas_person_links_investigator_id_key|duplicate key/i.test(error.message) ? `${investigator.full_name} is already linked to another Atlas person. Remove that link first (--unset).` : error.message);
    console.log(`Linked ${person.name ?? personId} (Atlas ${personId}) to ${investigator.full_name} (Prospera ${investigatorId}).`);
    await afterInvestigatorAdd(db, [investigatorId]);
    return;
  }

  if (flag("--new")) {
    // A person's decision that this Atlas person is nobody Prospera already has: make their record.
    const personId = after("--new");
    if (!personId) throw new Error("--new expects an Atlas person_id");
    const [atlas, prospera, links] = await Promise.all([store.readAtlasPeople(), store.readProsperaPeople(), store.readLinks()]);
    const person = atlas.find((a) => a.person_id === personId);
    if (!person) throw new Error(`${personId} is not in Prospera's copy of Atlas.`);
    if (links.some((l) => l.person_id === personId)) throw new Error(`${person.name ?? personId} is already linked. Remove that link first (--unset).`);
    const context = await store.readNewPeopleContext([personId]);
    // No candidates are passed: the person running this has ruled them out.
    const plan = planNewPeople([{ ...person, reason: "", candidates: [] }], context.details, context.communities, prospera);
    const made = plan.create[0];
    if (!made) throw new Error(plan.held[0]?.reason ?? "No record could be planned.");
    const id = await store.createPerson(made);
    await afterInvestigatorAdd(db, [id]);
    console.log(`Made a Prospera record for ${made.name} (Atlas ${personId}): ${id}.`);
    return;
  }

  const file = after("--atlas-file");
  const apply = flag("--apply");
  if (file && apply) throw new Error("--atlas-file is a preview only; it cannot be used with --apply.");

  const [atlas, prospera, existing] = await Promise.all([file ? Promise.resolve(atlasPeopleFrom(file)) : store.readAtlasPeople(), store.readProsperaPeople(), file ? store.readLinks().catch(() => []) : store.readLinks()]);
  const report = linkPeople(atlas, prospera, existing);

  console.log(`${apply ? "Linking Atlas people to Prospera investigators · APPLYING." : "Linking Atlas people to Prospera investigators · DRY RUN. Nothing is written."}`);
  console.log(`${atlas.length} Atlas people${file ? ` (from ${file})` : ""}, ${prospera.length} Prospera investigators, ${existing.length} links on file.`);
  console.log(linkSummary(report));

  const by = { orcid: 0, profile_url: 0, name: 0 };
  for (const p of report.proposed) by[p.method] += 1;
  if (report.proposed.length) {
    console.log(`\nNew links (${report.proposed.length}): ${by.orcid} by ORCID iD, ${by.profile_url} by Profiles page, ${by.name} by name`);
    for (const p of report.proposed.filter((x) => x.method !== "orcid" || flag("--verbose"))) {
      console.log(`  ${p.person_id.padEnd(22)} ${(p.atlasName ?? "(no name)").padEnd(30)} → ${p.prosperaName}  [${p.method}]`);
    }
    if (by.orcid && !flag("--verbose")) console.log(`  (the ${by.orcid} ORCID matches are not listed; add --verbose to see them)`);
  }
  printUnsettled("Ambiguous: more than one answer, or the two records disagree", report.ambiguous);
  printUnsettled("Unmatched: no Prospera investigator fits", report.unmatched);
  if (report.broken.length) {
    console.log(`\nLinks to a Prospera investigator who is gone (${report.broken.length})`);
    for (const b of report.broken) console.log(`  ${b.person_id.padEnd(22)} ${b.name ?? "(no name)"}  was ${b.investigator_id}`);
  }
  console.log(`\nProspera investigators no Atlas person is tied to: ${report.prosperaOnly.length}`);
  if (flag("--prospera-only")) for (const p of report.prosperaOnly) console.log(`  ${p.name}  ${p.id}`);

  if (apply) {
    await store.insertLinks(report.proposed);
    await afterInvestigatorAdd(db, report.proposed.map((link) => link.investigator_id));
    console.log(`\nStored ${report.proposed.length} new link${report.proposed.length === 1 ? "" : "s"}.`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
