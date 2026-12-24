/**
 * Reads the page where a team's owner and admins choose which communities
 * each member serves (`lib/orbit/served.ts`). Server only. Nothing here
 * writes.
 */
import { loadCommunityOptions } from "@/lib/communities/queries";
import type { OrbitContext } from "@/lib/orbit/context";
import { FIXTURE_COMMUNITIES, FIXTURE_VIEWER } from "@/lib/orbit/fixtures/data";
import { loadTeamServed } from "@/lib/orbit/served";
import { createClient } from "@/lib/supabase/server";
import { listTeamMembers } from "@/lib/team/queries";
import { ROLE_LABEL } from "@/lib/team/types";

export type ServedMember = { id: string; name: string; role: string; isYou: boolean; /** The communities on their list. Empty: every community. */ served: string[] };

export type ServedPage = {
  team: string;
  communities: Array<{ id: string; label: string }>;
  members: ServedMember[];
  /** False on a database without the table: the page says the change has not been applied, and nothing can be saved. */
  ready: boolean;
};

/** Pure. The page from the records: members in the order they joined, each with the communities on their list that are still offered. */
export function buildServedPage(input: { team: string; communities: ReadonlyArray<{ id: string; label: string }>; members: ReadonlyArray<{ id: string; name: string; role: string; isYou: boolean }>; byUser: ReadonlyMap<string, ReadonlySet<string>>; ready: boolean }): ServedPage {
  const offered = new Set(input.communities.map((c) => c.id));
  return {
    team: input.team,
    communities: input.communities.map((c) => ({ id: c.id, label: c.label })),
    members: input.members.map((m) => ({ ...m, served: Array.from(input.byUser.get(m.id) ?? []).filter((id) => offered.has(id)) })),
    ready: input.ready,
  };
}

/** Invented members, for looking at the page in fixtures mode. Nothing is saved from it. */
function fixtureServedPage(context: OrbitContext): ServedPage {
  const [first, second] = FIXTURE_COMMUNITIES;
  return buildServedPage({
    team: context.team.name,
    communities: FIXTURE_COMMUNITIES.map((c) => ({ id: c.id, label: c.label })),
    members: [
      { id: FIXTURE_VIEWER.id, name: FIXTURE_VIEWER.name, role: "Admin", isYou: true },
      { id: "00000000-0000-4000-8000-0000000007a1", name: "Noor Haddad", role: "Member", isYou: false },
      { id: "00000000-0000-4000-8000-0000000007a2", name: "Felix Oyelaran", role: "Member", isYou: false },
    ],
    byUser: new Map([
      ["00000000-0000-4000-8000-0000000007a1", new Set(first ? [first.id] : [])],
      ["00000000-0000-4000-8000-0000000007a2", new Set(second ? [second.id] : [])],
    ]),
    ready: true,
  });
}

/** The caller has already passed the gate (`getOrbitContext`) and checked the viewer is an owner or an admin. */
export async function loadServedPage(context: OrbitContext): Promise<ServedPage> {
  if (context.fixtures) return fixtureServedPage(context);
  const db = createClient();
  const [communities, members, served] = await Promise.all([loadCommunityOptions(db).catch(() => []), listTeamMembers(db, context.team.id, context.viewer.id), loadTeamServed(db, context.team.id)]);
  return buildServedPage({
    team: context.team.name,
    communities,
    members: members.map((m) => ({ id: m.userId, name: m.fullName, role: ROLE_LABEL[m.role], isYou: m.isYou })),
    byUser: served.byUser,
    ready: served.ready,
  });
}
