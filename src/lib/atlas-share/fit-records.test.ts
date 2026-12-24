import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { atlasAwardLines, atlasRecordLines, authorPlace, loadAtlasAwardRecords, loadAtlasPublicRecords, projectCodes } from "@/lib/atlas-share/fit-records";
import { loadFitEvidenceSource } from "@/lib/fit/evidence-source";
import { loadPublicRecords } from "@/lib/fit/v2/load";
import { awardRecords } from "@/lib/fit/v3/eligibility";

// Invented records only.
const PAPERS = [
  { pmid: "30000002", title: "Invented islet paper", year: 2025, author_role: "last" as const },
  { pmid: "30000001", title: "Invented consortium paper", year: 2021, author_role: "consortium" as const },
  { pmid: "20000009", title: "Invented undated paper", year: null, author_role: "sole" as const },
];
const GRANTS = [
  { award_key: "R01DK999001", title: "Invented islet award", core_projects: ["R01DK999001"], years: "2019–2026", last_funded_year: 2026, status: "active" as const, project_end: "2027-05-31", roles: ["Contact PI"] },
  { award_key: "K08DK999002", title: "Invented career award", core_projects: ["K08DK999002", "R03DK999003"], years: "2012–2016", last_funded_year: 2016, status: "ended" as const, project_end: null, roles: [] },
];
const TRIALS = [{ nct: "NCT09990001", title: "Invented trial", role: "PRINCIPAL_INVESTIGATOR" }];

type Row = Record<string, unknown>;

/** A read-only stand-in for the Data API. Every select list and filter is recorded. */
function fakeDb(tables: Record<string, Row[] | { error: string }>) {
  const asked: Array<{ table: string; select: string; filters: Record<string, unknown> }> = [];
  const db = {
    from(table: string) {
      const entry = { table, select: "", filters: {} as Record<string, unknown> };
      asked.push(entry);
      const result = () => {
        const t = tables[table];
        if (t && !Array.isArray(t)) return { data: null, error: { message: t.error } };
        const rows = ((t as Row[] | undefined) ?? []).filter((r) => Object.entries(entry.filters).every(([k, v]) => !(k in r) || r[k] === v));
        return { data: rows, error: null };
      };
      const q = {
        select: (fields: string) => ((entry.select = fields), q),
        eq: (k: string, v: unknown) => ((entry.filters[k] = v), q),
        order: () => q,
        limit: async () => result(),
        maybeSingle: async () => {
          const r = result();
          return r.error ? r : { data: r.data![0] ?? null, error: null };
        },
      };
      return q;
    },
  };
  return { db: db as unknown as SupabaseClient, asked };
}

const copy = (source: "prospera" | "atlas") => ({
  fit_evidence_source: [{ source }],
  atlas_person_links: [{ person_id: "x:1", investigator_id: "inv-1" }],
  atlas_papers: PAPERS.map((p) => ({ ...p, person_id: "x:1", is_correction_notice: false, retracted: false })),
  atlas_grants: GRANTS.map((g) => ({ ...g, person_id: "x:1" })),
  atlas_trials: TRIALS.map((t) => ({ ...t, person_id: "x:1" })),
  investigator_publications: [{ investigator_id: "inv-1", identity_status: "verified", title: "Prospera's own paper", publication_date: "2024-03-01", pmid: "111", author_position: "first" }],
  investigator_nih_grants: [],
  investigator_clinical_trials: [],
});

describe("record lines from Atlas", () => {
  it("writes one line a record, in the shape grading already reads", () => {
    const { records, limited } = atlasRecordLines({ papers: PAPERS, grants: GRANTS, trials: TRIALS });
    expect(records).toEqual({
      P1: "2025 | Invented islet paper | last | PMID 30000002",
      P2: "2021 | Invented consortium paper | consortium member | PMID 30000001",
      P3: "Invented undated paper | sole author | PMID 20000009",
      G1: "2019–2026 | Invented islet award | R01DK999001 | Contact PI",
      G2: "2012–2016 | Invented career award | K08DK999002 → R03DK999003 | role unknown",
      T1: "NCT09990001 | Invented trial | PRINCIPAL_INVESTIGATOR",
    });
    expect(limited).toBe(false);
    // Keys and values the dossier accepts.
    for (const [k, v] of Object.entries(records)) {
      expect(k).toMatch(/^[A-Za-z][A-Za-z0-9_-]{0,90}$/);
      expect(v.length).toBeGreaterThan(0);
    }
  });

  it("keeps a hundred papers and fifty awards and trials, and says when there were more", () => {
    const many = Array.from({ length: 101 }, (_, i) => ({ pmid: String(40000000 + i), title: "Invented", year: 2020, author_role: "middle" as const }));
    const { records, limited } = atlasRecordLines({ papers: many, grants: [], trials: [] });
    expect(records.P100).toContain("PMID 40000099");
    expect(records.P101).toBeUndefined();
    expect(limited).toBe(true);
  });

  it("uses Atlas's words for the author's place", () => {
    expect((["sole", "first", "last", "middle", "consortium", "unknown"] as const).map(authorPlace)).toEqual(["sole author", "first", "last", "middle", "consortium member", "unknown"]);
  });

  it("reads the activity and institute codes out of a core project number, and nothing out of a contract", () => {
    expect(projectCodes("R01DK999001")).toEqual({ activity: "R01", institute: "DK" });
    expect(projectCodes("u54ai999002")).toEqual({ activity: "U54", institute: "AI" });
    expect(projectCodes("N01AI90001")).toEqual({ activity: "N01", institute: "AI" });
    expect(projectCodes("75N93019C00001")).toEqual({ activity: null, institute: null });
    expect(projectCodes(null)).toEqual({ activity: null, institute: null });
  });

  it("writes the award lines the eligibility screen reads", () => {
    expect(atlasAwardLines(GRANTS)).toEqual({
      A1: "R01DK999001 | R01 | Institute code DK | Contact PI | funded 2019–2026 | project end 2027-05-31 | active when Atlas last fetched it",
      A2: "K08DK999002 → R03DK999003 | K08, R03 | Institute code DK | role unknown | funded 2012–2016 | project end ? | ended when Atlas last fetched it",
    });
  });
});

describe("loading them", () => {
  it("reads the copy by Prospera's investigator id, without corrections or retracted papers, and nothing private", async () => {
    const { db, asked } = fakeDb(copy("atlas"));
    const { records } = await loadAtlasPublicRecords(db, "inv-1");
    expect(Object.keys(records)).toEqual(["P1", "P2", "P3", "G1", "G2", "T1"]);
    const papers = asked.find((a) => a.table === "atlas_papers")!;
    expect(papers.filters).toEqual({ person_id: "x:1", is_correction_notice: false, retracted: false });
    for (const a of asked) expect(a.select).not.toMatch(/email|private|biosketch|notes|raw_json|\*/);
    expect(asked.every((a) => a.table.startsWith("atlas_"))).toBe(true);
  });

  it("gives no records for an investigator Atlas does not have", async () => {
    const { db, asked } = fakeDb(copy("atlas"));
    expect(await loadAtlasPublicRecords(db, "inv-not-in-atlas")).toEqual({ records: {}, limited: false });
    expect(await loadAtlasAwardRecords(db, "inv-not-in-atlas")).toEqual({});
    expect(asked.map((a) => a.table)).toEqual(["atlas_person_links", "atlas_person_links"]);
  });

  it("fails loudly when the copy cannot be read, and never returns 'no records' for that", async () => {
    await expect(loadAtlasPublicRecords(fakeDb({ ...copy("atlas"), atlas_papers: { error: "timeout" } }).db, "inv-1")).rejects.toThrow("Public records unavailable.");
    await expect(loadAtlasPublicRecords(fakeDb({ ...copy("atlas"), atlas_person_links: { error: "timeout" } }).db, "inv-1")).rejects.toThrow("Public records unavailable.");
  });
});

describe("the one setting", () => {
  it("leaves grading on Prospera's own records until it is switched", async () => {
    const { db, asked } = fakeDb(copy("prospera"));
    const { records } = await loadPublicRecords(db, "inv-1");
    expect(records.P1).toBe("2024-03-01 | Prospera's own paper | first | PMID 111");
    expect(asked.some((a) => a.table.startsWith("atlas_"))).toBe(false);
  });

  it("moves both the records and the award lines to the copy when it says atlas", async () => {
    const { db, asked } = fakeDb(copy("atlas"));
    expect((await loadPublicRecords(db, "inv-1")).records.P1).toBe("2025 | Invented islet paper | last | PMID 30000002");
    expect((await awardRecords(db, "inv-1")).A1).toContain("R01DK999001 | R01 | Institute code DK");
    expect(asked.some((a) => a.table.startsWith("investigator_"))).toBe(false);
    // Read once, however many people a run loads.
    expect(asked.filter((a) => a.table === "fit_evidence_source")).toHaveLength(1);
  });

  it("reads as prospera before the migration is applied", async () => {
    const { db } = fakeDb({ ...copy("atlas"), fit_evidence_source: { error: "Could not find the table 'public.fit_evidence_source' in the schema cache" } });
    expect(await loadFitEvidenceSource(db)).toBe("prospera");
  });

  it("never falls back when the setting cannot be read: a run must not see two answers", async () => {
    const { db } = fakeDb({ ...copy("atlas"), fit_evidence_source: { error: "canceling statement due to statement timeout" } });
    await expect(loadFitEvidenceSource(db)).rejects.toThrow(/Nothing was graded/);
    await expect(loadPublicRecords(db, "inv-1")).rejects.toThrow(/Nothing was graded/);
    // And an unknown value is refused, not guessed at.
    await expect(loadFitEvidenceSource(fakeDb({ fit_evidence_source: [{ source: "somewhere-else" }] }).db)).rejects.toThrow(/Unknown grading evidence source/);
  });
});
