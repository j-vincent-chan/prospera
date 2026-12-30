/**
 * What each funding notice is about, as exact subjects. (Insights, step 7b)
 *
 *   npm run insights:notices -- status                          # how many are read, how many still need a reading, and the shelves they fall on
 *   npm run insights:notices -- prepare "<folder>" [--limit 50] # write the notices to read as prompt files
 *       --skip "<folder>"   # leave out those another round already holds, when its answers are not stored yet
 *   npm run insights:notices -- validate "<folder>"             # check the answers in <folder>/answers
 *   npm run insights:notices -- review "<folder>"               # write <folder>/review.html, for a person to check
 *   npm run insights:notices -- import "<folder>" [--apply]     # store the answers; without --apply, only says what it would do
 *   npm run insights:notices -- decide <number> "<subject; subject>" "<reason>" [--apply]   # or any, outside, unsettled in place of the subjects
 *
 * From a worktree, name the settings file: --env ../../../.env.local
 *
 * Only `import --apply` and `decide --apply` write, and only to the
 * insight_subjects columns. No model is called and nothing is spent: whoever
 * is given the prompt files does the reading, with vocabulary.tsv beside them
 * to find headings in, and saves a JSON array as
 * <folder>/answers/<same name>.json. Every answer is checked against the
 * text and the vocabulary frozen at `prepare`. A notice whose text has changed since is left
 * for the next round, and a person's decision is never replaced.
 *
 * It reads the notices that are open, forecast or waiting on their dates.
 * --limit takes that many in a fixed, scattered order, so a first batch is a
 * fair sample of the whole.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { config } from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { fetchMeshDescriptorRows } from "../src/lib/fit/classify/mesh-db";
import type { MeshNameEntry } from "../src/lib/fit/topic/notice-mesh";
import { scopeDocument, type ScopeTextRow } from "../src/lib/funding-opportunities/announcement-scope-text";
import { FIELDS, type FieldKey } from "../src/lib/orbit/insights/field-list";
import { shelfNames } from "../src/lib/orbit/insights/fields";
import { KIND_LABEL, NOTICE_KINDS, NOTICE_SUBJECT_COLUMNS, NOTICE_SUBJECT_INSTRUCTIONS, compareWithTopics, decideNoticeSubjects, fieldsOfTopics, needsSubjectReading, shelvesOfNotice, subjectOf, verifyNoticeSubjects, vocabularyOf, type StoredNoticeSubjects } from "../src/lib/orbit/insights/notice-subjects";
import { fetchAllRows } from "../src/lib/supabase/fetch-all-rows";

const argv = process.argv.slice(2);
const valueOf = (name: string): string | null => (argv.includes(name) ? argv[argv.indexOf(name) + 1] ?? "" : null);
const words = argv.filter((a, i) => !a.startsWith("--") && !["--env", "--limit", "--skip"].includes(argv[i - 1] ?? ""));
const APPLY = argv.includes("--apply");
config({ path: valueOf("--env") ?? ".env.local", quiet: true });

/** A subject is settled by a notice's purpose and objectives, which come first. */
const NOTICE_CHARS = 8_000;
const BATCH_CHARS = 60_000;
const BATCH_MAX = 15;
const PAGE = 400;
const LIVE = ["open", "forecasted", "review"];
const READER = process.env.SUBJECT_READER?.trim() || "Claude, from the text of the notice";

type Notice = ScopeTextRow & Partial<StoredNoticeSubjects> & { status: string | null; availability: string };
type Frozen = { id: string; number: string | null; title: string | null; agency: string | null; availability: string; document: string; textHash: string; read: "full_text" | "synopsis"; chars: number; topics: FieldKey[]; file: string };

let client: SupabaseClient | null = null;
/** Opened on first use: `validate` and `review` read files only. */
function db(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (.env.local, or --env <file>).");
  return (client ??= createClient(url, key, { auth: { persistSession: false } }));
}

/** Every row, or an error: part of the catalog would give a wrong count. */
async function every<T>(table: string, columns: string, order: string, size?: number): Promise<T[]> {
  const { data, error, truncated } = await fetchAllRows<T>(
    async (from, to) => {
      const r = await db().from(table).select(columns).order(order, { ascending: true }).range(from, to);
      return { data: r.data as T[] | null, error: r.error };
    },
    size ? { pageSize: size } : undefined,
  );
  if (error || truncated) throw new Error(`${table} could not be read in full: ${error ?? "too many rows"}`);
  return data;
}

async function liveNotices(): Promise<{ notices: Notice[]; migrated: boolean }> {
  const probe = await db().from("funding_opportunities").select("insight_subjects_kind").limit(1);
  if (probe.error && !/insight_subjects/.test(probe.error.message)) throw new Error(probe.error.message);
  const migrated = !probe.error;
  const columns = `id, title, opportunity_number, agency, activity_code, description, guide_sections, status${migrated ? `, ${NOTICE_SUBJECT_COLUMNS}` : ""}`;
  const [catalog, rows] = await Promise.all([every<{ id: string; availability: string }>("funding_catalog", "id, availability", "id"), every<Omit<Notice, "availability">>("funding_opportunities", columns, "id", PAGE)]);
  const at = new Map(catalog.map((r) => [r.id, r.availability]));
  return { notices: rows.map((r) => ({ ...r, availability: at.get(r.id) ?? "" })).filter((r) => LIVE.includes(r.availability)), migrated };
}

const NOT_YET = "The columns are not in this database yet (migration 20270118100000).";

/** How many notices fall on each shelf, by their subjects. A notice can be on several. */
function printShelves(list: ReadonlyArray<StoredNoticeSubjects>, mesh: MeshNameEntry[]) {
  const vocabulary = vocabularyOf(mesh);
  const nameOf = shelfNames(mesh);
  const counts = new Map<string, { all: number; research: number }>();
  for (const s of list) {
    if (s.insight_subjects_kind !== "subjects") continue;
    const shelves = shelvesOfNotice(s.insight_subjects_evidence!.subjects, vocabulary);
    for (const name of shelves.length ? shelves.map(nameOf) : ["No shelf"]) {
      const c = counts.get(name) ?? { all: 0, research: 0 };
      counts.set(name, { all: c.all + 1, research: c.research + (s.insight_subjects_evidence!.research ? 1 : 0) });
    }
  }
  if (!counts.size) return;
  const named = new Set<string>(FIELDS.map((f) => f.name));
  console.log(`\n  ${"Shelf".padEnd(66)}${"Notices".padStart(8)}${"Research".padStart(10)}`);
  for (const [name, c] of Array.from(counts).sort((a, b) => b[1].all - a[1].all || a[0].localeCompare(b[0]))) console.log(`  ${`${name}${named.has(name) || name.startsWith("No shelf") ? "" : "  (named by the vocabulary)"}`.padEnd(66)}${String(c.all).padStart(8)}${String(c.research).padStart(10)}`);
}

async function status() {
  const [{ notices, migrated }, mesh] = await Promise.all([liveNotices(), fetchMeshDescriptorRows(db())]);
  if (!migrated) console.log(NOT_YET);
  const waiting = notices.filter((n) => needsSubjectReading(n, scopeDocument(n).textHash)).length;
  console.log(`${notices.length} notices are open, forecast or waiting on their dates. ${waiting} need a reading.`);
  for (const kind of NOTICE_KINDS) {
    const n = notices.filter((x) => x.insight_subjects_kind === kind).length;
    if (n) console.log(`  ${KIND_LABEL[kind].padEnd(24)} ${n}`);
  }
  const review = notices.filter((n) => n.insight_subjects_evidence?.review).length;
  if (review) console.log(`${review} are marked for a person to look at.`);
  printShelves(notices.filter((n) => n.insight_subjects_kind) as StoredNoticeSubjects[], mesh);
}

async function prepare(folder: string) {
  if (existsSync(join(folder, "documents.json"))) throw new Error(`${folder} already holds a prepared round. Use a new folder: a round is never overwritten.`);
  const limit = valueOf("--limit") === null ? Infinity : Number(valueOf("--limit"));
  if (!(limit >= 1)) throw new Error("--limit needs a number.");
  const [{ notices }, mesh, profiles] = await Promise.all([
    liveNotices(),
    fetchMeshDescriptorRows(db()),
    every<{ opportunity_id: string; terms: string[] | null; rcdc: string[] | null }>("opportunity_fit_profiles", "opportunity_id, terms:profile->topic->terms, rcdc:profile->topic->rcdc", "opportunity_id"),
  ]);
  const names = vocabularyOf(mesh).byName;
  const topics = new Map(profiles.map((p) => [p.opportunity_id, fieldsOfTopics([...(p.terms ?? []), ...(p.rcdc ?? [])], names)]));
  const scatter = (id: string) => createHash("sha256").update(id).digest("hex");
  const skip = valueOf("--skip");
  const held = new Map(skip ? (JSON.parse(readFileSync(join(skip, "documents.json"), "utf8")) as Frozen[]).map((f) => [f.id, f.textHash]) : []);
  const chosen = notices
    .map((n) => ({ n, doc: scopeDocument(n) }))
    .filter(({ n, doc }) => needsSubjectReading(n, doc.textHash) && held.get(n.id) !== doc.textHash)
    .sort((a, b) => scatter(a.n.id).localeCompare(scatter(b.n.id)))
    .slice(0, limit);

  mkdirSync(join(folder, "prompts"), { recursive: true });
  mkdirSync(join(folder, "answers"), { recursive: true });
  writeFileSync(join(folder, "vocabulary.tsv"), mesh.map((m) => [m.name, m.ui, m.tree_numbers.join(" ")].join("\t")).join("\n"));
  const frozen: Frozen[] = [];
  let batch: Frozen[] = [];
  let files = 0;
  const flush = () => {
    if (!batch.length) return;
    const file = `batch-${String((files += 1)).padStart(3, "0")}`;
    writeFileSync(
      join(folder, "prompts", `${file}.md`),
      [
        NOTICE_SUBJECT_INSTRUCTIONS,
        `\nReturn ONLY a JSON array with one object per notice below, in the same order, and nothing else:\n[{"id": "<the id on the NOTICE line>", "kind": "subjects|any|outside|unsettled", "subjects": [{"subject": "<heading>", "lead": true, "quote": "..."}], "quote": null, "research": true, "reason": "...", "confidence": "high|medium|low"}]\n\nThere are ${batch.length} notices in this file.`,
        ...batch.map((f) => `\n===== NOTICE ${f.id} =====\n${f.document}\n===== END ${f.id} =====`),
      ].join("\n"),
    );
    for (const f of batch) frozen.push({ ...f, file });
    batch = [];
  };
  for (const { n, doc } of chosen) {
    const document = doc.document.length > NOTICE_CHARS ? `${doc.document.slice(0, NOTICE_CHARS)}\n[The notice continues beyond this point.]` : doc.document;
    if (batch.length >= BATCH_MAX || batch.reduce((s, f) => s + f.document.length, document.length) > BATCH_CHARS) flush();
    batch.push({ id: n.id, number: n.opportunity_number, title: n.title, agency: n.agency, availability: n.availability, document, textHash: doc.textHash, read: doc.read, chars: doc.scopeChars, topics: topics.get(n.id) ?? [], file: "" });
  }
  flush();
  writeFileSync(join(folder, "documents.json"), JSON.stringify(frozen));
  console.log(`${frozen.length} notices in ${files} files under ${join(folder, "prompts")}: ${frozen.filter((f) => f.read === "full_text").length} from the full notice, ${frozen.filter((f) => f.read === "synopsis").length} from the synopsis only.`);
  console.log(`Save each answer as ${join(folder, "answers")}/<file name>.json. Nothing was written to the database.`);
}

type Checked = { f: Frozen; stored: StoredNoticeSubjects };

function vocabularyFile(folder: string): MeshNameEntry[] {
  return readFileSync(join(folder, "vocabulary.tsv"), "utf8").split("\n").filter(Boolean).map((line) => {
    const [name, ui, trees] = line.split("\t");
    return { name: name!, ui: ui!, tree_numbers: (trees ?? "").split(" ").filter(Boolean) };
  });
}

function check(folder: string) {
  const path = join(folder, "documents.json");
  if (!existsSync(path)) throw new Error(`No documents.json in ${folder}. Run prepare first.`);
  const frozen = JSON.parse(readFileSync(path, "utf8")) as Frozen[];
  const mesh = vocabularyFile(folder);
  const vocabulary = vocabularyOf(mesh);
  const nameOf = shelfNames(mesh);
  const answers = new Map<string, unknown>();
  const errors: string[] = [];
  const known = new Set(frozen.map((f) => f.id));
  const dir = join(folder, "answers");
  for (const file of existsSync(dir) ? readdirSync(dir).filter((x) => x.endsWith(".json")).sort() : []) {
    let list: unknown;
    try {
      list = JSON.parse(readFileSync(join(dir, file), "utf8"));
    } catch {
      list = null;
    }
    if (!Array.isArray(list)) {
      errors.push(`${file}: not a JSON array`);
      continue;
    }
    for (const a of list) {
      const id = String((a as { id?: unknown } | null)?.id);
      if (!known.has(id)) errors.push(`${file}: an answer for a notice that is not in this round (${id})`);
      else if (answers.has(id)) errors.push(`${file}: a second answer for ${id}`);
      else answers.set(id, a);
    }
  }
  const now = new Date().toISOString();
  const good: Checked[] = [];
  const missing: Frozen[] = [];
  for (const f of frozen) {
    if (!answers.has(f.id)) {
      missing.push(f);
      continue;
    }
    const v = verifyNoticeSubjects(answers.get(f.id), f, vocabulary, { now, reader: READER });
    if (v.ok) good.push({ f, stored: compareWithTopics(v.stored, f.topics, vocabulary, nameOf) });
    else errors.push(`${f.file} ${f.number ?? f.id}: ${v.error}`);
  }
  return { frozen, good, missing, errors, mesh, vocabulary, nameOf };
}

function validate(folder: string) {
  const { frozen, good, missing, errors, mesh } = check(folder);
  console.log(`${frozen.length} notices: ${good.length} answers pass, ${errors.length} problems, ${missing.length} not answered.`);
  for (const kind of NOTICE_KINDS) console.log(`  ${KIND_LABEL[kind].padEnd(24)} ${good.filter((g) => g.stored.insight_subjects_kind === kind).length}`);
  console.log(`  Marked for a person: ${good.filter((g) => g.stored.insight_subjects_evidence!.review).length}`);
  printShelves(good.map((g) => g.stored), mesh);
  for (const e of errors) console.log(`  FAIL ${e}`);
  if (missing.length) console.log(`  Files with unanswered notices: ${Array.from(new Set(missing.map((m) => m.file))).join(", ")}`);
  if (errors.length) process.exitCode = 1;
}

const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function review(folder: string) {
  const { frozen, good, errors, vocabulary, nameOf } = check(folder);
  const first = (g: Checked) => (g.stored.insight_subjects_evidence!.review ? 0 : 1);
  const rows = [...good].sort((a, b) => first(a) - first(b)).map(({ f, stored: s }, i) => {
    const e = s.insight_subjects_evidence!;
    const given = (lead: boolean) => e.subjects.filter((x) => x.lead === lead).map((x) => x.name).join("; ");
    const shelves = shelvesOfNotice(e.subjects, vocabulary).map(nameOf).join(" and ");
    const label = given(true) || KIND_LABEL[s.insight_subjects_kind!];
    const quotes = e.quote ? [{ name: null, quote: e.quote }] : e.subjects;
    const id = `n${i}`;
    return `<li data-n="${esc(f.number ?? f.id)}"><h2>${i + 1}. ${esc(f.title)}</h2>
<p class="m">${esc(f.number ?? "No number")} · ${esc(f.agency ?? "Sponsor not named")} · ${f.read === "synopsis" ? "Read from the synopsis only" : "Read from the full notice"} · ${e.research ? "Pays for research" : "Does not pay for research"}</p>
<p class="p"><b>${esc(label)}</b>${given(false) ? `<br>Also: ${esc(given(false))}` : ""}${e.subjects.length ? `<br><span class="m">Shown under: ${esc(shelves || "no shelf, because its subjects are not medical or are too general")}</span>` : ""}</p>${e.review ? `<p class="r">Please look: ${esc(e.review)}${e.proposed ? " It is kept as not settled, with what it proposed." : ""}</p>` : ""}
<p>${esc(e.reason)}</p>
${quotes.map((q) => `<blockquote>${q.name ? `<b>${esc(q.name)}:</b> ` : ""}${esc(q.quote)}</blockquote>`).join("")}
<details><summary>What was read</summary><pre>${esc(f.document)}</pre></details>
<p class="a"><label><input type="radio" name="${id}" value="right"> Right</label> <label><input type="radio" name="${id}" value="wrong"> Wrong</label> <label>What it should be, or a note <input type="text"></label></p></li>`;
  });
  writeFileSync(
    join(folder, "review.html"),
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Notices by subject</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:820px;margin:0 auto;padding:24px 16px 110px;color:#1c1c1c;background:#fff}h1{font-size:26px}h2{font-size:18px;margin:0}ol{list-style:none;padding:0}li{border-top:1px solid #ccc;padding:20px 0}p{margin:6px 0}.m{color:#595959;font-size:14px}.r{border-left:3px solid #9a5b00;padding-left:10px}blockquote{margin:8px 0;padding-left:12px;border-left:3px solid #bbb;color:#333}pre{white-space:pre-wrap;font:14px/1.5 system-ui,sans-serif;max-height:420px;overflow:auto;background:#f5f5f5;padding:12px}summary,.a label{cursor:pointer;min-height:44px;display:inline-flex;align-items:center;gap:6px;margin-right:16px}input[type=text]{font:inherit;padding:8px;width:min(320px,70vw)}footer{position:fixed;inset:auto 0 0;background:#fff;border-top:1px solid #999;padding:12px 16px;text-align:center}button{font:inherit;min-height:44px;padding:0 18px}</style>
<h1>Notices by subject: ${good.length} to check</h1>
<p>Mark each one Right or Wrong. For a wrong one, say in your own words what it should be. Then press Copy my answers and paste them into the chat. Your marks are kept in this browser. Those that most need a look come first.</p>
<ol>${rows.join("\n")}</ol>
<footer><span id="c"></span> <button id="copy">Copy my answers</button></footer>
<script>const K="notice-subjects:"+${JSON.stringify(createHash("sha256").update(frozen.map((f) => f.id).join()).digest("hex").slice(0, 12))};let S={};try{S=JSON.parse(localStorage.getItem(K))||{}}catch{}
const L=[...document.querySelectorAll("li")],R=l=>l.querySelector("input:checked")?.value,T=l=>l.querySelector("input[type=text]");
for(const l of L){const s=S[l.dataset.n];if(s){if(s.v)l.querySelector('input[value="'+s.v+'"]').checked=true;T(l).value=s.t||""}}
const save=()=>{for(const l of L)S[l.dataset.n]={v:R(l),t:T(l).value};try{localStorage.setItem(K,JSON.stringify(S))}catch{}c.textContent=L.filter(R).length+" of "+L.length+" marked"};
const c=document.getElementById("c");document.addEventListener("input",save);save();
document.getElementById("copy").onclick=async e=>{const right=L.filter(l=>R(l)==="right"&&!T(l).value),rest=L.filter(l=>R(l)==="wrong"||T(l).value),none=L.filter(l=>!R(l)&&!T(l).value);const t=["Right: "+right.length,...rest.map(l=>l.dataset.n+": "+(R(l)||"note")+(T(l).value?" -> "+T(l).value:"")),none.length?"Not marked: "+none.map(l=>l.dataset.n).join(", "):""].filter(Boolean).join("\\n");try{await navigator.clipboard.writeText(t);e.target.textContent="Copied"}catch{prompt("Copy this:",t)}}</script></html>`,
  );
  console.log(`${good.length} notices written to ${join(folder, "review.html")}.${errors.length ? ` ${errors.length} answers did not pass and are left out.` : ""}`);
}

async function importAnswers(folder: string) {
  const { good, missing, errors } = check(folder);
  const { notices, migrated } = await liveNotices();
  if (!migrated && APPLY) throw new Error(NOT_YET);
  const live = new Map(notices.map((n) => [n.id, n]));
  const count = { store: 0, moved: 0, held: 0, same: 0, gone: 0 };
  const failed: string[] = [];
  for (const { f, stored } of good) {
    const n = live.get(f.id);
    if (!n) count.gone += 1;
    else if (scopeDocument(n).textHash !== f.textHash) count.moved += 1;
    else if (n.insight_subjects_basis === "reviewer") count.held += 1;
    else if (!needsSubjectReading(n, f.textHash)) count.same += 1;
    else {
      if (APPLY) {
        // The basis is tested again as it writes, so a decision made meanwhile stands.
        const { error } = await db().from("funding_opportunities").update(stored).eq("id", f.id).or("insight_subjects_basis.is.null,insight_subjects_basis.neq.reviewer");
        if (error) {
          failed.push(`${f.number ?? f.id}: ${error.message}`);
          continue;
        }
      }
      count.store += 1;
    }
  }
  if (!migrated) console.log(NOT_YET);
  console.log(`${APPLY ? "APPLIED" : "DRY RUN"}: ${count.store} ${APPLY ? "stored" : "to store"}, ${count.same} already read, ${count.moved} left because the text has changed, ${count.held} held by a person's decision, ${count.gone} no longer open, ${errors.length} did not pass, ${missing.length} not answered.`);
  for (const e of failed) console.error(`  error: ${e}`);
  if (failed.length) process.exitCode = 1;
}

async function decide() {
  const [, number, answer, reason] = words;
  if (!number || !answer || !reason || reason.trim().length < 10) throw new Error('Usage: decide <number> "<subject; subject>" "<reason>" [--apply]\nThe first subject leads. In place of subjects: any, outside or unsettled.');
  const open = NOTICE_KINDS.find((k) => k !== "subjects" && k === answer);
  const vocabulary = vocabularyOf(open ? [] : await fetchMeshDescriptorRows(db()));
  const subjects = open
    ? []
    : answer.split(";").map((x) => {
        const s = subjectOf(x.trim(), vocabulary);
        if (!s.ok) throw new Error(s.error);
        return s.entry;
      });
  const { data, error } = await db().from("funding_opportunities").select(`id, title, ${NOTICE_SUBJECT_COLUMNS}`).eq("opportunity_number", number);
  if (error) throw new Error(/insight_subjects/.test(error.message) ? NOT_YET : error.message);
  if (!data?.length) throw new Error(`No notice numbered ${number}.`);
  for (const row of data as unknown as Array<StoredNoticeSubjects & { id: string; title: string }>) {
    const next = decideNoticeSubjects(row, { kind: open ?? "subjects", subjects, reason: reason.trim() }, new Date().toISOString());
    console.log(`${row.title}\n  now: ${row.insight_subjects_evidence?.subjects.map((x) => x.name).join("; ") || row.insight_subjects_kind || "not read"}  ->  ${subjects.map((x) => x.name).join("; ") || answer}`);
    if (!APPLY) continue;
    const { error: e } = await db().from("funding_opportunities").update(next).eq("id", row.id);
    if (e) throw new Error(e.message);
  }
  console.log(APPLY ? "Stored." : "DRY RUN. Add --apply to store it.");
}

async function main() {
  const [command, folder] = words;
  if (command === "status") return status();
  if (command === "decide") return decide();
  const run = { prepare, validate, review, import: importAnswers }[command ?? ""];
  if (!run || !folder) throw new Error("Usage: npm run insights:notices -- status | prepare <folder> [--limit n] [--skip folder] | validate <folder> | review <folder> | import <folder> [--apply] | decide <number> <answer> <reason> [--apply]");
  return run(folder);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
