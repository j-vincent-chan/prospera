import { describe, expect, it } from "vitest";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildFunding } from "@/lib/orbit/people/funding";
import { buildResearch } from "@/lib/orbit/people/research";
import { BACK_TO_SOURCE, MAX_A_DAY, NOT_MINE, NOT_YOUR_RECORD, SAME_VALUE, TOO_MANY, affects, applyCorrections, checkCorrection, choicesOf, correctionState, findRecord, inForce, isDay, markOf, showsAtOnce, valueOf, valueWord, type Asked, type Correction } from "@/lib/orbit/record/rules";

const MAYA = "00000000-0000-4000-8000-000000000001";
const ELI = "00000000-0000-4000-8000-000000000002";
const TODAY = "2026-12-21";
const NOW = `${TODAY}T18:00:00.000Z`;
const maya = fixtureResearch(MAYA)!;
const eli = fixtureResearch(ELI)!;

const R01 = "fixture-award-maya";
const CENTER = "fixture-award-maya-2022";
const PAPER = "fixture-maya-0-00";
const STUDY = "NCT00000001";

let n = 0;
const made = (over: Partial<Correction>): Correction => ({ id: `c-${++n}`, kind: "grant", key: R01, label: "An award", field: "end_date", oldValue: "2027-08-31", newValue: "2028-08-31", note: null, createdAt: NOW, undoneAt: null, replaced: false, sentAt: null, atlas: null, ...over });
const ask = (asked: Partial<Asked>, have: readonly Correction[] = [], source = maya) => checkCorrection({ kind: "grant", key: R01, field: "end_date", value: "2028-08-31", note: null, ...asked }, { source, have, now: NOW });
/** What a check allowed, as the stored correction it becomes. */
const kept = (asked: Partial<Asked>, have: readonly Correction[] = []): Correction => {
  const res = ask(asked, have);
  if (!res.ok) throw new Error(res.error);
  return made({ kind: res.row.kind, key: res.row.key, label: res.row.label, field: res.row.field, oldValue: res.row.oldValue, newValue: res.row.newValue, note: res.row.note });
};

describe("checking a correction", () => {
  it("keeps a new end date, with the source's date read from the record and not from the request", () => {
    const res = ask({});
    expect(res).toEqual({ ok: true, row: { kind: "grant", key: R01, label: "Regulatory T cells and beta cell survival", field: "end_date", oldValue: "2027-08-31", newValue: "2028-08-31", note: null }, replaces: [] });
  });

  it("refuses the value the record already holds, in plain words", () => {
    expect(ask({ value: "2027-08-31" })).toEqual({ ok: false, error: SAME_VALUE });
    expect(ask({ field: "counted_as", value: "own" })).toEqual({ ok: false, error: SAME_VALUE });
    expect(ask({ kind: "paper", key: PAPER, field: "part", value: "first" })).toEqual({ ok: false, error: SAME_VALUE });
    expect(ask({ kind: "trial", key: STUDY, field: "status", value: "RECRUITING" })).toEqual({ ok: false, error: SAME_VALUE });
  });

  it("refuses the same answer a second time, and lets a different one take the first one's place", () => {
    const first = kept({});
    expect(ask({}, [first])).toEqual({ ok: false, error: SAME_VALUE });
    const again = ask({ value: "2029-01-31" }, [first]);
    expect(again.ok && again.replaces).toEqual([first.id]);
    // The value on file as the source's stays the source's, not the earlier answer.
    expect(again.ok && again.row.oldValue).toBe("2027-08-31");
  });

  it("sends a person to Undo to go back to what the source says", () => {
    const first = kept({});
    expect(ask({ value: "2027-08-31" }, [first])).toEqual({ ok: false, error: BACK_TO_SOURCE });
    expect(ask({ value: "2027-08-31" }, [{ ...first, undoneAt: NOW }])).toEqual({ ok: false, error: SAME_VALUE });
  });

  it("refuses a record that is not on the person's own list", () => {
    // Another person's award, paper and study.
    expect(ask({ key: "fixture-award-eli" })).toEqual({ ok: false, error: NOT_YOUR_RECORD });
    expect(ask({ kind: "paper", key: "fixture-eli-0-00", field: "not_mine", value: null })).toEqual({ ok: false, error: NOT_YOUR_RECORD });
    expect(ask({ kind: "trial", key: "NCT00000005", field: "status", value: "COMPLETED" })).toEqual({ ok: false, error: NOT_YOUR_RECORD });
    // And the other way round: the first person's award, asked through the second person's record.
    expect(ask({}, [], eli)).toEqual({ ok: false, error: NOT_YOUR_RECORD });
  });

  it("refuses a field a kind of record does not have", () => {
    expect(ask({ field: "theme", value: "Islet biology" })).toEqual({ ok: false, error: NOT_YOUR_RECORD });
    expect(ask({ kind: "paper", key: PAPER, field: "end_date", value: "2028-01-01" })).toEqual({ ok: false, error: NOT_YOUR_RECORD });
    expect(ask({ kind: "trial", key: STUDY, field: "counted_as", value: "shared" })).toEqual({ ok: false, error: NOT_YOUR_RECORD });
  });

  it("takes only the answers offered, and only a real day", () => {
    expect(ask({ field: "part", value: "Emperor" }).ok).toBe(false);
    expect(ask({ field: "counted_as", value: "mine" }).ok).toBe(false);
    expect(ask({ kind: "paper", key: PAPER, field: "theme", value: "A theme that is not theirs" }).ok).toBe(false);
    expect(ask({ value: "2028-02-31" }).ok).toBe(false);
    expect(ask({ value: "next spring" }).ok).toBe(false);
    expect(ask({ value: "1066-10-14" }).ok).toBe(false);
    expect(ask({ kind: "paper", key: PAPER, field: "theme", value: "Islet biology" }).ok).toBe(true);
  });

  it("needs words for something else, and keeps them as a note that changes nothing", () => {
    expect(ask({ field: "other", value: null, note: "  " }).ok).toBe(false);
    const res = ask({ field: "other", value: "ignored", note: "  The title is  out of date. " });
    expect(res.ok && res.row).toEqual({ kind: "grant", key: R01, label: "Regulatory T cells and beta cell survival", field: "other", oldValue: null, newValue: null, note: "The title is out of date." });
    expect(showsAtOnce(kept({ field: "other", note: "The title is out of date." }))).toBe(false);
  });

  it("says a record is not theirs once, and nothing else about it until that is undone", () => {
    const gone = kept({ field: "not_mine", value: null });
    expect(gone.newValue).toBe(NOT_MINE);
    expect(ask({ field: "not_mine", value: null }, [gone]).ok).toBe(false);
    expect(ask({}, [gone]).ok).toBe(false);
    expect(ask({}, [{ ...gone, undoneAt: NOW }]).ok).toBe(true);
  });

  it("asks for a missing record by what identifies it", () => {
    expect(ask({ kind: "trial", key: null, field: "add", value: "a heart study" }).ok).toBe(false);
    const study = ask({ kind: "trial", key: null, field: "add", value: "nct00000099" });
    expect(study.ok && study.row).toMatchObject({ key: null, field: "add", newValue: "NCT00000099", oldValue: null });
    expect(ask({ kind: "trial", key: null, field: "add", value: STUDY }).ok).toBe(false);
    expect(ask({ kind: "paper", key: null, field: "add", value: "" }).ok).toBe(false);
    expect(ask({ kind: "grant", key: null, field: "add", value: "An invented foundation, A pilot award" }).ok).toBe(true);
    // An addition never names an existing record.
    expect(ask({ kind: "grant", key: R01, field: "add", value: "Something" })).toEqual({ ok: false, error: NOT_YOUR_RECORD });
    const asked = kept({ kind: "grant", key: null, field: "add", value: "An invented foundation, A pilot award" });
    expect(ask({ kind: "grant", key: null, field: "add", value: "an invented foundation, a pilot award" }, [asked]).ok).toBe(false);
    expect(showsAtOnce(asked)).toBe(false);
  });

  it("stops at a day's worth of changes", () => {
    const many = Array.from({ length: MAX_A_DAY }, () => made({ field: "other", note: "A note." }));
    expect(ask({}, many)).toEqual({ ok: false, error: TOO_MANY });
    expect(ask({}, many.map((c) => ({ ...c, createdAt: "2026-12-20T10:00:00.000Z" }))).ok).toBe(true);
  });

  it("cuts a long note and a long title to what the table holds", () => {
    const res = ask({ field: "other", note: "x".repeat(2000) });
    expect(res.ok && res.row.note?.length).toBe(600);
  });
});

describe("laying corrections over the record", () => {
  const lay = (have: readonly Correction[], who: string | null = "Maya") => applyCorrections(maya, have, { who, today: TODAY });

  it("hands the source's record back untouched when there is nothing to lay over it", () => {
    expect(lay([]).record).toBe(maya);
    expect(lay([made({ undoneAt: NOW })]).record).toBe(maya);
    expect(lay([made({ atlas: { status: "declined", reason: "NIH lists no extension.", decidedAt: NOW } })]).record).toBe(maya);
    expect(lay([kept({ field: "other", note: "A note." }), kept({ kind: "paper", key: null, field: "add", value: "A missing paper" })]).record).toBe(maya);
  });

  it("never changes the source's record", () => {
    const before = JSON.stringify(maya);
    lay([kept({}), kept({ kind: "paper", key: PAPER, field: "not_mine", value: null }), kept({ kind: "trial", key: STUDY, field: "status", value: "COMPLETED" })]);
    expect(JSON.stringify(maya)).toBe(before);
  });

  it("moves an end date, marks the award, and says what the source says", () => {
    const out = lay([kept({})]);
    const award = out.record.grants!.find((g) => g.key === R01)!;
    expect(award.end).toBe("2028-08-31");
    expect(award.corrected).toBe("Corrected by Maya, Dec 21");
    expect(out.applied).toEqual([expect.objectContaining({ kind: "grant", key: R01, field: "end_date", mark: "Corrected by Maya, Dec 21", line: "The end date: August 31, 2028. NIH says: August 31, 2027." })]);
    // The other award is untouched.
    expect(out.record.grants!.find((g) => g.key === CENTER)).toEqual(maya.grants!.find((g) => g.key === CENTER));
  });

  it("an end date in the past ends the award, and one ahead keeps it running", () => {
    expect(lay([kept({ value: "2026-06-30" })]).record.grants!.find((g) => g.key === R01)!.status).toBe("ended");
    expect(lay([kept({ value: "2029-06-30" })]).record.grants!.find((g) => g.key === R01)!.status).toBe("active");
  });

  it("says “your” on the person's own page", () => {
    const out = lay([kept({ field: "part", value: "PI (not contact)" })], null);
    expect(out.applied[0]!.mark).toBe("Your change, Dec 21");
    expect(out.applied[0]!.line).toBe("Your part: One of several lead investigators. NIH says: Lead investigator.");
    expect(lay([kept({ field: "part", value: "PI (not contact)" })]).applied[0]!.line).toMatch(/^Their part: /);
  });

  it("takes a record that is not theirs out of everything counted from it", () => {
    const out = lay([kept({ kind: "paper", key: PAPER, field: "not_mine", value: null }), kept({ field: "not_mine", value: null }), kept({ kind: "trial", key: STUDY, field: "not_mine", value: null })]);
    expect(out.record.papers).toHaveLength(maya.papers.length - 1);
    expect(out.record.papers.some((p) => p.pmid === PAPER)).toBe(false);
    expect(out.record.grants!.map((g) => g.key)).toEqual([CENTER]);
    expect(out.record.trials).toEqual([]);
    expect(out.applied.map((a) => a.line)).toEqual(["Paper marked as not theirs.", "Grant marked as not theirs.", "Study marked as not theirs."]);
  });

  it("moves a paper to another of the person's themes, and changes whether they led it", () => {
    const out = lay([kept({ kind: "paper", key: PAPER, field: "theme", value: "Islet biology" }), kept({ kind: "paper", key: PAPER, field: "part", value: "middle" })]);
    const paper = out.record.papers.find((p) => p.pmid === PAPER)!;
    expect(maya.themes[paper.k]!.name).toBe("Islet biology");
    expect(paper.led).toBe(false);
    expect(paper.role).toBe("Co-author");
  });

  it("counts an award the way the person says, wherever awards are sorted", () => {
    const shared = lay([kept({ field: "counted_as", value: "shared" })]);
    expect(shared.record.grants!.find((g) => g.key === R01)!.counted).toBe("shared");
    const view = (record: typeof maya) => buildResearch({ id: MAYA, name: "Maya Chen", today: TODAY, record });
    const before = buildFunding({ research: view(maya), listed: [], firstName: "Maya", today: TODAY });
    const after = buildFunding({ research: view(shared.record), listed: [], firstName: "Maya", today: TODAY });
    expect(before.awards.rows!.find((r) => r.key === R01)!.shared).toBe(false);
    expect(after.awards.rows!.find((r) => r.key === R01)!.shared).toBe(true);
    // And the other way: the center, counted as their own research.
    const own = lay([kept({ key: CENTER, field: "counted_as", value: "own" })]);
    expect(buildFunding({ research: view(own.record), listed: [], firstName: "Maya", today: TODAY }).awards.rows!.find((r) => r.key === CENTER)!.shared).toBe(false);
  });

  it("changes where a study stands", () => {
    const out = lay([kept({ kind: "trial", key: STUDY, field: "status", value: "COMPLETED" })]);
    expect(out.record.trials![0]).toMatchObject({ status: "COMPLETED", corrected: "Corrected by Maya, Dec 21" });
  });

  it("drops the mark once the copy of Atlas says the same thing", () => {
    const fix = kept({});
    const copied = { ...maya, grants: maya.grants!.map((g) => (g.key === R01 ? { ...g, end: "2028-08-31" } : g)) };
    const out = applyCorrections(copied, [fix], { who: "Maya", today: TODAY });
    expect(out.record).toBe(copied);
    expect(out.applied).toEqual([]);
  });

  it("leaves out a correction to a record the source no longer holds", () => {
    const fix = kept({});
    const without = { ...maya, grants: maya.grants!.filter((g) => g.key !== R01) };
    expect(applyCorrections(without, [fix], { who: "Maya", today: TODAY }).record).toBe(without);
  });

  it("goes back to the source's value when Atlas declines or the person undoes", () => {
    const fix = kept({});
    expect(lay([{ ...fix, atlas: { status: "declined", reason: null, decidedAt: NOW } }]).record.grants!.find((g) => g.key === R01)!.end).toBe("2027-08-31");
    expect(lay([{ ...fix, undoneAt: NOW }]).record.grants!.find((g) => g.key === R01)!.end).toBe("2027-08-31");
    // Accepted and not yet in the copy: still shown, still marked.
    expect(lay([{ ...fix, atlas: { status: "accepted", reason: null, decidedAt: NOW } }]).record.grants!.find((g) => g.key === R01)!.corrected).toBeTruthy();
  });

  it("lays a person's corrections over their own record only", () => {
    const out = applyCorrections(eli, [kept({}), kept({ kind: "paper", key: PAPER, field: "not_mine", value: null })], { who: "Eli", today: TODAY });
    expect(out.record).toBe(eli);
  });
});

describe("words and states", () => {
  it("says where a correction stands", () => {
    expect(correctionState(made({}))).toBe("saved");
    expect(correctionState(made({ sentAt: NOW }))).toBe("sent");
    expect(correctionState(made({ sentAt: NOW, atlas: { status: "accepted", reason: null, decidedAt: NOW } }))).toBe("accepted");
    expect(correctionState(made({ sentAt: NOW, atlas: { status: "declined", reason: "No.", decidedAt: NOW } }))).toBe("declined");
    expect(correctionState(made({ undoneAt: NOW }))).toBe("undone");
    expect(correctionState(made({ undoneAt: NOW, replaced: true }))).toBe("replaced");
    expect(inForce(made({ atlas: { status: "asked", reason: "Which year?", decidedAt: NOW } }))).toBe(true);
    expect(inForce(made({ atlas: { status: "declined", reason: null, decidedAt: NOW } }))).toBe(false);
  });

  it("says what each change affects before it is saved", () => {
    expect(affects("grant", "end_date")).toMatch(/funding dates move/);
    expect(affects("paper", "not_mine")).toMatch(/stops being counted as yours/);
    expect(affects("grant", "other")).toMatch(/Nothing on your page changes/);
    expect(affects("trial", "add")).toMatch(/Nothing on your page changes/);
  });

  it("puts stored values in plain words, and never guesses a pronoun", () => {
    expect(valueWord("grant", "end_date", "2028-08-31")).toBe("August 31, 2028");
    expect(valueWord("grant", "counted_as", "own")).toBe("Their own research");
    expect(valueWord("grant", "counted_as", "own", true)).toBe("Your own research");
    expect(valueWord("trial", "status", "ACTIVE_NOT_RECRUITING")).toBe("Running, not recruiting");
    expect(valueWord("trial", "part", "Sub-investigator")).toBe("Sub-investigator");
    expect(valueWord("grant", "end_date", null)).toBe("Not on record");
    const every = (["paper", "grant", "trial"] as const).flatMap((k) => (["part", "counted_as", "status"] as const).flatMap((f) => (choicesOf(k, f) ?? []).flatMap((c) => [c.word, c.plain ?? ""])));
    expect(every.join(" ")).not.toMatch(/\b(she|her|hers|he|him|his)\b/i);
  });

  it("dates a mark by the day the change was made", () => {
    expect(markOf({ createdAt: "2026-12-03T09:00:00Z" }, "Inés", TODAY)).toBe("Corrected by Inés, Dec 3");
    expect(markOf({ createdAt: "2025-01-03T09:00:00Z" }, null, TODAY)).toBe("Your change, Jan 3, 2025");
  });

  it("knows a real day from a made-up one", () => {
    expect(isDay("2028-02-29")).toBe(true);
    expect(isDay("2027-02-29")).toBe(false);
    expect(isDay("2027-2-9")).toBe(false);
  });

  it("reads a record's value for each field", () => {
    const award = findRecord(maya, "grant", CENTER)!;
    expect(valueOf(award, "counted_as", maya.themes)).toBe("shared");
    expect(valueOf(award, "part", maya.themes)).toBe("Component Contact PI");
    expect(valueOf(findRecord(maya, "paper", PAPER)!, "theme", maya.themes)).toBe("T cell regulation");
    expect(findRecord(maya, "grant", "fixture-award-eli")).toBeNull();
  });
});
