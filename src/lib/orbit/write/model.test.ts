/**
 * The composer's model: who gets which kind of message, what the strategist is
 * told before sending, and the starting words. Everyone here is invented.
 */
import { describe, expect, it } from "vitest";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { fixtureWriteFacts } from "@/lib/orbit/fixtures/write";
import type { PersonFacts } from "@/lib/orbit/opportunity/model";
import { WRITE_VERB, writeStanding, type WriteStandingInput } from "@/lib/orbit/write/mode";
import { buildComposer, MAX_PEOPLE, replyStart, whyLine, type WriteContact, type WriteFacts } from "@/lib/orbit/write/model";
import { DEFAULT_PERSONAL_LINE } from "@/lib/outreach/draft";

const id = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!.id;
const facts = (notice: string, people: string[]): WriteFacts => fixtureWriteFacts(id(notice), people.map(person))!;
const compose = (notice: string, people: string[], change: (f: WriteFacts) => WriteFacts = (f) => f) => buildComposer(change(facts(notice, people)));
/** The same facts with one person's record changed. */
const withPerson = (f: WriteFacts, key: string, over: Partial<PersonFacts>): WriteFacts => ({ ...f, page: { ...f.page, people: f.page.people.map((p) => (p.id === person(key) ? { ...p, ...over } : p)) } });
const withContact = (f: WriteFacts, key: string, over: Partial<WriteContact>): WriteFacts => ({ ...f, contacts: new Map([...f.contacts, [person(key), { ...f.contacts.get(person(key))!, ...over }]]) });

describe("who can be written to, and how", () => {
  const base: WriteStandingInput = { firstName: "Maya", tier: "strong", cannotAssess: false, doNotContact: false, state: "new", recipient: null, canDecide: true };
  const standing = (over: Partial<WriteStandingInput>) => writeStanding({ ...base, ...over });
  const rec = (status: NonNullable<WriteStandingInput["recipient"]>["status"], pursuitStage: NonNullable<WriteStandingInput["recipient"]>["pursuitStage"] = null) => ({ status, pursuitStage });

  it("writes a first message to someone new, and shortlists them on the way", () => {
    expect(standing({})).toEqual({ mode: "first", shortlists: true, blocked: null });
  });
  it("writes a first message to someone shortlisted without shortlisting again", () => {
    expect(standing({ state: "shortlisted", recipient: rec("selected") })).toEqual({ mode: "first", shortlists: false, blocked: null });
  });
  it("nudges someone who was asked and has not answered", () => {
    expect(standing({ state: "asked", recipient: rec("contacted") }).mode).toBe("nudge");
  });
  it.each(["replied_interested", "replied_maybe", "replied_not_now"] as const)("replies to someone whose answer is %s", (status) => {
    expect(standing({ recipient: rec(status) }).mode).toBe("reply");
  });
  it("replies, and does not nudge, once a pursuit is under way", () => {
    expect(standing({ recipient: rec("contacted", "pursuing") }).mode).toBe("reply");
    expect(standing({ recipient: rec("replied_interested", "submitted") }).mode).toBe("reply");
  });
  it("refuses do not contact before anything else", () => {
    expect(standing({ doNotContact: true, recipient: rec("replied_interested") })).toEqual({ mode: null, shortlists: false, blocked: "Maya is marked do not contact on the profile." });
  });
  it.each([
    [{ recipient: rec("declined") }, "Maya answered that this one is not for them."],
    [{ recipient: rec("bounced") }, "The last message to Maya did not arrive. Find a working address first."],
    [{ recipient: rec("replied_interested", "parked") }, "The pursuit with Maya is parked. Reopen it in Outreach to write again."],
    [{ recipient: rec("replied_interested", "closed") }, "The pursuit with Maya is closed. Reopen it in Outreach to write again."],
    [{ recipient: rec("replied_interested", "outcome") }, "An outcome is recorded for Maya on this notice."],
    [{ state: "set_aside" as const }, "Maya was set aside for this notice. Bring them back first."],
    [{ state: "snoozed" as const }, "Maya is snoozed for this notice. Bring them back first."],
    [{ tier: null }, "Prospera has not read this notice against Maya’s record, so there is nothing to write from."],
    [{ cannotAssess: true }, "The reading for Maya is incomplete. It has to be completed first."],
    [{ tier: "poor" as const }, "The assessment ruled Maya out for this notice."],
    [{ canDecide: false }, "Decisions cannot be recorded here yet, so nobody new can be written to."],
  ])("refuses with the reason: %#", (over, blocked) => {
    expect(standing(over)).toEqual({ mode: null, shortlists: false, blocked });
  });
  it("has a verb for each kind", () => {
    expect(WRITE_VERB).toEqual({ first: "Write", nudge: "Nudge", reply: "Reply" });
  });
});

describe("a first message to several people", () => {
  const c = compose("repair", ["maya", "eli", "theo"]);

  it("writes to everyone who can be written to, and lists who cannot with the reason", () => {
    expect(c.mode).toBe("first");
    expect(c.eyebrow).toBe("Write to 2 people");
    expect(c.people.map((p) => [p.name, p.lastName, p.email, p.shortlists])).toEqual([
      ["Maya Chen", "Chen", "maya.chen@orbit-fixtures.test", true],
      ["Theo Shah", "Shah", "theo.shah@orbit-fixtures.test", true],
    ]);
    expect(c.leftOut).toEqual([{ name: "Eli Navarro", reason: "No email address is on file for Eli. Add one on their profile first." }]);
  });
  it("tells the strategist what to check, and that nobody learns who else was asked", () => {
    expect(c.check).toEqual([
      "Limited submission. Internal applications are due Dec 29.",
      "Campus puts 1 forward, and this asks 2 people.",
      "Each person gets their own message. Nobody is told who else was asked.",
      "1 working day short of the 5 an application like this usually takes.",
      "To check for Maya: The record shows the methods, and less work on repair itself.",
      "Also open with Maya: Immune tolerance in type 1 diabetes (asked); Tissue-resident T cell memory (shortlisted).",
      "To check for Theo: The record shows the methods, and less work on repair itself.",
      "Also open with Theo: Spatial maps of inflamed tissue (a question).",
      "The team sends each investigator at most 2 messages a quarter. This is the last for Maya and Theo.",
      "Sending also shortlists Maya and Theo, as it would in Discover.",
    ]);
  });
  it("starts each person's line from the first record the assessment cites, and names where it came from", () => {
    expect(c.people[0]!.why).toEqual({ text: "Your 2024 paper “Immune signals that protect beta cells from stress” is close to what this notice is asking for — worth a conversation before you commit anything.", source: "from PubMed · Last author" });
    expect(c.people[1]!.why.text).toContain("Beta cell stress during autoimmune attack");
  });
  it("writes the shared parts from the notice and the team's closing line, as the classic draft does", () => {
    expect(c.subject).toBe("Funding opportunity: Islet repair after autoimmune injury — due Jan 19, 2027");
    expect(c.parts!.relevant.text).toContain("Alder Research Foundation has posted Islet repair after autoimmune injury");
    expect(c.parts!.know.text).toContain("limited submission · 1 per institution");
    expect(c.parts!.next).toEqual({ text: "If you would like to pursue it, reply here and I will set up a 20-minute scoping call.", source: "the default closing line · set your own in Team settings" });
    expect(c.reply).toBeNull();
    expect(c.conversation).toEqual([]);
  });
  it("says how it is sent, and never implies Prospera reads the mailbox", () => {
    expect(c.notes).toEqual([
      "Each message is sent by itself as “Fixtures strategist · Fixtures office” from outreach@orbit-fixtures.test. A reply by email goes to strategist@orbit-fixtures.test, and has to be recorded here by hand.",
      "The two buttons in the message record an answer here.",
    ]);
  });
  it("proposes looking again after the team's reply window, and never before today", () => {
    expect(c.lookAgain).toEqual({ value: "2026-12-31", min: "2026-12-21", standard: "2026-12-31" });
  });
  it("leaves out someone already asked, or who has answered, and says where to write to them instead", () => {
    const mixed = compose("tolerance", ["maya", "theo"]);
    expect(mixed.eyebrow).toBe("Write to Theo Shah");
    expect(mixed.leftOut).toEqual([{ name: "Maya Chen", reason: "Maya has already been asked. Nudge them from their own row." }]);
    const answered = compose("early", ["sana", "theo"]);
    expect(answered.people.map((p) => p.firstName)).toEqual(["Theo"]);
    expect(answered.leftOut).toEqual([{ name: "Sana Ellis", reason: "Sana has answered. Reply to them from their own row." }]);
  });
  it("asks for the same person once", () => {
    expect(compose("repair", ["maya", "maya", "theo"]).people.map((p) => p.firstName)).toEqual(["Maya", "Theo"]);
  });
  it("stops at ten people, and says why", () => {
    const f = facts("repair", ["maya"]);
    const maya = f.page.people.find((p) => p.id === person("maya"))!;
    const crowd = Array.from({ length: MAX_PEOPLE + 1 }, (_, i) => ({ ...maya, id: `00000000-0000-4000-8000-0000000009${String(i).padStart(2, "0")}`, name: `Invented Person${i}` }));
    const many = buildComposer({ ...f, page: { ...f.page, people: crowd }, requested: crowd.map((p) => p.id), contacts: new Map(crowd.map((p) => [p.id, { ...f.contacts.get(person("maya"))!, email: "someone@orbit-fixtures.test", sentThisQuarter: 0 }])) });
    expect(many.people).toHaveLength(MAX_PEOPLE);
    expect(many.leftOut).toEqual([{ name: "Invented Person10", reason: "10 people at a time, so that each message can be read before it goes." }]);
  });
});

describe("the rules the sender holds to, shown before Send", () => {
  it("leaves out someone at the team's limit for the quarter", () => {
    const c = compose("therapy", ["ines"]);
    expect(c.mode).toBeNull();
    expect(c.eyebrow).toBe("Nobody to write to");
    expect(c.people).toEqual([]);
    expect(c.leftOut).toEqual([{ name: "Inés Duarte", reason: "Inés has had 2 of 2 messages from the team this quarter, which is the team’s limit." }]);
    expect(c.notes).toEqual([]);
  });
  it("holds no limit when the team has none", () => {
    const c = compose("therapy", ["ines"], (f) => ({ ...f, team: { ...f.team, limit: 0 } }));
    expect(c.people.map((p) => p.firstName)).toEqual(["Inés"]);
    expect(c.check.join(" ")).not.toContain("messages");
  });
  it("leaves out someone marked do not contact", () => {
    const c = compose("repair", ["maya"], (f) => withPerson(f, "maya", { doNotContact: true }));
    expect(c.leftOut).toEqual([{ name: "Maya Chen", reason: "Maya is marked do not contact on the profile." }]);
  });
  it("leaves out someone the assessment ruled out, or who is not on the notice at all", () => {
    expect(compose("repair", ["sana"]).leftOut).toEqual([{ name: "Someone who was asked for", reason: "is not listed on this notice." }]);
    const ruled = compose("repair", ["maya"], (f) => withPerson(f, "maya", { tier: "poor" }));
    expect(ruled.leftOut).toEqual([{ name: "Maya Chen", reason: "The assessment ruled Maya out for this notice." }]);
  });
  it("says which message of the quarter this is when writing to one person", () => {
    expect(compose("repair", ["maya"]).check).toContain("This is the second of 2 messages the team may send Maya this quarter. It is the last.");
    expect(compose("repair", ["maya"], (f) => withContact(f, "maya", { sentThisQuarter: 0 })).check).toContain("This is the first of 2 messages the team may send Maya this quarter.");
  });
});

describe("a line about someone with nothing cited behind it", () => {
  const bare = (f: WriteFacts) => withPerson(f, "maya", { lead: null });

  it("is left empty for the strategist to write, and says so", () => {
    const c = compose("repair", ["maya"], bare);
    expect(c.people[0]!.why).toEqual({ text: "", source: "Nothing is cited for this pair, so this line is yours to write." });
    expect(c.check).toContain("Nothing is cited for Maya. The line about why is yours to write.");
  });
  it("never offers the stock line, whatever is or is not cited", () => {
    for (const lead of [null, { kind: "other" as const, title: "A record", meta: null, year: null }]) {
      const c = compose("repair", ["maya", "theo"], (f) => withPerson(withPerson(f, "maya", { lead }), "theo", { lead }));
      expect(c.people.map((p) => p.why.text)).toEqual(["", ""]);
      expect(JSON.stringify(c)).not.toContain(DEFAULT_PERSONAL_LINE);
    }
  });
  it("uses a line saved with a classic draft before anything composed", () => {
    const c = compose("repair", ["maya"], (f) => withContact(bare(f), "maya", { savedLine: "  We spoke about this at the retreat.  " }));
    expect(c.people[0]!.why).toEqual({ text: "We spoke about this at the retreat.", source: "your own line · from your saved draft" });
    expect(c.check.join(" ")).not.toContain("Nothing is cited");
  });
  it("uses the other texts saved with a classic draft too, for a first message only", () => {
    const saved = { subject: "A subject saved earlier", relevant: "A saved opening.", know: null, next: "  " };
    const first = compose("repair", ["maya"], (f) => ({ ...f, saved }));
    expect(first.subject).toBe("A subject saved earlier");
    expect(first.parts!.relevant).toEqual({ text: "A saved opening.", source: "from the notice · Key Dates · from your saved draft" });
    expect(first.parts!.next.text).toContain("20-minute scoping call");
    expect(compose("tolerance", ["maya"], (f) => ({ ...f, saved })).subject).toContain("Funding opportunity:");
  });
});

describe("a nudge", () => {
  const c = compose("tolerance", ["maya"]);

  it("is the same email with the follow-up line, to one person", () => {
    expect(c.mode).toBe("nudge");
    expect(c.eyebrow).toBe("Nudge Maya Chen");
    expect(c.people[0]!.shortlists).toBe(false);
    expect(c.people[0]!.why).toEqual({ text: "Following up on my note from Dec 17 — the internal routing date is Feb 8, 2027, in case it slipped past.", source: "a follow-up · the first message went out Dec 17" });
    expect(c.parts).not.toBeNull();
  });
  it("shows what was said, and when they were asked", () => {
    expect(c.conversation).toEqual([{ head: "Dec 17 · you sent", body: "An R01 on immune tolerance in type 1 diabetes" }]);
    expect(c.check[0]).toBe("Maya was asked on Dec 17 and has not answered.");
  });
});

describe("a reply to someone who has answered", () => {
  const c = compose("early", ["sana"]);

  it("is plain text to one person, with no designed parts", () => {
    expect(c.mode).toBe("reply");
    expect(c.eyebrow).toBe("Reply to Sana Ellis");
    expect(c.parts).toBeNull();
    expect(c.notes[1]).toBe("This goes as plain text, exactly as written, with no answer buttons.");
  });
  it("says that sending leaves their answer as it stands", () => {
    expect(c.check[0]).toBe("Sana stands at Interested, answered Dec 19. Sending does not change that.");
  });
  it("continues the subject of the last message sent", () => {
    expect(c.subject).toBe("Re: An R21 for new investigators in autoimmunity");
    expect(compose("early", ["sana"], (f) => withPerson(f, "sana", { thread: [{ when: "2026-12-15T17:00:00Z", kind: "sent", head: "Dec 15 · you sent", body: "RE: Re: An earlier subject" }] })).subject).toBe("Re: An earlier subject");
  });
  it("starts with a greeting, one neutral line and the sign-off, and puts no words in their mouth", () => {
    expect(c.reply!.start).toBe("Dear Dr. Ellis,\n\nThank you for your reply about “New investigators in autoimmunity”.\n\n\n\nBest,\nFixtures strategist\nResearch Development Strategist · Office of Collaborative Research");
    expect(c.reply!.body).toBe(c.reply!.start);
    expect(c.reply!.start).not.toContain("Can we talk in January");
  });
  it("does not thank someone for a reply they have not sent", () => {
    expect(replyStart({ lastName: "Bell", title: "A notice", answered: false, signoff: "Alex" })).toBe("Dear Dr. Bell,\n\n\n\nBest,\nAlex");
  });
  it("shows the conversation so far", () => {
    expect(c.conversation.map((t) => t.head)).toEqual(["Dec 15 · you sent", "Dec 19 · Sana replied interested"]);
  });
});

describe("the line about why", () => {
  const f = facts("repair", ["maya"]);
  const maya = f.page.people.find((p) => p.id === person("maya"))!;

  it("is written from a paper, an award or a trial, and from nothing else", () => {
    expect(whyLine({ ...maya, lead: { kind: "grant", title: "An invented award", meta: "2023–2027", year: "2023" } }, "first", f.notice, f.page.today, null).text).toContain("Your award “An invented award”");
    expect(whyLine({ ...maya, lead: { kind: "trial", title: "An invented trial", meta: null, year: null } }, "first", f.notice, f.page.today, null).text).toContain("Your trial “An invented trial”");
    expect(whyLine({ ...maya, lead: undefined }, "first", f.notice, f.page.today, null).text).toBe("");
  });
  it("ignores a saved line that is only spaces", () => {
    expect(whyLine(maya, "first", f.notice, f.page.today, "   ").text).toContain("Your 2024 paper");
  });
});
