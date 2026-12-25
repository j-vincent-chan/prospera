import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { asStoredVector, atlasAwardLines, atlasRecordLines, atlasSearchText, authorPlace, buildAtlasAwardRecords, buildAtlasPublicRecords, inRecordOrder, loadAtlasAwardRecords, loadAtlasPublicRecords, loadAtlasSearchText, projectCodes } from "@/lib/atlas-share/fit-records";
import { searchHash } from "@/lib/atlas-share/grading-row";
import type { AtlasGrant, AtlasPaper, AtlasProfile, AtlasTheme, AtlasTrial } from "@/lib/atlas-share/contract";
import { syncInvestigatorEmbeddings } from "@/lib/outreach/embeddings";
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
  // The dated copy grading reads: the same lines, as they stood when they were taken.
  fit_atlas_records: [
    {
      investigator_id: "inv-1",
      person_id: "x:1",
      records: atlasRecordLines({ papers: PAPERS, grants: GRANTS, trials: TRIALS }).records,
      limited: false,
      awards: atlasAwardLines(GRANTS),
      search_text: "Invented islet biology",
      search_hash: searchHash("Invented islet biology"),
    },
  ],
  investigator_embeddings: [{ investigator_id: "inv-1", content_hash: searchHash("Invented islet biology") }],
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

describe("building them from the copy", () => {
  it("reads the copy by Prospera's investigator id, without corrections or retracted papers, and nothing private", async () => {
    const { db, asked } = fakeDb(copy("atlas"));
    const { records } = await buildAtlasPublicRecords(db, "inv-1");
    expect(Object.keys(records)).toEqual(["P1", "P2", "P3", "G1", "G2", "T1"]);
    const papers = asked.find((a) => a.table === "atlas_papers")!;
    expect(papers.filters).toEqual({ person_id: "x:1", is_correction_notice: false, retracted: false });
    for (const a of asked) expect(a.select).not.toMatch(/email|private|biosketch|notes|raw_json|\*/);
    expect(asked.every((a) => a.table.startsWith("atlas_"))).toBe(true);
  });

  it("gives no records for an investigator Atlas does not have", async () => {
    const { db, asked } = fakeDb(copy("atlas"));
    expect(await buildAtlasPublicRecords(db, "inv-not-in-atlas")).toEqual({ records: {}, limited: false });
    expect(await buildAtlasAwardRecords(db, "inv-not-in-atlas")).toEqual({});
    expect(asked.map((a) => a.table)).toEqual(["atlas_person_links", "atlas_person_links"]);
  });

  it("fails loudly when the copy cannot be read, and never returns 'no records' for that", async () => {
    await expect(buildAtlasPublicRecords(fakeDb({ ...copy("atlas"), atlas_papers: { error: "timeout" } }).db, "inv-1")).rejects.toThrow("Public records unavailable.");
    await expect(buildAtlasPublicRecords(fakeDb({ ...copy("atlas"), atlas_person_links: { error: "timeout" } }).db, "inv-1")).rejects.toThrow("Public records unavailable.");
  });
});

describe("the dated copy grading reads", () => {
  it("reads only the dated copy, so a paper Atlas adds tomorrow does not change what was graded", async () => {
    const tomorrow = copy("atlas");
    tomorrow.atlas_papers.unshift({ pmid: "40000001", title: "Invented paper added later", year: 2026, author_role: "last", person_id: "x:1", is_correction_notice: false, retracted: false });
    const { db, asked } = fakeDb(tomorrow);
    const { records, limited } = await loadAtlasPublicRecords(db, "inv-1");
    expect(records.P1).toBe("2025 | Invented islet paper | last | PMID 30000002");
    expect(Object.keys(records)).toEqual(["P1", "P2", "P3", "G1", "G2", "T1"]);
    expect(limited).toBe(false);
    expect((await loadAtlasAwardRecords(db, "inv-1")).A1).toContain("R01DK999001");
    expect(asked.map((a) => a.table)).toEqual(["fit_atlas_records", "fit_atlas_records"]);
    for (const a of asked) expect(a.select).not.toContain("*");
  });

  it("puts the lines back in the order they were graded in, which the database does not keep", async () => {
    const built = Object.fromEntries([...Array.from({ length: 12 }, (_, i) => `P${i + 1}`), "G1", "G2", "G10", "T1"].map((k) => [k, `line ${k}`]));
    // jsonb returns keys by length, then alphabetically.
    const asJsonb = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1)));
    expect(JSON.stringify(asJsonb(built))).not.toBe(JSON.stringify(built));
    expect(JSON.stringify(inRecordOrder(asJsonb(built)))).toBe(JSON.stringify(built));

    const stored = copy("atlas");
    const row = (stored.fit_atlas_records as unknown as Array<{ records: Record<string, string>; awards: Record<string, string> }>)[0]!;
    const graded = JSON.stringify(row.records);
    row.records = asJsonb(row.records);
    expect(JSON.stringify(row.records)).not.toBe(graded);
    expect(JSON.stringify((await loadAtlasPublicRecords(fakeDb(stored).db, "inv-1")).records)).toBe(graded);
  });

  it("gives no records for someone Atlas does not have, or whose lines have not been taken yet", async () => {
    const { db } = fakeDb(copy("atlas"));
    expect(await loadAtlasPublicRecords(db, "inv-not-in-atlas")).toEqual({ records: {}, limited: false });
    expect(await loadAtlasAwardRecords(db, "inv-not-in-atlas")).toEqual({});
    expect(await loadAtlasSearchText(db, "inv-not-in-atlas")).toBeNull();
  });

  it("fails loudly when it cannot be read: 'no records' would set a person's grades aside", async () => {
    const { db } = fakeDb({ ...copy("atlas"), fit_atlas_records: { error: "timeout" } });
    await expect(loadAtlasPublicRecords(db, "inv-1")).rejects.toThrow("Public records unavailable.");
    await expect(loadAtlasAwardRecords(db, "inv-1")).rejects.toThrow("Public records unavailable.");
  });
});

describe("the search profile", () => {
  const profile = { title: "Professor", department: "Medicine", research_brief: "Studies invented islet biology.", profile_statement: ["My lab studies invented beta cells."], profile_interests: ["islets", "beta cells"] } as unknown as AtlasProfile;
  const themes = [
    { theme_index: 2, name: "Second theme", field: "Immunology", summary: "Invented summary two.", subjects: ["T cells"], methods: ["Flow cytometry"], is_primary: true, is_other: false },
    { theme_index: 1, name: "First theme", field: "Diabetes", summary: "Invented summary one.", subjects: ["Islets"], methods: [], is_primary: true, is_other: false },
    { theme_index: 3, name: "Leftover bucket", field: "", summary: "", subjects: [], methods: [], is_primary: true, is_other: true },
    { theme_index: 0, name: "Minor theme", field: "", summary: "", subjects: [], methods: [], is_primary: false, is_other: false },
  ] as unknown as AtlasTheme[];
  const input = { profile, themes, papers: PAPERS as unknown as AtlasPaper[], grants: GRANTS as unknown as AtlasGrant[], trials: TRIALS as unknown as AtlasTrial[] };

  it("puts the person's own words first, then themes in order, then awards, trials and papers", () => {
    const text = atlasSearchText(input);
    const at = (part: string) => text.indexOf(part);
    expect(at("Studies invented islet biology.")).toBe(0);
    expect(at("My lab studies invented beta cells.")).toBeGreaterThan(0);
    expect(at("Interests: islets")).toBeGreaterThan(at("My lab studies"));
    expect(at("First theme")).toBeGreaterThan(at("Interests:"));
    expect(at("Second theme")).toBeGreaterThan(at("First theme"));
    expect(at("Invented islet award")).toBeGreaterThan(at("Second theme"));
    expect(at("Invented trial")).toBeGreaterThan(at("Invented islet award"));
    expect(at("Invented islet paper")).toBeGreaterThan(at("Invented trial"));
    expect(text).not.toMatch(/Leftover bucket|Minor theme/);
    expect(text.endsWith("Professor, Medicine")).toBe(true);
  });

  it("is the same text for the same records, never longer than the embedding reads, and empty when there is nothing", () => {
    expect(atlasSearchText(input)).toBe(atlasSearchText(structuredClone(input)));
    const many = { ...input, papers: Array.from({ length: 900 }, (_, i) => ({ ...PAPERS[0], pmid: String(i), title: `Invented paper number ${i} about something` })) as unknown as AtlasPaper[] };
    expect(atlasSearchText(many).length).toBeLessThanOrEqual(8_000);
    expect(atlasSearchText({ profile: null, themes: [], papers: [], grants: [], trials: [] })).toBe("");
  });

  it("writes a vector the way the database stores it", () => {
    // Stored as 4-byte numbers and printed as the shortest decimal that reads back the same.
    expect(asStoredVector([0.1, -0.02541128359735012, 1, 0])).toEqual([0.1, -0.025411284, 1, 0]);
    const v = asStoredVector([0.0123456789012345, -0.9876543210987654]);
    expect(v.map((x) => Math.fround(x))).toEqual([Math.fround(0.0123456789012345), Math.fround(-0.9876543210987654)]);
    expect(asStoredVector(v)).toEqual(v);
  });

  it("when the source is atlas, leaves alone anyone Atlas does not have and anyone whose text has not changed", async () => {
    const { db, asked } = fakeDb(copy("atlas"));
    expect(await syncInvestigatorEmbeddings(db, "inv-not-in-atlas")).toEqual({ items: 0, embedded: 0 });
    expect(await syncInvestigatorEmbeddings(db, "inv-1")).toEqual({ items: 1, embedded: 0 });
    // Nothing of Prospera's own evidence was read, and nothing was written or removed.
    expect(asked.some((a) => a.table.startsWith("investigator_p") || a.table.startsWith("investigator_n") || a.table === "investigator_evidence_embeddings")).toBe(false);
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
