import { describe, expect, it } from "vitest";
import example from "./example.json";
import { fill, reading, readingInstructions, readingSchema, verifyReading, type Reading, type StoredAnswer } from "./reader";

const answer = example.assessment as unknown as StoredAnswer;
const good = example.reading as Reading;
const check = (r: unknown, a: StoredAnswer = answer) => verifyReading(a, example.citations, r);
const edit = (change: (r: Reading) => void) => {
  const copy = structuredClone(good);
  change(copy);
  return copy;
};

describe("verifyReading", () => {
  it("accepts the example", () => {
    expect(check(good).reasons).toHaveLength(4);
  });
  it("refuses a record the assessment does not cite", () => {
    expect(() => check(edit((r) => r.reasons[0].record_ids.push("P99")))).toThrow(/record/);
  });
  it("refuses a cited record with no title on file", () => {
    expect(() => verifyReading(answer, { ...example.citations, G5: "" }, good)).toThrow(/record/);
  });
  it("refuses a quotation that is not the assessment's own", () => {
    expect(() => check(edit((r) => (r.reasons[1].notice_quote = "projects must include a primary care partner")))).toThrow(/quotes/);
  });
  it("refuses a reason with no record, or a reason from a finding with no quotation", () => {
    expect(() => check(edit((r) => (r.reasons[0].record_ids = [])))).toThrow(/needs a record/);
    expect(() => check(edit((r) => (r.reasons[0].notice_quote = "")))).toThrow(/needs its quotation/);
  });
  it("refuses a describing word the assessment and its records do not use", () => {
    expect(() => check(edit((r) => (r.reasons[0].text += " It is a rare kind of study.")))).toThrow(/describing word/);
    expect(check(edit((r) => (r.reasons[0].text += " It is a long kind of study."))).reasons).toHaveLength(4);
  });
  it("lets a caveat stand without a record or a quotation", () => {
    expect(good.caveats[3]).toMatchObject({ record_ids: [], notice_quote: "" });
  });
  it("refuses a number that is in neither the assessment nor its records", () => {
    expect(() => check(edit((r) => (r.reasons[0].text += " The study follows 1,100 adults.")))).toThrow(/number/);
  });
  it("refuses a guessed gender", () => {
    expect(() => check(edit((r) => (r.summary = r.summary.replace("{first} has spent", "She has spent"))))).toThrow(/gender/);
  });
  it("refuses a grade named in the prose, in either vocabulary", () => {
    expect(() => check(edit((r) => (r.answer = "{first} is a Moderate match.")))).toThrow(/grade/);
    expect(() => check(edit((r) => (r.answer = "{first} is worth checking for this notice.")))).toThrow(/grade/);
    expect(() => check(edit((r) => (r.answer = "The award rules {first} out as the applicant.")))).toThrow(/grade/);
    expect(() => check(edit((r) => (r.answer = "The award rules them out, {first} included.")))).toThrow(/grade/);
    expect(check(edit((r) => (r.answer = "{first} is worth contacting. The rules set out in the notice allow it."))).answer).toMatch(/rules set out/);
  });
  it("refuses the old labels and unknown placeholders", () => {
    expect(() => check(edit((r) => (r.caveats[0].text = "Fact: {first} ran trials of group walking.")))).toThrow(/Labels/);
    expect(() => check(edit((r) => (r.answer = "{first} and {team} are worth contacting.")))).toThrow(/placeholder/);
  });
  it("refuses a change in the wrong direction, or a grade without its change", () => {
    expect(() => check(edit((r) => (r.stronger_grade = "Poor")))).toThrow(/stronger/);
    expect(() => check(edit((r) => (r.weaker_grade = "Strong")))).toThrow(/weaker/);
    expect(() => check(edit((r) => (r.stronger_if = "")))).toThrow(/change/);
    expect(() => check(edit((r) => (r.weaker_if = "")))).toThrow(/change/);
  });
  it("lets a change stand without a grade, because the assessment often names none", () => {
    expect(check(edit((r) => (r.stronger_grade = null))).stronger_grade).toBeNull();
    expect(check(edit((r) => (r.weaker_grade = null))).weaker_if).not.toBe("");
  });
  it("keeps a change that would make the match more secure at the grade it has, and drops the grade", () => {
    const same = check(edit((r) => (r.stronger_grade = "Moderate")));
    expect(same.stronger_grade).toBeNull();
    expect(same.stronger_if).toBe(good.stronger_if);
    // A grade below the one on show is still refused, and so is a weaker grade that is no step down.
    expect(() => check(edit((r) => (r.stronger_grade = "Exploratory")))).toThrow(/stronger/);
    expect(() => check(edit((r) => (r.weaker_grade = "Moderate")))).toThrow(/weaker/);
  });
  it("accepts a first-pass answer, which has no findings and nothing about what would change it", () => {
    const direct = Object.fromEntries(Object.entries(example.assessment).filter(([k]) => !["evidence", "would_change", "next_step"].includes(k))) as Omit<typeof example.assessment, "evidence" | "would_change" | "next_step">;
    const short = edit((r) => {
      r.reasons = [{ ...r.reasons[0], record_ids: ["G5", "G8", "P73"], notice_quote: direct.notice_quote }];
      r.caveats = [{ ...r.caveats[0], record_ids: [], notice_quote: "" }];
      r.stronger_if = r.weaker_if = r.ask_first = "";
      r.stronger_grade = r.weaker_grade = null;
    });
    // It gives no advice on contact, so the reading says how well the person fits and gives none either.
    expect(() => check(short, direct as unknown as StoredAnswer)).toThrow(/contact advice/);
    short.answer = "{first} is a credible fit for this notice on the science. " + short.answer.split(". ").slice(1).join(". ");
    expect(check(short, direct as unknown as StoredAnswer).reasons).toHaveLength(1);
    // Unless its own conclusion says whether to contact the person.
    const said = { ...short, answer: "{first} is worth contacting about shared leadership." };
    expect(check(said, { ...direct, conclusion: "Worth contacting about shared leadership." } as unknown as StoredAnswer).answer).toMatch(/worth contacting/);
    // Its one stored quotation may not fit the reason, so the reason may go without it.
    short.reasons[0].notice_quote = "";
    expect(check(short, direct as unknown as StoredAnswer).reasons[0].notice_quote).toBe("");
  });
});

describe("fill", () => {
  it("puts the name in everywhere and leaves no placeholder", () => {
    const filled = fill(good, example.who);
    expect(JSON.stringify(filled)).not.toMatch(/[{]first[}]|[{]name[}]/);
    expect(filled.answer).toMatch(/^Omar is worth contacting\./);
    expect(filled.reasons[0].record_ids).toEqual(["G5", "G8"]);
  });
});

describe("the instructions and the schema", () => {
  it("fit the stored-instructions limit and name every field of the shape", () => {
    expect(readingInstructions.length).toBeLessThan(12000);
    for (const key of Object.keys(reading.shape)) expect(readingInstructions).toContain(key);
  });
  it("give the API a schema with the request token and no length limits", () => {
    const s = JSON.stringify(readingSchema());
    expect(s).toContain('"request"');
    expect(s).not.toMatch(/maxLength|minItems/);
  });
});
