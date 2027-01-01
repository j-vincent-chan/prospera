/**
 * Reads one opportunity for its Orbit page (live map, "What each screen
 * uses"). Server only.
 *
 * Orbit keeps no facts of its own. Every read here is of a record the classic
 * screens already keep, through the loaders they already use, so the page
 * shows the same people with the same tiers and a decision made in either
 * interface shows in the other:
 *
 *   - who is in range, their tier, the reason and the records it cites:
 *     `loadNoticeFit`, with the cap the viewer's own leads switch sets. It is
 *     what the classic notice page and Discover read;
 *   - stored Poor grades and their reasons: `loadFitListForNotice`;
 *   - the team's decisions on this notice: `fit_match_decisions`, with the
 *     columns and the reader Discover uses, asked for one notice so a team
 *     with thousands of decisions is never cut short;
 *   - who has been written to and what was said: the notice's Outreach item,
 *     its recipients, and the Outreach board's own threads (`getMatchBoard`);
 *   - a published campus overlay: `overlayForOpportunity`.
 *
 * Nothing in `src/lib/fit/` is changed, and no result table is queried
 * directly (trap 6). Under the legacy engine the page says matching is not
 * set up.
 *
 * The one new table is `limited_submission_checks`. It is read tolerantly:
 * without it the campus process simply shows as not asked.
 *
 * A notice nobody has been assessed against may have early looks on file
 * (`forecast_early_looks`, made from a forecast's short summary). They are
 * read tolerantly too, and only for such a notice: an assessment replaces
 * them.
 *
 * Nothing here writes, sends, or calls a model. In fixtures mode there is no
 * database at all, and the invented page is built instead.
 */
import { isTargetedScope } from "@/lib/funding-opportunities/announcement-scope";
import { fitAccount } from "@/lib/orbit/opportunity/account";
import { directEvidence } from "@/lib/fit/v3/display";
import { earlyLookKey, noticeText } from "@/lib/fit/v3/early-look";
import type { Reading } from "@/lib/fit/v3/reader";
import { currentReading } from "@/lib/fit/v3/readings";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadTeamFitEngine, type FitEngine } from "@/lib/fit/flag";
import { loadFitListForNotice, loadFitVerdictsForNoticeInvestigators } from "@/lib/fit/results";
import { plainWhyLine } from "@/lib/fit/verdicts";
import { resolveFundingOpportunityDescription } from "@/lib/funding-opportunities/display-text";
import { lookupMechanismTaxonomy } from "@/lib/funding-opportunities/mechanism-taxonomy";
import { loadNoticeFit, type NoticeFit } from "@/lib/funding-opportunities/notice-fit";
import { resolveNoticeLinks } from "@/lib/funding-opportunities/notice-links";
import { readNotice } from "@/lib/orbit/opportunity/notice-reading";
import { aboutFactsOf, NOTICE_COLUMNS, type NoticeRow } from "@/lib/orbit/opportunity/notice-row";
import { internalRoutingDate, parseCycles } from "@/lib/funding-opportunities/receipt-cycles";
import { getMatchBoard } from "@/lib/home/cached";
import { overlayForOpportunity } from "@/lib/institution/curated";
import type { OrbitContext } from "@/lib/orbit/context";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import { CATALOG_SOURCE, codesOf, toCatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { loadScopeMembers } from "@/lib/orbit/opportunities/load";
import { isCheckState, type CampusCheck, type PublishedOverlay } from "@/lib/orbit/opportunity/campus";
import { detectInstitutionLimit } from "@/lib/orbit/opportunity/limited-detect";
import { buildOpportunityPage, type EarlyFacts, type Matching, type OpportunityPage, type PageFacts, type PersonFacts, type PersonRecipient, type ThreadLine } from "@/lib/orbit/opportunity/model";
import { awardYearOf, readAtlasAwardYears } from "@/lib/orbit/people/atlas-source";
import { peopleAtlasOn } from "@/lib/orbit/people/atlas-on";
import { scopeCommunity } from "@/lib/orbit/served";
import { storedTier } from "@/lib/orbit/state";
import { firstEvidence } from "@/lib/outreach/draft-queries";
import { loadMatchBoard } from "@/lib/outreach/match-queries";
import type { PursuitStage } from "@/lib/outreach/matches";
import type { Outcome, RecipientStatus } from "@/lib/outreach/types";
import { DECISION_COLUMNS, fromDecisionRow, type DecisionRow, type MatchDecision } from "@/lib/review/decisions";
import { loadShowExploratory } from "@/lib/review/queries";
import { academicRank, exploratoryCapFor } from "@/lib/review/queue";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { createClient } from "@/lib/supabase/server";

const MISSING = /could not find the .*column|column .* does not exist|could not find the table|schema cache|relation .* does not exist/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How many ruled-out pairs the folded list reads. Past this it says there are more. */
export const RULED_OUT_LIMIT = 100;

const warn = (what: string, message: string) => {
  if (!MISSING.test(message)) console.warn(`[orbit] ${what}: ${message}`);
};

/**
 * The plain-English readings on file for this notice's in-range people, each
 * checked against the answer it was written from (`currentReading`): written
 * from exactly that answer, for the grade on show, and still passing every
 * check. Tolerant throughout: a database without the table, a failed read or
 * a reading that no longer fits gives nothing, and the panel shows the
 * assessment as it did before readings existed.
 */
export async function loadReadings(db: SupabaseClient, opportunityId: string, ids: readonly string[], engine: FitEngine): Promise<Map<string, Reading>> {
  const out = new Map<string, Reading>();
  if (engine !== "fit-v3" || !ids.length) return out;
  try {
    const { data, error } = await db.from("fit_v3_readings").select("investigator_id, of, text").eq("opportunity_id", opportunityId).limit(1000);
    if (error || !data?.length) return out;
    const wanted = new Set(ids);
    const stored = new Map((data as Array<{ investigator_id: string; of: string; text: unknown }>).filter((r) => wanted.has(r.investigator_id)).map((r) => [r.investigator_id, r] as const));
    if (!stored.size) return out;
    // The reading is checked against the stored answer itself, which the list read does not carry.
    const answers = await loadFitVerdictsForNoticeInvestigators(db, opportunityId, Array.from(stored.keys()), { engine });
    if (!answers.available || answers.error) return out;
    for (const r of answers.rows) {
      const reading = currentReading(stored.get(r.investigator_id), directEvidence(r), r.tier);
      if (reading) out.set(r.investigator_id, reading);
    }
  } catch (e) {
    warn("readings", e instanceof Error ? e.message : String(e));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Narrow reads. Each is bounded, and each degrades to "not on file".
// ---------------------------------------------------------------------------

/** The team's decisions on one notice, by investigator. `available` is false where the decisions table is not there, and then none can be recorded either. */
async function loadDecisions(db: SupabaseClient, teamId: string, opportunityId: string): Promise<{ available: boolean; byPerson: Map<string, MatchDecision> }> {
  const byPerson = new Map<string, MatchDecision>();
  const { data, error } = await db.from("fit_match_decisions").select(DECISION_COLUMNS).eq("team_id", teamId).eq("opportunity_id", opportunityId).limit(2000);
  if (error) {
    warn("fit_match_decisions", error.message);
    return { available: false, byPerson };
  }
  for (const r of (data ?? []) as DecisionRow[]) {
    const d = fromDecisionRow(r);
    if (d) byPerson.set(d.investigatorId, d);
  }
  return { available: true, byPerson };
}

type RecipientRow = { id: string; investigator_id: string | null; status: RecipientStatus; contacted_at: string | null; replied_at: string | null; contact_count?: number | null; pursuit_stage?: PursuitStage | null; pursuit_outcome?: Outcome | null; next_step_date?: string | null };

async function loadOutreach(db: SupabaseClient, teamId: string, opportunityId: string): Promise<{ itemId: string | null; recipients: Map<string, PersonRecipient> }> {
  const recipients = new Map<string, PersonRecipient>();
  // A team has one item for a notice. Nothing in the schema forbids a second, so every one is read and the oldest is the one linked to.
  const items = await db.from("outreach_items").select("id").eq("team_id", teamId).eq("opportunity_id", opportunityId).order("created_at", { ascending: true }).limit(20);
  if (items.error) warn("outreach_items", items.error.message);
  const itemIds = ((items.data ?? []) as Array<{ id: string }>).map((i) => i.id);
  const itemId = itemIds[0] ?? null;
  if (!itemId) return { itemId: null, recipients };
  const read = async (columns: string) => (await db.from("outreach_recipients").select(columns).in("item_id", itemIds).eq("kind", "person").is("removed_at", null).limit(1000)) as unknown as { data: RecipientRow[] | null; error: { message: string } | null };
  let res = await read("id, investigator_id, status, contacted_at, replied_at, contact_count, pursuit_stage, pursuit_outcome, next_step_date");
  // Before the match-stage migration: the rows without their stage, as the Outreach board reads them.
  if (res.error && MISSING.test(res.error.message)) res = await read("id, investigator_id, status, contacted_at, replied_at, contact_count");
  if (res.error) {
    warn("outreach_recipients", res.error.message);
    return { itemId, recipients };
  }
  for (const r of res.data ?? []) {
    // Where a person is on two items, the one that has gone furthest stands.
    if (!r.investigator_id || (recipients.has(r.investigator_id) && r.status === "selected")) continue;
    recipients.set(r.investigator_id, { id: r.id, status: r.status, removedAt: null, pursuitStage: r.pursuit_stage ?? null, pursuitOutcome: r.pursuit_outcome ?? null, pursuitNote: null, contactedAt: r.contacted_at, repliedAt: r.replied_at, nextStepDate: r.next_step_date ?? null, sentCount: r.contact_count ?? null });
  }
  return { itemId, recipients };
}

async function loadOverlay(db: SupabaseClient, opportunityId: string, today: string): Promise<PublishedOverlay | null> {
  try {
    // Not as a curator: a draft overlay is not a published fact, and is not shown.
    const row = await overlayForOpportunity(db, opportunityId, { today, viewerId: null, viewerIsCurator: false });
    if (!row || row.status === "draft") return null;
    return { internalDue: row.internalIso ? row.internalIso.slice(0, 10) : null, cap: row.overlay.cap, listUrl: row.overlay.infoready_url };
  } catch (e) {
    warn("limited_submission_overlays", e instanceof Error ? e.message : String(e));
    return null;
  }
}

/** The team's own record of the campus process. Null for none, and for a database without the table. */
export async function loadCampusCheck(db: SupabaseClient, teamId: string, opportunityId: string): Promise<CampusCheck | null> {
  const { data, error } = await db.from("limited_submission_checks").select("state, reported_due, note, updated_by, updated_at").eq("team_id", teamId).eq("opportunity_id", opportunityId).maybeSingle();
  if (error) {
    warn("limited_submission_checks", error.message);
    return null;
  }
  const r = data as { state?: unknown; reported_due?: string | null; note?: string | null; updated_by?: string | null; updated_at?: string } | null;
  if (!r || !isCheckState(r.state) || !r.updated_at) return null;
  return { state: r.state, reportedDue: r.reported_due ? r.reported_due.slice(0, 10) : null, note: r.note ?? null, updatedBy: r.updated_by ?? null, updatedByName: null, updatedAt: r.updated_at };
}

async function loadWatched(db: SupabaseClient, teamId: string, opportunityId: string): Promise<boolean> {
  const { data, error } = await db.from("opportunity_watches").select("opportunity_id").eq("team_id", teamId).eq("opportunity_id", opportunityId).limit(1);
  if (error) warn("opportunity_watches", error.message);
  return Boolean((data ?? []).length);
}

async function loadConsults(db: SupabaseClient, teamId: string, opportunityId: string): Promise<Array<{ id: string; on: string; note: string | null }>> {
  const { data, error } = await db.from("fit_consult_requests").select("investigator_id, note, created_at").eq("team_id", teamId).eq("opportunity_id", opportunityId).eq("status", "open").order("created_at", { ascending: true }).limit(20);
  if (error) {
    warn("fit_consult_requests", error.message);
    return [];
  }
  return ((data ?? []) as Array<{ investigator_id: string; note: string | null; created_at: string }>).map((r) => ({ id: r.investigator_id, on: r.created_at, note: r.note }));
}

type PersonRow = { id: string; full_name: string; home_department: string | null; rank: string | null; research_community_id: string | null; do_not_contact_at: string | null };

async function loadPeople(db: SupabaseClient, ids: readonly string[]): Promise<{ byId: Map<string, PersonRow>; community: Map<string, string> }> {
  const byId = new Map<string, PersonRow>();
  const community = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db.from("investigators").select("id, full_name, home_department, rank, research_community_id, do_not_contact_at").in("id", ids.slice(i, i + 200)).is("archived_at", null);
    if (error) warn("investigators", error.message);
    for (const p of (data ?? []) as PersonRow[]) byId.set(p.id, p);
  }
  // The community's label, read on its own: `investigators` has two relationships to `pipeline_communities`, so the embed is refused (trap 13).
  const communityIds = Array.from(new Set(Array.from(byId.values()).map((p) => p.research_community_id).filter((x): x is string => Boolean(x))));
  if (communityIds.length) {
    const { data, error } = await db.from("pipeline_communities").select("id, label").in("id", communityIds);
    if (error) warn("pipeline_communities", error.message);
    for (const c of (data ?? []) as Array<{ id: string; label: string }>) community.set(c.id, c.label);
  }
  return { byId, community };
}

/** The latest year in each person's award record. Null when the record could not be read, which is not the same as holding nothing. */
async function loadLastFunded(db: SupabaseClient, ids: readonly string[]): Promise<Map<string, number> | null> {
  const out = new Map<string, number>();
  if (!ids.length) return out;
  const read = (filtered: boolean) =>
    fetchAllRows<{ investigator_id: string; fiscal_year: number | null }>(async (from, to) => {
      const q = db.from("investigator_nih_grants").select("investigator_id, fiscal_year").in("investigator_id", ids as string[]);
      // An award a person said is not theirs is not part of their record.
      return await (filtered ? q.neq("identity_status", "rejected") : q).order("id", { ascending: true }).range(from, to);
    }, { maxRows: 20_000 });
  let res = await read(true);
  if (res.error && MISSING.test(res.error)) res = await read(false);
  if (res.error) {
    warn("investigator_nih_grants", res.error);
    return null;
  }
  for (const r of res.data) {
    const year = Number(r.fiscal_year);
    if (Number.isFinite(year) && year > (out.get(r.investigator_id) ?? 0)) out.set(r.investigator_id, year);
  }
  return out;
}

async function loadFlags(db: SupabaseClient, opportunityId: string, ids: readonly string[]): Promise<Map<string, { reason: string; labeler: string | null }>> {
  const out = new Map<string, { reason: string; labeler: string | null }>();
  if (!ids.length) return out;
  const { data, error } = await db.from("fit_labels").select("investigator_id, reason, labeler").eq("opportunity_id", opportunityId).eq("source", "pair_flag").in("investigator_id", ids as string[]);
  if (error) warn("fit_labels", error.message);
  for (const f of (data ?? []) as Array<{ investigator_id: string; reason: string | null; labeler: string | null }>) if (f.reason) out.set(f.investigator_id, { reason: f.reason, labeler: f.labeler });
  return out;
}

async function loadNames(db: SupabaseClient, ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = Array.from(new Set(ids));
  if (!unique.length) return out;
  const { data, error } = await db.from("profiles").select("id, full_name").in("id", unique);
  if (error) warn("profiles", error.message);
  for (const p of (data ?? []) as Array<{ id: string; full_name: string | null }>) if (p.full_name?.trim()) out.set(p.id, p.full_name.trim());
  return out;
}

async function loadThreads(db: SupabaseClient, context: OrbitContext, opportunityId: string): Promise<Map<string, ThreadLine[]>> {
  const out = new Map<string, ThreadLine[]>();
  const opts = { teamId: context.team.id, viewerId: context.viewer.id, routing: context.routing, today: context.today };
  try {
    const board = await getMatchBoard(opts, () => loadMatchBoard(db, opts));
    for (const row of board.rows) if (row.opportunityId === opportunityId) out.set(row.investigatorId, row.thread);
  } catch (e) {
    warn("outreach board", e instanceof Error ? e.message : String(e));
  }
  return out;
}

type EarlyLookRow = { investigator_id: string; grade: string; why: string; notice_key: string; at: string };

/** Every early look on file for one notice, whatever its grade. Empty on a database without the table. */
async function loadEarlyLooks(db: SupabaseClient, opportunityId: string): Promise<EarlyLookRow[]> {
  const { data, error } = await db.from("forecast_early_looks").select("investigator_id, grade, why, notice_key, at").eq("opportunity_id", opportunityId).order("investigator_id").limit(200);
  if (error) {
    warn("early looks", error.message);
    return [];
  }
  return (data ?? []) as EarlyLookRow[];
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

const matchingOf = (bucket: string, engine: FitEngine, fit: NoticeFit | null): Matching => {
  if (engine === "legacy") return "not_set_up";
  if (bucket === "closed") return "closed";
  if (!fit || fit.state === "unavailable") return "unavailable";
  if (bucket === "forecasted" || fit.state === "unscored" || fit.state === "closed" || fit.state === "legacy") return "unassessed";
  return "ready";
};

async function loadLive(context: OrbitContext, id: string, communitySlug: string | null): Promise<PageFacts | null> {
  if (!UUID.test(id)) return null;
  const db = createClient();
  const teamId = context.team.id;
  const { today } = context;

  const found = await db.from(CATALOG_SOURCE).select(NOTICE_COLUMNS).eq("id", id).maybeSingle();
  if (found.error) throw new Error(`funding_opportunities: ${found.error.message}`);
  if (!found.data) return null;
  const row = found.data as unknown as NoticeRow;
  const notice = toCatalogNotice(row, today);
  const community = scopeCommunity(context, communitySlug);

  const [engine, showLeads] = await Promise.all([loadTeamFitEngine(db, teamId), loadShowExploratory(db, context.viewer.id)]);
  const assessed = engine !== "legacy";

  const [fit, poor, decisions, outreach, overlay, check, watched, consults, members] = await Promise.all([
    assessed
      ? loadNoticeFit(db, { opportunityId: id, statusBucket: notice.bucket, fitEngine: engine, limit: 500, exploratoryCap: exploratoryCapFor(showLeads), audience: "strategist", mode: "verdicts" }).catch((e: unknown) => {
          console.warn(`[orbit] notice fit: ${e instanceof Error ? e.message : String(e)}`);
          return null;
        })
      : Promise.resolve(null),
    assessed && notice.bucket !== "closed" ? loadFitListForNotice(db, id, { engine, tiers: ["poor"], limit: RULED_OUT_LIMIT + 1 }) : Promise.resolve(null),
    assessed ? loadDecisions(db, teamId, id) : Promise.resolve({ available: false, byPerson: new Map<string, MatchDecision>() }),
    loadOutreach(db, teamId, id),
    loadOverlay(db, id, today),
    loadCampusCheck(db, teamId, id),
    loadWatched(db, teamId, id),
    loadConsults(db, teamId, id),
    loadScopeMembers(db, context, community),
  ]);

  const matching = matchingOf(notice.bucket, engine, fit);
  // An early look stands only while nobody has been assessed against the notice, so it is read only then.
  const earlyLooks = matching === "unassessed" ? await loadEarlyLooks(db, id) : [];
  const flaggedEarly = earlyLooks.filter((l) => l.grade === "Strong" || l.grade === "Moderate");

  const matches = fit?.matches ?? [];
  const inRange = new Set(matches.map((m) => m.investigatorId));
  // People the office put on the notice in Outreach whom the list above does not hold.
  const extras = Array.from(outreach.recipients.keys()).filter((pid) => !inRange.has(pid));
  const poorRows = poor && poor.available && !poor.error ? poor.rows : [];
  if (poor?.error) warn("ruled out", poor.error);
  const poorIds = poorRows.slice(0, RULED_OUT_LIMIT).map((r) => r.investigator_id);
  const listed = [...Array.from(inRange), ...extras];

  // The award record is Atlas's wherever the People pages are, so a person's year is the same on both.
  const fromAtlas = peopleAtlasOn(context);
  const [people, lastFunded, atlasYears, flags, threads, extraFit, poorDetail, readings] = await Promise.all([
    loadPeople(db, Array.from(new Set([...listed, ...poorIds, ...consults.map((c) => c.id), ...flaggedEarly.map((l) => l.investigator_id)]))),
    fromAtlas ? Promise.resolve(null) : loadLastFunded(db, listed),
    fromAtlas && listed.length ? readAtlasAwardYears(db) : Promise.resolve(null),
    loadFlags(db, id, Array.from(inRange)),
    outreach.itemId ? loadThreads(db, context, id) : Promise.resolve(new Map<string, ThreadLine[]>()),
    assessed && extras.length ? loadFitVerdictsForNoticeInvestigators(db, id, extras, { engine }) : Promise.resolve(null),
    // The ruled-out list says what brought each person up. That is in the stored answer, which the list read above does not carry.
    assessed && poorIds.length ? loadFitVerdictsForNoticeInvestigators(db, id, poorIds, { engine, tiers: ["poor"] }).catch(() => null) : Promise.resolve(null),
    assessed ? loadReadings(db, id, Array.from(inRange), engine) : Promise.resolve(new Map<string, Reading>()),
  ]);
  const consideredFor = new Map((poorDetail && poorDetail.available && !poorDetail.error ? poorDetail.rows : []).flatMap((r) => {
    const capability = fitAccount(directEvidence(r))?.capability;
    return capability ? [[r.investigator_id, capability] as const] : [];
  }));
  const names = await loadNames(db, [context.viewer.id, check?.updatedBy, ...Array.from(flags.values()).map((f) => f.labeler)].filter((x): x is string => Boolean(x)));

  const roleOf = (pid: string, department: string | null): string | null => {
    const p = people.byId.get(pid);
    return [department?.trim() || p?.home_department?.trim() || null, p?.research_community_id ? (people.community.get(p.research_community_id) ?? null) : null, academicRank(p?.rank)].filter(Boolean).join(" · ") || null;
  };
  const common = (pid: string) => ({
    decision: decisions.byPerson.get(pid) ?? null,
    recipient: outreach.recipients.get(pid) ?? null,
    doNotContact: Boolean(people.byId.get(pid)?.do_not_contact_at),
    ...(fromAtlas ? { ...awardYearOf(atlasYears, pid), awardsRead: atlasYears != null } : { lastFundedYear: lastFunded?.get(pid) ?? null, awardsRead: lastFunded != null }),
    thread: threads.get(pid) ?? [],
  });

  const rows: PersonFacts[] = matches.map((m) => {
    const v = m.verdicts;
    const flag = flags.get(m.investigatorId);
    return {
      id: m.investigatorId,
      name: m.fullName,
      role: roleOf(m.investigatorId, m.department),
      tier: storedTier(m.fitTier),
      cannotAssess: v?.label === "cannot_assess",
      label: v?.label ?? m.fitTier,
      why: v?.reason?.trim() || m.why,
      gap: v?.caveat.text?.trim() || null,
      gaps: m.disclosure?.gaps ?? [],
      eligibility: v?.eligibility.text?.trim() ? { text: v.eligibility.text.trim(), settled: v.eligibility.tone === "ok" } : null,
      cited: m.disclosure?.items ?? [],
      account: m.account ?? null,
      reading: readings.get(m.investigatorId) ?? null,
      lead: firstEvidence(m.rationale?.evidence ?? []),
      flag: flag ? { reason: flag.reason, by: flag.labeler ? (names.get(flag.labeler) ?? null) : null } : null,
      ...common(m.investigatorId),
    };
  });
  const extraTier = new Map((extraFit && extraFit.available && !extraFit.error ? extraFit.rows : []).map((r) => [r.investigator_id, r]));
  for (const pid of extras) {
    const p = people.byId.get(pid);
    if (!p) continue;
    const r = extraTier.get(pid);
    rows.push({
      id: pid,
      name: p.full_name,
      role: roleOf(pid, null),
      // An assessment the list above left out: a Poor grade, or a lead this person chose not to see. Either way it is what is stored.
      tier: r ? storedTier(r.tier) : null,
      cannotAssess: false,
      label: r ? (r.tier === "poor" ? "ruled_out" : r.tier) : null,
      why: r ? plainWhyLine(r) : null,
      gap: null,
      gaps: [],
      eligibility: null,
      cited: [],
      account: r ? fitAccount(directEvidence(r)) : null,
      flag: null,
      ...common(pid),
    });
  }

  const summaryKey = earlyLooks.length ? earlyLookKey(noticeText({ title: row.title, agency: row.agency, description: row.description })) : null;
  const early: EarlyFacts | null = earlyLooks.length
    ? {
        looks: flaggedEarly.flatMap((l) => {
          const p = people.byId.get(l.investigator_id);
          return p ? [{ id: l.investigator_id, name: p.full_name, role: roleOf(l.investigator_id, null), grade: l.grade as "Strong" | "Moderate", why: l.why }] : [];
        }),
        looked: earlyLooks.length,
        on: earlyLooks.reduce<string | null>((latest, l) => (!latest || l.at > latest ? l.at : latest), null),
        revised: earlyLooks.some((l) => l.notice_key !== summaryKey),
      }
    : null;

  const facts: PageFacts = {
    today,
    calendar: context.calendar,
    notice,
    summary: resolveFundingOpportunityDescription({ description: row.description, raw_payload_json: row.raw_payload_json }) || null,
    about: aboutFactsOf(row),
    reading: readNotice(row.guide_sections),
    cycles: parseCycles(row.receipt_cycles),
    standing: row.standard_dates_apply === true,
    teamAward: codesOf(notice.code).some((c) => ["multi_project", "center"].includes(lookupMechanismTaxonomy(c)?.scale ?? "")),
    // What the notice asks for decides, where it has been classified. Before that, a request for applications is targeted by definition.
    targeted: notice.scope ? isTargetedScope(notice.scope) : /^RFA-/i.test(notice.number ?? ""),
    routing: context.routing && notice.due && notice.bucket === "open" ? internalRoutingDate(notice.due, context.routing) : null,
    links: { notice: resolveNoticeLinks(row).primary?.url ?? null, classic: context.classicAvailable ? `/opportunities/${id}` : null },
    watched,
    matching,
    canDecide: matching === "ready" && decisions.available,
    people: rows,
    ruledOut: poorIds.flatMap((pid, i) => {
      const p = people.byId.get(pid);
      return p ? [{ id: pid, name: p.full_name, reason: plainWhyLine(poorRows[i]!), considered: consideredFor.get(pid) ?? null }] : [];
    }),
    ruledOutMore: poorRows.length > RULED_OUT_LIMIT,
    askedThemselves: consults.flatMap((c) => {
      const p = people.byId.get(c.id);
      return p ? [{ id: c.id, name: p.full_name, on: c.on, note: c.note }] : [];
    }),
    overlay,
    check: check ? { ...check, updatedByName: check.updatedBy ? (names.get(check.updatedBy) ?? null) : null } : null,
    // The notice's own words are read only where no published record already says it is limited.
    finding: overlay ? null : detectInstitutionLimit({ sections: row.guide_sections, summary: typeof row.description === "string" ? row.description : null }),
    viewer: { id: context.viewer.id, name: names.get(context.viewer.id) ?? null },
    office: context.team.name,
    outreachLinks: context.classicAvailable,
    itemId: outreach.itemId,
    community: community && members ? { label: community.label, members } : null,
    early,
  };
  return facts;
}

/**
 * One opportunity's page, or null when there is no such notice. Fixtures
 * mode builds the invented page and reads nothing.
 */
export async function loadOpportunity(context: OrbitContext, id: string, communitySlug: string | null): Promise<OpportunityPage | null> {
  const facts = await loadOpportunityFacts(context, id, communitySlug);
  return facts ? buildOpportunityPage(facts) : null;
}

/** The records the page is built from, before they become a page. The composer starts from the same ones, so it can never disagree with the row it was opened from. */
export async function loadOpportunityFacts(context: OrbitContext, id: string, communitySlug: string | null): Promise<PageFacts | null> {
  if (context.fixtures) return fixturePageFacts(id, { community: communitySlug, includeLeads: false });
  return loadLive(context, id, communitySlug);
}
