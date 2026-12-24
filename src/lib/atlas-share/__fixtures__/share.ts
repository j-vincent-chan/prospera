/**
 * An invented Atlas share for tests: three people who do not exist, with the
 * rows a database driver would hand over (a bigint as text, a timestamp as a
 * Date). Nothing here was read from Atlas, and no test connects to it.
 */
import type { AtlasViewName } from "@/lib/atlas-share/contract";
import type { AtlasQueryClient } from "@/lib/atlas-share/reader";

export const SHA_RESULTS = "a".repeat(64);
export const SHA_PAGE = "b".repeat(64);
export const SHA_RESULTS_2 = "c".repeat(64);
export const SHA_PAGE_2 = "d".repeat(64);

export const ANA = "dc-full:DC-901";
export const BO = "ix:IX-902";
export const CY = "ix:IX-903";

type Row = Record<string, unknown>;
export type RawShare = { version: Row; views: Record<AtlasViewName, Row[]> };

const paper = (person_id: string, case_id: string, pmid: string, extra: Row = {}): Row => ({
  generation: "93",
  person_id,
  case_id,
  pmid,
  title: `Invented paper ${pmid}`,
  year: 2024,
  journal: "Journal of Invented Results",
  doi: null,
  author_count: 5,
  author_position: 5,
  author_role: "last",
  accepted_by: "rule",
  acceptance_basis: "my_bibliography",
  is_correction_notice: false,
  corrects_pmids: [],
  retracted: false,
  ...extra,
});

/** A fresh copy each call, so a test may change it. */
export function rawShare(): RawShare {
  return {
    version: {
      contract_version: "1.2",
      results_sha256: SHA_RESULTS,
      generation: "93",
      results_created_at: new Date("2026-12-22T18:00:00Z"),
      stored_at: new Date("2026-12-23T05:16:31.843Z"),
      investigator_count: 3,
      page_sha256: SHA_PAGE,
      page_built_at: new Date("2026-12-21T14:45:05Z"),
      page_results_date: "2026-12-21",
      page_stored_at: new Date("2026-12-21T15:00:00Z"),
    },
    views: {
      investigators: [
        { generation: "93", person_id: ANA, case_id: "DC-901", name: "Ana Ruiz", orcid: "0000-0001-0000-0001", profile_url: "https://profiles.ucsf.edu/ana.ruiz" },
        { generation: "93", person_id: BO, case_id: "IX-902", name: "Bo Chen", orcid: null, profile_url: "https://profiles.ucsf.edu/bo.chen" },
        { generation: "93", person_id: CY, case_id: "IX-903", name: "Cy Okafor", orcid: null, profile_url: null },
      ],
      papers: [
        paper(ANA, "DC-901", "1001"),
        paper(ANA, "DC-901", "1002", { author_position: 1, author_role: "first", accepted_by: "reviewer", acceptance_basis: "user_review_decision" }),
        // Accepted after the page was built: in papers, and in no row of paper_themes.
        paper(ANA, "DC-901", "1003", { year: 2026 }),
        paper(ANA, "DC-901", "1004", { title: "Correction: Invented paper 1001", is_correction_notice: true, corrects_pmids: ["1001"] }),
        paper(BO, "IX-902", "1001", { author_position: 2, author_role: "middle" }),
        paper(BO, "IX-902", "2001", { author_position: null, author_role: "consortium", acceptance_basis: "consortium_member_on_investigator_list" }),
      ],
      profiles: [
        { person_id: ANA, case_id: "DC-901", degrees: "MD, PhD", title: "Professor", department: "Medicine", position_line: "Professor · Medicine", research_brief: "Studies invented islets.", research_brief_source: "profile", nih_profile: "confirmed", grants_checked_on: "2026-12-20", trials_checked_on: "2026-12-20", profile_statement: ["My lab studies invented islets.", "We also build invented tools."], profile_statement_is_excerpt: true, profile_interests: ["Invented islets", "Invented tools"], profile_retrieved_on: "2026-12-19" },
        { person_id: BO, case_id: "IX-902", degrees: "PhD", title: null, department: null, position_line: null, research_brief: null, research_brief_source: null, nih_profile: null, grants_checked_on: null, trials_checked_on: null, profile_statement: [], profile_statement_is_excerpt: false, profile_interests: [], profile_retrieved_on: null },
        { person_id: CY, case_id: "IX-903", degrees: null, title: "Assistant Professor", department: "Surgery", position_line: "Assistant Professor · Surgery", research_brief: "Works on invented grafts.", research_brief_source: "publications", nih_profile: "none", grants_checked_on: "2026-12-20", trials_checked_on: null, profile_statement: ["Invented grafts, in one paragraph."], profile_statement_is_excerpt: null, profile_interests: ["Invented grafts"], profile_retrieved_on: "2026-12-19" },
      ],
      community_members: [
        { person_id: ANA, case_id: "DC-901", community: "dc", community_name: "UCSF Diabetes Center", membership: "Core faculty", left_community: false },
        { person_id: ANA, case_id: "DC-901", community: "bakar-immunox-initiative", community_name: "Bakar ImmunoX Initiative", membership: "ImmunoX", left_community: false },
        { person_id: BO, case_id: "IX-902", community: "bakar-immunox-initiative", community_name: "Bakar ImmunoX Initiative", membership: "ImmunoX", left_community: false },
        { person_id: CY, case_id: "IX-903", community: "bakar-immunox-initiative", community_name: "Bakar ImmunoX Initiative", membership: "ImmunoX", left_community: true },
      ],
      education: [
        { person_id: ANA, case_id: "DC-901", position: 1, label: "MD", detail: null, organization: "Invented University", years: "2001", source: "UCSF Profiles", years_source: null },
        { person_id: ANA, case_id: "DC-901", position: 2, label: "Fellowship", detail: "Endocrinology", organization: "Invented Hospital", years: "2005–2008", source: "NIH biosketch", years_source: "ORCID" },
      ],
      themes: [
        { person_id: ANA, case_id: "DC-901", community: "dc", is_primary: true, theme_index: 0, name: "Islets", is_other: false, subjects: ["Islets", "Insulin"], methods: ["Knockout Mice"], paper_count: 2, summary: "Invented work on islets.", key_pmids: ["1001"], field: "Metabolism", color: "#7FB8E6" },
        { person_id: ANA, case_id: "DC-901", community: "dc", is_primary: true, theme_index: 1, name: "Other topics", is_other: true, subjects: [], methods: [], paper_count: 0, summary: null, key_pmids: [], field: null, color: "#8A8F98" },
        { person_id: ANA, case_id: "DC-901", community: "bakar-immunox-initiative", is_primary: false, theme_index: 0, name: "Autoimmunity", is_other: false, subjects: ["Autoimmunity"], methods: [], paper_count: 2, summary: "Invented work on autoimmunity.", key_pmids: ["1002"], field: "Immunity and transplantation", color: "#E6A57F" },
        { person_id: BO, case_id: "IX-902", community: "bakar-immunox-initiative", is_primary: true, theme_index: 0, name: "T cells", is_other: false, subjects: ["T cells"], methods: [], paper_count: 2, summary: "Invented work on T cells.", key_pmids: ["2001"], field: "Immunity and transplantation", color: "#E6A57F" },
      ],
      paper_themes: [
        { person_id: ANA, case_id: "DC-901", community: "dc", is_primary: true, pmid: "1001", theme_index: 0, theme_subjects: ["Islets"] },
        { person_id: ANA, case_id: "DC-901", community: "dc", is_primary: true, pmid: "1002", theme_index: 0, theme_subjects: ["Insulin"] },
        { person_id: ANA, case_id: "DC-901", community: "bakar-immunox-initiative", is_primary: false, pmid: "1001", theme_index: 0, theme_subjects: ["Autoimmunity"] },
        { person_id: ANA, case_id: "DC-901", community: "bakar-immunox-initiative", is_primary: false, pmid: "1002", theme_index: 0, theme_subjects: [] },
        { person_id: BO, case_id: "IX-902", community: "bakar-immunox-initiative", is_primary: true, pmid: "1001", theme_index: 0, theme_subjects: ["T cells"] },
        { person_id: BO, case_id: "IX-902", community: "bakar-immunox-initiative", is_primary: true, pmid: "2001", theme_index: 0, theme_subjects: [] },
      ],
      subjects: [
        { person_id: ANA, case_id: "DC-901", community: "dc", is_primary: true, subject: "Islets", paper_count: 2, first_year: 2024, last_year: 2024, led_count: 2, description: "Invented description." },
        { person_id: BO, case_id: "IX-902", community: "bakar-immunox-initiative", is_primary: true, subject: "T cells", paper_count: 2, first_year: 2024, last_year: 2024, led_count: 0, description: null },
      ],
      paper_subjects: [
        { pmid: "1001", subjects: ["Islets", "T cells"] },
        { pmid: "1002", subjects: ["Insulin"] },
        { pmid: "2001", subjects: [] },
      ],
      connections: [
        { person_id_a: ANA, case_id_a: "DC-901", person_id_b: BO, case_id_b: "IX-902", papers_together: 1, papers_through_group: 0, similarity: 412, shared_subjects: ["Islets"], a_brings: ["Insulin"], b_brings: ["T cells"], a_methods: ["Knockout Mice"], b_methods: [], a_example_pmids: ["1002"], b_example_pmids: ["2001"], suggested: false, suggested_subjects: [], suggested_a_pmids: [], suggested_b_pmids: [] },
        { person_id_a: ANA, case_id_a: "DC-901", person_id_b: CY, case_id_b: "IX-903", papers_together: 0, papers_through_group: 0, similarity: 120, shared_subjects: [], a_brings: [], b_brings: [], a_methods: [], b_methods: [], a_example_pmids: [], b_example_pmids: [], suggested: true, suggested_subjects: [{ subject: "Islets", a_papers: 3, b_papers: 4 }], suggested_a_pmids: ["1001"], suggested_b_pmids: [] },
      ],
      shared_papers: [
        { person_id: ANA, case_id: "DC-901", pmid: "1001", other_person_id: BO, other_case_id: "IX-902", through_group: false },
        { person_id: BO, case_id: "IX-902", pmid: "1001", other_person_id: ANA, other_case_id: "DC-901", through_group: false },
      ],
      map_positions: [
        { person_id: ANA, case_id: "DC-901", x: -0.42, y: 0.1, ring_position: 0 },
        { person_id: BO, case_id: "IX-902", x: 0.3, y: -0.25, ring_position: 1 },
        { person_id: CY, case_id: "IX-903", x: 0.9, y: 0.8, ring_position: null },
      ],
      grants: [
        { person_id: ANA, case_id: "DC-901", award_key: "R01DK900001", title: "Invented islet biology", core_projects: ["R01DK900001"], kind: "grant", years: "2019–2026", last_funded_year: 2026, status: "active", project_end: "2027-06-30", organization: "Invented University", roles: ["Contact PI"], yearly_records: 2, first_new_year: 2019, reporter_appl_id: "11642564" },
      ],
      grant_years: [
        { person_id: ANA, case_id: "DC-901", award_key: "R01DK900001", fiscal_year: 2025, project_number: "5R01DK900001-07", title: "Invented islet biology", role: "Contact PI", organization: "Invented University", appl_id: "11000001" },
        { person_id: ANA, case_id: "DC-901", award_key: "R01DK900001", fiscal_year: 2026, project_number: "5R01DK900001-08", title: "Invented islet biology", role: "Contact PI", organization: "Invented University", appl_id: "11642564" },
      ],
      trials: [
        { person_id: BO, case_id: "IX-902", nct: "NCT09000001", title: "An invented trial", status: "RECRUITING", start_date: "2025-03", end_date: null, phases: ["PHASE2"], conditions: ["Invented Condition"], sponsor: "Invented University", role: "PRINCIPAL_INVESTIGATOR", listed_name: "Bo Chen", affiliation: "Invented University", facility: null, accepted_by: "rule", acceptance_basis: "registry_official_ucsf_affiliation" },
      ],
    },
  };
}

export type FakeClient = AtlasQueryClient & { statements: string[]; ended: number };

/**
 * A stand-in for the database connection. It answers `select ... from
 * atlas_share."<view>"` from the share it was given, records every
 * statement, and can be told to fail on one.
 */
export function fakeClient(share: RawShare, opts: { failOn?: (sql: string) => Error | null } = {}): FakeClient {
  const client: FakeClient = {
    statements: [],
    ended: 0,
    async query(sql: string) {
      client.statements.push(sql);
      const failure = opts.failOn?.(sql);
      if (failure) throw failure;
      const view = /from atlas_share\."([a-z_]+)"/.exec(sql)?.[1];
      if (!view) return { rows: [] };
      const rows = view === "version" ? [share.version] : (share.views[view as AtlasViewName] ?? []);
      const columns = /^select (.+) from /.exec(sql)?.[1]?.split(", ").map((c) => c.replace(/"/g, "")) ?? [];
      // Like a database: only the columns asked for come back.
      return { rows: rows.map((row) => Object.fromEntries(columns.map((c) => [c, row[c]]))) };
    },
    async end() {
      client.ended += 1;
    },
  };
  return client;
}
