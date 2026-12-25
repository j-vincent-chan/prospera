/**
 * The nightly check of NSF's own program pages.
 *
 * Simpler.Grants.gov is where the catalog comes from, and it goes on listing
 * an NSF notice as open after NSF has stopped taking proposals. This job reads
 * each listed notice's program page and records what it finds in
 * `funding_window_checks`, which `funding_catalog` already puts ahead of the
 * dates: a `closed` finding holds recommendations and outreach, and the reason
 * is shown with the notice. Nothing is deleted from the catalog and the
 * source's own status word is not touched.
 *
 * Rules:
 *   - a finding a person wrote is left alone for as long as it applies;
 *   - only a page that plainly shows upcoming due dates clears a finding, and
 *     only one this check wrote;
 *   - a page that could not be fetched or understood changes nothing;
 *   - if one run would take more than `MAX_NEW_HOLDS` open notices out at once,
 *     it writes nothing and fails, because a redesign of nsf.gov is likelier.
 *
 * A finding holds for the version of the notice it was made against. When the
 * nightly sync brings in a revision the finding lapses, so the check runs after
 * that sync and again after the announcement text is refreshed (vercel.json).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchNsfDocument, isNsfUrl, MAX_NSF_BYTES, type NsfDocument } from "@/lib/ingestion/announcement/adapters/nsf-solicitation";
import { findingFor, nsfProgramPageUrl, NSF_PAGE_REASON_PREFIX, readNsfProgramPage } from "@/lib/ingestion/nsf-page-status";
import { finishSyncJobLog, startSyncJobLog } from "@/lib/services/sync-job-log";
import { AsyncRateLimiter } from "@/lib/utils/async-rate-limiter";

export const NSF_PAGE_STATUS_JOB = "nsf_page_status";
export const MAX_NEW_HOLDS = 40;
/** The spacing the announcement sync already keeps with nsf.gov. */
const MIN_INTERVAL_MS = 700;
const TIME_BUDGET_MS = 240_000;

export type NsfNotice = {
  id: string;
  opportunity_number: string | null;
  title: string | null;
  guide_url: string | null;
  info_url: string | null;
  source_updated_at: string | null;
  announcement_text_hash: string | null;
  availability: string | null;
};

export type StoredCheck = {
  opportunity_id: string;
  source_version: string | null;
  document_version: string | null;
  finding: string;
  reason: string;
};

export type NsfPageAction = "hold" | "keep" | "clear" | "none" | "left_to_person" | "unknown" | "failed" | "no_page";

export type NsfPageOutcome = {
  id: string;
  number: string | null;
  title: string | null;
  url: string | null;
  action: NsfPageAction;
  finding: "closed" | "review" | null;
  reason: string | null;
  /** The catalog shows the notice as open today, and this finding would change that. */
  newlyHeld: boolean;
  error: string | null;
};

export type NsfPageStatusResult = {
  ok: boolean;
  dryRun: boolean;
  message: string;
  notices: number;
  /** Notices the time budget did not reach. */
  unchecked: number;
  counts: Record<NsfPageAction, number>;
  newlyHeld: number;
  outcomes: NsfPageOutcome[];
  errors: string[];
};

export type NsfPageStatusParams = { dryRun?: boolean; allowLarge?: boolean; timeBudgetMs?: number };
export type NsfPageStatusDeps = { fetchDocument?: (url: string, maxBytes: number) => Promise<NsfDocument>; minIntervalMs?: number; now?: () => number };

/** Pure. What to do about one notice, given its page and the finding on file. */
export function decide(notice: NsfNotice, url: string | null, doc: NsfDocument | null, stored: StoredCheck | null): NsfPageOutcome {
  const base = { id: notice.id, number: notice.opportunity_number, title: notice.title, url, finding: null, reason: null, newlyHeld: false, error: null };
  if (!url || !doc) return { ...base, action: "no_page" };
  if (doc.status !== "ok") return { ...base, action: "failed", error: doc.status === "error" ? doc.error : "page not found" };
  if (!isNsfUrl(doc.finalUrl)) return { ...base, action: "failed", error: "redirected away from nsf.gov" };

  const ours = stored?.reason.startsWith(NSF_PAGE_REASON_PREFIX) ?? false;
  const applies = stored != null && stored.source_version === notice.source_updated_at && stored.document_version === notice.announcement_text_hash;
  if (stored && !ours && applies) return { ...base, action: "left_to_person" };

  const found = findingFor(readNsfProgramPage(new TextDecoder("utf-8").decode(doc.bytes)), notice.opportunity_number);
  if (found === "unknown") return { ...base, action: "unknown" };
  if (found === "open") return { ...base, action: ours ? "clear" : "none" };
  if (applies && stored?.finding === found.finding && stored.reason === found.reason) return { ...base, ...found, action: "keep" };
  return { ...base, ...found, action: "hold", newlyHeld: notice.availability === "open" };
}

async function loadNotices(db: SupabaseClient): Promise<{ notices: NsfNotice[]; checks: Map<string, StoredCheck> }> {
  const { data, error } = await db
    .from("funding_catalog")
    .select("id, opportunity_number, title, guide_url, info_url:raw_payload_json->summary->>additional_info_url, source_updated_at, announcement_text_hash, availability")
    .like("agency_code", "NSF%")
    .eq("status", "posted")
    .order("id")
    .limit(1000);
  if (error) throw new Error(`Reading NSF notices: ${error.message}`);
  const notices = (data ?? []) as unknown as NsfNotice[];
  const checks = new Map<string, StoredCheck>();
  for (let i = 0; i < notices.length; i += 100) {
    const { data: rows, error: failed } = await db
      .from("funding_window_checks")
      .select("opportunity_id, source_version, document_version, finding, reason")
      .in("opportunity_id", notices.slice(i, i + 100).map((n) => n.id));
    if (failed) throw new Error(`Reading sponsor checks: ${failed.message}`);
    for (const c of (rows ?? []) as StoredCheck[]) checks.set(c.opportunity_id, c);
  }
  // Notices shown as open come first, so a run cut short has read the ones that matter.
  notices.sort((a, b) => Number(b.availability === "open") - Number(a.availability === "open"));
  return { notices, checks };
}

async function write(db: SupabaseClient, notices: Map<string, NsfNotice>, outcomes: NsfPageOutcome[]): Promise<string[]> {
  const errors: string[] = [];
  const rows = outcomes
    .filter((o) => o.action === "hold")
    .map((o) => {
      const n = notices.get(o.id)!;
      return { opportunity_id: o.id, source_version: n.source_updated_at, document_version: n.announcement_text_hash, finding: o.finding, reason: o.reason, source_url: o.url, checked_at: new Date().toISOString() };
    });
  if (rows.length) {
    const { error } = await db.from("funding_window_checks").upsert(rows, { onConflict: "opportunity_id" });
    if (error) errors.push(`Saving findings: ${error.message}`);
  }
  const cleared = outcomes.filter((o) => o.action === "clear").map((o) => o.id);
  if (cleared.length) {
    // The reason is matched again, so a finding a person wrote during the run survives it.
    const { error } = await db.from("funding_window_checks").delete().in("opportunity_id", cleared).like("reason", `${NSF_PAGE_REASON_PREFIX}%`);
    if (error) errors.push(`Clearing findings: ${error.message}`);
  }
  return errors;
}

export async function syncNsfPageStatus(db: SupabaseClient, params: NsfPageStatusParams = {}, deps: NsfPageStatusDeps = {}): Promise<NsfPageStatusResult> {
  const dryRun = params.dryRun ?? false;
  const now = deps.now ?? Date.now;
  const started = now();
  const budget = params.timeBudgetMs ?? TIME_BUDGET_MS;
  const read = deps.fetchDocument ?? fetchNsfDocument;
  const limiter = new AsyncRateLimiter(deps.minIntervalMs ?? MIN_INTERVAL_MS);
  const logId = dryRun ? null : await startSyncJobLog(db, NSF_PAGE_STATUS_JOB);

  const outcomes: NsfPageOutcome[] = [];
  const errors: string[] = [];
  let total = 0;
  try {
    const { notices, checks } = await loadNotices(db);
    total = notices.length;
    const pages = new Map<string, NsfDocument>();
    for (const notice of notices) {
      if (now() - started > budget) break;
      const url = nsfProgramPageUrl(notice.guide_url) ?? nsfProgramPageUrl(notice.info_url);
      let doc = url ? (pages.get(url) ?? null) : null;
      if (url && !doc) {
        doc = await limiter.schedule(() => read(url, MAX_NSF_BYTES));
        // A stored link that has not been resolved yet lands on the solicitation; the status is on the program page above it.
        const page = doc.status === "ok" ? nsfProgramPageUrl(doc.finalUrl) : null;
        if (doc.status === "ok" && page && /\/solicitation\/?$/i.test(new URL(doc.finalUrl).pathname)) doc = await limiter.schedule(() => read(page, MAX_NSF_BYTES));
        pages.set(url, doc);
      }
      outcomes.push(decide(notice, url, doc, checks.get(notice.id) ?? null));
    }

    const newlyHeld = outcomes.filter((o) => o.newlyHeld).length;
    const unread = outcomes.filter((o) => o.action === "unknown" || o.action === "failed").length;
    if (newlyHeld > MAX_NEW_HOLDS && !params.allowLarge) errors.push(`${newlyHeld} open notices would be held at once, over the limit of ${MAX_NEW_HOLDS}. Nothing was changed. Check that nsf.gov pages still read as expected.`);
    else {
      if (!dryRun) errors.push(...(await write(db, new Map(notices.map((n) => [n.id, n])), outcomes)));
      if (outcomes.length && unread > outcomes.length / 2) errors.push(`${unread} of ${outcomes.length} NSF pages could not be read. Their notices were left as they were.`);
    }
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }

  const counts: Record<NsfPageAction, number> = { hold: 0, keep: 0, clear: 0, none: 0, left_to_person: 0, unknown: 0, failed: 0, no_page: 0 };
  for (const o of outcomes) counts[o.action] += 1;
  const newlyHeld = outcomes.filter((o) => o.newlyHeld).length;
  const message = errors[0] ?? `${outcomes.length} of ${total} NSF pages checked · ${newlyHeld} newly held · ${counts.clear} cleared${counts.failed ? ` · ${counts.failed} failed` : ""}`;
  const result: NsfPageStatusResult = { ok: errors.length === 0, dryRun, message, notices: total, unchecked: total - outcomes.length, counts, newlyHeld, outcomes, errors };
  if (logId) {
    const changed = outcomes.filter((o) => o.action === "hold" || o.action === "clear" || o.action === "failed").map(({ number, action, reason, error }) => ({ number, action, reason, error }));
    await finishSyncJobLog(db, logId, result.ok, message, { notices: total, unchecked: result.unchecked, counts, newlyHeld, changed, errors });
  }
  return result;
}
