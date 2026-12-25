/**
 * Moving pair-fit grading from Prospera's own records to Atlas's, without a
 * day of empty screens and without a paid first review.
 *
 *   npm run fit:evidence-switch -- prepare "<folder>" ["<earlier folder>"]
 *
 * `prepare` freezes what will be graded: for every investigator Atlas holds,
 * the record lines, the award lines and the search text, all read from
 * Prospera's copy of Atlas on one day; the search vectors made from that
 * text (the only model call here: OpenAI embeddings, a few cents); and the
 * shortlist that follows. It writes the folder the browser re-grade works
 * from (`scripts/fit-v3-backfill.ts serve|validate|publish <folder>`).
 * It reads the database and writes only that folder. The setting
 * `fit_evidence_source` is not read and not changed: this script's own
 * client is pinned to "atlas".
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { asStoredVector, atlasSearchText, buildAtlasAwardRecords, buildAtlasPublicRecords, inRecordOrder, type AtlasGradingRow } from "../src/lib/atlas-share/fit-records";
import { buildAtlasGradingRow } from "../src/lib/atlas-share/grading-row";
import { readAtlasPerson, shownPapers, sortGrants, sortPapers, sortTrials } from "../src/lib/atlas-share/people";
import { pinFitEvidenceSource } from "../src/lib/fit/evidence-source";
import { candidates, inventory } from "../src/lib/fit/v3/candidates";
import { jobRef } from "../src/lib/fit/v3/save";
import { isoToday } from "../src/lib/funding-opportunities/receipt-cycles";
import { contentHash, embedTexts, syncAtlasInvestigatorEmbedding } from "../src/lib/outreach/embeddings";

config({ path: resolve(process.cwd(), ".env.local") });

const prosperaClient = (url: string, key: string) => createClient(url, key, { auth: { persistSession: false } });

/**
 * `from`: an earlier folder of this kind. People whose search text has not
 * changed keep the search vector they were shortlisted with, the as-of date
 * stays the one the saved eligibility answers were given, and the saved
 * answers are carried over. An answer is filed under the exact text it was
 * given, so it is used again only where nothing about the pair changed.
 */
async function prepare(folder: string, from?: string) {
  const earlier = from ? readJson<Frozen>(`${from}/grading-copy.json`) : null;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (.env.local).");
  if (existsSync(`${folder}/inventory.json`)) throw new Error("This folder already holds a frozen inventory. Use a new folder.");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const db = createClient(url, key, { auth: { persistSession: false } });
  pinFitEvidenceSource(db, "atlas");

  const state = await db.from("atlas_sync_state").select("*").maybeSingle();
  if (state.error || !state.data) throw new Error("The copy of Atlas could not be read.");

  // 1. Notices and people, then each person's record lines built from the copy as it is today.
  // (The people and notices are listed through a client held to Prospera's own loader, because the dated copy may not exist yet; its records are replaced below.)
  const lister = prosperaClient(url, key);
  pinFitEvidenceSource(lister, "prospera");
  const source = await inventory(lister, "all");
  for (let i = 0; i < source.profiles.length; i += 6)
    await Promise.all(source.profiles.slice(i, i + 6).map(async (p) => (p.records = (await buildAtlasPublicRecords(db, p.id)).records)));
  const held = source.profiles.filter((p) => Object.keys(p.records).length);

  // 2. Award lines and search text for everyone Atlas holds.
  const people: Record<string, { name: string | null; records: Record<string, string>; awards: Record<string, string>; searchText: string; searchHash: string; vector: number[] }> = {};
  const grants: Record<string, Record<string, string>> = {};
  for (const p of source.profiles) grants[p.id] = {};
  for (let i = 0; i < held.length; i += 6) {
    await Promise.all(
      held.slice(i, i + 6).map(async (p) => {
        const answer = await readAtlasPerson(db, p.id);
        if (answer.state !== "ready") throw new Error(`Records without an Atlas person: ${p.id}`);
        const person = answer.person;
        const searchText = atlasSearchText({
          profile: person.profile,
          themes: person.themes,
          papers: sortPapers(shownPapers(person.papers)),
          grants: sortGrants(person.grants),
          trials: sortTrials(person.trials),
        });
        const awards = await buildAtlasAwardRecords(db, p.id);
        grants[p.id] = awards;
        people[p.id] = { name: person.summary.name, records: p.records, awards, searchText, searchHash: contentHash(searchText), vector: [] };
      }),
    );
  }

  // 3. Search vectors from that text. The one model call: OpenAI embeddings.
  const ids = held.map((p) => p.id).filter((id) => people[id]!.searchText);
  const kept = (id: string) => (earlier?.people[id]?.searchHash === people[id]!.searchHash ? earlier.people[id]!.vector : null);
  const toEmbed = ids.filter((id) => !kept(id));
  const vectors = toEmbed.length ? await embedTexts(toEmbed.map((id) => people[id]!.searchText)) : [];
  toEmbed.forEach((id, i) => (people[id]!.vector = asStoredVector(vectors[i]!)));
  for (const id of ids) people[id]!.vector = kept(id) ?? people[id]!.vector;
  for (const p of source.profiles) p.vector = people[p.id]?.vector ?? [];

  // 4. The shortlist that follows, to report it.
  const pairs = await candidates(source);
  const perPerson = new Map<string, number>();
  for (const pair of pairs) perPerson.set(pair.investigator_id, (perPerson.get(pair.investigator_id) ?? 0) + 1);
  const counts = Array.from(perPerson.values()).sort((a, b) => b - a);

  const date = earlier?.date ?? isoToday();
  if (from) cpSync(`${from}/answers`, `${folder}/answers`, { recursive: true });
  const write = (name: string, value: unknown) => writeFileSync(`${folder}/${name}`, JSON.stringify(value), { mode: 0o600, flag: "wx" });
  write("inventory.json", source);
  write("awards.json", { date, grants });
  write("grading-copy.json", { takenAt: new Date().toISOString(), date, atlas: state.data, people });
  console.log({
    folder,
    date,
    notices: source.notices.length,
    skipped: source.skipped.length,
    investigators: source.profiles.length,
    withAtlasRecords: held.length,
    withSearchVector: ids.length,
    newSearchVectors: toEmbed.length,
    peopleUnchangedSinceEarlier: earlier ? held.filter((p) => same(earlier.people[p.id]?.records, p.records) && same(earlier.people[p.id]?.awards, people[p.id]!.awards)).length : undefined,
    searchTextChars: toEmbed.reduce((a, id) => a + people[id]!.searchText.length, 0),
    pairs: pairs.length,
    peopleShortlisted: counts.length,
    mostNotices: counts[0],
    medianNotices: counts[counts.length >> 1],
  });
}


// ---------------------------------------------------------------------------
// The switch itself. Every step reports first and changes something only with --apply.
// ---------------------------------------------------------------------------

type Frozen = { takenAt: string; date: string; atlas: { generation?: number | null }; people: Record<string, { name: string | null; records: Record<string, string>; awards: Record<string, string>; searchText: string; searchHash: string; vector: number[] }> };
type Inventory = Awaited<ReturnType<typeof inventory>>;
const readJson = <T,>(path: string) => JSON.parse(readFileSync(path, "utf8")) as T;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const toVector = (v: number[]) => `[${v.join(",")}]`;

function service(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (.env.local).");
  return createClient(url, key, { auth: { persistSession: false } });
}

async function tableRows(db: SupabaseClient) {
  const { data, error } = await db.from("fit_atlas_records").select("investigator_id, person_id, records, limited, awards, search_text, search_hash, atlas_generation").order("investigator_id").limit(2000);
  if (error) throw new Error(`fit_atlas_records: ${error.message}`);
  return new Map((data as AtlasGradingRow[]).map((r) => [r.investigator_id, { ...r, records: inRecordOrder(r.records), awards: inRecordOrder(r.awards) }]));
}

async function setting(db: SupabaseClient) {
  const { data, error } = await db.from("fit_evidence_source").select("source").maybeSingle();
  if (error || !data) throw new Error("The setting fit_evidence_source could not be read.");
  return String((data as { source: string }).source);
}

/** Fill the dated copy from the frozen folder: exactly the lines that were graded. */
async function load(folder: string, apply: boolean) {
  const db = service();
  const frozen = readJson<Frozen>(`${folder}/grading-copy.json`);
  const { data: links, error } = await db.from("atlas_person_links").select("person_id, investigator_id").limit(2000);
  if (error) throw new Error(error.message);
  const personOf = new Map((links as Array<{ person_id: string; investigator_id: string }>).map((l) => [l.investigator_id, l.person_id]));
  const have = await tableRows(db);
  const rows: AtlasGradingRow[] = [];
  for (const [id, p] of Object.entries(frozen.people)) {
    const person_id = personOf.get(id);
    if (!person_id) throw new Error(`No Atlas link for ${id}: the people changed since the freeze.`);
    rows.push({ investigator_id: id, person_id, records: p.records, limited: (await buildAtlasPublicRecords(db, id)).limited, awards: p.awards, search_text: p.searchText, search_hash: p.searchHash, atlas_generation: frozen.atlas.generation ?? null });
  }
  const differ = rows.filter((r) => !same(have.get(r.investigator_id)?.records, r.records) || have.get(r.investigator_id)?.search_hash !== r.search_hash).length;
  console.log({ frozenPeople: rows.length, alreadyInTable: have.size, rowsThatWouldChange: differ, extraRowsInTable: Array.from(have.keys()).filter((id) => !frozen.people[id]).length, apply });
  if (!apply) return;
  for (let i = 0; i < rows.length; i += 20) {
    const { error: e } = await db.from("fit_atlas_records").upsert(rows.slice(i, i + 20).map((r) => ({ ...r, taken_at: frozen.takenAt })), { onConflict: "investigator_id" });
    if (e) throw new Error(`fit_atlas_records: ${e.message}`);
  }
  const after = await tableRows(db);
  const identical = rows.filter((r) => same(after.get(r.investigator_id)?.records, r.records) && same(after.get(r.investigator_id)?.awards, r.awards) && after.get(r.investigator_id)?.search_text === r.search_text).length;
  console.log({ stored: after.size, identicalToFrozen: identical });
  if (identical !== rows.length) throw new Error("The stored copy is not what was graded. Do not go further: every grade would be refused.");
}

/** What the live shortlist would be under atlas, with the frozen vectors laid over the stored ones. */
async function liveUnderAtlas(db: SupabaseClient, frozen: Frozen, channel: "all" | "browser" | "automatic") {
  pinFitEvidenceSource(db, "atlas");
  const live = await inventory(db, channel);
  for (const p of live.profiles) if (frozen.people[p.id]) p.vector = frozen.people[p.id]!.vector;
  return live;
}

/** Compare the frozen pairs with what grading would shortlist today. Needs the dated copy loaded. */
async function check(folder: string, write: boolean) {
  const db = service();
  const frozen = readJson<Frozen>(`${folder}/grading-copy.json`);
  const source = readJson<Inventory>(`${folder}/inventory.json`);
  const [was, now] = [await candidates(source), await candidates(await liveUnderAtlas(db, frozen, "all"))];
  const group = (pairs: typeof was) => {
    const m = new Map<string, Set<string>>();
    for (const p of pairs) m.set(p.opportunity_id, (m.get(p.opportunity_id) ?? new Set()).add(p.investigator_id + p.token));
    return m;
  };
  const [a, b] = [group(was), group(now)];
  const gone = Array.from(a.keys()).filter((id) => !b.has(id));
  const changed = Array.from(a.keys()).filter((id) => b.has(id) && (a.get(id)!.size !== b.get(id)!.size || Array.from(a.get(id)!).some((k) => !b.get(id)!.has(k))));
  const added = Array.from(b.keys()).filter((id) => !a.has(id));
  console.log({ frozenNotices: a.size, stillTheSame: a.size - gone.length - changed.length, noLongerOpen: gone.length, changedSinceFreeze: changed.length, newSinceFreeze: added.length });
  if (write && gone.length + changed.length === a.size) throw new Error("Every notice differs from the freeze: that is a fault, not news. Nothing was written.");
  if (write) {
    const prior = existsSync(`${folder}/withdrawn.json`) ? readJson<string[]>(`${folder}/withdrawn.json`) : [];
    writeFileSync(`${folder}/withdrawn.json`, JSON.stringify(Array.from(new Set([...prior, ...changed, ...gone]))), { mode: 0o600 });
    console.log({ withdrawn: new Set([...prior, ...changed, ...gone]).size });
  }
}

/** Hold the paid queue off the frozen notices, store the frozen search vectors, and set the source to atlas. Then publish and sync. */
async function go(folder: string, apply: boolean) {
  const db = service();
  const frozen = readJson<Frozen>(`${folder}/grading-copy.json`);
  const source = readJson<Inventory>(`${folder}/inventory.json`);
  const table = await tableRows(db);
  const loaded = Object.entries(frozen.people).every(([id, p]) => same(table.get(id)?.records, p.records));
  const inFlight = await db.from("fit_v3_ledger").select("id", { count: "exact", head: true }).not("batch_id", "is", null).is("processed_at", null);
  const ids = source.notices.map((n) => n.id);
  const open = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db.from("fit_v3_inventory").select("id").in("id", ids.slice(i, i + 200)).eq("availability", "open").eq("copy_number", 1).eq("has_sections", true);
    if (error) throw new Error(error.message);
    for (const r of data) open.add(r.id as string);
  }
  const people = Object.keys(frozen.people);
  const now = await setting(db);
  console.log({ setting: now, datedCopyMatchesFrozen: loaded, paidReviewsInFlight: inFlight.count ?? 0, frozenNoticesStillOpen: open.size, searchVectorsToStore: people.length, apply });
  if (!apply) return;
  if (!loaded) throw new Error("Load the dated copy first (load --apply).");
  if (inFlight.count) throw new Error("Paid reviews are in flight. Wait for the hourly collection to finish them.");
  if (now !== "prospera") throw new Error("The setting is not prospera: this was already run.");
  // Keep what is replaced, so `back` can restore it exactly.
  if (!existsSync(`${folder}/vectors-before.json`)) {
    const { data, error } = await db.from("investigator_embeddings").select("investigator_id, content_hash, item_count, embedding, updated_at").in("investigator_id", people);
    if (error) throw new Error(error.message);
    writeFileSync(`${folder}/vectors-before.json`, JSON.stringify(data), { mode: 0o600, flag: "wx" });
  }
  // Notices already on hold before this switch are not ours to release: remember which ones we add.
  const held = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("fit_v3_browser_backlog").select("opportunity_id").is("completed_at", null).order("opportunity_id").range(from, from + 999);
    if (error) throw new Error(`fit_v3_browser_backlog: ${error.message}`);
    for (const r of data) held.add(r.opportunity_id as string);
    if (data.length < 1000) break;
  }
  if (!existsSync(`${folder}/held-by-switch.json`)) writeFileSync(`${folder}/held-by-switch.json`, JSON.stringify(Array.from(open).filter((id) => !held.has(id))), { mode: 0o600, flag: "wx" });
  const backlog = Array.from(open).map((opportunity_id) => ({ opportunity_id, registered_at: new Date().toISOString(), completed_at: null }));
  for (let i = 0; i < backlog.length; i += 200) {
    const { error } = await db.from("fit_v3_browser_backlog").upsert(backlog.slice(i, i + 200), { onConflict: "opportunity_id" });
    if (error) throw new Error(`fit_v3_browser_backlog: ${error.message}`);
  }
  for (let i = 0; i < people.length; i += 10) {
    const rows = people.slice(i, i + 10).map((id) => ({ investigator_id: id, content_hash: frozen.people[id]!.searchHash, item_count: 1, embedding: toVector(frozen.people[id]!.vector), updated_at: new Date().toISOString() }));
    const { error } = await db.from("investigator_embeddings").upsert(rows, { onConflict: "investigator_id" });
    if (error) throw new Error(`investigator_embeddings: ${error.message}`);
  }
  const { error } = await db.from("fit_evidence_source").update({ source: "atlas", changed_at: new Date().toISOString(), note: `Browser re-grade frozen ${frozen.date}` }).eq("id", true);
  if (error) throw new Error(`fit_evidence_source: ${error.message}`);
  console.log({ setting: await setting(db), heldForBrowser: backlog.length, vectorsStored: people.length, next: "fit-v3-backfill.ts publish <folder>, then sync --apply" });
}

/** What the daily run does first: make the list of pairs current. Old-text grades are set aside; published ones stay. */
async function sync(apply: boolean) {
  const db = service();
  const rows = await candidates(await inventory(db, "automatic"));
  const { count: active } = await db.from("fit_v3_jobs").select("*", { count: "exact", head: true }).eq("active", true);
  const have = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("fit_v3_jobs").select("investigator_id, opportunity_id, token").not("run", "is", null).order("investigator_id").order("opportunity_id").order("token").range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data) have.add(`${r.investigator_id}/${r.opportunity_id}/${r.token}`);
    if (data.length < 1000) break;
  }
  const graded = rows.filter((p) => have.has(`${p.investigator_id}/${p.opportunity_id}/${p.token}`)).length;
  console.log({ setting: await setting(db), pairsNow: rows.length, alreadyGraded: graded, wouldQueueForPaidReview: rows.length - graded, activeBefore: active, apply });
  if (!apply) return;
  const { data, error } = await db.rpc("fit_v3_sync", { items: rows.map(jobRef), bootstrap: false });
  if (error || data !== rows.length) throw new Error(error?.message ?? "Count mismatch");
  console.log({ synced: data });
}

/** Put things back: source prospera, the old search vectors, and the held notices released. Then sync. */
async function back(folder: string, apply: boolean) {
  const db = service();
  const before = existsSync(`${folder}/vectors-before.json`) ? readJson<Array<Record<string, unknown>>>(`${folder}/vectors-before.json`) : [];
  const frozen = readJson<Frozen>(`${folder}/grading-copy.json`);
  const had = new Set(before.map((r) => String(r.investigator_id)));
  const made = Object.keys(frozen.people).filter((id) => !had.has(id));
  const release = existsSync(`${folder}/held-by-switch.json`) ? readJson<string[]>(`${folder}/held-by-switch.json`) : [];
  console.log({ setting: await setting(db), vectorsToRestore: before.length, vectorsToRemove: made.length, noticesToRelease: release.length, apply });
  if (apply && !existsSync(`${folder}/vectors-before.json`)) throw new Error("Nothing to put back: go --apply has not been run on this folder.");
  if (!apply) return;
  for (let i = 0; i < before.length; i += 10) {
    const { error } = await db.from("investigator_embeddings").upsert(before.slice(i, i + 10), { onConflict: "investigator_id" });
    if (error) throw new Error(error.message);
  }
  if (made.length) {
    const { error } = await db.from("investigator_embeddings").delete().in("investigator_id", made);
    if (error) throw new Error(error.message);
  }
  // Only the notices this switch put on hold; earlier holds stay as they were.
  for (let i = 0; i < release.length; i += 100) {
    const { error } = await db.from("fit_v3_browser_backlog").update({ completed_at: new Date().toISOString() }).in("opportunity_id", release.slice(i, i + 100)).is("completed_at", null);
    if (error) throw new Error(error.message);
  }
  const { error } = await db.from("fit_evidence_source").update({ source: "prospera", changed_at: new Date().toISOString(), note: "Switched back" }).eq("id", true);
  if (error) throw new Error(error.message);
  console.log({ setting: await setting(db), next: "sync --apply" });
}

/** Take the dated copy forward to today's copy of Atlas. Reports who changes; with --apply, stores it and their search vectors. */
async function refresh(apply: boolean) {
  const db = service();
  const state = await db.from("atlas_sync_state").select("generation").maybeSingle();
  const generation = Number((state.data as { generation?: number } | null)?.generation ?? 0) || null;
  const { data: links, error } = await db.from("atlas_person_links").select("investigator_id").limit(2000);
  if (error) throw new Error(error.message);
  const have = await tableRows(db);
  const changed: AtlasGradingRow[] = [];
  for (const { investigator_id } of links as Array<{ investigator_id: string }>) {
    const row = await buildAtlasGradingRow(db, investigator_id, generation);
    if (!row) continue;
    const cur = have.get(investigator_id);
    if (!cur || !same(cur.records, row.records) || !same(cur.awards, row.awards) || cur.search_hash !== row.search_hash) changed.push(row);
  }
  const text = changed.filter((r) => !same(have.get(r.investigator_id)?.records, r.records));
  let pairs = 0;
  for (const r of text) pairs += (await db.from("fit_v3_jobs").select("*", { count: "exact", head: true }).eq("active", true).eq("investigator_id", r.investigator_id)).count ?? 0;
  console.log({ people: (links as unknown[]).length, rowsThatChange: changed.length, peopleWhoseGradedTextChanges: text.length, gradesThatWouldBeSetAside: pairs, apply });
  if (!apply) return;
  for (const row of changed) {
    const { error: e } = await db.from("fit_atlas_records").upsert({ ...row, taken_at: new Date().toISOString() }, { onConflict: "investigator_id" });
    if (e) throw new Error(e.message);
    await syncAtlasInvestigatorEmbedding(db, row.investigator_id);
  }
  console.log({ stored: changed.length });
}

async function status() {
  const db = service();
  const count = async (table: string, f: (q: any) => any = (q) => q) => (await f(db.from(table).select("*", { count: "exact", head: true }))).count ?? 0; // eslint-disable-line @typescript-eslint/no-explicit-any
  console.log({
    setting: await setting(db),
    datedCopyRows: await count("fit_atlas_records").catch(() => "table missing"),
    heldForBrowser: await count("fit_v3_browser_backlog", (q) => q.is("completed_at", null)),
    activeGrades: await count("fit_v3_jobs", (q) => q.eq("active", true).not("run", "is", null)),
    activeWaiting: await count("fit_v3_jobs", (q) => q.eq("active", true).is("run", null)),
  });
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const [mode, folderArg, fromArg] = args.filter((a) => !a.startsWith("--"));
  const folder = folderArg ? resolve(folderArg) : "";
  if (mode === "prepare" && folder) return prepare(folder, fromArg ? resolve(fromArg) : undefined);
  if (mode === "load" && folder) return load(folder, apply);
  if (mode === "check" && folder) return check(folder, args.includes("--write"));
  if (mode === "go" && folder) return go(folder, apply);
  if (mode === "back" && folder) return back(folder, apply);
  if (mode === "sync") return sync(apply);
  if (mode === "refresh") return refresh(apply);
  if (mode === "status") return status();
  throw new Error('Use: prepare|load|check|go|back "<folder>", or sync, refresh, status. Add --apply to change anything.');
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
