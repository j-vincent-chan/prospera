/**
 * One conversation, start to finish, through Orbit's actions with the real
 * classic send action and the real sender behind them (plan, PR 4: "Tests
 * with a fake mail client show the correct status after a first message, a
 * nudge and a reply to someone interested").
 *
 * The mail client here writes down what it is handed and sends nothing. The
 * database is in memory. Everyone is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  db: null as unknown as { tables: Record<string, Array<Record<string, unknown>>>; from: (t: string) => unknown },
  mail: [] as Array<{ to: string; subject: string; text: string; html?: string }>,
  steps: [] as Array<Record<string, unknown>>,
  ids: { team: "00000000-0000-4000-8000-000000000300", user: "00000000-0000-4000-8000-000000000400", item: "00000000-0000-4000-8000-0000000000a1", recipient: "00000000-0000-4000-8000-0000000000b1" },
}));

vi.mock("react", async (orig) => ({ ...(await orig<Record<string, unknown>>()), cache: <T,>(fn: T) => fn }));
vi.mock("next/cache", () => ({ unstable_cache: <T,>(fn: T) => fn, revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/email/send-transactional-text", () => ({
  sendTransactionalTextEmail: async (input: { to: string; subject: string; text: string; html?: string }) => {
    world.mail.push({ to: input.to, subject: input.subject, text: input.text, html: input.html });
    return { ok: true, id: `mail-${world.mail.length}` };
  },
}));
vi.mock("@/lib/email/outreach-email-assets", () => ({ outreachEmailAttachments: () => [] }));
vi.mock("@/lib/team/urls", () => ({ outreachResponseUrl: (token: string, action: string) => `https://prospera.test/r/${token}?a=${action}` }));
vi.mock("@/lib/notifications/digest", () => ({ notifyImmediate: async () => undefined }));
vi.mock("@/lib/outreach/recipient-community", () => ({ loadRecipientCommunities: async () => ({ people: new Map(), communities: new Map() }) }));
vi.mock("@/lib/outreach/email-card", () => ({ loadEmailNoticeCard: async () => ({ sponsor: "Alder Research Foundation", mechanism: "Discovery award", number: null, title: "Islet repair after autoimmune injury", summary: null, dueDate: "2027-01-19", awardLine: null, url: null }) }));
vi.mock("@/lib/team/require-team", () => ({ requireTeamRole: async () => ({ ok: true, actor: { userId: world.ids.user, teamId: world.ids.team, role: "member", email: "alex.rivera@example.test", authEmail: null, fullName: "Alex Rivera" }, admin: world.db, session: {} }) }));
vi.mock("@/lib/orbit/interface", async (orig) => ({ ...(await orig<Record<string, unknown>>()), loadTeamInterface: async () => "orbit_preview" }));
vi.mock("@/lib/orbit/context", () => ({ getOrbitContext: async () => ({ fixtures: false, team: { id: world.ids.team, name: "An invented office", archived: false }, viewer: { id: world.ids.user, isAdmin: false }, calendar: "ucsf", routing: null, communities: [], today: "2026-12-21", classicAvailable: true }) }));
vi.mock("@/app/actions/outreach-match-actions", () => ({ setMatchNextStepAction: async (input: Record<string, unknown>) => (world.steps.push(input), { ok: true }) }));

// The classic decision, reduced to what follows from a shortlist: the person is queued on the notice in Outreach, not yet written to.
vi.mock("@/app/actions/review-actions", () => ({
  decideMatchAction: async (input: { opportunityId: string; investigatorId: string }) => {
    world.db.tables.outreach_recipients!.push({ id: world.ids.recipient, item_id: world.ids.item, kind: "person", investigator_id: input.investigatorId, community_id: null, status: "selected", removed_at: null, contact_count: 0, contacted_at: null, replied_at: null, hook: null, investigators: { full_name: "Maya Chen", last_name: "Chen", email: "maya.chen@orbit-fixtures.test", do_not_contact_at: null, research_community_id: null }, pipeline_communities: null, outreach_items: { team_id: world.ids.team, opportunity_id: input.opportunityId } });
    return { ok: true, decision: {}, cleared: [], itemId: world.ids.item };
  },
}));

// The composer's records: the invented ones, with each person's place on the notice read from the database as it stands.
vi.mock("@/lib/orbit/write/load", async () => {
  const { fixtureWriteFacts } = await import("@/lib/orbit/fixtures/write");
  return {
    loadWriteFacts: async (_c: unknown, request: { opportunityId: string; people: string[] }) => {
      const facts = fixtureWriteFacts(request.opportunityId, request.people);
      if (!facts) return null;
      const people = facts.page.people.map((p) => {
        const row = world.db.tables.outreach_recipients!.find((r) => r.investigator_id === p.id && (r.outreach_items as { opportunity_id: string }).opportunity_id === request.opportunityId);
        if (!row) return p;
        return { ...p, decision: { opportunityId: request.opportunityId, investigatorId: p.id, status: "confirmed", reason: null, scope: "pair", auto: false, resurfaceOn: null, verdictLabel: null }, recipient: { id: row.id, status: row.status, removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null, contactedAt: row.contacted_at, repliedAt: row.replied_at } };
      });
      return { ...facts, page: { ...facts.page, people }, team: { ...facts.team, limit: 5 } };
    },
  };
});

import { recordAnswerAction, sendFollowUpAction, sendMessageAction } from "@/app/actions/orbit-write-actions";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";

const NOTICE = FIXTURE_NOTICES.find((n) => n.key === "repair")!.id;
const MAYA = FIXTURE_PEOPLE.find((p) => p.key === "maya")!.id;
const WHY = "Your 2024 paper is close to what this notice asks for.";

const message = (mode: "first" | "nudge", why = WHY) => ({ opportunityId: NOTICE, mode, people: [{ investigatorId: MAYA, why }], subject: "Funding opportunity: Islet repair after autoimmune injury", relevant: "The foundation has posted this.", know: "One per institution.", next: "Reply here and we will find a time.", lookAgain: null });
const REPLY = "Dear Dr. Chen,\n\nThank you. Tuesday at 2 works for me.\n\nBest,\nAlex Rivera";
const reply = () => ({ opportunityId: NOTICE, investigatorId: MAYA, subject: "Re: Funding opportunity: Islet repair after autoimmune injury", body: REPLY, lookAgain: null });

const maya = () => world.db.tables.outreach_recipients!.find((r) => r.investigator_id === MAYA)!;
const activity = () => (world.db.tables.outreach_activity ?? []).map((a) => a.text);

beforeEach(() => {
  world.db = memoryDb({
    investigators: [{ id: MAYA, full_name: "Maya Chen", do_not_contact_at: null }],
    teams: [{ id: world.ids.team, name: "An invented office", reply_to_email: null, per_investigator_limit: 5, sending_identity: null, sending_address: null }],
    profiles: [{ id: world.ids.user, title: "Strategist" }],
    outreach_items: [{ id: world.ids.item, team_id: world.ids.team, opportunity_id: NOTICE, stage: "triage", outcome: null, draft: {}, draft_saved_at: null }],
    outreach_recipients: [],
  });
  world.mail = [];
  world.steps = [];
  vi.stubEnv("ORBIT_FIXTURES", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("a conversation, from the first message to a reply", () => {
  it("leaves the person at the right status after each message, and never puts someone interested back to Asked", async () => {
    // 1. A first message to someone new: they are shortlisted, written to, and stand at Asked.
    expect(await sendMessageAction(message("first"))).toEqual({ ok: true, sent: 1, failed: [] });
    expect(maya()).toMatchObject({ status: "contacted", contact_count: 1 });
    const askedOn = maya().contacted_at;
    expect(askedOn).toEqual(expect.any(String));
    expect(world.mail).toHaveLength(1);
    expect(world.mail[0]!.to).toBe("maya.chen@orbit-fixtures.test");
    expect(world.mail[0]!.html).toContain("Dear Dr. Chen,");
    expect(world.mail[0]!.html).toContain(WHY);
    expect(world.mail[0]!.text).toMatch(/a=interested/);
    expect(world.db.tables.outreach_items![0]!.stage).toBe("contacting");

    // 2. The same first message cannot go twice: they have been asked now.
    expect(await sendMessageAction(message("first"))).toMatchObject({ ok: false });
    expect(world.mail).toHaveLength(1);

    // 3. A nudge: still Asked, one more message, the answer buttons again.
    expect(await sendMessageAction(message("nudge", "Following up on my note, in case it slipped past."))).toEqual({ ok: true, sent: 1, failed: [] });
    expect(maya()).toMatchObject({ status: "contacted", contact_count: 2 });
    expect(world.mail[1]!.html).toContain("Following up on my note");
    expect(world.mail[1]!.text).toMatch(/a=pass/);
    const nudgedOn = maya().contacted_at;

    // 4. They answer by email, and the strategist records it.
    expect(await recordAnswerAction({ opportunityId: NOTICE, investigatorId: MAYA, answer: "replied_interested", note: "Yes, let us talk." })).toEqual({ ok: true });
    expect(maya()).toMatchObject({ status: "replied_interested", reply_note: "Yes, let us talk.", reply_source: "manual" });
    const answeredOn = maya().replied_at;
    expect(answeredOn).toEqual(expect.any(String));

    // 5. The trap. A nudge or a first message to someone interested is refused, and nothing is sent.
    expect(await sendMessageAction(message("nudge"))).toEqual({ ok: false, error: "Nothing was sent, because something changed while this was open. Open it again to see where things stand." });
    expect(await sendMessageAction(message("first"))).toMatchObject({ ok: false });
    expect(world.mail).toHaveLength(2);
    expect(maya().status).toBe("replied_interested");

    // 6. The reply: plain text exactly as written, and they are still Interested, answered on the same day.
    expect(await sendFollowUpAction(reply())).toEqual({ ok: true, sent: 1, failed: [] });
    expect(maya()).toMatchObject({ status: "replied_interested", replied_at: answeredOn, contacted_at: nudgedOn, contact_count: 3 });
    expect(world.mail[2]).toEqual({ to: "maya.chen@orbit-fixtures.test", subject: "Re: Funding opportunity: Islet repair after autoimmune injury", text: REPLY, html: undefined });

    // One set of facts: three messages on the notice's one Outreach item, and its activity tells the story.
    expect(world.db.tables.outreach_messages!.map((m) => [m.item_id, m.mode])).toEqual([[world.ids.item, "personalized"], [world.ids.item, "personalized"], [world.ids.item, "one"]]);
    expect(world.db.tables.outreach_message_recipients!.map((m) => m.status)).toEqual(["sent", "sent", "sent"]);
    expect(activity()).toEqual(["sent outreach to Maya Chen · moved to Contacting", "sent outreach to Maya Chen", expect.stringContaining("replied Interested"), "replied to Maya Chen"]);
    expect(world.steps).toEqual([]);
  });

  it("holds the team's limit for a reply as for any message", async () => {
    world.db.tables.teams![0]!.per_investigator_limit = 2;
    await sendMessageAction(message("first"));
    await sendMessageAction(message("nudge"));
    await recordAnswerAction({ opportunityId: NOTICE, investigatorId: MAYA, answer: "replied_interested", note: null });
    expect(await sendFollowUpAction(reply())).toEqual({ ok: false, error: "Maya Chen already reached the team limit of 2 messages this quarter." });
    expect(world.mail).toHaveLength(2);
    expect(maya().status).toBe("replied_interested");
  });

  it("sends nothing to someone marked do not contact after the panel opened", async () => {
    await sendMessageAction(message("first"));
    world.db.tables.investigators![0]!.do_not_contact_at = "2026-12-21T00:00:00Z";
    expect(await sendMessageAction(message("nudge"))).toEqual({ ok: false, error: "Maya Chen is marked do not contact." });
    expect(world.mail).toHaveLength(1);
  });
});
