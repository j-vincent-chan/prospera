/**
 * Reads Landscape (spec section 9). Server only.
 *
 * Only the chosen view is read. Each view asks for what a screen already
 * reads, through that screen's own loader, so they agree:
 *
 *   - who is on file: the Investigators directory (`loadDirectory`, through
 *     its cache), as People does. Their award years come from Atlas wherever
 *     the People pages do, and from the directory otherwise;
 *   - who is in range for what: the review queue (`loadMatching`), with the
 *     team's engine and the viewer's own switch for possible leads, as
 *     Discover asks for it. No result table is queried here (trap 6);
 *   - how many notices are open for a person: People's own count
 *     (`pairsByPerson`, `isOpenPair`);
 *   - which watched notices have nobody in range: the Opportunities screen's
 *     own answer for its Watching view (`loadOpportunities`), which also
 *     says whether a notice was assessed at all;
 *   - the rings: `loadRings`, cached for a day.
 *   - the map of everyone: `loadConnections`, which keeps what it works
 *     out from Prospera's copy of Atlas for a day.
 *
 * One read is new. "Nobody has written to them" needs every person this
 * team has sent a message to, and the Outreach board reads that only for the
 * people on the board. It is the same table and the same test (`sent`,
 * this team's messages), for ids only.
 *
 * Nothing here writes, sends, or calls a model. In fixtures mode the people
 * and their papers are the invented ones.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { getDirectory } from "@/lib/investigators/cached-directory";
import { loadDirectory } from "@/lib/investigators/directory";
import type { OrbitContext } from "@/lib/orbit/context";
import { loadConnections } from "@/lib/orbit/connections/load";
import { fixtureLandscapeFacts } from "@/lib/orbit/fixtures/landscape";
import { buildLandscape, MAX_RINGS, type GapsFacts, type LandscapeFacts, type LandscapePage, type LandscapeView } from "@/lib/orbit/landscape/model";
import { loadRings } from "@/lib/orbit/landscape/rings";
import { getCatalogIndex } from "@/lib/orbit/opportunities/cached-catalog";
import { loadMatching, loadScopeMembers, loadOpportunities, loadRecipients, rangeFrom } from "@/lib/orbit/opportunities/load";
import { DEFAULT_REQUEST, MAX_SHOWN, RANGE_NOTE, type OppRow } from "@/lib/orbit/opportunities/model";
import { scopeCommunity } from "@/lib/orbit/served";
import { awardYearOf, readAtlasAwardYears } from "@/lib/orbit/people/atlas-source";
import { lastFundedYear, pairsByPerson } from "@/lib/orbit/people/load";
import { isOpenPair } from "@/lib/orbit/people/model";
import { peopleAtlasOn } from "@/lib/orbit/people/atlas-on";
import { OPEN_STATES, type RecipientRecord } from "@/lib/orbit/state";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { createClient } from "@/lib/supabase/server";

type Directory = Awaited<ReturnType<typeof loadDirectory>>;

export async function readDirectory(db: SupabaseClient): Promise<Directory | null> {
  return getDirectory(() => loadDirectory(db)).catch((e: unknown) => {
    console.warn(`[orbit:landscape] directory: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  });
}

/**
 * Everyone this team has sent a message to through Prospera: ids only. Null
 * when it could not be read, which is not the same as nobody.
 */
export async function loadSentTo(db: SupabaseClient, teamId: string): Promise<Set<string> | null> {
  const res = await fetchAllRows<{ investigator_id: string | null }>(
    async (from, to) => (await db.from("outreach_message_recipients").select("investigator_id, outreach_messages!inner(team_id)").eq("outreach_messages.team_id", teamId).eq("status", "sent").order("investigator_id", { ascending: true }).range(from, to)) as unknown as { data: Array<{ investigator_id: string | null }> | null; error: { message: string } | null },
    { maxRows: 50_000 },
  );
  if (res.error) {
    console.warn(`[orbit:landscape] outreach_message_recipients: ${res.error}`);
    return null;
  }
  return new Set(res.data.map((r) => r.investigator_id).filter((x): x is string => Boolean(x)));
}

/** One message sent to one person: who, which outreach item, and the day. */
export type SentMessage = { personId: string; itemId: string; day: string };

/**
 * Each message this team has sent since a day: ids and the day only, never an
 * address, a subject or a body. Null when it could not be read, or could not
 * be read whole.
 */
export async function loadSentSince(db: SupabaseClient, teamId: string, since: string): Promise<SentMessage[] | null> {
  type Row = { investigator_id: string | null; sent_at: string | null; outreach_messages: { item_id: string } | { item_id: string }[] | null };
  const res = await fetchAllRows<Row>(
    async (from, to) => (await db.from("outreach_message_recipients").select("investigator_id, sent_at, outreach_messages!inner(team_id, item_id)").eq("outreach_messages.team_id", teamId).eq("status", "sent").gte("sent_at", since).order("id", { ascending: true }).range(from, to)) as unknown as { data: Row[] | null; error: { message: string } | null },
    { maxRows: 50_000 },
  );
  if (res.error || res.truncated) {
    console.warn(`[orbit:insights] outreach_message_recipients: ${res.error ?? "more rows than one read holds"}`);
    return null;
  }
  const out: SentMessage[] = [];
  for (const r of res.data) {
    const message = Array.isArray(r.outreach_messages) ? r.outreach_messages[0] : r.outreach_messages;
    if (r.investigator_id && r.sent_at && message) out.push({ personId: r.investigator_id, itemId: message.item_id, day: r.sent_at.slice(0, 10) });
  }
  return out;
}

/** A recipient row that shows the office and the person have been in touch: anything past the shortlist. */
const IN_TOUCH: ReadonlySet<string> = new Set(["contacted", "replied_interested", "replied_maybe", "replied_not_now", "declined", "bounced"]);

/** Pure. The people the office has a message to on record: sent through Prospera, or logged on their place on a notice. */
export function writtenTo(sent: ReadonlySet<string>, recipients: ReadonlyMap<string, RecipientRecord>): Set<string> {
  const out = new Set(sent);
  for (const [key, r] of Array.from(recipients)) {
    const personId = key.split(":")[1];
    if (personId && !r.removedAt && IN_TOUCH.has(r.status)) out.add(personId);
  }
  return out;
}

/** Pure. Of the watched notices, the ones with nobody in range, by what is known about each. */
export function watchedGaps(rows: ReadonlyArray<Pick<OppRow, "id" | "title" | "date" | "matched" | "rangeNote">>, total: number): NonNullable<GapsFacts["watched"]> {
  const unmatched = rows.filter((r) => !r.matched);
  return {
    total,
    nobody: unmatched.filter((r) => r.rangeNote === RANGE_NOTE.nobody).map((r) => ({ id: r.id, title: r.title, date: r.date })),
    unassessed: unmatched.filter((r) => r.rangeNote === RANGE_NOTE.unassessed).length,
    unknown: unmatched.filter((r) => r.rangeNote === RANGE_NOTE.unknown).length,
  };
}

async function loadLive(context: OrbitContext, communitySlug: string | null, view: Exclude<LandscapeView, "connections">): Promise<LandscapeFacts> {
  const db = createClient();
  const community = scopeCommunity(context, communitySlug);
  const scope = { today: context.today, community: community ? { label: community.label, slug: community.slug } : null };
  const teamId = context.team.id;

  if (view === "community" || view === "awards") {
    const [directory, members] = await Promise.all([readDirectory(db), loadScopeMembers(db, context, community)]);
    const people = directory ? directory.people.filter((p) => !members || members.has(p.id)) : null;
    if (view === "awards" && people && peopleAtlasOn(context)) {
      const years = await readAtlasAwardYears(db);
      return { ...scope, view, people: people.map((p) => ({ id: p.id, name: p.fullName, ...awardYearOf(years, p.id) })) };
    }
    if (view === "awards") return { ...scope, view, people: people ? people.map((p) => ({ id: p.id, name: p.fullName, lastFundedYear: lastFundedYear(p.grants) })) : null };
    const listed = people ? people.map((p) => ({ id: p.id, name: p.fullName })) : null;
    return { ...scope, view, people: listed, rings: listed && listed.length <= MAX_RINGS ? await loadRings(db, listed.map((p) => p.id)) : null };
  }

  if (view === "themes") {
    const [directory, index, matching, recipients, members] = await Promise.all([readDirectory(db), getCatalogIndex("current", context.today), loadMatching(db, context), loadRecipients(db, teamId), loadScopeMembers(db, context, community)]);
    const range = rangeFrom(matching.queue, recipients, { today: context.today, includeLeads: matching.showLeads, members });
    const pairs: Array<{ opportunityId: string; personId: string }> = [];
    for (const [opportunityId, people] of Array.from(range.pairs)) for (const p of people) if (OPEN_STATES.has(p.state)) pairs.push({ opportunityId, personId: p.personId });
    const names = new Map((directory?.people ?? []).map((p) => [p.id, p.fullName]));
    // Only the people in range for a notice with a date ahead are read, and never more than the cap.
    const ahead = Array.from(new Set(pairs.filter((p) => (index.byId.get(p.opportunityId)?.notice.due ?? "") >= context.today).map((p) => p.personId))).slice(0, MAX_RINGS);
    return { ...scope, view, matching: matching.matching, pairs, noticeOf: (id) => index.byId.get(id)?.notice, nameOf: (id) => names.get(id), rings: await loadRings(db, ahead) };
  }

  const [directory, index, matching, recipients, members, sent, watching] = await Promise.all([
    readDirectory(db),
    getCatalogIndex("current", context.today),
    loadMatching(db, context),
    loadRecipients(db, teamId),
    loadScopeMembers(db, context, community),
    loadSentTo(db, teamId),
    loadOpportunities(context, { ...DEFAULT_REQUEST, view: "watching", sort: "date", shown: MAX_SHOWN }, communitySlug).catch((e: unknown) => {
      console.warn(`[orbit:landscape] watched opportunities: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }),
  ]);
  const people = directory ? directory.people.filter((p) => !members || members.has(p.id)).map((p) => ({ id: p.id, name: p.fullName })) : null;
  const byPerson = pairsByPerson(matching.queue, recipients, { today: context.today, includeLeads: matching.showLeads });
  const openFor = new Map<string, number>();
  for (const [personId, pairs] of Array.from(byPerson)) openFor.set(personId, pairs.filter((x) => isOpenPair(x, index.byId.get(x.opportunityId)?.notice)).length);
  return { ...scope, view: "gaps", people, written: sent ? writtenTo(sent, recipients) : null, matching: matching.matching, openFor, watched: watching ? watchedGaps(watching.result.rows, watching.result.rows.length) : null };
}

/** The records Landscape is built from, for one view. The caller has already passed the gate (`getOrbitContext`). */
export async function loadLandscapeFacts(context: OrbitContext, communitySlug: string | null, view: LandscapeView): Promise<LandscapeFacts> {
  // The map of everyone reads Prospera's copy of Atlas through its own loader, in fixtures mode and on a live site alike.
  if (view === "connections") {
    const community = scopeCommunity(context, communitySlug);
    const answer = await loadConnections(context, communitySlug);
    return { today: context.today, community: community ? { label: community.label, slug: community.slug } : null, view, state: answer.state, pack: answer.state === "ready" ? answer.data.pack : null, map: answer.state === "ready" ? answer.data.scope : null };
  }
  if (!context.fixtures) return loadLive(context, communitySlug, view);
  // The watched notices come from the Opportunities screen's own answer, in fixtures mode as in a live team.
  const watching = view === "gaps" ? await loadOpportunities(context, { ...DEFAULT_REQUEST, view: "watching", sort: "date", shown: MAX_SHOWN }, communitySlug) : null;
  return fixtureLandscapeFacts({ community: communitySlug, view, watched: watching ? watchedGaps(watching.result.rows, watching.result.rows.length) : null });
}

/** Landscape, for one view. */
export async function loadLandscape(context: OrbitContext, communitySlug: string | null, view: LandscapeView): Promise<LandscapePage> {
  return buildLandscape(await loadLandscapeFacts(context, communitySlug, view));
}
