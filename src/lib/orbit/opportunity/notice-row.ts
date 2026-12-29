/**
 * One notice's stored row, as its own page reads it: the catalog's columns
 * and the longer fields. Pure. It is apart from `load.ts` because the
 * investigator's page reads the same row, and must not go through a loader
 * that carries tiers and other people's names.
 */
import { resolveExpectedNumberOfAwards } from "@/lib/funding-opportunities/expected-awards";
import { CATALOG_COLUMNS, type CatalogRow } from "@/lib/orbit/opportunities/catalog";
import type { AboutFacts } from "@/lib/orbit/opportunity/about";

export const NOTICE_COLUMNS = `${CATALOG_COLUMNS}, description, guide_sections, raw_payload_json, guide_url, guide_fetch_status, source_system, source_opportunity_id, posted_date, open_date, earliest_start, applicant_types, award_floor, loi_note, clinical_trial_note`;

export type NoticeRow = CatalogRow & {
  description?: unknown;
  guide_sections?: unknown;
  raw_payload_json?: unknown;
  guide_url?: string | null;
  guide_fetch_status?: string | null;
  source_system?: string | null;
  source_opportunity_id?: string | null;
  posted_date?: string | null;
  open_date?: string | null;
  earliest_start?: string | null;
  applicant_types?: unknown;
  award_floor?: unknown;
  loi_note?: string | null;
  clinical_trial_note?: string | null;
};

const amountOf = (value: unknown): number | null => {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/** Pure. The notice's further stored fields, as "About this opportunity" reads them. */
export function aboutFactsOf(row: NoticeRow): AboutFacts {
  const types = Array.isArray(row.applicant_types) ? row.applicant_types.map((x) => String(x).trim()).filter(Boolean).join(", ") : typeof row.applicant_types === "string" ? row.applicant_types.trim() : "";
  return {
    postedDate: row.posted_date ?? null,
    openDate: row.open_date ?? null,
    closeDate: row.close_date ?? null,
    expirationDate: row.expiration_date ?? null,
    earliestStart: row.earliest_start ?? null,
    applicantTypes: types || null,
    awardFloor: amountOf(row.award_floor),
    expectedAwards: resolveExpectedNumberOfAwards(row.raw_payload_json),
    loiNote: row.loi_note?.trim() || null,
    clinicalTrialNote: row.clinical_trial_note?.trim() || null,
  };
}
