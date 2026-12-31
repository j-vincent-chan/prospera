import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listedFromMeta, listedIdentity, vouchedPapers } from "@/lib/investigators/profiles-listing";
import { refreshInvestigatorSources, refreshProfilesSource } from "@/lib/investigators/refresh-sources";

const { fetchUcsfProfile, refreshInvestigatorPubMed } = vi.hoisted(() => ({ fetchUcsfProfile: vi.fn(), refreshInvestigatorPubMed: vi.fn() }));
vi.mock("@/lib/ingestion/ucsf-profiles/client", async (original) => ({ ...(await original<object>()), fetchUcsfProfile }));
vi.mock("@/lib/community/pubmed-ingest", async (original) => ({ ...(await original<object>()), refreshInvestigatorPubMed }));
vi.mock("@/lib/fit/profile/refresh-hook", () => ({ rebuildFitProfileAfterRefresh: async () => ({ ok: true, skipped: true, message: "" }) }));
vi.mock("@/lib/outreach/embeddings", () => ({ syncInvestigatorEmbeddings: async () => undefined }));

// Invented people and papers only.
type Row = Record<string, unknown>;
const ME = "inv-1";
const URL = "https://profiles.example/ana.example";

/** A small in-memory stand-in for the Data API: filters, updates and upserts change `tables`. */
function memoryDb(tables: Record<string, Row[]>, failing: string[] = []) {
  const from = (table: string) => {
    const rows = (tables[table] ??= []);
    const tests: Array<(r: Row) => boolean> = [];
    let patch: Row | null = null;
    const run = () => {
      if (failing.includes(table)) return { data: null, error: { message: "timeout" } };
      const hit = rows.filter((r) => tests.every((t) => t(r)));
      if (patch) hit.forEach((r) => Object.assign(r, patch));
      return { data: hit.map((r) => ({ ...r })), error: null };
    };
    const q = {
      select: () => q,
      eq: (k: string, v: unknown) => (tests.push((r) => r[k] === v), q),
      is: (k: string, v: unknown) => (tests.push((r) => (r[k] ?? null) === v), q),
      in: (k: string, v: unknown[]) => (tests.push((r) => v.includes(r[k])), q),
      update: (p: Row) => ((patch = p), q),
      upsert: async (input: Row | Row[], opts: { onConflict: string; ignoreDuplicates?: boolean }) => {
        for (const row of Array.isArray(input) ? input : [input]) {
          const old = rows.find((r) => opts.onConflict.split(",").every((k) => r[k] === row[k]));
          if (!old) rows.push({ ...row });
          else if (!opts.ignoreDuplicates) Object.assign(old, row);
        }
        return { error: null };
      },
      maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
      then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
    };
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const listed = (pmid: string, claimed: boolean) => ({ pmid, claimed, title: `Invented paper ${pmid}`, journal: "Invented J", date: null, year: 2024 });
const profile = (publications: ReturnType<typeof listed>[]) => ({ urlName: "ana.example", url: URL, name: "Ana Example", publications, publicationCount: publications.length, titles: [], keywords: [], freetextKeywords: [], funding: [], department: null, school: null, title: null, orcid: null, email: null, photoUrl: null, narrative: null });
const tablesOf = (publications: Row[] = []): Record<string, Row[]> => ({
  investigators: [{ id: ME, first_name: "Ana", last_name: "Example", full_name: "Ana Example", profiles_url_name: "ana.example" }],
  investigator_sources: [],
  investigator_publications: publications.map((p) => ({ investigator_id: ME, reviewed_at: null, ...p })),
  investigator_nih_grants: [],
  atlas_person_links: [{ investigator_id: ME, person_id: "x:1" }],
  atlas_papers: [{ person_id: "x:1", pmid: "200" }, { person_id: "x:2", pmid: "300" }],
});
const paper = (t: Record<string, Row[]>, pmid: string) => t.investigator_publications!.find((r) => r.pmid === pmid);

beforeEach(() => {
  fetchUcsfProfile.mockReset();
  refreshInvestigatorPubMed.mockReset().mockResolvedValue({ inserted: 0, contributing: [], attempts: [], identityMethod: null, rung: null, term: "" });
});

describe("which listed papers something vouches for", () => {
  it("takes a claimed paper, and an unclaimed one Atlas accepts for this person", async () => {
    const got = await vouchedPapers(memoryDb(tablesOf()), ME, [listed("100", true), listed("200", false), listed("300", false), listed("400", false)]);
    // 300 is accepted for someone else, 400 for nobody.
    expect(Object.fromEntries(got)).toEqual({ "100": "claimed", "200": "atlas" });
  });

  it("vouches only for claimed papers when Atlas does not have the person or cannot be read", async () => {
    const both = [listed("100", true), listed("200", false)];
    for (const failing of [["atlas_person_links"], ["atlas_papers"]]) expect(Array.from((await vouchedPapers(memoryDb(tablesOf(), failing), ME, both)).keys())).toEqual(["100"]);
    expect(Array.from((await vouchedPapers(memoryDb({ ...tablesOf(), atlas_person_links: [] }), ME, both)).keys())).toEqual(["100"]);
  });

  it("finds an accepted paper past the first hundred", async () => {
    const many = Array.from({ length: 250 }, (_, i) => listed(String(1000 + i), false));
    const t = { ...tablesOf(), atlas_papers: [{ person_id: "x:1", pmid: "1249" }] };
    expect(Array.from((await vouchedPapers(memoryDb(t), ME, many)).keys())).toEqual(["1249"]);
  });

  it("stores a waiting paper as name-only, so the PubMed step may still verify it", () => {
    expect(listedIdentity(URL, undefined)).toMatchObject({ identity_method: "name_only", identity_status: "unverified", match_confidence: "medium" });
    expect(listedIdentity(URL, "claimed")).toMatchObject({ identity_method: "profiles", identity_status: "verified", match_confidence: "high" });
    // The PubMed step keeps `profiles` rows as they are, and does not keep `name_only` ones.
    const kept = /if \(reviewed \|\|.*\) \{/.exec(readFileSync("src/lib/community/pubmed-ingest.ts", "utf8"))?.[0] ?? "";
    expect(kept).toContain('"profiles"');
    expect(kept).not.toContain("name_only");
  });

  it("counts nothing as claimed in what an earlier refresh kept", () => {
    expect(listedFromMeta({ pmids: ["1", "2"] })).toEqual([{ pmid: "1", claimed: false }, { pmid: "2", claimed: false }]);
    expect(listedFromMeta({ pmids: ["1", "2"], claimed_pmids: ["2"] })).toEqual([{ pmid: "1", claimed: false }, { pmid: "2", claimed: true }]);
    expect(listedFromMeta(null)).toEqual([]);
  });
});

describe("a Profiles refresh", () => {
  it("verifies new papers only when claimed or accepted by Atlas, and leaves the rest waiting", async () => {
    const t = tablesOf();
    fetchUcsfProfile.mockResolvedValue(profile([listed("100", true), listed("200", false), listed("300", false)]));
    expect((await refreshProfilesSource(memoryDb(t), ME)).ok).toBe(true);
    expect([paper(t, "100"), paper(t, "200"), paper(t, "300")].map((p) => p!.identity_status)).toEqual(["verified", "verified", "unverified"]);
    expect(t.investigator_sources![0]!.meta).toMatchObject({ pmids: ["100", "200", "300"], claimed_pmids: ["100"] });
  });

  it("keeps Prospera's own copy of the person's photo, which is recorded on the same record", async () => {
    const t = tablesOf();
    const copy = { photo_path: `${ME}/profiles-0123456789abcdef.jpg`, photo_copied_from: "https://researcherprofiles.org/p?NodeID=1", photo_copied_at: "2026-12-31T00:00:00.000Z" };
    t.investigator_sources = [{ investigator_id: ME, source: "profiles", meta: { name: "Before", photo_url: "https://researcherprofiles.org/p?NodeID=1", ...copy } }];
    fetchUcsfProfile.mockResolvedValue(profile([listed("100", true)]));
    expect((await refreshProfilesSource(memoryDb(t), ME)).ok).toBe(true);
    const meta = t.investigator_sources.find((r) => r.source === "profiles")!.meta as Record<string, unknown>;
    expect(meta).toMatchObject(copy);
    expect(meta.name).not.toBe("Before");
  });

  it("leaves papers already verified, and papers someone rejected, exactly as they are", async () => {
    const t = tablesOf([
      { pmid: "300", identity_status: "verified", identity_method: "profiles" },
      { pmid: "100", identity_status: "rejected", identity_method: "profiles", reviewed_at: "2026-12-29" },
      { pmid: "200", identity_status: "unverified", identity_method: "name_only", reviewed_at: "2026-12-29" },
    ]);
    const before = structuredClone(t.investigator_publications);
    fetchUcsfProfile.mockResolvedValue(profile([listed("100", true), listed("200", false), listed("300", false)]));
    await refreshProfilesSource(memoryDb(t), ME);
    expect(t.investigator_publications).toEqual(before);
  });

  it("does not verify a name-only paper just because it is listed, before or after the PubMed step", async () => {
    const waiting = ["100", "200", "300"].map((pmid) => ({ pmid, identity_status: "unverified", identity_method: "name_only" }));
    const t = tablesOf(waiting);
    fetchUcsfProfile.mockResolvedValue(profile([listed("100", true), listed("200", false), listed("300", false), listed("500", false), listed("600", true)]));
    // The PubMed step brings in two more name-only papers, listed on the page too.
    refreshInvestigatorPubMed.mockImplementation(async () => {
      for (const pmid of ["500", "600"]) Object.assign(paper(t, pmid)!, { identity_status: "unverified", identity_method: "name_only" });
      return { inserted: 0, contributing: [], attempts: [], identityMethod: null, rung: null, term: "" };
    });
    await refreshInvestigatorSources(memoryDb(t), ME, ["profiles", "pubmed"]);
    expect(Object.fromEntries(t.investigator_publications!.map((p) => [p.pmid, p.identity_status]))).toEqual({ "100": "verified", "200": "verified", "300": "unverified", "500": "unverified", "600": "verified" });
  });

  it("still lets the person's ORCID record verify a waiting paper", async () => {
    const t = tablesOf([{ pmid: "300", identity_status: "unverified", identity_method: "name_only" }]);
    t.investigator_sources = [{ investigator_id: ME, source: "orcid", meta: { pmids: ["300"] } }];
    await refreshInvestigatorSources(memoryDb(t), ME, ["pubmed"]);
    expect(paper(t, "300")).toMatchObject({ identity_status: "verified", identity_method: "orcid" });
  });
});
