/**
 * Plain-English readings for Orbit's Evidence panel (src/lib/fit/v3/reader.ts).
 *
 * A reading is written from one stored Fit-v3 answer through a browser chat,
 * so it costs nothing against the matching budget. This script prepares the
 * requests and takes the replies back. It never calls a model.
 *
 * A reading is shown only in the Evidence panel of a notice's page, and the
 * page lists only the people Prospera puts forward for that notice: the pairs
 * that pass the eligibility check, on a notice that is not a parent
 * announcement, for a person still in the directory, and of the possible
 * leads only the best few on each notice. `plan` and `prompts` work on those
 * pairs alone. A grade by itself is not enough: a close fit on
 * the science who is held back on eligibility is on no notice page, so a
 * reading written for that pair could not be opened.
 *
 *   npx tsx scripts/fit-v3-readings.ts plan
 *       READ ONLY. How many pairs a notice page can list have a reading for
 *       the answer on file, and how many do not.
 *
 *   npx tsx scripts/fit-v3-readings.ts prompts <folder> [--limit N] [--tier strong|moderate|exploratory] [--opportunity <id>] [--pairs <file.json>]
 *       READ ONLY on the database. Writes one request file for each listed
 *       pair that lacks a current reading into <folder>/prompts/, and
 *       <folder>/manifest.json saying which pair each file is. --tier keeps
 *       one grade. --pairs takes a JSON list of
 *       { investigator_id, opportunity_id } and writes those pairs whether or
 *       not they have a reading, leaving out any that no notice page lists. A
 *       request holds the answer, the records it cites and the notice's
 *       title: no name and no notice text.
 *
 *   npx tsx scripts/fit-v3-readings.ts accept <folder> [--apply]
 *       Reads <folder>/answers/<id>.json ({ raw, label }) or <id>.txt, checks
 *       each reply against the answer on file now, and prints the result.
 *       Nothing is written without --apply. With it, each reading that passed
 *       every check is saved to fit_v3_readings; one that failed is left out,
 *       and the panel goes on showing the assessment for that pair. A reply
 *       is still saved if its pair has been held back since the request was
 *       written: it is shown again if the pair is put forward later.
 *
 * Keep <folder> outside the repository: the manifest holds ids, and the
 * repository is public.
 */
import { config } from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resultTable } from "../src/lib/fit/flag";
import { compareFitRows } from "../src/lib/fit/results";
import type { Tier } from "../src/lib/fit/types";
import { capExploratory, EXPLORATORY_CAP } from "../src/lib/review/queue";
import { readingProtocol, type StoredAnswer } from "../src/lib/fit/v3/reader";
import { acceptReading, readingKey, readingPrompt, readingRow, type StoredReading } from "../src/lib/fit/v3/readings";

config({ path: ".env.local", quiet: true });
const IN_RANGE = ["strong", "moderate", "exploratory"];
/** Every graded pair, put forward or not. */
const GRADED = "fit_v3_results";
/** The pairs a notice page lists: the table the page itself reads (`loadNoticeFit`). */
const LISTED = resultTable("fit-v3");
type Pair = { investigator_id: string; opportunity_id: string };
type Stored = Pair & { tier: string; answer: StoredAnswer; citations: Record<string, string> };

const arg = (name: string) => {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const client = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed in .env.local");
  return createClient(url, key, { auth: { persistSession: false } });
};

const stored = (r: { investigator_id: string; opportunity_id: string; tier: string; components: unknown }): Stored | null => {
  const v = (r.components as { v3?: { answer?: StoredAnswer; citations?: Record<string, string> } } | null)?.v3;
  // A reading is written for the grade on show. A person's ruling can differ from the answer's own grade, and then there is none.
  if (!v?.answer || typeof v.answer.grade !== "string" || v.answer.grade.toLowerCase() !== r.tier) return null;
  return { investigator_id: r.investigator_id, opportunity_id: r.opportunity_id, tier: r.tier, answer: v.answer, citations: v.citations ?? {} };
};

/** People taken out of the directory. A notice page drops them, so no reading is written for them. */
async function archived(db: SupabaseClient): Promise<Set<string>> {
  const out = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("investigators").select("id").not("archived_at", "is", null).order("id").range(from, from + 999);
    if (error) throw Error(error.message);
    for (const r of data ?? []) out.add(r.id);
    if ((data ?? []).length < 1000) return out;
  }
}

type Row = { investigator_id: string; opportunity_id: string; tier: Tier; score: number; eligibility_priority?: number; components: unknown };

/**
 * Every pair a notice page can list, with the answer on file.
 *
 * It follows the page (`loadNoticeFit`): the rows put forward, less the people
 * no longer in the directory, in the page's own order on each notice, and of
 * the possible leads only as many as the page shows a viewer who has them
 * switched on.
 */
async function listed(db: SupabaseClient, opportunity?: string): Promise<Stored[]> {
  const gone = await archived(db);
  const byNotice = new Map<string, Row[]>();
  for (let from = 0; ; from += 500) {
    let q = db.from(LISTED).select("investigator_id, opportunity_id, tier, score, eligibility_priority, components").in("tier", IN_RANGE).order("opportunity_id").order("investigator_id").range(from, from + 499);
    if (opportunity) q = q.eq("opportunity_id", opportunity);
    const { data, error } = await q;
    if (error) throw Error(error.message);
    for (const r of data ?? []) if (!gone.has(r.investigator_id)) byNotice.set(r.opportunity_id, [...(byNotice.get(r.opportunity_id) ?? []), { ...r, eligibility_priority: r.eligibility_priority ?? undefined } as Row]);
    if ((data ?? []).length < 500) break;
  }
  const out: Stored[] = [];
  for (const rows of byNotice.values())
    for (const r of capExploratory(rows.sort((a, b) => compareFitRows<Row>(a, b, (x) => x.investigator_id)), EXPLORATORY_CAP)) {
      const s = stored(r);
      if (s) out.push(s);
    }
  return out;
}

/** One graded pair's answer on file, put forward or not. `accept` uses it, so a reply is still saved if its pair has been held back since. */
async function one(db: SupabaseClient, p: Pair): Promise<Stored | null> {
  const { data, error } = await db.from(GRADED).select("investigator_id, opportunity_id, tier, components").eq("investigator_id", p.investigator_id).eq("opportunity_id", p.opportunity_id).maybeSingle();
  if (error) throw Error(error.message);
  return data && IN_RANGE.includes(data.tier) ? stored(data) : null;
}

/** The key of the reading on file for each pair. Empty on a database without the table. */
async function onFile(db: SupabaseClient): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("fit_v3_readings").select("investigator_id, opportunity_id, of").range(from, from + 999);
    if (error) {
      console.log("No readings could be read (" + error.message + "). Treating every pair as without one.");
      return out;
    }
    for (const r of data ?? []) out.set(r.investigator_id + " " + r.opportunity_id, r.of);
    if ((data ?? []).length < 1000) return out;
  }
}

const current = (have: Map<string, string>, s: Stored) => have.get(s.investigator_id + " " + s.opportunity_id) === readingKey(s.answer, s.citations);

async function plan() {
  const db = client();
  const [pairs, have] = await Promise.all([listed(db, arg("opportunity")), onFile(db)]);
  const by = (tier: string) => pairs.filter((p) => p.tier === tier);
  console.log("Instructions:", readingProtocol);
  console.log("Pairs a notice page can list. A pair held back on eligibility, on a parent announcement, or for a person no longer in the directory is not counted.");
  for (const tier of IN_RANGE) {
    const all = by(tier);
    console.log(`${tier}: ${all.length} pairs | with a reading for the answer on file ${all.filter((p) => current(have, p)).length} | without ${all.filter((p) => !current(have, p)).length}`);
  }
  console.log(`exploratory pairs are listed only for a viewer who has possible leads switched on, and only the best ${EXPLORATORY_CAP} on each notice. Those are the ones counted.`);
  console.log(`total without a current reading: ${pairs.filter((p) => !current(have, p)).length} (one browser chat each)`);
}

async function prompts(folder: string) {
  const db = client();
  const list = arg("pairs");
  const tier = arg("tier");
  if (tier && !IN_RANGE.includes(tier)) throw Error("--tier takes " + IN_RANGE.join(", "));
  let pairs: Stored[];
  if (list) {
    const wanted = JSON.parse(readFileSync(list, "utf8")) as Pair[];
    const on = new Map((await listed(db)).map((s) => [s.investigator_id + " " + s.opportunity_id, s] as const));
    pairs = [];
    for (const p of wanted) {
      const s = on.get(p.investigator_id + " " + p.opportunity_id);
      if (s) pairs.push(s);
      else console.log("left out, no notice page lists this pair or it has no answer for the grade on show:", p.investigator_id.slice(0, 8), p.opportunity_id.slice(0, 8));
    }
  } else {
    const have = await onFile(db);
    pairs = (await listed(db, arg("opportunity"))).filter((p) => !current(have, p));
  }
  if (tier) pairs = pairs.filter((p) => p.tier === tier);
  const limit = Number(arg("limit") ?? pairs.length);
  pairs = pairs.slice(0, Number.isFinite(limit) && limit > 0 ? limit : pairs.length);

  const ids = Array.from(new Set(pairs.map((p) => p.opportunity_id)));
  const titles = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db.from("funding_opportunities").select("id, title").in("id", ids.slice(i, i + 200));
    if (error) throw Error(error.message);
    for (const r of data ?? []) titles.set(r.id, r.title);
  }
  mkdirSync(folder + "/prompts", { recursive: true });
  mkdirSync(folder + "/answers", { recursive: true });
  const manifest = pairs.map((p, i) => {
    const id = "pair-" + String(i + 1).padStart(String(pairs.length).length < 2 ? 2 : String(pairs.length).length, "0");
    const { of, prompt } = readingPrompt(p.answer, p.citations, titles.get(p.opportunity_id) ?? "");
    writeFileSync(`${folder}/prompts/${id}.txt`, prompt);
    return { id, investigator_id: p.investigator_id, opportunity_id: p.opportunity_id, of, tier: p.tier };
  });
  writeFileSync(folder + "/manifest.json", JSON.stringify({ protocol: readingProtocol, pairs: manifest }, null, 1));
  console.log(`request files written: ${manifest.length} in ${folder}/prompts/ (instructions ${readingProtocol})`);
}

async function accept(folder: string) {
  const apply = process.argv.includes("--apply");
  const db = client();
  const manifest = JSON.parse(readFileSync(folder + "/manifest.json", "utf8")) as { protocol: string; pairs: Array<Pair & { id: string; of: string }> };
  if (manifest.protocol !== readingProtocol) throw Error(`These requests were written under ${manifest.protocol}; the instructions are now ${readingProtocol}. Write the requests again.`);
  const rows: StoredReading[] = [];
  const failed: string[] = [];
  let missing = 0;
  for (const m of manifest.pairs) {
    const json = `${folder}/answers/${m.id}.json`,
      txt = `${folder}/answers/${m.id}.txt`;
    if (!existsSync(json) && !existsSync(txt)) {
      missing++;
      continue;
    }
    const got = existsSync(json) ? (JSON.parse(readFileSync(json, "utf8")) as { raw: string; label?: string }) : { raw: readFileSync(txt, "utf8"), label: arg("model") };
    const model = (got.label ?? "").replace(/^Model:\s*/i, "").trim();
    try {
      if (!model) throw Error("The reply does not say which model wrote it. Pass --model.");
      const s = await one(db, m);
      if (!s) throw Error("The pair is no longer in range.");
      if (readingKey(s.answer, s.citations) !== m.of) throw Error("The answer on file has changed since the request was written.");
      rows.push(readingRow(m, s.answer, s.citations, acceptReading(s.answer, s.citations, got.raw), "Claude " + model + " (browser)"));
    } catch (e) {
      failed.push(`${m.id}: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
    }
  }
  console.log(`replies: ${rows.length + failed.length} of ${manifest.pairs.length} | passed every check ${rows.length} | left out ${failed.length} | no reply yet ${missing}`);
  for (const f of failed) console.log(" -", f);
  if (!apply) return console.log("Nothing was written. Run again with --apply to save the readings that passed.");
  for (let i = 0; i < rows.length; i += 100) {
    const { error } = await db.from("fit_v3_readings").upsert(rows.slice(i, i + 100), { onConflict: "investigator_id,opportunity_id" });
    if (error) throw Error(error.message);
  }
  console.log(`saved: ${rows.length} readings`);
}

const [cmd, folder] = process.argv.slice(2);
(cmd === "plan" ? plan() : cmd === "prompts" && folder ? prompts(folder) : cmd === "accept" && folder ? accept(folder) : Promise.reject(Error("plan | prompts <folder> | accept <folder> [--apply]"))).catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
