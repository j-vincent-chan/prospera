/**
 * Atlas's read-only share, contract version 1.2, as Prospera reads it.
 *
 * Atlas is a separate project with its own database. It shows Prospera
 * sixteen views in a schema called `atlas_share`: three from its results
 * (`version`, `investigators`, `papers`) and thirteen from its People page.
 * Atlas's contract document is the only source for the view and column names
 * below; nothing here is a field the contract does not list.
 *
 * This file is the shape only: one schema per view, the columns that name a
 * row, and the version rule. It connects to nothing and can be imported
 * anywhere. `reader.ts` does the reading.
 *
 * What the schemas hold Atlas to:
 *   - a column the contract calls "never null" must be there;
 *   - an array column is never null (the contract's promise);
 *   - a closed list ("one of ...") must be one of its values. An open list
 *     (`acceptance_basis`, `membership`, a trial's `status`) is any text.
 * A column Prospera does not know is dropped, as the contract asks: a minor
 * version may add columns.
 *
 * What comes out is plain data: a timestamp is an ISO string, a day is
 * `YYYY-MM-DD`, and a bigint is a number.
 */
import { z } from "zod";

/** The major version this code reads. A different one means columns or meanings changed. */
export const ATLAS_CONTRACT_MAJOR = 1;
/**
 * The oldest minor version this code can read. 1.1 added the People page
 * views; 1.2 added the four `profiles` columns this reader asks for by name.
 */
export const ATLAS_CONTRACT_MIN_MINOR = 2;
/**
 * The contract minor whose columns Prospera's copy holds. Raise it whenever
 * a column is added to a schema here: a copy written before the change is
 * then replaced at the next sync even though Atlas's fingerprints are the
 * same, so the new column is filled without anyone forcing a run.
 */
export const ATLAS_COPY_COLUMNS_MINOR = 2;

// ---------------------------------------------------------------------------
// Column kinds
// ---------------------------------------------------------------------------

const text = z.string();
const textOrNull = z.string().nullable();
const int = z.number().int();
const intOrNull = int.nullable();
const bool = z.boolean();
const textList = z.array(z.string());
const float = z.number();

/** A Postgres bigint. The driver hands it over as text; every bigint in the contract fits a number exactly. */
const bigint = z
  .union([z.number(), z.string().regex(/^-?\d+$/)])
  .refine((v) => Number.isSafeInteger(Number(v)), "a whole number too large to hold exactly")
  .transform((v) => Number(v));

/** A Postgres timestamptz. The driver hands it over as a Date; a fixture writes it as text. */
const timestamp = z
  .union([z.date(), z.string().min(1)])
  .refine((v) => !Number.isNaN(new Date(v).getTime()), "not a date and time")
  .transform((v) => new Date(v).toISOString());

/** A Postgres date, kept as the text Postgres prints, so no time zone can move it. */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "not a YYYY-MM-DD day");

const sha256 = z.string().regex(/^[0-9a-f]{64}$/, "not 64 hex digits");

// ---------------------------------------------------------------------------
// The three views from Atlas's results
// ---------------------------------------------------------------------------

export const versionSchema = z.object({
  contract_version: z.string().regex(/^\d+\.\d+$/, "not MAJOR.MINOR"),
  results_sha256: sha256,
  generation: bigint,
  results_created_at: timestamp.nullable(),
  stored_at: timestamp,
  investigator_count: int,
  page_sha256: sha256.nullable(),
  page_built_at: timestamp.nullable(),
  page_results_date: day.nullable(),
  page_stored_at: timestamp.nullable(),
});

export const investigatorSchema = z.object({
  generation: bigint,
  person_id: text,
  case_id: text,
  name: textOrNull,
  orcid: textOrNull,
  profile_url: textOrNull,
});

export const AUTHOR_ROLES = ["sole", "first", "last", "middle", "consortium", "unknown"] as const;
export const ACCEPTED_BY = ["reviewer", "rule"] as const;

export const paperSchema = z.object({
  generation: bigint,
  person_id: text,
  case_id: text,
  pmid: text,
  title: textOrNull,
  year: intOrNull,
  journal: textOrNull,
  doi: textOrNull,
  author_count: intOrNull,
  author_position: intOrNull,
  author_role: z.enum(AUTHOR_ROLES),
  accepted_by: z.enum(ACCEPTED_BY),
  acceptance_basis: textOrNull,
  is_correction_notice: bool,
  corrects_pmids: textList,
  retracted: bool,
});

// ---------------------------------------------------------------------------
// The thirteen People page views
// ---------------------------------------------------------------------------

export const profileSchema = z.object({
  person_id: text,
  case_id: text,
  degrees: textOrNull,
  title: textOrNull,
  department: textOrNull,
  position_line: textOrNull,
  research_brief: textOrNull,
  research_brief_source: z.enum(["profile", "publications"]).nullable(),
  nih_profile: z.enum(["confirmed", "derived", "none"]).nullable(),
  grants_checked_on: day.nullable(),
  trials_checked_on: day.nullable(),
  // Contract 1.2. Their own words from UCSF Profiles: not Prospera's self-declared interests.
  profile_statement: z.array(text),
  profile_statement_is_excerpt: bool.nullable(),
  profile_interests: z.array(text),
  profile_retrieved_on: day.nullable(),
});

export const communityMemberSchema = z.object({
  person_id: text,
  case_id: text,
  community: text,
  community_name: textOrNull,
  membership: textOrNull,
  left_community: bool,
});

export const educationSchema = z.object({
  person_id: text,
  case_id: text,
  position: int,
  label: textOrNull,
  detail: textOrNull,
  organization: textOrNull,
  years: textOrNull,
  source: text,
  years_source: textOrNull,
});

export const themeSchema = z.object({
  person_id: text,
  case_id: text,
  community: text,
  is_primary: bool,
  theme_index: int,
  name: text,
  is_other: bool,
  subjects: textList,
  methods: textList,
  paper_count: intOrNull,
  summary: textOrNull,
  key_pmids: textList,
  field: textOrNull,
  color: textOrNull,
});

export const paperThemeSchema = z.object({
  person_id: text,
  case_id: text,
  community: text,
  is_primary: bool,
  pmid: text,
  theme_index: int,
  theme_subjects: textList,
});

export const subjectSchema = z.object({
  person_id: text,
  case_id: text,
  community: text,
  is_primary: bool,
  subject: text,
  paper_count: intOrNull,
  first_year: intOrNull,
  last_year: intOrNull,
  led_count: intOrNull,
  description: textOrNull,
});

export const paperSubjectSchema = z.object({
  pmid: text,
  subjects: textList,
});

/** One subject of a suggested pair: how many papers each of the two has on it. */
export const suggestedSubjectSchema = z.object({
  subject: z.string(),
  a_papers: z.number().nullable(),
  b_papers: z.number().nullable(),
});

export const connectionSchema = z.object({
  person_id_a: text,
  case_id_a: text,
  person_id_b: text,
  case_id_b: text,
  papers_together: intOrNull,
  papers_through_group: intOrNull,
  similarity: intOrNull,
  shared_subjects: textList,
  a_brings: textList,
  b_brings: textList,
  a_methods: textList,
  b_methods: textList,
  a_example_pmids: textList,
  b_example_pmids: textList,
  suggested: bool,
  suggested_subjects: z.array(suggestedSubjectSchema),
  suggested_a_pmids: textList,
  suggested_b_pmids: textList,
});

export const sharedPaperSchema = z.object({
  person_id: text,
  case_id: text,
  pmid: text,
  other_person_id: text,
  other_case_id: text,
  through_group: bool,
});

export const mapPositionSchema = z.object({
  person_id: text,
  case_id: text,
  x: float,
  y: float,
  ring_position: intOrNull,
});

export const grantSchema = z.object({
  person_id: text,
  case_id: text,
  award_key: text,
  title: textOrNull,
  core_projects: textList,
  kind: z.enum(["grant", "contract"]).nullable(),
  years: textOrNull,
  last_funded_year: intOrNull,
  status: z.enum(["active", "ended", "unknown"]).nullable(),
  project_end: day.nullable(),
  organization: textOrNull,
  roles: textList,
  yearly_records: intOrNull,
  first_new_year: intOrNull,
  reporter_appl_id: bigint.nullable(),
});

export const grantYearSchema = z.object({
  person_id: text,
  case_id: text,
  award_key: textOrNull,
  fiscal_year: intOrNull,
  project_number: textOrNull,
  title: textOrNull,
  role: textOrNull,
  organization: textOrNull,
  appl_id: bigint.nullable(),
});

export const trialSchema = z.object({
  person_id: text,
  case_id: text,
  nct: text,
  title: textOrNull,
  status: textOrNull,
  start_date: textOrNull,
  end_date: textOrNull,
  phases: textList,
  conditions: textList,
  sponsor: textOrNull,
  role: textOrNull,
  listed_name: textOrNull,
  affiliation: textOrNull,
  facility: textOrNull,
  accepted_by: z.enum(ACCEPTED_BY).nullable(),
  acceptance_basis: textOrNull,
});

export type AtlasVersion = z.infer<typeof versionSchema>;
export type AtlasInvestigator = z.infer<typeof investigatorSchema>;
export type AtlasPaper = z.infer<typeof paperSchema>;
export type AtlasProfile = z.infer<typeof profileSchema>;
export type AtlasCommunityMember = z.infer<typeof communityMemberSchema>;
export type AtlasEducation = z.infer<typeof educationSchema>;
export type AtlasTheme = z.infer<typeof themeSchema>;
export type AtlasPaperTheme = z.infer<typeof paperThemeSchema>;
export type AtlasSubject = z.infer<typeof subjectSchema>;
export type AtlasPaperSubjects = z.infer<typeof paperSubjectSchema>;
export type AtlasConnection = z.infer<typeof connectionSchema>;
export type AtlasSharedPaper = z.infer<typeof sharedPaperSchema>;
export type AtlasMapPosition = z.infer<typeof mapPositionSchema>;
export type AtlasGrant = z.infer<typeof grantSchema>;
export type AtlasGrantYear = z.infer<typeof grantYearSchema>;
export type AtlasTrial = z.infer<typeof trialSchema>;

// ---------------------------------------------------------------------------
// The fifteen views that hold many rows. `version` is read on its own.
// ---------------------------------------------------------------------------

/**
 * `key` is the columns that name one row, from the contract's "one row per
 * ..." line; the reader refuses a view that repeats one. `grant_years` has
 * none the contract promises (its `appl_id` may be null). `people` is the
 * columns that hold a `person_id`, each of which must be an investigator of
 * the same results. `clock` is which of Atlas's two stores the view reads.
 */
export const ATLAS_VIEWS = {
  investigators: { schema: investigatorSchema, key: ["person_id"], people: ["person_id"], clock: "results" },
  papers: { schema: paperSchema, key: ["person_id", "pmid"], people: ["person_id"], clock: "results" },
  profiles: { schema: profileSchema, key: ["person_id"], people: ["person_id"], clock: "page" },
  community_members: { schema: communityMemberSchema, key: ["person_id", "community"], people: ["person_id"], clock: "page" },
  education: { schema: educationSchema, key: ["person_id", "position"], people: ["person_id"], clock: "page" },
  themes: { schema: themeSchema, key: ["person_id", "community", "theme_index"], people: ["person_id"], clock: "page" },
  paper_themes: { schema: paperThemeSchema, key: ["person_id", "community", "pmid"], people: ["person_id"], clock: "page" },
  subjects: { schema: subjectSchema, key: ["person_id", "community", "subject"], people: ["person_id"], clock: "page" },
  paper_subjects: { schema: paperSubjectSchema, key: ["pmid"], people: [], clock: "page" },
  connections: { schema: connectionSchema, key: ["person_id_a", "person_id_b"], people: ["person_id_a", "person_id_b"], clock: "page" },
  shared_papers: { schema: sharedPaperSchema, key: ["person_id", "pmid", "other_person_id"], people: ["person_id", "other_person_id"], clock: "page" },
  map_positions: { schema: mapPositionSchema, key: ["person_id"], people: ["person_id"], clock: "page" },
  grants: { schema: grantSchema, key: ["person_id", "award_key"], people: ["person_id"], clock: "page" },
  grant_years: { schema: grantYearSchema, key: null, people: ["person_id"], clock: "page" },
  trials: { schema: trialSchema, key: ["person_id", "nct"], people: ["person_id"], clock: "page" },
} as const satisfies Record<string, { schema: z.ZodObject; key: readonly string[] | null; people: readonly string[]; clock: "results" | "page" }>;

export type AtlasViewName = keyof typeof ATLAS_VIEWS;
export type AtlasRow<V extends AtlasViewName> = z.infer<(typeof ATLAS_VIEWS)[V]["schema"]>;
export type AtlasRows = { [V in AtlasViewName]: AtlasRow<V>[] };

/** The views in the order they are read and copied. Investigators come first: every other view is checked against them. */
export const ATLAS_VIEW_NAMES = Object.keys(ATLAS_VIEWS) as AtlasViewName[];

/** Everything the share showed at one moment: the version row and the fifteen views, all describing the same results and the same page data. */
export type AtlasSnapshot = { version: AtlasVersion; rows: AtlasRows };

/** The columns of a view, in the contract's order. */
export function atlasColumns(view: AtlasViewName | "version"): string[] {
  return Object.keys((view === "version" ? versionSchema : ATLAS_VIEWS[view].schema).shape);
}

/** How many rows each view holds. */
export function atlasCounts(rows: AtlasRows): Record<AtlasViewName, number> {
  return Object.fromEntries(ATLAS_VIEW_NAMES.map((v) => [v, rows[v].length])) as Record<AtlasViewName, number>;
}

// ---------------------------------------------------------------------------
// Errors. Each says, in plain words, why nothing was read.
// ---------------------------------------------------------------------------

export type AtlasShareErrorKind =
  /** The connection setting is missing or is not a usable address. */
  | "config"
  /** Atlas did not answer, refused the login, or a query failed. */
  | "unreachable"
  /** Atlas serves a contract version this code does not read. */
  | "contract"
  /** Atlas answered, and what it sent breaks a promise of the contract. */
  | "data";

export class AtlasShareError extends Error {
  readonly kind: AtlasShareErrorKind;
  constructor(kind: AtlasShareErrorKind, message: string) {
    super(message);
    this.name = "AtlasShareError";
    this.kind = kind;
  }
}

// ---------------------------------------------------------------------------
// The version rule
// ---------------------------------------------------------------------------

/** Pure. `"1.1"` → `{ major: 1, minor: 1 }`; null for anything that is not MAJOR.MINOR. */
export function parseContractVersion(value: unknown): { major: number; minor: number } | null {
  const m = typeof value === "string" ? /^(\d+)\.(\d+)$/.exec(value.trim()) : null;
  return m ? { major: Number(m[1]), minor: Number(m[2]) } : null;
}

/**
 * Pure. Throws unless the share serves a version this code reads: major 1,
 * minor 1 or later. A later minor only adds columns and views, which are
 * ignored. A different major renamed, removed or redefined something, so
 * reading on would put wrong data in Prospera.
 */
export function assertSupportedContract(value: unknown): { major: number; minor: number } {
  const v = parseContractVersion(value);
  if (!v) {
    throw new AtlasShareError("contract", `Atlas did not say which contract version it serves (it answered ${JSON.stringify(value ?? null)}). Nothing was read.`);
  }
  if (v.major !== ATLAS_CONTRACT_MAJOR) {
    throw new AtlasShareError(
      "contract",
      `Atlas now serves contract version ${v.major}.${v.minor}. Prospera reads version ${ATLAS_CONTRACT_MAJOR} only: a new major version means columns were renamed, removed or changed meaning. Nothing was read, and Prospera's copy is unchanged. Prospera's reader has to be updated to the new contract first.`,
    );
  }
  if (v.minor < ATLAS_CONTRACT_MIN_MINOR) {
    throw new AtlasShareError(
      "contract",
      `Atlas serves contract version ${v.major}.${v.minor}. Prospera needs ${ATLAS_CONTRACT_MAJOR}.${ATLAS_CONTRACT_MIN_MINOR} or later, the version whose columns it reads. Nothing was read.`,
    );
  }
  return v;
}

// ---------------------------------------------------------------------------
// Checking what was read
// ---------------------------------------------------------------------------

function issueLine(issue: z.core.$ZodIssue): string {
  const path = issue.path.filter((p) => typeof p === "string").join(".");
  return path ? `column ${path}: ${issue.message}` : issue.message;
}

/** Pure. The version row, checked. Unknown columns are dropped. */
export function parseVersionRow(row: unknown): AtlasVersion {
  const parsed = versionSchema.safeParse(row);
  if (!parsed.success) {
    throw new AtlasShareError("data", `Atlas's version row does not match contract 1.2 (${issueLine(parsed.error.issues[0]!)}). Nothing was read.`);
  }
  return parsed.data;
}

/** Pure. One view's rows, checked against the contract. Unknown columns are dropped. Stops at the first row that breaks it. */
export function parseViewRows<V extends AtlasViewName>(view: V, rows: readonly unknown[]): AtlasRow<V>[] {
  const schema = ATLAS_VIEWS[view].schema;
  const out: AtlasRow<V>[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const parsed = schema.safeParse(rows[i]);
    if (!parsed.success) {
      throw new AtlasShareError("data", `Atlas's view "${view}" does not match contract 1.2 (row ${i + 1}, ${issueLine(parsed.error.issues[0]!)}). Nothing was copied.`);
    }
    out.push(parsed.data as AtlasRow<V>);
  }
  return out;
}

const keyOf = (row: Record<string, unknown>, columns: readonly string[]) => columns.map((c) => String(row[c])).join("\u0001");

/**
 * Pure. Throws when a snapshot contradicts itself:
 *   - the version row counts a different number of investigators than the
 *     `investigators` view holds (the views did not describe one moment);
 *   - a view repeats a row the contract says appears once;
 *   - a row names a person who is not an investigator of these results
 *     (the contract: "an investigator appears in a page view only if they
 *     are in the newest results").
 */
export function assertConsistent(snapshot: AtlasSnapshot): void {
  const { version, rows } = snapshot;
  if (rows.investigators.length !== version.investigator_count) {
    throw new AtlasShareError("data", `Atlas's version row counts ${version.investigator_count} investigators and its investigators view holds ${rows.investigators.length}. The views do not describe the same results, so nothing was copied.`);
  }
  const people = new Set(rows.investigators.map((r) => r.person_id));
  for (const view of ATLAS_VIEW_NAMES) {
    const spec = ATLAS_VIEWS[view];
    const seen = new Set<string>();
    for (const row of rows[view] as Record<string, unknown>[]) {
      if (spec.key) {
        const k = keyOf(row, spec.key);
        if (seen.has(k)) {
          throw new AtlasShareError("data", `Atlas's view "${view}" holds the same row twice (${spec.key.map((c) => `${c} ${String(row[c])}`).join(", ")}). Nothing was copied.`);
        }
        seen.add(k);
      }
      for (const column of spec.people) {
        if (!people.has(String(row[column]))) {
          throw new AtlasShareError("data", `Atlas's view "${view}" names a person (${String(row[column])}) who is not in its investigators view. Nothing was copied.`);
        }
      }
    }
  }
}
