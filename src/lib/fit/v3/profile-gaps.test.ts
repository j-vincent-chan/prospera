import { afterEach, expect, it, vi } from "vitest";
import { fakeDb, type Row } from "../__fixtures__/fake-db";
import { afterInvestigatorAdd, afterPeopleSync, checkFitProfiles } from "./profile-gaps";
import { candidates, inventory } from "./candidates";
import { syncAtlasInvestigatorEmbedding } from "@/lib/outreach/embeddings";
import { searchHash } from "@/lib/atlas-share/grading-row";
import { loadPublicRecords } from "../v2/load";
import { awardRecords, screeningRequest } from "./eligibility";

const uuid = (i: number) => "00000000-0000-4000-8000-" + String(i).padStart(12, "0");
const date = "2026-12-26T07:01:02.123456+00:00";
const version = { generation: 17, contract_version: "1.2", columns_minor: 2, synced_at: date,
  results_sha256: "b".repeat(64), page_sha256: "c".repeat(64) };
const sync = { state: "unchanged", dryRun: false, links: { stored: 0 } };
const paper = (i: number, pmid = "1234") => ({
  person_id: "p" + i, generation: 17, year: 2025, title: "Cell biology " + i,
  author_role: "last", pmid, retracted: false, is_correction_notice: false,
});

function fixture(n = 1) {
  const ids = Array.from({ length: n }, (_, i) => i + 1);
  const db = fakeDb({
    fit_evidence_source: [{ source: "atlas" }], atlas_sync_state: [{ ...version }],
    investigators: ids.map((i) => ({ id: uuid(i), investigator_id: uuid(i), archived_at: null })),
    atlas_person_links: ids.map((i) => ({ investigator_id: uuid(i), person_id: "p" + i, linked_at: date })),
    atlas_people_summary: ids.map((i) => ({ investigator_id: uuid(i), person_id: "p" + i, accepted_papers: 1, award_families: 0, trials: 0 })),
    atlas_profiles: ids.map((i) => ({ person_id: "p" + i, research_brief: null, profile_statement: [],
      profile_interests: [], title: "Professor", department: null })),
    atlas_papers: ids.map((i) => paper(i)), atlas_grants: [], atlas_trials: [], atlas_themes: [],
    fit_atlas_records: [], fit_v3_jobs: [], investigator_embeddings: [], opportunity_embeddings: [],
    fit_v3_inventory: [{ id: uuid(900), availability: "open", copy_number: 1, has_sections: true, browser_only: false }],
    funding_opportunities: [{ id: uuid(900), opportunity_number: "TEST", title: "Research",
      guide_sections: [{ heading: "Aim", text: "Support cell biology research. ".repeat(4) }] }],
    opportunity_exemplars: [], fit_v3_ranked: [],
  });
  const rpc = vi.fn(async (name: string, args: { p_profiles: Row[]; p_source: typeof version }) => {
    if (name !== "fit_v3_add_missing_profiles") throw Error("Unexpected writer");
    const rows = args.p_profiles.map((r) => ({ ...r, embedding_deferred: true }));
    db.tables.fit_atlas_records!.push(...rows);
    return { data: rows.length, error: null };
  });
  Object.assign(db, { rpc });
  return { db, t: (name: string) => db.tables[name]!, rpc };
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("previews without writing, fills just the requested identities once, and preserves dated evidence", async () => {
  const { db, t, rpc } = fixture(3);
  const old = { investigator_id: uuid(1), person_id: "p1", records: { P1: "Earlier evidence" } };
  t("fit_atlas_records").push(structuredClone(old));
  expect(await checkFitProfiles(db)).toMatchObject({ existing: 1, ready: 2, inserted: 0 });
  expect(rpc).not.toHaveBeenCalled();
  await afterInvestigatorAdd(db, []);
  expect(rpc).not.toHaveBeenCalled();
  expect(await afterInvestigatorAdd(db, [uuid(2), uuid(2), uuid(1)])).toMatchObject({ existing: 1, inserted: 1 });
  const row = t("fit_atlas_records")[1];
  expect(row).toMatchObject({ investigator_id: uuid(2), person_id: "p2", atlas_generation: 17,
    linked_at: date, records: { P1: "2025 | Cell biology 2 | last | PMID 1234" }, awards: {}, limited: false });
  expect(row.search_hash).toBe(searchHash(String(row.search_text)));
  expect(rpc.mock.calls[0][1].p_source).toEqual(version);
  t("atlas_papers")[1].title = "Evidence changed after the profile was saved";
  const before = structuredClone(row);
  expect(await afterInvestigatorAdd(db, [uuid(2)])).toMatchObject({ existing: 1, inserted: 0 });
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(t("fit_atlas_records")).toEqual([old, before]);
  expect(db.log.writes).toEqual([]);
  expect(db.log.reads.some((s) => /ledger|embedding|funding/.test(s))).toBe(false);
});

it("defers unfinished work, checks existing decision keys and still fills the other people", async () => {
  const { db, t, rpc } = fixture(3);
  const job = { active: true, initial: false, opportunity_id: uuid(99), token: "original", screen: "screen", screen_day: null,
    grade: "Strong", second: "Moderate", challenge_grade: null };
  t("fit_v3_jobs").push({ ...job, investigator_id: uuid(1) }, { ...job, investigator_id: uuid(2), grade: null },
    { ...job, investigator_id: uuid(3), challenge_grade: "Strong" });
  expect(await checkFitProfiles(db)).toMatchObject({ pending: 2, ready: 1, inserted: 0 });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(await afterPeopleSync(db, sync)).toMatchObject({ pending: 2, inserted: 1 });
  expect(rpc.mock.calls[0][1].p_profiles[0]).toMatchObject({
    investigator_id: uuid(3), active_keys: [uuid(99) + "/original/screen"],
  });
  t("fit_v3_jobs")[0].challenge_grade = "Moderate";
  expect(await afterPeopleSync(db, sync)).toMatchObject({ pending: 1, existing: 1, inserted: 1 });
});

it("retries a late identity and late research even if the source generation did not advance", async () => {
  const { db, t } = fixture();
  const link = t("atlas_person_links").pop()!;
  expect(await afterInvestigatorAdd(db, [uuid(1)])).toMatchObject({ unlinked: 1, inserted: 0 });
  t("atlas_person_links").push(link);
  t("atlas_people_summary")[0].accepted_papers = 0;
  t("atlas_papers")[0].retracted = true;
  expect(await afterPeopleSync(db, sync)).toMatchObject({ empty: 1, inserted: 0 });
  t("atlas_papers").push(paper(1, "555"), { ...paper(1, "333"), is_correction_notice: true });
  t("atlas_people_summary")[0].accepted_papers = 1;
  expect(await afterPeopleSync(db, sync)).toMatchObject({ inserted: 1 });
  expect((await loadPublicRecords(db, uuid(1))).records).toEqual({ P1: "2025 | Cell biology 1 | last | PMID 555" });
  expect(await afterPeopleSync(db, sync)).toMatchObject({ existing: 1, inserted: 0 });
});

it("does nothing on a preview, failed linking, a held source or the other evidence setting", async () => {
  const { db, rpc, t } = fixture();
  for (const report of [{ ...sync, dryRun: true }, { ...sync, links: null }, { ...sync, state: "held" },
    { ...sync, links: { error: "failed" } }]) expect(await afterPeopleSync(db, report)).toEqual({ state: "skipped" });
  expect(db.log.reads).toEqual([]);
  t("fit_evidence_source")[0].source = "prospera";
  expect(await afterPeopleSync(db, sync)).toMatchObject({ state: "disabled" });
  expect(rpc).not.toHaveBeenCalled();
});

it("protects the person and investigator sides of a frozen link, including archived people", async () => {
  const { db, t, rpc } = fixture(4);
  t("investigators")[0].archived_at = date;
  t("fit_atlas_records").push({ investigator_id: uuid(1), person_id: "p2" }, { investigator_id: uuid(3), person_id: "old" });
  t("atlas_people_summary").pop();
  expect(await checkFitProfiles(db, { apply: true })).toMatchObject({ active: 3, conflicts: 3, ready: 0 });
  expect(rpc).not.toHaveBeenCalled();
});

it("does not store incomplete, duplicate or mixed-generation evidence", async () => {
  for (const damage of ["read", "counts", "version", "generation", "repeated", "profile", "links"]) {
    const { db, t, rpc } = fixture();
    if (damage === "read") db.tables.atlas_grants = null;
    if (damage === "counts") t("atlas_people_summary")[0].accepted_papers = 2;
    if (damage === "version") t("atlas_sync_state")[0].columns_minor = 1;
    if (damage === "generation") t("atlas_papers")[0].generation = 2;
    if (damage === "repeated") t("atlas_papers").push(paper(1));
    if (damage === "profile") t("atlas_profiles").pop();
    if (damage === "links") t("atlas_person_links").push({ ...t("atlas_person_links")[0] });
    await expect(checkFitProfiles(db, { apply: true })).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  }
});

it("isolates a failed Fit insert from successful linking and logs no raw message", async () => {
  const { db, rpc } = fixture();
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  rpc.mockRejectedValueOnce(Error("private source details"));
  expect(await afterPeopleSync(db, { ...sync, state: "copied" })).toEqual({ state: "retry" });
  expect(JSON.stringify(log.mock.calls)).not.toContain("private source details");
  expect(await afterPeopleSync(db, sync)).toMatchObject({ inserted: 1 });
});

it("preserves ordering, grant screening lines and the 100-paper limit across multiple pages", async () => {
  const { db, t, rpc } = fixture(51);
  t("atlas_papers").push(...Array.from({ length: 504 }, (_, j) => ({ ...paper(1, String(j + 2000)), year: 2026 })));
  t("atlas_grants").push({ person_id: "p1", title: "Grant", core_projects: ["R01AB123456"], award_key: "K", years: "2021–26",
    last_funded_year: 2026, roles: ["PI"], status: "active", project_end: "2026-10-01" });
  t("atlas_trials").push({ person_id: "p1", title: "Trial", nct: "NCT001", role: "PI", start_date: "2025-01-01" });
  Object.assign(t("atlas_people_summary")[0], { accepted_papers: 505, award_families: 1, trials: 1 });
  expect(await afterPeopleSync(db, sync)).toMatchObject({ inserted: 51 });
  expect(rpc.mock.calls.map((call) => call[1].p_profiles.length)).toEqual([50, 1]);
  const saved = await loadPublicRecords(db, uuid(1));
  expect(saved.limited).toBe(true);
  expect(saved.records.P1).toContain("PMID 2000");
  expect(saved.records.P100).toContain("PMID 2099");
  expect(Object.keys(saved.records)).toHaveLength(102);
  expect(saved.records.G1).toContain("R01AB123456");
  expect(saved.records.T1).toContain("NCT001");
  expect((await awardRecords(db, uuid(1))).A1).toContain("R01AB123456");
});

it("uses exact vectors only and makes no model request for stale or missing vectors", async () => {
  const { db, t } = fixture(3);
  const network = vi.fn(() => { throw Error("Network is prohibited"); });
  vi.stubGlobal("fetch", network);
  await afterPeopleSync(db, sync);
  t("investigator_embeddings").push(
    { investigator_id: uuid(1), content_hash: "old", embedding: [1, 0] },
    { investigator_id: uuid(2), content_hash: t("fit_atlas_records")[1].search_hash, embedding: [0, 1] },
  );
  for (const i of [1, 2, 3])
    expect(await syncAtlasInvestigatorEmbedding(db, uuid(i))).toEqual({ items: 1, embedded: 0 });
  const source = await inventory(db);
  expect(source.profiles.map((p) => p.vector)).toEqual([[], [0, 1], []]);
  expect(source.profiles.every((p) => !!p.records.P1)).toBe(true);
  expect(db.log.writes).toEqual([]);
  expect(network).not.toHaveBeenCalled();
});

it("reports changed and missing historical inputs without carrying a decision onto a new token", async () => {
  const { db, t } = fixture();
  // Establish an independently loaded candidate, then simulate its missing dated row.
  await afterPeopleSync(db, sync);
  const [first] = await candidates(await inventory(db));
  const screen_day = "2026-12-24";
  const screen = await screeningRequest(first.token, {}, screen_day);
  t("fit_atlas_records").pop();
  const saved = { active: true, initial: true, investigator_id: uuid(1), opportunity_id: uuid(900), grade: "Strong",
    second: null, challenge_grade: null, token: first.token, screen_day, screen };
  t("fit_v3_jobs").push({ ...saved });
  expect((await checkFitProfiles(db)).history).toEqual({ same: 1, changed: 0, unverified: 0 });
  t("fit_v3_jobs")[0].screen_day = "2026-12-25";
  expect((await checkFitProfiles(db)).history.changed).toBe(1);
  t("fit_v3_jobs")[0].screen_day = screen_day;
  const doc = t("funding_opportunities").pop()!;
  expect((await checkFitProfiles(db)).history.unverified).toBe(1);
  t("funding_opportunities").push(doc);
  t("atlas_papers")[0].title = "Different research";
  const result = await checkFitProfiles(db, { apply: true });
  expect(result).toMatchObject({ inserted: 1, history: { same: 0, changed: 1, unverified: 0 } });
  expect(t("fit_v3_jobs")).toEqual([saved]);
  const [now] = await candidates(await inventory(db));
  expect(now.token).not.toBe(saved.token);
  expect(db.log.writes).toEqual([]);
});

it("detects late links before automatic selection and leaves read-only inventories read-only", async () => {
  const { db, t, rpc } = fixture(2);
  await afterInvestigatorAdd(db, [uuid(1)]);
  rpc.mockClear();
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  await expect(inventory(db, "automatic")).rejects.toThrow(/profiles need reconciliation/);
  await inventory(db, "all");
  expect(log).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ ready: 1 }));
  expect(rpc).not.toHaveBeenCalled();
  expect(db.log.writes).toEqual([]);
  t("atlas_person_links").pop();
  expect((await inventory(db, "automatic")).profiles[1].records).toEqual({});
  expect(rpc).not.toHaveBeenCalled();
});
