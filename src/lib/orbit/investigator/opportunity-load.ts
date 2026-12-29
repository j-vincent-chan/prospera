/**
 * Reads one notice's own text for an investigator's page (investigator plan,
 * step 2). Server only, and it only reads.
 *
 * The strategists' loader is not used: it carries fit judgments and other
 * people's names. This one asks for the notice's row and for one word of the
 * office's campus record. It takes no person, because nothing it returns is
 * about one. Whether the opportunity is on this person's pages is decided
 * from their own cards (`buildMeOpportunity`), and without a card nothing
 * read here is shown.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveFundingOpportunityDescription } from "@/lib/funding-opportunities/display-text";
import { internalRoutingDate, parseCycles, type RoutingRule } from "@/lib/funding-opportunities/receipt-cycles";
import { NO_DETAIL, type NoticeDetail } from "@/lib/orbit/investigator/opportunity";
import type { InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { CATALOG_SOURCE } from "@/lib/orbit/opportunities/catalog";
import { detectInstitutionLimit } from "@/lib/orbit/opportunity/limited-detect";
import { readNotice } from "@/lib/orbit/opportunity/notice-reading";
import { aboutFactsOf, NOTICE_COLUMNS, type NoticeRow } from "@/lib/orbit/opportunity/notice-row";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadNoticeDetail(admin: SupabaseClient, teamId: string, opportunityId: string): Promise<NoticeDetail> {
  if (!UUID.test(opportunityId)) return NO_DETAIL;
  const [found, campus] = await Promise.all([
    admin.from(CATALOG_SOURCE).select(NOTICE_COLUMNS).eq("id", opportunityId).maybeSingle(),
    // The state alone. The office's note, its date and who recorded it are the office's.
    admin.from("limited_submission_checks").select("state").eq("team_id", teamId).eq("opportunity_id", opportunityId).maybeSingle(),
  ]);
  if (found.error || !found.data) return NO_DETAIL;
  const row = found.data as unknown as NoticeRow;
  const state = campus.error ? null : ((campus.data as { state?: string } | null)?.state ?? null);
  return {
    read: true,
    summary: resolveFundingOpportunityDescription({ description: row.description, raw_payload_json: row.raw_payload_json }) || null,
    about: aboutFactsOf(row),
    reading: readNotice(row.guide_sections),
    cycles: parseCycles(row.receipt_cycles),
    finding: detectInstitutionLimit({ sections: row.guide_sections, summary: typeof row.description === "string" ? row.description : null }),
    office: officeWord(state),
  };
}

/** Pure. "asked", "open", "known", "passed" and "selected" all mean the campus chooses. "none" (no selection planned) settles nothing: the sponsor's own limit still stands. */
export const officeWord = (state: string | null): NoticeDetail["office"] => (state === "asked" || state === "open" || state === "known" || state === "passed" || state === "selected" ? "limited" : state === "not_limited" ? "not_limited" : null);

/** Pure. The day the campus office sends an application on, by the team's own rule. */
export function routingFor(facts: InvestigatorFacts, opportunityId: string, rule: RoutingRule | null): string | null {
  const n = facts.cards.find((c) => c.opportunityId === opportunityId)?.notice;
  return rule && n?.due && n.bucket === "open" ? internalRoutingDate(n.due, rule) : null;
}
