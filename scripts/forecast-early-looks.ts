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
 *   npx tsx scripts/forecast-early-looks.ts prepare [<folder>] [--joined] [--all-sponsors]
 *       The upkeep. READ ONLY on the database. Finds the forecasts that need
 *       an early look: those with none, and those whose summary the sponsor
 *       has revised since their looks were made. For each it takes the
 *       people the grading's own shortlist picks. It prints the counts, and
 *       with <folder> it writes the requests there: manifest.json and
 *       prompts/<batch>.txt, one file for each chat. It will not write into
 *       the repository or over a folder that already holds requests.
 *       Covered: NIH forecasts expected to open in the last three months or
 *       later, as in the trial; --all-sponsors takes every sponsor's.
 *       --joined also asks for people who have joined the shortlist of a
 *       forecast whose looks are current.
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
 *       the person. Once a forecast's new looks are saved, the looks made
 *       from an older summary of it are removed.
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
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { inventory, retriever } from "../src/lib/fit/v3/candidates";
import { checkEarlyLooks, EARLY_GRADES, earlyLookKey, earlyLookProtocol, earlyLookRow, earlyLooksNeeded, earlyLooksSuperseded, earlyRequestText, earlyTheme, namesPerson, noticeText, packEarlyRequests, personText, summaryText, type EarlyForecast, type EarlyManifest, type EarlyOnFile, type EarlyPair, type EarlyTheme, type StoredEarlyLook } from "../src/lib/fit/v3/early-look";
import { parseVector } from "../src/lib/fit/vectors";
import { isParentAnnouncement } from "../src/lib/orbit/opportunities/parent";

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

/** Every early look on file: who, which notice, and the key of the summary it was made from. */
async function onFile(db: SupabaseClient): Promise<EarlyOnFile[]> {
  const out: EarlyOnFile[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(TABLE).select("investigator_id, opportunity_id, notice_key").order("opportunity_id").order("investigator_id").range(from, from + 999);
    if (error) throw Error(error.message);
    out.push(...((data ?? []) as EarlyOnFile[]));
    if ((data ?? []).length < 1000) return out;
  }
}

const flag = (name: string) => process.argv.includes(name);
/** The same day of the month, `n` months earlier. */
const monthsBefore = (day: string, n: number) => {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() - n);
  return d.toISOString().slice(0, 10);
};

async function prepare(folder?: string) {
  const db = client();
  const since = monthsBefore(new Date().toISOString().slice(0, 10), 3);

  // ---- Which forecasts the upkeep covers
  type Listed = { id: string; title: string; agency_code: string | null; announcement_scope: string | null; opens: string | null };
  const listed: Listed[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("funding_catalog").select("id, title, agency_code, announcement_scope, opens:raw_payload_json->summary->>forecasted_post_date").eq("availability", "forecasted").order("id").range(from, from + 999);
    if (error) throw Error(error.message);
    listed.push(...((data ?? []) as unknown as Listed[]));
    if ((data ?? []).length < 1000) break;
  }
  const covered = listed.filter((r) => (flag("--all-sponsors") || (r.agency_code ?? "").includes("NIH")) && (r.opens ?? "").slice(0, 10) >= since && !isParentAnnouncement(r.title, r.announcement_scope as never));
  console.log(`forecasts the catalog lists: ${listed.length}`);
  console.log(`covered (${flag("--all-sponsors") ? "every sponsor" : "NIH"}, expected to open on or after ${since}): ${covered.length}`);

  // ---- Each one's summary as it reads today, and its fingerprint
  const texts = new Map<string, { title: string; summary: string; text: string }>();
  const vectors = new Map<string, number[]>();
  const ids = covered.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 20) {
    const part = ids.slice(i, i + 20);
    const a = await db.from("funding_opportunities").select("id, title, agency, description").in("id", part);
    if (a.error) throw Error(a.error.message);
    for (const r of a.data ?? []) texts.set(r.id, { title: String(r.title), summary: summaryText(r.description), text: noticeText(r) });
    const b = await db.from("opportunity_embeddings").select("opportunity_id, embedding").in("opportunity_id", part);
    if (b.error) throw Error(b.error.message);
    for (const r of b.data ?? []) vectors.set(r.opportunity_id as string, parseVector(r.embedding as string) ?? []);
  }

  // ---- The people the grading's own shortlist picks for each
  const inv = await inventory(db as never, "all");
  const records = new Map(inv.profiles.filter((p) => Object.keys(p.records).length).map((p) => [p.id, p.records] as const));
  const retrieve = retriever(inv.profiles);
  const forecasts: EarlyForecast[] = ids
    .filter((id) => texts.has(id))
    .map((id) => {
      const t = texts.get(id)!;
      const notice = { id, title: t.title, notice: "", sponsor_document: t.summary, vector: vectors.get(id) ?? [] } as unknown as Parameters<typeof retrieve>[0];
      return { id, key: earlyLookKey(t.text), people: retrieve(notice).map((p) => p.id) };
    });
  console.log(`people with public records: ${records.size} | covered forecasts with no fingerprint (shortlisted by words alone): ${forecasts.filter((f) => !(vectors.get(f.id) ?? []).length).length}`);

  // ---- What to ask
  const need = earlyLooksNeeded(forecasts, await onFile(db), flag("--joined"));
  console.log(`  with no early look: ${need.forecasts.new}`);
  console.log(`  summary revised since its looks were made: ${need.forecasts.revised}`);
  console.log(`  looks current: ${need.forecasts.current} (people who have since joined their shortlists: ${need.joined}${flag("--joined") ? ", asked" : ", not asked; --joined asks them"})`);
  if (!need.pairs.length) return console.log("Nothing to ask.");

  // ---- Each person as a request describes them. Their lines of work go in name order, so the same record always gives the same text.
  const asked = Array.from(new Set(need.pairs.map((p) => p.investigator_id)));
  const themes = new Map<string, EarlyTheme[]>();
  for (let i = 0; i < asked.length; i += 50) {
    const { data, error } = await db.from("theme_writeups").select("investigator_id, theme, text").in("investigator_id", asked.slice(i, i + 50)).order("investigator_id").order("theme");
    if (error) throw Error(error.message);
    for (const r of data ?? []) themes.set(r.investigator_id, [...(themes.get(r.investigator_id) ?? []), earlyTheme(r.theme, r.text)]);
  }
  const person = new Map(asked.map((id) => [id, personText({ themes: themes.get(id) ?? [], records: records.get(id) ?? {} })] as const));
  const names = await people(db, asked);

  // ---- The requests
  const packed = packEarlyRequests(need.pairs, { person: (id) => person.get(id)!.length, notice: (id) => texts.get(id)!.text.length });
  let n = 0;
  const batches = packed.map((pairs, i) => {
    const token = randomBytes(12).toString("hex");
    const withIds = pairs.map((p) => ({ id: "x" + String(++n).padStart(4, "0"), investigator_id: p.investigator_id, opportunity_id: p.opportunity_id, notice_key: earlyLookKey(texts.get(p.opportunity_id)!.text), person_key: earlyLookKey(person.get(p.investigator_id)!), need: p.need }));
    return { name: "batch-" + String(i + 1).padStart(3, "0"), token, pairs: withIds, text: earlyRequestText(token, withIds, { person: (id) => person.get(id)!, notice: (id) => texts.get(id)!.text }) };
  });
  const named = batches.filter((b) => b.pairs.some((p) => (names.get(p.investigator_id) ?? "").trim().includes(" ") && b.text.toLowerCase().includes(names.get(p.investigator_id)!.trim().toLowerCase())));
  console.log(`pairs to ask: ${need.pairs.length}, for ${asked.length} people on ${new Set(need.pairs.map((p) => p.opportunity_id)).size} forecasts (${asked.filter((id) => !themes.has(id)).length} people described by their records, having no write-up)`);
  console.log(`requests: ${batches.length}, of ${Math.min(...batches.map((b) => b.text.length))} to ${Math.max(...batches.map((b) => b.text.length))} characters`);
  console.log(`requests that carry the full name of a researcher in them: ${named.length}${named.length ? " (" + named.map((b) => b.name).join(", ") + ")" : ""}`);
  if (!folder) return console.log("Nothing was written. Give a folder outside the repository to write the requests there.");

  const where = resolve(folder);
  if ((where + sep).startsWith(resolve(process.cwd()) + sep)) throw Error("That folder is inside the repository, which is public. Give one outside it.");
  if (existsSync(where + "/manifest.json")) throw Error("That folder already holds requests. Give a new one.");
  mkdirSync(where + "/prompts", { recursive: true });
  mkdirSync(where + "/answers", { recursive: true });
  for (const b of batches) writeFileSync(`${where}/prompts/${b.name}.txt`, b.text);
  const manifest: EarlyManifest & { made: string } = { protocol: earlyLookProtocol, made: new Date().toISOString(), batches: batches.map(({ name, token, pairs }) => ({ name, token, pairs })) };
  writeFileSync(where + "/manifest.json", JSON.stringify(manifest));
  console.log(`written to ${where}: manifest.json and ${batches.length} files in prompts/. Each reply goes in answers/<batch>.json as { "raw": "<the reply>", "label": "Model: <the model>" }.`);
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
  // A look made from an older summary of a forecast that is getting new looks: replaced or removed, so the page stops saying the summary was revised.
  const older = earlyLooksSuperseded(await onFile(db), rows, keys);
  if (older.length) console.log(`early looks made from an older summary of those forecasts, to remove: ${older.length}`);
  if (!apply) return console.log("Nothing was written. Run again with --apply to save the early looks that passed.");
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await db.from(TABLE).upsert(rows.slice(i, i + 200), { onConflict: "investigator_id,opportunity_id" });
    if (error) throw Error(error.message);
  }
  console.log(`saved: ${rows.length} early looks`);
  for (const id of new Set(older.map((l) => l.opportunity_id))) {
    const { error } = await db.from(TABLE).delete().eq("opportunity_id", id).neq("notice_key", keys.get(id)!);
    if (error) throw Error(error.message);
  }
  if (older.length) console.log(`removed: ${older.length} early looks made from an older summary`);
}

const [cmd, folder] = process.argv.slice(2);
const given = folder && !folder.startsWith("--") ? folder : undefined;
(cmd === "plan" ? plan() : cmd === "prepare" ? prepare(given) : cmd === "accept" && given ? accept(given) : Promise.reject(Error("plan | prepare [<folder>] [--joined] [--all-sponsors] | accept <folder> [--apply]"))).catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
