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
 *     out possible leads. From each row this file takes the titles and the
 *     numbers of the person's cited records and nothing else: not the reason, the gap, the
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
import { fromResponse, isPursuitStage, MAX_CARDS, type Answer, type AskedFact, type CardFacts, type CitedFact, type CitedNumbers, type InvestigatorFacts, type InvitationFact, type PursuitStage } from "@/lib/orbit/investigator/model";
import { readOwnAnswers } from "@/lib/orbit/investigator/private";
import type { SavedNotice } from "@/lib/orbit/investigator/opportunities";
import type { ResolvedLink } from "@/lib/orbit/links/store";
import { CATALOG_COLUMNS, CATALOG_SOURCE, toCatalogNotice, type CatalogRow } from "@/lib/orbit/opportunities/catalog";
import { recordOf } from "@/lib/orbit/investigator/evidence";
import { citedKind } from "@/lib/orbit/opportunity/model";
import { citedAwardsAndTrials, citedPmids } from "@/lib/orbit/people/raise-facts";
import { loadOverlays } from "@/lib/orbit/today-load";
import { matchKey } from "@/lib/review/decisions";
import { loadTeamDecisions } from "@/lib/review/queries";

/** The most "found" rows asked of the profile's reader. */
const FOUND_ROWS = 12;
/** Notices asked for in one read, so an address stays short. */
const READ_AT_ONCE = 100;
const KIND_WORD = { paper: "Paper", award: "Award", trial: "Trial", record: "Record" } as const;

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/**
 * One cited record as the person's pages write it. The match stores a
 * record as one line ("2023 | Title. | last | PMID 1"): it is read the way
 * the evidence screen reads it (`recordOf`), so the list of records and the
 * evidence name a record alike, by its title with the year and the person's
 * part under it. A title that is no such line is left as it is.
 */
function citedFact(item: { id: string; title: string; meta?: string | null; source?: string | null; href?: string | null }): CitedFact {
  const kind = citedKind(item);
  const meta = item.meta?.trim() || null;
  if (!item.title.includes("|")) return { title: item.title, meta, kindWord: KIND_WORD[kind] };
  const read = recordOf(item.id, item.title);
  return { title: read.title, meta: meta ?? read.meta, kindWord: kind === "record" ? read.kindWord : KIND_WORD[kind] };
}

/** The records' own numbers, read from the titles stored with the match by the rule the office's profile uses. Nothing is matched by title. */
function numbersOf(items: ReadonlyArray<{ id: string; title: string }>): CitedNumbers {
  const ids = items.map((i) => i.id);
  const titles = Object.fromEntries(items.map((i) => [i.id, i.title]));
  return { pmids: citedPmids(ids, titles), ...citedAwardsAndTrials(ids, titles) };
}

type SentRow = {
  id: string;
  recipient_id: string | null;
  sent_at: string | null;
  response: string | null;
  response_note: string | null;
  responded_at: string | null;
  outreach_messages: { item_id: string; team_id: string; sender_name: string | null } | Array<{ item_id: string; team_id: string; sender_name: string | null }> | null;
};
type PlaceRow = { id: string; item_id: string; status: string; removed_at: string | null; personal_line: string | null; origin?: string | null; replied_at?: string | null; reply_note?: string | null; added_at?: string | null; pursuit_stage?: string | null; pursuit_changed_at?: string | null; outreach_items: { team_id: string; opportunity_id: string } | Array<{ team_id: string; opportunity_id: string }> | null };
type NoticeRow = CatalogRow & { guide_url?: string | null; guide_fetch_status?: string | null; source_system?: string | null; source_opportunity_id?: string | null; raw_payload_json?: unknown };

/**
 * `own: false` leaves the person's private answers unread. The brief's dry
 * run, which a strategist sees, is built that way, so nothing it lists can
 * depend on a private answer.
 *
 * `kept: true` also reads what the person answered and the page no longer
 * holds, chiefly notices that have closed since. Pursuits shows them. They
 * come back apart from the cards, which are the same with it or without it.
 *
 * `back` names notices the person asked to have back by today. Those they
 * did answer, and that are still open, are cards again even where nothing
 * finds them any more. The names come from their own plan, never a request.
 */
export async function loadInvestigatorFacts(admin: SupabaseClient, link: Pick<ResolvedLink, "investigatorId" | "teamId">, today: string, opts: { own?: boolean; kept?: boolean; back?: readonly string[] } = {}): Promise<InvestigatorFacts | null> {
  const { investigatorId, teamId } = link;
  const [person, team, places, sent, own, engine] = await Promise.all([
    admin.from("investigators").select("id, full_name").eq("id", investigatorId).maybeSingle(),
    admin.from("teams").select("id, name").eq("id", teamId).maybeSingle(),
    admin.from("outreach_recipients").select("id, item_id, status, removed_at, personal_line, origin, replied_at, reply_note, added_at, pursuit_stage, pursuit_changed_at, outreach_items!inner(team_id, opportunity_id)").eq("investigator_id", investigatorId).eq("outreach_items.team_id", teamId).limit(500),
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
  const numbers = new Map<string, CitedNumbers>();
  const found: string[] = [];
  if (engine === "fit-v1" || engine === "fit-v3") {
    const [surface, decisions] = await Promise.all([
      loadInvestigatorFitSurface(admin, investigatorId, { engine, audience: "investigator", recommended: FOUND_ROWS, exploratory: 0, ruledOut: 0 }).catch(() => null),
      loadTeamDecisions(admin, teamId).catch(() => ({ available: false, byKey: new Map() })),
    ]);
    for (const row of surface?.recommended ?? []) {
      // Only the titles and numbers of the person's own cited records are taken from the row.
      numbers.set(row.opportunityId, numbersOf(row.disclosure.items));
      cited.set(row.opportunityId, row.disclosure.items.map(citedFact));
      if (invitations.has(row.opportunityId)) continue;
      const decision = decisions.byKey.get(matchKey(row.opportunityId, investigatorId));
      if (decision && decision.status !== "confirmed") continue;
      const place = placedOn.get(row.opportunityId);
      if (place && place.status !== "selected") continue;
      found.push(row.opportunityId);
    }
  }

  const answeredBefore = opts.kept || opts.back?.length ? keepable({ invitations, asked, own, stageOf: (id) => placedOn.get(id)?.pursuit_stage ?? null }) : [];
  const back = answeredBefore.filter((id) => opts.back?.includes(id));
  const ids = Array.from(new Set([...back, ...Array.from(invitations.keys()), ...Array.from(asked.keys()), ...found])).slice(0, MAX_CARDS * 2);
  const keptIds = opts.kept ? answeredBefore : [];
  const first = new Set(ids);
  const wanted = [...ids, ...keptIds.filter((id) => !first.has(id))];
  const kept = opts.kept ? { kept: [] as CardFacts[] } : {};
  if (!wanted.length) return { today, person: { name: who.full_name }, office: office.name, cards: [], ...kept };

  const read = (some: string[]) => admin.from(CATALOG_SOURCE).select(`${CATALOG_COLUMNS}, guide_url, guide_fetch_status, source_system, source_opportunity_id, raw_payload_json`).in("id", some);
  const parts = Array.from({ length: Math.ceil(wanted.length / READ_AT_ONCE) }, (_, i) => wanted.slice(i * READ_AT_ONCE, (i + 1) * READ_AT_ONCE));
  const [overlays, ...notices] = await Promise.all([loadOverlays(admin), ...parts.map(read)]);
  const cards: CardFacts[] = [];
  const keep = new Set(keptIds);
  for (const row of notices.flatMap((r) => (r.data ?? []) as unknown as NoticeRow[])) {
    const notice = toCatalogNotice(row, today);
    const onPage = first.has(row.id) && notice.bucket !== "closed";
    if (!onPage && !keep.has(row.id)) continue;
    const overlay = overlays.get(row.id);
    const place = placedOn.get(row.id);
    (onPage ? cards : kept.kept!).push({
      opportunityId: row.id,
      notice,
      noticeUrl: resolveNoticeLinks(row).primary?.url ?? null,
      invitation: invitations.get(row.id) ?? null,
      cited: cited.get(row.id) ?? [],
      ...(numbers.has(row.id) ? { numbers: numbers.get(row.id) } : {}),
      limited: overlay ? { cap: overlay.cap, internalDue: overlay.internalDue } : null,
      own: own.get(row.id) ?? null,
      asked: asked.get(row.id) ?? null,
      stage: isPursuitStage(place?.pursuit_stage) ? place!.pursuit_stage as PursuitStage : null,
      ...(opts.kept ? { stageOn: place?.pursuit_changed_at ?? null } : {}),
    });
  }
  return { today, person: { name: who.full_name }, office: office.name, cards, ...kept };
}

/** What the person saved, as the catalog has it now, for their own Opportunities page. The ids come from their own plan. */
export async function loadSavedNotices(admin: SupabaseClient, ids: readonly string[], today: string): Promise<SavedNotice[]> {
  if (!ids.length) return [];
  const parts = Array.from({ length: Math.ceil(ids.length / READ_AT_ONCE) }, (_, i) => ids.slice(i * READ_AT_ONCE, (i + 1) * READ_AT_ONCE));
  const [overlays, ...read] = await Promise.all([loadOverlays(admin), ...parts.map((some) => admin.from(CATALOG_SOURCE).select(`${CATALOG_COLUMNS}, guide_url, guide_fetch_status, source_system, source_opportunity_id, raw_payload_json`).in("id", some))]);
  const byId = new Map(read.flatMap((r) => (r.data ?? []) as unknown as NoticeRow[]).map((row) => [row.id, row]));
  return ids.flatMap((id) => { const row = byId.get(id); return row ? [{ notice: toCatalogNotice(row, today), noticeUrl: resolveNoticeLinks(row).primary?.url ?? null, limited: overlays.has(id) }] : []; });
}

/** Pure. What the person said yes or "not now" to, and what the office has recorded a stage on after writing to them. */
function keepable(from: { invitations: ReadonlyMap<string, InvitationFact>; asked: ReadonlyMap<string, AskedFact>; own: Awaited<ReturnType<typeof readOwnAnswers>>; stageOf: (id: string) => string | null }): string[] {
  const out = new Set<string>();
  const counts = (answer: Answer | null) => answer === "interested" || answer === "not_now";
  for (const [id, x] of [...Array.from(from.invitations), ...Array.from(from.asked)]) if (counts(x.answer) || isPursuitStage(from.stageOf(id))) out.add(id);
  for (const [id, x] of Array.from(from.own)) if (counts(x.answer)) out.add(id);
  return Array.from(out);
}
