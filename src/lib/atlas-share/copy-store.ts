/**
 * Prospera's own database, as the Atlas sync uses it. Server only.
 *
 * The sync talks to the copy through the few operations below, so its rules
 * can be tested without a database. `supabaseCopyStore` is the real one: it
 * uses the service-role client and the tables and function of migration
 * `20261231100000_atlas_share_copy.sql`.
 *
 * Nothing here reads Atlas, and nothing here is called while a page is
 * being drawn.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AtlasVersion, AtlasViewName } from "@/lib/atlas-share/contract";
import type { AtlasPerson, ExistingLink, ProposedLink, ProsperaPerson } from "@/lib/atlas-share/link";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";

export const ATLAS_COPY_MIGRATION = "20261231100000_atlas_share_copy.sql";

/** What the copy holds: the two fingerprints, and how many rows of each view. */
export type CopyState = {
  results_sha256: string;
  page_sha256: string | null;
  contract_version: string;
  generation: number;
  row_counts: Partial<Record<AtlasViewName, number>>;
  synced_at: string;
  checked_at: string;
};

export type Counts = Record<AtlasViewName, number>;

export class AtlasCopyError extends Error {
  /** True when the copy's tables are not in the database yet. */
  readonly notSetUp: boolean;
  constructor(message: string, notSetUp = false) {
    super(message);
    this.name = "AtlasCopyError";
    this.notSetUp = notSetUp;
  }
}

export type AtlasCopyStore = {
  /** The copy's fingerprints; null when nothing has been copied yet. Throws `AtlasCopyError` (notSetUp) when the tables are missing. */
  readState(): Promise<CopyState | null>;
  /** Records that Atlas was asked and showed the same fingerprints. */
  markChecked(at: string): Promise<void>;
  /** Removes staged rows a failed sync left behind. */
  clearStale(before: string): Promise<void>;
  /** Writes one piece of one view into the staging area. Pages cannot see it. */
  stage(batchId: string, view: AtlasViewName, firstSeq: number, rows: readonly unknown[]): Promise<void>;
  /** Replaces the whole copy from one staged batch, in a single step. */
  publish(batchId: string, version: AtlasVersion, counts: Counts): Promise<void>;
  /** Throws away one staged batch. */
  discard(batchId: string): Promise<void>;

  /** The Atlas people in the copy. */
  readAtlasPeople(): Promise<AtlasPerson[]>;
  /** Prospera's investigators that are not archived. */
  readProsperaPeople(): Promise<ProsperaPerson[]>;
  readLinks(): Promise<ExistingLink[]>;
  /** Stores new links. One that already exists for the Atlas person is left as it is. */
  insertLinks(links: readonly ProposedLink[]): Promise<void>;
};

const MISSING = /could not find the .*column|column .* does not exist|could not find the table|could not find the function|schema cache|relation .* does not exist/i;

function fail(what: string, message: string): never {
  if (MISSING.test(message)) {
    throw new AtlasCopyError(`Prospera's copy of Atlas is not set up in this database yet (${what}). Apply the migration ${ATLAS_COPY_MIGRATION} first.`, true);
  }
  throw new AtlasCopyError(`${what}: ${message}`);
}

export function supabaseCopyStore(db: SupabaseClient): AtlasCopyStore {
  return {
    async readState() {
      const { data, error } = await db.from("atlas_sync_state").select("results_sha256, page_sha256, contract_version, generation, row_counts, synced_at, checked_at").maybeSingle();
      if (error) fail("reading atlas_sync_state", error.message);
      if (!data) return null;
      const row = data as Omit<CopyState, "generation" | "row_counts"> & { generation: number | string; row_counts: unknown };
      return { ...row, generation: Number(row.generation), row_counts: (row.row_counts && typeof row.row_counts === "object" ? row.row_counts : {}) as CopyState["row_counts"] };
    },
    async markChecked(at) {
      const { error } = await db.from("atlas_sync_state").update({ checked_at: at }).eq("id", true);
      if (error) fail("updating atlas_sync_state", error.message);
    },
    async clearStale(before) {
      const { error } = await db.from("atlas_sync_stage").delete().lt("created_at", before);
      if (error) fail("clearing atlas_sync_stage", error.message);
    },
    async stage(batchId, view, firstSeq, rows) {
      const { error } = await db.from("atlas_sync_stage").insert(rows.map((row, i) => ({ batch_id: batchId, view, seq: firstSeq + i, row })));
      if (error) fail(`staging ${view}`, error.message);
    },
    async publish(batchId, version, counts) {
      const { error } = await db.rpc("atlas_share_publish", { p_batch: batchId, p_version: version, p_counts: counts });
      if (error) fail("replacing the copy", error.message);
    },
    async discard(batchId) {
      const { error } = await db.from("atlas_sync_stage").delete().eq("batch_id", batchId);
      if (error) fail("clearing atlas_sync_stage", error.message);
    },

    async readAtlasPeople() {
      const res = await fetchAllRows<AtlasPerson>(async (from, to) => await db.from("atlas_investigators").select("person_id, name, orcid, profile_url").order("person_id", { ascending: true }).range(from, to));
      if (res.error) fail("reading atlas_investigators", res.error);
      return res.data;
    },
    async readProsperaPeople() {
      const res = await fetchAllRows<ProsperaPerson>(async (from, to) => await db.from("investigators").select("id, full_name, orcid, profiles_url_name").is("archived_at", null).order("id", { ascending: true }).range(from, to));
      if (res.error) fail("reading investigators", res.error);
      return res.data;
    },
    async readLinks() {
      const res = await fetchAllRows<ExistingLink>(async (from, to) => await db.from("atlas_person_links").select("person_id, investigator_id, method").order("person_id", { ascending: true }).range(from, to));
      if (res.error) fail("reading atlas_person_links", res.error);
      return res.data;
    },
    async insertLinks(links) {
      if (!links.length) return;
      const rows = links.map((l) => ({ person_id: l.person_id, investigator_id: l.investigator_id, method: l.method, detail: l.detail }));
      const { error } = await db.from("atlas_person_links").upsert(rows, { onConflict: "person_id", ignoreDuplicates: true });
      if (error) fail("storing links", error.message);
    },
  };
}
