/**
 * The daily copy of Atlas's share into Prospera. Server only.
 *
 * What one run does:
 *   1. opens one connection to Atlas and reads the version row;
 *   2. if both fingerprints (`results_sha256`, `page_sha256`) are the ones
 *      the copy already holds, it stops there: nothing has changed;
 *   3. otherwise it reads every view in one transaction (`reader.ts`),
 *      closes the connection, and checks what it read;
 *   4. writes the new rows into a staging area pages cannot see;
 *   5. replaces the whole copy from the staging area in a single step
 *      (`atlas_share_publish`), so a half-finished sync is never visible;
 *   6. ties Atlas people to Prospera's own investigator records (`link.ts`).
 *
 * If Atlas cannot be reached, serves a contract version this code does not
 * read, or sends something that breaks the contract, the run stops before
 * step 4 and the old copy stays exactly as it was. The same holds if writing
 * the staging area fails: the copy is only ever touched by step 5.
 *
 * A row that has gone from a view is gone from the copy after step 5,
 * because the copy is replaced whole (the contract: "a row that is gone is
 * no longer true").
 *
 * One guard beyond the contract: a run that would shrink the copy sharply
 * (a quarter of the investigators, papers or profiles gone at once) is held
 * for a person to confirm, the way the funding catalog's sync holds a large
 * retirement. `allowLargeChange` lets it through.
 */
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ATLAS_VIEW_NAMES, AtlasShareError, atlasCounts, type AtlasSnapshot, type AtlasVersion, type AtlasViewName } from "@/lib/atlas-share/contract";
import { AtlasCopyError, supabaseCopyStore, type AtlasCopyStore, type CopyState, type Counts } from "@/lib/atlas-share/copy-store";
import { linkPeople, linkSummary, type AtlasPerson, type LinkReport } from "@/lib/atlas-share/link";
import { atlasShareConfigured, readAtlasSnapshot, readAtlasVersion, withAtlasShare, type AtlasQueryClient } from "@/lib/atlas-share/reader";
import { finishSyncJobLog, startSyncJobLog } from "@/lib/services/sync-job-log";

export const ATLAS_SYNC_JOB_TYPE = "atlas_share_sync";

/** Rows written to the staging area per request. Small enough to stay well inside the database's time limit. */
const STAGE_CHUNK = 500;
/** Staged rows older than this belong to a sync that died. */
const STALE_STAGE_MS = 60 * 60_000;
/** The views whose sudden shrinking holds a run, and by how much. */
const WATCHED: AtlasViewName[] = ["investigators", "papers", "profiles"];
const LARGE_DROP = 0.25;
const SMALL_COPY = 20;

export type AtlasSyncOptions = {
  /** Read and compare, write nothing. */
  dryRun?: boolean;
  /** Copy even when the fingerprints have not changed. */
  force?: boolean;
  /** Let a run through that would shrink the copy sharply. */
  allowLargeChange?: boolean;
  /** Where the run came from, for the log. */
  source?: string;
  /** Test seams. */
  store?: AtlasCopyStore;
  connect?: () => Promise<AtlasQueryClient>;
  env?: Record<string, string | undefined>;
  now?: () => Date;
  batchId?: string;
};

export type LinkOutcome = { summary: string; stored: number; report: LinkReport } | { error: string };

export type AtlasSyncReport = {
  /**
   * unchanged: Atlas shows what the copy holds. copied: the copy was
   * replaced. would_copy: a dry run found a change. held: a change was found
   * and not applied, for the reason given.
   */
  state: "unchanged" | "copied" | "would_copy" | "held";
  reason: string | null;
  dryRun: boolean;
  version: AtlasVersion;
  changed: { results: boolean; page: boolean };
  /** Rows per view in the copy before the run (null when there was no copy) and in what Atlas showed (null when it was not read). */
  before: CopyState["row_counts"] | null;
  after: Counts | null;
  /** True when the copy's tables are not in the database yet (a dry run can still read Atlas). */
  copyNotSetUp: boolean;
  links: LinkOutcome | null;
};

export type AtlasSyncResult = ({ ok: true; summary: string } & AtlasSyncReport) | { ok: false; error: string; kind: AtlasShareError["kind"] | "copy" | "unknown" };

const n = (value: number) => value.toLocaleString("en-US");

/** Pure. Why a change is too large to apply unattended; null when it is not. */
export function largeDrop(before: CopyState["row_counts"] | null | undefined, after: Counts): string | null {
  if (!before) return null;
  for (const view of WATCHED) {
    const was = before[view] ?? 0;
    const now = after[view];
    if (was >= SMALL_COPY && now < was * (1 - LARGE_DROP)) {
      return `Atlas now shows ${n(now)} ${view.replace(/_/g, " ")} where the copy holds ${n(was)}. A drop that large is not applied unattended: the copy was left as it was. If it is right, run the sync again allowing a large change.`;
    }
  }
  return null;
}

/** Pure. Which of Atlas's two stores differs from what the copy holds. With no copy yet, both do. */
export function changedFrom(state: Pick<CopyState, "results_sha256" | "page_sha256"> | null, version: Pick<AtlasVersion, "results_sha256" | "page_sha256">): { results: boolean; page: boolean } {
  if (!state) return { results: true, page: true };
  return { results: version.results_sha256 !== state.results_sha256, page: version.page_sha256 !== state.page_sha256 };
}

/** Pure. One line on what a run did, for the log and the script. */
export function atlasSyncSummary(r: AtlasSyncReport): string {
  const what = [r.changed.results ? "results changed" : null, r.changed.page ? "People page data changed" : null].filter(Boolean).join(", ");
  const size = r.after ? `${n(r.after.investigators)} investigators, ${n(r.after.papers)} accepted papers, ${n(r.after.grants)} awards, ${n(r.after.trials)} trials` : null;
  const head =
    r.state === "unchanged"
      ? "Atlas shows the same results and page data as the copy. Nothing to do"
      : r.state === "copied"
        ? `Copy replaced (${what || "forced"})`
        : r.state === "would_copy"
          ? `DRY RUN: a sync would replace the copy (${what || "forced"})`
          : "Change found and NOT applied";
  const links = r.links ? ("error" in r.links ? `linking failed: ${r.links.error}` : `people: ${r.links.summary}`) : null;
  return [head, size, links].filter(Boolean).join(" · ");
}

/** Ties Atlas people to Prospera investigators and, unless it is a dry run, stores the new ties. Never throws: the copy is already in place. */
async function link(store: AtlasCopyStore, atlasPeople: AtlasPerson[] | null, apply: boolean): Promise<LinkOutcome> {
  try {
    const [atlas, prospera, existing] = await Promise.all([atlasPeople ? Promise.resolve(atlasPeople) : store.readAtlasPeople(), store.readProsperaPeople(), store.readLinks()]);
    const report = linkPeople(atlas, prospera, existing);
    if (apply) await store.insertLinks(report.proposed);
    return { summary: linkSummary(report), stored: apply ? report.proposed.length : 0, report };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** The people of a snapshot as the linker reads them. */
const peopleOf = (snapshot: AtlasSnapshot): AtlasPerson[] => snapshot.rows.investigators.map((i) => ({ person_id: i.person_id, name: i.name, orcid: i.orcid, profile_url: i.profile_url }));

/**
 * One sync, without the run log. Throws `AtlasShareError` when Atlas could
 * not be read and `AtlasCopyError` when Prospera's side failed; in both
 * cases the copy is as it was before the call.
 */
export async function syncAtlasShare(store: AtlasCopyStore, opts: AtlasSyncOptions = {}): Promise<AtlasSyncReport> {
  const dryRun = opts.dryRun === true;
  const now = opts.now ?? (() => new Date());

  let state: CopyState | null = null;
  let copyNotSetUp = false;
  try {
    state = await store.readState();
  } catch (e) {
    // A dry run is still useful before the migration is applied: it shows what Atlas holds.
    if (dryRun && e instanceof AtlasCopyError && e.notSetUp) copyNotSetUp = true;
    else throw e;
  }

  // One connection, opened once and closed before anything is written on Prospera's side.
  const read = await withAtlasShare(
    async (client) => {
      const version = await readAtlasVersion(client);
      const changed = changedFrom(state, version);
      if (state && !changed.results && !changed.page && !opts.force) return { version, changed, snapshot: null };
      return { version, changed, snapshot: await readAtlasSnapshot(client) };
    },
    { connect: opts.connect, env: opts.env },
  );

  const base = { dryRun, before: state?.row_counts ?? null, copyNotSetUp };

  if (!read.snapshot) {
    if (!dryRun) await store.markChecked(now().toISOString());
    return { ...base, state: "unchanged", reason: null, version: read.version, changed: read.changed, after: null, links: copyNotSetUp ? null : await link(store, null, !dryRun) };
  }

  // Inside the transaction the version was read again; that row names what was actually read.
  const snapshot = read.snapshot;
  const version = snapshot.version;
  const changed = changedFrom(state, version);
  const after = atlasCounts(snapshot.rows);
  const report = { ...base, version, changed, after };

  const held = opts.allowLargeChange ? null : largeDrop(state?.row_counts, after);
  if (held) return { ...report, state: "held", reason: held, links: null };
  if (dryRun) return { ...report, state: "would_copy", reason: null, links: copyNotSetUp ? null : await link(store, peopleOf(snapshot), false) };

  const batchId = opts.batchId ?? randomUUID();
  await store.clearStale(new Date(now().getTime() - STALE_STAGE_MS).toISOString());
  try {
    for (const view of ATLAS_VIEW_NAMES) {
      const rows = snapshot.rows[view] as unknown[];
      for (let from = 0; from < rows.length; from += STAGE_CHUNK) {
        await store.stage(batchId, view, from, rows.slice(from, from + STAGE_CHUNK));
      }
    }
    await store.publish(batchId, version, after);
  } catch (e) {
    // The copy has not been touched. Clear what was staged and say so.
    await store.discard(batchId).catch(() => undefined);
    throw e;
  }

  return { ...report, state: "copied", reason: null, links: await link(store, peopleOf(snapshot), true) };
}

/** What a failure was, in words that never include the connection address (the reader has already scrubbed it). */
function failureOf(e: unknown): { error: string; kind: Extract<AtlasSyncResult, { ok: false }>["kind"] } {
  if (e instanceof AtlasShareError) return { error: `${e.message} Prospera's copy was left as it was.`, kind: e.kind };
  if (e instanceof AtlasCopyError) return { error: `${e.message} Prospera's copy was left as it was.`, kind: "copy" };
  return { error: `${e instanceof Error ? e.message : String(e)} Prospera's copy was left as it was.`, kind: "unknown" };
}

/** The names a person has to settle, short enough for a log row. */
function unsettledForLog(links: LinkOutcome | null) {
  if (!links || "error" in links) return {};
  const brief = (u: LinkReport["unmatched"][number]) => ({ person_id: u.person_id, name: u.name, reason: u.reason, candidates: u.candidates.map((c) => c.name) });
  return { unmatched: links.report.unmatched.map(brief), ambiguous: links.report.ambiguous.map(brief), brokenLinks: links.report.broken.map((b) => ({ person_id: b.person_id, name: b.name })), prosperaOnly: links.report.prosperaOnly.length };
}

/**
 * One sync with a row in `sync_job_logs` (job type `atlas_share_sync`), for
 * the cron route and the script. Never throws. A dry run writes no log row.
 *
 * The log row is "success" when Atlas was read and the copy is current
 * (unchanged or replaced). It is "error" when Atlas could not be read, the
 * copy could not be written, or a change was held: the copy is then older
 * than Atlas and someone should look.
 */
export async function runAtlasShareSyncJob(db: SupabaseClient, opts: AtlasSyncOptions = {}): Promise<AtlasSyncResult> {
  const source = opts.source ?? "cron";
  if (!opts.connect && !atlasShareConfigured(opts.env)) {
    return { ok: false, error: "ATLAS_SHARE_DATABASE_URL is not configured", kind: "config" };
  }
  const store = opts.store ?? supabaseCopyStore(db);
  const logId = opts.dryRun ? null : await startSyncJobLog(db, ATLAS_SYNC_JOB_TYPE, { source, force: opts.force === true });
  try {
    const report = await syncAtlasShare(store, opts);
    const summary = atlasSyncSummary(report);
    if (logId) {
      const { links, ...rest } = report;
      await finishSyncJobLog(db, logId, report.state !== "held", [summary, report.reason].filter(Boolean).join("\n"), {
        ...rest,
        source,
        links: links ? ("error" in links ? { error: links.error } : { summary: links.summary, stored: links.stored, ...unsettledForLog(links) }) : null,
      });
    }
    return { ok: true, summary, ...report };
  } catch (e) {
    const failure = failureOf(e);
    if (logId) await finishSyncJobLog(db, logId, false, failure.error, { source, kind: failure.kind });
    return { ok: false, ...failure };
  }
}
