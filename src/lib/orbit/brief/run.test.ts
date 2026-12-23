/**
 * The brief's dry run and its real run, against an invented database that
 * keeps every write, with the mail function stood in for. The questions:
 * does a dry run send or write anything, who is sent to, and can a private
 * answer be learned from what a strategist is shown.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { planBrief, previewBrief, sendBriefs } from "@/lib/orbit/brief/run";
import { approveFirst, setCadence } from "@/lib/orbit/brief/store";
import { ELI, FOUND, INTERNAL, MAYA, seed, SENT, SET_ASIDE, TEAM } from "@/lib/orbit/investigator/__support__/world";
import { resolveLink } from "@/lib/orbit/links/store";
import { hashToken } from "@/lib/orbit/links/token";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";

type Mail = { to: string; subject: string; text: string; html?: string; fromName?: string | null };
const world = vi.hoisted(() => ({ mail: [] as Mail[], fail: false }));

vi.mock("@/lib/email/send-transactional-text", () => ({
  sendTransactionalTextEmail: async (input: Mail) => (world.mail.push(input), world.fail ? { ok: false, error: "The mail service said no." } : { ok: true, id: "provider-1" }),
}));
vi.mock("@/lib/email/outreach-email-assets", () => ({ outreachEmailAttachments: () => [] }));
vi.mock("@/lib/team/urls", () => ({ siteUrl: () => "https://app.example.org" }));
vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => "fit-v3" }));
vi.mock("@/lib/fit/investigator-fits", async () => {
  const { surface } = await import("@/lib/orbit/investigator/__support__/world");
  return { loadInvestigatorFitSurface: async () => surface() };
});
vi.mock("@/lib/review/queries", async () => {
  const { MAYA, SET_ASIDE } = await import("@/lib/orbit/investigator/__support__/world");
  return { loadTeamDecisions: async () => ({ available: true, byKey: new Map([[`${SET_ASIDE}:${MAYA}`, { status: "rejected" }]]) }) };
});
vi.mock("@/lib/orbit/today-load", () => ({ loadOverlays: async () => new Map() }));

const TODAY = "2026-12-21";
const NOW = new Date("2026-12-21T16:00:00Z");
let db: MemoryDb;
const admin = () => db as never;
const teamOn = () => { db.tables.teams!.find((t) => t.id === TEAM)!.orbit_brief = "on"; };
const approve = (who: string) => approveFirst(admin(), { teamId: TEAM, investigatorId: who, by: "user-1", now: new Date("2026-12-18T17:00:00Z") });
const run = (over: Partial<Parameters<typeof sendBriefs>[1]> = {}) => sendBriefs(admin(), { teamId: TEAM, now: NOW, today: TODAY, dryRun: false, ...over });
const rowOf = async (who: string) => (await planBrief(admin(), TEAM, TODAY)).rows.find((r) => r.investigatorId === who)!;

beforeEach(() => {
  db = memoryDb(seed());
  world.mail = [];
  world.fail = false;
});

describe("the dry run", () => {
  it("lists who would get what, and why, and writes and sends nothing", async () => {
    const plan = await planBrief(admin(), TEAM, TODAY);
    expect(plan.available).toBe(true);
    expect(plan.teamOn).toBe(false);
    const maya = plan.rows.find((r) => r.investigatorId === MAYA)!;
    expect(maya).toMatchObject({ name: "Maya Chen", action: "approve", reason: "Waits for a person to approve Maya’s first brief.", approved: false });
    expect(maya.items).toEqual([{ id: SENT, title: "Immune tolerance in type 1 diabetes", kind: "sent" }, { id: FOUND, title: "Memory T cells in chronic disease", kind: "found" }]);
    expect(db.writes).toEqual([]);
    expect(world.mail).toEqual([]);
  });

  it("leaves out what the office set aside, like the person's own page does", async () => {
    expect((await rowOf(MAYA)).items.map((i) => i.id)).not.toContain(SET_ASIDE);
  });

  it("gives every rule's reason in words", async () => {
    db.tables.investigators!.find((p) => p.id === ELI)!.do_not_contact_at = "2026-11-01T00:00:00Z";
    expect(await rowOf(ELI)).toMatchObject({ action: "skip", reason: "Marked do not contact.", items: [] });
    db.tables.investigators!.find((p) => p.id === ELI)!.do_not_contact_at = null;
    db.tables.investigators!.find((p) => p.id === ELI)!.email = " ";
    expect((await rowOf(ELI)).reason).toBe("No email address on file.");
    await setCadence(admin(), { teamId: TEAM, investigatorId: MAYA, cadence: "never" });
    expect(await rowOf(MAYA)).toMatchObject({ action: "skip", reason: "Maya asked not to get the brief.", cadence: "never", items: [] });
  });

  it("does not change with an investigator's private answer, so none can be read off it", async () => {
    const before = JSON.stringify(await planBrief(admin(), TEAM, TODAY));
    db.tables.investigator_private_answers!.push({ investigator_id: MAYA, opportunity_id: FOUND, answer: "not_for_me", reason: "PRIVATE-REASON", answered_at: "2026-12-20T10:00:00Z" });
    const after = JSON.stringify(await planBrief(admin(), TEAM, TODAY));
    expect(after).toBe(before);
    expect(JSON.stringify(await previewBrief(admin(), TEAM, MAYA, TODAY))).toContain("Memory T cells in chronic disease");
  });

  it("carries none of the assessment's own wording, in the list or in the email", async () => {
    const text = JSON.stringify([await planBrief(admin(), TEAM, TODAY), await previewBrief(admin(), TEAM, MAYA, TODAY)]);
    for (const internal of Object.values(INTERNAL)) expect(text).not.toContain(internal);
    expect(text).not.toContain("A line written to Eli Navarro.");
  });

  it("shows the email without making a link", async () => {
    const preview = await previewBrief(admin(), TEAM, MAYA, TODAY);
    expect(preview!.html).toContain("Two opportunities worth a minute, Maya");
    expect(preview!.html).toContain('href="#your-page?o=');
    expect(db.tables.investigator_links!.filter((l) => l.created_at === NOW.toISOString())).toEqual([]);
    expect(db.writes).toEqual([]);
  });

  it("says the brief is not set up on a database without its tables", async () => {
    const missing = { from: () => { const q: Record<string, unknown> = {}; for (const m of ["select", "eq", "order", "limit", "in", "maybeSingle"]) q[m] = () => q; q.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "Could not find the table 'public.investigator_brief_settings' in the schema cache" } }).then(resolve); return q; } };
    expect(await planBrief(missing as never, TEAM, TODAY)).toEqual({ available: false, teamOn: false, rows: [], summary: "" });
  });
});

describe("the real run", () => {
  it("sends nothing while the brief is off for the team, approved or not", async () => {
    await approve(MAYA);
    db.writes.length = 0;
    expect(await run()).toMatchObject({ sent: 0, failed: 0 });
    expect(world.mail).toEqual([]);
    expect(db.writes).toEqual([]);
  });

  it("sends nothing to someone whose first brief nobody approved", async () => {
    teamOn();
    expect(await run()).toMatchObject({ sent: 0 });
    expect(world.mail).toEqual([]);
    expect(db.tables.investigator_briefs).toEqual([]);
  });

  it("with `dryRun`, counts and stops: no link, no email, no record", async () => {
    teamOn();
    await approve(MAYA);
    db.writes.length = 0;
    expect(await run({ dryRun: true })).toMatchObject({ dryRun: true, sent: 0 });
    expect(world.mail).toEqual([]);
    expect(db.writes).toEqual([]);
  });

  it("sends one email to an approved person, with a fresh personal link kept only as a hash", async () => {
    teamOn();
    await approve(MAYA);
    expect(await run()).toMatchObject({ sent: 1, failed: 0 });
    expect(world.mail).toHaveLength(1);
    const mail = world.mail[0]!;
    expect([mail.to, mail.subject, mail.fromName]).toEqual(["maya.chen@example.org", "Two opportunities worth a minute, Maya", "Prospera at Research Development"]);
    const token = /https:\/\/app\.example\.org\/i\/([A-Za-z0-9_-]{43})/.exec(mail.text)![1]!;
    expect(await resolveLink(admin(), token, NOW)).toMatchObject({ investigatorId: MAYA, teamId: TEAM });
    expect(db.tables.investigator_links!.some((l) => l.token_hash === hashToken(token))).toBe(true);
    // The address is in the email and nowhere in the database.
    expect(JSON.stringify(db.tables)).not.toContain(token);
    expect(mail.html).toContain(`/i/${token}?o=${SENT}&amp;a=interested`);
    expect(db.tables.investigator_briefs).toEqual([expect.objectContaining({ team_id: TEAM, investigator_id: MAYA, status: "sent", covered_ids: [SENT, FOUND] })]);
    expect(db.tables.investigator_brief_settings!.find((s) => s.investigator_id === MAYA)!.last_sent_at).toBe(NOW.toISOString());
    // Eli was not approved, and got nothing.
    expect(world.mail.some((m) => m.to.includes("eli"))).toBe(false);
  });

  it("records no answer, activity or message for the office: sending a brief is not an outreach message", async () => {
    teamOn();
    await approve(MAYA);
    db.writes.length = 0;
    await run();
    expect(Array.from(new Set(db.writes.map((w) => w.table))).sort()).toEqual(["investigator_brief_settings", "investigator_briefs", "investigator_links"]);
  });

  it("leaves out what the person answered privately, tells no one, and does not bring it back later", async () => {
    teamOn();
    await approve(MAYA);
    db.tables.investigator_private_answers!.push({ investigator_id: MAYA, opportunity_id: FOUND, answer: "not_for_me", reason: "PRIVATE-REASON", answered_at: "2026-12-20T10:00:00Z" });
    await run();
    const mail = world.mail[0]!;
    expect(mail.subject).toBe("One opportunity worth a minute, Maya");
    expect(mail.text).not.toContain("Memory T cells in chronic disease");
    expect(mail.text).not.toContain("PRIVATE-REASON");
    // It counts as used, so the strategist's list looks the same as if it had gone.
    expect(db.tables.investigator_briefs![0]!.covered_ids).toEqual([SENT, FOUND]);
  });

  it("does not send again until the person is due", async () => {
    teamOn();
    await approve(MAYA);
    await run();
    world.mail = [];
    expect(await run({ now: new Date("2026-12-28T16:00:00Z"), today: "2026-12-28" })).toMatchObject({ sent: 0, held: 1 });
    expect(world.mail).toEqual([]);
    expect((await planBrief(admin(), TEAM, "2026-12-28")).rows.find((r) => r.investigatorId === MAYA)!.reason).toBe("Not due until Jan 18. The last one went on Dec 21, and Maya gets it every four weeks.");
  });

  it("sends nothing new when an earlier brief used everything", async () => {
    teamOn();
    await approve(MAYA);
    await run();
    world.mail = [];
    expect(await run({ now: new Date("2027-01-18T16:00:00Z"), today: "2027-01-18" })).toMatchObject({ sent: 0, skipped: 1 });
    expect(world.mail).toEqual([]);
  });

  it("honors do not contact and never, also after approval", async () => {
    teamOn();
    await approve(MAYA);
    db.tables.investigators!.find((p) => p.id === MAYA)!.do_not_contact_at = "2026-12-19T00:00:00Z";
    expect(await run()).toMatchObject({ sent: 0 });
    db.tables.investigators!.find((p) => p.id === MAYA)!.do_not_contact_at = null;
    await setCadence(admin(), { teamId: TEAM, investigatorId: MAYA, cadence: "never" });
    expect(await run()).toMatchObject({ sent: 0 });
    expect(world.mail).toEqual([]);
  });

  it("withdraws the link and records the failure when the mail service refuses", async () => {
    teamOn();
    await approve(MAYA);
    world.fail = true;
    expect(await run()).toMatchObject({ sent: 0, failed: 1 });
    const token = /\/i\/([A-Za-z0-9_-]{43})/.exec(world.mail[0]!.text)![1]!;
    expect(await resolveLink(admin(), token, NOW)).toBeNull();
    expect(db.tables.investigator_briefs).toEqual([expect.objectContaining({ status: "failed", covered_ids: [], error: "The mail service said no." })]);
    // Not marked as sent, so the next run tries again.
    expect(db.tables.investigator_brief_settings!.find((s) => s.investigator_id === MAYA)!.last_sent_at ?? null).toBeNull();
  });
});
