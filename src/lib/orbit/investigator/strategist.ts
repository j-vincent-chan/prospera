/**
 * What a strategist sees about a person's own page, on that person's page
 * in Orbit (plan PR 8). Server only.
 *
 * These things, and no more:
 *   - the working links this office made for the person, with when each was
 *     made, by whom, and when it stops. Never the address: it was shown
 *     once, and only its hash is kept;
 *   - what the person answered from their own page and chose to tell the
 *     office ("Tell <office>", on unless they turn it off; owner's request,
 *     2027-01-01): the answer and the day;
 *   - the funding opportunities they bookmarked to pursue, which their page
 *     tells them their office can see (owner's decision, 2026-12-30);
 *   - the directions the person chose to share (plan PR 10). A private
 *     direction is never asked for;
 *   - whether personal links are set up on this database.
 *
 * It does not read, and cannot return, an answer given with that switch off,
 * or any reason. `readSharedAnswers` asks the database for the told ones only.
 */
import type { OrbitContext } from "@/lib/orbit/context";
import { shortDate } from "@/lib/orbit/dates";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TODAY, FIXTURE_VIEWER } from "@/lib/orbit/fixtures/data";
import { readSharedBookmarks } from "@/lib/orbit/investigator/bookmarks";
import { readSharedDirections } from "@/lib/orbit/investigator/directions";
import { readSharedAnswers } from "@/lib/orbit/investigator/private";
import { ANSWER_WORD } from "@/lib/orbit/investigator/model";
import { listLinks } from "@/lib/orbit/links/store";
import { LINK_DAYS } from "@/lib/orbit/links/token";
import { opportunityHref } from "@/lib/orbit/paths";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

export type PersonLink = {
  /** False on a database without the links table. */
  available: boolean;
  days: number;
  links: Array<{ id: string; made: string; by: string | null; until: string }>;
  /** What they answered and told the office, the latest first. */
  answers: Array<{ title: string; word: string; on: string; href: string }>;
  /** What they bookmarked to pursue, the latest first. */
  bookmarks: Array<{ title: string; on: string; href: string }>;
  /** Where they say they are headed, in their own words: only what they chose to share. */
  directions: Array<{ body: string; on: string }>;
};

export async function loadPersonLink(context: OrbitContext, investigatorId: string, communitySlug: string | null): Promise<PersonLink> {
  if (context.fixtures) {
    const maya = FIXTURE_PEOPLE.find((p) => p.key === "maya")!;
    return { available: true, days: LINK_DAYS, links: investigatorId === maya.id ? [{ id: "00000000-0000-4000-8000-000000000901", made: shortDate("2026-12-18", FIXTURE_TODAY), by: FIXTURE_VIEWER.name, until: shortDate("2027-02-16", FIXTURE_TODAY) }] : [], answers: [], bookmarks: investigatorId === maya.id ? [{ title: FIXTURE_NOTICES.find((n) => n.key === "memory")!.title, on: shortDate("2026-12-19", FIXTURE_TODAY), href: opportunityHref(FIXTURE_NOTICES.find((n) => n.key === "memory")!.id, communitySlug) }] : [], directions: investigatorId === maya.id ? [{ body: "Spatial methods for mapping islets", on: shortDate("2026-12-19", FIXTURE_TODAY) }] : [] };
  }
  const admin = createServiceRoleClient();
  const none: PersonLink = { available: false, days: LINK_DAYS, links: [], answers: [], bookmarks: [], directions: [] };
  if (!admin) return none;
  const [links, answers, directions, bookmarks] = await Promise.all([listLinks(admin, context.team.id, investigatorId), readSharedAnswers(admin, context.team.id, investigatorId), readSharedDirections(admin, context.team.id, investigatorId), readSharedBookmarks(admin, context.team.id, investigatorId)]);
  if (links === null) return none;

  const makers = Array.from(new Set(links.map((l) => l.createdBy).filter((x): x is string => Boolean(x))));
  const noticeIds = Array.from(new Set([...answers, ...bookmarks].map((i) => i.opportunityId)));
  const [names, titles] = await Promise.all([
    makers.length ? admin.from("profiles").select("id, full_name").in("id", makers) : Promise.resolve({ data: [] }),
    noticeIds.length ? admin.from("funding_opportunities").select("id, title").in("id", noticeIds) : Promise.resolve({ data: [] }),
  ]);
  const nameOf = new Map(((names.data ?? []) as Array<{ id: string; full_name: string | null }>).map((p) => [p.id, p.full_name?.trim() || null]));
  const titleOf = new Map(((titles.data ?? []) as Array<{ id: string; title: string }>).map((n) => [n.id, n.title]));
  return {
    available: true,
    days: LINK_DAYS,
    links: links.map((l) => ({ id: l.id, made: shortDate(l.createdAt, context.today), by: l.createdBy === context.viewer.id ? "you" : l.createdBy ? (nameOf.get(l.createdBy) ?? null) : null, until: shortDate(l.expiresAt, context.today) })),
    directions: directions.map((d) => ({ body: d.body, on: shortDate(d.on, context.today) })),
    answers: answers.flatMap((i) => { const title = titleOf.get(i.opportunityId); return title ? [{ title, word: ANSWER_WORD[i.answer], on: shortDate(i.on, context.today), href: opportunityHref(i.opportunityId, communitySlug) }] : []; }),
    bookmarks: bookmarks.flatMap((i) => { const title = titleOf.get(i.opportunityId); return title ? [{ title, on: shortDate(i.on, context.today), href: opportunityHref(i.opportunityId, communitySlug) }] : []; }),
  };
}
