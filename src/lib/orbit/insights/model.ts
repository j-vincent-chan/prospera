/**
 * Insights, rebuilt (Insights plan, step 1). Pure: records in, a view out.
 * No Supabase, no clock.
 *
 * It answers "What am I missing, and where should my effort go?" in four
 * views: the Briefing, which opens first and lists the findings; Ahead and
 * the Field, the evidence behind them; and Connections, unchanged. The Field
 * waits for step 7, so there are three here.
 *
 * The section keeps the address `/orbit/landscape`, and every address the
 * earlier five views had still leads somewhere.
 */
import { buildBriefing, NOTHING_STANDS_OUT, type BriefingFacts, type BriefingRequest, type BriefingView } from "@/lib/orbit/insights/briefing";
import { CONNECTIONS_HEADLINE, type ConnectionsView } from "@/lib/orbit/landscape/model";
import { ORBIT_LABELS, ORBIT_ROOT, withCommunity } from "@/lib/orbit/paths";
import { dateLineOf } from "@/lib/orbit/today";

// ---------------------------------------------------------------------------
// Views and addresses
// ---------------------------------------------------------------------------

export const INSIGHTS_VIEWS = ["briefing", "ahead", "connections"] as const;
export type InsightsView = (typeof INSIGHTS_VIEWS)[number];

export const INSIGHTS_VIEW_WORD: Record<InsightsView, string> = { briefing: "Briefing", ahead: "Ahead", connections: "Connections" };

/** Where each address that is not a view of its own leads. `field` is here until the Field exists, and then `themes` leads to it. */
const MOVED: Readonly<Record<string, InsightsView>> = { gaps: "briefing", awards: "ahead", themes: "briefing", community: "briefing", field: "briefing" };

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

/** The headline of a view that has nothing to list. */
export const EMPTY_HEADLINE = {
  briefing: NOTHING_STANDS_OUT,
  ahead: "Nothing needs starting in this view.",
} as const;

type Scope = { today: string; community: { label: string; slug: string } | null };

export type InsightsFacts = Scope & ({ view: "briefing"; briefing: BriefingFacts; request: BriefingRequest } | { view: "ahead" } | { view: "connections"; connections: ConnectionsView });

export type InsightsPage = {
  overline: string;
  headline: string;
  tabs: Array<{ view: InsightsView; word: string; href: string; current: boolean }>;
  body: BriefingView | { view: "ahead" } | ConnectionsView;
};

/** Pure. Insights, for the view the facts were read for. */
export function buildInsights(facts: InsightsFacts): InsightsPage {
  const slug = facts.community?.slug || null;
  const body = facts.view === "connections" ? facts.connections : facts.view === "briefing" ? buildBriefing(facts.briefing, facts.request) : { view: facts.view };
  return {
    overline: `${ORBIT_LABELS.landscape} · ${dateLineOf(facts.today, facts.community?.label ?? null)}`,
    headline: body.view === "connections" ? CONNECTIONS_HEADLINE : body.view === "briefing" ? body.headline : EMPTY_HEADLINE.ahead,
    tabs: INSIGHTS_VIEWS.map((view) => ({ view, word: INSIGHTS_VIEW_WORD[view], href: insightsHref(view, slug), current: view === facts.view })),
    body,
  };
}
