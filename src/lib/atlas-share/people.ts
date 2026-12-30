/**
 * Reading people from Prospera's copy of Atlas, for pages.
 *
 * Everything here reads the `atlas_*` tables in Prospera's own database. It
 * never contacts Atlas: that is the sync's job (`sync.ts`), once a day. A
 * page that draws a person calls these and nothing in `reader.ts`.
 *
 * A person is asked for by Prospera's investigator id, the id every other
 * Prospera table uses; `atlas_person_links` says which Atlas person that is.
 * An investigator Atlas does not have answers "not_in_atlas", which is not
 * an error: Prospera then has no evidence for them.
 *
 * The rows come back as the contract's own types (`contract.ts`), unshaped.
 * The pure helpers below are the rules Atlas's own page follows, so a mirror
 * counts and orders the way Atlas does.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type {
  AtlasCommunityMember,
  AtlasConnection,
  AtlasEducation,
  AtlasGrant,
  AtlasGrantYear,
  AtlasPaper,
  AtlasPaperSubjects,
  AtlasPaperTheme,
  AtlasProfile,
  AtlasSharedPaper,
  AtlasSubject,
  AtlasTheme,
  AtlasTrial,
} from "@/lib/atlas-share/contract";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";

// ---------------------------------------------------------------------------
// What a page gets
// ---------------------------------------------------------------------------

/** How fresh the copy is. Atlas prints `resultsDate` wherever its page says "results of". */
export type AtlasAsOf = {
  contractVersion: string;
  generation: number;
  /** The day of the results the People page data was built from (`page_results_date`); null before Atlas has built a page. */
  resultsDate: string | null;
  /** When Atlas stored the results now in the copy. */
  resultsStoredAt: string | null;
  /** When Atlas built the People page data now in the copy. */
  pageBuiltAt: string | null;
  /** When Prospera last replaced its copy, and when it last asked Atlas. */
  copiedAt: string | null;
  checkedAt: string | null;
};

/** One row of `atlas_people_summary`: a person and the counts a list prints. */
export type AtlasPersonSummary = {
  person_id: string;
  case_id: string;
  name: string | null;
  orcid: string | null;
  profile_url: string | null;
  /** Prospera's record for them; null until the sync has linked or made one. */
  investigator_id: string | null;
  degrees: string | null;
  title: string | null;
  department: string | null;
  position_line: string | null;
  research_brief: string | null;
  nih_profile: "confirmed" | "derived" | "none" | null;
  /** Null means Atlas has not loaded their grants (or trials) yet, which is not the same as none. */
  grants_checked_on: string | null;
  trials_checked_on: string | null;
  accepted_papers: number;
  led_papers: number;
  first_year: number | null;
  last_year: number | null;
  award_families: number;
  /** Awards Atlas called active on the day it fetched them (`grants_checked_on`), and the latest day one of those ends. */
  active_awards: number;
  latest_active_project_end: string | null;
  last_funded_year: number | null;
  trials: number;
};

/** Another person, as far as a page needs to name them and link to their own page. */
export type AtlasPartner = {
  person_id: string;
  case_id: string;
  name: string | null;
  /** Prospera's record for them, to link to their page; null until the sync has linked or made one. */
  investigator_id: string | null;
  accepted_papers: number;
};

/** Everything the copy holds about one person. */
export type AtlasPersonCopy = {
  summary: AtlasPersonSummary;
  profile: AtlasProfile | null;
  communities: AtlasCommunityMember[];
  /** In Atlas's order (`position`). */
  education: AtlasEducation[];
  /** Every community's set of themes, subjects and paper themes; `is_primary` marks the set Atlas shows first. */
  themes: AtlasTheme[];
  paperThemes: AtlasPaperTheme[];
  subjects: AtlasSubject[];
  /** The subject headings of each of this person's papers, for the places under a theme. A paper PubMed has not indexed yet has no row. */
  paperSubjects: AtlasPaperSubjects[];
  /** Every accepted paper row, in Atlas's order (`sortPapers`). Includes correction notices and retracted papers: see `shownPapers`. */
  papers: AtlasPaper[];
  /** In Atlas's order (`sortGrants`, `sortGrantYears`, `sortTrials`). */
  grants: AtlasGrant[];
  grantYears: AtlasGrantYear[];
  trials: AtlasTrial[];
  /** Every pair this person is one side of. They may be `person_id_a` or `person_id_b`. */
  connections: AtlasConnection[];
  sharedPapers: AtlasSharedPaper[];
  /** Everyone named in `connections` or `sharedPapers`, by Atlas person id. */
  partners: Map<string, AtlasPartner>;
};

export type AtlasPersonAnswer =
  /** The copy has never been filled, or its tables are not in this database. */
  | { state: "not_copied" }
  /** Atlas has no such person: Prospera has no evidence for this investigator. */
  | { state: "not_in_atlas"; asOf: AtlasAsOf }
  | { state: "ready"; asOf: AtlasAsOf; person: AtlasPersonCopy };

export type AtlasListCommunity = { community: string; name: string | null; membership: string | null };

/** One person in a list: the summary, the communities they are in, and their themes (every community's set). No papers are read. */
export type AtlasListPerson = {
  summary: AtlasPersonSummary;
  communities: AtlasListCommunity[];
  themes: AtlasTheme[];
  /** Their awards Atlas calls active, as far as the funding runway reads them. Null when the awards could not be found. */
  activeAwards: AtlasListAward[] | null;
};
export type AtlasListAward = Pick<AtlasGrant, "person_id" | "core_projects" | "project_end">;

export type AtlasPeopleList = { asOf: AtlasAsOf; people: AtlasListPerson[] };

// ---------------------------------------------------------------------------
// Atlas's own rules, pure
// ---------------------------------------------------------------------------

/** Pure. The papers Atlas's page shows and counts: not a correction notice, not retracted. */
export function shownPapers<T extends Pick<AtlasPaper, "is_correction_notice" | "retracted">>(papers: readonly T[]): T[] {
  return papers.filter((p) => !p.is_correction_notice && !p.retracted);
}

/** Pure. Atlas's "led": first, last or sole author. */
export function isLed(paper: Pick<AtlasPaper, "author_role">): boolean {
  return paper.author_role === "first" || paper.author_role === "last" || paper.author_role === "sole";
}

const pmidNumber = (pmid: string) => (/^\d+$/.test(pmid) ? Number(pmid) : Number.MAX_SAFE_INTEGER);

/** Pure. Atlas's paper order: newest year first, papers with no year last, then PMID ascending as a number. The fingerprint depends on it. */
export function sortPapers<T extends Pick<AtlasPaper, "year" | "pmid">>(papers: readonly T[]): T[] {
  return [...papers].sort((a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity) || pmidNumber(a.pmid) - pmidNumber(b.pmid) || a.pmid.localeCompare(b.pmid));
}

/**
 * Pure. The correction notices among a person's papers, by the PMID of the
 * paper each corrects. Atlas never lists a notice as a row of its own; it
 * adds "Correction PubMed <pmid>" to the paper it corrects.
 */
export function correctionsByPaper(papers: readonly Pick<AtlasPaper, "pmid" | "is_correction_notice" | "corrects_pmids">[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const notice of papers) {
    if (!notice.is_correction_notice) continue;
    for (const corrected of notice.corrects_pmids) out.set(corrected, [...(out.get(corrected) ?? []), notice.pmid]);
  }
  return out;
}

/** Pure. Atlas's award order: by the `years` text, descending. */
export function sortGrants<T extends Pick<AtlasGrant, "years" | "award_key">>(grants: readonly T[]): T[] {
  return [...grants].sort((a, b) => (b.years ?? "").localeCompare(a.years ?? "") || a.award_key.localeCompare(b.award_key));
}

/** Pure. Atlas's yearly-record order: fiscal year descending, then project number. */
export function sortGrantYears<T extends Pick<AtlasGrantYear, "fiscal_year" | "project_number">>(years: readonly T[]): T[] {
  return [...years].sort((a, b) => (b.fiscal_year ?? -Infinity) - (a.fiscal_year ?? -Infinity) || (a.project_number ?? "").localeCompare(b.project_number ?? ""));
}

/** Pure. Atlas's trial order: start date, then NCT id, both descending. */
export function sortTrials<T extends Pick<AtlasTrial, "start_date" | "nct">>(trials: readonly T[]): T[] {
  return [...trials].sort((a, b) => (b.start_date ?? "").localeCompare(a.start_date ?? "") || b.nct.localeCompare(a.nct));
}

/** Pure. Atlas's order of people: by last word of the name, then the whole name, both lower-cased. Line bends and label sides on the map depend on a person's place in it. */
export function sortPeople<T extends { name: string | null }>(people: readonly T[]): T[] {
  const key = (p: T) => {
    const name = (p.name ?? "").trim();
    const words = name.split(/\s+/);
    return [(words[words.length - 1] ?? "").toLowerCase(), name.toLowerCase()] as const;
  };
  return [...people].sort((a, b) => {
    const [al, an] = key(a);
    const [bl, bn] = key(b);
    return al < bl ? -1 : al > bl ? 1 : an < bn ? -1 : an > bn ? 1 : 0;
  });
}

/**
 * Pure. A pair as seen from one of its two people: `mine` is their side,
 * `theirs` the other. Atlas stores each pair once, with the two people in a
 * fixed order, so a page about the second person swaps every a/b field.
 */
export function pairFor(personId: string, c: AtlasConnection) {
  const first = c.person_id_a === personId;
  return {
    otherPersonId: first ? c.person_id_b : c.person_id_a,
    papersTogether: c.papers_together,
    papersThroughGroup: c.papers_through_group,
    sharedSubjects: c.shared_subjects,
    suggested: c.suggested,
    mine: { brings: first ? c.a_brings : c.b_brings, methods: first ? c.a_methods : c.b_methods },
    theirs: { brings: first ? c.b_brings : c.a_brings, methods: first ? c.b_methods : c.a_methods },
    suggestedSubjects: c.suggested_subjects.map((s) => ({ subject: s.subject, myPapers: first ? s.a_papers : s.b_papers, theirPapers: first ? s.b_papers : s.a_papers })),
  };
}

// ---------------------------------------------------------------------------
// The reads
// ---------------------------------------------------------------------------

/** The copy could not be read. Never carries a connection address: these are Prospera's own tables. */
export class AtlasPeopleError extends Error {}

const MISSING = /could not find the .*column|column .* does not exist|could not find the table|schema cache|relation .* does not exist/i;

const summarySchema = z.object({
  person_id: z.string(),
  case_id: z.string(),
  name: z.string().nullable(),
  orcid: z.string().nullable(),
  profile_url: z.string().nullable(),
  investigator_id: z.string().nullable(),
  degrees: z.string().nullable(),
  title: z.string().nullable(),
  department: z.string().nullable(),
  position_line: z.string().nullable(),
  research_brief: z.string().nullable(),
  nih_profile: z.enum(["confirmed", "derived", "none"]).nullable().catch(null),
  grants_checked_on: z.string().nullable(),
  trials_checked_on: z.string().nullable(),
  accepted_papers: z.coerce.number(),
  led_papers: z.coerce.number(),
  first_year: z.number().nullable(),
  last_year: z.number().nullable(),
  award_families: z.coerce.number(),
  active_awards: z.coerce.number(),
  latest_active_project_end: z.string().nullable(),
  last_funded_year: z.number().nullable(),
  trials: z.coerce.number(),
});

const SUMMARY_COLUMNS = Object.keys(summarySchema.shape).join(", ");

type Page<T> = { data: T[] | null; error: { message: string } | null };

/** Every row a filter matches, past the Data API's 1,000-row page. Null when the copy's tables are not there. */
/** Paper ids asked for in one read of `atlas_paper_subjects`: short enough for one address. */
const SUBJECTS_AT_A_TIME = 200;

async function all<T>(what: string, page: (from: number, to: number) => PromiseLike<Page<unknown>>): Promise<T[] | null> {
  const res = await fetchAllRows<T>(async (from, to) => (await page(from, to)) as Page<T>);
  if (res.error) {
    if (MISSING.test(res.error)) return null;
    throw new AtlasPeopleError(`reading ${what}: ${res.error}`);
  }
  return res.data;
}

/** How fresh the copy is; null when it has never been filled or is not set up. */
export async function readAtlasAsOf(db: SupabaseClient): Promise<AtlasAsOf | null> {
  const [version, state] = await Promise.all([
    db.from("atlas_version").select("contract_version, generation, stored_at, page_built_at, page_results_date").maybeSingle(),
    db.from("atlas_sync_state").select("synced_at, checked_at").maybeSingle(),
  ]);
  for (const [what, res] of [["atlas_version", version], ["atlas_sync_state", state]] as const) {
    if (res.error && !MISSING.test(res.error.message)) throw new AtlasPeopleError(`reading ${what}: ${res.error.message}`);
  }
  const v = version.data as { contract_version: string; generation: number | string; stored_at: string | null; page_built_at: string | null; page_results_date: string | null } | null;
  if (!v) return null;
  const s = state.data as { synced_at: string | null; checked_at: string | null } | null;
  return {
    contractVersion: v.contract_version,
    generation: Number(v.generation),
    resultsDate: v.page_results_date,
    resultsStoredAt: v.stored_at,
    pageBuiltAt: v.page_built_at,
    copiedAt: s?.synced_at ?? null,
    checkedAt: s?.checked_at ?? null,
  };
}

export type AtlasGrantsAnswer = { state: "not_copied" } | { state: "not_in_atlas" } | { state: "ready"; checkedOn: string | null; grants: AtlasGrant[] };

/**
 * One investigator's awards and nothing else, for a page that shows no more
 * than that: three small reads, where the whole record is fifteen. The rows
 * and their order are the ones `readAtlasPerson` gives.
 */
export async function readAtlasPersonGrants(db: SupabaseClient, investigatorId: string): Promise<AtlasGrantsAnswer> {
  const [version, found] = await Promise.all([
    db.from("atlas_version").select("generation").maybeSingle(),
    db.from("atlas_people_summary").select("person_id, grants_checked_on").eq("investigator_id", investigatorId).maybeSingle(),
  ]);
  for (const [what, res] of [["atlas_version", version], ["atlas_people_summary", found]] as const) {
    if (!res.error) continue;
    if (MISSING.test(res.error.message)) return { state: "not_copied" };
    throw new AtlasPeopleError(`reading ${what}: ${res.error.message}`);
  }
  if (!version.data) return { state: "not_copied" };
  if (!found.data) return { state: "not_in_atlas" };
  const who = found.data as { person_id: string; grants_checked_on: string | null };
  const grants = await all<AtlasGrant>("atlas_grants", (from, to) => db.from("atlas_grants").select("*").eq("person_id", who.person_id).order("award_key", { ascending: true }).range(from, to));
  if (!grants) return { state: "not_copied" };
  return { state: "ready", checkedOn: who.grants_checked_on, grants: sortGrants(grants) };
}

/** Everything the copy holds about one investigator, by Prospera's id for them. */
export async function readAtlasPerson(db: SupabaseClient, investigatorId: string, opts: { /** Leaves who they are connected with unread: no other person is asked for. */ alone?: boolean } = {}): Promise<AtlasPersonAnswer> {
  const asOf = await readAtlasAsOf(db);
  if (!asOf) return { state: "not_copied" };

  const found = await db.from("atlas_people_summary").select(SUMMARY_COLUMNS).eq("investigator_id", investigatorId).maybeSingle();
  if (found.error) {
    if (MISSING.test(found.error.message)) return { state: "not_copied" };
    throw new AtlasPeopleError(`reading atlas_people_summary: ${found.error.message}`);
  }
  if (!found.data) return { state: "not_in_atlas", asOf };
  const summary = summarySchema.parse(found.data);
  const id = summary.person_id;

  const mine = <T>(table: string, order: string[]) =>
    all<T>(table, (from, to) => {
      let q = db.from(table).select("*").eq("person_id", id);
      for (const column of order) q = q.order(column, { ascending: true });
      return q.range(from, to);
    });

  const [profile, communities, education, themes, paperThemes, subjects, papers, grants, grantYears, trials, asA, asB, sharedPapers, everyone] = await Promise.all([
    mine<AtlasProfile>("atlas_profiles", ["person_id"]),
    mine<AtlasCommunityMember>("atlas_community_members", ["community"]),
    mine<AtlasEducation>("atlas_education", ["position"]),
    mine<AtlasTheme>("atlas_themes", ["community", "theme_index"]),
    mine<AtlasPaperTheme>("atlas_paper_themes", ["community", "pmid"]),
    mine<AtlasSubject>("atlas_subjects", ["community", "subject"]),
    mine<AtlasPaper>("atlas_papers", ["pmid"]),
    mine<AtlasGrant>("atlas_grants", ["award_key"]),
    mine<AtlasGrantYear>("atlas_grant_years", ["fiscal_year", "project_number"]),
    mine<AtlasTrial>("atlas_trials", ["nct"]),
    opts.alone ? null : all<AtlasConnection>("atlas_connections", (from, to) => db.from("atlas_connections").select("*").eq("person_id_a", id).order("person_id_b", { ascending: true }).range(from, to)),
    opts.alone ? null : all<AtlasConnection>("atlas_connections", (from, to) => db.from("atlas_connections").select("*").eq("person_id_b", id).order("person_id_a", { ascending: true }).range(from, to)),
    opts.alone ? null : mine<AtlasSharedPaper>("atlas_shared_papers", ["pmid", "other_person_id"]),
    // Everyone's name and Prospera id, so a pair can name its other person and link to their page. One small read of the view.
    opts.alone ? null : all<AtlasPartner>("atlas_people_summary", (from, to) => db.from("atlas_people_summary").select("person_id, case_id, name, investigator_id, accepted_papers").order("person_id", { ascending: true }).range(from, to)),
  ]);

  // Each paper's subject headings are kept by paper, not by person, so they are read once the papers are known.
  const pmids = Array.from(new Set((papers ?? []).map((p) => p.pmid))).sort();
  const subjectParts = await Promise.all(
    Array.from({ length: Math.ceil(pmids.length / SUBJECTS_AT_A_TIME) }, (_, i) => pmids.slice(i * SUBJECTS_AT_A_TIME, (i + 1) * SUBJECTS_AT_A_TIME)).map((part) =>
      all<AtlasPaperSubjects>("atlas_paper_subjects", (from, to) => db.from("atlas_paper_subjects").select("pmid, subjects").in("pmid", part).order("pmid", { ascending: true }).range(from, to)),
    ),
  );
  const paperSubjects = subjectParts.flatMap((part) => part ?? []);

  const connections = [...(asA ?? []), ...(asB ?? [])];
  const named = new Set<string>([...connections.flatMap((c) => [c.person_id_a, c.person_id_b]), ...(sharedPapers ?? []).map((s) => s.other_person_id)]);
  named.delete(id);
  const partners = new Map<string, AtlasPartner>();
  for (const p of everyone ?? []) if (named.has(p.person_id)) partners.set(p.person_id, { ...p, accepted_papers: Number(p.accepted_papers) });

  return {
    state: "ready",
    asOf,
    person: {
      summary,
      profile: profile?.[0] ?? null,
      communities: communities ?? [],
      education: education ?? [],
      themes: themes ?? [],
      paperThemes: paperThemes ?? [],
      subjects: subjects ?? [],
      paperSubjects,
      papers: sortPapers(papers ?? []),
      grants: sortGrants(grants ?? []),
      grantYears: sortGrantYears(grantYears ?? []),
      trials: sortTrials(trials ?? []),
      connections,
      sharedPapers: sharedPapers ?? [],
      partners,
    },
  };
}

/** Every Atlas person with their summary; null when the copy has never been filled. Three small reads, no papers. */
async function readSummaries(db: SupabaseClient): Promise<AtlasPersonSummary[] | null> {
  const rows = await all<unknown>("atlas_people_summary", (from, to) => db.from("atlas_people_summary").select(SUMMARY_COLUMNS).order("person_id", { ascending: true }).range(from, to));
  return rows ? sortPeople(rows.map((r) => summarySchema.parse(r))) : null;
}

/** The People list as Atlas has it: everyone, in Atlas's order, with communities, themes and active awards. Null when the copy has never been filled. */
export async function readAtlasPeopleList(db: SupabaseClient): Promise<AtlasPeopleList | null> {
  const asOf = await readAtlasAsOf(db);
  if (!asOf) return null;
  const [summaries, members, themes, awards] = await Promise.all([
    readSummaries(db),
    all<AtlasCommunityMember>("atlas_community_members", (from, to) => db.from("atlas_community_members").select("*").order("person_id", { ascending: true }).order("community", { ascending: true }).range(from, to)),
    all<AtlasTheme>("atlas_themes", (from, to) => db.from("atlas_themes").select("*").order("person_id", { ascending: true }).order("community", { ascending: true }).order("theme_index", { ascending: true }).range(from, to)),
    // The summary holds one end date for each person, the latest of any award. Whose money it is needs the award's number.
    all<AtlasListAward>("atlas_grants", (from, to) => db.from("atlas_grants").select("person_id, core_projects, project_end").eq("status", "active").order("person_id", { ascending: true }).order("award_key", { ascending: true }).range(from, to)),
  ]);
  if (!summaries) return null;
  const awardsOf = new Map<string, AtlasListAward[]>();
  for (const a of awards ?? []) awardsOf.set(a.person_id, [...(awardsOf.get(a.person_id) ?? []), a]);
  const communitiesOf = new Map<string, AtlasListCommunity[]>();
  for (const m of members ?? []) {
    // Someone removed from a community's list is no longer shown under it.
    if (m.left_community) continue;
    communitiesOf.set(m.person_id, [...(communitiesOf.get(m.person_id) ?? []), { community: m.community, name: m.community_name, membership: m.membership }]);
  }
  const themesOf = new Map<string, AtlasTheme[]>();
  for (const t of themes ?? []) themesOf.set(t.person_id, [...(themesOf.get(t.person_id) ?? []), t]);
  return { asOf, people: summaries.map((summary) => ({ summary, communities: communitiesOf.get(summary.person_id) ?? [], themes: themesOf.get(summary.person_id) ?? [], activeAwards: awards ? (awardsOf.get(summary.person_id) ?? []) : null })) };
}

// ---------------------------------------------------------------------------
// The Connections maps (owner's request, 2026-12-25)
// ---------------------------------------------------------------------------

/**
 * Everything the Connections maps are worked out from: who Atlas holds, the
 * papers two of them share, their NIH awards and trials, what they publish
 * on, and what Atlas's own page worked out for each pair. Narrow columns
 * only, and of the papers only the ones another loaded person is also on.
 */
export type AtlasNetworkRows = {
  asOf: AtlasAsOf;
  people: AtlasPersonSummary[];
  sharedPapers: Array<Pick<AtlasSharedPaper, "person_id" | "pmid" | "other_person_id" | "through_group">>;
  papers: Array<Pick<AtlasPaper, "person_id" | "pmid" | "title" | "year" | "author_count" | "author_role" | "is_correction_notice" | "retracted">>;
  grants: Array<Pick<AtlasGrant, "person_id" | "award_key" | "title" | "core_projects" | "years" | "last_funded_year" | "roles">>;
  grantYears: Array<Pick<AtlasGrantYear, "person_id" | "award_key" | "fiscal_year">>;
  trials: Array<Pick<AtlasTrial, "person_id" | "nct" | "title" | "start_date">>;
  subjects: Array<Pick<AtlasSubject, "person_id" | "is_primary" | "subject">>;
  themes: Array<Pick<AtlasTheme, "person_id" | "is_primary" | "methods">>;
  connections: Array<Pick<AtlasConnection, "person_id_a" | "person_id_b" | "papers_together" | "similarity" | "suggested" | "suggested_subjects">>;
};

/** How many PMIDs one request names. A PubMed id is eight digits, so this keeps an address well under two thousand characters. */
export const PMID_CHUNK = 150;

/** Pure. A list cut into pieces of at most `size`. */
export function chunksOf<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/**
 * The rows the Connections maps are built from; null when the copy has
 * never been filled. About thirty requests, each small: it is meant to be
 * called once for each copy of Atlas and kept (`lib/orbit/connections/load.ts`),
 * not on every page.
 */
export async function readAtlasNetworkRows(db: SupabaseClient): Promise<AtlasNetworkRows | null> {
  const asOf = await readAtlasAsOf(db);
  if (!asOf) return null;
  const rows = <T>(table: string, columns: string, order: string[], primary = false) =>
    all<T>(table, (from, to) => {
      let q = db.from(table).select(columns);
      if (primary) q = q.eq("is_primary", true);
      for (const column of order) q = q.order(column, { ascending: true });
      return q.range(from, to);
    });
  const [people, sharedPapers, grants, grantYears, trials, subjects, themes, connections] = await Promise.all([
    readSummaries(db),
    rows<AtlasNetworkRows["sharedPapers"][number]>("atlas_shared_papers", "person_id, pmid, other_person_id, through_group", ["person_id", "pmid", "other_person_id"]),
    rows<AtlasNetworkRows["grants"][number]>("atlas_grants", "person_id, award_key, title, core_projects, years, last_funded_year, roles", ["person_id", "award_key"]),
    rows<AtlasNetworkRows["grantYears"][number]>("atlas_grant_years", "person_id, award_key, fiscal_year", ["person_id", "award_key", "fiscal_year", "project_number", "appl_id"]),
    rows<AtlasNetworkRows["trials"][number]>("atlas_trials", "person_id, nct, title, start_date", ["person_id", "nct"]),
    rows<AtlasNetworkRows["subjects"][number]>("atlas_subjects", "person_id, is_primary, subject", ["person_id", "community", "subject"], true),
    rows<AtlasNetworkRows["themes"][number]>("atlas_themes", "person_id, is_primary, methods", ["person_id", "community", "theme_index"], true),
    rows<AtlasNetworkRows["connections"][number]>("atlas_connections", "person_id_a, person_id_b, papers_together, similarity, suggested, suggested_subjects", ["person_id_a", "person_id_b"]),
  ]);
  if (!people) return null;
  // Of some fifteen thousand accepted papers, only the ones two loaded people share are needed: they are asked for by PubMed id.
  const pmids = Array.from(new Set((sharedPapers ?? []).filter((s) => !s.through_group).map((s) => s.pmid))).sort();
  const papers: AtlasNetworkRows["papers"] = [];
  const pieces = chunksOf(pmids, PMID_CHUNK);
  for (let i = 0; i < pieces.length; i += 6) {
    const got = await Promise.all(
      pieces.slice(i, i + 6).map((piece) =>
        all<AtlasNetworkRows["papers"][number]>("atlas_papers", (from, to) =>
          db.from("atlas_papers").select("person_id, pmid, title, year, author_count, author_role, is_correction_notice, retracted").in("pmid", piece).order("person_id", { ascending: true }).order("pmid", { ascending: true }).range(from, to),
        ),
      ),
    );
    for (const part of got) papers.push(...(part ?? []));
  }
  return { asOf, people, sharedPapers: sharedPapers ?? [], papers, grants: grants ?? [], grantYears: grantYears ?? [], trials: trials ?? [], subjects: subjects ?? [], themes: themes ?? [], connections: connections ?? [] };
}

/** What the copy holds about one pair, for the evidence shown when the pair is opened. */
export type AtlasPairRows = {
  /** Atlas's row for the pair, as stored: its `a` and `b` may be either of the two. Null where Atlas has none. */
  connection: AtlasConnection | null;
  /** The first person's rows that name the second: the papers both are on. */
  shared: Array<Pick<AtlasSharedPaper, "pmid" | "through_group">>;
  /** Both people's rows for those papers, and for the papers Atlas gives as examples of the subjects they share. */
  papers: AtlasPaper[];
};

/** One pair, by the two people's Atlas ids. Four small reads. */
export async function readAtlasPair(db: SupabaseClient, a: string, b: string): Promise<AtlasPairRows> {
  const one = (first: string, second: string) => db.from("atlas_connections").select("*").eq("person_id_a", first).eq("person_id_b", second).maybeSingle();
  const [ab, ba, shared] = await Promise.all([
    one(a, b),
    one(b, a),
    all<AtlasPairRows["shared"][number]>("atlas_shared_papers", (from, to) => db.from("atlas_shared_papers").select("pmid, through_group").eq("person_id", a).eq("other_person_id", b).order("pmid", { ascending: true }).range(from, to)),
  ]);
  for (const res of [ab, ba]) if (res.error && !MISSING.test(res.error.message)) throw new AtlasPeopleError(`reading atlas_connections: ${res.error.message}`);
  const connection = ((ab.data ?? ba.data) as AtlasConnection | null) ?? null;
  const pmids = Array.from(new Set([...(shared ?? []).map((s) => s.pmid), ...(connection ? [...connection.a_example_pmids, ...connection.b_example_pmids, ...connection.suggested_a_pmids, ...connection.suggested_b_pmids] : [])])).sort();
  const papers: AtlasPaper[] = [];
  for (const piece of chunksOf(pmids, PMID_CHUNK)) {
    const got = await all<AtlasPaper>("atlas_papers", (from, to) => db.from("atlas_papers").select("*").in("person_id", [a, b]).in("pmid", piece).order("person_id", { ascending: true }).order("pmid", { ascending: true }).range(from, to));
    papers.push(...(got ?? []));
  }
  return { connection, shared: shared ?? [], papers };
}
