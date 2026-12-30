/**
 * What each side's pages read of messages and checklists (investigator plan,
 * step 9). Server only. It only reads, and reading records nothing.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OrbitContext } from "@/lib/orbit/context";
import { fixtureTalk, fixtureTalkKnown } from "@/lib/orbit/fixtures/talk";
import { investigatorV2On } from "@/lib/orbit/investigator/redesign-on";
import { peopleWithPages } from "@/lib/orbit/links/account";
import { NO_TALK, officeTalks, type OfficeTalk, type Talk } from "@/lib/orbit/talk/model";
import { readTalk } from "@/lib/orbit/talk/store";
import { createServiceRoleClient } from "@/lib/supabase/admin-service";

const AT_ONCE = 100;

async function named(admin: SupabaseClient, table: "funding_opportunities" | "investigators", column: "title" | "full_name", ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const all = Array.from(new Set(ids));
  for (let i = 0; i < all.length; i += AT_ONCE) {
    const { data } = await admin.from(table).select(`id, ${column}`).in("id", all.slice(i, i + AT_ONCE));
    for (const r of (data ?? []) as unknown as Array<Record<string, string | null>>) if (r.id && r[column]) out.set(r.id, r[column]!);
  }
  return out;
}

/** The titles of what was written about, also where a notice is no longer on the person's pages. */
export const titlesOf = (admin: SupabaseClient, talk: Talk): Promise<Map<string, string>> => named(admin, "funding_opportunities", "title", talk.messages.map((m) => m.opportunityId));

export type OfficeDesk = {
  /** Messages are kept and could be read. */
  state: Talk["state"];
  talks: OfficeTalk[];
  /** Who has pages here, so that a message reaches them. */
  reachable: ReadonlySet<string>;
  talk: Talk;
};
const EMPTY: OfficeDesk = { state: "none", talks: [], reachable: new Set(), talk: NO_TALK };

/**
 * The office's conversations. Nothing is asked of the database while the
 * redesigned Investigator view is off: nobody could write or read one.
 */
export async function loadOfficeDesk(context: OrbitContext, look?: string | string[]): Promise<OfficeDesk> {
  if (!investigatorV2On()) return EMPTY;
  const known = { office: context.team.name, today: context.today };
  if (context.fixtures) {
    const talk = fixtureTalk(look);
    if (talk.state !== "ready") return { ...EMPTY, state: talk.state };
    const k = fixtureTalkKnown();
    return { state: "ready", talk, reachable: k.reachable, talks: officeTalks(talk, { ...known, ...k }) };
  }
  const admin = createServiceRoleClient();
  if (!admin) return EMPTY;
  const talk = await readTalk(admin, { teamId: context.team.id }).catch(() => ({ ...NO_TALK, state: "unread" as const }));
  if (talk.state !== "ready") return { ...EMPTY, state: talk.state };
  const [people, titles, reachable] = await Promise.all([named(admin, "investigators", "full_name", talk.messages.map((m) => m.investigatorId)), titlesOf(admin, talk), peopleWithPages(admin, context.team.id)]);
  return { state: "ready", talk, reachable, talks: officeTalks(talk, { ...known, people, titles, reachable }) };
}
