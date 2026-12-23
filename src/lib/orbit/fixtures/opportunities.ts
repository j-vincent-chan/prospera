/**
 * The facts the Opportunities screen reads, for the invented world (Orbit
 * plan, PR 2). The same shape the live loader returns, built from the
 * fixtures: the invented catalog, the invented matches and where each stands.
 */
import { buildCatalogIndex, type CatalogIndex } from "@/lib/orbit/opportunities/catalog";
import type { OpportunityFacts, RangePair, RangeTier } from "@/lib/orbit/opportunities/model";
import { fixtureCatalog, FIXTURE_FORECAST } from "@/lib/orbit/fixtures/catalog";
import { FIXTURE_COMMUNITIES, FIXTURE_MATCHES, FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import type { SearchPerson } from "@/lib/orbit/search/parse";
import { matchState } from "@/lib/orbit/state";

let index: CatalogIndex | null = null;

/** The invented catalog, ready to search. Built once. */
export function fixtureCatalogIndex(): CatalogIndex {
  return (index ??= buildCatalogIndex(fixtureCatalog().notices));
}

export const FIXTURE_SEARCH_PEOPLE: readonly SearchPerson[] = FIXTURE_PEOPLE.map((p) => {
  const [firstName = "", ...rest] = p.name.split(" ");
  return { id: p.id, fullName: p.name, firstName, lastName: rest.join(" ") };
});

const NOTICE_ID = new Map(FIXTURE_NOTICES.map((n) => [n.key, n.id]));

/**
 * Where the invented story opens: three notices and the forecast are
 * watched, and one search is saved. Two of the watched notices have nobody
 * in range, so Landscape's gaps have something in them.
 */
export const FIXTURE_WATCHED: ReadonlySet<string> = new Set([NOTICE_ID.get("spatial")!, NOTICE_ID.get("pilot")!, NOTICE_ID.get("rural")!, FIXTURE_FORECAST.id]);
export const FIXTURE_SAVED_SEARCHES: ReadonlyArray<{ id: string; query: string }> = [{ id: "00000000-0000-4000-8000-000000000501", query: "T cell memory" }];

/**
 * The notices that have been assessed at all. Eight of the story's nine have.
 * Of the rest, two in three have, and nobody was in range; the others have
 * not been assessed yet. That keeps both reasons for "nobody in range" on
 * screen, as they are in the live data.
 */
export function fixtureAssessed(ids: readonly string[]): Set<string> {
  // The rural program grant has not been assessed, as its own page says.
  const rural = NOTICE_ID.get("rural");
  const named = new Set(FIXTURE_NOTICES.map((n) => n.id));
  return new Set(ids.filter((id) => id !== rural && (named.has(id) || Number(id.slice(-5)) % 3 !== 0)));
}

const IN_RANGE: ReadonlySet<string> = new Set(["strong", "moderate", "exploratory"]);

/** The facts, seen from a community (its slug) or from all of them. */
export function fixtureOpportunityFacts(opts: { community: string | null; includeLeads: boolean }): OpportunityFacts {
  const today = FIXTURE_TODAY;
  const community = FIXTURE_COMMUNITIES.find((c) => c.slug === opts.community) ?? null;
  const members = community ? new Set(FIXTURE_PEOPLE.filter((p) => p.communities.includes(community.slug)).map((p) => p.id)) : null;

  // A notice is queued when someone is a close fit or worth checking; a possible lead alone does not queue it, and shows only when leads are on.
  const queued = new Set(FIXTURE_MATCHES.filter((m) => m.records.tier === "strong" || m.records.tier === "moderate").map((m) => m.noticeId));
  const pairs = new Map<string, RangePair[]>();
  const rangeOf = new Map<string, Set<string>>();
  for (const m of FIXTURE_MATCHES) {
    const tier = m.records.tier;
    if (!tier || !IN_RANGE.has(tier) || !queued.has(m.noticeId)) continue;
    if (tier === "exploratory" && !opts.includeLeads) continue;
    const state = matchState(m.records, { today, includeLeads: opts.includeLeads })?.state ?? "new";
    rangeOf.set(m.personId, (rangeOf.get(m.personId) ?? new Set()).add(m.noticeId));
    if (members && !members.has(m.personId)) continue;
    pairs.set(m.noticeId, [...(pairs.get(m.noticeId) ?? []), { personId: m.personId, tier: tier as RangeTier, state }]);
  }

  return {
    today,
    calendar: "ucsf",
    index: fixtureCatalogIndex(),
    matching: "ready",
    pairs,
    rangeOf,
    limited: fixtureCatalog().limited,
    watched: FIXTURE_WATCHED,
    dismissed: new Set(),
    people: FIXTURE_SEARCH_PEOPLE,
    community: community && members ? { label: community.label, members } : null,
  };
}
