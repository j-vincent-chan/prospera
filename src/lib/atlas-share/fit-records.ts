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
import type { AtlasGrant, AtlasPaper, AtlasTrial } from "@/lib/atlas-share/contract";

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

/** One investigator's record lines from the copy. Someone Atlas does not have has none. */
export async function loadAtlasPublicRecords(db: SupabaseClient, investigatorId: string): Promise<{ records: Record<string, string>; limited: boolean }> {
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

/** One investigator's award lines from the copy, for the eligibility screen. */
export async function loadAtlasAwardRecords(db: SupabaseClient, investigatorId: string): Promise<Record<string, string>> {
  const personId = await personIdOf(db, investigatorId);
  if (!personId) return {};
  const { data, error } = await grantsOf(db, personId);
  if (error) throw Error(error.message);
  return atlasAwardLines((data ?? []) as GrantRow[]);
}
