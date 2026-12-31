/**
 * Research questions and findings for the themes on a person's Research page
 * (src/lib/orbit/people/theme-writeups.ts), and the Research overview at the
 * top of that page (src/lib/orbit/people/research-overview.ts).
 *
 * They are written through a browser chat, one chat for each person, so they
 * cost nothing against any paid budget. This script prepares the requests
 * and takes the replies back. It never calls a model.
 *
 *   npx tsx scripts/theme-writeups.ts plan
 *       READ ONLY. How many people and named themes there are, how many
 *       themes have a write-up on file, how many people have a Research
 *       overview on file, and how many of the papers have an abstract to
 *       write findings from.
 *
 *   npx tsx scripts/theme-writeups.ts prompts <folder> [--limit N] [--investigator <id>[,<id>…]] [--all] [--overview-only]
 *       READ ONLY on the database. Writes one request for each person who
 *       has a named theme without a write-up, or no Research overview, into
 *       <folder>/prompts/, the
 *       same request as data into <folder>/requests/, and
 *       <folder>/manifest.json saying whose each file is. --all writes
 *       every person's, with a write-up or not. Where the person has no
 *       overview on file the request holds every named theme of theirs and
 *       asks for the overview too, in the same chat. A request holds theme
 *       names, subjects, and published titles and abstracts. The person is
 *       not named in it, though a published title or abstract can carry a
 *       surname.
 *       --overview-only writes a request for each person with no overview
 *       on file and asks for the overview alone, nothing about each theme:
 *       for when the themes' write-ups are already written.
 *       Where a paper the person led has no abstract on file, PubMed is
 *       asked for it by the paper's number, and nothing else is sent. Those
 *       abstracts go into the request and nowhere else: nothing is written
 *       to the database. --no-pubmed leaves PubMed unasked.
 *
 *   npx tsx scripts/theme-writeups.ts accept <folder> [--apply]
 *       Reads <folder>/answers/<id>.json ({ raw, label }) or <id>.txt, checks
 *       each reply against its request, theme by theme, and prints the
 *       result. Nothing is written without --apply. With it, each theme
 *       that passed every check is saved to theme_writeups; one that failed
 *       is left out, and its chapter goes on showing what it does today. An
 *       overview that passed its checks is saved to research_overviews.
 *
 * Keep <folder> outside the repository: the manifest holds ids, and the
 * repository is public.
 */
import { config } from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fetchPubmedRecordsXml } from "../src/lib/community/pubmed-ingest";
import { parsePubmedAbstract } from "../src/lib/community/pubmed-record";
import { readAtlasRecord } from "../src/lib/orbit/people/atlas-source";
import { acceptOverview, acceptWriteups, writeupPrompt, writeupRequest, OVERVIEW_PROTOCOL, WRITEUP_ABSTRACTS, WRITEUP_PROTOCOL, type ThemeInput, type WriteupRequest } from "../src/lib/orbit/people/theme-writeup-request";
import { writeupKey } from "../src/lib/orbit/people/theme-writeups";

config({ path: ".env.local", quiet: true });
const TABLE = "theme_writeups";
const OVERVIEWS = "research_overviews";
/** What a browser chat is reported as when its answer file names no model. */
const BROWSER_MODEL = "Claude Opus 5.6";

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

type Person = { id: string; names: string[] };

/** Everyone Atlas holds who is still in the directory, in a fixed order. */
async function people(db: SupabaseClient): Promise<Person[]> {
  const linked: string[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("atlas_people_summary").select("investigator_id").not("investigator_id", "is", null).order("person_id").range(from, from + 999);
    if (error) throw Error(error.message);
    for (const r of data ?? []) linked.push(r.investigator_id as string);
    if ((data ?? []).length < 1000) break;
  }
  const out: Person[] = [];
  for (let i = 0; i < linked.length; i += 200) {
    const { data, error } = await db.from("investigators").select("id, full_name, first_name, last_name").in("id", linked.slice(i, i + 200)).is("archived_at", null);
    if (error) throw Error(error.message);
    for (const r of (data ?? []) as Array<{ id: string; full_name: string | null; first_name: string | null; last_name: string | null }>) out.push({ id: r.id, names: [r.full_name, r.last_name].filter((n): n is string => !!n && n.trim().length >= 3) });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** The longest abstract on file for each paper, by PubMed number. */
async function abstracts(db: SupabaseClient, pmids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < pmids.length; i += 150) {
    const { data, error } = await db.from("investigator_publications").select("pmid, abstract").in("pmid", pmids.slice(i, i + 150)).not("abstract", "is", null);
    if (error) throw Error(error.message);
    for (const r of (data ?? []) as Array<{ pmid: string | number; abstract: string }>) if ((out.get(String(r.pmid))?.length ?? 0) < r.abstract.length) out.set(String(r.pmid), r.abstract);
  }
  return out;
}

/** The themes on file with a write-up, as "person theme". */
async function written(db: SupabaseClient): Promise<Set<string> | null> {
  const out = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(TABLE).select("investigator_id, theme").order("investigator_id").order("theme").range(from, from + 999);
    if (error) {
      if (/does not exist|schema cache|could not find/i.test(error.message)) return null;
      throw Error(error.message);
    }
    for (const r of data ?? []) out.add(`${r.investigator_id} ${r.theme}`);
    if ((data ?? []).length < 1000) return out;
  }
}

/** The people with a Research overview on file. Null where the table is not there yet. */
async function overviews(db: SupabaseClient): Promise<Set<string> | null> {
  const out = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(OVERVIEWS).select("investigator_id").order("investigator_id").range(from, from + 999);
    if (error) {
      if (/does not exist|schema cache|could not find/i.test(error.message)) return null;
      throw Error(error.message);
    }
    for (const r of data ?? []) out.add(r.investigator_id as string);
    if ((data ?? []).length < 1000) return out;
  }
}

type Asked = { person: Person; themes: ThemeInput[]; led: number; withAbstract: number };

/** Abstracts PubMed holds, by paper number. Only numbers are sent. A paper PubMed gives no abstract for is simply absent. */
async function fromPubmed(pmids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!pmids.length) return out;
  for (const [pmid, xml] of await fetchPubmedRecordsXml([...pmids])) {
    const abstract = parsePubmedAbstract(xml);
    if (abstract) out.set(pmid, abstract);
  }
  return out;
}

/** One person's named themes as a request reads them. Null when Atlas holds no named theme with papers for them. */
async function inputs(db: SupabaseClient, person: Person, opts: { pubmed?: boolean } = {}): Promise<Asked | null> {
  const answer = await readAtlasRecord(db, person.id, { alone: true });
  if (answer.state !== "ready") return null;
  const { record } = answer;
  const counted = record.papers.filter((p) => !p.uncounted && p.decision === "accept");
  const found = await abstracts(db, counted.filter((p) => p.led && /^\d+$/.test(p.pmid)).map((p) => p.pmid));
  if (opts.pubmed) {
    // Only the papers a request could carry: in each theme, the typical ones and the newest the person led.
    const wanted = record.themes.flatMap((t, k) => {
      if (t.other) return [];
      const typical = new Set(t.typical ?? []);
      const led = counted.filter((p) => p.k === k && p.led && /^\d+$/.test(p.pmid)).sort((a, b) => Number(typical.has(b.pmid)) - Number(typical.has(a.pmid)) || (b.year || 0) - (a.year || 0));
      return led.slice(0, WRITEUP_ABSTRACTS + 4).filter((p) => (found.get(p.pmid)?.length ?? 0) < 200).map((p) => p.pmid);
    });
    for (const [pmid, abstract] of await fromPubmed(wanted)) found.set(pmid, abstract);
  }
  const themes = record.themes.flatMap((t, k): ThemeInput[] => {
    if (t.other) return [];
    const mine = counted.filter((p) => p.k === k);
    return mine.length ? [{ theme: t.name, subjects: t.subjects, methods: t.methods, typical: t.typical, papers: mine.map((p) => ({ pmid: p.pmid, year: p.year || null, journal: p.journal, led: p.led, title: p.title, abstract: p.led ? found.get(p.pmid) ?? null : null })) }] : [];
  });
  if (!themes.length) return null;
  const led = themes.flatMap((t) => t.papers).filter((p) => p.led);
  return { person, themes, led: led.length, withAbstract: led.filter((p) => (p.abstract ?? "").length >= 200).length };
}

async function plan() {
  const db = client();
  const everyone = await people(db);
  const have = await written(db);
  const haveOverview = await overviews(db);
  let named = 0, done = 0, withThemes = 0, led = 0, withAbstract = 0, noFindings = 0, withOverview = 0;
  for (const person of everyone) {
    const asked = await inputs(db, person);
    if (!asked) continue;
    withThemes++;
    if (haveOverview?.has(person.id)) withOverview++;
    led += asked.led;
    withAbstract += asked.withAbstract;
    for (const t of asked.themes) {
      named++;
      if (have?.has(`${person.id} ${writeupKey(t.theme)}`)) done++;
      if (!t.papers.some((p) => p.led && (p.abstract ?? "").length >= 200)) noFindings++;
    }
  }
  console.log(`People Atlas holds, still in the directory: ${everyone.length}. With at least one named theme: ${withThemes}.`);
  console.log(`Named themes: ${named}. With a write-up on file: ${have ? done : "the table is not there yet"}.`);
  console.log(`People with a Research overview on file: ${haveOverview ? withOverview : "the table is not there yet"}.`);
  console.log(`Papers they led in those themes: ${led}. With an abstract on file: ${withAbstract}.`);
  console.log(`Themes with no led paper that has an abstract on file: ${noFindings}. PubMed is asked for those when requests are written.`);
  console.log(`One chat for each person: ${withThemes} chats for everyone.`);
}

async function prompts(folder: string) {
  const db = client();
  const limit = Number(arg("limit") ?? "0") || Infinity;
  const only = arg("investigator")?.split(",").map((s) => s.trim()).filter(Boolean);
  const all = process.argv.includes("--all");
  const pubmed = !process.argv.includes("--no-pubmed");
  const overviewOnly = process.argv.includes("--overview-only");
  const have = all ? null : await written(db);
  const haveOverview = all ? null : await overviews(db);
  mkdirSync(`${folder}/prompts`, { recursive: true });
  mkdirSync(`${folder}/requests`, { recursive: true });
  mkdirSync(`${folder}/answers`, { recursive: true });
  const manifest: Array<{ id: string; investigator_id: string; request: string; themes: string[]; overview: boolean; alone?: boolean }> = [];
  for (const person of await people(db)) {
    if (manifest.length >= limit) break;
    if (only && !only.includes(person.id)) continue;
    const asked = await inputs(db, person, { pubmed });
    if (!asked) continue;
    // An overview is written from every named theme, so a person without one is asked about all of theirs.
    const overview = !haveOverview?.has(person.id);
    if (overviewOnly && !overview) continue;
    const themes = have && !overview ? asked.themes.filter((t) => !have.has(`${person.id} ${writeupKey(t.theme)}`)) : asked.themes;
    const req = writeupRequest(themes);
    if (!req) continue;
    const text = writeupPrompt(req, { overview: overviewOnly ? "only" : overview });
    const id = `person-${String(manifest.length + 1).padStart(3, "0")}`;
    writeFileSync(`${folder}/prompts/${id}.txt`, text);
    writeFileSync(`${folder}/requests/${id}.json`, JSON.stringify(req));
    manifest.push({ id, investigator_id: person.id, request: req.request, themes: req.themes.map((t) => t.theme), overview, ...(overviewOnly ? { alone: true } : {}) });
  }
  writeFileSync(`${folder}/manifest.json`, JSON.stringify(manifest, null, 1));
  console.log(`${manifest.length} requests written to ${folder}/prompts (${manifest.reduce((n, m) => n + m.themes.length, 0)} themes, ${manifest.filter((m) => m.overview).length} with an overview asked for). Put each reply in ${folder}/answers/<id>.json as { "raw": "...", "label": "<model>" } or <id>.txt.`);
}

async function accept(folder: string) {
  const apply = process.argv.includes("--apply");
  const db = client();
  const manifest = JSON.parse(readFileSync(`${folder}/manifest.json`, "utf8")) as Array<{ id: string; investigator_id: string; request: string; overview?: boolean; alone?: boolean }>;
  const names = new Map((await people(db)).map((p) => [p.id, p.names] as const));
  let saved = 0, passed = 0, failed = 0, missing = 0, overviewsPassed = 0, overviewsFailed = 0, overviewsSaved = 0;
  for (const m of manifest) {
    const json = `${folder}/answers/${m.id}.json`, txt = `${folder}/answers/${m.id}.txt`;
    if (!existsSync(json) && !existsSync(txt)) {
      missing++;
      continue;
    }
    const answer = existsSync(json) ? (JSON.parse(readFileSync(json, "utf8")) as { raw: string; label?: string }) : { raw: readFileSync(txt, "utf8") };
    const req = JSON.parse(readFileSync(`${folder}/requests/${m.id}.json`, "utf8")) as WriteupRequest;
    let verdicts;
    let overview = null;
    try {
      // A name the request's own titles and abstracts carry (a surname that is also a word, or a named method) cannot be held against the reply.
      const asked = JSON.stringify(req).toLowerCase();
      const avoid = (names.get(m.investigator_id) ?? []).filter((n) => !new RegExp(`\\b${n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(asked));
      // A chat asked for the overview alone wrote nothing about each theme, so there is nothing of theirs to check.
      verdicts = m.alone ? [] : acceptWriteups(req, answer.raw, avoid);
      overview = m.overview ? acceptOverview(req, answer.raw, avoid) : null;
    } catch (e) {
      if (m.alone) overviewsFailed++;
      else failed += req.themes.length;
      console.log(`${m.id}: turned away whole. ${(e as Error).message}`);
      continue;
    }
    for (const v of verdicts) {
      if (!v.ok) {
        failed++;
        console.log(`${m.id} · ${v.theme}: turned away, ${v.why}.`);
        continue;
      }
      passed++;
      console.log(`${m.id} · ${v.theme}: passed (${v.writeup.questions.length} questions, ${v.writeup.findings.length} findings).`);
      if (!apply) continue;
      const { error } = await db.from(TABLE).upsert({ investigator_id: m.investigator_id, theme: writeupKey(v.theme), protocol: WRITEUP_PROTOCOL, model: (answer.label ?? BROWSER_MODEL).slice(0, 120), at: new Date().toISOString(), text: v.writeup }, { onConflict: "investigator_id,theme" });
      if (error) throw Error(error.message);
      saved++;
    }
    if (!overview) continue;
    if (!overview.ok) {
      overviewsFailed++;
      console.log(`${m.id} · overview: turned away, ${overview.why}.`);
      continue;
    }
    overviewsPassed++;
    console.log(`${m.id} · overview: passed.`);
    if (!apply) continue;
    const { error } = await db.from(OVERVIEWS).upsert({ investigator_id: m.investigator_id, protocol: OVERVIEW_PROTOCOL, model: (answer.label ?? BROWSER_MODEL).slice(0, 120), at: new Date().toISOString(), text: overview.overview }, { onConflict: "investigator_id" });
    if (error) throw Error(error.message);
    overviewsSaved++;
  }
  console.log(`\n${passed} themes passed, ${failed} turned away, ${missing} requests with no answer yet. Overviews: ${overviewsPassed} passed, ${overviewsFailed} turned away.${apply ? ` ${saved} themes and ${overviewsSaved} overviews saved.` : " Nothing was saved: run again with --apply to save the ones that passed."}`);
}

const [command, folder] = process.argv.slice(2);
const run = command === "plan" ? plan() : command === "prompts" && folder ? prompts(folder) : command === "accept" && folder ? accept(folder) : Promise.reject(Error("Usage: theme-writeups.ts plan | prompts <folder> [--limit N] [--investigator <id>] [--all] [--overview-only] | accept <folder> [--apply]"));
run.catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
