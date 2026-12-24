import { describe, expect, it } from "vitest";
import { buildCatalogSyncHealth, changeWords, reportOf, type CatalogSyncInput, type SyncLog } from "@/lib/data-sources/catalog-sync";
import type { ReconciliationReport, StatusCounts } from "@/lib/services/simpler-grants-reconcile";

const NOW = Date.parse("2027-01-12T09:10:00Z");
const counts = (over: Partial<StatusCounts> = {}): StatusCounts => ({ posted: 803, forecasted: 549, closed: 730, archived: 1496, removed: 212, other: 0, ...over });

const report = (over: Partial<ReconciliationReport> = {}): ReconciliationReport => ({
  state: "complete",
  reason: null,
  dryRun: false,
  upstream: { posted: 803, forecasted: 549 },
  listingComplete: true,
  added: 3,
  opened: 2,
  reappeared: 0,
  updated: 9,
  deadlineChanged: 5,
  absent: 4,
  closed: 2,
  archived: 1,
  removed: 1,
  stillActive: 0,
  unresolved: 0,
  prospera: counts(),
  parity: true,
  ...over,
});

const log = (id: string, hoursAgo: number, r: ReconciliationReport | null, over: Partial<SyncLog> = {}): SyncLog => {
  const at = new Date(NOW - hoursAgo * 3_600_000).toISOString();
  return { id, status: "success", message: null, details: r ? { reconciliation: r, errors: [], errorCount: 0 } : { upserted: 1352 }, started_at: at, finished_at: at, ...over };
};

const input = (over: Partial<CatalogSyncInput> = {}): CatalogSyncInput => ({
  logs: [log("a", 1, report())],
  catalog: counts(),
  open: { actionable: 713, verify: 41, notActionable: 49 },
  lists: [],
  changes: { days: 7, total: 0, rows: [] },
  now: NOW,
  ...over,
});

describe("reportOf", () => {
  it("reads the reconciliation a run logged, and nothing from runs that logged none", () => {
    expect(reportOf(log("a", 1, report()))?.state).toBe("complete");
    expect(reportOf(log("b", 1, null))).toBeNull();
    expect(reportOf({ ...log("c", 1, null), details: null })).toBeNull();
  });
});

describe("changeWords", () => {
  it("says what changed in words a reader can act on", () => {
    expect(changeWords({ kind: "added", from_status: null, to_status: "forecasted", details: null })).toBe("New · Forecast");
    expect(changeWords({ kind: "status", from_status: "forecasted", to_status: "posted", details: null })).toBe("Forecast → Open");
    expect(changeWords({ kind: "status", from_status: "posted", to_status: "removed", details: null })).toBe("Open → Removed");
    expect(changeWords({ kind: "updated", from_status: "posted", to_status: "posted", details: { close_date: { from: "2027-01-21", to: "2027-01-28" } } })).toBe("Deadline Jan 21 → Jan 28");
    expect(changeWords({ kind: "updated", from_status: "posted", to_status: "posted", details: { close_date: { from: null, to: "2027-03-02" } } })).toBe("Deadline none → Mar 2");
    expect(changeWords({ kind: "updated", from_status: "posted", to_status: "posted", details: {} })).toBe("Revised by the sponsor");
  });
});

describe("the catalog beside the source", () => {
  it("is quiet when the last run reconciled in full and the counts agree", () => {
    const h = buildCatalogSyncHealth(input());
    expect(h.parity).toBe("match");
    expect(h.attention).toEqual([]);
    expect(h.upstream).toMatchObject({ posted: 803, forecasted: 549 });
    expect(h.lastRun?.state).toBe("complete");
    expect(h.lastReconciledAt).toBe(h.lastRun?.at);
  });

  it("says so before any reconciling run exists, and does not guess at parity", () => {
    const h = buildCatalogSyncHealth(input({ logs: [log("old", 5, null)] }));
    expect(h.parity).toBe("unknown");
    expect(h.lastRun).toBeNull();
    expect(h.attention.map((a) => a.text)).toEqual(["No reconciliation has run yet. The catalog's statuses have not been checked against the source."]);
  });

  it("offers the held changes to an admin, with the run's own reason", () => {
    const held = report({ state: "held", reason: "2,438 notices are no longer listed, more than the 203 an unattended run may retire. Held for an admin.", absent: 2438, closed: 0, archived: 0, removed: 0 });
    const h = buildCatalogSyncHealth(input({ logs: [log("a", 1, held)], catalog: counts({ posted: 3108, forecasted: 682, closed: 0, archived: 0, removed: 0 }) }));
    expect(h.parity).toBe("mismatch");
    // The held run explains the gap; it is said once, with the way to resolve it.
    expect(h.attention).toEqual([{ tone: "warn", text: held.reason, action: "apply_held" }]);
    expect(h.lastReconciledAt).toBeNull();
  });

  it("keeps the source's counts from the last whole listing when the latest run could not read it", () => {
    const skipped = report({ state: "skipped", reason: "The open listing stopped at page 4 of 9.", listingComplete: false, upstream: { posted: 300, forecasted: 549 } });
    const h = buildCatalogSyncHealth(input({ logs: [log("new", 1, skipped, { status: "error" }), log("old", 25, report())] }));
    expect(h.upstream.posted).toBe(803);
    expect(h.parity).toBe("match");
    expect(h.attention).toEqual([{ tone: "bad", text: "The last run could not reconcile statuses. The open listing stopped at page 4 of 9.", action: null }]);
    expect(h.lastRun?.state).toBe("skipped");
    expect(h.lastReconciledAt).toBe(new Date(NOW - 25 * 3_600_000).toISOString());
  });

  it("names the gap when a full reconciliation still leaves the counts apart", () => {
    const h = buildCatalogSyncHealth(input({ catalog: counts({ posted: 805 }) }));
    expect(h.parity).toBe("mismatch");
    expect(h.attention).toEqual([{ tone: "bad", text: "The catalog does not match the source. Open: the source has 803, the catalog 805. The lists below show which notices differ.", action: null }]);
  });

  it("reports notices that could not be settled, and ones the source still calls current", () => {
    const partial = report({ state: "partial", reason: "3 notices could not be checked; they are left as they were.", unresolved: 3, stillActive: 1 });
    const h = buildCatalogSyncHealth(input({ logs: [log("a", 1, partial)], catalog: counts({ posted: 806 }) }));
    expect(h.attention.map((a) => a.text)).toEqual([
      "3 notices could not be checked; they are left as they were.",
      "1 notice was missing from the source's listing but reported as current when asked about directly. Left as it was; checked again next run.",
    ]);
  });

  it("warns when the last full reconciliation is more than two days old", () => {
    const h = buildCatalogSyncHealth(input({ logs: [log("a", 60, report())] }));
    expect(h.attention.map((a) => a.text)).toEqual(["The last full reconciliation was 60 hours ago."]);
  });

  it("ignores dry runs and runs still in flight", () => {
    const h = buildCatalogSyncHealth(input({ logs: [log("dry", 0.5, report({ dryRun: true, upstream: { posted: 1, forecasted: 1 } })), log("going", 0.2, report({ upstream: { posted: 2, forecasted: 2 } }), { status: "started", finished_at: null }), log("a", 1, report())] }));
    expect(h.upstream.posted).toBe(803);
    expect(h.lastRun?.at).toBe(new Date(NOW - 3_600_000).toISOString());
  });

  it("flags stored notices that carry no source status", () => {
    const h = buildCatalogSyncHealth(input({ catalog: counts({ other: 2 }) }));
    expect(h.attention.map((a) => a.text)).toEqual(["2 stored notices have no source status."]);
  });
});
