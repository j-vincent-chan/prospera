/**
 * Insights, rebuilt (Insights plan, step 1). Pure: records in, a view out.
 * No Supabase, no clock.
 *
 * It answers "What am I missing, and where should my effort go?" in four
 * views: the Briefing, which opens first and lists the findings; Ahead and
 * the Field, the evidence behind them; and Connections, unchanged.
 *
 * The section keeps the address `/orbit/landscape`, and every address the
 * earlier five views had still leads somewhere.
 */
import { aheadHref, buildAhead, DEFAULT_AHEAD, lapseSentence, type AheadRequest, type AheadView } from "@/lib/orbit/insights/ahead";
import { buildBriefing, type BriefingFacts, type BriefingRequest, type BriefingView } from "@/lib/orbit/insights/briefing";
import type { FieldRequest } from "@/lib/orbit/insights/field";
import { buildField, type FieldView } from "@/lib/orbit/insights/field-view";
import { CONNECTIONS_HEADLINE, type ConnectionsView } from "@/lib/orbit/landscape/model";
import { ORBIT_LABELS, ORBIT_ROOT, withCommunity } from "@/lib/orbit/paths";
import { dateLineOf } from "@/lib/orbit/today";

// ---------------------------------------------------------------------------
// Views and addresses
// ---------------------------------------------------------------------------

export const INSIGHTS_VIEWS = ["briefing", "ahead", "field", "connections"] as const;
export type InsightsView = (typeof INSIGHTS_VIEWS)[number];

export const INSIGHTS_VIEW_WORD: Record<InsightsView, string> = { briefing: "Briefing", ahead: "Ahead", field: "Field", connections: "Connections" };

/** Where each address that is not a view of its own leads. */
const MOVED: Readonly<Record<string, InsightsView>> = { gaps: "briefing", awards: "ahead", themes: "field", community: "briefing" };

/** Pure. The view a request asks for. Anything unknown is the Briefing. */
export function insightsViewOf(param: string | string[] | null | undefined): InsightsView {
  return typeof param === "string" && (INSIGHTS_VIEWS as readonly string[]).includes(param) ? (param as InsightsView) : "briefing";
}

/** Pure. The address of one view, keeping the chosen community. */
export function insightsHref(view: InsightsView, slug: string | null): string {
  return withCommunity(`${ORBIT_ROOT}/landscape${view === "briefing" ? "" : `?view=${view}`}`, slug);
}

/** Pure. Where an earlier view's address leads now, keeping the community. Null for an address that has not moved. */
export function movedTo(param: string | string[] | null | undefined, slug: string | null): string | null {
  return typeof param === "string" && Object.hasOwn(MOVED, param) ? insightsHref(MOVED[param]!, slug) : null;
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

type Scope = { today: string; community: { label: string; slug: string } | null };

export type InsightsFacts = Scope & ({ view: "briefing"; briefing: BriefingFacts; request: BriefingRequest } | { view: "ahead"; ahead: BriefingFacts; request: AheadRequest } | { view: "field"; field: BriefingFacts; request: FieldRequest } | { view: "connections"; connections: ConnectionsView });

export type InsightsPage = {
  overline: string;
  headline: string;
  tabs: Array<{ view: InsightsView; word: string; href: string; current: boolean }>;
  body: BriefingView | AheadView | FieldView | ConnectionsView;
};

/** Pure. Ahead's sentence for the Briefing's own period, and the way there. Ahead has no funder or field filter, so with one chosen the two would count different things and it is left out. */
function aheadOf(facts: BriefingFacts, request: BriefingRequest, slug: string | null): BriefingView["ahead"] {
  const text = request.funder || request.field ? null : lapseSentence(facts, request.months);
  return text ? { text, href: aheadHref({ ...DEFAULT_AHEAD, months: request.months }, slug) } : null;
}

const tabsOf = (current: InsightsView, slug: string | null): InsightsPage["tabs"] => INSIGHTS_VIEWS.map((view) => ({ view, word: INSIGHTS_VIEW_WORD[view], href: insightsHref(view, slug), current: view === current }));

/** Pure. Insights, for the view the facts were read for. */
export function buildInsights(facts: InsightsFacts): InsightsPage {
  const slug = facts.community?.slug || null;
  const body = facts.view === "connections" ? facts.connections : facts.view === "briefing" ? buildBriefing(facts.briefing, facts.request, aheadOf(facts.briefing, facts.request, slug)) : facts.view === "field" ? buildField(facts.field, facts.request) : buildAhead(facts.ahead, facts.request);
  const scope = facts.community?.label ?? "All communities";
  if (body.view === "field") {
    return { overline: [ORBIT_LABELS.landscape, scope, body.count].filter(Boolean).join(" · "), headline: body.headline, tabs: tabsOf(facts.view, slug), body };
  }
  return {
    overline: `${ORBIT_LABELS.landscape} · ${facts.view === "ahead" ? `The next ${facts.request.months} months · ${scope}` : dateLineOf(facts.today, facts.community?.label ?? null)}`,
    headline: body.view === "connections" ? CONNECTIONS_HEADLINE : body.headline,
    tabs: tabsOf(facts.view, slug),
    body,
  };
}
