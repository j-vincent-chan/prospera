import { fitAccount, type FitAccount } from "@/lib/orbit/opportunity/account";
import { directEvidence } from "@/lib/fit/v3/display";
import { resultTable } from "@/lib/fit/flag";
/**
 * "Suggested recipients" (plan § PR 2.3; redesigned in fit-UX PR 3): who in
 * the directory fits one notice, read from `fit_results` — the nightly
 * sweep's rows, the same rows the investigator page
 * (`outreach/rank-opportunities.ts`) and Outreach (`outreach/suggest.ts`)
 * read, so the three surfaces show one tier per pair.
 *
 * Reads, all bounded, none per candidate: one of the notice's Strong /
 * Moderate / Exploratory rows (the **verdict** columns — the list six plus
 * `components`, `caps`, `flags` and `why_not`, which is what `fitVerdicts`
 * needs to name the gate, the rule or the floor that binds); one of the names
 * for every ranked row; **one of the notice's own fit profile and one of the
 * shown people's** (C3 — before fit-UX PR 3 this surface loaded neither, so
 * nothing here could see `sources.complete`, the notice's eligibility rules
 * or the paradigm lists); then at most one read per evidence kind for the
 * titles the rationales cite. No per-candidate RPC, no embedding, never a
 * model call in the render path.
 *
 * Flag (`teams.fit_engine`, the acting team): under `legacy` nothing is read
 * and the surface says the per-notice ranking lives in Outreach. The
 * tag-overlap engine that used to fill this list was retired in this PR for
 * every team (DECISIONS D8); fit-v1 output stays behind the flag until a
 * team is flipped, like the other two surfaces.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FitEngine } from "@/lib/fit/flag";
import { evidenceIdsToResolve, judgedOf, leadLineOf, needsProfileFallback, rationaleView, type FitAudience, type JudgedView, type RationaleView } from "@/lib/fit/explain-view";
import { auditView, type AuditContent } from "@/lib/fit/audit-view";
import { EMPTY_LOOKUP } from "@/lib/fit/inspect/evidence";
import { loadEvidenceLookup } from "@/lib/fit/inspect/load";
import { compareFitRows, loadFitListForNotice, loadFitVerdictsForNotice, newestComputedAt, SURFACED_TIERS, suggestionTierOf, type FitResultListRow, type FitResultSummaryRow, type FitResultVerdictRow } from "@/lib/fit/results";
import { demoted, EMPTY_DIRECTORY_COVERAGE, noticeChangedAfter, noticeChangedBanner, noticeSurfaceState, noticeTextMoved, type DirectoryCoverage, type FitState, type FitStateBanner } from "@/lib/fit/surface-states";
import type { EvidenceSummary, InvestigatorFitProfile, Tier } from "@/lib/fit/types";
import { personStatus, type DueField } from "@/lib/fit/verdict-fields";
import { verdictPanel, type PanelContent } from "@/lib/fit/verdict-panel";
import { EMPTY_INVESTIGATOR_PROFILES, EMPTY_NOTICE_PROFILES, loadDirectoryCoverage, loadInvestigatorProfiles, loadNoticeProfiles, noticeInputFor, profilesDegraded } from "@/lib/fit/verdict-profiles";
import { fitVerdicts, plainWhyLine, type FitVerdicts } from "@/lib/fit/verdicts";
import type { FundingListRowBucket } from "@/lib/funding-opportunities/funding-list-row-scope";
import type { SuggestionTier } from "@/lib/outreach/types";
import { capExploratory } from "@/lib/review/queue";

export type NoticeFitMatch = {
  investigatorId: string;
  fullName: string;
  department: string | null;
  /** The snapshot vocabulary the pills use (Moderate → potential), as on the investigator page and in Outreach. */
  tier: SuggestionTier;
  /** The engine's own tier. */
  fitTier: Tier;
  /** S, 0–100. */
  score: number;
  /** The one-line rationale with its evidence ids read as titles (an Exploratory row: rationale, then the gap sentence). */
  why: string;
  /** PR 3.2: an Exploratory row's first line — the gap sentence. */
  lead: string | null;
  /** PR 3.2: the rationale with the evidence it cites (never empty: stage 5's items, else the paradigm evidence behind the match). */
  rationale: RationaleView;
  /** PR 3.2: stage 8's marker when the pair was judged. */
  judged: JudgedView | null;
  /**
   * fit-UX PR 3: the row's judgment — label, three verdicts, reason, caveat,
   * action. **Null under `mode: "summary"`**, the narrow read a caller that
   * renders none of this asks for (see `loadNoticeFit`).
   */
  verdicts: FitVerdicts | null;
  /** The line under the name: department, and the community when there is one. */
  meta: string | null;
  /** "Why, and what it rests on". Null under `mode: "summary"`. */
  disclosure: PanelContent | null;
  /** The stored Fit-v3 answer as an account: findings, caveats, what would change the grade. Absent under `mode: "summary"` and for a pair with no v3 answer. */
  account?: FitAccount | null;
  /**
   * Review: what the person's fit profile counts as evidence — verified
   * publications, awards, trials, whether a biosketch is on file — for the
   * assessment's coverage line ("Three sources … Biosketch not on file").
   * Null under `mode: "summary"` and for a person with no profile.
   */
  evidenceSummary: EvidenceSummary | null;
  /**
   * Review's Focus mode: the audit layer behind the row — the two rule tables
   * ("who may apply", "what the application must contain") the assessment
   * drawer lists as checks. Built from the same `row`, `notice` and
   * `investigator` the verdict was, so the drawer and the row cannot disagree
   * about which notice profile was checked. Null under `mode: "summary"`.
   */
  audit: AuditContent | null;
  /** The person's stored fit profile, for the Focus investigator card. Null under `mode: "summary"` and for a person with none. */
  investigatorProfile: InvestigatorFitProfile | null;
};

export type NoticeFitState =
  /** The team is on the legacy engine: nothing is read; the per-notice ranking lives in Outreach. */
  | "legacy"
  /** A closed notice: the sweep scores open notices only. */
  | "closed"
  /** `fit_results` is not on the database yet (the PR 2.2 migration). */
  | "unavailable"
  /** No row at any tier: the sweep has not scored this notice yet. */
  | "unscored"
  /** Scored, and every pair is Poor. */
  | "none"
  | "ok";

export type NoticeFit = {
  engine: FitEngine;
  state: NoticeFitState;
  matches: NoticeFitMatch[];
  /**
   * Every surfaced row of this notice whose person is still in the directory —
   * what the aside's "See all *n* in Outreach →" counts. `matches` is the first
   * `limit` of them, so without this the link would say "See all 3" beside the
   * three rows it is offering to leave.
   */
  total: number;
  /** Neither counterpart profile read landed; the aside says so once (§3i). Always false under `mode: "summary"`, which reads neither. */
  profilesDegraded: boolean;
  /**
   * fit-UX PR 5 (§3i's third state): the newest `fit_results.computed_at`
   * behind the shown rows — when this notice's suggestions were last assessed.
   * The surface compares it against the notice's own `updated_at`, which it
   * has and this loader does not. Null under `mode: "summary"`, which reads
   * the list columns; a surface with no time makes no staleness claim.
   */
  assessedAt: string | null;
  /**
   * fit-UX final round (B9): `opportunity_fit_profiles.guide_html_hash` — the
   * notice text this notice's profile, and so every assessment built on it,
   * was read from. Null under `mode: "summary"`, and for a profile built
   * without Guide text.
   */
  assessedGuideHash: string | null;
  /**
   * fit-UX PR 5 (§3i's fourth state): how much of the directory has a fit
   * profile at all. Two head counts under `mode: "verdicts"`; the empty
   * reading under `summary`, which makes no claim.
   */
  coverage: DirectoryCoverage;
};

/**
 * How much of a row a caller needs.
 *
 * - **`verdicts`** — the aside: the verdict columns, both fit profiles, the
 *   full row.
 * - **`summary`** — a caller that renders a name, a department, a tier and one
 *   line, and nothing else. The opportunity **peek** is that caller: it draws
 *   `fullName`, `department`, `why` and a `TierPill`, and was paying for the
 *   verdict columns over every surfaced row of the notice, a notice profile,
 *   up to five whole `InvestigatorFitProfile` records, five `fitVerdicts` and
 *   five disclosures — all of it serialised through a server action to the
 *   browser and dropped. This mode reads the list columns and, only when a
 *   rationale needs the fallback, the narrow `profile->provenance` path the
 *   read used before this PR.
 */
export type NoticeFitMode = "verdicts" | "summary";

/** Pure. The surfaced rows of one notice (`SURFACED_TIERS`; Poor hidden), best first (tier, then score, then investigator id); `limit` cuts the list (default: every row). */
export function rankNoticeFitRows<R extends Pick<FitResultSummaryRow, "investigator_id" | "tier" | "score">>(rows: readonly R[], limit?: number): R[] {
  const ranked = rows.filter((r) => SURFACED_TIERS.includes(r.tier)).sort((a, b) => compareFitRows(a, b, (r) => r.investigator_id));
  return limit == null ? ranked : ranked.slice(0, Math.max(0, limit));
}

/** Pure. Only open (and forecasted) notices are scored; a closed notice is not read. */
export function noticeIsScorable(statusBucket: FundingListRowBucket): boolean {
  return statusBucket !== "closed";
}

/** Pure. The sentence a surface shows when there is no list. */
export function noticeFitEmptyText(fit: Pick<NoticeFit, "state"> & Partial<Pick<NoticeFit, "engine">>): string {
  if(fit.engine === "fit-v3"){
    if(fit.state==="unscored") return "No Fit-v3 recommendations available. Check Parent announcements and eligibility review for other assessments.";
    if(fit.state==="none") return "No recommended matches among the candidates assessed so far.";
  }
  switch (fit.state) {
    case "legacy":
      return "Your team ranks people per notice in Outreach — open the notice there for suggested recipients with tiers and evidence.";
    case "closed":
      return "This notice is closed; only open notices are scored.";
    case "unavailable":
      return "Fit results are not available yet.";
    case "unscored":
      return "This notice has not been scored yet — the nightly fit-results run scores it once its profile is built.";
    case "none":
      return "No one in your directory clears the Exploratory bar for this notice.";
    default:
      return "";
  }
}

/** What the opportunity page's aside draws above and instead of its rows (§3i). */
export type NoticeAsideStates = {
  /** §3i.3, over rows that are still shown; null when the notice has not moved since. */
  banner: FitStateBanner | null;
  /** §3i.4, in place of the rows until "Show the *n* anyway"; null when the directory is not thin. */
  state: FitState | null;
  /** The card header's right-hand caption while a state is showing. */
  when: string | null;
};

/**
 * Pure. The aside's two §3i states for a loaded `NoticeFit` (fit-UX PR 5).
 *
 * **Here rather than in the page.** Each line below was three conditions in
 * JSX, and every one of them has a wrong answer nothing in this repo could
 * see — the page is a server component whose aside is a client tree, and the
 * suite has no DOM environment. What the branches are:
 *
 *   - **`shown` is what the aside draws**, `min(matches, rows)`, not every
 *     match: the banner counts the suggestions under it, and the aside draws
 *     three of them however many were ranked.
 *   - **`reassess: false`, always.** `VerdictStack` has no mechanism that
 *     re-runs the nightly sweep these rows come from;
 *     `regenerateSuggestionsAction` rebuilds the *Outreach* snapshot, which is
 *     a different list. The workspace, whose Reassess does regenerate exactly
 *     the list under its banner, gets `workspaceStaleBanner` instead.
 *   - **the state is `demoted`.** The card's footer already carries a primary
 *     ("Review in Outreach"), and a filled button in a 340px column beside it
 *     is two things that both look like the thing to do.
 *   - **no banner without rows.** "after these were assessed" with nothing
 *     under it is a sentence about nothing.
 */
export function noticeAsideStates(
  fit: Pick<NoticeFit, "engine" | "matches" | "assessedAt" | "assessedGuideHash" | "coverage">,
  opts: { updatedAt: string | null; /** B9: `funding_opportunities.guide_html_hash` as it stands now. */ guideHtmlHash: string | null; rows: number; today?: string }
): NoticeAsideStates {
  if ((fit.engine !== "fit-v1" && fit.engine !== "fit-v3")) return { banner: null, state: null, when: null };
  const shown = Math.min(fit.matches.length, Math.max(0, opts.rows));
  const state = fit.engine === "fit-v3" && !shown ? null : noticeSurfaceState({ coverage: fit.coverage, shown });
  // B9: **both** conditions, not the timestamp alone. `updated_at` says a row
  // was written; `guide_html_hash` says the notice text moved. The banner
  // claims "Eligibility and required designs may have changed", which only the
  // second supports — and with `reassess: false` on this surface there is no
  // control to clear a banner that fired on a cron write. Unknown is not
  // changed: a notice with no Guide hash, or a profile built without Guide
  // text, gets no banner rather than a claim nothing established.
  const stale = shown > 0 && noticeChangedAfter({ updatedAt: opts.updatedAt, assessedAt: fit.assessedAt }) && noticeTextMoved({ current: opts.guideHtmlHash, assessed: fit.assessedGuideHash });
  return {
    banner: stale ? noticeChangedBanner({ changedAt: opts.updatedAt, shown, reassess: false, today: opts.today }) : null,
    state: state ? demoted(state) : null,
    when: state?.when ?? null,
  };
}

type NameRow = { id: string; full_name: string; home_department: string | null };

/**
 * The first `limit` surfaced rows whose investigator is still in the directory
 * (archived people drop out), with names and a verdict each: every surfaced
 * row is ranked and named, so however many archived people sit ahead, the live
 * ones are found.
 */
export async function loadNoticeFit(
  db: SupabaseClient,
  opts: {
    opportunityId: string;
    statusBucket: FundingListRowBucket;
    fitEngine: FitEngine;
    limit?: number;
    /** D7 — the aside is a strategist surface; a PI reading a notice page is not its subject. */
    audience?: FitAudience;
    /** How much of a row to build. Default `verdicts`; `summary` is the peek's narrow path. */
    mode?: NoticeFitMode;
    /**
     * Review (`lib/review/queue.ts`): list every Strong and Moderate row and
     * at most this many Exploratory rows, best first — the queue's policy
     * rather than a flat `limit`. Applied to the live, ranked rows before
     * `limit`, so a caller that passes both gets the cap first.
     */
    exploratoryCap?: number;
  }
): Promise<NoticeFit> {
  const limit = Math.max(1, opts.limit ?? 5);
  const audience: FitAudience = opts.audience ?? "strategist";
  const mode: NoticeFitMode = opts.mode ?? "verdicts";
  const empty = { matches: [], total: 0, profilesDegraded: false, assessedAt: null, assessedGuideHash: null, coverage: EMPTY_DIRECTORY_COVERAGE };
  if ((opts.fitEngine !== "fit-v1" && opts.fitEngine !== "fit-v3")) return { engine: "legacy", state: "legacy", ...empty };
  const engine = opts.fitEngine;
  if (!noticeIsScorable(opts.statusBucket)) return { engine, state: "closed", ...empty };

  // The verdict columns only where a verdict is built: `summary` takes the list
  // six plus the slim JSON paths, which is what its one line needs.
  const read = mode === "verdicts" || engine === "fit-v3" ? await loadFitVerdictsForNotice(db, opts.opportunityId, { engine, tiers: SURFACED_TIERS }) : await loadFitListForNotice(db, opts.opportunityId, { engine, tiers: SURFACED_TIERS });
  if (!read.available) return { engine, state: "unavailable", ...empty };
  if (read.error) throw new Error(`fit_results: ${read.error}`);

  // Every surfaced row, ranked; the name read below covers every ranked person in one `in()`, and `limit` is applied after the archived ones drop out.
  const ranked = rankNoticeFitRows(read.rows as FitResultListRow[]);
  if (!ranked.length) {
    // Nothing surfaced, but §3i's fourth state is about the *directory*, not
    // about this notice: an empty list over a directory that is mostly
    // unprofiled is not the same answer as an empty list over a profiled one,
    // and the surface cannot tell them apart without the two counts.
    const [{ count }, coverage] = await Promise.all([
      db.from(engine === "fit-v3" ? "fit_v3_results" : resultTable(engine)).select("investigator_id", { count: "exact", head: true }).eq("opportunity_id", opts.opportunityId),
      mode === "verdicts" ? loadDirectoryCoverage(db) : Promise.resolve(EMPTY_DIRECTORY_COVERAGE),
    ]);
    if (coverage.error) console.warn(`[fit] ${coverage.error}`);
    return { engine, state: count ? "none" : "unscored", ...empty, coverage };
  }

  const { data: people, error } = await db
    .from("investigators")
    .select("id, full_name, home_department")
    .in(
      "id",
      ranked.map((r) => r.investigator_id)
    )
    .is("archived_at", null);
  if (error) throw new Error(`investigators: ${error.message}`);
  const byId = new Map(((people ?? []) as NameRow[]).map((p) => [p.id, p]));

  // The first `limit` live rows, then the profiles behind them and what their rationales cite.
  const live = ranked.filter((r) => byId.has(r.investigator_id) && suggestionTierOf(r.tier));
  // The Review queue's cap on Exploratory rows (`capExploratory`): the ranking
  // is tier-first, so the head of `live` is every Strong and Moderate row and
  // the tail is Exploratory by score — cutting the tail keeps exactly the
  // rows the policy names.
  const capped = opts.exploratoryCap == null ? live : capExploratory(live, opts.exploratoryCap);
  const taken = capped.slice(0, limit);
  // C3: the notice's own profile and the shown people's — one bounded read
  // each, **over the shown rows only** (`taken`, never `ranked`: the aside
  // draws three of them). The investigator read replaces the conditional
  // `profile->provenance` select this surface used to do: every row needs the
  // record now (approach, evidence counts), and the provenance is a field of
  // it, so this is the same number of round trips, not one more.
  //
  // Under `summary` neither is read: nothing that consumes them is built, and
  // the rationale's provenance fallback gets the narrow select instead.
  const [noticeProfiles, investigatorProfiles, coverage] =
    mode === "verdicts"
      ? await Promise.all([loadNoticeProfiles(db, [opts.opportunityId]), loadInvestigatorProfiles(db, taken.map((r) => r.investigator_id)), loadDirectoryCoverage(db)])
      : [EMPTY_NOTICE_PROFILES, EMPTY_INVESTIGATOR_PROFILES, EMPTY_DIRECTORY_COVERAGE];
  for (const e of [noticeProfiles.error, investigatorProfiles.error, coverage.error]) if (e) console.warn(`[fit] ${e}`);
  const fallbackProvenance = mode === "verdicts" ? new Map<string, InvestigatorFitProfile["provenance"]>() : await loadProfileProvenance(db, taken.filter((r) => needsProfileFallback(r)).map((r) => r.investigator_id));
  const provenanceFor = (id: string) => investigatorProfiles.profiles.get(id)?.provenance ?? fallbackProvenance.get(id) ?? null;
  const lookup = taken.length ? await loadEvidenceLookup(db, taken.flatMap((r) => evidenceIdsToResolve(r, { profileProvenance: needsProfileFallback(r) ? provenanceFor(r.investigator_id) : null }))) : EMPTY_LOOKUP;

  const { notice, noticeComplete } = noticeInputFor(noticeProfiles, opts.opportunityId);
  const matches: NoticeFitMatch[] = [];
  for (const r of taken) {
    const person = byId.get(r.investigator_id)!;
    const tier = suggestionTierOf(r.tier)!;
    const investigator = investigatorProfiles.profiles.get(r.investigator_id) ?? null;
    const rationale = rationaleView(r, lookup, { profileProvenance: provenanceFor(r.investigator_id) });
    const verdicts = mode === "verdicts" ? fitVerdicts({ row: r as FitResultVerdictRow, notice, investigator, lookup, audience, noticeComplete }) : null;
    matches.push({
      investigatorId: person.id,
      fullName: person.full_name,
      department: person.home_department,
      tier,
      fitTier: r.tier,
      score: Number(r.score),
      why: plainWhyLine(r, rationale.text),
      lead: leadLineOf(r, rationale.text).lead,
      rationale,
      judged: judgedOf(r),
      verdicts,
      meta: person.home_department?.trim() || null,
      disclosure: verdicts ? verdictPanel({ row: r as FitResultVerdictRow, label: verdicts.label, rationale, notice }) : null,
      account: mode === "verdicts" ? fitAccount(directEvidence(r)) : null,
      evidenceSummary: investigator?.evidence_summary ?? null,
      audit: mode === "verdicts" ? auditView({ row: r as FitResultVerdictRow, notice, investigator }) : null,
      investigatorProfile: mode === "verdicts" ? investigator : null,
    });
  }
  // Only a claim when there are rows to qualify: with nothing listed there is
  // no "no profile on file" on screen to be mistaken for a missing table.
  return {
    engine,
    state: matches.length ? "ok" : "none",
    matches,
    total: live.length,
    profilesDegraded: matches.length > 0 && mode === "verdicts" && profilesDegraded(noticeProfiles, investigatorProfiles),
    // Over the rows the surface will draw, not over `ranked`: the banner says
    // "after **these** were assessed", and the newest of the shown rows is the
    // latest moment any of them was scored — so a notice that changed after it
    // is stale for every one of them.
    assessedAt: mode === "verdicts" ? newestComputedAt(taken.map((r) => (r as FitResultVerdictRow).computed_at)) : null,
    // B9: the notice text the profile behind these rows was built from.
    assessedGuideHash: noticeProfiles.builtFrom.get(opts.opportunityId) ?? null,
    coverage,
  };
}

/**
 * The narrow investigator read the `summary` mode uses: `profile->provenance`
 * and nothing else, and only for the rows whose rationale actually needs the
 * fallback — which is the read this surface did before fit-UX PR 3, kept for
 * the caller that still only needs a sentence. No read at all when no row
 * needs it. Degrades to an empty map; a missing title is not worth a 500.
 */
async function loadProfileProvenance(db: SupabaseClient, investigatorIds: readonly string[]): Promise<Map<string, InvestigatorFitProfile["provenance"]>> {
  const out = new Map<string, InvestigatorFitProfile["provenance"]>();
  const ids = Array.from(new Set(investigatorIds));
  if (!ids.length) return out;
  const { data, error } = await db.from("investigator_fit_profiles").select("investigator_id, provenance:profile->provenance").in("investigator_id", ids);
  if (error) {
    console.warn(`[fit] investigator_fit_profiles: ${error.message}`);
    return out;
  }
  for (const r of (data ?? []) as Array<{ investigator_id: string; provenance: InvestigatorFitProfile["provenance"] | null }>) if (r.provenance) out.set(r.investigator_id, r.provenance);
  return out;
}

/**
 * The contact state of the shown people on this notice's Outreach item — one
 * bounded read, over the shown rows only, and none at all until the notice has
 * an item.
 *
 * The aside's right-hand column is captioned **Status** and reads "Not
 * contacted"; that is a claim, and the surface has to have looked before it
 * makes one (`personStatus` returns no field for a caller that has not). This
 * is the read that lets it.
 */
export async function loadContactStates(db: SupabaseClient, itemId: string | null, investigatorIds: readonly string[]): Promise<Map<string, DueField>> {
  const out = new Map<string, DueField>();
  const ids = Array.from(new Set(investigatorIds));
  if (!ids.length) return out;
  // No item, no read: a notice that has never been opened in Outreach has no
  // recipient rows to look at, and asking for them with a null `item_id` is a
  // round trip whose answer is known.
  const rows = itemId ? await db.from("outreach_recipients").select("investigator_id, status").eq("item_id", itemId).is("removed_at", null).in("investigator_id", ids) : { data: [], error: null };
  // `removed_at is null` is load-bearing, not tidiness: a person removed from
  // the recipients keeps their row and their last status, and without the
  // filter the aside tells a strategist they were contacted about a notice
  // they are no longer on.
  if (rows.error) {
    // A status is a nicety on this aside; the fit rows are not. Degrade to
    // "Not contacted" — which `personStatus` will only say because the surface
    // did look — rather than take the opportunity page down with it.
    console.warn(`[fit] outreach_recipients: ${rows.error.message}`);
  }
  const byId = new Map(((rows.data ?? []) as Array<{ investigator_id: string | null; status: string | null }>).map((r) => [r.investigator_id ?? "", r.status]));
  for (const id of ids) {
    const field = personStatus({ status: byId.get(id) ?? null });
    if (field) out.set(id, field);
  }
  return out;
}
