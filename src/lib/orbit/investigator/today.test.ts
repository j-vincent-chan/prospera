/**
 * The investigator's Today, built from facts. Every person, notice and line
 * here is invented.
 */
import { describe, expect, it } from "vitest";
import { fixtureInvestigatorFacts } from "@/lib/orbit/fixtures/investigator";
import { workingDaysBetween } from "@/lib/orbit/dates";
import { meLead } from "@/lib/orbit/investigator/me-words";
import { buildInvestigatorPage, type CardFacts, type InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { investigatorV2On } from "@/lib/orbit/investigator/redesign-on";
import { buildMeToday } from "@/lib/orbit/investigator/today";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { slackLine } from "@/lib/orbit/runup";

const TODAY = "2026-12-21";
const card = (id: string, over: Partial<CardFacts> = {}, notice: Partial<CatalogNotice> = {}): CardFacts => ({
  opportunityId: id,
  notice: { id, title: `Notice ${id}`, funder: "NIH", ics: ["NIDDK"], number: "RFA-XX-27-001", code: "R01", mechanism: null, bucket: "open", due: "2027-02-16", dueNote: null, ceiling: 500000, loi: null, early: false, trial: "not_allowed", ...notice } as CatalogNotice,
  noticeUrl: null,
  invitation: null,
  cited: [{ title: `Paper for ${id}`, meta: null, kindWord: "Paper" }],
  limited: null,
  own: null,
  ...over,
});
const sent = (at: string, over: Partial<NonNullable<CardFacts["invitation"]>> = {}): Pick<CardFacts, "invitation"> => ({ invitation: { messageRecipientId: "mr-SECRET", recipientId: "r-SECRET", itemId: "item-SECRET", senderName: "Alex Rivera", sentAt: at, line: "Close to your work.", answer: null, answeredAt: null, note: null, ...over } });
const facts = (cards: CardFacts[]): InvestigatorFacts => ({ today: TODAY, person: { name: "Maya Chen" }, office: "Research Development", cards });
const today = (cards: CardFacts[]) => buildMeToday(facts(cards), "ucsf");
const ids = (rows: Array<{ id: string }>) => rows.map((r) => r.id);

describe("which cards it holds", () => {
  it("holds every card of the page once, with the same words", () => {
    for (const f of [fixtureInvestigatorFacts(), fixtureInvestigatorFacts({ answered: "interested" }), fixtureInvestigatorFacts({ learned: true })]) {
      const page = buildInvestigatorPage(f);
      const t = buildMeToday(f, "ucsf");
      const rows = [...t.rows.waiting, ...t.rows.found, ...t.rows.answered];
      expect(ids(rows).sort()).toEqual(page.cards.map((c) => c.id).sort());
      for (const r of rows) expect(r.card).toEqual(page.cards.find((c) => c.id === r.id));
    }
  });

  it("keeps to the most cards a page holds, so every row can be answered", () => {
    const t = today(Array.from({ length: 30 }, (_, i) => card(`n${String(i).padStart(2, "0")}`)));
    expect(t.rows.found).toHaveLength(20);
  });

  it("sorts them by who has to act", () => {
    const t = today([card("a", sent("2026-12-17T17:00:00Z")), card("b"), card("c", { own: { answer: "not_now", reason: null, answeredAt: "2026-12-20T10:00:00Z" } })]);
    expect([ids(t.rows.waiting), ids(t.rows.found), ids(t.rows.answered)]).toEqual([["a"], ["b"], ["c"]]);
  });
});

describe("the order of what waits", () => {
  it("puts a close date first, then whoever has waited longest", () => {
    const t = today([
      card("newer", sent("2026-12-19T17:00:00Z")),
      card("older", sent("2026-12-10T17:00:00Z")),
      card("campus", { ...sent("2026-12-20T17:00:00Z"), limited: { cap: 1, internalDue: "2026-12-29" } }),
    ]);
    expect(ids(t.rows.waiting)).toEqual(["campus", "older", "newer"]);
    expect(t.rows.waiting.map((r) => r.why)).toEqual(["Near the top because the campus deadline is close.", "Here because Alex is waiting for your answer.", "Here because Alex is waiting for your answer."]);
    expect(t.rows.waiting[1]!.figure).toEqual({ value: "11", label: "days waiting", warn: false });
    expect(t.rows.waiting[0]!.facts).toContain("Campus deadline Dec 29");
  });

  it("names the office where the message has no sender's name", () => {
    expect(today([card("a", sent("2026-12-17T17:00:00Z", { senderName: null }))]).rows.waiting[0]!.why).toBe("Here because Research Development is waiting for your answer.");
  });
});

describe("dates", () => {
  it("counts working days and the usual run-up as the strategists' screens do", () => {
    const left = workingDaysBetween(TODAY, "2027-02-16", "ucsf");
    const r = today([card("a")]).rows.found[0]!;
    expect(r.figure).toEqual({ value: String(left), label: "working days left", warn: false });
    expect(r.facts).toEqual(["NIH · NIDDK · R01", "Up to $500,000", "Due Feb 16", slackLine(left, "large")]);
  });

  it("marks one that is short of the usual run-up, and has no figure without a date", () => {
    const t = today([card("short", {}, { due: "2027-01-20" }), card("none", {}, { due: null, dueNote: "Standard NIH due dates" })]);
    expect(t.rows.found.map((r) => [r.id, r.figure?.warn ?? null])).toEqual([["short", true], ["none", null]]);
    expect(t.rows.found[1]!.facts).toContain("Standard NIH due dates");
  });

  it("says rolling where applications are taken at any time, and counts nothing", () => {
    const r = today([card("a", {}, { due: null, dueNote: "Rolling submissions, no deadline", rolling: true })]).rows.found[0]!;
    expect(r.figure).toEqual({ value: "Rolling", label: "no deadline", warn: false });
    expect(r.facts).toEqual(["NIH · NIDDK · R01", "Up to $500,000", "Rolling submissions, no deadline"]);
    expect(r.card.takes).toContain("Applications are accepted at any time. There is no deadline.");
  });

  it("ignores a campus deadline that has passed", () => {
    expect(today([card("a", { limited: { cap: 1, internalDue: "2026-12-01" } })]).rows.found[0]!.figure!.label).toBe("working days left");
  });
});

describe("in motion", () => {
  it("is what they said yes to and the office still has open", () => {
    const yes = (id: string, stage: CardFacts["stage"]) => card(id, { ...sent("2026-12-10T17:00:00Z", { answer: "interested", answeredAt: "2026-12-12T17:00:00Z" }), stage });
    const t = today([yes("new", null), yes("pursuing", "pursuing"), yes("submitted", "submitted"), yes("parked", "parked"), yes("closed", "closed"), yes("outcome", "outcome")]);
    expect(ids(t.motion).sort()).toEqual(["new", "pursuing", "submitted"]);
    // All six can still be read and changed.
    expect(t.rows.answered).toHaveLength(6);
  });
});

describe("what reaches the browser", () => {
  it("holds no row id of the office's records", () => {
    const text = JSON.stringify(today([card("a", sent("2026-12-17T17:00:00Z"))]));
    expect(text).not.toContain("SECRET");
  });
});

describe("the sentences", () => {
  it("says who waits and what was found", () => {
    expect(meLead({ waiting: 0, back: 0, found: 0, answered: 3 }, "Research Development")).toBe("No one is waiting for an answer from you.");
    expect(meLead({ waiting: 1, back: 0, found: 2, answered: 0 }, "Research Development")).toBe("Someone is waiting for your answer. Prospera found 2 opportunities close to your work. Research Development is told only if you say you are interested.");
    expect(meLead({ waiting: 2, back: 0, found: 0, answered: 0 }, "x")).toBe("Two opportunities sent to you wait for an answer.");
    expect(today([]).empty).toContain("Nothing is waiting for you.");
    expect(today([]).dateLine).toBe("Monday, December 21 · Maya Chen");
  });
});

describe("the setting", () => {
  it("is off on a live site unless it is named, and on in fixtures unless it is 0", () => {
    expect([undefined, "", "0", "1", "true", "me", "all"].map((v) => investigatorV2On({ ORBIT_INVESTIGATOR_V2: v }, false))).toEqual([false, false, false, false, false, true, true]);
    expect([undefined, "0", "me"].map((v) => investigatorV2On({ ORBIT_INVESTIGATOR_V2: v }, true))).toEqual([true, false, true]);
  });
});

describe("a letter of intent", () => {
  it("is counted as a letter and called one, as the strategists' pages and the chart have it", () => {
    const [row] = today([card("l", {}, { due: "2027-01-19", loi: "2027-01-19" })]).rows.found;
    expect(row!.facts).toContain("Letter of intent Jan 19");
    expect(row!.facts).toContain(slackLine(workingDaysBetween(TODAY, "2027-01-19", "ucsf"), "letter"));
    expect(row!.figure!.warn).toBe(false);
  });
});
