/**
 * What each funding announcement asks for: the stored scope, its text
 * assessment, and a person's decisions.
 *
 *   npm run scope -- status                         # counts by scope and basis; what still needs a reading
 *   npm run scope -- sweep                          # DRY RUN of the nightly step: scope set from the sponsor's designation
 *   npm run scope -- sweep --apply
 *   npm run scope -- prepare "<folder>"             # write the notices that need a reading as prompt files (no writes to the database)
 *   npm run scope -- prepare "<folder>" --all       # every notice in the audit set, read or not
 *   npm run scope -- validate "<folder>"            # check the answers in <folder>/answers against the frozen text
 *   npm run scope -- import "<folder>"              # DRY RUN: what would be stored
 *   npm run scope -- import "<folder>" --apply
 *   npm run scope -- decide <number> <scope> "<reason>" [--apply]   # a person's decision; it stands until a person changes it
 *   npm run scope -- report "<folder>"              # the reconciliation, written to <folder>/report.json and report.csv
 *
 * The reading itself is done outside this script, by whoever is given the
 * prompt files: each file holds the instructions and a batch of
 * announcements, and the answer is a JSON array saved as
 * <folder>/answers/<same name>.json. No model is called from here and
 * nothing is spent. Every answer is checked before it is stored: the class
 * and the requirements it names must agree, and its quotation must be in the
 * announcement text that was frozen at `prepare`. A notice whose text has
 * changed since then is left for the next round.
 *
 * An assessment alone never takes a notice out of matching: only the
 * sponsor's designation or a person's decision does. An answer of "parent"
 * for an undesignated notice is stored as uncertain, marked for review, and
 * the notice stays matched. To confirm one, use `decide`.
 *
 * The audit set is every notice the old number rule called a parent
 * (any status), every notice the sponsor designates a parent, and every
 * notice that is open or waiting on its dates.
 */
import { config } from "dotenv";
import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  ANNOUNCEMENT_SCOPES,
  SCOPE_ASSESSMENT_INSTRUCTIONS,
  SCOPE_COLUMNS,
  SCOPE_LABEL,
  needsAssessment,
  sponsorParentDesignation,
  verifyScopeAssessment,
  type AnnouncementScope,
  type StoredScope,
} from "../src/lib/funding-opportunities/announcement-scope";
import { scopeDocument, type ScopeTextRow } from "../src/lib/funding-opportunities/announcement-scope-text";
import { reconcileAnnouncementScopes } from "../src/lib/services/announcement-scope-sync";

config({ path: ".env.local", quiet: true });

const args = process.argv.slice(2);
const command = args[0];
const flag = (name: string) => args.includes(name);
const APPLY = flag("--apply");

// `validate` reads files only, so the database is opened on first use and needs no credentials until then.
let client: SupabaseClient | null = null;
const db = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    if (!client) {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!url || !key) {
        console.error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (.env.local).");
        process.exit(1);
      }
      client = createClient(url, key, { auth: { persistSession: false } });
    }
    const value = (client as unknown as Record<string | symbol, unknown>)[prop];
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(client) : value;
  },
});

/** What one batch file may hold, in characters of announcement text. */
const BATCH_CHARS = 90_000;
const BATCH_MAX = 30;
const PAGE = 400;

type Notice = ScopeTextRow & Partial<StoredScope> & { status: string | null; availability: string | null; rd_announcement_class: string | null };
type Frozen = { id: string; number: string | null; title: string | null; availability: string | null; document: string; textHash: string; read: "full_text" | "synopsis"; scopeChars: number; truncated: boolean; file: string };

async function readAll(): Promise<{ notices: Notice[]; baseline: Map<string, { rd_announcement_class: string | null; fit_v3_is_parent: boolean }>; migrated: boolean }> {
  const availability = new Map<string, string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("funding_catalog").select("id, availability").order("id").range(from, from + 999);
    if (error) throw Error(error.message);
    for (const r of data ?? []) availability.set(r.id as string, r.availability as string);
    if ((data ?? []).length < 1000) break;
  }
  const columns = "id, title, opportunity_number, agency, activity_code, description, guide_sections, status, rd_announcement_class";
  let migrated = true;
  const notices: Notice[] = [];
  for (let from = 0; ; from += PAGE) {
    const read = (cols: string) => db.from("funding_opportunities").select(cols).order("id").range(from, from + PAGE - 1);
    let res = await read(migrated ? `${columns}, ${SCOPE_COLUMNS}` : columns);
    if (res.error && /announcement_scope/.test(res.error.message)) {
      migrated = false;
      res = await read(columns);
    }
    if (res.error) throw Error(res.error.message);
    const rows = (res.data ?? []) as unknown as Notice[];
    for (const r of rows) notices.push({ ...r, availability: availability.get(r.id) ?? null });
    if (rows.length < PAGE) break;
  }
  // What the old rules said, as the migration recorded it. Before the migration, the stored class is still the old one.
  const baseline = new Map<string, { rd_announcement_class: string | null; fit_v3_is_parent: boolean }>();
  if (migrated) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from("funding_announcement_scope_log").select("opportunity_id, prior").like("source", "baseline%").order("id").range(from, from + 999);
      if (error) throw Error(error.message);
      for (const r of data ?? []) baseline.set(r.opportunity_id as string, { rd_announcement_class: (r.prior as { rd_announcement_class?: string }).rd_announcement_class ?? null, fit_v3_is_parent: (r.prior as { fit_v3_is_parent?: boolean }).fit_v3_is_parent === true });
      if ((data ?? []).length < 1000) break;
    }
  } else {
    for (const r of notices) if (r.rd_announcement_class === "parent_notice" || sponsorParentDesignation(r.title)) baseline.set(r.id, { rd_announcement_class: r.rd_announcement_class, fit_v3_is_parent: sponsorParentDesignation(r.title) != null });
  }
  return { notices, baseline, migrated };
}

const inAuditSet = (n: Notice, baseline: Map<string, unknown>) => baseline.has(n.id) || sponsorParentDesignation(n.title) != null || n.availability === "open" || n.availability === "review";

function frozenOf(folder: string): Frozen[] {
  const path = join(folder, "documents.json");
  if (!existsSync(path)) throw Error(`No documents.json in ${folder}. Run prepare first.`);
  return JSON.parse(readFileSync(path, "utf8")) as Frozen[];
}

function answersOf(folder: string): Map<string, { answer: unknown; file: string }> {
  const dir = join(folder, "answers");
  const out = new Map<string, { answer: unknown; file: string }>();
  if (!existsSync(dir)) return out;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(join(dir, file), "utf8"));
    } catch {
      console.error(`  ${file}: not valid JSON, skipped`);
      continue;
    }
    for (const a of Array.isArray(parsed) ? parsed : []) if (a && typeof a === "object" && typeof (a as { id?: unknown }).id === "string") out.set((a as { id: string }).id, { answer: a, file });
  }
  return out;
}

async function status() {
  const { notices, baseline, migrated } = await readAll();
  if (!migrated) return console.log("The scope columns are not in this database yet (migration 20270104100000).");
  const count = new Map<string, number>();
  let stale = 0;
  let review = 0;
  for (const n of notices) {
    const k = `${n.announcement_scope ?? "(not classified)"} · ${n.announcement_scope_basis ?? "-"} · ${n.availability}`;
    count.set(k, (count.get(k) ?? 0) + 1);
    if (inAuditSet(n, baseline) && needsAssessment({ announcement_scope_basis: n.announcement_scope_basis ?? null, announcement_scope_text_hash: n.announcement_scope_text_hash ?? null, announcement_scope_evidence: n.announcement_scope_evidence ?? null }, scopeDocument(n).textHash)) stale += 1;
    if (n.announcement_scope_evidence?.review) review += 1;
  }
  for (const [k, v] of Array.from(count).sort()) console.log(`${String(v).padStart(6)}  ${k}`);
  console.log(`\n${notices.length} notices. ${stale} in the audit set need a reading. ${review} marked for a person to look at.`);
}

async function sweep() {
  const r = await reconcileAnnouncementScopes(db, { apply: APPLY });
  if (!r.migrated) return console.log("The scope columns are not in this database yet (migration 20270104100000).");
  console.log(`${APPLY ? "APPLIED" : "DRY RUN"}: ${r.checked} notices checked, ${r.changes.length} to change${APPLY ? `, ${r.written} written` : ""}.`);
  for (const c of r.changes.slice(0, 60)) console.log(`  ${c.number ?? c.id}: ${c.from ?? "not classified"} -> ${c.to ?? "not classified"}  ${c.title?.slice(0, 90) ?? ""}`);
  for (const e of r.errors) console.error(`  error: ${e}`);
}

async function prepare(folder: string) {
  const { notices, baseline } = await readAll();
  const all = flag("--all");
  mkdirSync(join(folder, "prompts"), { recursive: true });
  mkdirSync(join(folder, "answers"), { recursive: true });
  if (existsSync(join(folder, "documents.json"))) throw Error(`${folder} already holds a prepared round. Use a new folder; a prepared round is never overwritten.`);
  const chosen = notices
    .filter((n) => inAuditSet(n, baseline))
    .map((n) => ({ n, doc: scopeDocument(n) }))
    .filter(({ n, doc }) => all || needsAssessment({ announcement_scope_basis: n.announcement_scope_basis ?? null, announcement_scope_text_hash: n.announcement_scope_text_hash ?? null, announcement_scope_evidence: n.announcement_scope_evidence ?? null }, doc.textHash))
    .sort((a, b) => (a.n.opportunity_number ?? "").localeCompare(b.n.opportunity_number ?? "") || a.n.id.localeCompare(b.n.id));

  const frozen: Frozen[] = [];
  let batch: Array<{ n: Notice; doc: ReturnType<typeof scopeDocument> }> = [];
  let size = 0;
  let index = 0;
  const flush = () => {
    if (!batch.length) return;
    index += 1;
    const file = `batch-${String(index).padStart(3, "0")}`;
    const body = [
      SCOPE_ASSESSMENT_INSTRUCTIONS,
      `\nReturn ONLY a JSON array with one object per announcement below, in the same order, and nothing else:\n[{"id": "<the id on the NOTICE line>", "scope": "parent|broad_targeted|scientific|eligibility|uncertain", "targets": ["..."], "reason": "...", "quote": "...", "confidence": "high|medium|low"}]\n\nThere are ${batch.length} announcements in this file.`,
      ...batch.map(({ n, doc }) => `\n===== NOTICE ${n.id} =====\n${doc.document}\n===== END ${n.id} =====`),
    ].join("\n");
    writeFileSync(join(folder, "prompts", `${file}.md`), body);
    for (const { n, doc } of batch) frozen.push({ id: n.id, number: n.opportunity_number, title: n.title, availability: n.availability, document: doc.document, textHash: doc.textHash, read: doc.read, scopeChars: doc.scopeChars, truncated: doc.truncated, file });
    batch = [];
    size = 0;
  };
  for (const item of chosen) {
    if (batch.length && (size + item.doc.document.length > BATCH_CHARS || batch.length >= BATCH_MAX)) flush();
    batch.push(item);
    size += item.doc.document.length;
  }
  flush();
  writeFileSync(join(folder, "documents.json"), JSON.stringify(frozen));
  const full = frozen.filter((f) => f.read === "full_text").length;
  console.log(`${frozen.length} notices in ${index} files under ${join(folder, "prompts")}.`);
  console.log(`  ${full} read from the full announcement, ${frozen.length - full} from the synopsis only. ${frozen.filter((f) => f.truncated).length} long descriptions cut at ${"14,000"} characters.`);
  console.log(`  ${frozen.reduce((s, f) => s + f.document.length, 0).toLocaleString("en-US")} characters of text in all.`);
  console.log(`Save each answer as ${join(folder, "answers")}/<file name>.json`);
}

function check(folder: string, now: string) {
  const frozen = frozenOf(folder);
  const answers = answersOf(folder);
  const good: Array<{ f: Frozen; stored: StoredScope }> = [];
  const bad: Array<{ f: Frozen; error: string; file: string }> = [];
  const missing: Frozen[] = [];
  for (const f of frozen) {
    const a = answers.get(f.id);
    if (!a) {
      missing.push(f);
      continue;
    }
    const v = verifyScopeAssessment(a.answer, { id: f.id, title: f.title, document: f.document, textHash: f.textHash, read: f.read }, { now, reader: process.env.SCOPE_READER?.trim() || "Claude, from the frozen announcement text" });
    if (v.ok) good.push({ f, stored: v.stored });
    else bad.push({ f, error: v.error, file: a.file });
  }
  return { frozen, good, bad, missing };
}

function validate(folder: string) {
  const { frozen, good, bad, missing } = check(folder, new Date().toISOString());
  console.log(`${frozen.length} notices: ${good.length} answers pass, ${bad.length} fail, ${missing.length} not answered yet.`);
  const by = new Map<string, number>();
  for (const g of good) by.set(g.stored.announcement_scope ?? "-", (by.get(g.stored.announcement_scope ?? "-") ?? 0) + 1);
  for (const s of ANNOUNCEMENT_SCOPES) if (by.get(s)) console.log(`  ${SCOPE_LABEL[s].padEnd(26)} ${by.get(s)}`);
  for (const b of bad) console.log(`  FAIL ${b.file} ${b.f.number ?? b.f.id}: ${b.error}`);
  const files = Array.from(new Set(missing.map((m) => m.file))).sort();
  if (files.length) console.log(`  Files with unanswered notices: ${files.join(", ")}`);
  writeFileSync(join(folder, "failed.json"), JSON.stringify(bad.map((b) => ({ id: b.f.id, number: b.f.number, file: b.file, error: b.error })), null, 1));
}

async function importAnswers(folder: string) {
  const now = new Date().toISOString();
  const { good, bad, missing } = check(folder, now);
  const { notices } = await readAll();
  const byId = new Map(notices.map((n) => [n.id, n]));
  let written = 0;
  let same = 0;
  let moved = 0;
  let held = 0;
  const errors: string[] = [];
  for (const { f, stored } of good) {
    const live = byId.get(f.id);
    if (!live) continue;
    // The text was read as it stood at prepare. If it has changed, the answer is about a different document.
    if (scopeDocument(live).textHash !== f.textHash) {
      moved += 1;
      continue;
    }
    // A person's decision is not overwritten by a reading.
    if (live.announcement_scope_basis === "reviewer") {
      held += 1;
      continue;
    }
    if (live.announcement_scope === stored.announcement_scope && live.announcement_scope_basis === stored.announcement_scope_basis && live.announcement_scope_text_hash === stored.announcement_scope_text_hash && live.announcement_scope_reason === stored.announcement_scope_reason) {
      same += 1;
      continue;
    }
    if (!APPLY) {
      written += 1;
      continue;
    }
    const { error } = await db.from("funding_opportunities").update(stored).eq("id", f.id);
    if (error) errors.push(`${f.number ?? f.id}: ${error.message}`);
    else written += 1;
  }
  console.log(`${APPLY ? "APPLIED" : "DRY RUN"}: ${written} ${APPLY ? "stored" : "to store"}, ${same} already stored, ${moved} skipped because the text changed since prepare, ${held} held by a person's decision, ${bad.length} failed checks, ${missing.length} unanswered.`);
  for (const e of errors) console.error(`  error: ${e}`);
}

async function decide() {
  const [, number, scope, reason] = args;
  if (!number || !ANNOUNCEMENT_SCOPES.includes(scope as AnnouncementScope) || !reason || reason.startsWith("--") || reason.trim().length < 20) throw Error('Usage: decide <opportunity number> <parent|broad_targeted|scientific|eligibility|uncertain> "<reason, at least a sentence>" [--apply]');
  const { data, error } = await db.from("funding_opportunities").select(`id, title, opportunity_number, ${SCOPE_COLUMNS}`).eq("opportunity_number", number);
  if (error) throw Error(error.message);
  if (!data?.length) throw Error(`No notice numbered ${number}.`);
  for (const row of data as unknown as Array<StoredScope & { id: string; title: string }>) {
    console.log(`${row.title}\n  now: ${row.announcement_scope ?? "not classified"} (${row.announcement_scope_basis ?? "-"})  ->  ${scope} (reviewer)`);
    if (!APPLY) continue;
    const next: StoredScope = { announcement_scope: scope as AnnouncementScope, announcement_scope_basis: "reviewer", announcement_scope_reason: reason.trim(), announcement_scope_evidence: { ...row.announcement_scope_evidence, review: null, reader: "A person's decision" }, announcement_scope_text_hash: row.announcement_scope_text_hash, announcement_scope_at: new Date().toISOString() };
    const { error: e } = await db.from("funding_opportunities").update(next).eq("id", row.id);
    if (e) throw Error(e.message);
  }
  console.log(APPLY ? "Stored." : "DRY RUN. Add --apply to store it.");
}

async function report(folder: string) {
  const { notices, baseline, migrated } = await readAll();
  if (!migrated) throw Error("The scope columns are not in this database yet.");
  const set = notices.filter((n) => inAuditSet(n, baseline));
  const rows = set.map((n) => {
    const was = baseline.get(n.id);
    return {
      id: n.id,
      number: n.opportunity_number,
      title: n.title,
      availability: n.availability,
      was_labelled_parent_by_number: was?.rd_announcement_class === "parent_notice",
      was_parent_in_fit_v3: was?.fit_v3_is_parent === true,
      scope: n.announcement_scope ?? null,
      basis: n.announcement_scope_basis ?? null,
      reason: n.announcement_scope_reason ?? null,
      quote: n.announcement_scope_evidence?.quote ?? null,
      targets: n.announcement_scope_evidence?.targets ?? [],
      confidence: n.announcement_scope_evidence?.confidence ?? null,
      read: n.announcement_scope_evidence?.read ?? null,
      proposed: n.announcement_scope_evidence?.proposed ?? null,
      review: n.announcement_scope_evidence?.review ?? null,
    };
  });
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "report.json"), JSON.stringify(rows, null, 1));
  const cell = (v: unknown) => `"${String(Array.isArray(v) ? v.join("; ") : v ?? "").replace(/"/g, '""')}"`;
  const head = Object.keys(rows[0] ?? {});
  writeFileSync(join(folder, "report.csv"), [head.join(","), ...rows.map((r) => head.map((h) => cell((r as Record<string, unknown>)[h])).join(","))].join("\n"));

  const labelled = rows.filter((r) => r.was_labelled_parent_by_number);
  const tally = (list: typeof rows) => {
    const m = new Map<string, number>();
    for (const r of list) m.set(r.scope ?? "(not classified)", (m.get(r.scope ?? "(not classified)") ?? 0) + 1);
    return Array.from(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ");
  };
  console.log(`Audit set: ${rows.length} notices.`);
  console.log(`Labelled parent by the old number rule: ${labelled.length}  ->  ${tally(labelled)}`);
  console.log(`  of those open now: ${labelled.filter((r) => r.availability === "open").length}  ->  ${tally(labelled.filter((r) => r.availability === "open"))}`);
  console.log(`Parent in Fit-v3 before: ${rows.filter((r) => r.was_parent_in_fit_v3).length}  ->  ${tally(rows.filter((r) => r.was_parent_in_fit_v3))}`);
  console.log(`Open or date-check notices never labelled parent: ${rows.filter((r) => !r.was_labelled_parent_by_number && !r.was_parent_in_fit_v3).length}  ->  ${tally(rows.filter((r) => !r.was_labelled_parent_by_number && !r.was_parent_in_fit_v3))}`);
  console.log(`Marked for a person to look at: ${rows.filter((r) => r.review).length}`);
  console.log(`Written: ${join(folder, "report.json")}, report.csv`);
}

async function main() {
  const folder = args[1] && !args[1].startsWith("--") ? args[1] : null;
  if (command === "status") return status();
  if (command === "sweep") return sweep();
  if (command === "decide") return decide();
  if (!folder) throw Error("Usage: npm run scope -- status | sweep | prepare <folder> | validate <folder> | import <folder> | decide <number> <scope> <reason> | report <folder>");
  if (command === "prepare") return prepare(folder);
  if (command === "validate") return validate(folder);
  if (command === "import") return importAnswers(folder);
  if (command === "report") return report(folder);
  throw Error(`Unknown command "${command}".`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
