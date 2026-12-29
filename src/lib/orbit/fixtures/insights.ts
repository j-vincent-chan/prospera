/**
 * Insights in fixtures mode (Insights plan). Every person, notice and message
 * here is invented. No real investigator or notice belongs in this file: the
 * repository is public.
 *
 * The frame needs only the day and the scope. Step 2 adds the people, pairs
 * and messages its findings need, since the six people the other screens
 * share are too few to reach any threshold in `insights/rules.ts`.
 */
import { FIXTURE_COMMUNITIES, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";

/** The day and the community a fixtures view is about. */
export function fixtureInsightsScope(slug: string | null): { today: string; community: { label: string; slug: string } | null } {
  const community = FIXTURE_COMMUNITIES.find((c) => c.slug === slug);
  return { today: FIXTURE_TODAY, community: community ? { label: community.label, slug: community.slug } : null };
}
