/**
 * The sender, with a mail client that records what it is handed and sends
 * nothing, and an in-memory database. What is checked is where a recipient
 * stands after each kind of message: a first one, a nudge, and a reply to
 * someone who has answered.
 *
 * Everyone here is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mail = vi.hoisted(() => ({ sent: [] as Array<{ to: string; subject: string; text: string; html?: string }>, fail: null as string | null }));

vi.mock("@/lib/email/send-transactional-text", () => ({
  sendTransactionalTextEmail: async (input: { to: string; subject: string; text: string; html?: string }) => {
    if (mail.fail) return { ok: false, error: mail.fail };
    mail.sent.push({ to: input.to, subject: input.subject, text: input.text, html: input.html });
    return { ok: true, id: `mail-${mail.sent.length}` };
  },
}));
vi.mock("@/lib/email/outreach-email-assets", () => ({ outreachEmailAttachments: () => [] }));
vi.mock("@/lib/team/urls", () => ({ outreachResponseUrl: (token: string, action: string) => `https://prospera.test/r/${token}?a=${action}` }));

import type { SupabaseClient } from "@supabase/supabase-js";
import { memoryDb, type MemoryDb } from "@/lib/outreach/__support__/memory-db";
import { sendOutreach, type SendInput, type SendTarget } from "@/lib/outreach/send";

const ASKED_ON = "2026-12-01T17:00:00.000Z";
const ANSWERED_ON = "2026-12-05T17:00:00.000Z";

const maya: SendTarget = { recipientId: "rec-maya", kind: "person", investigatorId: "inv-maya", communityId: null, name: "Maya Chen", lastName: "Chen", email: "maya.chen@example.test", personalLine: "Your 2025 paper is close to what this notice asks for.", community: "ImmunoX" };

const card = { sponsor: "Alder Research Foundation", mechanism: "Discovery award", number: null, title: "Islet repair after autoimmune injury", summary: null, dueDate: "2027-01-19", awardLine: null, url: null };

let db: MemoryDb;

const world = (recipient: Record<string, unknown>) =>
  memoryDb({
    investigators: [{ id: "inv-maya", full_name: "Maya Chen", do_not_contact_at: null }],
    outreach_items: [{ id: "item-1", stage: "contacting", draft: { subject: "A saved draft" }, draft_saved_at: "2026-12-10T00:00:00Z" }],
    outreach_recipients: [{ id: "rec-maya", item_id: "item-1", investigator_id: "inv-maya", contact_count: 0, contacted_at: null, replied_at: null, ...recipient }],
  });

const input = (over: Partial<SendInput> = {}): SendInput => ({
  itemId: "item-1",
  teamId: "team-1",
  sender: { id: "user-1", name: "Alex Rivera", email: "alex.rivera@example.test" },
  team: { name: "An invented office", sendingIdentity: null, sendingAddress: null, replyToEmail: null, perInvestigatorLimit: 2 },
  subject: "Funding opportunity: Islet repair after autoimmune injury",
  body: "Dear Dr. {last name},\n\nThe foundation has posted this.\n\n[Personal line for each recipient]\n\nBest,\nAlex Rivera",
  mode: "personalized",
  targets: [maya],
  email: { relevant: "The foundation has posted this.", know: "One per institution.", next: "Reply here.", card, sender: { title: null } },
  ...over,
});

const send = (over: Partial<SendInput> = {}) => sendOutreach(db as unknown as SupabaseClient, input(over));
const recipient = () => db.tables.outreach_recipients![0]!;

beforeEach(() => {
  mail.sent = [];
  mail.fail = null;
});

describe("a first message", () => {
  beforeEach(() => {
    db = world({ status: "selected" });
    db.tables.outreach_items![0]!.stage = "triage";
  });

  it("marks the person Contacted, starts the reply clock and counts the message", async () => {
    const res = await send();
    expect(res).toMatchObject({ ok: true, sent: 1, failed: [] });
    expect(recipient()).toMatchObject({ status: "contacted", contact_count: 1 });
    expect(recipient().contacted_at).toEqual(expect.any(String));
  });
  it("sends the designed email with its two answer links, and a plain copy that carries them too", async () => {
    await send();
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]!.to).toBe("maya.chen@example.test");
    expect(mail.sent[0]!.html).toContain("Dear Dr. Chen,");
    expect(mail.sent[0]!.html).toContain("Your 2025 paper is close to what this notice asks for.");
    expect(mail.sent[0]!.text).toMatch(/\/r\/[0-9a-f]+\?a=interested/);
    expect(mail.sent[0]!.text).toMatch(/\/r\/[0-9a-f]+\?a=pass/);
  });
  it("moves the notice out of Triage and clears the saved draft", async () => {
    await send();
    expect(db.tables.outreach_items![0]).toMatchObject({ stage: "contacting", draft: {}, draft_saved_at: null });
    expect(db.tables.outreach_activity![0]!.text).toBe("sent outreach to Maya Chen · moved to Contacting");
  });
  it("is still a first message when it is called a follow-up: nobody can be followed up before they are written to", async () => {
    await send({ followUp: true });
    expect(recipient()).toMatchObject({ status: "contacted", contact_count: 1 });
    expect(mail.sent[0]!.text).toMatch(/a=interested/);
    expect(mail.sent[0]!.html).toBeTruthy();
  });
});

describe("a nudge", () => {
  beforeEach(() => {
    db = world({ status: "contacted", contacted_at: ASKED_ON, contact_count: 1 });
  });

  it("leaves the person Contacted and restarts the reply clock", async () => {
    await send();
    expect(recipient()).toMatchObject({ status: "contacted", contact_count: 2 });
    expect(recipient().contacted_at).not.toBe(ASKED_ON);
    expect(mail.sent[0]!.text).toMatch(/a=interested/);
  });
});

describe("a reply to someone who said they are interested", () => {
  beforeEach(() => {
    db = world({ status: "replied_interested", contacted_at: ASKED_ON, replied_at: ANSWERED_ON, contact_count: 1 });
  });

  it("is the trap: sent the ordinary way, it puts them back to Contacted and restarts the clock", async () => {
    await send();
    expect(recipient().status).toBe("contacted");
    expect(recipient().contacted_at).not.toBe(ASKED_ON);
  });
  it("keeps them Interested when it is sent as a follow-up, with the clock where it was", async () => {
    const res = await send({ followUp: true, email: null, mode: "one", subject: "Re: Islet repair", body: "Dear Dr. Chen,\n\nThank you. Tuesday at 2 works.\n\nBest,\nAlex Rivera" });
    expect(res).toMatchObject({ ok: true, sent: 1 });
    expect(recipient()).toMatchObject({ status: "replied_interested", contacted_at: ASKED_ON, replied_at: ANSWERED_ON, contact_count: 2 });
  });
  it("goes out exactly as written: no answer links, no designed email", async () => {
    const body = "Dear Dr. Chen,\n\nThank you. Tuesday at 2 works.\n\nBest,\nAlex Rivera";
    await send({ followUp: true, email: null, mode: "one", subject: "Re: Islet repair", body });
    expect(mail.sent).toEqual([{ to: "maya.chen@example.test", subject: "Re: Islet repair", text: body, html: undefined }]);
    expect(db.tables.outreach_message_recipients![0]).toMatchObject({ status: "sent", rendered_body: body, rendered_subject: "Re: Islet repair" });
  });
  it("stays plain even if the designed email's parts are handed in", async () => {
    await send({ followUp: true });
    expect(mail.sent[0]!.html).toBeUndefined();
    expect(mail.sent[0]!.text).not.toMatch(/a=interested/);
  });
  it("is logged as a reply, and leaves a saved draft for the others where it is", async () => {
    await send({ followUp: true, email: null });
    expect(db.tables.outreach_activity![0]).toMatchObject({ kind: "outreach_sent", text: "replied to Maya Chen" });
    expect(db.tables.outreach_items![0]).toMatchObject({ draft: { subject: "A saved draft" }, draft_saved_at: "2026-12-10T00:00:00Z" });
  });
  it.each(["replied_maybe", "replied_not_now", "contacted"])("keeps a status of %s as well", async (status) => {
    db = world({ status, contacted_at: ASKED_ON, replied_at: status === "contacted" ? null : ANSWERED_ON, contact_count: 1 });
    await send({ followUp: true, email: null });
    expect(recipient()).toMatchObject({ status, contacted_at: ASKED_ON, contact_count: 2 });
  });
  it("changes nothing on the person when the mail client refuses the message", async () => {
    mail.fail = "The address was refused.";
    const res = await send({ followUp: true, email: null });
    expect(res).toMatchObject({ ok: true, sent: 0, failed: [{ name: "Maya Chen", error: "The address was refused." }] });
    expect(recipient()).toMatchObject({ status: "replied_interested", contact_count: 1 });
    expect(db.tables.outreach_message_recipients![0]).toMatchObject({ status: "failed" });
  });
});

describe("the rules that hold for every message", () => {
  it("sends nothing to someone marked do not contact, a reply included", async () => {
    db = world({ status: "replied_interested", contacted_at: ASKED_ON, contact_count: 1 });
    db.tables.investigators![0]!.do_not_contact_at = "2026-12-06T00:00:00Z";
    expect(await send({ followUp: true, email: null })).toEqual({ ok: false, error: "Maya Chen is marked do not contact." });
    expect(mail.sent).toEqual([]);
    expect(recipient().status).toBe("replied_interested");
  });
  it("holds to the team's limit for each investigator, a reply included", async () => {
    db = world({ status: "replied_interested", contacted_at: ASKED_ON, contact_count: 2 });
    const thisQuarter = new Date().toISOString();
    db.tables.outreach_message_recipients = [1, 2].map((n) => ({ id: `earlier-${n}`, investigator_id: "inv-maya", status: "sent", sent_at: thisQuarter }));
    expect(await send({ followUp: true, email: null })).toEqual({ ok: false, error: "Maya Chen already reached the team limit of 2 messages this quarter." });
    expect(mail.sent).toEqual([]);
  });
  it("needs a subject and a message", async () => {
    db = world({ status: "selected" });
    expect(await send({ body: "  " })).toEqual({ ok: false, error: "Subject and message are required." });
    expect(mail.sent).toEqual([]);
  });
});
