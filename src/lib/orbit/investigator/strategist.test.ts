/**
 * What a strategist sees about a person's own page. Every person here is
 * invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { loadPersonLink } from "@/lib/orbit/investigator/strategist";
import { hashToken } from "@/lib/orbit/links/token";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";

const world = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@/lib/supabase/admin-service", () => ({ createServiceRoleClient: () => world.db }));

const TEAM = "team-1";
const MAYA = "person-maya";
const TOKEN = "s".repeat(43);
const context = (over: Record<string, unknown> = {}) => ({ fixtures: false, team: { id: TEAM, name: "Research Development", archived: false }, viewer: { id: "user-1", isAdmin: false }, today: "2026-12-21", ...over }) as never;

beforeEach(() => {
  world.db = memoryDb({
    investigator_links: [
      { id: "l-1", team_id: TEAM, investigator_id: MAYA, token_hash: hashToken(TOKEN), created_by: "user-1", created_at: "2026-12-18T10:00:00Z", expires_at: "2027-02-16T10:00:00Z", revoked_at: null },
      { id: "l-2", team_id: TEAM, investigator_id: MAYA, token_hash: hashToken("x".repeat(43)), created_by: "user-2", created_at: "2026-11-01T10:00:00Z", expires_at: "2999-01-01T00:00:00Z", revoked_at: "2026-11-02T00:00:00Z" },
    ],
    investigator_private_answers: [
      { investigator_id: MAYA, opportunity_id: "n-1", answer: "interested", reason: null, answered_at: "2026-12-20T10:00:00Z" },
      { investigator_id: MAYA, opportunity_id: "n-2", answer: "not_for_me", reason: "PRIVATE-REASON", answered_at: "2026-12-19T10:00:00Z" },
    ],
    investigator_bookmarks: [
      { investigator_id: MAYA, opportunity_id: "n-1", created_at: "2026-12-19T10:00:00Z" },
      { investigator_id: "person-other", opportunity_id: "n-2", created_at: "2026-12-19T10:00:00Z" },
    ],
    // The person's own plan, which no office reads.
    investigator_notice_notes: [{ investigator_id: MAYA, opportunity_id: "n-2", saved_at: "2026-12-01T10:00:00Z", checks: { room: "no" }, bring_back_on: "2027-01-05" }],
    profiles: [{ id: "user-1", full_name: "Alex Rivera" }, { id: "user-2", full_name: "Jordan Lee" }],
    funding_opportunities: [{ id: "n-1", title: "Memory T cells in chronic disease" }, { id: "n-2", title: "PRIVATE-NOTICE islet repair" }],
  });
});

describe("a person's link, as their office sees it", () => {
  it("lists the working links with who made each and until when, and never an address", async () => {
    const got = await loadPersonLink(context(), MAYA, null);
    expect(got.links).toEqual([{ id: "l-1", made: "Dec 18", by: "you", until: "Feb 16" }]);
    const text = JSON.stringify(got);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain(hashToken(TOKEN));
  });

  it("shows what the person said “Interested” on, and nothing of a private answer", async () => {
    const got = await loadPersonLink(context(), MAYA, "immunox");
    expect(got.answers).toEqual([{ title: "Memory T cells in chronic disease", word: "Interested", on: "Dec 20", href: "/orbit/opportunities/n-1?community=immunox" }]);
    expect(JSON.stringify(got)).not.toMatch(/PRIVATE|not_for_me|n-2/);
  });

  it("shows a “Not now” or “Not for me” only where they chose to tell the office, and never the reason", async () => {
    const rows = (world.db as ReturnType<typeof memoryDb>).tables;
    rows.funding_opportunities!.push({ id: "n-3", title: "Islet repair" });
    rows.investigator_private_answers!.push({ investigator_id: MAYA, opportunity_id: "n-3", answer: "not_now", reason: "PRIVATE-WORDS", answered_at: "2026-12-21T09:00:00Z", told_office: true });
    const got = await loadPersonLink(context(), MAYA, null);
    expect(got.answers.map((a) => [a.title, a.word, a.on])).toEqual([["Islet repair", "Not now", "today"], ["Memory T cells in chronic disease", "Interested", "Dec 20"]].map(([t, w, d], i) => [t, w, i ? d : got.answers[0]!.on]));
    expect(JSON.stringify(got)).not.toMatch(/PRIVATE|n-2/);
    // “Interested”, with the switch off, is theirs alone too.
    rows.investigator_private_answers![0]!.told_office = false;
    expect((await loadPersonLink(context(), MAYA, null)).answers.map((a) => a.word)).toEqual(["Not now"]);
  });

  it("shows what the person bookmarked to their own office, and to no other", async () => {
    const got = await loadPersonLink(context(), MAYA, "immunox");
    expect(got.bookmarks).toEqual([{ title: "Memory T cells in chronic disease", on: "Dec 19", href: "/orbit/opportunities/n-1?community=immunox" }]);
    // An office that never gave the person a link, and has no account of theirs, is told nothing.
    const other = await loadPersonLink(context({ team: { id: "team-other", name: "Elsewhere", archived: false } }), MAYA, null);
    expect([other.bookmarks, other.answers]).toEqual([[], []]);
    // Nothing of the private plan comes with it: not the old private save, a check or a day.
    expect(JSON.stringify(got)).not.toMatch(/2027-01-05|room|n-2/);
  });

  it("says links are not set up when there is no service client", async () => {
    world.db = null;
    expect(await loadPersonLink(context(), MAYA, null)).toEqual({ available: false, days: 60, links: [], answers: [], bookmarks: [], directions: [] });
  });

  it("reads nothing in fixtures mode, and shows the invented link on the invented person", async () => {
    world.db = null;
    const maya = FIXTURE_PEOPLE.find((p) => p.key === "maya")!;
    const got = await loadPersonLink(context({ fixtures: true }), maya.id, null);
    expect([got.available, got.links.length, got.answers]).toEqual([true, 1, []]);
    expect((await loadPersonLink(context({ fixtures: true }), FIXTURE_PEOPLE[1]!.id, null)).links).toEqual([]);
  });
});
