/**
 * `matchState` against every row of the live map's table ("Where a match
 * stands"), then its precedence and the two borrowed rules (a snooze that has
 * ended, possible leads off by default).
 */
import { describe, expect, it } from "vitest";
import { liveRecipient, matchState, ORBIT_STATES, orbitState, STATE_WORD, storedTier, type DecisionRecord, type MatchRecords, type OrbitState, type RecipientRecord } from "@/lib/orbit/state";

const TODAY = "2026-12-21";
const opts = { today: TODAY, includeLeads: false };

const recipient = (over: Partial<RecipientRecord> = {}): RecipientRecord => ({ status: "selected", removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null, ...over });
const decision = (over: Partial<DecisionRecord> = {}): DecisionRecord => ({ status: "confirmed", reason: null, resurfaceOn: null, ...over });
const records = (over: Partial<MatchRecords> = {}): MatchRecords => ({ tier: "strong", decision: null, recipient: null, ...over });

describe("every row of the live map's table", () => {
  const rows: Array<[state: OrbitState, word: string, live: MatchRecords]> = [
    ["new", "New", records({ tier: "strong" })],
    ["new", "New", records({ tier: "moderate" })],
    ["shortlisted", "Shortlisted", records({ decision: decision({ status: "confirmed" }), recipient: recipient({ status: "selected" }) })],
    ["snoozed", "Snoozed", records({ decision: decision({ status: "watch", resurfaceOn: "2027-01-18" }) })],
    ["set_aside", "Set aside", records({ decision: decision({ status: "rejected", reason: "wrong_area" }) })],
    ["asked", "Asked", records({ decision: decision(), recipient: recipient({ status: "contacted" }) })],
    ["question", "Question", records({ decision: decision(), recipient: recipient({ status: "replied_maybe" }) })],
    ["interested", "Interested", records({ decision: decision(), recipient: recipient({ status: "replied_interested" }) })],
    ["not_now", "Not now", records({ decision: decision(), recipient: recipient({ status: "replied_not_now" }) })],
    ["not_for_me", "Not for me", records({ decision: decision(), recipient: recipient({ status: "declined" }) })],
    ["address_failed", "Address failed", records({ decision: decision(), recipient: recipient({ status: "bounced" }) })],
    ["developing", "Developing", records({ recipient: recipient({ status: "replied_interested", pursuitStage: "pursuing" }) })],
    ["submitted", "Submitted", records({ recipient: recipient({ status: "replied_interested", pursuitStage: "submitted" }) })],
    ["outcome", "Outcome", records({ recipient: recipient({ status: "replied_interested", pursuitStage: "outcome", pursuitOutcome: "funded" }) })],
    ["parked", "Parked", records({ recipient: recipient({ status: "replied_interested", pursuitStage: "parked", pursuitNote: "Next cycle" }) })],
    ["closed", "Closed", records({ recipient: recipient({ status: "replied_not_now", pursuitStage: "closed", pursuitNote: "Lab is at capacity" }) })],
  ];

  it.each(rows)("%s (%s)", (state, word, live) => {
    expect(orbitState(live, opts)).toBe(state);
    expect(STATE_WORD[state]).toBe(word);
  });

  it("covers every state Orbit has a word for", () => {
    expect(new Set(rows.map(([state]) => state))).toEqual(new Set(ORBIT_STATES));
    expect(Object.keys(STATE_WORD).sort()).toEqual([...ORBIT_STATES].sort());
  });
});

describe("what a state carries", () => {
  it("names the record that placed it", () => {
    expect(matchState(records(), opts)?.source).toBe("result");
    expect(matchState(records({ decision: decision({ status: "rejected", reason: "not_eligible" }) }), opts)?.source).toBe("decision");
    expect(matchState(records({ recipient: recipient({ status: "contacted" }) }), opts)?.source).toBe("recipient");
    expect(matchState(records({ recipient: recipient({ pursuitStage: "pursuing" }) }), opts)?.source).toBe("pursuit");
  });

  it("gives Set aside its reason and Snoozed its day", () => {
    expect(matchState(records({ decision: decision({ status: "rejected", reason: "not_eligible" }) }), opts)).toMatchObject({ state: "set_aside", reason: "not_eligible", resurfaceOn: null });
    expect(matchState(records({ decision: decision({ status: "watch", resurfaceOn: "2027-01-18" }) }), opts)).toMatchObject({ state: "snoozed", resurfaceOn: "2027-01-18", reason: null });
  });

  it("gives Outcome what was recorded, and Parked and Closed their note", () => {
    expect(matchState(records({ recipient: recipient({ pursuitStage: "outcome", pursuitOutcome: "not_funded", pursuitNote: " Scored outside the payline " }) }), opts)).toMatchObject({ state: "outcome", outcome: "not_funded", note: "Scored outside the payline" });
    expect(matchState(records({ recipient: recipient({ pursuitStage: "outcome" }) }), opts)).toMatchObject({ state: "outcome", outcome: null, note: null });
    expect(matchState(records({ recipient: recipient({ pursuitStage: "parked", pursuitNote: "Next cycle" }) }), opts)).toMatchObject({ state: "parked", note: "Next cycle", outcome: null });
    // An outcome left on a row that is no longer in the outcome stage is not shown as one.
    expect(matchState(records({ recipient: recipient({ pursuitStage: "closed", pursuitOutcome: "funded" }) }), opts)).toMatchObject({ state: "closed", outcome: null });
  });
});

describe("precedence: pursuit stage, then recipient status, then decision, then result", () => {
  it("puts the pursuit stage over the reply that led to it", () => {
    expect(orbitState(records({ decision: decision(), recipient: recipient({ status: "replied_interested", pursuitStage: "pursuing" }) }), opts)).toBe("developing");
    expect(orbitState(records({ recipient: recipient({ status: "replied_interested", pursuitStage: null }) }), opts)).toBe("interested");
  });

  it("puts the recipient over the decision", () => {
    expect(orbitState(records({ decision: decision({ status: "watch", resurfaceOn: "2027-03-01" }), recipient: recipient({ status: "contacted" }) }), opts)).toBe("asked");
    expect(orbitState(records({ decision: decision({ status: "rejected", reason: "already_aware" }), recipient: recipient({ status: "replied_maybe" }) }), opts)).toBe("question");
  });

  it("puts the decision over the result", () => {
    expect(orbitState(records({ tier: "strong", decision: decision({ status: "rejected", reason: "wrong_person" }) }), opts)).toBe("set_aside");
    expect(orbitState(records({ tier: "poor", decision: decision({ status: "confirmed" }) }), opts)).toBe("shortlisted");
  });

  it("counts someone added by hand as shortlisted, with no decision and no assessment", () => {
    expect(orbitState(records({ tier: null, decision: null, recipient: recipient({ status: "selected" }) }), opts)).toBe("shortlisted");
  });
});

describe("a removed recipient does not count", () => {
  const removed = recipient({ status: "contacted", removedAt: "2026-12-18T17:00:00.000Z" });

  it("falls back to the decision, then to the result", () => {
    expect(liveRecipient(removed)).toBeNull();
    expect(orbitState(records({ decision: decision({ status: "rejected", reason: "wrong_area" }), recipient: removed }), opts)).toBe("set_aside");
    expect(orbitState(records({ tier: "moderate", recipient: removed }), opts)).toBe("new");
  });

  it("ignores its pursuit stage too", () => {
    expect(orbitState(records({ tier: null, recipient: recipient({ pursuitStage: "pursuing", removedAt: "2026-12-18T17:00:00.000Z" }) }), opts)).toBeNull();
  });
});

describe("a snooze ends on its day", () => {
  const snoozed = (resurfaceOn: string | null) => records({ tier: "strong", decision: decision({ status: "watch", resurfaceOn }) });

  it("is snoozed before the day", () => {
    expect(orbitState(snoozed("2026-12-22"), opts)).toBe("snoozed");
  });
  it("is new again on the day and after it", () => {
    expect(orbitState(snoozed(TODAY), opts)).toBe("new");
    expect(orbitState(snoozed("2026-12-01"), opts)).toBe("new");
  });
  it("does not end by itself when it has no day", () => {
    expect(orbitState(snoozed(null), opts)).toBe("snoozed");
  });
  it("leaves nothing behind when it ends on a possible lead and leads are off", () => {
    expect(orbitState(records({ tier: "exploratory", decision: decision({ status: "watch", resurfaceOn: "2026-12-01" }) }), opts)).toBeNull();
  });
});

describe("what has no state", () => {
  it("a possible lead, unless the person turned leads on", () => {
    expect(orbitState(records({ tier: "exploratory" }), opts)).toBeNull();
    expect(orbitState(records({ tier: "exploratory" }), { ...opts, includeLeads: true })).toBe("new");
  });

  it("a possible lead someone decided on shows either way", () => {
    expect(orbitState(records({ tier: "exploratory", decision: decision({ status: "confirmed" }) }), opts)).toBe("shortlisted");
  });

  it("a Poor result, and a pair that was never assessed", () => {
    expect(orbitState(records({ tier: "poor" }), opts)).toBeNull();
    expect(orbitState(records({ tier: "poor" }), { ...opts, includeLeads: true })).toBeNull();
    expect(orbitState(records({ tier: null }), opts)).toBeNull();
  });
});

describe("storedTier", () => {
  it("reads a result row's tier whatever its case", () => {
    expect(storedTier("strong")).toBe("strong");
    expect(storedTier("Moderate")).toBe("moderate");
    expect(storedTier(" EXPLORATORY ")).toBe("exploratory");
    expect(storedTier("poor")).toBe("poor");
  });
  it("is null for no assessment or a word outside the list", () => {
    for (const v of [null, undefined, "", "cannot_assess", "ruled_out", 3]) expect(storedTier(v), String(v)).toBeNull();
  });
});
