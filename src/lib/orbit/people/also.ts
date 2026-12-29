/**
 * "Also in range for what you might raise" (profile spec, section 11): the
 * short list under a person's Connections map.
 *
 * It is calculated, never written. For each notice in the person's own
 * list, the people that notice's page lists in range are taken as they
 * stand there (`othersInRange`, the same reading an opened row's "Who could
 * help" uses), and each is shown with the notice, the fit word the stored
 * answer gives them for it, and the papers they share with the person in
 * Atlas. Nothing here says that anyone fills a gap: no stored record says
 * so, and Prospera does not work it out.
 *
 * Pure: no database, no network.
 */
import { personHref } from "@/lib/orbit/paths";
import { ALSO_NOTICES, ALSO_NOTICES_NAMED, ALSO_PEOPLE } from "@/lib/orbit/people/profile-rules";
import type { RaiseView } from "@/lib/orbit/people/raise";
import { papersTogetherLine } from "@/lib/orbit/people/raise-facts";
import type { OrbitTier } from "@/lib/orbit/tiers";

/** What the server read: for each notice asked about, the other people its page lists in range, in its order. */
export type AlsoFacts = {
  notices: Array<{ opportunityId: string; people: Array<{ id: string; name: string; tier: OrbitTier }> }>;
  /** Papers each of those people shares with the person, by Prospera's ids. Null where Atlas cannot say for this person. */
  together: Record<string, number> | null;
};

export type AlsoNotice = { opportunityId: string; title: string; href: string; tier: OrbitTier };

export type AlsoPerson = {
  id: string;
  name: string;
  href: string;
  /** "3 papers with Maya in Atlas." Null where Atlas cannot say. */
  papers: string | null;
  /** The notices they are in range for, closest fit first, at most `ALSO_NOTICES_NAMED`. */
  notices: AlsoNotice[];
  /** "And in range for 2 more of these notices." */
  more: string | null;
};

export type AlsoView = {
  heading: string;
  line: string;
  people: AlsoPerson[];
  /** Said in place of the list when it is empty. */
  none: string | null;
  /** "3 more people are in range for these notices. Each notice’s page lists everyone." */
  morePeople: string | null;
  /** Said when the person's list is longer than what was read. */
  cut: string | null;
};

export const ALSO_HEADING = "Also in range for what you might raise";
export const ALSO_READING = "Reading who else is in range for these notices.";
export const ALSO_UNREAD = "Who else is in range could not be read just now. Nothing is wrong with the map above.";

const TIER_RANK: Partial<Record<OrbitTier, number>> = { close_fit: 0, worth_checking: 1 };

/**
 * Pure. The notices the list is read from: the person's listed notices that
 * set a topic, in the order "What to raise" shows them, at most
 * `ALSO_NOTICES`. A general NIH notice sets no topic and is matched to
 * nobody, so it is left out. `total` counts every notice that could have
 * been read.
 */
export function alsoNotices(raise: Pick<RaiseView, "groups" | "shown">, most: number = ALSO_NOTICES): { ids: string[]; total: number } {
  const out: string[] = [];
  const add = (id: string) => {
    if (!out.includes(id)) out.push(id);
  };
  for (const g of raise.groups) for (const r of g.rows.slice(0, raise.shown)) if (!r.general) add(r.opportunityId);
  for (const g of raise.groups) for (const r of g.rows.slice(raise.shown)) if (!r.general) add(r.opportunityId);
  return { ids: out.slice(0, most), total: out.length };
}

/**
 * Pure. The list. A person in range for several of the notices is listed
 * once. People who share papers with the person come first, the most papers
 * first; then a close fit before one worth checking; then the order of the
 * person's own list; then by name.
 */
export function buildAlso(input: { facts: AlsoFacts; raise: Pick<RaiseView, "groups" | "shown">; personId: string; firstName: string; slug: string | null }): AlsoView {
  const { facts, firstName } = input;
  const asked = alsoNotices(input.raise);
  const rows = new Map(input.raise.groups.flatMap((g) => g.rows).map((r) => [r.opportunityId, r] as const));
  const place = new Map(asked.ids.map((id, i) => [id, i] as const));

  type Found = { id: string; name: string; notices: Array<AlsoNotice & { at: number }> };
  const found = new Map<string, Found>();
  for (const n of facts.notices) {
    const row = rows.get(n.opportunityId);
    const at = place.get(n.opportunityId);
    // A notice that is not in the person's list is not theirs to raise, whatever was read.
    if (!row || at == null) continue;
    for (const p of n.people) {
      if (p.id === input.personId || TIER_RANK[p.tier] == null) continue;
      const one = found.get(p.id) ?? { id: p.id, name: p.name, notices: [] };
      if (!one.notices.some((x) => x.opportunityId === n.opportunityId)) one.notices.push({ opportunityId: n.opportunityId, title: row.title, href: row.href, tier: p.tier, at });
      found.set(p.id, one);
    }
  }

  const shared = (id: string) => facts.together?.[id] ?? 0;
  const best = (f: Found) => Math.min(...f.notices.map((n) => TIER_RANK[n.tier] ?? 9));
  const first = (f: Found) => Math.min(...f.notices.map((n) => n.at));
  const ordered = Array.from(found.values()).sort((a, b) => shared(b.id) - shared(a.id) || best(a) - best(b) || first(a) - first(b) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  const people: AlsoPerson[] = ordered.slice(0, ALSO_PEOPLE).map((f) => {
    const notices = [...f.notices].sort((a, b) => (TIER_RANK[a.tier] ?? 9) - (TIER_RANK[b.tier] ?? 9) || a.at - b.at);
    const rest = notices.length - ALSO_NOTICES_NAMED;
    return {
      id: f.id,
      name: f.name,
      href: personHref(f.id, input.slug),
      papers: papersTogetherLine(facts.together ? (facts.together[f.id] ?? null) : null, firstName),
      notices: notices.slice(0, ALSO_NOTICES_NAMED).map(({ opportunityId, title, href, tier }) => ({ opportunityId, title, href, tier })),
      more: rest > 0 ? `And in range for ${rest} more of these notices.` : null,
    };
  });

  const left = ordered.length - people.length;
  const anyShared = people.some((p) => shared(p.id) > 0);
  return {
    heading: ALSO_HEADING,
    line: `Other people the notices in ${firstName}’s list were matched to. Each is shown with the notice and how close a fit the stored answer found there.${anyShared ? ` People who share papers with ${firstName} come first.` : ""} Prospera does not say that anyone here fills a gap.`,
    people,
    none: people.length ? null : asked.ids.length ? `No one else is in range for the notices in ${firstName}’s list.` : `${firstName} has no listed notice to read this from. General NIH notices are not counted, because they set no topic.`,
    morePeople: left > 0 ? `${left} more ${left === 1 ? "person is" : "people are"} in range for these notices. Each notice’s page lists everyone.` : null,
    cut: asked.total > asked.ids.length ? `Read from the first ${asked.ids.length} of the ${asked.total} notices in ${firstName}’s list.` : null,
  };
}
