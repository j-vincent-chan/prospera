import { describe, expect, it } from "vitest";
import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureCorrections, fixtureRecordFacts } from "@/lib/orbit/fixtures/record";
import { buildRecordPage } from "@/lib/orbit/record/model";
import { showsAtOnce } from "@/lib/orbit/record/rules";

const page = (over: Parameters<typeof fixtureRecordFacts>[0] = {}, more: Partial<ReturnType<typeof fixtureRecordFacts>> = {}) => buildRecordPage({ ...fixtureRecordFacts(over), ...more });
const text = (p: unknown) => JSON.stringify(p);

describe("Your record, before anything is changed", () => {
  const p = page();

  it("lists the person's papers, grants and studies, and nothing is marked", () => {
    expect(p.papers.rows).toHaveLength(86);
    expect(p.grants.rows.map((r) => r.title)).toEqual(["Regulatory T cells and beta cell survival", "A center for single-cell immune profiling"]);
    expect(p.trials.rows.map((r) => r.key)).toEqual(["NCT00000001"]);
    expect([...p.papers.rows, ...p.grants.rows, ...p.trials.rows].every((r) => r.mark == null && !r.notMine)).toBe(true);
    expect(p.changes).toEqual([]);
    expect(p.none).toBeNull();
    expect(p.cannotKeep).toBeNull();
  });

  it("says each fact in the second person", () => {
    const own = p.grants.rows[0]!;
    expect(own.meta).toBe("R01XX923001. Counted as your own research");
    expect(own.facts).toEqual(["You lead it", "Ends August 31, 2027"]);
    expect(p.grants.rows[1]!.meta).toBe("P30XX922101. Counted as a shared program");
    expect(p.grants.rows[1]!.facts[0]).toBe("You lead one part of it");
    expect(p.papers.rows.find((r) => r.key === "fixture-maya-0-00")!.facts).toEqual(["First author", "T cell regulation"]);
    // Newest first.
    expect(p.papers.rows[0]!.meta).toMatch(/2026$/);
    expect(p.trials.rows[0]!.facts[1]).toBe("Recruiting");
  });

  it("never speaks of the person in the third person, and never guesses a pronoun", () => {
    const words = text({ ...p, papers: { ...p.papers, rows: [] } });
    expect(words).not.toMatch(/\b(she|her|hers|he|him|his|their|theirs|them)\b/i);
    expect(text(page({ changes: true }).changes)).not.toMatch(/\b(she|her|hers|he|him|his|their|theirs)\b/i);
  });

  it("says who sees a change, and promises no time", () => {
    expect(p.who).toBe("Who sees a change you make: Fixtures team, the office that sent you this link, and the Atlas team, who keep the shared record Prospera reads from. Nobody else.");
    expect(text(p.steps)).toMatch(/There is no set time for this/);
    expect(text(p.steps)).not.toMatch(/within|days|hours|week/i);
  });

  it("offers each kind of record the things that can be wrong with it, in the spec's order", () => {
    expect(p.forms.paper.map((f) => f.word)).toEqual(["It is not mine", "My part", "The theme", "Something else"]);
    expect(p.forms.grant.map((f) => f.word)).toEqual(["The end date", "My part", "How it is counted", "It is not mine", "Something else"]);
    expect(p.forms.trial.map((f) => f.word)).toEqual(["Where it stands", "My part", "It is not mine", "Something else"]);
    expect(p.forms.paper.find((f) => f.field === "theme")!.choices.map((c) => c.word)).toEqual(["T cell regulation", "Type 1 diabetes", "Islet biology", "Tissue immunity"]);
    expect(p.forms.grant.find((f) => f.field === "end_date")).toMatchObject({ input: "date", affects: expect.stringMatching(/funding dates move/) });
    for (const kind of ["paper", "grant", "trial"] as const) for (const f of p.forms[kind]) expect(f.affects.length).toBeGreaterThan(20);
  });

  it("shows what the source says for each field, in words", () => {
    expect(p.grants.rows[0]!.source).toEqual({ end_date: "August 31, 2027", part: "Lead investigator", counted_as: "Your own research" });
    expect(p.forms.grant.map((f) => f.source)).toEqual(["NIH says", "NIH says", "By the award’s type", "NIH says", "NIH says"]);
    expect(p.forms.paper[1]!.source).toBe("Atlas says");
    expect(p.forms.trial[0]!.source).toBe("ClinicalTrials.gov says");
  });

  it("does not say a change goes to Atlas while sending is off", () => {
    expect(p.saveWord).toBe("Save");
    expect(text(p.steps)).toMatch(/Sending is not switched on yet/);
    const on = page({}, { sendOn: true });
    expect(on.saveWord).toBe("Save and send to Atlas");
    expect(text(on.steps)).not.toMatch(/not switched on/);
  });

  it("leaves out “Are these papers yours?”, which waits on Atlas", () => {
    expect(text(p)).not.toMatch(/are these papers yours/i);
  });
});

describe("Your record, with changes", () => {
  const p = page({ changes: true });
  const maya = FIXTURE_PEOPLE.find((x) => x.key === "maya")!;

  it("shows a change at once on the record, marked as the person's own", () => {
    const own = p.grants.rows.find((r) => r.key === "fixture-award-maya")!;
    expect(own.facts[1]).toBe("Ends August 31, 2028");
    expect(own.mark).toBe("Your change, Dec 21");
    expect(own.now.end_date).toBe("2028-08-31");
    expect(own.source.end_date).toBe("August 31, 2027");
  });

  it("keeps a record the person said is not theirs on the list, struck out, so it can be undone", () => {
    const gone = p.papers.rows.find((r) => r.key === "fixture-maya-0-02")!;
    expect(gone).toMatchObject({ notMine: true, mark: "Your change, Dec 19" });
    expect(p.papers.rows).toHaveLength(86);
  });

  it("a declined or undone change shows the source's value again", () => {
    const center = p.grants.rows.find((r) => r.key === "fixture-award-maya-2022")!;
    expect(center.facts[0]).toBe("You lead one part of it");
    expect(center.mark).toBeNull();
    expect(p.papers.rows.find((r) => r.key === "fixture-maya-0-01")!.mark).toBeNull();
  });

  it("lists every change with where it stands, and Undo only on those that still stand", () => {
    expect(p.changes.map((c) => [c.state, c.canUndo])).toEqual([["saved", true], ["saved", true], ["saved", true], ["declined", false], ["undone", false]]);
    expect(p.changes[0]).toMatchObject({ what: "The end date of “Regulatory T cells and beta cell survival”", values: "August 31, 2028. NIH said: August 31, 2027.", note: "A one-year extension without new money, approved this month.", when: "Dec 21" });
    expect(p.changes[0]!.stateLine).toMatch(/^Saved here\. It has not gone to the Atlas team yet/);
    expect(p.changes[1]!.what).toBe("“New models for T cell regulation” is not yours");
    expect(p.changes[2]!.what).toBe("Asked to add a study: NCT00000099");
    expect(p.changes[3]!.stateLine).toBe("Declined by the Atlas team: NIH lists a different contact investigator for the center. Your page shows the source’s value again.");
    expect(p.changes[4]!.stateLine).toMatch(/^Undone/);
  });

  it("an addition and a note change nothing on the page", () => {
    const made = fixtureCorrections(maya.id);
    expect(made.filter((c) => c.field === "add").every((c) => !showsAtOnce(c))).toBe(true);
    expect(p.trials.rows).toHaveLength(1);
  });

  it("says each state plainly", () => {
    const base = fixtureCorrections(maya.id)[0]!;
    const line = (over: object, sendOn = true) => buildRecordPage({ ...fixtureRecordFacts(), corrections: [{ ...base, ...over }], sendOn }).changes[0]!.stateLine;
    expect(line({})).toBe("Saved. It is waiting to go to the Atlas team.");
    expect(line({ sentAt: `${FIXTURE_TODAY}T18:00:00Z` })).toBe("Sent to the Atlas team. Nobody there has looked at it yet.");
    expect(line({ sentAt: "x", atlas: { status: "accepted", reason: null, decidedAt: null } })).toMatch(/^Accepted by the Atlas team/);
    expect(line({ sentAt: "x", atlas: { status: "asked", reason: "Which year did it start?", decidedAt: null } })).toBe("The Atlas team has a question: Which year did it start?");
    expect(line({ sentAt: "x", atlas: { status: "declined", reason: null, decidedAt: null } })).toBe("Declined by the Atlas team. Your page shows the source’s value again.");
    expect(line({ undoneAt: "x", replaced: true })).toBe("Replaced by a later change of yours.");
  });
});

describe("Your record, where there is nothing to correct or nothing can be kept", () => {
  it("says so for a person Atlas does not hold, and offers no list", () => {
    const p = page({ person: "theo" });
    expect(p.none).toMatch(/Atlas does not hold a record for you yet/);
    expect([p.papers.rows, p.grants.rows, p.trials.rows]).toEqual([[], [], []]);
  });

  it("says so when the copy of Atlas cannot be read", () => {
    expect(page({}, { state: "unavailable", record: null }).none).toMatch(/could not be read just now/);
  });

  it("shows the record, and says changes cannot be saved, where the table is not there", () => {
    const p = page({}, { corrections: null });
    expect(p.cannotKeep).toMatch(/cannot be saved just now/);
    expect(p.grants.rows).toHaveLength(2);
  });

  it("says awards or studies are not loaded, which is not the same as none", () => {
    const facts = fixtureRecordFacts();
    const p = buildRecordPage({ ...facts, record: { ...facts.record!, grants: null, trials: null } });
    expect(p.grants.line).toMatch(/not loaded yet/);
    expect(p.trials.line).toMatch(/not loaded yet/);
  });
});
