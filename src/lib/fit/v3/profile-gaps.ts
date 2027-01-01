/**
 * Prospera only. Add the first dated Fit profile after an investigator is
 * linked. An existing row (even an empty one) belongs to the explicit
 * refresh workflow. No grade, queue, link, embedding or Atlas writer here.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  assertSupportedContract, ATLAS_COPY_COLUMNS_MINOR, grantSchema, paperSchema, profileSchema, themeSchema, trialSchema,
} from "@/lib/atlas-share/contract";
import { atlasAwardLines, atlasRecordLines, atlasSearchText, type AtlasGradingRow } from "@/lib/atlas-share/fit-records";
import { searchHash } from "@/lib/atlas-share/grading-row";
import { sortGrants, sortPapers, sortTrials } from "@/lib/atlas-share/people";
import { screeningRequest } from "./eligibility";
import { announcementText, directInput } from "./grade-input";

const id = z.uuid();
const person = z.string().min(1).refine((s) => s === s.trim());
const count = z.number().int().nonnegative();
const link = z.object({ investigator_id: id, person_id: person, linked_at: z.string().min(1) });
const saved = link.omit({ linked_at: true });
const summary = saved.extend({ accepted_papers: count, award_families: count, trials: count });
type Gap = z.infer<typeof summary> & { linked_at: string };
const assignment = z.object({
  investigator_id: id, opportunity_id: id, token: z.string().min(1), initial: z.boolean(),
  grade: z.string().nullable(), screen: z.string().nullable(), screen_day: z.string().nullable(),
  second: z.string().nullable(), challenge_grade: z.string().nullable(),
});
const source = z.object({
  generation: z.number().int().positive(),
  contract_version: z.string(),
  columns_minor: count.min(ATLAS_COPY_COLUMNS_MINOR),
  synced_at: z.string().datetime({ offset: true }),
  results_sha256: z.string().regex(/^[a-f0-9]{64}$/),
  page_sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
const columns = (schema: z.ZodObject) => Object.keys(schema.shape).join(",");
const chunkSize = 50;

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}

type Page = { data: unknown[] | null; error: unknown; count: number | null };
// A failed or capped page is not evidence that a record is missing.
async function read<S extends z.ZodType>(schema: S, page: (from: number, to: number) => PromiseLike<Page>) {
  const rows: z.output<S>[] = [];
  let total: number | undefined;
  do {
    const { data, error, count: n } = await page(rows.length, rows.length + 499);
    check(!error && data && n !== null && Number.isSafeInteger(n), "Fit profile read failed");
    check((total === undefined || n === total) && data.length === Math.min(500, n - rows.length), "Incomplete Fit profile read");
    rows.push(...z.array(schema).parse(data));
    total = n;
  } while (rows.length < total);
  return rows;
}

function by<T>(rows: T[], key: (r: T) => string) {
  const m = new Map(rows.map((r) => [key(r), r]));
  check(m.size === rows.length, "Conflicting Fit profile identities");
  return m;
}

async function snapshot(db: SupabaseClient) {
  const { data, error } = await db.from("atlas_sync_state").select(columns(source)).single();
  check(!error, "Fit evidence copy unavailable");
  const stamp = source.parse(data);
  assertSupportedContract(stamp.contract_version);
  return stamp;
}

// Fetch only public fields used by Fit. Database order determines P/G/T keys.
// The topic text has its own ordering, using the same helpers as a full refresh.
const fields = {
  profiles: profileSchema.pick({ person_id: true, research_brief: true, profile_statement: true,
    profile_interests: true, title: true, department: true }),
  themes: themeSchema.pick({ person_id: true, community: true, theme_index: true, is_primary: true, is_other: true,
    name: true, field: true, summary: true, subjects: true, methods: true }),
  papers: paperSchema.pick({ person_id: true, generation: true, pmid: true, title: true, year: true, author_role: true,
    is_correction_notice: true, retracted: true }),
  grants: grantSchema.pick({ person_id: true, award_key: true, title: true, years: true, last_funded_year: true,
    core_projects: true, status: true, project_end: true, roles: true }),
  trials: trialSchema.pick({ person_id: true, nct: true, title: true, role: true, start_date: true }),
};

async function build(db: SupabaseClient, gaps: Gap[], generation: number) {
  const ids = gaps.map((r) => r.person_id);
  const page = (table: keyof typeof fields) => (from: number, to: number) => {
    let q = db.from("atlas_" + table).select(columns(fields[table]), { count: "exact" }).in("person_id", ids).order("person_id");
    if (table === "papers") q = q.eq("is_correction_notice", false).eq("retracted", false)
      .order("year", { ascending: false, nullsFirst: false }).order("pmid");
    if (table === "grants") q = q.order("last_funded_year", { ascending: false, nullsFirst: false }).order("award_key");
    if (table === "trials") q = q.order("nct");
    if (table === "themes") q = q.eq("is_primary", true).eq("is_other", false).order("community").order("theme_index");
    return q.range(from, to);
  };
  const [profiles, themes, papers, grants, trials] = await Promise.all([
    read(fields.profiles, page("profiles")), read(fields.themes, page("themes")),
    read(fields.papers, page("papers")), read(fields.grants, page("grants")), read(fields.trials, page("trials")),
  ]);
  for (const list of [profiles, themes, papers, grants, trials])
    check(list.every((r) => ids.includes(r.person_id)), "Unexpected investigator");
  const profile = by(profiles, (r) => r.person_id);
  by(themes, (t) => JSON.stringify([t.person_id, t.community, t.theme_index]));
  by(papers, (p) => JSON.stringify([p.person_id, p.pmid]));
  by(grants, (g) => JSON.stringify([g.person_id, g.award_key]));
  by(trials, (t) => JSON.stringify([t.person_id, t.nct]));
  check(papers.every((p) => p.generation === generation && !p.retracted && !p.is_correction_notice), "Inconsistent publication");
  return gaps.map((gap) => {
    const { investigator_id, person_id, linked_at } = gap;
    const own = (r: { person_id: string }) => r.person_id === person_id;
    const works = { papers: papers.filter(own), grants: grants.filter(own), trials: trials.filter(own) };
    const details = profile.get(person_id);
    check(details && works.papers.length === gap.accepted_papers && works.grants.length === gap.award_families &&
      works.trials.length === gap.trials, "Incomplete Fit evidence");
    const { records, limited } = atlasRecordLines(works);
    const awards = atlasAwardLines(works.grants);
    const search_text = atlasSearchText({ profile: details, themes: themes.filter(own), papers: sortPapers(works.papers),
      grants: sortGrants(works.grants), trials: sortTrials(works.trials) });
    check(search_text.trim() && Object.keys(records).length > 0, "No usable Fit evidence");
    return { investigator_id, person_id, linked_at, records, limited, awards, search_text,
      search_hash: searchHash(search_text), atlas_generation: generation } satisfies AtlasGradingRow & { linked_at: string };
  });
}

export type ProfileCheck = {
  state: "disabled" | "checked" | "filled";
  active: number; existing: number; unlinked: number; empty: number; conflicts: number;
  pending: number; ready: number; inserted: number;
  history: { same: number; changed: number; unverified: number };
};

// The poller can resume an incomplete assessment as soon as evidence
// appears. Defer that person without blocking unrelated additions.
async function jobState(db: SupabaseClient, gaps: Gap[]) {
  const fields = "investigator_id,opportunity_id,token,initial,grade:run->answer->>grade,screen:screening->>request,screen_day:screening->>as_of," +
    "second:structured->run->answer->>grade,challenge_grade:challenge->run->answer->>grade";
  const rows = await read(assignment, (a, b) => db.from("fit_v3_jobs").select(fields, { count: "exact" })
    .eq("active", true).in("investigator_id", gaps.map((g) => g.investigator_id))
    .order("investigator_id").order("opportunity_id").order("token").range(a, b));
  by(rows, (j) => [j.investigator_id, j.opportunity_id, j.token].join("/"));
  const pending = new Set<string>();
  const keys = new Map<string, string[]>();
  for (const j of rows) {
    if (!j.grade || (!j.initial && ["Strong", "Moderate"].includes(j.grade) && (!j.second || !j.challenge_grade)))
      pending.add(j.investigator_id);
    const person = keys.get(j.investigator_id) ?? [];
    person.push([j.opportunity_id, j.token, j.screen].join("/"));
    keys.set(j.investigator_id, person);
  }
  return { pending, keys, jobs: rows.filter((j) => !pending.has(j.investigator_id)) };
}

// No judgment is transferred. Compare the exact public inputs, including
// the original screening date, and report differences as historical only.
async function compareHistory(db: SupabaseClient, profiles: AtlasGradingRow[], jobs: z.infer<typeof assignment>[],
  counts: ProfileCheck["history"]) {
  const people = by(profiles, (p) => p.investigator_id);
  const notice = z.object({ id, title: z.string().nullable(), opportunity_number: z.string().nullable(), guide_sections: z.unknown() });
  const ids = [...new Set(jobs.map((j) => j.opportunity_id))];
  for (let start = 0; start < ids.length; start += 15) {
    const group = ids.slice(start, start + 15);
    const docs = await read(notice, (a, b) => db.from("funding_opportunities").select(columns(notice), { count: "exact" })
      .in("id", group).order("id").range(a, b));
    const notices = by(docs, (n) => n.id);
    for (const j of jobs) {
      if (!group.includes(j.opportunity_id)) continue;
      const p = people.get(j.investigator_id)!;
      const n = notices.get(j.opportunity_id);
      const sponsor_document = announcementText(n?.guide_sections);
      if (!n?.title || !n.opportunity_number || !sponsor_document || !j.screen || !j.screen_day) {
        counts.unverified++;
        continue;
      }
      try {
        const { token } = await directInput({ id: p.investigator_id, records: p.records },
          { id: n.id, title: n.title, notice: n.opportunity_number, sponsor_document });
        const screen = await screeningRequest(j.token, p.awards, j.screen_day);
        if (token === j.token && screen === j.screen) counts.same++;
        else counts.changed++;
      } catch (e) {
        if (!(e instanceof z.ZodError)) throw e;
        counts.unverified++;
      }
    }
  }
}

/** An omitted list reconciles the full roster. An empty list never means everyone. */
export async function checkFitProfiles(db: SupabaseClient, options: { apply?: boolean; investigatorIds?: readonly string[] } = {}) {
  const result: ProfileCheck = {
    state: "checked", active: 0, existing: 0, unlinked: 0, empty: 0, conflicts: 0, pending: 0, ready: 0, inserted: 0,
    history: { same: 0, changed: 0, unverified: 0 },
  };
  const only = options.investigatorIds && [...new Set(id.array().parse(options.investigatorIds))];
  if (only?.length === 0) return result;
  const mode = await db.from("fit_evidence_source").select("source").maybeSingle();
  check(!mode.error, "Cannot check Fit evidence setting");
  if (!mode.data || mode.data.source === "prospera") return { ...result, state: "disabled" as const };
  check(mode.data.source === "atlas", "Unknown Fit evidence setting");

  // Newly created records can precede linking. Read those IDs in short URL-safe batches.
  const roster: string[] = [];
  const links: z.infer<typeof link>[] = [];
  for (let start = 0; start < (only?.length ?? 1); start += chunkSize) {
    const group = only?.slice(start, start + chunkSize);
    const [people, tied] = await Promise.all([
      read(z.object({ id }), (a, b) => {
        let q = db.from("investigators").select("id", { count: "exact" }).is("archived_at", null);
        if (group) q = q.in("id", group);
        return q.order("id").range(a, b);
      }),
      read(link, (a, b) => {
        let q = db.from("atlas_person_links").select(columns(link), { count: "exact" });
        if (group) q = q.in("investigator_id", group);
        return q.order("investigator_id").range(a, b);
      }),
    ]);
    roster.push(...people.map((p) => p.id));
    links.push(...tied);
  }
  const linked = by(links, (l) => l.investigator_id);
  by(links, (l) => l.person_id);
  check(new Set(roster).size === roster.length, "Changing investigator roster");
  result.active = roster.length;
  result.unlinked = roster.filter((i) => !linked.has(i)).length;
  if (result.active === result.unlinked) return result;
  const stored = await read(saved, (a, b) => db.from("fit_atlas_records").select(columns(saved), { count: "exact" })
    .order("investigator_id").range(a, b));
  const frozen = by(stored, (r) => r.investigator_id);
  const reserved = new Set(stored.map((r) => r.person_id));
  const missing = roster.flatMap((i) => {
    const l = linked.get(i);
    if (!l) return [];
    if (frozen.get(i)?.person_id === l.person_id) result.existing++;
    else if (frozen.has(i) || reserved.has(l.person_id)) result.conflicts++;
    else return [l];
    return [];
  });
  if (!missing.length) return result;
  const stamp = await snapshot(db);
  for (let start = 0; start < missing.length; start += chunkSize) {
    const part = missing.slice(start, start + chunkSize);
    const info = await read(summary, (a, b) => db.from("atlas_people_summary").select(columns(summary), { count: "exact" })
      .in("investigator_id", part.map((r) => r.investigator_id)).order("person_id").range(a, b));
    const people = by(info, (s) => s.investigator_id);
    const gaps: Gap[] = [];
    for (const l of part) {
      const s = people.get(l.investigator_id);
      if (!s || s.person_id !== l.person_id) result.conflicts++;
      else if (s.accepted_papers + s.award_families + s.trials === 0) result.empty++;
      else gaps.push({ ...s, linked_at: l.linked_at });
    }
    if (!gaps.length) continue;
    const { pending, keys, jobs } = await jobState(db, gaps);
    result.pending += pending.size;
    const ready = gaps.filter((g) => !pending.has(g.investigator_id));
    if (!ready.length) continue;
    const rows = await build(db, ready, stamp.generation);
    await compareHistory(db, rows, jobs, result.history);
    result.ready += rows.length;
    if (options.apply) {
      const profiles = rows.map((row) => ({ ...row, active_keys: keys.get(row.investigator_id) ?? [] }));
      const { data, error } = await db.rpc("fit_v3_add_missing_profiles", { p_source: stamp, p_profiles: profiles });
      check(!error && Number.isSafeInteger(data) && data >= 0 && data <= rows.length, "Could not confirm Fit profile insert");
      result.inserted += data;
    }
  }
  if (!options.apply) check(JSON.stringify(stamp) === JSON.stringify(await snapshot(db)), "Fit source changed during preview");
  if (result.inserted) result.state = "filled";
  return result;
}

// The investigator or link was already saved. A Fit failure must not undo it,
// expose private records in logs, or tell the caller to repeat the import.
async function automatic(db: SupabaseClient | null, investigatorIds?: readonly string[]) {
  try {
    check(db, "Fit service unavailable");
    const result = await checkFitProfiles(db, { apply: true, investigatorIds });
    if (result.conflicts) console.warn("Fit profile check found conflicting links", result.conflicts);
    if (result.history.changed || result.history.unverified)
      console.warn("Some historical Fit decisions have different or unverifiable inputs. Original grades retained.", result.history);
    return result;
  } catch {
    console.warn("Fit profile check incomplete. The next successful link reconciliation retries any missing rows.");
    return { state: "retry" as const };
  }
}

export function afterInvestigatorAdd(db: SupabaseClient | null, ids: readonly string[]) {
  return automatic(db, ids ?? []);
}

// A person can be linked after the copy was published. Always reconcile
// after successful linking, even when the copy and the list of new IDs did
// not change. This also picks up late evidence and interrupted additions.
export async function afterPeopleSync(
  db: SupabaseClient,
  report: { dryRun: boolean; state: string; links: { stored: number } | { error: string } | null },
) {
  if (report.dryRun || !["copied", "unchanged"].includes(report.state) || !report.links || "error" in report.links)
    return { state: "skipped" as const };
  return automatic(db);
}
