/**
 * Pursuits in the redesigned view: what stays after a notice closes, where
 * each stands, and what never reaches the investigator. Read against an
 * invented database; everyone and everything here is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CLOSED, ELI, FOUND, INTERNAL, MAYA, seed, SENT, TEAM, UNRELATED } from "@/lib/orbit/investigator/__support__/world";
import { loadInvestigatorFacts } from "@/lib/orbit/investigator/load";
import { buildMePursuits, placeOf } from "@/lib/orbit/investigator/me-pursuits";
import { buildInvestigatorPage, type CardFacts } from "@/lib/orbit/investigator/model";
import { buildPursuits } from "@/lib/orbit/investigator/pursuits";
import { memoryDb } from "@/lib/outreach/__support__/memory-db";

vi.mock("@/lib/fit/flag", () => ({ loadTeamFitEngine: async () => "fit-v3" }));
vi.mock("@/lib/fit/investigator-fits", async () => {
  const { surface } = await import("@/lib/orbit/investigator/__support__/world");
  return { loadInvestigatorFitSurface: async () => surface() };
});
vi.mock("@/lib/review/queries", () => ({ loadTeamDecisions: async () => ({ available: true, byKey: new Map() }) }));
vi.mock("@/lib/orbit/today-load", () => ({ loadOverlays: async () => new Map() }));

const TODAY = "2026-12-21";
type Row = Record<string, unknown>;
let tables: ReturnType<typeof seed>;
beforeEach(() => {
  tables = seed();
});

/** This office wrote to Maya about the notice, and she answered (or did not). */
function wrote(opportunityId: string, over: { response?: string | null; place?: Row; note?: string } = {}) {
  tables.outreach_recipients!.push({ id: `place-${opportunityId}`, item_id: `item-${opportunityId}`, investigator_id: MAYA, status: "replied_interested", removed_at: null, personal_line: "This is close to your work.", reply_note: null, pursuit_stage: null, pursuit_changed_at: null, outreach_items: { team_id: TEAM, opportunity_id: opportunityId }, ...over.place });
  tables.outreach_message_recipients!.push({ id: `mr-${opportunityId}`, recipient_id: `place-${opportunityId}`, investigator_id: MAYA, status: "sent", sent_at: "2026-10-01T17:00:00Z", response: over.response === undefined ? "interested" : over.response, response_note: over.note ?? null, responded_at: over.response === null ? null : "2026-10-03T17:00:00Z", outreach_messages: { item_id: `item-${opportunityId}`, team_id: TEAM, sender_name: "Alex Rivera" } });
}
const own = (opportunityId: string, answer: string, reason: string | null = null, who = MAYA) => tables.investigator_private_answers!.push({ investigator_id: who, opportunity_id: opportunityId, answer, reason, answered_at: "2026-11-02T10:00:00Z" });
const load = async (opts?: { kept?: boolean }) => (await loadInvestigatorFacts(memoryDb(tables) as never, { investigatorId: MAYA, teamId: TEAM }, TODAY, opts))!;
const page = async () => buildMePursuits(await load({ kept: true }), "ucsf");

describe("a notice that has closed", () => {
  it("keeps a submitted application, with its stage", async () => {
    wrote(CLOSED, { place: { pursuit_stage: "submitted", pursuit_changed_at: "2026-11-30T17:00:00Z" } });
    // The older page loses it. That is the gap.
    expect(buildPursuits(await load()).yes).toEqual([]);
    const p = (await page()).pursuits;
    expect(p.map((x) => x.id)).toEqual([CLOSED]);
    expect(p[0]).toMatchObject({ stage: { word: "Submitted" }, stands: "This is recorded as submitted.", when: "Recorded Nov 30", hasPage: false });
    expect(p[0]!.steps!.map((s) => s.state)).toEqual(["done", "done", "now", "ahead"]);
    expect(p[0]!.thread.map((t) => [t.who, t.on])).toEqual([["Alex Rivera", "Oct 1"], ["You", "Oct 3"]]);
  });

  it("says so where nothing was submitted, and counts no days to it", async () => {
    wrote(CLOSED, { place: { pursuit_stage: "pursuing", pursuit_changed_at: "2026-10-10T17:00:00Z" } });
    const [p] = (await page()).pursuits;
    expect(p!.notes).toContain("Applications have closed, and nothing is recorded as submitted.");
    expect(JSON.stringify(p)).not.toContain("working day");
  });

  it("keeps what they put off, in its own list", async () => {
    wrote(CLOSED, { response: "pass" });
    own(FOUND, "not_now", "After my renewal");
    const p = await page();
    expect(p.pursuits).toEqual([]);
    // What can still be picked up comes first.
    expect(p.later.map((l) => [l.id, l.hasPage, l.reason])).toEqual([[FOUND, true, "After my renewal"], [CLOSED, false, null]]);
    expect(p.later.map((l) => l.said)).toEqual(["You said Not now on Nov 2. No one was told.", "You said Not now on Oct 3. Alex was told."]);
  });

  it("is gone when they said it was not for them, or never answered", async () => {
    wrote(CLOSED, { response: "not_for_me" });
    wrote(UNRELATED, { response: null, place: { status: "contacted" } });
    const p = await page();
    expect([p.pursuits, p.later]).toEqual([[], []]);
  });

  it("is gone when the office took them off it", async () => {
    wrote(CLOSED, { place: { pursuit_stage: "submitted", removed_at: "2026-12-01T00:00:00Z" } });
    expect((await page()).pursuits).toEqual([]);
  });
});

describe("the person's other pages", () => {
  it("hold the same cards whether or not the closed ones are read, and the closed ones are never a card", async () => {
    wrote(CLOSED, { place: { pursuit_stage: "submitted" } });
    own(FOUND, "not_now");
    const [without, withKept] = [await load(), await load({ kept: true })];
    expect(without).not.toHaveProperty("kept");
    expect(withKept.cards.map((c) => ({ ...c, stageOn: undefined }))).toEqual(without.cards);
    expect(withKept.kept!.map((c) => c.opportunityId)).toEqual([CLOSED]);
    expect(buildInvestigatorPage(withKept)).toEqual(buildInvestigatorPage(without));
  });

  it("everything the older Pursuits shows is here too", async () => {
    wrote(UNRELATED, { note: "Yes, let us talk." });
    own(FOUND, "interested");
    const older = buildPursuits(await load());
    const now = await page();
    expect(older.yes.length).toBe(2);
    expect(now.pursuits.map((p) => p.id).sort()).toEqual(older.yes.map((p) => p.id).sort());
    for (const p of now.pursuits) expect([p.stands, p.thread, p.write]).toEqual((({ next, thread, write }) => [next, thread, write])(older.yes.find((y) => y.id === p.id)!));
  });
});

describe("where the record and their answer differ", () => {
  const card = (over: Partial<CardFacts>) => ({ invitation: null, asked: null, own: null, stage: null, stageOn: null, ...over }) as CardFacts;
  const inv = (answer: string | null, answeredAt: string | null) => ({ answer, answeredAt }) as CardFacts["invitation"];

  it("a yes given by email shows once the office has recorded a stage, and says whose record it is", async () => {
    wrote(SENT, { response: null, place: { pursuit_stage: "pursuing", pursuit_changed_at: "2026-12-10T17:00:00Z" } });
    tables.outreach_recipients = tables.outreach_recipients!.filter((r) => r.id !== "place-maya-sent");
    const [p] = (await page()).pursuits;
    expect(p!.id).toBe(SENT);
    expect(p!.notes.join(" ")).toContain("Your yes was not given on these pages.");
    expect(p!.thread.some((t) => t.mine)).toBe(false);
  });

  it("the later word stands, and what was sent in stays", () => {
    expect(placeOf(card({ invitation: inv("not_now", "2026-12-15T00:00:00Z"), stage: "pursuing", stageOn: "2026-12-01T00:00:00Z" }))).toBe("later");
    expect(placeOf(card({ invitation: inv("not_now", "2026-12-01T00:00:00Z"), stage: "pursuing", stageOn: "2026-12-15T00:00:00Z" }))).toBe("yes");
    expect(placeOf(card({ invitation: inv("not_now", "2026-12-15T00:00:00Z"), stage: "submitted", stageOn: "2026-12-01T00:00:00Z" }))).toBe("yes");
    expect(placeOf(card({ invitation: inv("not_for_me", "2026-12-15T00:00:00Z"), stage: "parked" }))).toBeNull();
    // Nobody wrote to them and they said nothing: the office's own record is not theirs to find here.
    expect(placeOf(card({ stage: "pursuing", stageOn: "2026-12-01T00:00:00Z" }))).toBeNull();
  });

  it("draws no line where how far it got is not known: set aside, closed, or an outcome, which can be that nothing was sent in", async () => {
    for (const [stage, word] of [["parked", "Set aside"], ["closed", "Closed for this round"], ["outcome", "Outcome"]]) {
      tables = seed();
      wrote(CLOSED, { place: { pursuit_stage: stage, pursuit_changed_at: "2026-11-01T00:00:00Z" } });
      const [p] = (await page()).pursuits;
      expect([p!.steps, p!.stage.word]).toEqual([null, word]);
    }
  });
});

describe("the order and the dates", () => {
  it("what is still to be sent in comes first, then what was sent, then what was set aside", async () => {
    wrote(CLOSED, { place: { pursuit_stage: "submitted" } });
    wrote(UNRELATED);
    wrote(FOUND, { place: { pursuit_stage: "closed" } });
    expect((await page()).pursuits.map((p) => p.id)).toEqual([UNRELATED, CLOSED, FOUND]);
  });

  it("counts working days with the usual run-up, as the strategists' screens do", async () => {
    wrote(UNRELATED);
    const facts = await load({ kept: true });
    // The invented notices carry no published date, so one is set here.
    for (const c of facts.cards) c.notice = { ...c.notice, due: "2027-02-16", dueNote: null };
    const [p] = buildMePursuits(facts, "ucsf").pursuits;
    expect(p!.dates).toEqual([{ label: "Application due", value: "Feb 16", note: "35 working days left, usually takes 30", warn: false }]);
    expect(p!.when).toBe("Due Feb 16 · 35 working days");
  });
});

describe("what never reaches the investigator", () => {
  it("the office's next step, its note, which outcome it recorded, the assessment, and anyone else", async () => {
    wrote(CLOSED, { place: { pursuit_stage: "outcome", pursuit_outcome: "not_funded", pursuit_note: "OFFICE-NOTE", next_step: "OFFICE-NEXT-STEP", next_step_date: "2026-12-24" } });
    own(FOUND, "not_now", "ELI-PRIVATE-REASON", ELI);
    const text = JSON.stringify([await load({ kept: true }), await page()]);
    for (const never of ["not_funded", "OFFICE-NOTE", "OFFICE-NEXT-STEP", "ELI-PRIVATE-REASON", "Eli Navarro", ...Object.values(INTERNAL)]) expect(text).not.toContain(never);
    expect(JSON.stringify(await page())).not.toMatch(/messageRecipientId|recipientId|mr-0|place-0/);
  });
});
