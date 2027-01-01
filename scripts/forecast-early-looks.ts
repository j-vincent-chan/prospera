/**
 * Early looks at forecast notices (src/lib/fit/v3/early-look.ts).
 *
 * An early look is one of the four grade words and one sentence, made from a
 * forecast's short summary, for the people the grading's own shortlist would
 * pick. It is collected through browser chats, so it costs nothing against
 * the matching budget. This script takes the replies back and checks them.
 * It never calls a model.
 *
 *   npx tsx scripts/forecast-early-looks.ts plan
 *       READ ONLY. How many forecasts the catalog lists, how many early
 *       looks are on file by grade, and how many of those are stale: made
 *       from a summary the sponsor has since revised, or for a notice that is
 *       no longer a forecast.
 *
 *   npx tsx scripts/forecast-early-looks.ts accept <folder> [--apply]
 *       Reads <folder>/manifest.json and <folder>/answers/<batch>.json
 *       ({ raw, label }), checks each reply against what its request asked,
 *       and prints the result. Nothing is written without --apply. With it,
 *       each early look that passed every check is saved to
 *       forecast_early_looks. A reply that fails a check is left out whole.
 *       A pair is left out when its notice is no longer a forecast, when the
 *       sponsor has revised the summary since the request was written, when
 *       the person is no longer in the directory, or when the sentence names
 *       the person.
 *
 * The manifest: { protocol, batches: [{ name, token, pairs: [{ id,
 * investigator_id, opportunity_id, notice_key, person_key, again? }] }] }.
 * A pair marked `again` was asked a second time as a check on the reader: its
 * reply is verified and not saved.
 *
 * Keep <folder> outside the repository: the manifest holds ids, and the
 * repository is public.
 */
import { config } from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { checkEarlyLooks, EARLY_GRADES, earlyLookKey, earlyLookProtocol, earlyLookRow, namesPerson, noticeText, type EarlyManifest, type EarlyPair, type StoredEarlyLook } from "../src/lib/fit/v3/early-look";

config({ path: ".env.local", quiet: true });
const TABLE = "forecast_early_looks";

const client = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed in .env.local");
  return createClient(url, key, { auth: { persistSession: false } });
};

/** The forecasts the catalog lists now, by id. */
async function forecasts(db: SupabaseClient): Promise<Set<string>> {
  const out = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("funding_catalog").select("id").eq("availability", "forecasted").order("id").range(from, from + 999);
    if (error) throw Error(error.message);
    for (const r of data ?? []) out.add(r.id);
    if ((data ?? []).length < 1000) return out;
  }
}

/** The key of each notice's summary as it reads today. */
async function noticeKeys(db: SupabaseClient, ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 50) {
    const { data, error } = await db
      .from("funding_opportunities")
      .select("id, title, agency, description")
      .in("id", ids.slice(i, i + 50));
    if (error) throw Error(error.message);
    for (const r of data ?? []) out.set(r.id, earlyLookKey(noticeText(r)));
  }
  return out;
}

/** The people still in the directory, with the name a sentence must not carry. */
async function people(db: SupabaseClient, ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db
      .from("investigators")
      .select("id, full_name")
      .in("id", ids.slice(i, i + 100))
      .is("archived_at", null);
    if (error) throw Error(error.message);
    for (const r of data ?? []) out.set(r.id, r.full_name ?? "");
  }
  return out;
}

async function plan() {
  const db = client();
  const listed = await forecasts(db);
  console.log("Instructions:", earlyLookProtocol);
  console.log(`forecasts the catalog lists: ${listed.size}`);
  const rows: Array<Pick<StoredEarlyLook, "opportunity_id" | "grade" | "notice_key">> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from(TABLE)
      .select("opportunity_id, grade, notice_key")
      .order("opportunity_id")
      .order("investigator_id")
      .range(from, from + 999);
    if (error) return console.log(`No early looks could be read (${error.message}). The table may not be there yet.`);
    rows.push(...((data ?? []) as typeof rows));
    if ((data ?? []).length < 1000) break;
  }
  const now = await noticeKeys(db, Array.from(new Set(rows.map((r) => r.opportunity_id))));
  const gone = rows.filter((r) => !listed.has(r.opportunity_id));
  const revised = rows.filter((r) => listed.has(r.opportunity_id) && now.get(r.opportunity_id) !== r.notice_key);
  console.log(`early looks on file: ${rows.length}, on ${new Set(rows.map((r) => r.opportunity_id)).size} notices`);
  for (const g of EARLY_GRADES) console.log(`  ${g}: ${rows.filter((r) => r.grade === g).length}`);
  console.log(`for a notice that is no longer a forecast: ${gone.length}`);
  console.log(`made from a summary the sponsor has since revised: ${revised.length}`);
  console.log(`forecasts with no early look: ${Array.from(listed).filter((id) => !now.has(id)).length}`);
}

async function accept(folder: string) {
  const apply = process.argv.includes("--apply");
  const db = client();
  const manifest = JSON.parse(readFileSync(folder + "/manifest.json", "utf8")) as EarlyManifest;
  if (manifest.protocol !== earlyLookProtocol) throw Error(`These requests were written under ${manifest.protocol}; the instructions are now ${earlyLookProtocol}. Write the requests again.`);

  // ---- Each reply against what its request asked
  const passed: Array<{ pair: EarlyPair; answer: ReturnType<typeof checkEarlyLooks>[number]; model: string }> = [];
  const turned: string[] = [];
  let missing = 0,
    checkedOnly = 0;
  for (const batch of manifest.batches) {
    const file = `${folder}/answers/${batch.name}.json`;
    if (!existsSync(file)) {
      missing++;
      continue;
    }
    try {
      const got = JSON.parse(readFileSync(file, "utf8")) as { raw: string; label?: string };
      const model = (got.label ?? "").replace(/^Model:\s*/i, "").trim();
      if (!model) throw Error("The reply does not say which model gave it.");
      const byId = new Map(checkEarlyLooks(batch, got.raw).map((a) => [a.id, a] as const));
      for (const pair of batch.pairs) {
        if (pair.again) checkedOnly++;
        else passed.push({ pair, answer: byId.get(pair.id)!, model: "Claude " + model + " (browser)" });
      }
    } catch (e) {
      turned.push(`${batch.name}: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`);
    }
  }

  // ---- Each pair against the catalog and the directory as they are now
  const [listed, keys, names] = await Promise.all([forecasts(db), noticeKeys(db, Array.from(new Set(passed.map((p) => p.pair.opportunity_id)))), people(db, Array.from(new Set(passed.map((p) => p.pair.investigator_id))))]);
  const rows: StoredEarlyLook[] = [];
  const left = { "the notice is no longer a forecast": 0, "the sponsor has revised the summary": 0, "the person is no longer in the directory": 0, "the sentence names the person": 0, "the pair was asked twice in this folder": 0 };
  const seen = new Set<string>();
  for (const { pair, answer, model } of passed) {
    const key = pair.investigator_id + " " + pair.opportunity_id;
    if (seen.has(key)) left["the pair was asked twice in this folder"]++;
    else if (!listed.has(pair.opportunity_id)) left["the notice is no longer a forecast"]++;
    else if (keys.get(pair.opportunity_id) !== pair.notice_key) left["the sponsor has revised the summary"]++;
    else if (!names.has(pair.investigator_id)) left["the person is no longer in the directory"]++;
    else if (namesPerson(answer.why, names.get(pair.investigator_id)!)) left["the sentence names the person"]++;
    else rows.push(earlyLookRow(pair, answer, model));
    seen.add(key);
  }

  console.log(`requests: ${manifest.batches.length} | replies that passed every check ${manifest.batches.length - missing - turned.length} | turned away ${turned.length} | no reply yet ${missing}`);
  for (const t of turned) console.log(" -", t);
  console.log(`pairs answered: ${passed.length} (and ${checkedOnly} asked a second time, verified and not kept)`);
  for (const [why, n] of Object.entries(left)) if (n) console.log(`  left out, ${why}: ${n}`);
  console.log(`early looks to save: ${rows.length}, for ${new Set(rows.map((r) => r.investigator_id)).size} people on ${new Set(rows.map((r) => r.opportunity_id)).size} forecasts`);
  for (const g of EARLY_GRADES) console.log(`  ${g}: ${rows.filter((r) => r.grade === g).length}`);
  if (!apply) return console.log("Nothing was written. Run again with --apply to save the early looks that passed.");
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await db.from(TABLE).upsert(rows.slice(i, i + 200), { onConflict: "investigator_id,opportunity_id" });
    if (error) throw Error(error.message);
  }
  console.log(`saved: ${rows.length} early looks`);
}

const [cmd, folder] = process.argv.slice(2);
(cmd === "plan" ? plan() : cmd === "accept" && folder ? accept(folder) : Promise.reject(Error("plan | accept <folder> [--apply]"))).catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
