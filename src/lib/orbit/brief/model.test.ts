/**
 * The brief's rules: who would get one and why, what it holds, and what the
 * email says. Every person, notice and line here is invented.
 */
import { describe, expect, it } from "vitest";
import { renderBriefEmail } from "@/lib/orbit/brief/email-html";
import { answerUrl, BRIEF_MAX, briefText, buildBriefEmail, CADENCES, decideBrief, dueOn, NO_SETTINGS, orderRows, pickBrief, summaryOf, type BriefPerson, type BriefRow, type BriefSettings } from "@/lib/orbit/brief/model";
import type { CardFacts, InvestigatorFacts } from "@/lib/orbit/investigator/model";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";

const TODAY = "2026-12-21";
const notice = (over: Partial<CatalogNotice> = {}): CatalogNotice => ({ id: "n-1", title: "Immune tolerance in type 1 diabetes", funder: "NIH", ics: ["NIDDK"], number: "RFA-XX-27-001", code: "R01", mechanism: null, bucket: "open", due: "2027-02-16", dueNote: null, ceiling: 500000, loi: null, early: false, trial: "not_allowed", ...over }) as CatalogNotice;
const card = (id: string, over: Partial<CardFacts> = {}): CardFacts => ({ opportunityId: id, notice: notice({ id, title: `Notice ${id}` }), noticeUrl: null, invitation: null, cited: [{ title: "Regulatory T cells preserve tolerance", meta: null, kindWord: "Paper" }], limited: null, own: null, ...over });
const sent = (over: Partial<NonNullable<CardFacts["invitation"]>> = {}): NonNullable<CardFacts["invitation"]> => ({ messageRecipientId: "mr-1", recipientId: "r-1", itemId: "item-1", senderName: "Alex Rivera", sentAt: "2026-12-17T17:00:00Z", line: "Your islet tolerance work is close to this.", answer: null, answeredAt: null, note: null, ...over });
const facts = (cards: CardFacts[]): InvestigatorFacts => ({ today: TODAY, person: { name: "Maya Chen" }, office: "Research Development", cards });
const person = (over: Partial<BriefPerson> = {}): BriefPerson => ({ name: "Maya Chen", hasEmail: true, archived: false, doNotContact: false, ...over });
const settings = (over: Partial<BriefSettings> = {}): BriefSettings => ({ ...NO_SETTINGS, ...over });
const approved = { approvedAt: "2026-12-18T17:00:00Z", approvedByName: "Alex Rivera" };
const decide = (over: Partial<Parameters<typeof decideBrief>[0]> = {}) => decideBrief({ teamOn: true, person: person(), settings: settings(approved), today: TODAY, items: 2, ...over });

describe("what one brief holds", () => {
  it("is three at most: what was sent and waits first, then what was found", () => {
    const cards = [card("found-a"), card("found-b"), card("sent-a", { invitation: sent() }), card("found-c"), card("found-d")];
    const picked = pickBrief(cards, new Set(), { own: false });
    expect(BRIEF_MAX).toBe(3);
    expect(picked).toHaveLength(3);
    expect(picked[0]!.opportunityId).toBe("sent-a");
  });

  it("leaves out what an earlier brief used, and an invitation already answered", () => {
    const cards = [card("a"), card("b"), card("c", { invitation: sent({ answer: "not_now" }) })];
    expect(pickBrief(cards, new Set(["a"]), { own: false }).map((c) => c.opportunityId)).toEqual(["b"]);
  });

  it("leaves out a private answer only when told it may know them", () => {
    const cards = [card("a", { own: { answer: "not_for_me", reason: null, answeredAt: "2026-12-01T00:00:00Z" } }), card("b")];
    expect(pickBrief(cards, new Set(), { own: true }).map((c) => c.opportunityId)).toEqual(["b"]);
    // The dry run a strategist sees is built without them, so it shows both.
    expect(pickBrief(cards, new Set(), { own: false }).map((c) => c.opportunityId).sort()).toEqual(["a", "b"]);
  });
});

describe("who would get one, and why", () => {
  it("sends to someone approved and due, on a team with the brief on", () => {
    expect(decide()).toEqual({ action: "send", reason: "The first one, approved by Alex Rivera on Dec 18.", content: true });
    expect(decide({ settings: settings({ ...approved, lastSentAt: "2026-11-20T16:00:00Z" }) }).reason).toBe("Due: the last one went on Nov 20.");
  });

  it("never looks further at someone marked do not contact", () => {
    expect(decide({ person: person({ doNotContact: true }) })).toEqual({ action: "skip", reason: "Marked do not contact.", content: false });
  });

  it("skips an archived person, and one with no address", () => {
    expect(decide({ person: person({ archived: true }) }).reason).toBe("Archived in the directory.");
    expect(decide({ person: person({ hasEmail: false }) })).toEqual({ action: "skip", reason: "No email address on file.", content: false });
  });

  it("honors never", () => {
    expect(decide({ settings: settings({ ...approved, cadence: "never" }) })).toEqual({ action: "skip", reason: "Maya asked not to get the brief.", content: false });
  });

  it("honors how often: four weeks, or twelve", () => {
    const last = "2026-12-07T16:00:00Z";
    expect(dueOn(settings({ lastSentAt: last }), TODAY)).toBe("2027-01-04");
    expect(decide({ settings: settings({ ...approved, lastSentAt: last }) })).toEqual({ action: "wait", reason: "Not due until Jan 4. The last one went on Dec 7, and Maya gets it every four weeks.", content: false });
    expect(dueOn(settings({ lastSentAt: last, cadence: "twelve_weeks" }), TODAY)).toBe("2027-03-01");
    // Due on the day itself.
    expect(dueOn(settings({ lastSentAt: "2026-11-23T16:00:00Z" }), TODAY)).toBeNull();
    expect(dueOn(settings(), TODAY)).toBeNull();
  });

  it("does not send an empty brief", () => {
    expect(decide({ items: 0 })).toEqual({ action: "skip", reason: "Nothing new to send: no open opportunity that an earlier brief has not covered.", content: true });
  });

  it("waits for a person to approve the first one", () => {
    expect(decide({ settings: settings() })).toEqual({ action: "approve", reason: "Waits for a person to approve Maya’s first brief.", content: true });
    // Also on a team with the brief off, so first ones can be approved ahead.
    expect(decide({ settings: settings(), teamOn: false }).action).toBe("approve");
  });

  it("holds everything while the brief is off for the team", () => {
    expect(decide({ teamOn: false })).toEqual({ action: "wait", reason: "The first one, approved by Alex Rivera on Dec 18. Held: the brief is off for this team.", content: true });
  });

  it("applies the rules in order: do not contact comes before everything", () => {
    const all = decide({ teamOn: false, person: person({ doNotContact: true, hasEmail: false, archived: true }), settings: settings({ cadence: "never" }), items: 0 });
    expect(all.reason).toBe("Marked do not contact.");
  });

  it("offers four weeks, twelve weeks and never", () => {
    expect(CADENCES).toEqual(["four_weeks", "twelve_weeks", "never"]);
  });
});

describe("the email", () => {
  const picked = [card("sent-a", { invitation: sent() }), card("found-a", { notice: notice({ id: "found-a", title: "Islet repair after autoimmune injury", funder: "Alder Research Foundation", ics: [], code: null, ceiling: 250000, due: "2027-01-19" }), limited: { cap: 1, internalDue: null } }), card("found-b", { cited: [] })];
  const email = buildBriefEmail(facts(picked), picked, { pageUrl: "https://app.example.org/i/TOKEN", cadence: "four_weeks", waitingElsewhere: 1 });

  it("says how many, to whom, and that it is three at most", () => {
    expect([email.subject, email.heading, email.sub, email.from]).toEqual(["Three opportunities worth a minute, Maya", "Three opportunities worth a minute, Maya", "Three at most, chosen from your research record.", "From Prospera at Research Development"]);
    expect(buildBriefEmail(facts(picked), picked.slice(0, 1), { pageUrl: "#", cadence: "four_weeks", waitingElsewhere: 0 }).heading).toBe("One opportunity worth a minute, Maya");
  });

  it("says who sent each one, or that no one has been told", () => {
    expect(email.items.map((i) => i.from)).toEqual(["From Alex Rivera", "Found by Prospera. No one has been told.", "Found by Prospera. No one has been told."]);
    expect(email.items.map((i) => i.note)).toEqual(["Your answer goes to Alex Rivera in Research Development, and to no one else.", "Private until you say Interested. Then Research Development sees it.", "Private until you say Interested. Then Research Development sees it."]);
  });

  it("gives the strategist's own line, or one cited record, or nothing: never an invented reason", () => {
    expect(email.items.map((i) => i.why)).toEqual(["Your islet tolerance work is close to this.", "Prospera connected this with your paper “Regulatory T cells preserve tolerance”.", null]);
  });

  it("gives what it would take from stored facts", () => {
    expect(email.items[1]!.takes).toBe("Applications are due Jan 19, 29 days from now. The award is up to $250,000. Clinical trials are not allowed. Only one application can go in from the institution, so the campus chooses who applies.");
  });

  it("makes each answer a link to the person's page, on that card, with the answer chosen", () => {
    expect(email.items[0]!.urls).toEqual({ interested: "https://app.example.org/i/TOKEN?o=sent-a&a=interested", not_now: "https://app.example.org/i/TOKEN?o=sent-a&a=not_now", not_for_me: "https://app.example.org/i/TOKEN?o=sent-a&a=not_for_me" });
    expect(answerUrl("#p", "a b", "interested")).toBe("#p?o=a%20b&a=interested");
  });

  it("says how often it comes, how to stop it, and that nothing is sent by opening", () => {
    expect(email.more).toBe("1 more is on your page.");
    expect(email.footer).toBe("You get this every four weeks. Change how often, or stop it, under My research on your page. Choosing an answer opens your page with that answer picked. Nothing is sent until you press Send there.");
  });

  it("reads on its own as plain text", () => {
    const text = briefText(email);
    expect(text).toContain("Three opportunities worth a minute, Maya");
    expect(text).toContain("Interested: https://app.example.org/i/TOKEN?o=found-a&a=interested");
    expect(text).toContain("Your page: https://app.example.org/i/TOKEN");
  });

  it("renders in the outreach email's design, escaped, with three answers for each opportunity and no script", () => {
    const risky = [card("x", { notice: notice({ id: "x", title: "T cells <script>alert(1)</script> & more" }) })];
    const html = renderBriefEmail(buildBriefEmail(facts(risky), risky, { pageUrl: "https://app.example.org/i/TOKEN", cadence: "four_weeks", waitingElsewhere: 0 }), { icon: "cid:a", wordmark: "cid:b", ocr: "cid:c" });
    expect(html).not.toContain("<script>");
    expect(html).toContain("T cells &lt;script&gt;alert(1)&lt;/script&gt; &amp; more");
    expect(html.match(/href="https:\/\/app\.example\.org\/i\/TOKEN\?o=x&amp;a=/g)).toHaveLength(3);
    expect(html).toContain("UCSF Office of Collaborative Research");
    const full = renderBriefEmail(email, { icon: "cid:a", wordmark: "cid:b", ocr: "cid:c" });
    for (const word of ["Interested", "Not now", "Not for me", "Open your page"]) expect(full).toContain(word);
    // No image or address is loaded from anywhere but the message itself and the person's page.
    expect(Array.from(full.matchAll(/(?:src|href)="([^"]+)"/g)).map((m) => m[1]!).filter((u) => !u.startsWith("cid:") && !u.startsWith("https://app.example.org/i/TOKEN"))).toEqual([]);
  });
});

describe("the dry run's list", () => {
  const row = (name: string, action: BriefRow["action"]): BriefRow => ({ investigatorId: name, name, action, reason: "", cadence: "four_weeks", approved: false, items: [] });
  it("puts who would get one first, and counts each group", () => {
    const rows = orderRows([row("D", "skip"), row("B", "approve"), row("C", "wait"), row("A", "send"), row("A2", "approve")]);
    expect(rows.map((r) => r.name)).toEqual(["A", "A2", "B", "C", "D"]);
    expect(summaryOf(rows)).toBe("1 would be sent · 2 wait for approval · 1 is held or not due · 1 would not be sent");
  });
});
