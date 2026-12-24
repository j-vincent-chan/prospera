import type { SupabaseClient } from "@supabase/supabase-js";
import { SimplerGrantsClient } from "@/lib/ingestion/simpler-grants/client";
import type { SimplerOpportunityHit } from "@/lib/ingestion/simpler-grants/types";
import { extractOpportunityFeatures } from "@/lib/funding-opportunities/extract-opportunity-features";
import { normalizeAgencyDisplayName } from "@/lib/funding-opportunities/agency-display";
import { buildRdSignalColumns } from "@/lib/funding-opportunities/rd-signals";
import { coerceDateString } from "@/lib/formatting/coerce-plain-text";
import { sourceUpdatedAt } from "@/lib/ingestion/simpler-grants/timestamps";
import { agencyContactFromRaw, descriptionFromRaw } from "@/lib/ingestion/simpler-grants/fields";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { runWorkerPool } from "@/lib/utils/async-rate-limiter";
import {
  absentFromListing,
  changeFor,
  countByStatus,
  deactivationGuard,
  listAllByStatus,
  resolveAbsent,
  summarizeChanges,
  type CatalogChange,
  type ListedStatus,
  type Listing,
  type ReconciliationReport,
  type Resolution,
  type StatusCounts,
  type StoredNotice,
} from "@/lib/services/simpler-grants-reconcile";

/** Default maximum opportunities fetched per sync (pages × page_size, capped by this) */
export const DEFAULT_MAX_NOFOS_PER_SYNC = 5000;

export type SimplerSyncParams = {
  /** Records asked for in one request (1–100). */
  pageSize?: number;
  /** Upper bound on opportunities to pull this run (default 5000). A run cut short by it never retires a stored notice. */
  maxNofosPerRun?: number;
  /** Include forecasted + posted opportunities (excludes closed/archived in the request). */
  includeForecasted?: boolean;
  /**
   * When true (default), each search hit is merged with `GET /v1/opportunities/{id}` so dates,
   * instruments, applicant types, and award bounds match the detail payload. Search-only rows are
   * often incomplete. Set false to skip extra requests (faster; thinner rows).
   */
  enrichWithDetailFetch?: boolean;
  /** The sync log row this run writes under, stamped on every change it records. */
  runId?: string | null;
  /** Work everything out and write nothing. */
  dryRun?: boolean;
  /**
   * Let a run retire more notices than the usual limit. Off by default: an
   * unusually large number of notices leaving the source's listings at once
   * is held for a person to confirm (Data sources, "Apply held changes").
   */
  allowLargeChange?: boolean;
  /** Stop asking Simpler about absent notices after this long; the rest wait for the next run. */
  statusCheckBudgetMs?: number;
  /**
   * How long the whole run may take before it stops asking about absent
   * notices. Defaults to four minutes, inside the five a cron function is
   * given. A script with no such limit can pass more.
   */
  runBudgetMs?: number;
};

export type SimplerSyncResult = {
  pagesFetched: number;
  upserted: number;
  skippedClosed: number;
  /** Reserved for future “locked row” logic; always 0 after legacy matches removal. */
  skippedLocked: number;
  /** How many current notices the source reported, open and forecast together, when the listing arrived whole. */
  apiTotalRecords: number | null;
  apiTotalPages: number | null;
  errors: string[];
  /** What the run found when it compared the source's full listing with the stored catalog. */
  reconciliation: ReconciliationReport;
  /** Every change the run made (in a dry run: would make). Not kept in the sync log; `funding_source_events` holds them. */
  changes: CatalogChange[];
  /** Whether the database has the reconciliation columns. Without them notices are stored and no status is reconciled. */
  migrated: boolean;
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Overlay detail GET onto search hit so nested objects (e.g. `dates`) and missing top-level keys fill in. */
export function mergeHitWithDetail(
  hit: SimplerOpportunityHit,
  detail: SimplerOpportunityHit
): Record<string, unknown> {
  const base = { ...(hit as unknown as Record<string, unknown>) };
  const overlay = detail as unknown as Record<string, unknown>;
  for (const key of Object.keys(overlay)) {
    const next = overlay[key];
    if (next === undefined) continue;
    const prev = base[key];
    if (isPlainRecord(next) && isPlainRecord(prev)) {
      base[key] = { ...prev, ...next };
    } else {
      base[key] = next;
    }
  }
  return base;
}

function firstStringish(...vals: unknown[]): string | null {
  for (const v of vals) {
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return null;
}

/** Simpler API nests dates, instruments, applicants, and award bounds on `summary` (object). */
function opportunitySummary(
  raw: Record<string, unknown>,
  hit: SimplerOpportunityHit
): Record<string, unknown> | null {
  const s = raw.summary ?? (hit as unknown as Record<string, unknown>).summary;
  if (s && typeof s === "object" && !Array.isArray(s)) {
    return s as Record<string, unknown>;
  }
  return null;
}

/** Join funding instrument(s) from string, string[], or {code|name|label}[] payloads. */
function normalizeInstrumentList(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v === "string" && v.trim()) return v.trim();
  if (!Array.isArray(v) || v.length === 0) return null;
  const parts: string[] = [];
  for (const item of v) {
    if (typeof item === "string" && item.trim()) {
      parts.push(item.trim());
      continue;
    }
    if (item && typeof item === "object") {
      const o = item as Record<string, unknown>;
      const s = firstStringish(
        o.code,
        o.name,
        o.label,
        o.funding_instrument,
        o.fundingInstrument,
        o.type,
        o.value
      );
      if (s) parts.push(s);
    }
  }
  return parts.length ? parts.join(", ") : null;
}

function resolveFundingInstrument(hit: SimplerOpportunityHit, raw: Record<string, unknown>): string | null {
  const sm = opportunitySummary(raw, hit);
  const fromSummary =
    normalizeInstrumentList(sm?.funding_instruments) ??
    normalizeInstrumentList(sm?.fundingInstrument) ??
    firstStringish(sm?.funding_instrument as unknown);
  if (fromSummary) return fromSummary;
  const direct = firstStringish(
    hit.funding_instrument,
    raw.funding_instrument,
    raw.fundingInstrument,
    raw.primary_funding_instrument,
    raw.primaryFundingInstrument
  );
  if (direct) return direct;
  const fromArrays =
    normalizeInstrumentList(raw.funding_instruments) ??
    normalizeInstrumentList(hit.funding_instruments) ??
    normalizeInstrumentList(raw.opportunity_funding_instruments) ??
    normalizeInstrumentList(raw.opportunityFundingInstruments);
  if (fromArrays) return fromArrays;
  const inner = raw.opportunity ?? raw.data ?? raw.opportunity_details ?? raw.opportunityDetails;
  if (inner && typeof inner === "object" && !Array.isArray(inner)) {
    const n = inner as Record<string, unknown>;
    const nested = firstStringish(n.funding_instrument, n.fundingInstrument, n.primary_funding_instrument);
    if (nested) return nested;
    const arr =
      normalizeInstrumentList(n.funding_instruments) ?? normalizeInstrumentList(n.opportunity_funding_instruments);
    if (arr) return arr;
  }
  return null;
}

function coerceCategorySlug(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return firstStringish(o.slug, o.code, o.name, o.label, o.value, o.funding_category, o.fundingCategory);
  }
  return null;
}

function resolveFundingCategory(hit: SimplerOpportunityHit, raw: Record<string, unknown>): string | null {
  const sm = opportunitySummary(raw, hit);
  const singles: unknown[] = [
    sm?.funding_category,
    sm?.category,
    hit.funding_category,
    hit.category,
    raw.funding_category,
    raw.fundingCategory,
    raw.category,
    raw.opportunity_category,
    raw.opportunityCategory,
    raw.cfda_number,
    raw.cfdaNumber,
  ];
  for (const s of singles) {
    const t = coerceCategorySlug(s);
    if (t) return t;
  }
  const multi =
    sm?.funding_categories ??
    sm?.fundingCategories ??
    raw.funding_categories ??
    raw.fundingCategories ??
    hit.funding_categories;
  if (Array.isArray(multi) && multi.length > 0) {
    const parts = multi.map((x) => coerceCategorySlug(x)).filter((x): x is string => !!x);
    if (parts.length) return parts.join(", ");
  }
  const inner = raw.opportunity ?? raw.data ?? raw.opportunity_details ?? raw.opportunityDetails;
  if (inner && typeof inner === "object" && !Array.isArray(inner)) {
    const n = inner as Record<string, unknown>;
    const nested = coerceCategorySlug(n.funding_category ?? n.fundingCategory ?? n.category);
    if (nested) return nested;
  }
  return null;
}

/** JSONB-friendly list of applicant type codes/labels. */
function normalizeApplicantTypesForDb(v: unknown): unknown | null {
  if (v == null) return null;
  if (typeof v === "string") {
    const t = v.trim();
    return t ? [t] : null;
  }
  if (!Array.isArray(v) || v.length === 0) return null;
  const out: string[] = [];
  for (const item of v) {
    if (typeof item === "string" && item.trim()) {
      out.push(item.trim());
      continue;
    }
    if (item && typeof item === "object") {
      const o = item as Record<string, unknown>;
      const s = firstStringish(
        o.applicant_type,
        o.applicantType,
        o.code,
        o.name,
        o.label,
        o.description
      );
      if (s) out.push(s);
    }
  }
  return out.length ? out : null;
}

function resolveApplicantTypes(hit: SimplerOpportunityHit, raw: Record<string, unknown>): unknown | null {
  const sm = opportunitySummary(raw, hit);
  const candidates: unknown[] = [
    sm?.applicant_types,
    sm?.applicantTypes,
    hit.applicant_types,
    raw.applicant_types,
    raw.applicantTypes,
    raw.eligible_applicants,
    raw.eligibleApplicants,
    raw.applicant_eligibility,
    raw.applicantEligibility,
  ];
  for (const c of candidates) {
    const n = normalizeApplicantTypesForDb(c);
    if (n != null) return n;
  }
  const inner = raw.opportunity ?? raw.data ?? raw.opportunity_details ?? raw.opportunityDetails;
  if (inner && typeof inner === "object" && !Array.isArray(inner)) {
    const n = inner as Record<string, unknown>;
    const nested = normalizeApplicantTypesForDb(
      n.applicant_types ?? n.applicantTypes ?? n.eligible_applicants ?? n.eligibleApplicants
    );
    if (nested != null) return nested;
  }
  return null;
}

function coerceAwardNumber(v: unknown): number | null {
  if (v == null) return null;
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const t = v.replace(/[$,\s]/g, "").trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function awardBoundsFromNested(v: unknown): { floor: number | null; ceiling: number | null } {
  if (!v || typeof v !== "object") return { floor: null, ceiling: null };
  const o = v as Record<string, unknown>;
  return {
    floor: coerceAwardNumber(
      o.floor ?? o.min ?? o.minimum ?? o.award_floor ?? o.awardFloor ?? o.lower_bound ?? o.lowerBound
    ),
    ceiling: coerceAwardNumber(
      o.ceiling ?? o.max ?? o.maximum ?? o.award_ceiling ?? o.awardCeiling ?? o.upper_bound ?? o.upperBound
    ),
  };
}

function resolveAwardFloor(hit: SimplerOpportunityHit, raw: Record<string, unknown>): number | null {
  const sm = opportunitySummary(raw, hit);
  const candidates: unknown[] = [
    sm?.award_floor,
    sm?.awardFloor,
    hit.award_floor,
    raw.award_floor,
    raw.awardFloor,
    raw.floor_award_amount,
    raw.floorAwardAmount,
    raw.estimated_award_floor,
    raw.estimatedAwardFloor,
    raw.award_floor_amount,
    raw.awardFloorAmount,
  ];
  for (const c of candidates) {
    const n = coerceAwardNumber(c);
    if (n != null) return n;
  }
  for (const key of ["award", "award_amount", "awardAmount", "award_range", "awardRange", "funding"]) {
    const b = awardBoundsFromNested(raw[key]);
    if (b.floor != null) return b.floor;
  }
  const inner = raw.opportunity ?? raw.data ?? raw.opportunity_details ?? raw.opportunityDetails;
  if (inner && typeof inner === "object" && !Array.isArray(inner)) {
    const n = inner as Record<string, unknown>;
    for (const c of [
      n.award_floor,
      n.awardFloor,
      n.floor_award_amount,
      n.floorAwardAmount,
    ]) {
      const x = coerceAwardNumber(c);
      if (x != null) return x;
    }
    const b = awardBoundsFromNested(n.award ?? n.award_amount ?? n.award_range ?? n);
    if (b.floor != null) return b.floor;
  }
  return null;
}

function resolveAwardCeiling(hit: SimplerOpportunityHit, raw: Record<string, unknown>): number | null {
  const sm = opportunitySummary(raw, hit);
  const candidates: unknown[] = [
    sm?.award_ceiling,
    sm?.awardCeiling,
    hit.award_ceiling,
    raw.award_ceiling,
    raw.awardCeiling,
    raw.ceiling_award_amount,
    raw.ceilingAwardAmount,
    raw.estimated_award_ceiling,
    raw.estimatedAwardCeiling,
    raw.award_ceiling_amount,
    raw.awardCeilingAmount,
  ];
  for (const c of candidates) {
    const n = coerceAwardNumber(c);
    if (n != null) return n;
  }
  for (const key of ["award", "award_amount", "awardAmount", "award_range", "awardRange", "funding"]) {
    const b = awardBoundsFromNested(raw[key]);
    if (b.ceiling != null) return b.ceiling;
  }
  const inner = raw.opportunity ?? raw.data ?? raw.opportunity_details ?? raw.opportunityDetails;
  if (inner && typeof inner === "object" && !Array.isArray(inner)) {
    const n = inner as Record<string, unknown>;
    for (const c of [
      n.award_ceiling,
      n.awardCeiling,
      n.ceiling_award_amount,
      n.ceilingAwardAmount,
    ]) {
      const x = coerceAwardNumber(c);
      if (x != null) return x;
    }
    const b = awardBoundsFromNested(n.award ?? n.award_amount ?? n.award_range ?? n);
    if (b.ceiling != null) return b.ceiling;
  }
  return null;
}

/** Grants.gov / Simpler sometimes omit agency_name but still send agency_code (e.g. HHS-NIH-NCI). */
function resolveAgencyLabel(hit: SimplerOpportunityHit): string | null {
  const name = typeof hit.agency_name === "string" ? hit.agency_name.trim() : "";
  if (name) return normalizeAgencyDisplayName(name) ?? name;
  const code = typeof hit.agency_code === "string" ? hit.agency_code.trim() : "";
  if (code) return code;
  return null;
}

/** Posted / open date: Simpler search hits and raw_payload keys vary by notice type. */
function resolvePostedDate(hit: SimplerOpportunityHit, raw: Record<string, unknown>): string | null {
  const r = raw;
  const sm = opportunitySummary(r, hit);
  const dates = r.dates as Record<string, unknown> | undefined;
  const candidates: unknown[] = [
    sm?.post_date,
    sm?.postDate,
    sm?.posted_date,
    sm?.forecasted_post_date,
    sm?.forecastedPostDate,
    hit.post_date,
    r.post_date,
    r.postDate,
    r.open_date,
    r.openDate,
    r.release_date,
    r.releaseDate,
    r.posted_date,
    r.postedDate,
    r.publish_date,
    r.publishDate,
    r.published_date,
    r.publishedDate,
    r.opportunity_posted_date,
    r.opportunityPostedDate,
    r.synopsis_posted_date,
    r.synopsisPostedDate,
    r.forecasted_post_date,
    r.forecastedPostDate,
    hit.forecasted_post_date,
    r.anticipated_post_date,
    r.anticipatedPostDate,
    dates?.post_date,
    dates?.open_date,
    dates?.forecasted_post_date,
    dates?.release_date,
    dates?.posted_date,
    dates?.synopsis_posted_date,
  ];
  for (const c of candidates) {
    const d = coerceDateString(c);
    if (d) return d;
  }
  return null;
}

/** Application deadline / close: Simpler search hits and raw_payload keys vary by notice type. */
function resolveCloseDate(hit: SimplerOpportunityHit, raw: Record<string, unknown>): string | null {
  const r = raw;
  const sm = opportunitySummary(r, hit);
  const dates = r.dates as Record<string, unknown> | undefined;
  const candidates: unknown[] = [
    sm?.close_date,
    sm?.closeDate,
    sm?.application_due_date,
    sm?.forecasted_close_date,
    sm?.forecastedCloseDate,
    hit.close_date,
    r.close_date,
    r.closeDate,
    r.application_due_date,
    r.applicationDueDate,
    r.response_deadline,
    r.due_date,
    r.closing_date,
    r.forecasted_close_date,
    r.forecastedCloseDate,
    hit.forecasted_close_date,
    r.estimated_application_due_date,
    r.estimated_synopsis_close_date,
    r.opportunity_close_date,
    r.latest_close_date,
    r.original_close_date,
    r.synopsis_close_date,
    r.synopsisCloseDate,
    dates?.close_date,
    dates?.application_due_date,
    dates?.forecasted_close_date,
    dates?.synopsis_close_date,
  ];
  for (const c of candidates) {
    const d = coerceDateString(c);
    if (d) return d;
  }
  return null;
}

function descriptionFromHit(hit: SimplerOpportunityHit, raw: Record<string, unknown>): string {
  // `raw` is the hit (or the hit merged with its detail record); the second read only matters when a caller passes them apart.
  return descriptionFromRaw(raw) || descriptionFromRaw(hit as unknown as Record<string, unknown>);
}

/** The stored institute resolution, so a sync without the Guide text cannot demote a Guide-derived answer. */
export type StoredIcResolution = { nih_ic_tokens: string[] | null; nih_ic_source: string | null };

export function hitToFundingRow(hit: SimplerOpportunityHit, raw: Record<string, unknown>, prior: StoredIcResolution | null = null) {
  const title = String(hit.opportunity_title ?? "").trim() || "(untitled)";
  const description = descriptionFromHit(hit, raw);
  const status = hit.opportunity_status ?? null;
  const forecasted = status === "forecasted";

  const posted_date = resolvePostedDate(hit, raw);
  const close_date = resolveCloseDate(hit, raw);

  const rd = buildRdSignalColumns({
    title,
    description,
    opportunity_number: hit.opportunity_number,
    agency: resolveAgencyLabel(hit),
    agency_code: hit.agency_code ?? null,
    // The Guide is not read here (guide_sections stays undefined); the stored Guide answer stands in for it.
    agency_contact_description: agencyContactFromRaw(raw),
    prior: prior ? { tokens: prior.nih_ic_tokens, source: prior.nih_ic_source } : null,
  });

  return {
    source_system: "simpler_grants",
    source_opportunity_id: String(hit.opportunity_id ?? "").trim(),
    opportunity_number: hit.opportunity_number ?? null,
    title,
    agency: resolveAgencyLabel(hit),
    agency_code: hit.agency_code ?? null,
    posted_date,
    close_date,
    forecasted,
    status,
    funding_instrument: resolveFundingInstrument(hit, raw),
    category: resolveFundingCategory(hit, raw),
    applicant_types: resolveApplicantTypes(hit, raw),
    award_floor: resolveAwardFloor(hit, raw),
    award_ceiling: resolveAwardCeiling(hit, raw),
    description,
    raw_payload_json: raw,
    // Simpler's own "last changed" stamp (summary.updated_at on search hits; top-level updated_at on detail
    // records). The NIH Guide sync re-queues on this, never on the trigger-maintained updated_at.
    source_updated_at: sourceUpdatedAt(raw),
    ...rd,
  };
}

function isClosedStatus(status: string | null | undefined): boolean {
  if (!status) return false;
  return status === "closed" || status === "archived";
}

const STORED_COLUMNS = "id, source_opportunity_id, opportunity_number, status, source_updated_at, close_date, nih_ic_tokens, nih_ic_source";
const SOURCE_SYSTEM = "simpler_grants";
/** Rows in one write. A row carries the whole source payload, so batches stay small. */
const WRITE_CHUNK = 50;
const EVENT_CHUNK = 500;
const ID_CHUNK = 200;
/** A cron function is given five minutes. The run stops asking about absent notices at four. */
const RUN_BUDGET_MS = 240_000;
const STATUS_CHECK_BUDGET_MS = 120_000;

/** Every Simpler notice the catalog holds, as far as a run needs it: to tell what is new, what changed, and what has left the source's listings. */
async function loadStoredNotices(supabase: SupabaseClient): Promise<{ stored: StoredNotice[]; error: string | null }> {
  const { data, error, truncated } = await fetchAllRows<StoredNotice>(
    async (from, to) => await supabase.from("funding_opportunities").select(STORED_COLUMNS).eq("source_system", SOURCE_SYSTEM).order("id", { ascending: true }).range(from, to)
  );
  if (error) return { stored: [], error };
  if (truncated) return { stored: [], error: "the stored catalog is larger than one read allows" };
  return { stored: data, error: null };
}

/** The catalog by source status, counted in the database. Null when a count could not be read. */
async function countStored(supabase: SupabaseClient): Promise<StatusCounts | null> {
  const words = ["posted", "forecasted", "closed", "archived", "removed"] as const;
  const head = () => supabase.from("funding_opportunities").select("id", { count: "exact", head: true }).eq("source_system", SOURCE_SYSTEM);
  const [total, ...each] = await Promise.all([head(), ...words.map((w) => head().eq("status", w))]);
  if (total.error || total.count == null || each.some((r) => r.error || r.count == null)) return null;
  const out: StatusCounts = { posted: 0, forecasted: 0, closed: 0, archived: 0, removed: 0, other: 0 };
  words.forEach((w, i) => (out[w] = each[i]!.count ?? 0));
  out.other = total.count - words.reduce((n, w) => n + out[w], 0);
  return out;
}

type FundingRow = ReturnType<typeof hitToFundingRow> & { source_last_seen_at?: string; source_status_checked_at?: string };

/**
 * Sync from Simpler.Grants.gov, then reconcile the stored catalog against it.
 *
 *   1. Read the source's whole listing of open ("posted") and forecast notices,
 *      all agencies, each status on its own, in a stable order.
 *   2. Upsert every listed notice by (source_system, source_opportunity_id),
 *      noting what is new, what changed status (a forecast that opened), and
 *      what the source revised (an amended deadline).
 *   3. When, and only when, the listing arrived whole: take each stored notice
 *      that still says "posted" or "forecasted" and is no longer listed, ask
 *      Simpler about it by id, and store what it says: closed, archived, or
 *      removed. Nothing is deleted; the row, its assessments, watches and
 *      outreach history stay.
 *
 * A run with a failed page, a moved total, a failed write or an unusually
 * large number of absent notices changes no notice's status. See
 * `simpler-grants-reconcile.ts`.
 *
 * By default each hit is merged with GET /v1/opportunities/{id} so dates,
 * instruments, applicant types and award bounds match the detail record.
 */
export async function syncSimplerGrantsToSupabase(
  supabase: SupabaseClient,
  client: SimplerGrantsClient,
  params: SimplerSyncParams = {}
): Promise<SimplerSyncResult> {
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 100));
  const maxNofos = Math.min(10_000, Math.max(1, params.maxNofosPerRun ?? DEFAULT_MAX_NOFOS_PER_SYNC));
  const statuses: ListedStatus[] = (params.includeForecasted ?? true) ? ["posted", "forecasted"] : ["posted"];
  const enrichWithDetailFetch = params.enrichWithDetailFetch !== false;
  const dryRun = params.dryRun === true;
  const startedMs = Date.now();
  const stamp = new Date(startedMs).toISOString();
  const errors: string[] = [];

  // The reconciliation columns and the change log arrive in one migration. Without it the sync still
  // stores what the source lists, as it always did, and leaves statuses alone.
  const probe = await supabase.from("funding_opportunities").select("source_last_seen_at").limit(1);
  // A dry run writes nothing, so it can say what a run would do whether or not the columns are there yet.
  const migrated = dryRun || !(probe.error && (probe.error.code === "42703" || /source_last_seen_at/.test(probe.error.message ?? "")));

  // 1. The source's listing, whole.
  const listings: Listing[] = [];
  let room = maxNofos;
  for (const status of statuses) {
    if (room <= 0) {
      listings.push({ status, hits: [], totalRecords: null, pages: 0, complete: false, problems: [`${status}: not read, the run's limit of ${maxNofos} records was already reached`] });
      continue;
    }
    const listing = await listAllByStatus(client, status, { pageSize, maxRecords: room });
    listings.push(listing);
    room -= listing.hits.length;
  }
  for (const l of listings) errors.push(...l.problems);
  const listingComplete = listings.every((l) => l.complete);
  const totalOf = (status: ListedStatus) => listings.find((l) => l.status === status && l.complete)?.totalRecords ?? null;
  const upstream = { posted: totalOf("posted"), forecasted: totalOf("forecasted") };

  // A notice that opened between the two reads is in both; the open record is the later one.
  const hitById = new Map<string, SimplerOpportunityHit>();
  for (const l of [...listings].reverse()) for (const hit of l.hits) hitById.set(String(hit.opportunity_id).trim(), hit);

  // 2. What is stored now.
  const { stored, error: storedError } = await loadStoredNotices(supabase);
  if (storedError) errors.push(`stored catalog: ${storedError}`);
  const storedBySource = new Map(stored.map((n) => [n.source_opportunity_id, n]));
  const idBySource = new Map(stored.map((n) => [n.source_opportunity_id, n.id]));
  const priorOf = (sourceId: string): StoredIcResolution | null => {
    const n = storedBySource.get(sourceId);
    return n ? { nih_ic_tokens: n.nih_ic_tokens, nih_ic_source: n.nih_ic_source } : null;
  };

  // 3. One row for each listed notice.
  let skippedClosed = 0;
  const rows: FundingRow[] = [];
  const listed = Array.from(hitById.entries());
  const prepared: Array<FundingRow | null> = new Array(listed.length).fill(null);
  await runWorkerPool(listed, enrichWithDetailFetch ? 4 : 1, async ([sourceKey, hit], index) => {
    if (isClosedStatus(hit.opportunity_status)) {
      skippedClosed += 1;
      return;
    }
    let rawPayload = hit as unknown as Record<string, unknown>;
    if (enrichWithDetailFetch) {
      try {
        rawPayload = mergeHitWithDetail(hit, await client.getOpportunity(sourceKey));
      } catch (e) {
        errors.push(`getOpportunity ${sourceKey}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const row = hitToFundingRow(rawPayload as unknown as SimplerOpportunityHit, rawPayload, priorOf(sourceKey));
    if (row.source_opportunity_id) prepared[index] = migrated ? { ...row, source_last_seen_at: stamp, source_status_checked_at: stamp } : row;
  });
  const changeBySource = new Map<string, CatalogChange>();
  for (const row of prepared) {
    if (!row) continue;
    rows.push(row);
    // With the stored catalog unread there is nothing to compare against: every notice would look new.
    const change = storedError ? null : changeFor(storedBySource.get(row.source_opportunity_id), row);
    if (change) changeBySource.set(row.source_opportunity_id, change);
  }

  // The record of what changed, written as each change lands, so a run cut short leaves no change unrecorded.
  const recorded: CatalogChange[] = [];
  let recordFailed = false;
  const record = async (batch: CatalogChange[]) => {
    if (!batch.length) return;
    recorded.push(...batch);
    if (dryRun || !migrated || recordFailed) return;
    const events = batch.flatMap((c) => {
      const opportunityId = idBySource.get(c.sourceId);
      return opportunityId ? [{ opportunity_id: opportunityId, run_id: params.runId ?? null, kind: c.kind, from_status: c.from, to_status: c.to, details: c.details }] : [];
    });
    for (let i = 0; i < events.length; i += EVENT_CHUNK) {
      const { error } = await supabase.from("funding_source_events").insert(events.slice(i, i + EVENT_CHUNK));
      if (error) {
        recordFailed = true;
        errors.push(`change record: ${error.message}`);
        return;
      }
    }
  };

  // 4. Write them.
  // Not when the stored catalog could not be read: the rows would be written without the institute
  // resolutions other jobs have stored for them. The next run, with the catalog read, writes them.
  let upserted = 0;
  let writeFailed = false;
  const failedSources = new Set<string>();
  const writes = !dryRun && !storedError;
  for (let i = 0; i < rows.length && writes; i += WRITE_CHUNK) {
    const chunk = rows.slice(i, i + WRITE_CHUNK);
    const { data: upData, error: upErr } = await supabase
      .from("funding_opportunities")
      .upsert(chunk, { onConflict: "source_system,source_opportunity_id" })
      .select("id, source_opportunity_id");
    if (upErr) {
      writeFailed = true;
      for (const r of chunk) failedSources.add(r.source_opportunity_id);
      errors.push(`upsert rows ${i + 1}–${i + chunk.length}: ${upErr.message}`);
      continue;
    }
    const written = (upData ?? []) as Array<{ id: string; source_opportunity_id: string }>;
    upserted += written.length;
    const bySource = new Map(chunk.map((r) => [r.source_opportunity_id, r]));
    const featureRows = written.flatMap((r) => {
      idBySource.set(r.source_opportunity_id, r.id);
      const src = bySource.get(r.source_opportunity_id);
      if (!src) return [];
      return [{ opportunity_id: r.id, ...extractOpportunityFeatures({ title: src.title, description: src.description ?? "", category: src.category, funding_instrument: src.funding_instrument }) }];
    });
    if (featureRows.length > 0) {
      const { error: featErr } = await supabase.from("opportunity_features").upsert(featureRows, { onConflict: "opportunity_id" });
      if (featErr) errors.push(`features rows ${i + 1}–${i + chunk.length}: ${featErr.message}`);
    }
    await record(chunk.flatMap((r) => changeBySource.get(r.source_opportunity_id) ?? []));
  }
  if (dryRun) {
    upserted = rows.length;
    await record([...changeBySource.values()]);
  }

  // 5. The stored notices the source no longer lists.
  const absent = storedError ? [] : absentFromListing(stored, new Set(hitById.keys()), statuses);
  let state: ReconciliationReport["state"] = "skipped";
  let reason: string | null = null;
  let resolutions: Resolution[] = [];
  if (!migrated) reason = "The database does not have the reconciliation columns yet (the migration has not been applied), so notices were stored and no status was reconciled.";
  else if (storedError) reason = `The stored catalog could not be read (${storedError}), so nothing was written and no notice was retired.`;
  else if (!listingComplete) reason = `The source's listing did not arrive whole (${listings.flatMap((l) => l.problems)[0] ?? "unknown"}), so no notice was retired.`;
  else if (writeFailed) reason = "A write to the catalog failed, so no notice was retired.";
  else {
    const guard = deactivationGuard({ absent: absent.length, listed: hitById.size, allowLargeChange: params.allowLargeChange === true });
    if (!guard.proceed) {
      state = "held";
      reason = guard.reason;
    } else {
      // Whatever the run has left of its time, and no more than the status checks' own allowance.
      const left = (params.runBudgetMs ?? RUN_BUDGET_MS) - (Date.now() - startedMs);
      resolutions = await resolveAbsent(client, absent, { knownActiveId: listed[0]?.[0] ?? null, budgetMs: Math.max(0, Math.min(params.statusCheckBudgetMs ?? STATUS_CHECK_BUDGET_MS, left)) });
      const failed = new Set<string>();
      const retired = (r: Resolution): CatalogChange => ({ sourceId: r.notice.source_opportunity_id, number: r.notice.opportunity_number, kind: "status", from: r.notice.status, to: r.outcome, details: r.note ? { note: r.note } : {} });

      // Closed or archived: the source's final record for the notice, stored whole, under the id that was asked about.
      const finals = resolutions.flatMap((r) => {
        if ((r.outcome !== "closed" && r.outcome !== "archived") || !r.detail) return [];
        const raw = r.detail as unknown as Record<string, unknown>;
        const row = { ...hitToFundingRow(r.detail, raw, priorOf(r.notice.source_opportunity_id)), source_opportunity_id: r.notice.source_opportunity_id, source_status_checked_at: stamp } satisfies FundingRow;
        return [{ row, resolution: r }];
      });
      for (let i = 0; i < finals.length; i += WRITE_CHUNK) {
        const chunk = finals.slice(i, i + WRITE_CHUNK);
        if (!dryRun) {
          const { error } = await supabase.from("funding_opportunities").upsert(chunk.map((f) => f.row), { onConflict: "source_system,source_opportunity_id" });
          if (error) {
            errors.push(`retire rows ${i + 1}–${i + chunk.length}: ${error.message}`);
            for (const f of chunk) failed.add(f.row.source_opportunity_id);
            continue;
          }
        }
        await record(chunk.map((f) => retired(f.resolution)));
      }
      // Removed: the source has no record to store, so only the status moves. Everything else on the row stays as it was.
      const gone = resolutions.filter((r) => r.outcome === "removed");
      for (let i = 0; i < gone.length; i += ID_CHUNK) {
        const chunk = gone.slice(i, i + ID_CHUNK);
        if (!dryRun) {
          const { error } = await supabase.from("funding_opportunities").update({ status: "removed", forecasted: false, source_status_checked_at: stamp }).in("id", chunk.map((r) => r.notice.id));
          if (error) {
            errors.push(`mark removed ${i + 1}–${i + chunk.length}: ${error.message}`);
            for (const r of chunk) failed.add(r.notice.source_opportunity_id);
            continue;
          }
        }
        await record(chunk.map(retired));
      }
      resolutions = resolutions.map((r) => (failed.has(r.notice.source_opportunity_id) ? { ...r, outcome: "unresolved", note: "The catalog write failed" } : r));
      const open = resolutions.filter((r) => r.outcome === "unresolved").length;
      state = open ? "partial" : "complete";
      reason = open ? `${open.toLocaleString("en-US")} absent notice${open === 1 ? "" : "s"} could not be settled this run (${resolutions.find((r) => r.outcome === "unresolved")?.note ?? "no answer"}). They are asked about again next run.` : null;
    }
  }

  // 6. Where the catalog stands against the source.
  const projected = new Map(stored.map((n) => [n.source_opportunity_id, n.status]));
  for (const row of rows) if (!failedSources.has(row.source_opportunity_id) && !storedError) projected.set(row.source_opportunity_id, row.status);
  for (const r of resolutions) if (r.outcome === "closed" || r.outcome === "archived" || r.outcome === "removed") projected.set(r.notice.source_opportunity_id, r.outcome);
  const prospera = (dryRun ? null : await countStored(supabase)) ?? (storedError ? null : countByStatus(projected.values()));
  const parity = !listingComplete || !prospera ? null : statuses.every((s) => upstream[s] === prospera[s]);

  const count = (outcome: Resolution["outcome"]) => resolutions.filter((r) => r.outcome === outcome).length;
  const reconciliation: ReconciliationReport = {
    state,
    reason,
    dryRun,
    upstream,
    listingComplete,
    ...summarizeChanges(recorded),
    absent: absent.length,
    closed: count("closed"),
    archived: count("archived"),
    removed: count("removed"),
    stillActive: count("still_active"),
    unresolved: count("unresolved"),
    prospera,
    parity,
    listedAt: stamp,
  };

  return {
    pagesFetched: listings.reduce((n, l) => n + l.pages, 0),
    upserted,
    skippedClosed,
    skippedLocked: 0,
    apiTotalRecords: listingComplete ? listings.reduce((n, l) => n + (l.totalRecords ?? 0), 0) : null,
    apiTotalPages: null,
    errors,
    reconciliation,
    changes: recorded,
    migrated,
  };
}
