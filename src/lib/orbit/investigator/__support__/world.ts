/**
 * An invented world for the tests of an investigator's own page: one office,
 * two investigators, four notices, and the rows a live database would hold
 * for them. Nobody here is real.
 *
 * Maya Chen is the person whose link is opened. Eli Navarro is someone else
 * in the directory, on the same notices, whose name and rows must never
 * reach Maya's page.
 */
import { hashToken } from "@/lib/orbit/links/token";

export const TEAM = "00000000-0000-4000-8000-0000000000a1";
export const OTHER_TEAM = "00000000-0000-4000-8000-0000000000a2";
export const MAYA = "00000000-0000-4000-8000-0000000000b1";
export const ELI = "00000000-0000-4000-8000-0000000000b2";
/** Sent to Maya by the office. */
export const SENT = "00000000-0000-4000-8000-0000000000c1";
/** Found for Maya; nobody wrote to her. */
export const FOUND = "00000000-0000-4000-8000-0000000000c2";
/** Found, and the office set it aside. */
export const SET_ASIDE = "00000000-0000-4000-8000-0000000000c3";
/** Found, and closed since. */
export const CLOSED = "00000000-0000-4000-8000-0000000000c4";
/** Listed as open by the sponsor; its dates need a person to check them. */
export const CHECK_DATES = "00000000-0000-4000-8000-0000000000d1";
/** Not out yet. */
export const FORECAST = "00000000-0000-4000-8000-0000000000d2";
/** A notice Maya has nothing to do with. */
export const UNRELATED = "00000000-0000-4000-8000-0000000000c5";

export const TOKEN = "t".repeat(43);
export const EXPIRED_TOKEN = "e".repeat(43);
export const WITHDRAWN_TOKEN = "w".repeat(43);
export const OTHER_TEAM_TOKEN = "o".repeat(43);

/** Wording that belongs to the assessment and to strategists. None of it may reach the investigator. */
export const INTERNAL = {
  why: "INTERNAL-WHY the record is thin on human cohorts",
  gap: "INTERNAL-GAP no independent funding since 2021",
  lead: "INTERNAL-LEAD weak on design",
  tier: "INTERNAL-TIER moderate",
  ruledOut: "INTERNAL-RULED-OUT wrong career stage",
  decisionReason: "INTERNAL-DECISION not competitive this round",
  replyNote: "INTERNAL-NOTE-ABOUT-ELI",
};

const notice = (id: string, title: string, over: Record<string, unknown> = {}) => ({ id, title, agency: "National Institutes of Health", agency_code: "HHS-NIH11", opportunity_number: "RFA-XX-27-001", activity_code: "R01", activity_title: null, funding_instrument: "grant", nih_ic_tokens: ["NIDDK"], close_date: "2027-02-16", next_due: "2027-02-16", receipt_cycles: null, cycles_source: null, standard_dates_apply: false, expiration_date: null, status: "posted", forecasted: false, availability: "open", current_due: "2027-02-16", window_reason: "Dated posting", award_ceiling: 500000, loi_due: null, clinical_trial_mode: "not_allowed", rd_investigator_tags: [], opens: null, guide_url: null, guide_fetch_status: null, source_system: null, source_opportunity_id: null, raw_payload_json: null, ...over });

export function seed(): Record<string, Array<Record<string, unknown>>> {
  const link = (token: string, over: Record<string, unknown> = {}) => ({ investigator_id: MAYA, team_id: TEAM, token_hash: hashToken(token), created_by: "user-1", created_at: "2026-12-01T00:00:00Z", expires_at: "2999-01-01T00:00:00Z", revoked_at: null, ...over });
  return {
    investigator_links: [
      { id: "link-1", ...link(TOKEN) },
      { id: "link-2", ...link(EXPIRED_TOKEN, { expires_at: "2026-01-01T00:00:00Z" }) },
      { id: "link-3", ...link(WITHDRAWN_TOKEN, { revoked_at: "2026-12-02T00:00:00Z" }) },
      { id: "link-4", ...link(OTHER_TEAM_TOKEN, { team_id: OTHER_TEAM }) },
    ],
    investigator_private_answers: [],
    investigator_brief_settings: [],
    investigator_briefs: [],
    profiles: [{ id: "user-1", full_name: "Alex Rivera" }],
    investigators: [
      { id: MAYA, full_name: "Maya Chen", email: "maya.chen@example.org", archived_at: null, do_not_contact_at: null },
      { id: ELI, full_name: "Eli Navarro", email: "eli.navarro@example.org", archived_at: null, do_not_contact_at: null },
    ],
    teams: [
      { id: TEAM, name: "Research Development", interface: "orbit_preview", orbit_brief: "off", reply_to_email: null },
      { id: OTHER_TEAM, name: "Another Office", interface: "classic", orbit_brief: "off", reply_to_email: null },
    ],
    funding_catalog: [
      notice(SENT, "Immune tolerance in type 1 diabetes"),
      notice(FOUND, "Memory T cells in chronic disease"),
      notice(SET_ASIDE, "Islet repair after autoimmune injury"),
      notice(CLOSED, "Spatial maps of inflamed tissue", { status: "closed", availability: "closed", current_due: null, window_reason: "Closed by sponsor" }),
      notice(UNRELATED, "Reaching rural families with diabetes care"),
      notice(CHECK_DATES, "Rural clinic networks for kidney care", { availability: "review", current_due: null, window_reason: "No future application cycle" }),
      notice(FORECAST, "Rural telehealth for kidney care", { status: "forecasted", forecasted: true, availability: "forecasted", current_due: null, window_reason: "Forecast", close_date: null, next_due: null, opens: "2027-03-01" }),
    ],
    outreach_recipients: [
      { id: "place-maya-sent", item_id: "item-sent", investigator_id: MAYA, status: "contacted", removed_at: null, personal_line: "Your islet tolerance work is close to this.", reply_note: null, outreach_items: { team_id: TEAM, opportunity_id: SENT } },
      { id: "place-eli-sent", item_id: "item-sent", investigator_id: ELI, status: "replied_not_now", removed_at: null, personal_line: "A line written to Eli Navarro.", reply_note: INTERNAL.replyNote, outreach_items: { team_id: TEAM, opportunity_id: SENT } },
      // Another office wrote to Maya about the unrelated notice. That is not this office's to show.
      { id: "place-maya-other", item_id: "item-other", investigator_id: MAYA, status: "contacted", removed_at: null, personal_line: "From another office.", reply_note: null, outreach_items: { team_id: OTHER_TEAM, opportunity_id: UNRELATED } },
    ],
    outreach_message_recipients: [
      { id: "mr-maya", recipient_id: "place-maya-sent", investigator_id: MAYA, status: "sent", sent_at: "2026-12-17T17:00:00Z", response: null, response_note: null, responded_at: null, outreach_messages: { item_id: "item-sent", team_id: TEAM, sender_name: "Alex Rivera" } },
      { id: "mr-eli", recipient_id: "place-eli-sent", investigator_id: ELI, status: "sent", sent_at: "2026-12-17T17:00:00Z", response: "pass", response_note: INTERNAL.replyNote, responded_at: "2026-12-18T00:00:00Z", outreach_messages: { item_id: "item-sent", team_id: TEAM, sender_name: "Alex Rivera" } },
      { id: "mr-maya-other", recipient_id: "place-maya-other", investigator_id: MAYA, status: "sent", sent_at: "2026-12-18T17:00:00Z", response: null, response_note: null, responded_at: null, outreach_messages: { item_id: "item-other", team_id: OTHER_TEAM, sender_name: "Someone Else" } },
    ],
    outreach_activity: [],
    outreach_items: [{ id: "item-sent", team_id: TEAM, opportunity_id: SENT }],
  };
}

const fitRow = (opportunityId: string, title: string) => ({
  opportunityId,
  title,
  tier: INTERNAL.tier,
  fitTier: "moderate",
  score: 61,
  lead: INTERNAL.lead,
  why: INTERNAL.why,
  rationale: { text: INTERNAL.why, evidence: [] },
  verdicts: { label: "worth_a_look", reason: INTERNAL.why, caveat: { text: INTERNAL.gap } },
  disclosure: { why: INTERNAL.why, gaps: [INTERNAL.gap], items: [{ id: "pub-1", title: `A paper of Maya Chen's about ${title.toLowerCase()}`, meta: "Last author · 2026", source: "pubmed" }] },
  ruledOut: false,
  ruledOutReason: null,
});

/** What the profile's own reader gives for Maya: four rows in range, each carrying the assessment's own wording. */
export const surface = () => ({
  recommended: [fitRow(SENT, "Immune tolerance in type 1 diabetes"), fitRow(FOUND, "Memory T cells in chronic disease"), fitRow(SET_ASIDE, "Islet repair after autoimmune injury"), fitRow(CLOSED, "Spatial maps of inflamed tissue")],
  exploratory: [],
  ruledOut: [{ ...fitRow(UNRELATED, "Reaching rural families with diabetes care"), ruledOut: true, ruledOutReason: INTERNAL.ruledOut }],
});
