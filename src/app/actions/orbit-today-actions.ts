"use server";

/**
 * What Today's rows write (spec section 2).
 *
 * Orbit keeps no record of its own here. Each action goes through the
 * classic action that already writes the record, so the same checks run, the
 * same side effects follow, and Discover and Outreach are revalidated as
 * they are from the classic screens:
 *
 *   - Shortlist: `decideMatchAction`, once for each person. A shortlisted
 *     person is queued on the notice in Outreach, and nothing is sent;
 *   - Not for us / Not pursuing: `dismissNoticeAction`, Discover's own
 *     "Dismiss all", which touches only people nobody has decided on;
 *   - Mark developing / Close / Let it go: `setMatchStageAction`.
 *
 * Nothing here sends a message. Writing goes through the composer, where a
 * person reads the message and presses Send.
 *
 * **Undo reverses that change only, and refuses if someone has changed the
 * record since.** Each write answers with the stamp the record carried when
 * it was done. Undo reads the record again first, and steps back only where
 * the stamp still stands:
 *
 *   - a shortlist is undone for the people whose decision is still the one
 *     made here and who have not been written to since;
 *   - a set-aside is undone through `undoClearedAction`, which removes only
 *     the decisions that are still the automatic ones this made;
 *   - a stage is put back only if the match's stage has not moved since.
 *
 * Every action is wrapped with `orbitAction` (fixtures mode answers and
 * stops, before any session is read) and passes `requireOrbit`.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { markDiscoverVisitAction } from "@/app/actions/data-source-actions";
import { restoreMatchStageAction, setMatchStageAction } from "@/app/actions/outreach-match-actions";
import { decideMatchAction, dismissNoticeAction, undoClearedAction, undoDecisionAction } from "@/app/actions/review-actions";
import { getOrbitContext } from "@/lib/orbit/context";
import { orbitAction, type FixturesResult } from "@/lib/orbit/fixtures/action";
import { orbitFixtures } from "@/lib/orbit/fixtures/mode";
import { loadOpportunityFacts } from "@/lib/orbit/opportunity/load";
import { buildOpportunityPage } from "@/lib/orbit/opportunity/model";
import { chosenCommunity, TODAY_PATHS } from "@/lib/orbit/paths";
import { loadPagePhotos } from "@/lib/orbit/photos-load";
import { requireOrbit } from "@/lib/orbit/require-orbit";
import { STATE_WORD } from "@/lib/orbit/state";
import type { OrbitTier } from "@/lib/orbit/tiers";
import type { PursuitStage } from "@/lib/outreach/matches";
import type { OutreachStage } from "@/lib/outreach/types";

type Fail = { ok: false; error: string };
type Result<T = object> = ({ ok: true } & T) | Fail;
type Guard = Extract<Awaited<ReturnType<typeof requireOrbit>>, { ok: true }>;

const uuid = z.string().uuid();
const MAX_PEOPLE = 60;

/** What Undo says when the record has moved on. */
const CHANGED = "Someone has changed this since. Nothing was undone.";

function revalidateOrbit(opportunityId: string) {
  revalidatePath(`/orbit/opportunities/${opportunityId}`);
  revalidatePath("/orbit/opportunities");
  for (const path of TODAY_PATHS) revalidatePath(path);
}

// ---------------------------------------------------------------------------
// The visit
// ---------------------------------------------------------------------------

const markVisit = orbitAction(async (): Promise<Result> => {
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  // The same stamp Discover keeps, so "new since the last visit" means one thing in both.
  return markDiscoverVisitAction();
});

/** Stamps the visit, so "New" moves forward across days. Fixtures mode stamps nothing. */
export async function markTodayVisitAction(): Promise<Result | FixturesResult> {
  return markVisit();
}

// ---------------------------------------------------------------------------
// Shortlist, and its Undo
// ---------------------------------------------------------------------------

const shortlistInput = z.object({ opportunityId: uuid, people: z.array(uuid).min(1).max(MAX_PEOPLE) });

export type Shortlisted = { investigatorId: string; decidedAt: string };

const shortlist = orbitAction(async (input: z.input<typeof shortlistInput>): Promise<Result<{ done: Shortlisted[]; failed: number }>> => {
  const parsed = shortlistInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose who to shortlist." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const done: Shortlisted[] = [];
  let firstError: string | null = null;
  // One at a time: each confirmation takes a queue place in Outreach, and two at once could make the notice's item twice.
  for (const investigatorId of Array.from(new Set(parsed.data.people))) {
    const res = await decideMatchAction({ opportunityId: parsed.data.opportunityId, investigatorId, status: "confirmed" });
    if (res.ok) done.push({ investigatorId, decidedAt: res.decision.decidedAt });
    else firstError ??= res.error;
  }
  if (!done.length) return { ok: false, error: firstError ?? "Nobody could be shortlisted." };
  revalidateOrbit(parsed.data.opportunityId);
  return { ok: true, done, failed: parsed.data.people.length - done.length };
});

/** Shortlist these people for the notice. Each is queued on it in Outreach, and nothing is sent. */
export async function shortlistNoticeAction(input: z.input<typeof shortlistInput>): Promise<Result<{ done: Shortlisted[]; failed: number }> | FixturesResult> {
  return shortlist(input);
}

/** The decisions as they stand now, by person. */
async function decisionsNow(guard: Guard, opportunityId: string, ids: readonly string[]): Promise<Result<{ byPerson: Map<string, { status: string; decidedAt: string }> }>> {
  const { data, error } = await guard.admin.from("fit_match_decisions").select("investigator_id, status, decided_at").eq("team_id", guard.actor.teamId).eq("opportunity_id", opportunityId).in("investigator_id", [...ids]);
  if (error) return { ok: false, error: "The record could not be read, so nothing was undone." };
  return { ok: true, byPerson: new Map(((data ?? []) as Array<{ investigator_id: string; status: string; decided_at: string }>).map((r) => [r.investigator_id, { status: r.status, decidedAt: r.decided_at }])) };
}

/** Of these people, the ones somebody has written to on this notice, or moved on, since they were queued. */
async function writtenTo(guard: Guard, opportunityId: string, ids: readonly string[]): Promise<Result<{ ids: Set<string> }>> {
  const { data, error } = await guard.admin
    .from("outreach_recipients")
    .select("investigator_id, status, pursuit_stage, outreach_items!inner(team_id, opportunity_id)")
    .eq("outreach_items.team_id", guard.actor.teamId)
    .eq("outreach_items.opportunity_id", opportunityId)
    .eq("kind", "person")
    .is("removed_at", null)
    .in("investigator_id", [...ids]);
  if (error) return { ok: false, error: "The record could not be read, so nothing was undone." };
  return { ok: true, ids: new Set(((data ?? []) as Array<{ investigator_id: string; status: string; pursuit_stage?: string | null }>).filter((r) => r.status !== "selected" || r.pursuit_stage).map((r) => r.investigator_id)) };
}

const sameMoment = (a: string, b: string): boolean => a === b || Date.parse(a) === Date.parse(b);

const undoShortlistInput = z.object({ opportunityId: uuid, people: z.array(z.object({ investigatorId: uuid, decidedAt: z.string().min(10).max(40) })).min(1).max(MAX_PEOPLE) });

const undoShortlist = orbitAction(async (input: z.input<typeof undoShortlistInput>): Promise<Result<{ undone: number; changed: number }>> => {
  const parsed = undoShortlistInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const { opportunityId, people } = parsed.data;
  const ids = people.map((p) => p.investigatorId);
  const [now, written] = await Promise.all([decisionsNow(guard, opportunityId, ids), writtenTo(guard, opportunityId, ids)]);
  if (!now.ok) return now;
  if (!written.ok) return written;
  // Only where the decision is still the one made here, and nobody has been written to since.
  const still = people.filter((p) => {
    const d = now.byPerson.get(p.investigatorId);
    return d?.status === "confirmed" && sameMoment(d.decidedAt, p.decidedAt) && !written.ids.has(p.investigatorId);
  });
  if (!still.length) return { ok: false, error: CHANGED };
  let undone = 0;
  for (const p of still) {
    const res = await undoDecisionAction({ opportunityId, investigatorId: p.investigatorId });
    if (res.ok) undone += 1;
  }
  if (!undone) return { ok: false, error: "That could not be undone. Nothing was changed." };
  revalidateOrbit(opportunityId);
  return { ok: true, undone, changed: people.length - undone };
});

/** Undo of a shortlist: back to New, for the people whose record has not moved since. */
export async function undoShortlistNoticeAction(input: z.input<typeof undoShortlistInput>): Promise<Result<{ undone: number; changed: number }> | FixturesResult> {
  return undoShortlist(input);
}

// ---------------------------------------------------------------------------
// Not for us / Not pursuing, and its Undo
// ---------------------------------------------------------------------------

const setAside = orbitAction(async (input: z.input<typeof shortlistInput>): Promise<Result<{ cleared: string[] }>> => {
  const parsed = shortlistInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const res = await dismissNoticeAction({ opportunityId: parsed.data.opportunityId, investigatorIds: parsed.data.people });
  if (!res.ok) return res;
  // Someone a teammate has already decided on is left as they are, so there may be nothing to do.
  if (!res.cleared.length) return { ok: false, error: "Everyone on this notice has been decided on already. Nothing was changed." };
  revalidateOrbit(parsed.data.opportunityId);
  return { ok: true, cleared: res.cleared };
});

/** Set a notice aside for the team: the people nobody has decided on are cleared, as "Dismiss all" does in Discover. */
export async function setAsideNoticeAction(input: z.input<typeof shortlistInput>): Promise<Result<{ cleared: string[] }> | FixturesResult> {
  return setAside(input);
}

const undoSetAside = orbitAction(async (input: z.input<typeof shortlistInput>): Promise<Result<{ undone: number; changed: number }>> => {
  const parsed = shortlistInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  // Removes only the decisions that are still the automatic ones made here. One a teammate has since made their own stays.
  const res = await undoClearedAction({ opportunityId: parsed.data.opportunityId, investigatorIds: parsed.data.people });
  if (!res.ok) return res;
  if (!res.restored) return { ok: false, error: CHANGED };
  revalidateOrbit(parsed.data.opportunityId);
  return { ok: true, undone: res.restored, changed: parsed.data.people.length - res.restored };
});

/** Undo of a set-aside: the people it cleared are undecided again, unless someone has decided on them since. */
export async function undoSetAsideNoticeAction(input: z.input<typeof shortlistInput>): Promise<Result<{ undone: number; changed: number }> | FixturesResult> {
  return undoSetAside(input);
}

// ---------------------------------------------------------------------------
// A match's stage, and its Undo
// ---------------------------------------------------------------------------

const PURSUIT: readonly string[] = ["pursuing", "submitted", "outcome", "parked", "closed"];
const ITEM: readonly string[] = ["triage", "contacting", "developing", "submitted", "outcome", "parked"];

/** The match's stage as it stands, with the moment it last moved. Null for a match that is not this team's. */
async function stageNow(guard: Guard, recipientId: string): Promise<{ stage: string | null; stamp: string | null } | null> {
  const { data, error } = await guard.admin.from("outreach_recipients").select("pursuit_stage, pursuit_changed_at, outreach_items!inner(team_id)").eq("id", recipientId).eq("outreach_items.team_id", guard.actor.teamId).maybeSingle();
  if (error || !data) return null;
  const r = data as { pursuit_stage?: string | null; pursuit_changed_at?: string | null };
  return { stage: r.pursuit_stage ?? null, stamp: r.pursuit_changed_at ?? null };
}

const stageInput = z.object({ recipientId: uuid, opportunityId: uuid, stage: z.enum(["pursuing", "closed"]) });

export type StagePrevious = { stage: PursuitStage | null; itemStage: OutreachStage };

const setStage = orbitAction(async (input: z.input<typeof stageInput>): Promise<Result<{ previous: StagePrevious | null; stamp: string | null }>> => {
  const parsed = stageInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const res = await setMatchStageAction({ recipientId: parsed.data.recipientId, stage: parsed.data.stage });
  if (!res.ok) return res;
  const now = await stageNow(guard, parsed.data.recipientId);
  revalidateOrbit(parsed.data.opportunityId);
  return { ok: true, previous: res.previous ?? null, stamp: now?.stamp ?? null };
});

/** Mark a match developing, or close it for this round. The stage is the one Outreach keeps. */
export async function setTodayStageAction(input: z.input<typeof stageInput>): Promise<Result<{ previous: StagePrevious | null; stamp: string | null }> | FixturesResult> {
  return setStage(input);
}

const undoStageInput = z.object({
  recipientId: uuid,
  opportunityId: uuid,
  /** The stage this change set, and the moment it was set. */
  stage: z.enum(["pursuing", "closed"]),
  stamp: z.string().min(10).max(40),
  previous: z.object({ stage: z.string().refine((s) => PURSUIT.includes(s)).nullable(), itemStage: z.string().refine((s) => ITEM.includes(s)) }),
});

const undoStage = orbitAction(async (input: z.input<typeof undoStageInput>): Promise<Result> => {
  const parsed = undoStageInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  const guard = await requireOrbit("member");
  if (!guard.ok) return guard;
  const now = await stageNow(guard, parsed.data.recipientId);
  if (!now) return { ok: false, error: "The record could not be read, so nothing was undone." };
  if (now.stage !== parsed.data.stage || !now.stamp || !sameMoment(now.stamp, parsed.data.stamp)) return { ok: false, error: CHANGED };
  const res = await restoreMatchStageAction({ recipientId: parsed.data.recipientId, stage: parsed.data.previous.stage as PursuitStage | null, itemStage: parsed.data.previous.itemStage as OutreachStage });
  if (!res.ok) return res;
  revalidateOrbit(parsed.data.opportunityId);
  return { ok: true };
});

/** Undo of a stage change: the match back where it was, unless its stage has moved since. */
export async function undoTodayStageAction(input: z.input<typeof undoStageInput>): Promise<Result | FixturesResult> {
  return undoStage(input);
}

// ---------------------------------------------------------------------------
// Comparing the people in range (a read)
// ---------------------------------------------------------------------------

export type ComparePerson = {
  id: string;
  name: string;
  firstName: string;
  role: string | null;
  tier: OrbitTier;
  tierNote: string | null;
  /** The assessment's reason, in its own words. */
  why: string;
  /** Against, or to check: the gap, unsettled eligibility, days short of the usual run-up. */
  check: string[];
  /** What the assessment says about eligibility, where it was read. An unsettled one is among the checks too. */
  eligibility: { text: string; settled: boolean } | null;
  lastFunded: string;
  stateWord: string;
  /** Nobody has written to them yet, so they can be asked from here. */
  canAsk: boolean;
  /** Their photo: uploaded, or from UCSF Profiles. Null: the ring is drawn instead. */
  photo: string | null;
};

const compareInput = z.object({ opportunityId: uuid, community: z.string().trim().max(80).nullable().optional() });

/**
 * The people in range for one notice, side by side, for "Whom to ask". The
 * same records the opportunity's own page shows, built by the same model, so
 * the two cannot disagree. Reads only; in fixtures mode the answer is
 * invented.
 */
export async function comparePeopleAction(input: z.input<typeof compareInput>): Promise<Result<{ people: ComparePerson[] }>> {
  const parsed = compareInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request." };
  if (!orbitFixtures()) {
    const guard = await requireOrbit("member");
    if (!guard.ok) return guard;
  }
  try {
    const context = await getOrbitContext();
    const community = chosenCommunity(context.communities, parsed.data.community ?? null);
    const facts = await loadOpportunityFacts(context, parsed.data.opportunityId, community?.slug ?? null);
    if (!facts) return { ok: false, error: "That opportunity could not be opened." };
    const page = buildOpportunityPage(facts);
    const photos = await loadPagePhotos(context, page.people.rows.map((r) => r.id));
    return {
      ok: true,
      people: page.people.rows.map((r) => ({ photo: photos.get(r.id)?.url ?? null, id: r.id, name: r.name, firstName: r.firstName, role: r.role, tier: r.tier, tierNote: r.tierNote, why: r.why, check: r.evidence.against, eligibility: r.eligibility, lastFunded: r.lastFunded, stateWord: r.state ? STATE_WORD[r.state] : r.stateWord, canAsk: r.select })),
    };
  } catch (e) {
    console.warn(`[orbit:today] compare: ${e instanceof Error ? e.message : String(e)}`);
    return { ok: false, error: "The people could not be read. Try again." };
  }
}
