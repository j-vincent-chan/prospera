/**
 * What an investigator's own page reads (plan PR 8). Server only.
 *
 * The caller hands in a link that `resolveLink` already accepted. The person
 * and the office come from that link and from nowhere else: nothing in the
 * request names an investigator.
 *
 * It only reads. Opening the page records nothing: no "opened" stamp, no
 * activity row, no notification.
 *
 * What it reads, and through what:
 *   - what was sent to this person by this office: the message rows the
 *     Outreach sender wrote, and the person's place on each notice;
 *   - what Prospera found for them: the profile's own reader
 *     (`loadInvestigatorFitSurface`) asked as an investigator, which leaves
 *     out possible leads. From each row this file takes the titles of the
 *     person's cited records and nothing else: not the reason, the gap, the
 *     tier or the score;
 *   - their own earlier answers;
 *   - the notices themselves, from the catalog the lists read.
 *
 * A match the office set aside or snoozed is not shown as "found". Neither
 * is one where the office has already been in touch another way.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadTeamFitEngine } from "@/lib/fit/flag";
import { loadInvestigatorFitSurface } from "@/lib/fit/investigator-fits";
import { resolveNoticeLinks } from "@/lib/funding-opportunities/notice-links";
import { fromResponse, isPursuitStage, MAX_CARDS, type Answer, type AskedFact, type CardFacts, type CitedFact, type InvestigatorFacts, type InvitationFact } from "@/lib/orbit/investigator/model";
import { readOwnAnswers } from "@/lib/orbit/investigator/private";
import type { ResolvedLink } from "@/lib/orbit/links/store";
import { CATALOG_COLUMNS, CATALOG_SOURCE, toCatalogNotice, type CatalogRow } from "@/lib/orbit/opportunities/catalog";
import { citedKind } from "@/lib/orbit/opportunity/model";
import { loadOverlays } from "@/lib/orbit/today-load";
import { matchKey } from "@/lib/review/decisions";
import { loadTeamDecisions } from "@/lib/review/queries";

/** The most "found" rows asked of the profile's reader. */
const FOUND_ROWS = 12;
const KIND_WORD = { paper: "Paper", award: "Award", trial: "Trial", record: "Record" } as const;

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

type SentRow = {
  id: string;
  recipient_id: string | null;
  sent_at: string | null;
  response: string | null;
  response_note: string | null;
  responded_at: string | null;
  outreach_messages: { item_id: string; team_id: string; sender_name: string | null } | Array<{ item_id: string; team_id: string; sender_name: string | null }> | null;
};
type PlaceRow = { id: string; item_id: string; status: string; removed_at: string | null; personal_line: string | null; origin?: string | null; replied_at?: string | null; reply_note?: string | null; added_at?: string | null; pursuit_stage?: string | null; outreach_items: { team_id: string; opportunity_id: string } | Array<{ team_id: string; opportunity_id: string }> | null };
type NoticeRow = CatalogRow & { guide_url?: string | null; guide_fetch_status?: string | null; source_system?: string | null; source_opportunity_id?: string | null; raw_payload_json?: unknown };

/**
 * `own: false` leaves the person's private answers unread. The brief's dry
 * run, which a strategist sees, is built that way, so nothing it lists can
 * depend on a private answer.
 */
export async function loadInvestigatorFacts(admin: SupabaseClient, link: Pick<ResolvedLink, "investigatorId" | "teamId">, today: string, opts: { own?: boolean } = {}): Promise<InvestigatorFacts | null> {
  const { investigatorId, teamId } = link;
  const [person, team, places, sent, own, engine] = await Promise.all([
    admin.from("investigators").select("id, full_name").eq("id", investigatorId).maybeSingle(),
    admin.from("teams").select("id, name").eq("id", teamId).maybeSingle(),
    admin.from("outreach_recipients").select("id, item_id, status, removed_at, personal_line, origin, replied_at, reply_note, added_at, pursuit_stage, outreach_items!inner(team_id, opportunity_id)").eq("investigator_id", investigatorId).eq("outreach_items.team_id", teamId).limit(500),
    admin.from("outreach_message_recipients").select("id, recipient_id, sent_at, response, response_note, responded_at, outreach_messages!inner(item_id, team_id, sender_name)").eq("investigator_id", investigatorId).eq("outreach_messages.team_id", teamId).eq("status", "sent").order("sent_at", { ascending: false }).limit(200),
    opts.own === false ? Promise.resolve(new Map() as Awaited<ReturnType<typeof readOwnAnswers>>) : readOwnAnswers(admin, investigatorId),
    loadTeamFitEngine(admin, teamId),
  ]);
  const who = person.data as { id: string; full_name: string } | null;
  const office = team.data as { id: string; name: string } | null;
  if (!who || !office) return null;

  // The person's place on each of this office's notices. A place that was removed does not count.
  const placeRows = ((places.data ?? []) as unknown as PlaceRow[]).filter((p) => !p.removed_at);
  const placeById = new Map(placeRows.map((p) => [p.id, p]));
  const placedOn = new Map(placeRows.flatMap((p) => { const item = one(p.outreach_items); return item ? [[item.opportunity_id, p] as const] : []; }));

  // What was sent: the latest message for each notice the person still has a place on.
  const invitations = new Map<string, InvitationFact>();
  for (const row of (sent.data ?? []) as unknown as SentRow[]) {
    const message = one(row.outreach_messages);
    const place = row.recipient_id ? placeById.get(row.recipient_id) : null;
    const opportunityId = place ? one(place.outreach_items)?.opportunity_id : null;
    if (!message || !place || !opportunityId || !row.sent_at || invitations.has(opportunityId)) continue;
    invitations.set(opportunityId, { messageRecipientId: row.id, recipientId: place.id, itemId: message.item_id, senderName: message.sender_name, sentAt: row.sent_at, line: place.personal_line, answer: fromResponse(row.response), answeredAt: row.responded_at, note: row.response_note });
  }

  // What they asked about themselves, after searching: their own row on the notice, where nobody has written to them.
  const ASKED_ANSWER: Record<string, Answer> = { replied_interested: "interested", replied_not_now: "not_now", declined: "not_for_me" };
  const asked = new Map<string, AskedFact>();
  for (const [opportunityId, place] of Array.from(placedOn)) {
    const answer = ASKED_ANSWER[place.status];
    if (place.origin !== "investigator" || invitations.has(opportunityId) || !answer) continue;
    asked.set(opportunityId, { recipientId: place.id, itemId: place.item_id, on: place.replied_at ?? place.added_at ?? `${today}T00:00:00Z`, answer, note: place.reply_note ?? null });
  }

  // What Prospera found: the profile's own reader, asked as an investigator.
  const cited = new Map<string, CitedFact[]>();
  const found: string[] = [];
  if (engine === "fit-v1" || engine === "fit-v3") {
    const [surface, decisions] = await Promise.all([
      loadInvestigatorFitSurface(admin, investigatorId, { engine, audience: "investigator", recommended: FOUND_ROWS, exploratory: 0, ruledOut: 0 }).catch(() => null),
      loadTeamDecisions(admin, teamId).catch(() => ({ available: false, byKey: new Map() })),
    ]);
    for (const row of surface?.recommended ?? []) {
      // Only the titles of the person's own cited records are taken from the row.
      cited.set(row.opportunityId, row.disclosure.items.map((item) => ({ title: item.title, meta: item.meta?.trim() || null, kindWord: KIND_WORD[citedKind(item)] })));
      if (invitations.has(row.opportunityId)) continue;
      const decision = decisions.byKey.get(matchKey(row.opportunityId, investigatorId));
      if (decision && decision.status !== "confirmed") continue;
      const place = placedOn.get(row.opportunityId);
      if (place && place.status !== "selected") continue;
      found.push(row.opportunityId);
    }
  }

  const ids = Array.from(new Set([...Array.from(invitations.keys()), ...Array.from(asked.keys()), ...found])).slice(0, MAX_CARDS * 2);
  if (!ids.length) return { today, person: { name: who.full_name }, office: office.name, cards: [] };

  const [notices, overlays] = await Promise.all([
    admin.from(CATALOG_SOURCE).select(`${CATALOG_COLUMNS}, guide_url, guide_fetch_status, source_system, source_opportunity_id, raw_payload_json`).in("id", ids),
    loadOverlays(admin),
  ]);
  const cards: CardFacts[] = [];
  for (const row of (notices.data ?? []) as unknown as NoticeRow[]) {
    const notice = toCatalogNotice(row, today);
    if (notice.bucket === "closed") continue;
    const overlay = overlays.get(row.id);
    cards.push({
      opportunityId: row.id,
      notice,
      noticeUrl: resolveNoticeLinks(row).primary?.url ?? null,
      invitation: invitations.get(row.id) ?? null,
      cited: cited.get(row.id) ?? [],
      limited: overlay ? { cap: overlay.cap, internalDue: overlay.internalDue } : null,
      own: own.get(row.id) ?? null,
      asked: asked.get(row.id) ?? null,
      stage: (() => { const stage = placedOn.get(row.id)?.pursuit_stage; return isPursuitStage(stage) ? stage : null; })(),
    });
  }
  return { today, person: { name: who.full_name }, office: office.name, cards };
}
