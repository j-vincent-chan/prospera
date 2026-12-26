/**
 * Landscape in fixtures mode (Orbit plan, PR 7). Every person, paper, award
 * year and notice here is invented. No real investigator or notice belongs
 * in this file: the repository is public.
 *
 * Nothing new is made up for it. The rings are built from the invented
 * papers the person pages use, the award years and who stands where come
 * from the invented records the other screens use, and the watched notices
 * come from the Opportunities screen's own answer. So Landscape and the rest
 * of the invented world tell one story.
 */
import { FIXTURE_COMMUNITIES, FIXTURE_MATCHES, FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureCatalogIndex, fixtureOpportunityFacts } from "@/lib/orbit/fixtures/opportunities";
import { FIXTURE_RECORDS } from "@/lib/orbit/fixtures/opportunity";
import { fixturePeopleFacts, fixturePublications } from "@/lib/orbit/fixtures/people";
import type { GapsFacts, LandscapeFacts, LandscapeView } from "@/lib/orbit/landscape/model";
import { isOpenPair } from "@/lib/orbit/people/model";
import { buildRing, compactRing, SMALL_RING_DASHES, type SmallRing } from "@/lib/orbit/ring";
import { OPEN_STATES } from "@/lib/orbit/state";

/** The office has been in touch with a person once their place on a notice is past the shortlist. */
const IN_TOUCH: ReadonlySet<string> = new Set(["contacted", "replied_interested", "replied_maybe", "replied_not_now", "declined", "bounced"]);

/** The records Landscape is built from, in the invented world. The map of everyone has its own invented network (`fixtures/connections.ts`), read by its own loader. */
export function fixtureLandscapeFacts(opts: { community: string | null; view: Exclude<LandscapeView, "connections">; watched: GapsFacts["watched"] }): LandscapeFacts {
  const community = FIXTURE_COMMUNITIES.find((c) => c.slug === opts.community) ?? null;
  const scope = { today: FIXTURE_TODAY, community: community ? { label: community.label, slug: community.slug } : null };
  const inScope = FIXTURE_PEOPLE.filter((p) => !community || p.communities.includes(community.slug));
  const people = inScope.map((p) => ({ id: p.id, name: p.name }));
  const ringsOf = (ids: ReadonlySet<string>): Map<string, SmallRing | null> => new Map(FIXTURE_PEOPLE.filter((p) => ids.has(p.id)).map((p) => [p.id, compactRing(buildRing(fixturePublications(p.key), p.id), { maxDashes: SMALL_RING_DASHES })]));

  if (opts.view === "community") return { ...scope, view: "community", people, rings: ringsOf(new Set(people.map((p) => p.id))) };

  if (opts.view === "awards") return { ...scope, view: "awards", people: inScope.map((p) => ({ id: p.id, name: p.name, lastFundedYear: FIXTURE_RECORDS[p.key].lastFunded })) };

  if (opts.view === "themes") {
    const facts = fixtureOpportunityFacts({ community: community?.slug ?? null, includeLeads: false });
    const pairs: Array<{ opportunityId: string; personId: string }> = [];
    for (const [opportunityId, range] of Array.from(facts.pairs)) for (const p of range) if (OPEN_STATES.has(p.state)) pairs.push({ opportunityId, personId: p.personId });
    const index = fixtureCatalogIndex();
    const names = new Map(FIXTURE_PEOPLE.map((p) => [p.id, p.name]));
    return { ...scope, view: "themes", matching: "ready", pairs, noticeOf: (id) => index.byId.get(id)?.notice, nameOf: (id) => names.get(id), rings: ringsOf(new Set(pairs.map((p) => p.personId))) };
  }

  const list = fixturePeopleFacts({ community: community?.slug ?? null });
  const openFor = new Map<string, number>(Array.from(list.pairs).map(([id, pairs]) => [id, pairs.filter((x) => isOpenPair(x, list.noticeOf(x.opportunityId))).length]));
  const written = new Set(FIXTURE_MATCHES.filter((m) => m.records.recipient && IN_TOUCH.has(m.records.recipient.status)).map((m) => m.personId));
  return { ...scope, view: "gaps", people, written, matching: "ready", openFor, watched: opts.watched };
}
