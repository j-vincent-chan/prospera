/**
 * An investigator's public records for pair-fit grading, from Prospera's
 * copy of Atlas. The Atlas counterpart of `loadPublicRecords` and
 * `awardRecords` in `src/lib/fit`: the same shape (keys P1.., G1.., T1..,
 * A1.. with one line of text each), so the grading code does not change.
 *
 * What differs from Prospera's own records, because Atlas is a different
 * source and not because of a choice made here:
 *   - a paper has a year, not a full date, and Atlas's word for the author's
 *     place ("sole author" and "consortium member" are new);
 *   - correction notices and retracted papers are left out, as on Atlas's
 *     own page;
 *   - an award is one line per award family (the project across its years),
 *     where Prospera kept one line per new award. Atlas holds every yearly
 *     record, continuations included, and fifty of those would be a few
 *     projects repeated;
 *   - no abstracts, institute names or award amounts: Atlas does not share
 *     them.
 * "PMID n" and the NCT id are kept word for word: the result screens build
 * their links from them.
 *
 * It reads only names, titles, years, ids and roles. No email, no notes.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AtlasGrant, AtlasPaper, AtlasProfile, AtlasTheme, AtlasTrial } from "@/lib/atlas-share/contract";

export const MAX_PAPER_RECORDS = 100;
export const MAX_AWARD_RECORDS = 50;
export const MAX_TRIAL_RECORDS = 50;

type PaperRow = Pick<AtlasPaper, "pmid" | "title" | "year" | "author_role">;
type GrantRow = Pick<AtlasGrant, "award_key" | "title" | "core_projects" | "years" | "last_funded_year" | "status" | "project_end" | "roles">;
type TrialRow = Pick<AtlasTrial, "nct" | "title" | "role">;

const line = (values: unknown[]) => values.filter((v) => v != null && v !== "").join(" | ");

/** Pure. Atlas's author role in the words a reader of the record expects. */
export function authorPlace(role: AtlasPaper["author_role"]): string {
  return role === "sole" ? "sole author" : role === "consortium" ? "consortium member" : role;
}

/** Pure. The NIH activity code and institute code inside a core project number ("R01DK123456" → R01, DK); nulls for a contract or anything unreadable. */
export function projectCodes(coreProject: string | null | undefined): { activity: string | null; institute: string | null } {
  const m = /^([A-Z][A-Z0-9]{2})([A-Z]{2})\d{4,}/.exec((coreProject ?? "").trim().toUpperCase());
  return m ? { activity: m[1]!, institute: m[2]! } : { activity: null, institute: null };
}

/**
 * Pure. The record lines of one person. The rows are expected in the order
 * the loader asks for (papers newest first, awards latest funded first,
 * trials by NCT id) and may hold one more than the limit, which is how
 * `limited` is known.
 */
export function atlasRecordLines(rows: { papers: readonly PaperRow[]; grants: readonly GrantRow[]; trials: readonly TrialRow[] }): { records: Record<string, string>; limited: boolean } {
  const records: Record<string, string> = {};
  const add = (key: string, values: unknown[]) => {
    const value = line(values);
    if (value) records[key] = value;
  };
  rows.papers.slice(0, MAX_PAPER_RECORDS).forEach((p, i) => add(`P${i + 1}`, [p.year, p.title, authorPlace(p.author_role), p.pmid ? `PMID ${p.pmid}` : null]));
  rows.grants.slice(0, MAX_AWARD_RECORDS).forEach((g, i) => add(`G${i + 1}`, [g.years ?? g.last_funded_year, g.title, g.core_projects.length ? g.core_projects.join(" → ") : g.award_key, g.roles.length ? g.roles.join(", ") : "role unknown"]));
  rows.trials.slice(0, MAX_TRIAL_RECORDS).forEach((t, i) => add(`T${i + 1}`, [t.nct, t.title, t.role]));
  return { records, limited: rows.papers.length > MAX_PAPER_RECORDS || rows.grants.length > MAX_AWARD_RECORDS || rows.trials.length > MAX_TRIAL_RECORDS };
}

/** Pure. The award lines the eligibility screen reads (keys A1..), one per award family. */
export function atlasAwardLines(grants: readonly GrantRow[]): Record<string, string> {
  return Object.fromEntries(
    grants.slice(0, MAX_AWARD_RECORDS).map((g, i) => {
      // A family can have been renumbered (an R01 that became an R37): every code it has held is named.
      const codes = (g.core_projects.length ? g.core_projects : [g.award_key]).map(projectCodes);
      const activity = Array.from(new Set(codes.map((c) => c.activity).filter(Boolean))).join(", ") || null;
      const institute = Array.from(new Set(codes.map((c) => c.institute).filter(Boolean))).join(", ") || null;
      return [
        `A${i + 1}`,
        line([
          g.core_projects.length ? g.core_projects.join(" → ") : g.award_key,
          activity,
          institute ? `Institute code ${institute}` : null,
          g.roles.length ? g.roles.join(", ") : "role unknown",
          `funded ${g.years ?? g.last_funded_year ?? "?"}`,
          `project end ${g.project_end ?? "?"}`,
          `${g.status} when Atlas last fetched it`,
        ]),
      ];
    }),
  );
}

/** The Atlas person this Prospera investigator is; null when Atlas does not have them. */
async function personIdOf(db: SupabaseClient, investigatorId: string): Promise<string | null> {
  const { data, error } = await db.from("atlas_person_links").select("person_id").eq("investigator_id", investigatorId).maybeSingle();
  if (error) throw Error("Public records unavailable.");
  return (data as { person_id?: string } | null)?.person_id ?? null;
}

const GRANT_COLUMNS = "award_key, title, core_projects, years, last_funded_year, status, project_end, roles";

function grantsOf(db: SupabaseClient, personId: string) {
  return db.from("atlas_grants").select(GRANT_COLUMNS).eq("person_id", personId).order("last_funded_year", { ascending: false, nullsFirst: false }).order("award_key").limit(MAX_AWARD_RECORDS + 1);
}

/** One investigator's record lines built from the copy as it is now. Someone Atlas does not have has none. Grading does not call this: it reads the dated copy below. */
export async function buildAtlasPublicRecords(db: SupabaseClient, investigatorId: string): Promise<{ records: Record<string, string>; limited: boolean }> {
  const personId = await personIdOf(db, investigatorId);
  if (!personId) return { records: {}, limited: false };
  const [papers, grants, trials] = await Promise.all([
    db
      .from("atlas_papers")
      .select("pmid, title, year, author_role")
      .eq("person_id", personId)
      .eq("is_correction_notice", false)
      .eq("retracted", false)
      .order("year", { ascending: false, nullsFirst: false })
      .order("pmid")
      .limit(MAX_PAPER_RECORDS + 1),
    grantsOf(db, personId),
    db.from("atlas_trials").select("nct, title, role").eq("person_id", personId).order("nct").limit(MAX_TRIAL_RECORDS + 1),
  ]);
  if ([papers, grants, trials].some((r) => r.error)) throw Error("Public records unavailable.");
  return atlasRecordLines({ papers: (papers.data ?? []) as PaperRow[], grants: (grants.data ?? []) as GrantRow[], trials: (trials.data ?? []) as TrialRow[] });
}

/** One investigator's award lines built from the copy as it is now. */
export async function buildAtlasAwardRecords(db: SupabaseClient, investigatorId: string): Promise<Record<string, string>> {
  const personId = await personIdOf(db, investigatorId);
  if (!personId) return {};
  const { data, error } = await grantsOf(db, personId);
  if (error) throw Error(error.message);
  return atlasAwardLines((data ?? []) as GrantRow[]);
}

// ---------------------------------------------------------------------------
// The dated copy grading reads (table fit_atlas_records).
//
// Every grade is tied to the exact text it was given, and Atlas adds papers
// all the time. Read live, one new paper would set aside every grade that
// person has and queue each for a paid review. So grading reads a copy of
// these lines taken on a known day, and that copy changes only when someone
// refreshes it. The People pages read the live copy and are always current.
// ---------------------------------------------------------------------------

export type AtlasGradingRow = {
  investigator_id: string;
  person_id: string;
  records: Record<string, string>;
  limited: boolean;
  awards: Record<string, string>;
  search_text: string;
  search_hash: string;
  atlas_generation: number | null;
};

async function gradingRow<T>(db: SupabaseClient, investigatorId: string, columns: string): Promise<T | null> {
  const { data, error } = await db.from("fit_atlas_records").select(columns).eq("investigator_id", investigatorId).maybeSingle();
  // Never "no records" for a read that failed: that would set a person's grades aside.
  if (error) throw Error("Public records unavailable.");
  return (data as T | null) ?? null;
}

const KIND_ORDER = "PGTA";

/**
 * The lines in the order they were built: P1, P2, .. P10, G1.., T1.. (A1..).
 *
 * The database does not keep the order of a jsonb object's keys (it returns
 * G1, P1, .. P9, P10), and a grade is tied to the exact text it was given,
 * order included. Every read of the dated copy goes through this, or no
 * grade would match its own evidence.
 */
export function inRecordOrder(lines: Record<string, string>): Record<string, string> {
  const rank = (key: string) => KIND_ORDER.indexOf(key[0]!) * 1_000_000 + Number(key.slice(1));
  return Object.fromEntries(Object.entries(lines).sort(([a], [b]) => rank(a) - rank(b)));
}

/** One investigator's record lines for grading. Someone Atlas does not have, or whose lines have not been taken yet, has none. */
export async function loadAtlasPublicRecords(db: SupabaseClient, investigatorId: string): Promise<{ records: Record<string, string>; limited: boolean }> {
  const row = await gradingRow<Pick<AtlasGradingRow, "records" | "limited">>(db, investigatorId, "records, limited");
  return { records: inRecordOrder(row?.records ?? {}), limited: row?.limited ?? false };
}

/** One investigator's award lines for the eligibility screen. */
export async function loadAtlasAwardRecords(db: SupabaseClient, investigatorId: string): Promise<Record<string, string>> {
  return inRecordOrder((await gradingRow<Pick<AtlasGradingRow, "awards">>(db, investigatorId, "awards"))?.awards ?? {});
}

/** The text a person's search vector is made from, and its hash; null for someone Atlas does not have. */
export async function loadAtlasSearchText(db: SupabaseClient, investigatorId: string): Promise<{ text: string; hash: string } | null> {
  const row = await gradingRow<Pick<AtlasGradingRow, "search_text" | "search_hash">>(db, investigatorId, "search_text, search_hash");
  return row?.search_text ? { text: row.search_text, hash: row.search_hash } : null;
}

// ---------------------------------------------------------------------------
// The search profile: the text whose embedding shortlists a person for a notice.
// ---------------------------------------------------------------------------

/** The embedding call reads this many characters and no more (`embedTexts`). */
export const MAX_SEARCH_TEXT = 8_000;

type SearchSource = {
  profile: Pick<AtlasProfile, "title" | "department" | "research_brief" | "profile_statement" | "profile_interests"> | null;
  themes: ReadonlyArray<Pick<AtlasTheme, "is_primary" | "is_other" | "theme_index" | "name" | "field" | "subjects" | "methods" | "summary">>;
  /** Newest first, corrections and retracted papers already left out. */
  papers: ReadonlyArray<Pick<AtlasPaper, "title" | "year">>;
  grants: ReadonlyArray<Pick<AtlasGrant, "title">>;
  trials: ReadonlyArray<Pick<AtlasTrial, "title">>;
};

/**
 * Pure. What a person works on, in one text, from Atlas alone: their own
 * words first, then Atlas's themes, then award, trial and paper titles until
 * the text is full. Only shortlisting reads its embedding; it is never shown
 * and never graded. Empty when Atlas has nothing to say.
 */
export function atlasSearchText(source: SearchSource): string {
  const clean = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, " ").trim();
  const parts: string[] = [];
  const add = (v: string | null | undefined) => {
    const t = clean(v);
    if (t && !parts.includes(t)) parts.push(t);
  };
  const p = source.profile;
  add(p?.research_brief);
  for (const s of p?.profile_statement ?? []) add(s);
  if (p?.profile_interests.length) add(`Interests: ${p.profile_interests.map(clean).filter(Boolean).join("; ")}`);
  const themes = source.themes.filter((t) => t.is_primary && !t.is_other).sort((a, b) => a.theme_index - b.theme_index);
  for (const t of themes) add([t.name, t.field, t.summary, t.subjects.length ? `Subjects: ${t.subjects.join(", ")}` : "", t.methods.length ? `Methods: ${t.methods.join(", ")}` : ""].map(clean).filter(Boolean).join(". "));
  for (const g of source.grants) add(g.title);
  for (const t of source.trials) add(t.title);
  for (const paper of source.papers) add(paper.title);
  if (!parts.length) return "";
  add([p?.title, p?.department].map(clean).filter(Boolean).join(", "));
  let out = "";
  for (const part of parts) {
    if (out.length + part.length + 1 > MAX_SEARCH_TEXT) break;
    out += (out ? "\n" : "") + part;
  }
  return out || parts[0]!.slice(0, MAX_SEARCH_TEXT);
}

/**
 * Pure. A vector as Postgres hands it back: each number stored in single
 * precision and printed with the fewest digits that still name it. A
 * shortlist frozen before the vectors are stored then ranks exactly as the
 * live one will once they are.
 */
export function asStoredVector(vector: readonly number[]): number[] {
  return vector.map((x) => {
    const f = Math.fround(x);
    if (!Number.isFinite(f) || f === 0) return f === 0 ? 0 : f;
    for (let digits = 1; digits <= 9; digits += 1) {
      const short = Number(f.toPrecision(digits));
      if (Math.fround(short) === f) return short;
    }
    return f;
  });
}
