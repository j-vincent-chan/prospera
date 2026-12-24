/**
 * Keeping the stored catalog's source status true to Simpler.Grants.gov.
 *
 * The sync used to ask Simpler for its current notices and upsert them. It
 * never looked at the notices it had stored on an earlier night that were no
 * longer in that answer, so a notice Simpler closed, archived or took down
 * kept the last status Prospera had seen: "posted" or "forecasted", forever.
 *
 * This file holds the parts that fix that:
 *
 *   1. `listAllByStatus` reads the whole listing for one status and says
 *      whether it can be trusted as complete.
 *   2. `absentFromListing` finds the stored notices that the listing no
 *      longer holds.
 *   3. `deactivationGuard` holds an unusually large batch for a person.
 *   4. `resolveAbsent` asks Simpler about each absent notice by its own id,
 *      and learns its true status: closed, archived, or gone.
 *
 * The rule that runs through all of it: a notice is never retired because
 * it is missing from an answer. It is retired only when the listing was
 * complete and Simpler itself, asked about that notice, says so. A request
 * that fails leaves the notice as it was, to be asked about again next run.
 */
import { SimplerHttpError, type SimplerGrantsClient } from "@/lib/ingestion/simpler-grants/client";
import type { SimplerOpportunityHit } from "@/lib/ingestion/simpler-grants/types";
import { runWorkerPool } from "@/lib/utils/async-rate-limiter";

/** The statuses Simpler lists as current, which are the ones the sync reads. */
export type ListedStatus = "posted" | "forecasted";

export type Listing = {
  status: ListedStatus;
  hits: SimplerOpportunityHit[];
  /** How many records the source said it has for this status. */
  totalRecords: number | null;
  pages: number;
  /** Every page arrived, and the records received are exactly the number the source reported. */
  complete: boolean;
  /** Why the listing is not complete, in words for the log. */
  problems: string[];
};

const MAX_PAGES = 400;

async function listOnce(client: SimplerGrantsClient, status: ListedStatus, pageSize: number, maxRecords: number): Promise<Listing> {
  const byId = new Map<string, SimplerOpportunityHit>();
  const problems: string[] = [];
  let firstTotal: number | null = null;
  let lastTotal: number | null = null;
  let pages = 0;
  let capped = false;
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    let resp;
    try {
      resp = await client.searchOpportunities({
        filters: { opportunity_status: { one_of: [status] } },
        // The record's own id: a key that is unique and does not move, so a page boundary can neither skip nor repeat a record.
        pagination: { page_offset: page, page_size: pageSize, sort_order: [{ order_by: "opportunity_id", sort_direction: "ascending" }] },
      });
    } catch (e) {
      problems.push(`${status} page ${page}: ${e instanceof Error ? e.message : String(e)}`);
      break;
    }
    pages += 1;
    const total = resp.pagination_info?.total_records;
    if (typeof total === "number") {
      firstTotal ??= total;
      lastTotal = total;
    }
    const hits = resp.data ?? [];
    for (const hit of hits) {
      const id = String(hit.opportunity_id ?? "").trim();
      if (!id) {
        problems.push(`${status} page ${page}: a record came without an id`);
        continue;
      }
      if (byId.size >= maxRecords && !byId.has(id)) {
        capped = true;
        break;
      }
      byId.set(id, hit);
    }
    if (capped) break;
    const totalPages = resp.pagination_info?.total_pages;
    if (hits.length === 0 || (typeof totalPages === "number" && page >= totalPages)) break;
    if (typeof totalPages !== "number" && hits.length < pageSize) break;
  }
  if (capped) problems.push(`${status}: stopped at the run's limit of ${maxRecords} records`);
  if (!problems.length) {
    if (lastTotal == null) problems.push(`${status}: the source did not say how many records it has`);
    else if (firstTotal !== lastTotal) problems.push(`${status}: the source's total moved from ${firstTotal} to ${lastTotal} while it was being read`);
    else if (byId.size !== lastTotal) problems.push(`${status}: received ${byId.size} records where the source reported ${lastTotal}`);
  }
  return { status, hits: Array.from(byId.values()), totalRecords: lastTotal, pages, complete: problems.length === 0, problems };
}

/**
 * The whole listing for one status. Read a second time when the first read
 * was not complete, since a notice published mid-read moves the total; the
 * better of the two is returned. Never throws.
 */
export async function listAllByStatus(client: SimplerGrantsClient, status: ListedStatus, opts: { pageSize?: number; maxRecords?: number } = {}): Promise<Listing> {
  const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 100));
  const maxRecords = Math.max(1, opts.maxRecords ?? 10_000);
  const first = await listOnce(client, status, pageSize, maxRecords);
  if (first.complete || first.problems.some((p) => p.includes("run's limit"))) return first;
  const second = await listOnce(client, status, pageSize, maxRecords);
  if (second.complete) return { ...second, pages: first.pages + second.pages };
  const better = second.hits.length > first.hits.length ? second : first;
  return { ...better, pages: first.pages + second.pages, problems: Array.from(new Set([...first.problems, ...second.problems])) };
}

/** What the catalog holds about one notice before a run, as far as the run needs. */
export type StoredNotice = {
  id: string;
  source_opportunity_id: string;
  opportunity_number: string | null;
  status: string | null;
  source_updated_at: string | null;
  close_date: string | null;
  nih_ic_tokens: string[] | null;
  nih_ic_source: string | null;
};

/** Pure. The stored notices that carry one of the listed statuses and are not in the listing. */
export function absentFromListing(stored: readonly StoredNotice[], listedIds: ReadonlySet<string>, statuses: readonly ListedStatus[]): StoredNotice[] {
  const read = new Set<string>(statuses);
  return stored.filter((n) => n.status != null && read.has(n.status) && !listedIds.has(n.source_opportunity_id));
}

/** The most notices one unattended run may retire: this many, or this share of the source's current listing, whichever is larger. */
export const DEACTIVATION_FLOOR = 150;
export const DEACTIVATION_SHARE = 0.15;

/**
 * Pure. Whether a run may go on to retire the absent notices. A normal night
 * sees a few dozen leave the source's listings. Far more than that at once
 * is either a real mass change or a fault upstream that still looks like a
 * complete answer, and a person should look before the catalog changes.
 */
export function deactivationGuard(input: { absent: number; listed: number; allowLargeChange: boolean }): { proceed: boolean; limit: number; reason: string | null } {
  const limit = Math.max(DEACTIVATION_FLOOR, Math.floor(input.listed * DEACTIVATION_SHARE));
  if (input.absent <= limit || input.allowLargeChange) return { proceed: true, limit, reason: null };
  return { proceed: false, limit, reason: `${input.absent.toLocaleString("en-US")} stored notices are no longer in the source's listings, above the limit of ${limit.toLocaleString("en-US")} for an unattended run. Nothing was retired; an admin can apply the change from Data sources.` };
}

export type ResolutionOutcome =
  /** Simpler says the notice is closed or archived. `detail` is its record. */
  | "closed"
  | "archived"
  /** Simpler no longer publishes the record: it answers "not found", or returns it with no status. */
  | "removed"
  /** Simpler says the notice is still current, though the listing did not hold it. Left as it is. */
  | "still_active"
  /** Simpler could not be asked, or gave an answer this code does not know. Left as it is. */
  | "unresolved";

export type Resolution = { notice: StoredNotice; outcome: ResolutionOutcome; detail: SimplerOpportunityHit | null; note: string | null };

/** Pure. What one answer from the detail endpoint means for a notice missing from the listing. */
export function outcomeOfDetail(detail: SimplerOpportunityHit): { outcome: ResolutionOutcome; note: string | null } {
  const status = detail.opportunity_status ?? null;
  if (status === "closed" || status === "archived") return { outcome: status, note: null };
  if (status === "posted" || status === "forecasted") return { outcome: "still_active", note: `Simpler reports it as ${status}, though its listing did not hold it` };
  if (status == null) return { outcome: "removed", note: "Simpler returns the record with no status and no published summary" };
  return { outcome: "unresolved", note: `Simpler reports a status this sync does not know: ${String(status)}` };
}

/**
 * Asks Simpler about each absent notice by its own id. Never throws.
 *
 * "Not found" is only believed when the detail endpoint is shown to be
 * working: before anything else, one notice that the listing just returned
 * is asked for the same way. When that check fails, every absent notice is
 * left unresolved.
 */
export async function resolveAbsent(
  client: SimplerGrantsClient,
  absent: readonly StoredNotice[],
  opts: { knownActiveId: string | null; concurrency?: number; budgetMs?: number; now?: () => number }
): Promise<Resolution[]> {
  if (!absent.length) return [];
  const leave = (note: string): Resolution[] => absent.map((notice) => ({ notice, outcome: "unresolved", detail: null, note }));
  if (!opts.knownActiveId) return leave("No current notice was available to check the detail endpoint with");
  try {
    const probe = await client.getOpportunity(opts.knownActiveId);
    if (String(probe.opportunity_id ?? "").trim() !== opts.knownActiveId) return leave("The detail endpoint returned a different record from the one asked for");
  } catch (e) {
    return leave(`The detail endpoint did not answer for a notice the listing holds: ${e instanceof Error ? e.message : String(e)}`);
  }

  const now = opts.now ?? Date.now;
  const started = now();
  const budget = opts.budgetMs ?? 120_000;
  const out: Resolution[] = new Array(absent.length);
  await runWorkerPool([...absent], opts.concurrency ?? 4, async (notice, index) => {
    if (now() - started > budget) {
      out[index] = { notice, outcome: "unresolved", detail: null, note: "Not asked this run: the time allowed for status checks ran out" };
      return;
    }
    out[index] = await askAbout(client, notice);
  });
  return out;
}

const notFound = (e: unknown) => e instanceof SimplerHttpError && e.status === 404;

/**
 * One absent notice, asked about by id. An answer counts only when it is the
 * record asked for, and "not found" only when Simpler says it twice: a single
 * 404 from a service having a bad moment must not retire a live notice.
 */
async function askAbout(client: SimplerGrantsClient, notice: StoredNotice): Promise<Resolution> {
  const unresolved = (note: string): Resolution => ({ notice, outcome: "unresolved", detail: null, note });
  const read = (detail: SimplerOpportunityHit): Resolution =>
    String(detail?.opportunity_id ?? "").trim() === notice.source_opportunity_id ? { notice, detail, ...outcomeOfDetail(detail) } : unresolved("Simpler answered with a different record from the one asked for");
  const failure = (e: unknown) => unresolved(e instanceof Error ? e.message.slice(0, 200) : String(e));
  try {
    return read(await client.getOpportunity(notice.source_opportunity_id));
  } catch (first) {
    if (!notFound(first)) return failure(first);
  }
  try {
    return read(await client.getOpportunity(notice.source_opportunity_id));
  } catch (second) {
    return notFound(second) ? { notice, outcome: "removed", detail: null, note: "Simpler answers “not found” for this record" } : failure(second);
  }
}

/** One change to a notice's place in the source's listings, as recorded in `funding_source_events`. */
export type CatalogChange = {
  sourceId: string;
  number: string | null;
  /** added: first seen. status: the source status moved. updated: the source revised the record. */
  kind: "added" | "status" | "updated";
  from: string | null;
  to: string | null;
  details: Record<string, unknown>;
};

/** Pure. The change a listed notice represents against what is stored; null when the source has not touched it. */
export function changeFor(stored: StoredNotice | undefined, next: { source_opportunity_id: string; opportunity_number: string | null; status: string | null; source_updated_at: string | null; close_date: string | null }): CatalogChange | null {
  const base = { sourceId: next.source_opportunity_id, number: next.opportunity_number };
  if (!stored) return { ...base, kind: "added", from: null, to: next.status, details: {} };
  if ((stored.status ?? null) !== (next.status ?? null)) return { ...base, kind: "status", from: stored.status, to: next.status, details: {} };
  const revised = next.source_updated_at != null && (stored.source_updated_at == null || Date.parse(next.source_updated_at) > Date.parse(stored.source_updated_at));
  if (!revised) return null;
  const deadline = (stored.close_date ?? null) !== (next.close_date ?? null) ? { close_date: { from: stored.close_date, to: next.close_date } } : {};
  return { ...base, kind: "updated", from: stored.status, to: next.status, details: deadline };
}

export type StatusCounts = { posted: number; forecasted: number; closed: number; archived: number; removed: number; other: number };

/** Pure. How many notices carry each source status. */
export function countByStatus(statuses: Iterable<string | null>): StatusCounts {
  const out: StatusCounts = { posted: 0, forecasted: 0, closed: 0, archived: 0, removed: 0, other: 0 };
  for (const s of Array.from(statuses)) {
    if (s === "posted" || s === "forecasted" || s === "closed" || s === "archived" || s === "removed") out[s] += 1;
    else out.other += 1;
  }
  return out;
}

/**
 * What one run found, kept in the sync log (`sync_job_logs.details.reconciliation`)
 * and read by Data sources.
 *
 *   - complete: the listing was whole and every absent notice was settled.
 *   - partial: the listing was whole, and some absent notices could not be
 *     settled this run (a failed request, or the time ran out). They are
 *     asked about again next run.
 *   - held: the listing was whole, and more notices had left it than an
 *     unattended run may retire. Nothing was retired.
 *   - skipped: the listing was not whole, or a write failed. Nothing was
 *     retired, because an absent notice proves nothing in that case.
 */
export type ReconciliationReport = {
  state: "complete" | "partial" | "held" | "skipped";
  /** Why the state is not "complete". */
  reason: string | null;
  dryRun: boolean;
  /** How many current notices the source reported, by status. Null for a status that was not read or did not arrive whole. */
  upstream: { posted: number | null; forecasted: number | null };
  listingComplete: boolean;
  /** Seen for the first time. */
  added: number;
  /** A forecast the source now lists as open. */
  opened: number;
  /** Listed again after having been closed, archived or removed. */
  reappeared: number;
  /** Revised by the source since the last run. */
  updated: number;
  /** Of those, the ones whose deadline moved. */
  deadlineChanged: number;
  /** Stored as current, and not in the source's listings. */
  absent: number;
  closed: number;
  archived: number;
  removed: number;
  /** Absent from the listing, yet reported as current when asked about directly. */
  stillActive: number;
  unresolved: number;
  /** The catalog by source status once the run finished. */
  prospera: StatusCounts | null;
  /** Whether the catalog's open and forecast counts equal the source's. Null when the listing was not whole. */
  parity: boolean | null;
  /** The time this run stamped on every notice it found listed (`source_last_seen_at`). Anything stored as current with an older stamp was not in this listing. */
  listedAt?: string;
};

/** Pure. The report's totals from the changes and resolutions of a run. */
export function summarizeChanges(changes: readonly CatalogChange[]): Pick<ReconciliationReport, "added" | "opened" | "reappeared" | "updated" | "deadlineChanged"> {
  const inactive = new Set(["closed", "archived", "removed"]);
  const active = new Set(["posted", "forecasted"]);
  let added = 0;
  let opened = 0;
  let reappeared = 0;
  let updated = 0;
  let deadlineChanged = 0;
  for (const c of changes) {
    if (c.kind === "added") added += 1;
    else if (c.kind === "updated") {
      updated += 1;
      if ("close_date" in c.details) deadlineChanged += 1;
    } else if (c.from === "forecasted" && c.to === "posted") opened += 1;
    else if (c.from != null && inactive.has(c.from) && c.to != null && active.has(c.to)) reappeared += 1;
  }
  return { added, opened, reappeared, updated, deadlineChanged };
}
