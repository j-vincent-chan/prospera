/**
 * Data sources: how the stored catalog stands against Simpler.Grants.gov.
 *
 * Everything an admin needs to see a discrepancy and find its cause without
 * opening the database:
 *
 *   - the source's counts by status, from the last run whose listing arrived
 *     whole, beside the catalog's counts by source status, counted now;
 *   - what the last run added, changed and retired;
 *   - whether a run is holding changes, could not settle some, or could not
 *     reconcile at all, and why;
 *   - the notices behind each number: the ones the sponsor lists as open
 *     that Prospera cannot call actionable (dates to check, no date ahead),
 *     the ones still stored as current that the last full listing did not
 *     hold, and the recent changes themselves.
 *
 * `buildCatalogSyncHealth` is pure. `loadCatalogSyncHealth` does the reads,
 * and returns null where the reconciliation columns are not there yet.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { reasonWords } from "@/lib/funding-opportunities/source-status";
import type { ReconciliationReport, StatusCounts } from "@/lib/services/simpler-grants-reconcile";

export type SyncLog = { id: string; status: string; message: string | null; details: Record<string, unknown> | null; started_at: string; finished_at: string | null };

export type NoticeLine = { id: string; number: string | null; title: string; agency: string | null; /** Why it is in this list. */ detail: string | null };

export type ChangeLine = NoticeLine & { at: string; /** "Forecast → Open", "New", "Deadline Jan 21 → Jan 28". */ what: string };

export type CatalogList = { key: "verify" | "not_actionable" | "stale"; title: string; note: string; total: number; rows: NoticeLine[] };

export type CatalogSyncHealth = {
  /** The latest run that reported a reconciliation, whatever its outcome. */
  lastRun: { at: string; state: ReconciliationReport["state"]; reason: string | null; report: ReconciliationReport; errors: string[]; errorCount: number } | null;
  /** When the catalog was last reconciled in full: the listing whole and every absent notice settled. */
  lastReconciledAt: string | null;
  /** The source's counts, from the last run whose listing arrived whole, and when that was. */
  upstream: { posted: number | null; forecasted: number | null; at: string | null };
  /** The catalog by source status, counted now. */
  catalog: StatusCounts;
  /** Whether the catalog's open and forecast counts equal the source's. */
  parity: "match" | "mismatch" | "unknown";
  /** Of the notices the sponsor lists as open. */
  open: { actionable: number; verify: number; notActionable: number };
  /** What needs a person, most serious first. */
  attention: Array<{ tone: "bad" | "warn"; text: string; action: "apply_held" | null }>;
  lists: CatalogList[];
  changes: { days: number; total: number; rows: ChangeLine[] };
};

export const LIST_LIMIT = 200;
export const CHANGE_DAYS = 7;
const CHANGE_LIMIT = 200;

const n = (value: number) => value.toLocaleString("en-US");
const plural = (count: number, one: string, many: string) => `${n(count)} ${count === 1 ? one : many}`;

/** Pure. The reconciliation a log row carries, when it carries one. */
export function reportOf(log: SyncLog): ReconciliationReport | null {
  const r = log.details?.reconciliation as ReconciliationReport | undefined;
  return r && typeof r === "object" && typeof r.state === "string" ? r : null;
}

const STATUS_WORD: Record<string, string> = { posted: "Open", forecasted: "Forecast", closed: "Closed", archived: "Archived", removed: "Removed" };
const shortDay = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "none");

/** Pure. One recorded change in words. */
export function changeWords(event: { kind: string; from_status: string | null; to_status: string | null; details: Record<string, unknown> | null }): string {
  if (event.kind === "added") return `New · ${STATUS_WORD[event.to_status ?? ""] ?? "listed"}`;
  if (event.kind === "updated") {
    const moved = event.details?.close_date as { from: string | null; to: string | null } | undefined;
    return moved ? `Deadline ${shortDay(moved.from)} → ${shortDay(moved.to)}` : "Revised by the sponsor";
  }
  return `${STATUS_WORD[event.from_status ?? ""] ?? "Unknown"} → ${STATUS_WORD[event.to_status ?? ""] ?? "Unknown"}`;
}

export type CatalogSyncInput = {
  /** Simpler sync runs, newest first. */
  logs: SyncLog[];
  catalog: StatusCounts;
  open: CatalogSyncHealth["open"];
  lists: CatalogList[];
  changes: CatalogSyncHealth["changes"];
  /** For "hours since": the time now. */
  now: number;
};

/** Pure. */
export function buildCatalogSyncHealth(input: CatalogSyncInput): CatalogSyncHealth {
  const finished = input.logs.filter((l) => l.status !== "started");
  const withReport = finished.map((l) => ({ log: l, report: reportOf(l) })).filter((x): x is { log: SyncLog; report: ReconciliationReport } => x.report != null && !x.report.dryRun);
  const latest = withReport[0] ?? null;
  const whole = withReport.find((x) => x.report.listingComplete) ?? null;
  const reconciled = withReport.find((x) => x.report.state === "complete") ?? null;
  const at = (l: SyncLog) => l.finished_at ?? l.started_at;

  const upstream = { posted: whole?.report.upstream.posted ?? null, forecasted: whole?.report.upstream.forecasted ?? null, at: whole ? at(whole.log) : null };
  const parity: CatalogSyncHealth["parity"] = upstream.posted == null || upstream.forecasted == null ? "unknown" : upstream.posted === input.catalog.posted && upstream.forecasted === input.catalog.forecasted ? "match" : "mismatch";

  const attention: CatalogSyncHealth["attention"] = [];
  if (!latest) attention.push({ tone: "warn", text: "No reconciliation has run yet. The catalog's statuses have not been checked against the source.", action: null });
  else {
    const r = latest.report;
    if (r.state === "skipped") attention.push({ tone: "bad", text: `The last run could not reconcile statuses. ${r.reason ?? ""}`.trim(), action: null });
    if (r.state === "held") attention.push({ tone: "warn", text: r.reason ?? `${n(r.absent)} changes are held for an admin.`, action: "apply_held" });
    if (r.state === "partial") attention.push({ tone: "warn", text: r.reason ?? `${n(r.unresolved)} notices could not be settled.`, action: null });
    if (r.stillActive > 0) attention.push({ tone: "warn", text: `${plural(r.stillActive, "notice was", "notices were")} missing from the source's listing but reported as current when asked about directly. Left as ${r.stillActive === 1 ? "it was" : "they were"}; checked again next run.`, action: null });
  }
  if (parity === "mismatch") {
    const gap = (label: string, source: number, ours: number) => (source === ours ? null : `${label}: the source has ${n(source)}, the catalog ${n(ours)}`);
    const parts = [gap("Open", upstream.posted!, input.catalog.posted), gap("Forecast", upstream.forecasted!, input.catalog.forecasted)].filter(Boolean);
    // A held or partial run already explains the gap; say it once more only when nothing else does.
    if (!latest || latest.report.state === "complete") attention.push({ tone: "bad", text: `The catalog does not match the source. ${parts.join("; ")}. The lists below show which notices differ.`, action: null });
  }
  if (reconciled && input.now - Date.parse(at(reconciled.log)) > 48 * 3_600_000) attention.push({ tone: "warn", text: `The last full reconciliation was ${Math.floor((input.now - Date.parse(at(reconciled.log))) / 3_600_000)} hours ago.`, action: null });
  if (input.catalog.other > 0) attention.push({ tone: "warn", text: `${plural(input.catalog.other, "stored notice has", "stored notices have")} no source status.`, action: null });

  return {
    lastRun: latest ? { at: at(latest.log), state: latest.report.state, reason: latest.report.reason, report: latest.report, errors: ((latest.log.details?.errors as string[] | undefined) ?? []).slice(0, 10), errorCount: Number(latest.log.details?.errorCount ?? ((latest.log.details?.errors as unknown[] | undefined)?.length ?? 0)) } : null,
    lastReconciledAt: reconciled ? at(reconciled.log) : null,
    upstream,
    catalog: input.catalog,
    parity,
    open: input.open,
    attention,
    lists: input.lists,
    changes: input.changes,
  };
}

type CatalogRow = { id: string; opportunity_number: string | null; title: string; agency_code: string | null; window_reason?: string | null; status?: string | null };

const lineOf = (r: CatalogRow, detail: string | null): NoticeLine => ({ id: r.id, number: r.opportunity_number?.trim() || null, title: r.title, agency: r.agency_code?.trim() || null, detail });

const SOURCE = "simpler_grants";
const LIST_COLUMNS = "id, opportunity_number, title, agency_code, window_reason, status";

/**
 * The reads behind the panel. Null when the reconciliation columns are not in
 * the database yet (the migration has not been applied), so the page can say
 * that and nothing else.
 */
export async function loadCatalogSyncHealth(db: SupabaseClient, logs: SyncLog[], now = Date.now()): Promise<CatalogSyncHealth | null> {
  const head = (table: string) => db.from(table).select("id", { count: "exact", head: true }).eq("source_system", SOURCE);
  const words = ["posted", "forecasted", "closed", "archived", "removed"] as const;
  const whole = logs.find((l) => l.status !== "started" && reportOf(l)?.listingComplete && !reportOf(l)?.dryRun) ?? null;
  const since = new Date(now - CHANGE_DAYS * 86_400_000).toISOString();

  const [total, counts, actionable, verifyRows, idleRows, staleRows, events, eventCount] = await Promise.all([
    head("funding_opportunities"),
    Promise.all(words.map((w) => head("funding_opportunities").eq("status", w))),
    head("funding_catalog").eq("status", "posted").eq("availability", "open"),
    db.from("funding_catalog").select(LIST_COLUMNS, { count: "exact" }).eq("source_system", SOURCE).eq("status", "posted").eq("availability", "review").order("agency_code", { ascending: true }).order("opportunity_number", { ascending: true }).limit(LIST_LIMIT),
    db.from("funding_catalog").select(LIST_COLUMNS, { count: "exact" }).eq("source_system", SOURCE).eq("status", "posted").eq("availability", "closed").order("agency_code", { ascending: true }).order("opportunity_number", { ascending: true }).limit(LIST_LIMIT),
    // Stored as current, and not in the last listing that arrived whole: held, unsettled, or changed since.
    whole
      ? db.from("funding_opportunities").select(`${LIST_COLUMNS.replace(", window_reason", "")}, source_last_seen_at`, { count: "exact" }).eq("source_system", SOURCE).in("status", ["posted", "forecasted"]).or(`source_last_seen_at.is.null,source_last_seen_at.lt.${reportOf(whole)?.listedAt ?? whole.started_at}`).order("agency_code", { ascending: true }).limit(LIST_LIMIT)
      : db.from("funding_opportunities").select("source_last_seen_at", { count: "exact", head: true }).limit(1),
    db.from("funding_source_events").select("kind, from_status, to_status, details, created_at, funding_opportunities(id, opportunity_number, title, agency_code)").gte("created_at", since).order("created_at", { ascending: false }).limit(CHANGE_LIMIT),
    db.from("funding_source_events").select("id", { count: "exact", head: true }).gte("created_at", since),
  ]);

  // The columns and the table arrive together, in one migration. Without them there is nothing to report.
  if (staleRows.error || events.error) return null;
  if (total.error || counts.some((c) => c.error)) return null;

  const catalog = { posted: 0, forecasted: 0, closed: 0, archived: 0, removed: 0, other: 0 } as StatusCounts;
  words.forEach((w, i) => (catalog[w] = counts[i]!.count ?? 0));
  catalog.other = Math.max(0, (total.count ?? 0) - words.reduce((sum, w) => sum + catalog[w], 0));

  const verify = (verifyRows.data ?? []) as unknown as CatalogRow[];
  const idle = (idleRows.data ?? []) as unknown as CatalogRow[];
  const stale = whole ? ((staleRows.data ?? []) as unknown as Array<CatalogRow & { source_last_seen_at: string | null }>) : [];
  const staleTotal = whole ? (staleRows.count ?? stale.length) : 0;

  const lists: CatalogList[] = [
    { key: "stale", title: "Stored as current, not in the source's last full listing", note: "Each is asked about by id on the next run and takes the status the source gives. A notice stays here when a run was held or could not settle it.", total: staleTotal, rows: stale.map((r) => lineOf(r, `${STATUS_WORD[r.status ?? ""] ?? "No status"} · ${r.source_last_seen_at ? `last listed ${shortDay(r.source_last_seen_at)}` : "never seen by a reconciling run"}`)) },
    { key: "verify", title: "Listed as open, dates need checking", note: "The sponsor lists these as open. Prospera cannot name a date to work to, so they are in the catalog and searchable, are not assessed, and are not offered for outreach until the dates are settled.", total: verifyRows.count ?? verify.length, rows: verify.map((r) => lineOf(r, reasonWords(r.window_reason))) },
    { key: "not_actionable", title: "Listed as open, nothing to apply to now", note: "The sponsor lists these as open, and its own dates or documents say nothing can be sent in. They stay in the catalog with the reason shown.", total: idleRows.count ?? idle.length, rows: idle.map((r) => lineOf(r, reasonWords(r.window_reason))) },
  ];

  type EventRow = { kind: string; from_status: string | null; to_status: string | null; details: Record<string, unknown> | null; created_at: string; funding_opportunities: CatalogRow | CatalogRow[] | null };
  const changeRows: ChangeLine[] = ((events.data ?? []) as unknown as EventRow[]).flatMap((e) => {
    const notice = Array.isArray(e.funding_opportunities) ? e.funding_opportunities[0] : e.funding_opportunities;
    return notice ? [{ ...lineOf(notice, null), at: e.created_at, what: changeWords(e) }] : [];
  });

  const openTotal = catalog.posted;
  const verifyTotal = verifyRows.count ?? verify.length;
  const idleTotal = idleRows.count ?? idle.length;
  return buildCatalogSyncHealth({
    logs,
    catalog,
    open: { actionable: actionable.count ?? Math.max(0, openTotal - verifyTotal - idleTotal), verify: verifyTotal, notActionable: idleTotal },
    lists,
    changes: { days: CHANGE_DAYS, total: eventCount.count ?? changeRows.length, rows: changeRows },
    now,
  });
}
