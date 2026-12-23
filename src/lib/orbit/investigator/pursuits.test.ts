/** Pursuits, built from what the person's own page holds. Every person, notice and line here is invented. */
import { describe, expect, it } from "vitest";
import type { CardFacts, InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { buildPursuits } from "@/lib/orbit/investigator/pursuits";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";

const TODAY = "2026-12-21";
const notice = (id: string, title: string): CatalogNotice => ({ id, title, funder: "NIH", ics: ["NIAID"], number: null, code: "R21", mechanism: null, bucket: "open", due: "2027-02-09", dueNote: null, ceiling: 275000, loi: null, early: false, trial: "unknown" });
const card = (id: string, title: string, over: Partial<CardFacts>): CardFacts => ({ opportunityId: id, notice: notice(id, title), noticeUrl: null, invitation: null, cited: [], limited: null, own: null, ...over });
const sent = (over: Partial<NonNullable<CardFacts["invitation"]>> = {}): NonNullable<CardFacts["invitation"]> => ({ messageRecipientId: "mr", recipientId: "r", itemId: "i", senderName: "Alex Rivera", sentAt: "2026-12-15T17:00:00Z", line: "I think this R21 fits your tissue work.", answer: "interested", answeredAt: "2026-12-19T09:00:00Z", note: "Yes. I would like to talk it through.", ...over });
const facts = (cards: CardFacts[]): InvestigatorFacts => ({ today: TODAY, person: { name: "Sana Ellis" }, office: "Research Development", cards });

describe("what they said yes to", () => {
  it("shows the message they were sent and their own answer, with the days", () => {
    const p = buildPursuits(facts([card("a", "New investigators in autoimmunity", { invitation: sent() })])).yes[0]!;
    expect(p.thread).toEqual([
      { who: "Alex Rivera", on: "Dec 15", text: "I think this R21 fits your tissue work.", mine: false },
      { who: "You", on: "Dec 19", text: "Yes. I would like to talk it through.", mine: true },
    ]);
    expect(p.meta).toBe("Application due Feb 9 · 50 days · Alex Rivera is helping");
    expect(p.next).toBe("Alex has your answer. Nothing is committed, and no next step is recorded yet.");
    expect(p.write).toBe("To write to Alex, reply to the message Alex sent you.");
  });

  it("says where it stands from the stage Outreach records, and invents no step", () => {
    const at = (stage: CardFacts["stage"]) => buildPursuits(facts([card("a", "T", { invitation: sent(), stage })])).yes[0]!.next;
    expect(at("pursuing")).toBe("Research Development has this marked as being developed with you.");
    expect(at("submitted")).toBe("This is recorded as submitted.");
    expect(at("parked")).toBe("Research Development has set this aside for now.");
  });

  it("includes what they said yes to with nobody writing: found for them, or found by searching", () => {
    const p = buildPursuits(
      facts([
        card("found", "Found for them", { own: { answer: "interested", reason: null, answeredAt: "2026-12-18T10:00:00Z" } }),
        card("asked", "Found by searching", { asked: { recipientId: "r2", itemId: "i2", on: "2026-12-20T10:00:00Z", answer: "interested", note: null } }),
      ]),
    );
    expect(p.yes.map((x) => [x.id, x.next, x.thread[0]!.text])).toEqual([
      ["asked", "Research Development was told. Nobody has written to you about it yet.", "Interested. I found this by searching."],
      ["found", "Research Development was told. Nobody has written to you about it yet.", "Interested."],
    ]);
  });
});

describe("later", () => {
  it("lists “Not now”, says who was told, and shows a private reason to them alone", () => {
    const p = buildPursuits(
      facts([
        card("a", "Sent, not now", { invitation: sent({ answer: "not_now", note: null }) }),
        card("b", "Found, not now", { own: { answer: "not_now", reason: "After my renewal", answeredAt: "2026-12-10T10:00:00Z" } }),
        card("c", "Not for me", { own: { answer: "not_for_me", reason: null, answeredAt: "2026-12-10T10:00:00Z" } }),
        card("d", "Unanswered", {}),
      ]),
    );
    expect(p.yes).toEqual([]);
    expect(p.later.map((l) => [l.id, l.said, l.reason])).toEqual([
      ["a", "You said Not now on Dec 19. Alex was told.", null],
      ["b", "You said Not now on Dec 10. No one was told.", "After my renewal"],
    ]);
  });

  it("says so when there is nothing yet", () => {
    expect(buildPursuits(facts([card("d", "Unanswered", {})])).empty).toMatch(/^Nothing yet\./);
  });
});
