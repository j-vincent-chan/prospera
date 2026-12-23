import { computeNextDue, cycleFactsFromRow, type CycleFacts } from "@/lib/funding-opportunities/receipt-cycles";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FitEngine } from "@/lib/fit/flag";
import { coercePlainTextFromUnknown } from "@/lib/formatting/coerce-plain-text";
import { normalizeAgencyDisplayName } from "@/lib/funding-opportunities/agency-display";
import { resolveFundingOpportunityDescription } from "@/lib/funding-opportunities/display-text";
import {
  buildPiDecisionBrief,
  loadSimilarGrantAwardees,
  type PiDecisionBrief,
  type SimilarGrantAwardee,
} from "@/lib/funding-opportunities/funding-opportunity-pi-brief";
import {
  fundingListRowScope,
  type FundingListRowBucket,
} from "@/lib/funding-opportunities/funding-list-row-scope";
import { resolveExpectedNumberOfAwards } from "@/lib/funding-opportunities/expected-awards";
import {
  resolveEstimatedOpenDate,
  resolveListLastUpdatedDate,
  resolveListPostedDate,
} from "@/lib/funding-opportunities/funding-opportunity-dates";
import {
  legacyOpportunityIdFromPayload,
  resolveFundingApplicationMaterials,
  withInlineAnnouncement,
  type FundingApplicationMaterials,
} from "@/lib/funding-opportunities/funding-opportunity-application-materials";
import { loadGrantsGovLookup } from "@/lib/funding-opportunities/grants-gov-lookup";
import { loadNoticeFit, type NoticeFit, type NoticeFitMode } from "@/lib/funding-opportunities/notice-fit";
import { resolveNoticeLinks, type NoticeLinks } from "@/lib/funding-opportunities/notice-links";
import { buildOpportunityTags, type OpportunityTagBuckets } from "@/lib/funding-opportunities/opportunity-tags";
import { resolveFundingSourceUrl } from "@/lib/funding-opportunities/source-url";

export type FundingOpportunityPeekData = {
  id: string;
  title: string;
  agency: string;
  opportunityNumber: string | null;
  status: string | null;
  statusBucket: FundingListRowBucket;
  windowReason?: string;
  verifyDates?: boolean;
  postedDate: string | null;
  closeDate: string | null;
  updatedAt: string | null;
  /**
   * fit-UX final round (B9): `funding_opportunities.guide_html_hash` as it
   * stands now — the hash of the Guide page the notice was parsed from. The
   * aside compares it against the hash the fit profile behind its rows was
   * built from, because `updated_at` moves on Prospera's own cron writes.
   */
  guideHtmlHash: string | null;
  estimatedOpenDate: string | null;
  fundingInstrument: string | null;
  activityFamilies: string[] | null;
  applicantTypes: string | null;
  awardFloor: number | null;
  awardCeiling: number | null;
  expectedNumberOfAwards: number | null;
  description: string;
  /** Best-effort external URL from the payload (kept for callers that still read it); `links.primary` is what a button should open. */
  sourceUrl: string | null;
  /** Where "open the announcement" goes — a page that renders in the browser, never a forced download or a 404 the sync already hit. */
  links: NoticeLinks;
  /** Display tags for the "Opportunity profile" facets and the peek's tag row; they rank nothing. */
  tags: OpportunityTagBuckets;
  piBrief: PiDecisionBrief;
  /** "Best fit in your directory": the notice's `fit_results` under fit-v1 (PR 2.3); under legacy the list lives in Outreach. `LoadPeekOptions.fit` decides whether the rows carry verdicts. */
  fit: NoticeFit;
  similarAwardees: SimilarGrantAwardee[];
  applicationMaterials: FundingApplicationMaterials;
  // v2 receipt cycles + NIH Guide key dates
  cycleFacts: CycleFacts;
  nextDue: string | null;
  loiDue: string | null;
  loiNote: string | null;
  openDate: string | null;
  expirationDate: string | null;
  earliestStart: string | null;
  activityCode: string | null;
  reissueOf: string | null;
  companionOf: string | null;
  relatedNotices: Array<{ date: string | null; text: string; number: string | null }>;
  guideUrl: string | null;
  guideFetchedAt: string | null;
  clinicalTrialNote: string | null;
  isNih: boolean;
};

function parseAwardAmount(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function formatApplicantTypes(value: unknown): string | null {
  if (Array.isArray(value) && value.length > 0) {
    return value.map((x) => String(x)).join(", ");
  }
  const text = coercePlainTextFromUnknown(value);
  return text || null;
}

export type LoadPeekOptions = {
  /** The acting team's `teams.fit_engine` (default legacy: no team, no session). */
  fitEngine?: FitEngine;
  /**
   * How much of each fit row to build (default `summary`).
   *
   * The peek panel — this loader's namesake caller, through
   * `loadFundingOpportunityPeekAction` — renders `fullName`, `department`,
   * `why` and a tier pill, so it takes the narrow read. The opportunity **page**
   * shares this loader and draws the redesigned aside, so it asks for
   * `verdicts` explicitly. The default is the cheaper one on purpose: a new
   * caller that forgets to choose gets the read it can render.
   */
  fit?: NoticeFitMode;
};

export async function loadFundingOpportunityPeek(
  supabase: SupabaseClient,
  id: string,
  opts: LoadPeekOptions = {}
): Promise<FundingOpportunityPeekData | null> {
  const { data: fo, error } = await supabase
    .from("funding_catalog")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error || !fo) return null;

  const today = new Date(new Date().toDateString());
  const statusBucket = fundingListRowScope(
    {
      availability: fo.availability,
      status: fo.status,
      close_date: fo.close_date,
      forecasted: fo.forecasted,
    },
    today
  );

  const tags = buildOpportunityTags(
    {
      title: fo.title,
      description: fo.description,
      agency: fo.agency,
      agency_code: fo.agency_code,
      opportunity_number: fo.opportunity_number,
      category: fo.category,
      funding_instrument: fo.funding_instrument,
      applicant_types: fo.applicant_types,
      raw_payload_json: fo.raw_payload_json,
    },
    {
      nih_ic_tokens: Array.isArray(fo.nih_ic_tokens) ? (fo.nih_ic_tokens as string[]) : null,
      rd_research_pathway: fo.rd_research_pathway,
      clinical_trial_mode: fo.clinical_trial_mode,
      activity_families: Array.isArray(fo.activity_families) ? (fo.activity_families as string[]) : null,
      category: fo.category,
    }
  );

  const piBrief = buildPiDecisionBrief(fo, statusBucket, today);

  const opportunityNumber =
    coercePlainTextFromUnknown(fo.opportunity_number) ||
    coercePlainTextFromUnknown(fo.source_opportunity_id) ||
    null;

  const links = resolveNoticeLinks({
    guide_url: fo.guide_url,
    guide_fetch_status: fo.guide_fetch_status,
    source_system: fo.source_system,
    source_opportunity_id: fo.source_opportunity_id,
    raw_payload_json: fo.raw_payload_json,
  });

  const [fit, similarAwardees, applicationMaterials] = await Promise.all([
    loadNoticeFit(supabase, { opportunityId: id, statusBucket, fitEngine: opts.fitEngine ?? "legacy", limit: 5, mode: opts.fit ?? "summary" }),
    loadSimilarGrantAwardees(supabase, fo, 8),
    loadGrantsGovLookup(opportunityNumber, legacyOpportunityIdFromPayload(fo.raw_payload_json)).then((grantsGov) =>
      withInlineAnnouncement(
        resolveFundingApplicationMaterials({
          opportunityNumber,
          agency: coercePlainTextFromUnknown(fo.agency) || null,
          agencyCode: coercePlainTextFromUnknown(fo.agency_code) || null,
          statusBucket,
          rawPayload: fo.raw_payload_json,
          nihIcTokens: Array.isArray(fo.nih_ic_tokens) ? (fo.nih_ic_tokens as string[]) : null,
          grantsGov,
        }),
        links.announcement?.url ?? null,
      ),
    ),
  ]);

  const cycleFacts = cycleFactsFromRow(fo);
  const agencyRaw = coercePlainTextFromUnknown(fo.agency);
  const agencyShort = normalizeAgencyDisplayName(agencyRaw || null);
  const agencyDisplay = agencyShort || agencyRaw || "—";

  return {
    id,
    title: coercePlainTextFromUnknown(fo.title) || "(untitled)",
    agency: agencyDisplay,
    opportunityNumber,
    status: coercePlainTextFromUnknown(fo.status) || null,
    statusBucket,
    postedDate: resolveListPostedDate({
      statusBucket,
      postedDate: fo.posted_date ?? null,
      rawPayload: fo.raw_payload_json,
    }),
    closeDate: fo.close_date ?? null,
    updatedAt: resolveListLastUpdatedDate({
      dbUpdatedAt: fo.updated_at ?? null,
      rawPayload: fo.raw_payload_json,
    }),
    guideHtmlHash: typeof fo.guide_html_hash === "string" ? fo.guide_html_hash : null,
    estimatedOpenDate: resolveEstimatedOpenDate({
      statusBucket,
      postedDate: fo.posted_date ?? null,
      rawPayload: fo.raw_payload_json,
    }),
    fundingInstrument: coercePlainTextFromUnknown(fo.funding_instrument) || null,
    activityFamilies: Array.isArray(fo.activity_families)
      ? (fo.activity_families as string[])
      : null,
    applicantTypes: formatApplicantTypes(fo.applicant_types),
    awardFloor: parseAwardAmount(fo.award_floor),
    awardCeiling: parseAwardAmount(fo.award_ceiling),
    expectedNumberOfAwards: resolveExpectedNumberOfAwards(fo.raw_payload_json),
    description: resolveFundingOpportunityDescription(fo),
    sourceUrl: resolveFundingSourceUrl({
      raw_payload_json: fo.raw_payload_json,
      source_system: fo.source_system,
      source_opportunity_id: fo.source_opportunity_id,
    }),
    links,
    tags,
    piBrief,
    fit,
    similarAwardees,
    applicationMaterials,
    cycleFacts,
    nextDue: fo.availability ? fo.current_due : computeNextDue(cycleFacts),
    windowReason: fo.window_reason,
    verifyDates: fo.availability === "review",
    loiDue: fo.loi_due ?? null,
    loiNote: fo.loi_note ?? null,
    openDate: fo.open_date ?? null,
    expirationDate: fo.expiration_date ?? null,
    earliestStart: fo.earliest_start ?? null,
    activityCode: fo.activity_code ?? null,
    reissueOf: fo.reissue_of ?? null,
    companionOf: fo.companion_of ?? null,
    relatedNotices: Array.isArray(fo.related_notices) ? (fo.related_notices as Array<{ date: string | null; text: string; number: string | null }>) : [],
    guideUrl: fo.guide_url ?? null,
    guideFetchedAt: fo.guide_fetched_at ?? null,
    clinicalTrialNote: fo.clinical_trial_note ?? null,
    isNih: cycleFacts.isNih,
  };
}
