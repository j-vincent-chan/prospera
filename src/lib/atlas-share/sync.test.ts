import type { SupabaseClient } from "@supabase/supabase-js";
import type { NewPerson } from "@/lib/atlas-share/new-people";
import { describe, expect, it } from "vitest";
import { ANA, BO, CY, SHA_PAGE, SHA_PAGE_2, SHA_RESULTS, SHA_RESULTS_2, fakeClient, rawShare, type FakeClient, type RawShare } from "@/lib/atlas-share/__fixtures__/share";
import { ATLAS_COPY_COLUMNS_MINOR, ATLAS_VIEW_NAMES, AtlasShareError, type AtlasVersion, type AtlasViewName } from "@/lib/atlas-share/contract";
import { AtlasCopyError, type AtlasCopyStore, type CopyState, type Counts } from "@/lib/atlas-share/copy-store";
import type { ExistingLink, ProposedLink, ProsperaPerson } from "@/lib/atlas-share/link";
import { ATLAS_SHARE_URL_ENV } from "@/lib/atlas-share/reader";
import { ATLAS_SYNC_JOB_TYPE, atlasSyncSummary, changedFrom, largeDrop, runAtlasShareSyncJob, syncAtlasShare } from "@/lib/atlas-share/sync";

type Row = Record<string, unknown>;

/**
 * Prospera's side, in memory. `publish` does what the database function
 * does: refuses a batch that is not whole, then swaps every table at once.
 */
type Staged = { view: AtlasViewName; seq: number; row: Row };
type Memory = { calls: string[]; tables: Record<AtlasViewName, Row[]>; staged: Map<string, Staged[]>; links: ExistingLink[]; version: AtlasVersion | null; state: CopyState | null; prospera: ProsperaPerson[]; created: NewPerson[]; store: AtlasCopyStore };

function memoryStore(opts: { prospera?: ProsperaPerson[]; notSetUp?: boolean; failStageOn?: AtlasViewName; failCreate?: string } = {}): Memory {
  const calls: string[] = [];
  const tables = Object.fromEntries(ATLAS_VIEW_NAMES.map((v) => [v, [] as Row[]])) as Record<AtlasViewName, Row[]>;
  const staged = new Map<string, Staged[]>();
  const links: ExistingLink[] = [];
  const mem: Memory = {
    calls,
    tables,
    staged,
    links,
    version: null,
    state: null,
    prospera: [...(opts.prospera ?? [])],
    created: [],
    store: {
      async readState() {
        calls.push("readState");
        if (opts.notSetUp) throw new AtlasCopyError("Prospera's copy of Atlas is not set up in this database yet.", true);
        return mem.state;
      },
      async markChecked(at) {
        calls.push("markChecked");
        if (mem.state) mem.state = { ...mem.state, checked_at: at };
      },
      async clearStale() {
        calls.push("clearStale");
      },
      async stage(batchId, view, firstSeq, rows) {
        calls.push(`stage:${view}`);
        if (opts.failStageOn === view) throw new AtlasCopyError(`staging ${view}: canceling statement due to statement timeout`);
        const list = staged.get(batchId) ?? [];
        rows.forEach((row, i) => list.push({ view, seq: firstSeq + i, row: row as Row }));
        staged.set(batchId, list);
      },
      async publish(batchId, version, counts: Counts) {
        calls.push("publish");
        const list = staged.get(batchId) ?? [];
        for (const view of ATLAS_VIEW_NAMES) {
          const have = list.filter((s) => s.view === view).length;
          if (have !== counts[view]) throw new AtlasCopyError(`replacing the copy: view ${view} has ${have} staged rows, expected ${counts[view]}`);
        }
        for (const view of ATLAS_VIEW_NAMES) tables[view] = list.filter((s) => s.view === view).sort((a, b) => a.seq - b.seq).map((s) => s.row);
        mem.version = version;
        mem.state = { results_sha256: version.results_sha256, page_sha256: version.page_sha256, contract_version: version.contract_version, generation: version.generation, row_counts: counts, columns_minor: ATLAS_COPY_COLUMNS_MINOR, synced_at: "now", checked_at: "now" };
        staged.delete(batchId);
      },
      async discard(batchId) {
        calls.push("discard");
        staged.delete(batchId);
      },
      async readAtlasPeople() {
        calls.push("readAtlasPeople");
        return tables.investigators.map((r) => ({ person_id: String(r.person_id), name: r.name as string | null, orcid: r.orcid as string | null, profile_url: r.profile_url as string | null }));
      },
      async readProsperaPeople() {
        return [...mem.prospera];
      },
      async readLinks() {
        return [...links];
      },
      async insertLinks(proposed: readonly ProposedLink[]) {
        calls.push(`insertLinks:${proposed.length}`);
        for (const p of proposed) if (!links.some((l) => l.person_id === p.person_id)) links.push({ person_id: p.person_id, investigator_id: p.investigator_id, method: p.method });
      },
      async readNewPeopleContext(personIds) {
        calls.push(`readNewPeopleContext:${personIds.length}`);
        const details = new Map(
          personIds.map((id) => {
            const profile = tables.profiles.find((r) => r.person_id === id);
            const communities = tables.community_members.filter((r) => r.person_id === id && !r.left_community).map((r) => String(r.community));
            return [id, { degrees: (profile?.degrees as string | null) ?? null, title: (profile?.title as string | null) ?? null, department: (profile?.department as string | null) ?? null, communities }];
          }),
        );
        return { details, communities: [{ id: "c-dc", slug: "diabetes_center" }, { id: "c-ix", slug: "immunox" }] };
      },
      async createPerson(person) {
        calls.push(`createPerson:${person.name}`);
        if (opts.failCreate === person.name) throw new AtlasCopyError(`adding ${person.name}: duplicate key value violates unique constraint "investigators_orcid_unique"`);
        const id = `new-${person.person_id}`;
        mem.created.push(person);
        mem.prospera.push({ id, full_name: person.investigator.full_name, orcid: person.investigator.orcid, profiles_url_name: person.investigator.profiles_url_name });
        links.push({ person_id: person.person_id, investigator_id: id, method: "created" });
        return id;
      },
    },
  };
  return mem;
}

const PROSPERA: ProsperaPerson[] = [
  { id: "inv-ana", full_name: "Ana Ruiz", orcid: "0000-0001-0000-0001", profiles_url_name: null },
  { id: "inv-bo", full_name: "Robert Chen", orcid: null, profiles_url_name: "bo.chen" },
  { id: "inv-other", full_name: "Someone Else", orcid: null, profiles_url_name: null },
];

/** One sync against an invented share. Returns the connection too, to see what was asked of Atlas. */
async function sync(mem: Memory, share: RawShare, opts: Parameters<typeof syncAtlasShare>[1] = {}) {
  const client: FakeClient = fakeClient(share);
  const report = await syncAtlasShare(mem.store, { connect: async () => client, batchId: "batch-1", ...opts });
  return { report, client };
}

const writes = (calls: string[]) => calls.filter((c) => c !== "readState" && c !== "readAtlasPeople" && !c.startsWith("readNewPeopleContext"));

describe("pure rules", () => {
  it("says which of the two fingerprints moved", () => {
    const version = { results_sha256: SHA_RESULTS, page_sha256: SHA_PAGE };
    expect(changedFrom(null, version)).toEqual({ results: true, page: true });
    expect(changedFrom({ results_sha256: SHA_RESULTS, page_sha256: SHA_PAGE }, version)).toEqual({ results: false, page: false });
    expect(changedFrom({ results_sha256: SHA_RESULTS_2, page_sha256: SHA_PAGE }, version)).toEqual({ results: true, page: false });
    expect(changedFrom({ results_sha256: SHA_RESULTS, page_sha256: null }, version)).toEqual({ results: false, page: true });
    expect(changedFrom({ results_sha256: SHA_RESULTS, page_sha256: null }, { results_sha256: SHA_RESULTS, page_sha256: null })).toEqual({ results: false, page: false });
  });

  it("holds a sharp drop, and lets ordinary change and a first copy through", () => {
    const counts = (investigators: number, papers: number, profiles = investigators) => ({ ...Object.fromEntries(ATLAS_VIEW_NAMES.map((v) => [v, 0])), investigators, papers, profiles }) as Counts;
    expect(largeDrop(null, counts(88, 8128))).toBeNull();
    expect(largeDrop({ investigators: 88, papers: 8128, profiles: 88 }, counts(88, 8000))).toBeNull();
    expect(largeDrop({ investigators: 88, papers: 8128, profiles: 88 }, counts(90, 9000))).toBeNull();
    expect(largeDrop({ investigators: 88, papers: 8128, profiles: 88 }, counts(88, 4000))).toMatch(/4,000 papers where the copy holds 8,128/);
    expect(largeDrop({ investigators: 88, papers: 8128, profiles: 88 }, counts(40, 8128, 88))).toMatch(/40 investigators/);
    expect(largeDrop({ investigators: 88, papers: 8128, profiles: 88 }, counts(88, 8128, 0))).toMatch(/0 profiles/);
    // A copy this small can lose a person without it being a sign of trouble.
    expect(largeDrop({ investigators: 3, papers: 6, profiles: 3 }, counts(2, 3, 2))).toBeNull();
  });
});

describe("the daily sync", () => {
  it("copies everything the first time, in one publish, and links people", async () => {
    const mem = memoryStore({ prospera: PROSPERA });
    const { report, client } = await sync(mem, rawShare());

    expect(report.state).toBe("copied");
    expect(report.changed).toEqual({ results: true, page: true });
    expect(report.after).toMatchObject({ investigators: 3, papers: 6, paper_themes: 6, connections: 2 });
    expect(mem.calls.filter((c) => c === "publish")).toHaveLength(1);
    // Everything is staged before the one publish, and nothing is staged after it.
    expect(mem.calls.indexOf("publish")).toBeGreaterThan(mem.calls.lastIndexOf("stage:trials"));
    expect(mem.staged.size).toBe(0);

    expect(mem.state).toMatchObject({ results_sha256: SHA_RESULTS, page_sha256: SHA_PAGE, contract_version: "1.2", generation: 93, columns_minor: ATLAS_COPY_COLUMNS_MINOR });
    expect(mem.tables.papers).toHaveLength(6);
    expect(mem.tables.grants[0]).toMatchObject({ award_key: "R01DK900001", reporter_appl_id: 11642564, project_end: "2027-06-30" });
    expect(mem.version?.stored_at).toBe("2026-12-23T05:16:31.843Z");

    // One connection, closed.
    expect(client.ended).toBe(1);
    expect(client.statements.filter((s) => s.startsWith("begin"))).toEqual(["begin isolation level repeatable read read only"]);

    // Cy matched nobody in Prospera, so a record was made for them and counted as linked.
    expect(report.links).toMatchObject({ stored: 2, summary: "3 linked · 1 new record made" });
    expect(mem.links).toEqual([
      { person_id: ANA, investigator_id: "inv-ana", method: "orcid" },
      { person_id: BO, investigator_id: "inv-bo", method: "profile_url" },
      { person_id: CY, investigator_id: `new-${CY}`, method: "created" },
    ]);
  });

  it("makes a bare Prospera record for an Atlas person nobody matched, from the copy alone", async () => {
    const mem = memoryStore({ prospera: PROSPERA });
    const { report } = await sync(mem, rawShare());
    expect(mem.created).toHaveLength(1);
    const made = mem.created[0]!;
    expect(made.investigator).toMatchObject({ full_name: "Cy Okafor", first_name: "Cy", last_name: "Okafor", home_department: "Surgery", rank: "Assistant Professor", raw_profile_json: { source: "atlas", atlas_person_id: CY } });
    // Cy has left the one community Atlas lists them in, so the record joins none.
    expect(made.investigator.research_community_id).toBeNull();
    const links = report.links as Extract<typeof report.links, { newPeople: unknown }>;
    expect(links.newPeople.created).toEqual([{ person_id: CY, name: "Cy Okafor", investigator_id: `new-${CY}` }]);
    expect(links.report.unmatched).toEqual([]);

    // The next run finds them linked and makes nobody.
    mem.calls.length = 0;
    const again = await sync(mem, rawShare());
    expect(again.report.links).toMatchObject({ summary: "3 linked" });
    expect(mem.calls.some((c) => c.startsWith("createPerson"))).toBe(false);
  });

  it("holds a namesake for a person instead of making a second record", async () => {
    const mem = memoryStore({ prospera: [...PROSPERA, { id: "inv-okafor", full_name: "Chidi Y Okafor", orcid: null, profiles_url_name: null }] });
    const { report } = await sync(mem, rawShare());
    expect(mem.created).toEqual([]);
    expect(report.links).toMatchObject({ summary: "2 linked (2 new) · 1 unmatched · 1 held for a person" });
  });

  it("goes on when one record cannot be made, and says which", async () => {
    const mem = memoryStore({ prospera: PROSPERA, failCreate: "Cy Okafor" });
    const { report } = await sync(mem, rawShare());
    expect(report.state).toBe("copied");
    const links = report.links as Extract<typeof report.links, { newPeople: unknown }>;
    expect(links.newPeople.failed).toEqual([{ person_id: CY, name: "Cy Okafor", error: expect.stringContaining("duplicate key") }]);
    expect(links.summary).toBe("2 linked (2 new) · 1 unmatched · 1 could not be made");
  });

  it("does nothing when both fingerprints are unchanged: reads only the version row and writes no data", async () => {
    const mem = memoryStore({ prospera: PROSPERA });
    await sync(mem, rawShare());
    const before = JSON.stringify(mem.tables);
    mem.calls.length = 0;

    const { report, client } = await sync(mem, rawShare());
    expect(report.state).toBe("unchanged");
    expect(report.after).toBeNull();
    expect(client.statements).toEqual(['select "contract_version" from atlas_share."version"', 'select "contract_version", "results_sha256", "generation", "results_created_at", "stored_at", "investigator_count", "page_sha256", "page_built_at", "page_results_date", "page_stored_at" from atlas_share."version"']);
    expect(client.ended).toBe(1);
    expect(writes(mem.calls)).toEqual(["markChecked", "insertLinks:0"]);
    expect(JSON.stringify(mem.tables)).toBe(before);
  });

  it("copies again when only the results changed, and removes a paper that has gone", async () => {
    const mem = memoryStore();
    await sync(mem, rawShare());
    expect(mem.tables.papers.map((p) => p.pmid)).toContain("1002");

    // Atlas rejected paper 1002: it left papers and every page view at once.
    const next = rawShare();
    next.version.results_sha256 = SHA_RESULTS_2;
    next.views.papers = next.views.papers.filter((p) => p.pmid !== "1002");
    next.views.paper_themes = next.views.paper_themes.filter((p) => p.pmid !== "1002");
    next.views.paper_subjects = next.views.paper_subjects.filter((p) => p.pmid !== "1002");
    const { report } = await sync(mem, next);

    expect(report.state).toBe("copied");
    expect(report.changed).toEqual({ results: true, page: false });
    expect(report.before).toMatchObject({ papers: 6 });
    expect(report.after).toMatchObject({ papers: 5 });
    expect(mem.tables.papers.map((p) => p.pmid)).not.toContain("1002");
    expect(mem.tables.paper_themes.map((p) => p.pmid)).not.toContain("1002");
    expect(mem.state?.results_sha256).toBe(SHA_RESULTS_2);
  });

  it("copies again when only the page data changed", async () => {
    const mem = memoryStore();
    await sync(mem, rawShare());
    const next = rawShare();
    next.version.page_sha256 = SHA_PAGE_2;
    next.views.paper_themes.push({ person_id: ANA, case_id: "DC-901", community: "dc", is_primary: true, pmid: "1003", theme_index: 0, theme_subjects: [] });
    const { report } = await sync(mem, next);
    expect(report.changed).toEqual({ results: false, page: true });
    expect(mem.tables.paper_themes).toHaveLength(7);
    expect(mem.state?.page_sha256).toBe(SHA_PAGE_2);
  });

  it("keeps a paper that has no theme yet: it is in the copy's papers and in no row of its paper_themes", async () => {
    const mem = memoryStore();
    await sync(mem, rawShare());
    expect(mem.tables.papers.some((p) => p.person_id === ANA && p.pmid === "1003")).toBe(true);
    expect(mem.tables.paper_themes.some((p) => p.pmid === "1003")).toBe(false);
  });

  it("removes a person who has left Atlas, with everything about them", async () => {
    const mem = memoryStore();
    await sync(mem, rawShare());
    const next = rawShare();
    next.version.results_sha256 = SHA_RESULTS_2;
    next.version.investigator_count = 2;
    for (const view of ATLAS_VIEW_NAMES) {
      next.views[view] = next.views[view].filter((r) => ![r.person_id, r.person_id_a, r.person_id_b, r.other_person_id].includes(CY));
    }
    await sync(mem, next);
    expect(mem.tables.investigators.map((i) => i.person_id)).toEqual([ANA, BO]);
    expect(JSON.stringify(mem.tables)).not.toContain(CY);
  });

  it("replaces a copy written before a column the reader now copies, though the fingerprints are the same", async () => {
    const mem = memoryStore();
    await sync(mem, rawShare());
    mem.state = { ...mem.state!, columns_minor: ATLAS_COPY_COLUMNS_MINOR - 1 };
    mem.tables.profiles = mem.tables.profiles.map((p) => ({ ...p, profile_statement: [], profile_interests: [] }));
    mem.calls.length = 0;

    const { report } = await sync(mem, rawShare());
    expect(report.state).toBe("copied");
    expect(report.changed).toEqual({ results: false, page: false });
    expect(report.columnsAdded).toBe(true);
    expect(atlasSyncSummary(report)).toContain("the copy gains columns Atlas added");
    expect(mem.tables.profiles.find((p) => p.person_id === ANA)).toMatchObject({ profile_interests: ["Invented islets", "Invented tools"], profile_statement_is_excerpt: true });
    expect(mem.state!.columns_minor).toBe(ATLAS_COPY_COLUMNS_MINOR);

    // And the run after that has nothing to do.
    const again = await sync(mem, rawShare());
    expect(again.report.state).toBe("unchanged");
    expect(again.report.columnsAdded).toBe(false);
  });

  it("copies when forced, even with the same fingerprints", async () => {
    const mem = memoryStore();
    await sync(mem, rawShare());
    mem.calls.length = 0;
    const { report } = await sync(mem, rawShare(), { force: true });
    expect(report.state).toBe("copied");
    expect(report.changed).toEqual({ results: false, page: false });
    expect(mem.calls).toContain("publish");
  });

  it("leaves the old copy in place when Atlas cannot be reached", async () => {
    const mem = memoryStore();
    await sync(mem, rawShare());
    const before = JSON.stringify([mem.tables, mem.state]);
    mem.calls.length = 0;

    const failure = syncAtlasShare(mem.store, {
      connect: async () => {
        throw new Error("connect ETIMEDOUT");
      },
    });
    await expect(failure).rejects.toBeInstanceOf(AtlasShareError);
    await expect(failure).rejects.toThrow(/Atlas could not be reached: connect ETIMEDOUT/);
    expect(writes(mem.calls)).toEqual([]);
    expect(JSON.stringify([mem.tables, mem.state])).toBe(before);
  });

  it("leaves the old copy in place when Atlas serves another major version", async () => {
    const mem = memoryStore();
    await sync(mem, rawShare());
    const before = JSON.stringify([mem.tables, mem.state]);
    mem.calls.length = 0;
    const next = rawShare();
    next.version.contract_version = "2.0";
    next.version.results_sha256 = SHA_RESULTS_2;
    await expect(sync(mem, next)).rejects.toThrow(/contract version 2\.0/);
    expect(writes(mem.calls)).toEqual([]);
    expect(JSON.stringify([mem.tables, mem.state])).toBe(before);
  });

  it("leaves the old copy in place when what Atlas sent breaks the contract", async () => {
    const mem = memoryStore();
    await sync(mem, rawShare());
    const before = JSON.stringify([mem.tables, mem.state]);
    mem.calls.length = 0;
    const next = rawShare();
    next.version.results_sha256 = SHA_RESULTS_2;
    next.views.papers[0] = { ...next.views.papers[0]!, author_role: null };
    await expect(sync(mem, next)).rejects.toThrow(/view "papers".*author_role/);
    expect(writes(mem.calls)).toEqual([]);
    expect(JSON.stringify([mem.tables, mem.state])).toBe(before);
  });

  it("leaves the old copy in place when writing fails half way, and clears what it staged", async () => {
    const mem = memoryStore({ failStageOn: "connections" });
    // A copy from an earlier day.
    mem.state = { results_sha256: SHA_RESULTS_2, page_sha256: SHA_PAGE_2, contract_version: "1.2", generation: 92, columns_minor: ATLAS_COPY_COLUMNS_MINOR, row_counts: { investigators: 3, papers: 1 }, synced_at: "then", checked_at: "then" };
    mem.tables.papers = [{ person_id: ANA, pmid: "old" }];
    await expect(sync(mem, rawShare())).rejects.toThrow(/staging connections/);
    expect(mem.calls).not.toContain("publish");
    expect(mem.calls.at(-1)).toBe("discard");
    expect(mem.staged.size).toBe(0);
    expect(mem.tables.papers).toEqual([{ person_id: ANA, pmid: "old" }]);
    expect(mem.state.results_sha256).toBe(SHA_RESULTS_2);
  });

  it("holds a sharp drop and applies it only when told to", async () => {
    const mem = memoryStore();
    mem.state = { results_sha256: SHA_RESULTS_2, page_sha256: SHA_PAGE_2, contract_version: "1.2", generation: 92, columns_minor: ATLAS_COPY_COLUMNS_MINOR, row_counts: { investigators: 88, papers: 8128, profiles: 88 }, synced_at: "then", checked_at: "then" };
    const { report } = await sync(mem, rawShare());
    expect(report.state).toBe("held");
    expect(report.reason).toMatch(/3 investigators where the copy holds 88/);
    expect(writes(mem.calls)).toEqual([]);

    const allowed = await sync(mem, rawShare(), { allowLargeChange: true });
    expect(allowed.report.state).toBe("copied");
    expect(mem.state?.results_sha256).toBe(SHA_RESULTS);
  });

  it("writes nothing on a dry run, and still says what would change and who would be linked", async () => {
    const mem = memoryStore({ prospera: PROSPERA });
    const { report } = await sync(mem, rawShare(), { dryRun: true });
    expect(report.state).toBe("would_copy");
    expect(report.dryRun).toBe(true);
    expect(report.after).toMatchObject({ investigators: 3, papers: 6 });
    expect(writes(mem.calls)).toEqual([]);
    expect(mem.state).toBeNull();
    expect(report.links).toMatchObject({ stored: 0, summary: "2 linked (2 new) · 1 unmatched · 1 new record would be made" });
    expect(mem.links).toEqual([]);
    expect(mem.created).toEqual([]);
  });

  it("can dry-run before the migration is applied, and cannot apply", async () => {
    const mem = memoryStore({ notSetUp: true });
    const { report } = await sync(mem, rawShare(), { dryRun: true });
    expect(report).toMatchObject({ state: "would_copy", copyNotSetUp: true, before: null, links: null });
    await expect(sync(mem, rawShare())).rejects.toThrow(/not set up/);
    expect(writes(mem.calls)).toEqual([]);
  });

  it("stages a large view in pieces and publishes it whole", async () => {
    const share = rawShare();
    share.views.paper_subjects = Array.from({ length: 1234 }, (_, i) => ({ pmid: String(50_000 + i), subjects: ["Invented"] }));
    const mem = memoryStore();
    const { report } = await sync(mem, share);
    expect(mem.calls.filter((c) => c === "stage:paper_subjects")).toHaveLength(3);
    expect(report.after?.paper_subjects).toBe(1234);
    expect(mem.tables.paper_subjects).toHaveLength(1234);
    expect(mem.tables.paper_subjects[1233]).toEqual({ pmid: "51233", subjects: ["Invented"] });
  });

  it("still succeeds when linking fails: the copy is already in place", async () => {
    const mem = memoryStore();
    mem.store.readProsperaPeople = async () => {
      throw new AtlasCopyError("reading investigators: timeout");
    };
    const { report } = await sync(mem, rawShare());
    expect(report.state).toBe("copied");
    expect(report.links).toEqual({ error: "reading investigators: timeout" });
    expect(atlasSyncSummary(report)).toMatch(/linking failed: reading investigators: timeout/);
  });
});

describe("the logged job", () => {
  /** Just enough of a database client to hold the run log. */
  function logDb() {
    const rows: Array<Record<string, unknown>> = [];
    const db = {
      from(table: string) {
        if (table !== "sync_job_logs") throw new Error(`unexpected table ${table}`);
        return {
          insert(row: Record<string, unknown>) {
            const stored = { id: `log-${rows.length + 1}`, ...row };
            rows.push(stored);
            return { select: () => ({ single: async () => ({ data: { id: stored.id }, error: null }) }) };
          },
          update(patch: Record<string, unknown>) {
            return {
              eq: async (_column: string, id: string) => {
                Object.assign(rows.find((r) => r.id === id)!, patch);
                return { error: null };
              },
            };
          },
        };
      },
    };
    return { rows, db: db as unknown as SupabaseClient };
  }
  const env = { [ATLAS_SHARE_URL_ENV]: "postgresql://prospera_reader.testref:n0t-a-real-pass@pooler.invalid:5432/postgres" };

  it("logs a copy as a success, with the counts and who is left to settle", async () => {
    const { rows, db } = logDb();
    const mem = memoryStore({ prospera: PROSPERA });
    const result = await runAtlasShareSyncJob(db, { store: mem.store, connect: async () => fakeClient(rawShare()), env, source: "test" });
    expect(result.ok).toBe(true);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ job_type: ATLAS_SYNC_JOB_TYPE, status: "success" });
    expect(rows[0]!.message).toMatch(/^Copy replaced \(results changed, People page data changed\) · 3 investigators, 6 accepted papers, 1 awards, 1 trials · people: 3 linked · 1 new record made$/);
    const details = rows[0]!.details as { state: string; after: Counts; links: { unmatched: Array<{ person_id: string }>; newPeople: { created: Array<{ person_id: string }> } }; source: string };
    expect(details).toMatchObject({ state: "copied", source: "test" });
    expect(details.after.papers).toBe(6);
    expect(details.links.unmatched).toEqual([]);
    expect(details.links.newPeople.created.map((u) => u.person_id)).toEqual([CY]);
  });

  it("logs an unchanged run as a success that did nothing", async () => {
    const { rows, db } = logDb();
    const mem = memoryStore();
    await runAtlasShareSyncJob(db, { store: mem.store, connect: async () => fakeClient(rawShare()), env });
    const result = await runAtlasShareSyncJob(db, { store: mem.store, connect: async () => fakeClient(rawShare()), env });
    expect(result).toMatchObject({ ok: true, state: "unchanged" });
    expect(rows[1]).toMatchObject({ status: "success" });
    expect(rows[1]!.message).toMatch(/^Atlas shows the same results and page data as the copy\. Nothing to do/);
  });

  it("logs an unreachable Atlas as an error, without the address, and says the copy stands", async () => {
    const { rows, db } = logDb();
    const mem = memoryStore();
    const result = await runAtlasShareSyncJob(db, {
      store: mem.store,
      env,
      connect: async () => {
        throw new Error(`getaddrinfo ENOTFOUND pooler.invalid (${env[ATLAS_SHARE_URL_ENV]})`);
      },
    });
    expect(result).toMatchObject({ ok: false, kind: "unreachable" });
    expect(rows[0]).toMatchObject({ status: "error" });
    const text = JSON.stringify(rows[0]);
    expect(text).toMatch(/Atlas could not be reached/);
    expect(text).toMatch(/Prospera's copy was left as it was/);
    expect(text).not.toContain("n0t-a-real-pass");
    expect(text).not.toContain("prospera_reader.testref");
  });

  it("logs a held change as an error someone should look at", async () => {
    const { rows, db } = logDb();
    const mem = memoryStore();
    mem.state = { results_sha256: SHA_RESULTS_2, page_sha256: SHA_PAGE_2, contract_version: "1.2", generation: 92, columns_minor: ATLAS_COPY_COLUMNS_MINOR, row_counts: { investigators: 88, papers: 8128, profiles: 88 }, synced_at: "then", checked_at: "then" };
    const result = await runAtlasShareSyncJob(db, { store: mem.store, connect: async () => fakeClient(rawShare()), env });
    expect(result).toMatchObject({ ok: true, state: "held" });
    expect(rows[0]).toMatchObject({ status: "error" });
    expect(rows[0]!.message).toMatch(/Change found and NOT applied/);
  });

  it("writes no log row for a dry run, and none when the setting is missing", async () => {
    const { rows, db } = logDb();
    const mem = memoryStore();
    const dry = await runAtlasShareSyncJob(db, { store: mem.store, connect: async () => fakeClient(rawShare()), env, dryRun: true });
    expect(dry).toMatchObject({ ok: true, state: "would_copy" });
    const unset = await runAtlasShareSyncJob(db, { store: mem.store, env: {} });
    expect(unset).toEqual({ ok: false, error: "ATLAS_SHARE_DATABASE_URL is not configured", kind: "config" });
    expect(rows).toEqual([]);
  });
});
