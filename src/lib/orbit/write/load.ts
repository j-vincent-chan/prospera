/**
 * Reads what the composer needs (live map, "Writing"). Server only, and reads
 * only: nothing here writes, sends, or calls a model.
 *
 * It starts from the opportunity page's own records (`loadOpportunityFacts`),
 * then adds what a message needs and the page does not show:
 *
 *   - each person's address, last name and community, from the directory;
 *   - how many messages the team has sent each of them this quarter, counted
 *     by the sender's own function (`quarterSendCounts`), so the limit shown
 *     here is the limit the sender will hold to;
 *   - the team's sending identity, signature, closing line and reply window,
 *     and the strategist's name and title, as the classic send action reads
 *     them, so the preview is the message that would go;
 *   - the notice's facts and card, through the classic draft's own builders
 *     (`beatNoticeOf`, `noticeCardOf`);
 *   - what else is open with each person, from the Outreach board;
 *   - a draft saved for this notice on the classic screen, which wins over
 *     the composed text so that sending from here never discards it unseen.
 *
 * In fixtures mode there is no database, and the invented records are used.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadNoticeProfiles } from "@/lib/fit/verdict-profiles";
import { getMatchBoard } from "@/lib/home/cached";
import type { OrbitContext } from "@/lib/orbit/context";
import { fixtureWriteFacts } from "@/lib/orbit/fixtures/write";
import { loadOpportunityFacts } from "@/lib/orbit/opportunity/load";
import { buildComposer, MAX_PEOPLE, type Composer, type WriteContact, type WriteFacts } from "@/lib/orbit/write/model";
import { DEFAULT_PERSONAL_LINE, signoffOf } from "@/lib/outreach/draft";
import { beatNoticeOf } from "@/lib/outreach/draft-queries";
import { CARD_COLUMNS, noticeCardOf, type CardRow } from "@/lib/outreach/email-card";
import { loadMatchBoard, loadReplyWindowDays } from "@/lib/outreach/match-queries";
import { loadRecipientCommunities } from "@/lib/outreach/recipient-community";
import { quarterSendCounts } from "@/lib/outreach/send";
import { replyToFor, senderLabel } from "@/lib/outreach/sender";
import { createClient } from "@/lib/supabase/server";

export type WriteRequest = { opportunityId: string; people: readonly string[] };

/** More than the composer will take, so the ones over the limit can be named with the reason. */
const REQUEST_LIMIT = MAX_PEOPLE * 3;
const MISSING_COLUMN = /could not find the .*column|column .* does not exist|schema cache/i;
const TEAM_COLUMNS = "name, signature, reply_to_email, per_investigator_limit, sending_identity, sending_address";

type InvestigatorRow = { id: string; full_name: string; last_name: string | null; email: string | null; research_community_id: string | null };
type TeamRow = { name?: string | null; signature?: string | null; reply_to_email?: string | null; per_investigator_limit?: number | null; sending_identity?: string | null; sending_address?: string | null; outreach_closing_line?: string | null };
type SavedDraft = { subject?: string | null; beats?: { relevant?: string | null; know?: string | null; next?: string | null } | null; hooks?: Record<string, string | null> | null; to?: string[] | null };

const warn = (what: string, message: string) => console.warn(`[orbit:write] ${what}: ${message}`);

async function loadTeam(db: SupabaseClient, teamId: string): Promise<TeamRow> {
  const read = (columns: string) => db.from("teams").select(columns).eq("id", teamId).maybeSingle();
  let res = await read(`${TEAM_COLUMNS}, outreach_closing_line`);
  if (res.error && MISSING_COLUMN.test(res.error.message)) res = await read(TEAM_COLUMNS);
  if (res.error) warn("teams", res.error.message);
  return (res.data ?? {}) as TeamRow;
}

/** Other notices where something is open with each person, from the board the Outreach screens read. */
async function loadElsewhere(db: SupabaseClient, context: OrbitContext, opportunityId: string, ids: ReadonlySet<string>): Promise<Map<string, WriteContact["elsewhere"]>> {
  const out = new Map<string, Array<WriteContact["elsewhere"][number]>>();
  const opts = { teamId: context.team.id, viewerId: context.viewer.id, routing: context.routing, today: context.today };
  try {
    const board = await getMatchBoard(opts, () => loadMatchBoard(db, opts));
    for (const row of board.rows) {
      if (row.opportunityId === opportunityId || !ids.has(row.investigatorId)) continue;
      out.set(row.investigatorId, [...(out.get(row.investigatorId) ?? []), { title: row.noticeTitle, state: row.view.state }]);
    }
  } catch (e) {
    warn("outreach board", e instanceof Error ? e.message : String(e));
  }
  return out;
}

async function loadLive(context: OrbitContext, request: WriteRequest): Promise<WriteFacts | null> {
  const page = await loadOpportunityFacts(context, request.opportunityId, null);
  if (!page) return null;
  const db = createClient();
  const teamId = context.team.id;
  const listed = new Set(page.people.map((p) => p.id));
  const requested = Array.from(new Set(request.people)).slice(0, REQUEST_LIMIT);
  const ids = requested.filter((id) => listed.has(id));

  const [people, team, me, notice, profiles, counts, replyWindowDays, elsewhere, item] = await Promise.all([
    ids.length ? db.from("investigators").select("id, full_name, last_name, email, research_community_id").in("id", ids) : Promise.resolve({ data: [], error: null }),
    loadTeam(db, teamId),
    db.from("profiles").select("full_name, email, title").eq("id", context.viewer.id).maybeSingle(),
    db.from("funding_opportunities").select(`${CARD_COLUMNS}, loi_due`).eq("id", request.opportunityId).maybeSingle(),
    loadNoticeProfiles(db, [request.opportunityId]),
    quarterSendCounts(db, teamId, ids),
    loadReplyWindowDays(db, teamId),
    loadElsewhere(db, context, request.opportunityId, new Set(ids)),
    page.itemId ? db.from("outreach_items").select("draft").eq("id", page.itemId).eq("team_id", teamId).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  if (people.error) throw new Error(`investigators: ${people.error.message}`);
  if (notice.error) throw new Error(`funding_opportunities: ${notice.error.message}`);
  if (!notice.data) return null;

  const rows = (people.data ?? []) as InvestigatorRow[];
  const communities = await loadRecipientCommunities(db, { investigators: rows.map((r) => ({ id: r.id, primaryCommunityId: r.research_community_id })), communityIds: [], senderId: context.viewer.id }).catch(() => ({ people: new Map<string, string>(), communities: new Map<string, string>() }));

  // A draft saved on the classic screen. The line about one person counts only for someone that draft was addressed to.
  const draft = ((item.data as { draft?: SavedDraft | null } | null)?.draft ?? null) as SavedDraft | null;
  const recipientOf = new Map(page.people.flatMap((p) => (p.recipient && !p.recipient.removedAt ? [[p.id, p.recipient.id] as const] : [])));
  const savedLineFor = (investigatorId: string): string | null => {
    const recipientId = recipientOf.get(investigatorId);
    if (!draft || !recipientId || !(draft.to ?? []).includes(recipientId)) return null;
    const line = draft.hooks?.[recipientId]?.trim();
    return line && line !== DEFAULT_PERSONAL_LINE ? line : null;
  };

  const contacts = new Map<string, WriteContact>();
  for (const r of rows) {
    contacts.set(r.id, {
      email: r.email?.trim() || null,
      lastName: r.last_name?.trim() || r.full_name.trim().split(/\s+/).slice(-1)[0] || r.full_name,
      community: communities.people.get(r.id) ?? null,
      sentThisQuarter: counts.get(r.id) ?? 0,
      elsewhere: elsewhere.get(r.id) ?? [],
      savedLine: savedLineFor(r.id),
    });
  }

  // The sender, as the send action names them.
  const profile = (me.data ?? {}) as { full_name?: string | null; email?: string | null; title?: string | null };
  const name = profile.full_name?.trim() || "Prospera";
  const title = profile.title?.trim() || null;
  const senderEmail = profile.email?.trim() || null;
  const teamName = team.name?.trim() || "The team";
  const fo = notice.data as unknown as CardRow & { loi_due: string | null };
  const fitProfile = profiles.profiles.get(request.opportunityId) ?? null;

  return {
    page,
    requested,
    notice: beatNoticeOf({ fo, profile: fitProfile, limited: Boolean(page.overlay), cap: page.overlay?.cap ?? null, routing: context.routing, today: context.today }),
    card: noticeCardOf({ fo, profile: fitProfile, today: context.today }),
    closingLine: team.outreach_closing_line?.trim() || null,
    sender: { name, title, signoff: signoffOf({ name, title, signature: team.signature ?? null }), email: senderEmail },
    team: {
      sentAs: senderLabel({ identity: team.sending_identity, senderName: name, teamName }),
      fromAddress: (process.env.RESEND_FROM_EMAIL ?? "").replace(/^.*<([^>]+)>.*$/, "$1").trim() || null,
      replyTo: replyToFor({ identity: team.sending_identity, sendingAddress: team.sending_address ?? null, replyToEmail: team.reply_to_email ?? null, senderEmail }),
      limit: team.per_investigator_limit ?? 2,
      replyWindowDays,
    },
    contacts,
    saved: draft ? { subject: draft.subject ?? null, relevant: draft.beats?.relevant ?? null, know: draft.beats?.know ?? null, next: draft.beats?.next ?? null } : null,
  };
}

/** The records the composer is built from. Null when the notice is not one the team can open. */
export async function loadWriteFacts(context: OrbitContext, request: WriteRequest): Promise<WriteFacts | null> {
  if (context.fixtures) return fixtureWriteFacts(request.opportunityId, Array.from(new Set(request.people)).slice(0, REQUEST_LIMIT));
  return loadLive(context, request);
}

/** The composer for the people asked for, on one notice. */
export async function loadComposer(context: OrbitContext, request: WriteRequest): Promise<Composer | null> {
  const facts = await loadWriteFacts(context, request);
  return facts ? buildComposer(facts) : null;
}
