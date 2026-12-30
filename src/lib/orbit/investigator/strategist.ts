/**
 * What a strategist sees about a person's own page, on that person's page
 * in Orbit (plan PR 8). Server only.
 *
 * Three things, and no more:
 *   - the working links this office made for the person, with when each was
 *     made, by whom, and when it stops. Never the address: it was shown
 *     once, and only its hash is kept;
 *   - the notices the person said "Interested" on from their own page;
 *   - the directions the person chose to share (plan PR 10). A private
 *     direction is never asked for;
 *   - whether personal links are set up on this database.
 *
 * It does not read, and cannot return, a "Not now", a "Not for me" or a
 * reason. `readSharedInterest` asks the database for "Interested" rows only.
 */
import type { OrbitContext } from "@/lib/orbit/context";
import { shortDate } from "@/lib/orbit/dates";
import { FIXTURE_PEOPLE, FIXTURE_TODAY, FIXTURE_VIEWER } from "@/lib/orbit/fixtures/data";
import { readSharedDirections } from "@/lib/orbit/investigator/directions";
import { readSharedInterest } from "@/lib/orbit/investigator/private";
import { listLinks } from "@/lib/orbit/links/store";
import { linksV2On } from "@/lib/orbit/investigator/redesign-on";
import { LINK_DAYS } from "@/lib/orbit/links/token";
import { opportunityHref } from "@/lib/orbit/paths";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

export type PersonLink = {
  /** False on a database without the links table. */
  available: boolean;
  days: number;
  /** The link opens the redesigned pages, where the person can also write to the office. */
  writes: boolean;
  links: Array<{ id: string; made: string; by: string | null; until: string }>;
  interest: Array<{ title: string; on: string; href: string }>;
  /** Where they say they are headed, in their own words: only what they chose to share. */
  directions: Array<{ body: string; on: string }>;
};

export async function loadPersonLink(context: OrbitContext, investigatorId: string, communitySlug: string | null): Promise<PersonLink> {
  if (context.fixtures) {
    const maya = FIXTURE_PEOPLE.find((p) => p.key === "maya")!;
    return { available: true, days: LINK_DAYS, writes: linksV2On(), links: investigatorId === maya.id ? [{ id: "00000000-0000-4000-8000-000000000901", made: shortDate("2026-12-18", FIXTURE_TODAY), by: FIXTURE_VIEWER.name, until: shortDate("2027-02-16", FIXTURE_TODAY) }] : [], interest: [], directions: investigatorId === maya.id ? [{ body: "Spatial methods for mapping islets", on: shortDate("2026-12-19", FIXTURE_TODAY) }] : [] };
  }
  const admin = createServiceRoleClient();
  const none: PersonLink = { available: false, days: LINK_DAYS, writes: linksV2On(), links: [], interest: [], directions: [] };
  if (!admin) return none;
  const [links, interest, directions] = await Promise.all([listLinks(admin, context.team.id, investigatorId), readSharedInterest(admin, context.team.id, investigatorId), readSharedDirections(admin, context.team.id, investigatorId)]);
  if (links === null) return none;

  const makers = Array.from(new Set(links.map((l) => l.createdBy).filter((x): x is string => Boolean(x))));
  const noticeIds = interest.map((i) => i.opportunityId);
  const [names, titles] = await Promise.all([
    makers.length ? admin.from("profiles").select("id, full_name").in("id", makers) : Promise.resolve({ data: [] }),
    noticeIds.length ? admin.from("funding_opportunities").select("id, title").in("id", noticeIds) : Promise.resolve({ data: [] }),
  ]);
  const nameOf = new Map(((names.data ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [p.id, p.full_name?.trim() || null]));
  const titleOf = new Map(((titles.data ?? []) as Array<{ id: string; title: string }>).map((n) => [n.id, n.title]));
  return {
    available: true,
    days: LINK_DAYS, writes: linksV2On(),
    links: links.map((l) => ({ id: l.id, made: shortDate(l.createdAt, context.today), by: l.createdBy === context.viewer.id ? "you" : l.createdBy ? (nameOf.get(l.createdBy) ?? null) : null, until: shortDate(l.expiresAt, context.today) })),
    directions: directions.map((d) => ({ body: d.body, on: shortDate(d.on, context.today) })),
    interest: interest.flatMap((i) => { const title = titleOf.get(i.opportunityId); return title ? [{ title, on: shortDate(i.on, context.today), href: opportunityHref(i.opportunityId, communitySlug) }] : []; }),
  };
}
