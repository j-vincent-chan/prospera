/**
 * The investigator's own page, built from facts. Every person, notice and
 * line here is invented.
 */
import { describe, expect, it } from "vitest";
import { fixtureInvestigatorFacts, FIXTURE_LINK_TOKEN } from "@/lib/orbit/fixtures/investigator";
import { FIXTURE_PEOPLE, FIXTURE_TEAM, FIXTURE_VIEWER } from "@/lib/orbit/fixtures/data";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import { ANSWER_WORD, buildInvestigatorPage, cardFor, fromResponse, isAnswer, MAX_CARDS, MAX_CITED, orderCards, takesOf, toResponse, type CardFacts, type InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { TOKEN_SHAPE } from "@/lib/orbit/links/token";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";

const TODAY = "2026-12-21";
const notice = (over: Partial<CatalogNotice> = {}): CatalogNotice => ({ id: "n-1", title: "Immune tolerance in type 1 diabetes", funder: "NIH", ics: ["NIDDK"], number: "RFA-XX-27-001", code: "R01", mechanism: null, bucket: "open", due: "2027-02-16", dueNote: null, ceiling: 500000, loi: "2027-01-19", early: false, trial: "not_allowed", ...over }) as CatalogNotice;
const card = (over: Partial<CardFacts> = {}): CardFacts => ({ opportunityId: "n-1", notice: notice(), noticeUrl: "https://example.org/notice", invitation: null, cited: [{ title: "Regulatory T cells preserve tolerance in pancreatic islets", meta: "Last author · 2026", kindWord: "Paper" }], limited: null, own: null, ...over });
const invitation = (over: Partial<NonNullable<CardFacts["invitation"]>> = {}): NonNullable<CardFacts["invitation"]> => ({ messageRecipientId: "mr-1", recipientId: "r-1", itemId: "item-1", senderName: "Alex Rivera", sentAt: "2026-12-17T17:00:00Z", line: "Your islet tolerance work is close to this.", answer: null, answeredAt: null, note: null, ...over });
const facts = (cards: CardFacts[]): InvestigatorFacts => ({ today: TODAY, person: { name: "Maya Chen" }, office: "Research Development", cards });
const only = (c: CardFacts) => buildInvestigatorPage(facts([c])).cards[0]!;

describe("the three answers", () => {
  it("are Interested, Not now and Not for me, and map onto the stored answer to a message", () => {
    expect(ANSWER_WORD).toEqual({ interested: "Interested", not_now: "Not now", not_for_me: "Not for me" });
    expect(toResponse).toEqual({ interested: "interested", not_now: "pass", not_for_me: "not_for_me" });
    expect(["interested", "pass", "not_for_me", null, "something"].map(fromResponse)).toEqual(["interested", "not_now", "not_for_me", null, null]);
    expect([isAnswer("not_now"), isAnswer("pass"), isAnswer(null)]).toEqual([true, false, false]);
  });
});

describe("who sent it, or that nobody did", () => {
  it("names the sender and the day on an invitation", () => {
    const c = only(card({ invitation: invitation() }));
    expect([c.invited, c.from]).toEqual([true, "Alex Rivera sent you this on Dec 17"]);
  });

  it("says nobody has been told on something Prospera found", () => {
    const c = only(card());
    expect([c.invited, c.from]).toEqual([false, "Prospera found this. No one has been told."]);
  });

  it("falls back to the office when the sender's name is not on the message", () => {
    expect(only(card({ invitation: invitation({ senderName: null }) })).from).toBe("Research Development sent you this on Dec 17");
  });
});

describe("why them", () => {
  it("shows the strategist's own line on an invitation, and no cited list beside it", () => {
    const w = only(card({ invitation: invitation() })).why;
    expect(w).toEqual({ label: "Why you, in Alex’s words", line: "Your islet tolerance work is close to this.", lead: null, cited: [], none: null });
  });

  it("shows the cited record titles under “Prospera connected this with” otherwise", () => {
    const w = only(card()).why;
    expect([w.line, w.lead, w.cited.map((c) => c.title)]).toEqual([null, "Prospera connected this with", ["Regulatory T cells preserve tolerance in pancreatic islets"]]);
    // An invitation with no line of its own falls back to the same.
    expect(only(card({ invitation: invitation({ line: " " }) })).why.lead).toBe("Prospera connected this with");
  });

  it("says nothing is cited when nothing is, and shows a few records at most", () => {
    expect(only(card({ cited: [] })).why.none).toBe("No record of yours is cited for this one.");
    const many = Array.from({ length: 9 }, (_, i) => ({ title: `Paper ${i}`, meta: null, kindWord: "Paper" }));
    expect(only(card({ cited: many })).why.cited).toHaveLength(MAX_CITED);
  });
});

describe("what it would take", () => {
  it("is the stored facts: letter, date, amount, trial rule", () => {
    expect(takesOf(card(), TODAY)).toEqual(["A letter of intent is due Jan 19.", "Applications are due Feb 16, 57 days from now.", "The award is up to $500,000.", "Clinical trials are not allowed."]);
  });

  it("leaves out what is not on file", () => {
    expect(takesOf(card({ notice: notice({ loi: null, ceiling: null, trial: "unknown", due: null, dueNote: "Standard NIH due dates" }) }), TODAY)).toEqual(["Standard NIH due dates."]);
    // A letter date on the due date itself is not a first step either.
    expect(takesOf(card({ notice: notice({ loi: "2027-02-16" }) }), TODAY)[0]).toBe("Applications are due Feb 16, 57 days from now.");
    // A letter date that has passed is not a first step.
    expect(takesOf(card({ notice: notice({ loi: "2026-12-01" }) }), TODAY)[0]).toBe("Applications are due Feb 16, 57 days from now.");
  });

  it("says when the institution can send only so many, with the campus deadline when it is ahead", () => {
    expect(takesOf(card({ limited: { cap: 1, internalDue: "2026-12-29" } }), TODAY).at(-1)).toBe("Only one application can go in from the institution, so the campus chooses who applies. The campus deadline is Dec 29.");
    expect(takesOf(card({ limited: { cap: 2, internalDue: "2026-12-01" } }), TODAY).at(-1)).toBe("Only 2 applications can go in from the institution, so the campus chooses who applies.");
    expect(takesOf(card({ limited: { cap: null, internalDue: null } }), TODAY).at(-1)).toBe("The institution can send a limited number of applications, so the campus chooses who applies.");
  });

  it("says a forecast has no due date yet", () => {
    expect(takesOf(card({ notice: notice({ bucket: "forecasted", due: null, loi: null, ceiling: null, trial: "unknown", opens: "2027-03-15" }) }), TODAY)).toEqual(["The sponsor expects to open this on Mar 15. No due date is published yet."]);
  });
});

describe("what happens next", () => {
  it("on an invitation, every answer goes to the sender and their team", () => {
    const c = only(card({ invitation: invitation() }));
    // Someone asked, so there is no choice of whether they are told.
    expect(c.tell).toBeNull();
    expect(c.goesTo).toBe("Your answer goes to Alex Rivera and their team at Research Development, and to no one else.");
    expect(c.reasonLabel).toBe("A reason, if you like. Alex will see it.");
  });

  it("on anything else, one switch says whether the office is told, and it starts on", () => {
    const c = only(card());
    expect(c.tell).toEqual({ label: "Tell Research Development", on: true });
    expect(c.goesTo).toBeNull();
    // Once answered it stands where they left it, and where they answered before it could be chosen, by the rule of that day.
    const on = (own: { answer: "interested" | "not_now"; told?: boolean }) => only(card({ own: { reason: null, answeredAt: "2026-12-10T10:00:00Z", ...own } })).tell!.on;
    expect([on({ answer: "not_now" }), on({ answer: "interested" }), on({ answer: "not_now", told: true }), on({ answer: "interested", told: false })]).toEqual([false, true, true, false]);
    expect(c.reasonLabel).toBe("A reason, if you like. Only you will see it.");
  });
});

describe("an answer already given", () => {
  it("says what was answered, when, and who was told", () => {
    expect(only(card({ invitation: invitation({ answer: "not_for_me", answeredAt: "2026-12-19T10:00:00Z", note: "Outside my work" }) })).answer).toEqual({ value: "not_for_me", word: "Not for me", said: "You answered Not for me on Dec 19. Alex was told.", reason: "Outside my work", outside: false });
    expect(only(card({ own: { answer: "not_now", reason: "Too close to my renewal", answeredAt: "2026-12-10T10:00:00Z" } })).answer).toEqual({ value: "not_now", word: "Not now", said: "You answered Not now on Dec 10. No one was told.", reason: "Too close to my renewal", outside: false });
    expect(only(card({ own: { answer: "not_now", reason: null, answeredAt: "2026-12-10T10:00:00Z", told: true } })).answer?.said).toBe("You answered Not now on Dec 10. Research Development was told.");
    expect(only(card({ own: { answer: "interested", reason: null, answeredAt: "2026-12-10T10:00:00Z", told: false } })).answer?.said).toBe("You answered Interested on Dec 10. No one was told.");
    expect(only(card({ own: { answer: "interested", reason: null, answeredAt: "2026-12-10T10:00:00Z" } })).answer?.said).toBe("You answered Interested on Dec 10. Research Development was told.");
  });

  it("shows their earlier private answer when they are invited later, and says the sender has not seen it", () => {
    const c = only(card({ invitation: invitation(), own: { answer: "not_now", reason: "Too close to my renewal", answeredAt: "2026-12-03T10:00:00Z" } }));
    expect(c.answer).toBeNull();
    expect(c.earlier).toBe("Before this was sent, you answered Not now on Dec 3. That stayed with you. Alex has not seen it.");
    // An earlier Interested was shared then, and the page says so.
    expect(only(card({ invitation: invitation(), own: { answer: "interested", reason: null, answeredAt: "2026-12-03T10:00:00Z" } })).earlier).toBe("Before this was sent, you answered Interested on Dec 3. Research Development was told then.");
    // Once they answer the invitation, that answer is the one shown.
    expect(only(card({ invitation: invitation({ answer: "interested", answeredAt: "2026-12-20T10:00:00Z" }), own: { answer: "not_now", reason: null, answeredAt: "2026-12-03T10:00:00Z" } })).earlier).toBeNull();
  });
});

describe("the page", () => {
  it("puts what was sent and waits first, then what Prospera found, then what is answered", () => {
    const sentWaiting = card({ opportunityId: "a", invitation: invitation() });
    const found = card({ opportunityId: "b" });
    const foundLater = card({ opportunityId: "c", notice: notice({ due: "2027-06-01" }) });
    const sentAnswered = card({ opportunityId: "d", invitation: invitation({ answer: "interested" }) });
    const foundAnswered = card({ opportunityId: "e", own: { answer: "not_for_me", reason: null, answeredAt: "2026-12-01T00:00:00Z" } });
    expect(orderCards([foundAnswered, sentAnswered, foundLater, found, sentWaiting]).map((c) => c.opportunityId)).toEqual(["a", "b", "c", "d", "e"]);
    const page = buildInvestigatorPage(facts([foundAnswered, sentAnswered, foundLater, found, sentWaiting]));
    expect([page.cards.length, page.empty]).toEqual([5, null]);
  });

  it("says so when nothing is waiting", () => {
    const page = buildInvestigatorPage(facts([]));
    expect([page.cards, page.empty]).toEqual([[], "Nothing is waiting for you. When Research Development sends you an opportunity, or Prospera finds one close to your work, it shows here."]);
  });

  it("takes an answer only for a card that is on the page", () => {
    const f = facts(Array.from({ length: MAX_CARDS + 3 }, (_, i) => card({ opportunityId: `n-${String(i).padStart(2, "0")}`, notice: notice({ due: `2027-03-${String(i + 1).padStart(2, "0")}` }) })));
    expect(buildInvestigatorPage(f).cards).toHaveLength(MAX_CARDS);
    expect(cardFor(f, "n-00")?.opportunityId).toBe("n-00");
    expect(cardFor(f, `n-${MAX_CARDS + 1}`)).toBeNull();
    expect(cardFor(f, "somebody-elses-notice")).toBeNull();
  });

  it("carries nothing to the browser about how an answer is stored", () => {
    const built = JSON.stringify(buildInvestigatorPage(facts([card({ invitation: invitation() })])));
    for (const hidden of ["mr-1", "r-1", "item-1", "messageRecipientId", "recipientId"]) expect(built).not.toContain(hidden);
  });
});

describe("the invented page", () => {
  it("is Maya Chen's, with something sent and something found, and names nobody else in the directory", () => {
    const page = buildInvestigatorPage(fixtureInvestigatorFacts());
    expect([page.name, page.office]).toEqual(["Maya Chen", FIXTURE_TEAM.name]);
    expect(page.cards.some((c) => c.invited)).toBe(true);
    expect(page.cards.some((c) => !c.invited)).toBe(true);
    expect(page.cards.find((c) => c.invited)!.from).toContain(FIXTURE_VIEWER.name);
    const text = JSON.stringify(page);
    for (const other of FIXTURE_PEOPLE.filter((p) => p.key !== "maya")) expect(text).not.toContain(other.name);
  });

  it("holds none of the assessment's own wording", () => {
    const text = JSON.stringify(buildInvestigatorPage(fixtureInvestigatorFacts()));
    const maya = FIXTURE_PEOPLE.find((p) => p.key === "maya")!;
    for (const c of fixtureInvestigatorFacts().cards) {
      const me = fixturePageFacts(c.opportunityId, { community: null, includeLeads: false })!.people.find((p) => p.id === maya.id)!;
      for (const internal of [me.why, me.gap, ...me.gaps, me.eligibility?.text]) if (internal) expect(text).not.toContain(internal);
    }
    for (const word of ["Strong", "Moderate", "Exploratory", "Poor", "Close fit", "Possible lead", "tier", "score"]) expect(text).not.toContain(word);
  });

  it("opens with one token that has a token's shape, and can show an answered card", () => {
    expect(FIXTURE_LINK_TOKEN).toMatch(TOKEN_SHAPE);
    const answered = buildInvestigatorPage(fixtureInvestigatorFacts({ answered: "not_now" }));
    expect(answered.cards.filter((c) => c.answer).map((c) => c.answer!.word)).toEqual(["Not now"]);
  });
});
