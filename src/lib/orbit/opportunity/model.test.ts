import { describe, expect, it } from "vitest";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import type { FitAccount } from "@/lib/orbit/opportunity/account";
import { FIXTURE_FORECAST } from "@/lib/orbit/fixtures/catalog";
import { accountOf, buildOpportunityPage, citedKind, EARLY_LOOK_NOTE, EARLY_WORD, leadOf, restsOn, SET_ASIDE_REASONS, type CitedRecord, type EarlyFacts, type PageFacts, type PersonFacts } from "@/lib/orbit/opportunity/model";

const id = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
const facts = (key: string, over: Partial<PageFacts> = {}, opts = { community: null as string | null, includeLeads: false }): PageFacts => ({ ...fixturePageFacts(id(key), opts)!, ...over });
const page = (key: string, over: Partial<PageFacts> = {}, opts = { community: null as string | null, includeLeads: false }) => buildOpportunityPage(facts(key, over, opts));
const rowOf = (p: ReturnType<typeof page>, key: string) => [...p.people.rows, ...p.put].find((r) => r.id === person(key).id)!;
const cited = (kind: CitedRecord["kind"]): CitedRecord => ({ title: "x", meta: null, kind, kindWord: "x", href: null });

describe("the notice's facts", () => {
  const p = page("tolerance");
  it("names the sponsor, the mechanism and the kinds from stored fields", () => {
    expect(p.eyebrow).toBe("NIH · NIDDK · R01 · Targeted");
    expect(p.title).toBe("Immune tolerance in type 1 diabetes");
  });
  it("gives the amount and the date the office works to, saying whose date it is", () => {
    expect(p.facts[0]).toBe("NIH · NIDDK · R01");
    expect(p.facts[1]).toBe("Up to $500,000");
    expect(p.facts[2]).toBe("Sponsor date Feb 16 · 57 days · 35 working");
    expect(p.facts.some((f) => /^OSR routing /.test(f))).toBe(true);
  });
  it("never calls the routing day internal", () => {
    expect(p.facts.filter((f) => /internal/i.test(f))).toEqual([]);
  });
  it("leaves out what is not on file", () => {
    const bare = page("tolerance", { summary: null, routing: null, links: { notice: null, classic: null } });
    expect(bare.lead).toBeNull();
    expect(bare.facts.some((f) => /OSR routing/.test(f))).toBe(false);
    const noAmount = buildOpportunityPage({ ...facts("tolerance"), notice: { ...facts("tolerance").notice, ceiling: null } });
    expect(noAmount.facts.some((f) => /\$/.test(f))).toBe(false);
  });
  it("states a stored rule once, for everyone", () => {
    expect(page("therapy").rule).toBe("A clinical trial is required.");
    expect(page("tolerance").rule).toBe("Clinical trials are not allowed.");
    expect(page("early").rule).toMatch(/early-stage/);
  });
  it("shows no score, percentage or probability anywhere", () => {
    for (const n of FIXTURE_NOTICES) expect(JSON.stringify(buildOpportunityPage(fixturePageFacts(n.id, { community: null, includeLeads: true })!))).not.toMatch(/\d\s?%|\bfit score|"score"|probab|confidence/i);
  });
});

describe("the opening of the summary", () => {
  it("is the notice's own words, cut at a sentence", () => {
    expect(leadOf("  One.  Two. ")).toBe("One. Two.");
    const long = `${"A sentence of a reasonable length that says something. ".repeat(12)}`;
    const lead = leadOf(long)!;
    expect(lead.length).toBeLessThanOrEqual(320);
    expect(lead.endsWith(".")).toBe(true);
    expect(leadOf(null)).toBeNull();
    expect(leadOf("   ")).toBeNull();
  });
});

describe("the people in range", () => {
  const p = page("tolerance");
  it("lists the people the assessment placed in range, best first, with Orbit's words for the tier", () => {
    expect(p.people.heading).toBe("Four people in range");
    expect(p.people.rows.map((r) => [r.name, r.tier])).toEqual([[person("maya").name, "close_fit"], [person("theo").name, "close_fit"], [person("eli").name, "worth_checking"], [person("sana").name, "worth_checking"]]);
  });
  it("gives the assessment's own reason, and the last funded year from the award record", () => {
    const maya = rowOf(p, "maya");
    expect(maya.why).toMatch(/regulatory T cells protect pancreatic islets/);
    expect(maya.lastFunded).toBe("2027");
    expect(rowOf(page("tolerance", { people: facts("tolerance").people.map((x) => ({ ...x, lastFundedYear: null })) }), "maya").lastFunded).toBe("None on record");
  });
  it("says where each match stands, in the same words as the list", () => {
    expect(rowOf(p, "maya").stateWord).toBe("Asked");
    expect(rowOf(p, "maya").stateNote).toBe("Waiting on Maya, 4 days");
    expect(rowOf(p, "theo").stateWord).toBe("New");
    expect(rowOf(page("early"), "sana").stateNote).toBe("Waiting on you, 2 days");
  });
  it("flags unsettled eligibility under the tier, and in the panel", () => {
    const eli = rowOf(p, "eli");
    expect(eli.tierNote).toBe("Eligibility not settled");
    expect(eli.evidence.against.some((a) => /^Eligibility is not settled: an independent appointment/.test(a))).toBe(true);
  });
  it("leaves possible leads out unless the person turned them on", () => {
    expect(page("spatial").people.rows.some((r) => r.tier === "possible_lead")).toBe(false);
    expect(page("spatial", {}, { community: null, includeLeads: true }).people.rows.filter((r) => r.tier === "possible_lead").length).toBe(2);
  });
  it("says a value once when it is the same for everyone", () => {
    const same = page("repair", { people: facts("repair").people.filter((x) => x.tier === "moderate") });
    expect(same.people.same).toMatch(/^Worth checking\. New\.$/);
    expect(same.people.showFit).toBe(false);
    expect(same.people.showStands).toBe(false);
    expect(p.people.same).toBeNull();
    expect(p.people.showFit).toBe(true);
  });
  it("keeps to one community when one is chosen", () => {
    const narrowed = page("tolerance", {}, { community: "immunox", includeLeads: false });
    const members = facts("tolerance", {}, { community: "immunox", includeLeads: false }).community!.members;
    expect(narrowed.people.heading).toMatch(/in ImmunoX$/);
    expect(narrowed.people.rows.length).toBeGreaterThan(0);
    expect(narrowed.people.rows.length).toBeLessThan(p.people.rows.length);
    expect(narrowed.people.rows.every((r) => members.has(r.id))).toBe(true);
    expect(narrowed.ruledOut.rows.every((r) => members.has(r.id))).toBe(true);
    expect(narrowed.people.note).toMatch(/Only people in ImmunoX/);
  });
});

describe("what the row offers next", () => {
  it("offers Shortlist on a new match, and nothing else as the main action", () => {
    expect(rowOf(page("tolerance"), "theo").next).toEqual({ kind: "shortlist" });
  });
  it("offers a nudge to someone asked, without making it the main button", () => {
    const maya = rowOf(page("tolerance"), "maya");
    expect(maya.next).toEqual({ kind: "write", mode: "nudge", label: "Nudge", primary: false });
    expect(maya.select).toBe(false);
    expect(maya.evidence.write).toEqual({ mode: "nudge", label: "Nudge Maya" });
    expect(maya.evidence.outreachHref).toBeNull();
  });
  it("makes Reply the main button for someone waiting on the office, and says when the office has replied", () => {
    const sana = rowOf(page("early"), "sana");
    expect(sana.next).toEqual({ kind: "write", mode: "reply", label: "Reply", primary: true });
    expect(sana.stateNote).toBe("Waiting on you, 2 days");
    const base = facts("early");
    const replied = buildOpportunityPage({ ...base, people: base.people.map((x) => (x.id === person("sana").id ? { ...x, thread: [...x.thread, { when: "2026-12-20T18:00:00Z", kind: "sent" as const, head: "Dec 20 · you sent", body: "Re: An R21" }] } : x)) });
    expect(rowOf(replied, "sana").stateWord).toBe("Interested");
    expect(rowOf(replied, "sana").stateNote).toBe("You replied Dec 20");
    const dated = buildOpportunityPage({ ...base, people: base.people.map((x) => (x.id === person("sana").id && x.recipient ? { ...x, recipient: { ...x.recipient, nextStepDate: "2027-01-12" }, thread: [...x.thread, { when: "2026-12-20T18:00:00Z", kind: "sent" as const, head: "Dec 20 · you sent", body: "Re: An R21" }] } : x)) });
    expect(rowOf(dated, "sana").stateNote).toBe("You replied Dec 20 · look again Jan 12");
  });
  it("lets an answer be recorded for someone who has been written to, and for nobody else", () => {
    expect(rowOf(page("tolerance"), "maya").evidence.recordAnswer).toBe(true);
    expect(rowOf(page("early"), "sana").evidence.recordAnswer).toBe(true);
    expect(rowOf(page("tolerance"), "theo").evidence.recordAnswer).toBe(false);
    const base = facts("tolerance");
    const closed = buildOpportunityPage({ ...base, people: base.people.map((x) => (x.id === person("maya").id && x.recipient ? { ...x, recipient: { ...x.recipient, pursuitStage: "closed" as const } } : x)) });
    expect([...closed.people.rows, ...closed.put].find((r) => r.id === person("maya").id)?.evidence.recordAnswer ?? false).toBe(false);
  });
  it("lets anyone nobody has written to be ticked, and nobody else", () => {
    const p = page("repair");
    expect(p.people.rows.map((r) => [r.firstName, r.select])).toEqual([["Maya", true], ["Eli", true], ["Theo", true]]);
    expect(page("tolerance").people.rows.filter((r) => r.select).map((r) => r.firstName)).not.toContain("Maya");
  });
  it("shows the day the strategist said to look again", () => {
    const base = facts("tolerance");
    const set = buildOpportunityPage({ ...base, people: base.people.map((x) => (x.id === person("maya").id && x.recipient ? { ...x, recipient: { ...x.recipient, nextStepDate: "2027-01-05" } } : x)) });
    expect(rowOf(set, "maya").stateNote).toBe("Waiting on Maya, 4 days · look again Jan 5");
  });
  it("keeps the way into the classic item for a conversation, and writes a shortlisted match from here", () => {
    const live = page("tolerance", { outreachLinks: true, itemId: "item-1" });
    expect(rowOf(live, "maya").evidence.outreachHref).toBe("/outreach?item=item-1");
    const base = facts("tolerance");
    const shortlisted = buildOpportunityPage({ ...base, outreachLinks: true, itemId: "item-1", people: base.people.map((x): PersonFacts => (x.id === person("theo").id ? { ...x, decision: { opportunityId: id("tolerance"), investigatorId: x.id, status: "confirmed", reason: null, scope: "pair", auto: false, resurfaceOn: null, verdictLabel: "moderate", decidedBy: "me", decidedAt: "2026-12-20T00:00:00Z" }, recipient: { id: "rec-9", status: "selected", removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null, contactedAt: null, repliedAt: null } } : x)) });
    const theo = rowOf(shortlisted, "theo");
    expect(theo.stateWord).toBe("Shortlisted");
    expect(theo.next).toEqual({ kind: "write", mode: "first", label: "Write", primary: true });
    expect(theo.select).toBe(true);
    expect(theo.evidence.write).toEqual({ mode: "first", label: "Write to Theo" });
    // The way back from a shortlist is named for what it does.
    expect(theo.evidence.decide).toEqual({ shortlist: false, snooze: false, setAside: false, back: "Undo shortlist" });
    expect(theo.evidence.recordOutside).toBe(true);
    expect(theo.evidence.undoOutside).toBe(false);
    expect(shortlisted.people.rows[0]!.id).toBe(person("theo").id);
  });
  it("lets a shortlist made by hand in Outreach be taken back too, with no decision behind it", () => {
    const base = facts("tolerance");
    const byHand = buildOpportunityPage({ ...base, outreachLinks: true, itemId: "item-1", people: base.people.map((x): PersonFacts => (x.id === person("theo").id ? { ...x, decision: null, recipient: { id: "rec-9", status: "selected", removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null, contactedAt: null, repliedAt: null } } : x)) });
    const theo = rowOf(byHand, "theo");
    expect(theo.stateWord).toBe("Shortlisted");
    expect(theo.evidence.decide).toEqual({ shortlist: false, snooze: false, setAside: false, back: "Undo shortlist" });
    expect(theo.evidence.undecidable).toBeNull();
    // Even where the person was never assessed against the notice: the shortlist asks nothing of the assessment.
    const unread = buildOpportunityPage({ ...base, people: base.people.map((x): PersonFacts => (x.id === person("theo").id ? { ...x, tier: null, decision: null, recipient: { id: "rec-9", status: "selected", removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null, contactedAt: null, repliedAt: null } } : x)) });
    expect(rowOf(unread, "theo").evidence.decide.back).toBe("Undo shortlist");
  });
  it("stops offering Undo shortlist once the person has been written to, or a pursuit has started", () => {
    const base = facts("tolerance");
    const withRecipient = (over: Partial<NonNullable<PersonFacts["recipient"]>>) =>
      rowOf(buildOpportunityPage({ ...base, people: base.people.map((x): PersonFacts => (x.id === person("theo").id ? { ...x, recipient: { id: "rec-9", status: "selected", removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null, contactedAt: null, repliedAt: null, ...over } } : x)) }), "theo");
    expect(withRecipient({}).evidence.decide.back).toBe("Undo shortlist");
    expect(withRecipient({ status: "contacted", contactedAt: "2026-12-18T00:00:00Z", sentCount: 1 }).evidence.decide.back).toBeNull();
    expect(withRecipient({ pursuitStage: "pursuing" }).evidence.decide.back).toBeNull();
  });
  it("records a contact made outside Prospera only for someone Prospera has not written to, and takes back only one recorded that way", () => {
    const base = facts("tolerance");
    const theoWith = (recipient: PersonFacts["recipient"], over: Partial<PersonFacts> = {}) => rowOf(buildOpportunityPage({ ...base, people: base.people.map((x): PersonFacts => (x.id === person("theo").id ? { ...x, recipient, ...over } : x)) }), "theo");
    const place = { id: "rec-9", status: "selected" as const, removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null, contactedAt: null, repliedAt: null };
    // New: it can be recorded, and shortlists on the way, as a first message does.
    expect(theoWith(null).evidence).toMatchObject({ recordOutside: true, undoOutside: false });
    expect(theoWith(null, { doNotContact: true }).evidence.recordOutside).toBe(false);
    // Recorded: Asked, said to be outside Prospera, with the way back. The count of messages from Prospera is what tells it apart.
    const outside = theoWith({ ...place, status: "contacted", contactedAt: `${FIXTURE_TODAY}T20:00:00.000Z`, sentCount: 0 });
    expect(outside.stateWord).toBe("Asked");
    expect(outside.stateNote).toBe("Waiting on Theo, since today · contacted outside Prospera");
    expect(outside.evidence).toMatchObject({ recordOutside: false, undoOutside: true, recordAnswer: true });
    expect(outside.next).toMatchObject({ kind: "write", mode: "nudge" });
    // Written to from Prospera: nothing to record, nothing to take back.
    const sent = theoWith({ ...place, status: "contacted", contactedAt: `${FIXTURE_TODAY}T20:00:00.000Z`, sentCount: 1 });
    expect(sent.stateNote).toBe("Waiting on Theo, since today");
    expect(sent.evidence).toMatchObject({ recordOutside: false, undoOutside: false });
    // An older row that carries no count is never taken for an outside contact.
    expect(theoWith({ ...place, status: "contacted", contactedAt: `${FIXTURE_TODAY}T20:00:00.000Z` }).evidence.undoOutside).toBe(false);
    // Once they answer, or a pursuit starts, the contact is part of a conversation and stays.
    expect(theoWith({ ...place, status: "replied_interested", contactedAt: `${FIXTURE_TODAY}T20:00:00.000Z`, repliedAt: `${FIXTURE_TODAY}T21:00:00.000Z`, sentCount: 0 }).evidence.undoOutside).toBe(false);
    expect(theoWith({ ...place, status: "contacted", sentCount: 0, pursuitStage: "pursuing" }).evidence.undoOutside).toBe(false);
  });
  it("says the award record could not be read, which is not the same as holding nothing", () => {
    const base = facts("tolerance");
    const unread = buildOpportunityPage({ ...base, people: base.people.map((x) => ({ ...x, lastFundedYear: null, awardsRead: false })) });
    expect(unread.people.rows[0]!.lastFunded).toBe("Could not be read");
  });
  it("offers no Shortlist for someone marked do not contact, and says why", () => {
    const base = facts("tolerance");
    const dnc = buildOpportunityPage({ ...base, people: base.people.map((x) => (x.id === person("theo").id ? { ...x, doNotContact: true } : x)) });
    const theo = rowOf(dnc, "theo");
    expect(theo.next).toBeNull();
    expect(theo.stateNote).toBe("Do not contact · on the profile");
    expect(theo.evidence.decide.shortlist).toBe(false);
    expect(theo.evidence.decide.setAside).toBe(true);
  });
});

describe("the evidence", () => {
  const maya = rowOf(page("tolerance"), "maya");
  it("gives the reason and the records it cites, by kind", () => {
    expect(maya.evidence.reason).toMatch(/central question here\.$/);
    expect(maya.evidence.cited.map((c) => c.kindWord)).toEqual(["Paper", "Paper", "Award"]);
    expect(maya.evidence.rests).toBe("Rests on two papers and an award.");
  });
  it("says so when no paper is cited", () => {
    expect(rowOf(page("therapy"), "ines").evidence.rests).toBe("Rests on a trial. No paper is cited.");
    expect(restsOn([cited("award"), cited("trial")])).toBe("Rests on an award and a trial. No paper is cited.");
    expect(restsOn([])).toBe("No record is cited for this reading.");
    expect(restsOn([cited("paper")])).toBe("Rests on a paper.");
  });
  it("tells a paper from an award from a trial by where the record came from", () => {
    expect(citedKind({ id: "pub:1", title: "t", source: "PubMed" })).toBe("paper");
    expect(citedKind({ id: "x", title: "t", source: "NIH RePORTER" })).toBe("award");
    expect(citedKind({ id: "x", title: "t", source: "ClinicalTrials.gov" })).toBe("trial");
    expect(citedKind({ id: "x", title: "t" })).toBe("record");
  });
  it("only links a record to an https address", () => {
    const base = facts("tolerance");
    const linked = buildOpportunityPage({ ...base, people: base.people.map((x, i) => (i === 0 ? { ...x, cited: [{ id: "a", title: "A", source: "PubMed", href: "https://pubmed.ncbi.nlm.nih.gov/1/" }, { id: "b", title: "B", source: "PubMed", href: "javascript:alert(1)" }] } : x)) });
    expect(linked.people.rows[0]!.evidence.cited.map((c) => c.href)).toEqual(["https://pubmed.ncbi.nlm.nih.gov/1/", null]);
  });
  it("lists the gap, and the days short of the usual run-up", () => {
    expect(maya.evidence.against[0]).toBe("Clinical trials are excluded, so the proposal has to stay on mechanisms.");
    const close = page("cohort");
    expect(close.short).toBe(true);
    expect(rowOf(close, "omar").evidence.against.some((a) => /working days? short of the \d+ an application like this usually takes\.$/.test(a))).toBe(true);
    expect(maya.evidence.against.some((a) => /short of/.test(a))).toBe(false);
  });
  it("carries the conversation so far", () => {
    expect(rowOf(page("early"), "sana").evidence.conversation.map((c) => c.head)).toEqual(["Dec 15 · you sent", "Dec 19 · Sana replied interested"]);
    expect(rowOf(page("tolerance"), "theo").evidence.conversation).toEqual([]);
  });
  it("offers decisions on a new match, and none once a conversation has started", () => {
    expect(rowOf(page("tolerance"), "theo").evidence.decide).toEqual({ shortlist: true, snooze: true, setAside: true, back: null });
    expect(maya.evidence.decide).toEqual({ shortlist: false, snooze: false, setAside: false, back: null });
    expect(maya.evidence.undecidable).toMatch(/conversation with Maya has started/);
  });
  it("offers none where decisions cannot be recorded", () => {
    const off = rowOf(page("tolerance", { canDecide: false }), "theo");
    expect(off.next).toBeNull();
    expect(off.evidence.undecidable).toBe("Decisions cannot be recorded here yet.");
  });
});

describe("set aside, snoozed and ruled out", () => {
  const p = page("memory");
  it("folds a snoozed match and a set-aside one away, each with what was decided", () => {
    expect(p.put.map((r) => [r.firstName, r.stateWord, r.stateNote]).sort()).toEqual([["Sana", "Set aside", "Reason: already aware"], ["Theo", "Snoozed", "Comes back Feb 10"]]);
    for (const r of p.put) expect(r.evidence.decide.back).toBe("Back to New");
    expect(p.people.rows.some((r) => p.put.some((x) => x.id === r.id))).toBe(false);
  });
  it("brings a snoozed match back on its day", () => {
    const later = buildOpportunityPage({ ...facts("memory"), today: "2027-02-10" });
    expect(later.put.map((r) => r.firstName)).toEqual(["Sana"]);
    expect(later.people.rows.some((r) => r.firstName === "Theo")).toBe(true);
  });
  it("keeps Ruled out for a stored Poor grade, with the assessment's reason", () => {
    const t = page("tolerance");
    expect(t.ruledOut.rows.length).toBeGreaterThan(0);
    for (const r of t.ruledOut.rows) expect(r.reason).toBe("The research approach differs from what the notice asks for.");
    expect(t.ruledOut.more).toBe(false);
  });
  it("puts a match a teammate flagged under ruled out, naming the flag", () => {
    const base = facts("tolerance");
    const flagged = buildOpportunityPage({ ...base, people: base.people.map((x) => (x.id === person("theo").id ? { ...x, flag: { reason: "wrong_person", by: "A teammate" } } : x)) });
    expect(flagged.people.rows.some((r) => r.id === person("theo").id)).toBe(false);
    expect(flagged.ruledOut.rows[0]).toEqual({ id: person("theo").id, name: person("theo").name, reason: "A teammate flagged this match (A teammate): wrong person.", considered: "Single-cell experiments that track beta cell survival during autoimmune attack." });
  });
  it("offers only reasons about the pair or the person", () => {
    expect(SET_ASIDE_REASONS.map((r) => r.id)).toEqual(["wrong_area", "not_eligible", "wrong_person", "already_aware", "already_funded", "do_not_contact"]);
    expect(SET_ASIDE_REASONS.find((r) => r.id === "do_not_contact")!.hint).toMatch(/every notice/);
  });
});

describe("a pair with no assessment", () => {
  const p = page("rural");
  const omar = p.people.rows.find((r) => r.id === person("omar").id);
  it("says so, shows no tier and offers no decision", () => {
    expect(p.people.heading).toBe("Not assessed yet");
    expect(omar).toBeDefined();
    expect(omar!.tier).toBe("not_assessed");
    expect(omar!.why).toBe("Not assessed against this notice.");
    expect(omar!.evidence.reason).toMatch(/has not read this notice against Omar’s record/);
    expect(omar!.evidence.rests).toMatch(/there is no assessment/);
    expect(omar!.evidence.decide).toEqual({ shortlist: false, snooze: false, setAside: false, back: null });
    expect(omar!.stateWord).toBe("Asked");
  });
  it("does not read 'nobody assessed' as 'nobody fits'", () => {
    expect(p.people.note).toMatch(/not the same as nobody fitting/);
    expect(p.ruledOut.rows).toEqual([]);
  });
  it("treats a reading of an incomplete notice as not assessed", () => {
    const base = facts("tolerance");
    const partial = buildOpportunityPage({ ...base, people: base.people.map((x, i) => (i === 0 ? { ...x, cannotAssess: true, recipient: null, decision: null } : x)) });
    const first = partial.people.rows.find((r) => r.id === base.people[0]!.id)!;
    expect(first.tier).toBe("not_assessed");
    expect(first.why).toBe("The notice text on file is incomplete.");
    expect(first.next).toBeNull();
  });
});

describe("when there are no assessments to read", () => {
  it("says matching is not set up under the legacy engine", () => {
    const p = page("tolerance", { matching: "not_set_up", people: [], ruledOut: [], canDecide: false });
    expect(p.people.heading).toBe("Matching is not set up");
    expect(p.people.rows).toEqual([]);
  });
  it("says a closed notice is not assessed, and that results could not be read", () => {
    expect(page("tolerance", { matching: "closed", people: [], ruledOut: [] }).people.note).toMatch(/closed notices are not read/);
    expect(page("tolerance", { matching: "unavailable", people: [], ruledOut: [] }).people.heading).toBe("The assessments could not be read");
  });
  it("keeps the sponsor's word and Prospera's reading apart for a notice that is listed as open and is not actionable", () => {
    const base = facts("tolerance");
    const verify = buildOpportunityPage({ ...base, matching: "closed", people: [], ruledOut: [], notice: { ...base.notice, bucket: "closed", due: null, source: "open", standing: "verify", reason: "Every application date listed has passed" } });
    expect(verify.people.heading).toBe("Not assessed");
    expect(verify.people.note).toBe("The sponsor lists this notice as open, and its dates need checking: Every application date listed has passed. It is read against people once the dates are settled.");
    expect(JSON.stringify(verify)).toContain("Listed as open by the sponsor · dates need checking: Every application date listed has passed");
    const noDate = buildOpportunityPage({ ...base, matching: "closed", people: [], ruledOut: [], notice: { ...base.notice, bucket: "closed", due: null, source: "open", standing: "not_actionable", reason: "The notice has expired" } });
    expect(noDate.people.note).toMatch(/^The sponsor lists this notice as open, and nothing can be sent in now: The notice has expired\./);
    const archived = buildOpportunityPage({ ...base, matching: "closed", people: [], ruledOut: [], notice: { ...base.notice, bucket: "closed", due: null, dueNote: "Closed Sep 3", source: "archived", standing: "not_actionable", reason: "Archived on Simpler.Grants.gov" } });
    expect(archived.people.note).toMatch(/closed notices are not read/);
    expect(JSON.stringify(archived)).toContain("Closed Sep 3 · Archived on Simpler.Grants.gov");
  });
  it("says nobody is in range when everyone was ruled out or put away", () => {
    const base = facts("tolerance");
    expect(buildOpportunityPage({ ...base, people: [] }).people.note).toBe("Everyone who was read against this notice was ruled out.");
    expect(buildOpportunityPage({ ...base, people: [], ruledOut: [] }).people.note).toBe("Nobody has been placed in range for this notice.");
  });
});

describe("someone who found it themselves", () => {
  it("appears above the table, with their own note", () => {
    expect(page("memory").askedThemselves).toEqual([{ id: person("ines").id, line: `${person("ines").name} found this and asked about it, Dec 18.`, note: "Could the trial cohort count toward this?" }]);
    expect(page("tolerance").askedThemselves).toEqual([]);
  });
});

describe("the notice's kind", () => {
  it("names a limited notice from the published record, and works to the internal deadline", () => {
    const p = page("repair");
    expect(p.eyebrow).toMatch(/One per institution/);
    expect(p.campus.block?.step).toBe("known");
    expect(p.facts).toContain("Internal deadline Dec 29 · 8 days · 4 working");
    expect(p.facts).toContain("Letter of intent Jan 19");
  });
  it("uses the overlay's own cap in the label", () => {
    expect(page("repair", { overlay: { internalDue: null, cap: 2, listUrl: null } }).eyebrow).toMatch(/Two per institution/);
    expect(page("repair", { overlay: { internalDue: null, cap: null, listUrl: null } }).eyebrow).toMatch(/Limited submission/);
  });
  it("does not name a limit read from the notice's words as a kind, and offers to ask", () => {
    const p = page("spatial");
    expect(p.eyebrow).not.toMatch(/institution|Limited/);
    expect(p.campus.block?.basis).toBe("notice");
    expect(p.campus.block?.quote?.sentence).toBe("Each institution may submit one concept note.");
    expect(p.campus.ask?.to).toBe("limitedsubmissions@ucsf.edu");
  });
  it("shows no campus block where neither a record nor the notice's words say it is limited", () => {
    const p = page("tolerance");
    expect(p.campus.block).toBeNull();
    expect(p.campus.ask).toBeNull();
  });
  it("gives a letter-first notice and a standing announcement a sentence each", () => {
    expect(page("spatial", { finding: null }).kindNotes[0]).toBe("The first step is small: a letter of intent by Mar 30. A full proposal comes later.");
    expect(page("tolerance", { standing: true }).kindNotes[0]).toMatch(/standard dates\. Feb 16 is the next one\.$/);
    expect(page("tolerance", { standing: true }).eyebrow).toMatch(/Standing announcement/);
    expect(page("tolerance", { teamAward: true }).eyebrow).toMatch(/Team award/);
  });
});

describe("today", () => {
  it("is the fixtures' day", () => {
    expect(facts("tolerance").today).toBe(FIXTURE_TODAY);
  });
});

describe("the assessment as a four-part account", () => {
  const maya = { name: "Maya Chen", firstName: "Maya" };
  const base: FitAccount = { full: false, reason: "The record matches.", capability: "Single-cell work on islets", requirement: "Mechanistic studies of tolerance", noticeQuote: "explain how tolerance protects islets", bridge: "The methods are the ones the notice names", gap: "No human tissue on record", records: [{ id: "pub:1", title: "A paper. PMID 123", source: "PubMed", href: "https://pubmed.ncbi.nlm.nih.gov/123/" }], findings: [], uncertainty: null, boundary: null, eligibilityReason: null, wouldChange: null, nextStep: null, counterargument: null, conclusion: null };
  const none = { eligibility: null, extra: [] };

  it("heads each part with the person and the tier, in words", () => {
    expect(accountOf(base, maya, "close_fit", "Islet tolerance", none)!.headings).toEqual({ verdict: "Maya Chen is a close fit for Islet tolerance.", fits: "Why Maya is a close fit", caveats: "What to check first", stronger: "What would make it stronger" });
    expect(accountOf(base, maya, "worth_checking", "Islet tolerance", none)!.headings).toMatchObject({ verdict: "Maya Chen is worth checking for Islet tolerance.", fits: "Why Maya is worth checking", caveats: "Why it is not a close fit" });
    expect(accountOf(base, maya, "possible_lead", "Islet tolerance", none)!.headings).toMatchObject({ fits: "Why Maya is a possible lead", caveats: "Why it is only a possible lead" });
    expect(accountOf(base, maya, "ruled_out", "Islet tolerance", none)!.headings).toMatchObject({ verdict: "Maya Chen was ruled out for Islet tolerance.", fits: "Why Maya was considered", caveats: "Why it was ruled out", stronger: "What would change this" });
    // Someone not assessed has no account to lay out.
    expect(accountOf(base, maya, "not_assessed", "Islet tolerance", none)).toBeNull();
  });
  it("makes one point of a first pass: what the notice asks, what the record shows, and the records", () => {
    const a = accountOf(base, maya, "close_fit", "Islet tolerance", none)!;
    expect(a.fits).toEqual([{ asks: "Mechanistic studies of tolerance. “explain how tolerance protects islets”", shows: "Single-cell work on islets. The methods are the ones the notice names.", cited: [{ title: "A paper. PMID 123", meta: null, kind: "paper", kindWord: "Paper", href: "https://pubmed.ncbi.nlm.nih.gov/123/" }] }]);
    expect(a.caveats).toEqual(["No human tissue on record."]);
    expect(a.stronger).toEqual([]);
  });
  it("makes a point of each finding in a fuller answer, and says what would change the grade", () => {
    const full: FitAccount = { ...base, full: true, findings: [{ finding: "Profiles islets cell by cell", noticeQuote: "single-cell assays", records: base.records }, { finding: "Holds an award on the question", noticeQuote: "", records: [] }], uncertainty: "Mouse models only", boundary: "Not for a trial", wouldChange: "Human samples", nextStep: "Ask about a clinical partner" };
    const a = accountOf(full, maya, "worth_checking", "Islet tolerance", { eligibility: { text: "Verification needed", settled: false }, extra: ["3 working days short of the 30 an application like this usually takes", "No human tissue on record"] })!;
    expect(a.fits.map((f) => [f.asks, f.shows, f.cited.length])).toEqual([
      ["“single-cell assays”", "Profiles islets cell by cell.", 1],
      [null, "Holds an award on the question.", 0],
    ]);
    // The assessment's own caveats first, then eligibility, then what speaks against it from outside. Nothing is said twice.
    expect(a.caveats).toEqual(["No human tissue on record.", "Mouse models only.", "Not for a trial.", "Eligibility is not settled: Verification needed.", "3 working days short of the 30 an application like this usually takes."]);
    expect(a.stronger).toEqual(["Human samples.", "Ask about a clinical partner."]);
  });
});

describe("about this opportunity, on the page", () => {
  it("says whether the notice is open, and carries its stored facts", () => {
    const page = buildOpportunityPage(facts("tolerance"));
    expect(page.about.status).toEqual({ word: "Open", tone: "open", note: null });
    expect(page.about.groups.map((g) => g.heading)).toEqual(["Funder", "Award", "Who can apply", "Key dates"]);
    expect(page.about.groups[2]!.items[0]).toEqual({ label: "Eligible applicants", value: "Public and private institutions of higher education, nonprofits, hospitals" });
  });
  it("says how people come to be on the ruled-out list", () => {
    expect(buildOpportunityPage(facts("tolerance")).ruledOut.note).toContain("among the closest in the directory to its subject");
  });
});

describe("early looks at a forecast", () => {
  const forecast = (over: Partial<PageFacts> = {}) => buildOpportunityPage({ ...fixturePageFacts(FIXTURE_FORECAST.id, { community: null, includeLeads: false })!, ...over });
  const looks: EarlyFacts = { looks: [{ id: person("maya").id, name: "Maya Chen", role: null, grade: "Moderate", why: "A reason for Maya." }, { id: person("sana").id, name: "Sana Ellis", role: "Pathology", grade: "Strong", why: "A reason for Sana." }], looked: 14, on: "2026-12-18T09:00:00Z", revised: false };

  it("lists who to watch, the likelier first, in words no assessment uses", () => {
    const p = forecast({ early: looks });
    expect(p.people.heading).toBe("People to watch when this opens");
    expect(p.people.note).toBe(`${EARLY_LOOK_NOTE} Made Dec 18. Each person is assessed in full once the notice opens.`);
    expect(p.early!.rows).toEqual([
      { id: person("sana").id, name: "Sana Ellis", role: "Pathology", word: "Likely close fit", strong: true, why: "A reason for Sana." },
      { id: person("maya").id, name: "Maya Chen", role: null, word: "May be worth checking", strong: false, why: "A reason for Maya." },
    ]);
    expect(Object.values(EARLY_WORD).some((w) => ["Close fit", "Worth checking", "Possible lead"].includes(w))).toBe(false);
    // The top of the page says the same thing, and never that the notice is worth pursuing.
    expect(p.brief.call!.headline).toBe("An early look flags two people to watch.");
    expect(p.people.panel).toBe("Two people are flagged by an early look at the sponsor’s short summary, listed below. Nobody has been assessed in full yet.");
    // An early look puts nobody in range and opens no decision.
    expect(p.people.rows).toEqual([]);
    expect(p.canDecide).toBe(false);
  });
  it("says so when the sponsor has revised the summary since", () => {
    expect(forecast({ early: { ...looks, revised: true } }).people.note).toContain("The sponsor has revised the summary since, and nobody has been looked at again.");
  });
  it("says nobody was flagged, and how many were looked at, which is not the same as not assessed", () => {
    const p = forecast({ early: { ...looks, looks: [] } });
    expect(p.people.heading).toBe("Nobody flagged to watch yet");
    expect(p.people.note).toContain("flagged nobody, of the 14 people whose records are closest to its subject");
    expect(p.brief.call!.headline).toBe("An early look flags nobody to watch.");
    expect(p.people.panel).toBeNull();
    expect(p.early).toBeNull();
  });
  it("keeps to the chosen community", () => {
    const f = fixturePageFacts(FIXTURE_FORECAST.id, { community: "diabetes-center", includeLeads: false })!;
    const p = buildOpportunityPage({ ...f, early: looks });
    expect(p.early!.rows.map((r) => r.name)).toEqual(["Maya Chen"]);
    const none = buildOpportunityPage({ ...f, early: { ...looks, looks: looks.looks.filter((l) => l.name !== "Maya Chen") } });
    expect(none.people.heading).toBe(`Nobody flagged to watch yet in ${f.community!.label}`);
  });
  it("stands on a notice that has opened until it is assessed, and says it came from the forecast", () => {
    const f = fixturePageFacts(FIXTURE_FORECAST.id, { community: null, includeLeads: false })!;
    const p = buildOpportunityPage({ ...f, notice: { ...f.notice, bucket: "open" }, early: looks });
    expect(p.people.heading).toBe("People flagged while this was a forecast");
    expect(p.people.note).toContain("This notice has opened and has not been assessed in full yet, so these stand until it is.");
  });
  it("gives way to an assessment, and is never shown on a closed notice", () => {
    expect(page("tolerance", { early: looks }).early).toBeNull();
    expect(page("tolerance", { early: looks }).people.heading).not.toMatch(/watch|forecast/);
    expect(forecast({ early: looks, matching: "closed" }).early).toBeNull();
    expect(forecast({ early: looks, matching: "unavailable" }).early).toBeNull();
  });
  it("is not shown for a parent announcement, which recommends nobody by design", () => {
    const f = fixturePageFacts(FIXTURE_FORECAST.id, { community: null, includeLeads: false })!;
    const p = buildOpportunityPage({ ...f, notice: { ...f.notice, title: "NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)" }, early: looks });
    expect(p.early).toBeNull();
    expect(p.people.heading).not.toBe("People to watch when this opens");
  });
  it("leaves a forecast with nothing on file as it was", () => {
    const p = forecast({ early: null });
    expect(p.people.heading).toBe("Not assessed yet");
    expect(p.early).toBeNull();
    expect(p.brief.call!.headline).toBe("Nobody has been read against this yet.");
  });
  it("shows two invented early looks on the story's forecast", () => {
    expect(forecast().early!.rows.map((r) => [r.name, r.word])).toEqual([["Sana Ellis", "Likely close fit"], ["Maya Chen", "May be worth checking"]]);
  });
});
