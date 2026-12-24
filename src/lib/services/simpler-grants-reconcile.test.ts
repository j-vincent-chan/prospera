/**
 * The sync and its reconciliation, end to end, against an invented source and
 * an in-memory catalog. Each case is one thing that happens upstream, and
 * what the catalog must (and must not) do about it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { SimplerHttpError, type SimplerGrantsClient } from "@/lib/ingestion/simpler-grants/client";
import type { SimplerOpportunityHit, SimplerSearchBody } from "@/lib/ingestion/simpler-grants/types";
import { absentFromListing, changeFor, countByStatus, deactivationGuard, listAllByStatus, outcomeOfDetail, resolveAbsent, summarizeChanges, type StoredNotice } from "./simpler-grants-reconcile";
import { syncSummary } from "./run-simpler-grants-sync-job";
import { syncSimplerGrantsToSupabase } from "./simpler-grants-sync";

type Row = Record<string, unknown>;

// ---------------------------------------------------------------------------
// An invented Simpler.Grants.gov
// ---------------------------------------------------------------------------

const hit = (id: string, status: string | null, over: Partial<SimplerOpportunityHit> & { close?: string | null; updated?: string } = {}): SimplerOpportunityHit => ({
  opportunity_id: id,
  opportunity_number: `NUM-${id}`,
  opportunity_title: `Notice ${id}`,
  agency_code: "NSF",
  agency_name: "National Science Foundation",
  opportunity_status: status,
  summary: status == null ? null : { summary_description: `About ${id}.`, post_date: "2026-10-01", close_date: over.close === undefined ? "2027-03-01" : over.close, updated_at: over.updated ?? "2026-10-01T00:00:00Z", is_forecast: status === "forecasted" },
  ...Object.fromEntries(Object.entries(over).filter(([k]) => k !== "close" && k !== "updated")),
});

type Fault = { search?: (body: SimplerSearchBody, call: number) => void; detail?: (id: string) => void; totalDrift?: number; hide?: Set<string> };

function source(records: SimplerOpportunityHit[], fault: Fault = {}) {
  const byId = new Map(records.map((r) => [r.opportunity_id, r]));
  const calls = { search: 0, detail: [] as string[] };
  const client = {
    async searchOpportunities(body: SimplerSearchBody) {
      calls.search += 1;
      fault.search?.(body, calls.search);
      const wanted = ((body.filters?.opportunity_status as { one_of: string[] }).one_of ?? []) as string[];
      const all = Array.from(byId.values()).filter((r) => r.opportunity_status != null && wanted.includes(r.opportunity_status)).sort((a, b) => a.opportunity_id.localeCompare(b.opportunity_id));
      const { page_offset, page_size } = body.pagination;
      const data = all.filter((r) => !fault.hide?.has(r.opportunity_id)).slice((page_offset - 1) * page_size, page_offset * page_size);
      return { data, pagination_info: { page_offset, page_size, total_pages: Math.ceil(all.length / page_size), total_records: all.length + (fault.totalDrift ?? 0) * (page_offset - 1) } };
    },
    async getOpportunity(id: string) {
      calls.detail.push(id);
      fault.detail?.(id);
      const found = byId.get(id);
      if (!found) throw new SimplerHttpError(404, "Simpler get opportunity failed: 404");
      return found;
    },
  };
  return { client: client as unknown as SimplerGrantsClient, calls, byId };
}

// ---------------------------------------------------------------------------
// An in-memory catalog that answers the calls the sync makes
// ---------------------------------------------------------------------------

function catalog(seed: Row[] = [], fault: { failUpsert?: boolean; failRead?: boolean; noMigration?: boolean } = {}) {
  const NEW_COLUMNS = ["source_last_seen_at", "source_status_checked_at"];
  const undefinedColumn = { data: null, error: { code: "42703", message: "column funding_opportunities.source_last_seen_at does not exist" } };
  const tables: Record<string, Row[]> = { funding_opportunities: seed.map((r) => ({ ...r })), opportunity_features: [], funding_source_events: [] };
  const writes: Array<{ table: string; op: string; count: number }> = [];
  let seq = 0;
  const from = (table: string) => {
    const rows = (tables[table] ??= []);
    const filters: Array<(r: Row) => boolean> = [];
    let op: "select" | "upsert" | "update" | "insert" = "select";
    let payload: Row[] = [];
    let patch: Row = {};
    let conflict: string[] = [];
    let range: [number, number] | null = null;
    let head = false;
    let columns = "";
    const run = () => {
      if (fault.noMigration) {
        if (table === "funding_source_events") return { data: null, error: { code: "42P01", message: 'relation "public.funding_source_events" does not exist' } };
        if (op === "select" && NEW_COLUMNS.some((c) => columns.includes(c))) return undefinedColumn;
        if ((op === "upsert" && payload.some((r) => NEW_COLUMNS.some((c) => c in r))) || (op === "update" && NEW_COLUMNS.some((c) => c in patch))) return undefinedColumn;
      }
      if (op === "upsert") {
        if (fault.failUpsert && table === "funding_opportunities") return { data: null, error: { message: "statement timeout" } };
        const out = payload.map((given) => {
          const found = rows.find((r) => conflict.every((c) => r[c] === given[c]));
          if (found) return Object.assign(found, given);
          const added = { id: `row-${++seq}`, ...given };
          rows.push(added);
          return added;
        });
        writes.push({ table, op, count: out.length });
        return { data: out.map((r) => ({ ...r })), error: null };
      }
      if (op === "insert") {
        rows.push(...payload.map((r) => ({ ...r })));
        writes.push({ table, op, count: payload.length });
        return { data: null, error: null };
      }
      const matched = rows.filter((r) => filters.every((f) => f(r)));
      if (op === "update") {
        for (const r of matched) Object.assign(r, patch);
        writes.push({ table, op, count: matched.length });
        return { data: null, error: null };
      }
      if (fault.failRead && table === "funding_opportunities" && !head) return { data: null, error: { message: "connection reset" } };
      if (head) return { data: null, count: matched.length, error: null };
      const sorted = [...matched].sort((a, b) => String(a.id).localeCompare(String(b.id)));
      return { data: (range ? sorted.slice(range[0], range[1] + 1) : sorted).map((r) => ({ ...r })), error: null };
    };
    const q: Record<string, unknown> = {
      select: (cols?: string, opts?: { head?: boolean }) => ((head = opts?.head === true), (columns = cols ?? ""), q),
      limit: () => q,
      upsert: (r: Row[], opts?: { onConflict?: string }) => ((op = "upsert"), (payload = r), (conflict = (opts?.onConflict ?? "id").split(",")), q),
      insert: (r: Row[]) => ((op = "insert"), (payload = r), q),
      update: (r: Row) => ((op = "update"), (patch = r), q),
      eq: (col: string, v: unknown) => (filters.push((r) => r[col] === v), q),
      in: (col: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[col])), q),
      order: () => q,
      range: (a: number, b: number) => ((range = [a, b]), q),
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(run()).then(resolve, reject),
    };
    return q;
  };
  const notice = (sourceId: string) => tables.funding_opportunities!.find((r) => r.source_opportunity_id === sourceId);
  return { db: { from } as unknown as SupabaseClient, tables, writes, notice };
}

/** A notice as it sits in the catalog from an earlier night. */
const storedRow = (id: string, status: string, over: Row = {}): Row => ({ id: `stored-${id}`, source_system: "simpler_grants", source_opportunity_id: id, opportunity_number: `NUM-${id}`, title: `Notice ${id}`, status, forecasted: status === "forecasted", close_date: "2027-03-01", source_updated_at: "2026-10-01T00:00:00.000Z", nih_ic_tokens: null, nih_ic_source: null, ...over });

const quick = { enrichWithDetailFetch: false } as const;
const ids = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => `${prefix}${String(i).padStart(4, "0")}`);

// ---------------------------------------------------------------------------

describe("reading the source's listing", () => {
  it("reads every page of a status and says the listing is whole", async () => {
    const { client, calls } = source(ids(250, "p").map((id) => hit(id, "posted")));
    const listing = await listAllByStatus(client, "posted", { pageSize: 100 });
    expect(listing).toMatchObject({ complete: true, totalRecords: 250, pages: 3, problems: [] });
    expect(new Set(listing.hits.map((h) => h.opportunity_id)).size).toBe(250);
    expect(calls.search).toBe(3);
  });
  it("is not whole when a page fails, and says which", async () => {
    const { client } = source(ids(250, "p").map((id) => hit(id, "posted")), { search: (body) => { if (body.pagination.page_offset === 2) throw new Error("Simpler search failed: 503"); } });
    const listing = await listAllByStatus(client, "posted", { pageSize: 100 });
    expect(listing.complete).toBe(false);
    expect(listing.hits).toHaveLength(100);
    expect(listing.problems[0]).toMatch(/posted page 2: Simpler search failed: 503/);
  });
  it("is not whole when fewer records arrive than the source reports", async () => {
    const { client } = source(ids(120, "p").map((id) => hit(id, "posted")), { hide: new Set(["p0007"]) });
    const listing = await listAllByStatus(client, "posted", { pageSize: 100 });
    expect(listing.complete).toBe(false);
    expect(listing.problems.join(" ")).toMatch(/received 119 records where the source reported 120/);
  });
  it("is not whole when the total moves while it is being read", async () => {
    const { client } = source(ids(250, "p").map((id) => hit(id, "posted")), { totalDrift: 1 });
    const listing = await listAllByStatus(client, "posted", { pageSize: 100 });
    expect(listing.complete).toBe(false);
    expect(listing.problems.join(" ")).toMatch(/total moved from 250 to 252/);
  });
  it("reads again when a first read was interrupted, and takes the whole one", async () => {
    const { client } = source(ids(150, "p").map((id) => hit(id, "posted")), { search: (_body, call) => { if (call === 2) throw new Error("socket hang up"); } });
    const listing = await listAllByStatus(client, "posted", { pageSize: 100 });
    expect(listing.complete).toBe(true);
    expect(listing.hits).toHaveLength(150);
  });
  it("is not whole when the run's limit cuts it short", async () => {
    const { client } = source(ids(30, "p").map((id) => hit(id, "posted")));
    const listing = await listAllByStatus(client, "posted", { pageSize: 10, maxRecords: 12 });
    expect(listing.complete).toBe(false);
    expect(listing.hits).toHaveLength(12);
  });
});

describe("the pure parts", () => {
  const stored = (id: string, status: string | null): StoredNotice => ({ id: `s-${id}`, source_opportunity_id: id, opportunity_number: null, status, source_updated_at: "2026-10-01T00:00:00.000Z", close_date: "2027-03-01", nih_ic_tokens: null, nih_ic_source: null });
  it("finds the stored current notices the listing no longer holds, and only those", () => {
    const all = [stored("a", "posted"), stored("b", "posted"), stored("c", "forecasted"), stored("d", "closed"), stored("e", "removed")];
    expect(absentFromListing(all, new Set(["a"]), ["posted", "forecasted"]).map((n) => n.source_opportunity_id)).toEqual(["b", "c"]);
    // A run that read only open notices says nothing about forecasts.
    expect(absentFromListing(all, new Set(["a"]), ["posted"]).map((n) => n.source_opportunity_id)).toEqual(["b"]);
  });
  it("lets an ordinary night through and holds an unusually large one", () => {
    expect(deactivationGuard({ absent: 40, listed: 1352, allowLargeChange: false })).toMatchObject({ proceed: true, limit: 202 });
    expect(deactivationGuard({ absent: 203, listed: 1352, allowLargeChange: false }).proceed).toBe(false);
    expect(deactivationGuard({ absent: 2438, listed: 1352, allowLargeChange: true }).proceed).toBe(true);
    expect(deactivationGuard({ absent: 140, listed: 20, allowLargeChange: false }).proceed).toBe(true);
  });
  it("reads what the source says about a notice asked for by id", () => {
    expect(outcomeOfDetail(hit("a", "closed")).outcome).toBe("closed");
    expect(outcomeOfDetail(hit("a", "archived")).outcome).toBe("archived");
    expect(outcomeOfDetail(hit("a", "posted")).outcome).toBe("still_active");
    expect(outcomeOfDetail(hit("a", null)).outcome).toBe("removed");
    expect(outcomeOfDetail(hit("a", "draft")).outcome).toBe("unresolved");
  });
  it("tells a new notice, a status change and a revision apart", () => {
    const next = { source_opportunity_id: "a", opportunity_number: "N", status: "posted", source_updated_at: "2026-12-01T00:00:00.000Z", close_date: "2027-04-01" };
    expect(changeFor(undefined, next)).toMatchObject({ kind: "added", to: "posted" });
    expect(changeFor(stored("a", "forecasted"), next)).toMatchObject({ kind: "status", from: "forecasted", to: "posted" });
    expect(changeFor(stored("a", "posted"), next)).toMatchObject({ kind: "updated", details: { close_date: { from: "2027-03-01", to: "2027-04-01" } } });
    expect(changeFor(stored("a", "posted"), { ...next, close_date: "2027-03-01" })).toMatchObject({ kind: "updated", details: {} });
    expect(changeFor(stored("a", "posted"), { ...next, source_updated_at: "2026-10-01T00:00:00.000Z" })).toBe(null);
  });
  it("counts what changed", () => {
    const c = (kind: "added" | "status" | "updated", from: string | null, to: string | null, details: Record<string, unknown> = {}) => ({ sourceId: "x", number: null, kind, from, to, details });
    expect(summarizeChanges([c("added", null, "posted"), c("status", "forecasted", "posted"), c("status", "archived", "posted"), c("status", "posted", "closed"), c("updated", "posted", "posted", { close_date: {} }), c("updated", "posted", "posted")])).toEqual({ added: 1, opened: 1, reappeared: 1, updated: 2, deadlineChanged: 1 });
    expect(countByStatus(["posted", "posted", "forecasted", "removed", null])).toEqual({ posted: 2, forecasted: 1, closed: 0, archived: 0, removed: 1, other: 1 });
  });
});

describe("asking about absent notices", () => {
  const stored = (id: string): StoredNotice => ({ id: `s-${id}`, source_opportunity_id: id, opportunity_number: null, status: "posted", source_updated_at: null, close_date: null, nih_ic_tokens: null, nih_ic_source: null });
  it("does not believe “not found” when the detail endpoint fails for a notice the listing holds", async () => {
    const { client, calls } = source([hit("live", "posted")], { detail: () => { throw new SimplerHttpError(404, "everything is 404 today"); } });
    const out = await resolveAbsent(client, [stored("gone-1"), stored("gone-2")], { knownActiveId: "live" });
    expect(out.map((r) => r.outcome)).toEqual(["unresolved", "unresolved"]);
    expect(calls.detail).toEqual(["live"]);
  });
  it("leaves a notice alone when asking about it fails", async () => {
    const { client } = source([hit("live", "posted"), hit("shut", "closed")], { detail: (id) => { if (id === "flaky") throw new SimplerHttpError(503, "try later"); } });
    const out = await resolveAbsent(client, [stored("shut"), stored("flaky"), stored("gone")], { knownActiveId: "live" });
    expect(out.map((r) => r.outcome)).toEqual(["closed", "unresolved", "removed"]);
  });
  it("believes “not found” only when the source says it twice", async () => {
    const seen = new Map<string, number>();
    const once = (id: string) => { const n = (seen.get(id) ?? 0) + 1; seen.set(id, n); if (id !== "live" && n === 1) throw new SimplerHttpError(404, "not found, this once"); };
    const { client, calls } = source([hit("live", "posted"), hit("shut", "closed"), hit("hidden", "posted")], { detail: once });
    const out = await resolveAbsent(client, [stored("shut"), stored("hidden"), stored("gone")], { knownActiveId: "live", concurrency: 1 });
    // A record that answers on the second try is read for what it says; only the one never found is removed.
    expect(out.map((r) => r.outcome)).toEqual(["closed", "still_active", "removed"]);
    expect(calls.detail.filter((id) => id === "gone")).toHaveLength(2);
  });
  it("does not act on an answer that is not the record it asked for", async () => {
    const { client } = source([hit("live", "posted")]);
    const other = { ...client, getOpportunity: async (id: string) => (id === "live" ? hit("live", "posted") : id === "empty" ? ({} as SimplerOpportunityHit) : hit("someone-else", "archived")) } as unknown as SimplerGrantsClient;
    const out = await resolveAbsent(other, [stored("mine"), stored("empty")], { knownActiveId: "live" });
    expect(out.map((r) => r.outcome)).toEqual(["unresolved", "unresolved"]);
    expect(out[0]!.note).toMatch(/different record/);
  });
  it("stops asking when its time is up, and leaves the rest for the next run", async () => {
    let clock = 0;
    const { client } = source([hit("live", "posted"), hit("a", "closed"), hit("b", "closed")]);
    const out = await resolveAbsent(client, [stored("a"), stored("b")], { knownActiveId: "live", concurrency: 1, budgetMs: 10, now: () => (clock += 8) });
    expect(out.map((r) => r.outcome)).toEqual(["closed", "unresolved"]);
    expect(out[1]!.note).toMatch(/time allowed/);
  });
});

describe("a night's sync, end to end", () => {
  it("adds a newly published notice", async () => {
    const { client } = source([hit("a", "posted"), hit("new", "posted")]);
    const { db, notice } = catalog([storedRow("a", "posted")]);
    const r = await syncSimplerGrantsToSupabase(db, client, quick);
    expect(notice("new")).toMatchObject({ status: "posted", forecasted: false, title: "Notice new" });
    expect(notice("new")!.source_last_seen_at).toBeTruthy();
    expect(r.reconciliation).toMatchObject({ state: "complete", added: 1, parity: true, upstream: { posted: 2, forecasted: 0 } });
    expect(r.changes).toEqual([expect.objectContaining({ sourceId: "new", kind: "added", to: "posted" })]);
  });

  it("turns a forecast into an open notice on the same record, keeping its id", async () => {
    const { client } = source([hit("f", "posted", { updated: "2026-12-20T00:00:00Z" })]);
    const { db, notice, tables } = catalog([storedRow("f", "forecasted")]);
    const r = await syncSimplerGrantsToSupabase(db, client, quick);
    expect(notice("f")).toMatchObject({ id: "stored-f", status: "posted", forecasted: false });
    expect(tables.funding_opportunities).toHaveLength(1);
    expect(r.reconciliation).toMatchObject({ opened: 1, added: 0 });
    expect(tables.funding_source_events).toEqual([expect.objectContaining({ opportunity_id: "stored-f", kind: "status", from_status: "forecasted", to_status: "posted" })]);
  });

  it("records an amended deadline", async () => {
    const { client } = source([hit("a", "posted", { close: "2027-04-15", updated: "2026-12-23T15:00:00Z" })]);
    const { db, notice, tables } = catalog([storedRow("a", "posted")]);
    const r = await syncSimplerGrantsToSupabase(db, client, quick);
    expect(notice("a")).toMatchObject({ close_date: "2027-04-15", status: "posted" });
    expect(r.reconciliation).toMatchObject({ updated: 1, deadlineChanged: 1 });
    expect(tables.funding_source_events[0]).toMatchObject({ kind: "updated", details: { close_date: { from: "2027-03-01", to: "2027-04-15" } } });
  });

  it("stores what the source says about a notice that left its listings: closed, archived, or removed", async () => {
    const { client } = source([hit("live", "posted"), hit("shut", "closed", { close: "2026-12-07" }), hit("old", "archived"), hit("blank", null)]);
    const { db, notice, tables } = catalog([storedRow("live", "posted"), storedRow("shut", "posted", { close_date: "2029-05-25" }), storedRow("old", "forecasted"), storedRow("blank", "posted"), storedRow("gone", "posted")]);
    const r = await syncSimplerGrantsToSupabase(db, client, quick);

    // The source's final record is stored for a closed or archived notice, so a stale deadline cannot keep it looking open.
    expect(notice("shut")).toMatchObject({ id: "stored-shut", status: "closed", close_date: "2026-12-07", forecasted: false });
    expect(notice("old")).toMatchObject({ id: "stored-old", status: "archived", forecasted: false });
    // Nothing to store for a record the source no longer publishes: only its status moves.
    expect(notice("gone")).toMatchObject({ id: "stored-gone", status: "removed", title: "Notice gone", close_date: "2027-03-01" });
    // The same when the source still answers for the id and has nothing published under it: the stored record stays whole.
    expect(notice("blank")).toMatchObject({ id: "stored-blank", status: "removed", title: "Notice blank", close_date: "2027-03-01", forecasted: false });
    // Nothing is deleted.
    expect(tables.funding_opportunities).toHaveLength(5);
    expect(r.reconciliation).toMatchObject({ state: "complete", absent: 4, closed: 1, archived: 1, removed: 2, unresolved: 0, parity: true, prospera: { posted: 1, forecasted: 0, closed: 1, archived: 1, removed: 2, other: 0 } });
    expect(tables.funding_source_events.map((e) => `${e.from_status}>${e.to_status}`).sort()).toEqual(["forecasted>archived", "posted>closed", "posted>removed", "posted>removed"]);
    expect(notice("live")!.source_status_checked_at).toBeTruthy();
    expect(notice("gone")!.source_status_checked_at).toBeTruthy();
  });

  it("lists a notice again when the source brings it back", async () => {
    const { client } = source([hit("back", "posted")]);
    const { db, notice } = catalog([storedRow("back", "archived")]);
    const r = await syncSimplerGrantsToSupabase(db, client, quick);
    expect(notice("back")).toMatchObject({ id: "stored-back", status: "posted" });
    expect(r.reconciliation.reappeared).toBe(1);
  });

  it("retires nothing when a page of the listing fails", async () => {
    const records = [...ids(150, "p").map((id) => hit(id, "posted")), hit("f1", "forecasted")];
    const { client, calls } = source(records, { search: (body) => { if (body.pagination.page_offset === 2) throw new Error("Simpler search failed: 502"); } });
    const { db, notice } = catalog([storedRow("p0149", "posted"), storedRow("shut", "posted")]);
    const r = await syncSimplerGrantsToSupabase(db, client, quick);
    // p0149 is on the page that failed; "shut" really is gone. Neither is touched, because an incomplete answer proves nothing.
    expect(notice("p0149")).toMatchObject({ status: "posted" });
    expect(notice("shut")).toMatchObject({ status: "posted" });
    expect(calls.detail).toEqual([]);
    expect(r.reconciliation).toMatchObject({ state: "skipped", listingComplete: false, parity: null, closed: 0, removed: 0 });
    expect(r.reconciliation.reason).toMatch(/did not arrive whole/);
    // What did arrive is still written.
    expect(r.upserted).toBe(101);
    expect(notice("p0000")).toBeTruthy();
  });

  it("retires nothing when the source's answer is short of its own total", async () => {
    const { client } = source([hit("a", "posted"), hit("b", "posted")], { hide: new Set(["b"]) });
    const { db, notice } = catalog([storedRow("a", "posted"), storedRow("b", "posted")]);
    const r = await syncSimplerGrantsToSupabase(db, client, quick);
    expect(notice("b")).toMatchObject({ status: "posted" });
    expect(r.reconciliation.state).toBe("skipped");
  });

  it("retires nothing when a write to the catalog fails", async () => {
    const { client, calls } = source([hit("a", "posted")]);
    const { db, notice, tables } = catalog([storedRow("a", "posted"), storedRow("gone", "posted")], { failUpsert: true });
    const r = await syncSimplerGrantsToSupabase(db, client, quick);
    expect(notice("gone")).toMatchObject({ status: "posted" });
    expect(calls.detail).toEqual([]);
    expect(r.reconciliation.state).toBe("skipped");
    expect(tables.funding_source_events).toEqual([]);
  });

  it("retires nothing when the stored catalog cannot be read", async () => {
    const { client } = source([hit("a", "posted")]);
    const { db, notice, writes, tables } = catalog([storedRow("gone", "posted")], { failRead: true });
    const r = await syncSimplerGrantsToSupabase(db, client, quick);
    expect(notice("gone")).toMatchObject({ status: "posted" });
    expect(r.reconciliation).toMatchObject({ state: "skipped", added: 0 });
    expect(r.reconciliation.reason).toMatch(/could not be read/);
    // Nothing is written blind: a notice already stored would otherwise be recorded as new and lose what other jobs stored on it.
    expect(writes).toEqual([]);
    expect(tables.funding_source_events).toEqual([]);
    expect(r.upserted).toBe(0);
  });

  it("still stores what the source lists on a database without the reconciliation columns, and retires nothing", async () => {
    const { client, calls } = source([hit("a", "posted"), hit("new", "forecasted")]);
    const { db, notice, tables } = catalog([storedRow("a", "posted"), storedRow("gone", "posted")], { noMigration: true });
    const r = await syncSimplerGrantsToSupabase(db, client, quick);
    expect(r.upserted).toBe(2);
    expect(notice("new")).toMatchObject({ status: "forecasted" });
    expect(notice("new")).not.toHaveProperty("source_last_seen_at");
    expect(notice("gone")).toMatchObject({ status: "posted" });
    expect(calls.detail).toEqual([]);
    expect(r.reconciliation.state).toBe("skipped");
    expect(r.reconciliation.reason).toMatch(/migration has not been applied/);
    expect(r.errors).toEqual([]);
    expect(tables.funding_source_events).toEqual([]);
  });

  it("records each change as it lands, so a failure later in the run leaves none unrecorded", async () => {
    const { client } = source([hit("a", "posted"), hit("new", "posted"), hit("shut", "closed")]);
    const { db, tables, notice } = catalog([storedRow("a", "posted"), storedRow("shut", "posted"), storedRow("gone", "posted")]);
    // The write that marks a notice removed fails; the new notice and the closed one have already landed.
    const real = db.from.bind(db);
    (db as unknown as { from: (t: string) => unknown }).from = (t: string) => {
      const q = real(t) as unknown as Record<string, (...a: unknown[]) => unknown>;
      const update = q.update!;
      q.update = (...a: unknown[]) => { update(...a); return { in: () => Promise.resolve({ data: null, error: { message: "statement timeout" } }) }; };
      return q;
    };
    const r = await syncSimplerGrantsToSupabase(db, client, quick);
    expect(tables.funding_source_events.map((e) => `${e.kind}:${e.to_status}`).sort()).toEqual(["added:posted", "status:closed"]);
    expect(notice("gone")).toMatchObject({ status: "posted" });
    expect(r.reconciliation).toMatchObject({ state: "partial", closed: 1, removed: 0, unresolved: 1 });
  });

  it("says when its listing was taken, for the monitoring page to compare against", async () => {
    const { client } = source([hit("a", "posted")]);
    const { db, notice } = catalog([storedRow("a", "posted")]);
    const r = await syncSimplerGrantsToSupabase(db, client, quick);
    expect(r.reconciliation.listedAt).toBe(notice("a")!.source_last_seen_at);
  });

  it("holds an unusually large batch for a person, then applies it when allowed", async () => {
    const { client, calls } = source([hit("live", "posted")]);
    const seed = [storedRow("live", "posted"), ...ids(151, "x").map((id) => storedRow(id, "posted"))];
    const { db, notice } = catalog(seed);
    const held = await syncSimplerGrantsToSupabase(db, client, quick);
    expect(held.reconciliation).toMatchObject({ state: "held", absent: 151, removed: 0, parity: false });
    expect(held.reconciliation.reason).toMatch(/151 stored notices are no longer in the source's listings/);
    expect(notice("x0000")).toMatchObject({ status: "posted" });
    expect(calls.detail).toEqual([]);

    const applied = await syncSimplerGrantsToSupabase(db, client, { ...quick, allowLargeChange: true });
    expect(applied.reconciliation).toMatchObject({ state: "complete", removed: 151, parity: true });
    expect(notice("x0000")).toMatchObject({ status: "removed" });
  });

  it("leaves a notice it could not ask about as it was, and settles it on a later run", async () => {
    let down = true;
    const { client } = source([hit("live", "posted"), hit("shut", "closed")], { detail: (id) => { if (down && id === "shut") throw new SimplerHttpError(503, "try later"); } });
    const { db, notice } = catalog([storedRow("live", "posted"), storedRow("shut", "posted")]);
    const first = await syncSimplerGrantsToSupabase(db, client, quick);
    expect(first.reconciliation).toMatchObject({ state: "partial", unresolved: 1, closed: 0, parity: false });
    expect(notice("shut")).toMatchObject({ status: "posted" });
    down = false;
    const second = await syncSimplerGrantsToSupabase(db, client, quick);
    expect(second.reconciliation).toMatchObject({ state: "complete", closed: 1, parity: true });
    expect(notice("shut")).toMatchObject({ status: "closed" });
  });

  it("does not retire a notice the source still reports as current when asked directly", async () => {
    // Present in the source, missing from one listing read: a notice that changed status between the two reads.
    const { client } = source([hit("live", "posted"), hit("flip", "forecasted")], { hide: new Set(["flip"]) });
    const { db, notice } = catalog([storedRow("live", "posted"), storedRow("flip", "posted")]);
    const r = await syncSimplerGrantsToSupabase(db, client, quick);
    // The forecast listing came up one short, so the run is not whole and nothing is retired.
    expect(notice("flip")).toMatchObject({ status: "posted" });
    expect(r.reconciliation.state).toBe("skipped");
  });

  it("writes nothing in a dry run, and still says what it would do", async () => {
    const { client } = source([hit("live", "posted"), hit("new", "posted"), hit("shut", "closed")]);
    const { db, writes, notice } = catalog([storedRow("live", "posted"), storedRow("shut", "posted"), storedRow("gone", "forecasted")]);
    const r = await syncSimplerGrantsToSupabase(db, client, { ...quick, dryRun: true });
    expect(writes).toEqual([]);
    expect(notice("shut")).toMatchObject({ status: "posted" });
    expect(r.reconciliation).toMatchObject({ dryRun: true, state: "complete", added: 1, closed: 1, removed: 1, parity: true, prospera: { posted: 2, forecasted: 0, closed: 1, archived: 0, removed: 1, other: 0 } });
    expect(r.changes).toHaveLength(3);
  });

  it("is quiet on a night when nothing changed", async () => {
    const { client, calls } = source([hit("a", "posted"), hit("f", "forecasted")]);
    const { db, tables } = catalog([storedRow("a", "posted"), storedRow("f", "forecasted")]);
    const r = await syncSimplerGrantsToSupabase(db, client, quick);
    expect(r.reconciliation).toMatchObject({ state: "complete", added: 0, updated: 0, absent: 0, parity: true });
    expect(tables.funding_source_events).toEqual([]);
    expect(calls.detail).toEqual([]);
    expect(syncSummary(r)).toBe("2 listed · catalog matches the source");
  });

  it("says in one line what a busy night did", async () => {
    const { client } = source([hit("new", "posted"), hit("f", "posted", { updated: "2026-12-20T00:00:00Z" }), hit("shut", "closed")]);
    const { db } = catalog([storedRow("f", "forecasted"), storedRow("shut", "posted"), storedRow("gone", "posted")]);
    const r = await syncSimplerGrantsToSupabase(db, client, quick);
    expect(syncSummary(r)).toBe("2 listed · 1 new · 1 forecast opened · 2 no longer current (1 closed, 1 removed) · catalog matches the source");
  });
});
