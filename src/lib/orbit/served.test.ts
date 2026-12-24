import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn, revalidatePath: () => undefined }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => ({}) }));

import { loadScopeMembers } from "@/lib/orbit/opportunities/load";
import { isOwnCommunities, loadServedIds, OWN_COMMUNITIES, scopeCommunity, servedOf } from "@/lib/orbit/served";
import { buildServedPage } from "@/lib/orbit/served-load";

const immunox = { id: "c-1", slug: "immunox", label: "ImmunoX" };
const diabetes = { id: "c-2", slug: "diabetes-center", label: "Diabetes Center" };
const cancer = { id: "c-3", slug: "cancer-center", label: "Cancer Center" };
const all = [immunox, diabetes, cancer];

describe("the communities a person is offered", () => {
  it("is every community until someone gives them a list", () => {
    expect(servedOf(all, null)).toEqual({ communities: all, own: false });
    expect(servedOf(all, new Set())).toEqual({ communities: all, own: false });
  });

  it("is only their own once they have a list, in the usual order", () => {
    expect(servedOf(all, new Set(["c-3", "c-1"]))).toEqual({ communities: [immunox, cancer], own: true });
  });

  it("is everything again when every community on their list has gone, so nobody is left with nothing", () => {
    expect(servedOf(all, new Set(["c-9"]))).toEqual({ communities: all, own: false });
  });
});

describe("the community a view is about", () => {
  it("is everyone for a person with no list and none chosen", () => {
    expect(scopeCommunity({ communities: all }, null)).toBeNull();
    expect(scopeCommunity({ communities: all }, "immunox")).toBe(immunox);
  });

  it("is a person's own communities together when they serve several and choose none", () => {
    const mine = { communities: [immunox, diabetes], ownCommunities: true };
    expect(scopeCommunity(mine, null)).toBe(OWN_COMMUNITIES);
    expect(isOwnCommunities(scopeCommunity(mine, undefined))).toBe(true);
    expect(scopeCommunity(mine, "diabetes-center")).toBe(diabetes);
  });

  it("is the one community for a person who serves one", () => {
    expect(scopeCommunity({ communities: [diabetes], ownCommunities: true }, null)).toBe(diabetes);
  });

  it("reads a link to a community hidden from them as none chosen", () => {
    expect(scopeCommunity({ communities: [immunox, diabetes], ownCommunities: true }, "cancer-center")).toBe(OWN_COMMUNITIES);
    expect(scopeCommunity({ communities: [diabetes], ownCommunities: true }, ["cancer-center"])).toBe(diabetes);
  });
});

/** A stand-in database: `community_members` by community, and whatever `team_member_communities` is set to answer. */
function db(members: Record<string, string[]>, served: { data: unknown; error: { message: string } | null } = { data: [], error: null }) {
  return {
    from(table: string) {
      let community = "";
      const q: Record<string, unknown> = {
        select: () => q,
        eq: (column: string, value: string) => ((community = column === "community_id" ? value : community), q),
        order: () => q,
        range: async (from: number) => ({ data: from === 0 ? (members[community] ?? []).map((id) => ({ investigator_id: id })) : [], error: null }),
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(table === "team_member_communities" ? served : { data: [], error: null }).then(resolve),
      };
      return q;
    },
  } as never;
}

describe("the people a view is limited to", () => {
  const members = { "c-1": ["maya", "sana"], "c-2": ["maya", "eli"], "c-3": ["omar"] };

  it("leaves nobody out when no community is chosen", async () => {
    expect(await loadScopeMembers(db(members), { communities: all }, null)).toBeNull();
  });

  it("is a chosen community's members", async () => {
    expect(Array.from((await loadScopeMembers(db(members), { communities: all }, diabetes))!).sort()).toEqual(["eli", "maya"]);
  });

  it("is the members of all of a person's own communities, each once, and nobody from a community hidden from them", async () => {
    const mine = await loadScopeMembers(db(members), { communities: [immunox, diabetes] }, OWN_COMMUNITIES);
    expect(Array.from(mine!).sort()).toEqual(["eli", "maya", "sana"]);
  });
});

describe("reading one person's list", () => {
  it("is null with no rows, and on a database without the table", async () => {
    expect(await loadServedIds(db({}), "t", "u")).toBeNull();
    expect(await loadServedIds(db({}, { data: null, error: { message: "Could not find the table 'public.team_member_communities' in the schema cache" } }), "t", "u")).toBeNull();
  });

  it("is the ids on it", async () => {
    expect(Array.from((await loadServedIds(db({}, { data: [{ community_id: "c-2" }], error: null }), "t", "u"))!)).toEqual(["c-2"]);
  });
});

describe("the page where the lists are chosen", () => {
  it("shows each member's list, without communities that are no longer offered", () => {
    const page = buildServedPage({
      team: "Research Development",
      communities: [immunox, diabetes],
      members: [{ id: "u-1", name: "Noor Haddad", role: "Member", isYou: false }, { id: "u-2", name: "Felix Oyelaran", role: "Admin", isYou: true }],
      byUser: new Map([["u-1", new Set(["c-2", "c-3"])]]),
      ready: true,
    });
    expect(page.members.map((m) => [m.name, m.served])).toEqual([["Noor Haddad", ["c-2"]], ["Felix Oyelaran", []]]);
    expect(page.communities).toEqual([{ id: "c-1", label: "ImmunoX" }, { id: "c-2", label: "Diabetes Center" }]);
  });
});
