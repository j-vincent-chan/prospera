import { describe, expect, it } from "vitest";
import { shelfNames } from "@/lib/orbit/insights/fields";
import { READING_RULES, compareWithTopics, decideNoticeSubjects, fieldsOfTopics, needsSubjectReading, shelvesOfNotice, subjectOf, verifyNoticeSubjects, vocabularyOf, type StoredNoticeSubjects } from "@/lib/orbit/insights/notice-subjects";

/** Headings and their places, from the public MeSH tree. */
const ROWS = [
  { ui: "D001249", name: "Asthma", tree_numbers: ["C08.127.108", "C20.543.480.680.095"] },
  { ui: "D005512", name: "Food Hypersensitivity", tree_numbers: ["C20.543.480.370"] },
  { ui: "D009369", name: "Neoplasms", tree_numbers: ["C04"] },
  { ui: "D012509", name: "Sarcoma", tree_numbers: ["C04.557.450.795"] },
  { ui: "D005901", name: "Glaucoma", tree_numbers: ["C11.525.381"] },
  { ui: "D003924", name: "Diabetes Mellitus, Type 2", tree_numbers: ["C18.452.394.750.149", "C19.246.300"] },
  { ui: "D002648", name: "Child", tree_numbers: ["M01.060.406"] },
  { ui: "D012371", name: "Robotics", tree_numbers: ["J01.897.104.834"] },
  { ui: "D006262", name: "Health", tree_numbers: ["N01.400"] },
  { ui: "D007630", name: "Kenya", tree_numbers: ["Z01.058.290.120.460"] },
  { ui: "D005128", name: "Eye Diseases", tree_numbers: ["C11"] },
];
const V = vocabularyOf(ROWS);
const DOC = "Title: Asthma in cities (R01)\n\n## Purpose\nThis notice supports studies of how asthma begins in early childhood. It also asks how the immune system’s first responses shape later disease.";
const NOTICE = { id: "n1", document: DOC, textHash: "h1", read: "full_text" as const, chars: 400 };
const OPTS = { now: "2027-01-05T00:00:00Z", reader: "Test" };
const ASTHMA = { subject: "Asthma", lead: true, quote: "supports studies of how asthma begins" };
const CHILD = { subject: "Child", lead: false, quote: "how asthma begins in early childhood" };
const GOOD = { id: "n1", kind: "subjects", subjects: [ASTHMA], quote: null, research: true, reason: "It pays for studies of how asthma begins.", confidence: "high" };
const OPEN = { kind: "any", subjects: [], quote: "how the immune system's first responses shape later disease" };
const check = (over: object, notice: object = {}) => verifyNoticeSubjects({ ...GOOD, ...over }, { ...NOTICE, ...notice }, V, OPTS);
const stored = (over: object = {}, notice: object = {}): StoredNoticeSubjects => {
  const v = check(over, notice);
  if (!v.ok) throw new Error(v.error);
  return v.stored;
};

describe("verifyNoticeSubjects", () => {
  it("stores the headings by id, the leading one first, each with its words", () => {
    expect(stored({ subjects: [CHILD, ASTHMA] })).toMatchObject({
      insight_subjects: ["D001249", "D002648"],
      insight_subjects_kind: "subjects",
      insight_subjects_basis: "reading",
      insight_subjects_text_hash: "h1",
      insight_subjects_evidence: { research: true, rules: READING_RULES, subjects: [{ name: "Asthma", lead: true, quote: ASTHMA.quote }, { name: "Child", lead: false }] },
    });
  });

  it("forgives curly quotes and spacing in a quotation, and nothing else", () => {
    expect(check({ ...OPEN, quote: "how the  immune system's first responses" }).ok).toBe(true);
    for (const quote of ["supports studies of how asthma starts", "how asthma begins ... later disease", "asthma begins"]) expect(check({ subjects: [{ ...ASTHMA, quote }] }).ok, quote).toBe(false);
  });

  it("refuses a heading that is not there, is too wide, or is a place", () => {
    for (const subject of ["Lung trouble", "Health", "Kenya", ""]) expect(check({ subjects: [{ ...ASTHMA, subject }] }).ok, subject).toBe(false);
  });

  it("refuses an answer that contradicts itself", () => {
    const six = Array.from({ length: 6 }, () => ASTHMA);
    const wide = [{ ...ASTHMA, subject: "Neoplasms" }, { ...ASTHMA, subject: "Sarcoma", lead: false }];
    for (const over of [{ id: "n2" }, { kind: "maybe" }, { subjects: [] }, { subjects: six }, { subjects: [ASTHMA, ASTHMA] }, { subjects: [CHILD] }, { subjects: wide }, { subjects: [{ ...ASTHMA, lead: "yes" }] }, { ...OPEN, subjects: [ASTHMA] }, { ...OPEN, quote: null }, { research: "yes" }, { confidence: "sure" }, { reason: "Short." }]) expect(check(over).ok, JSON.stringify(over)).toBe(false);
    expect(verifyNoticeSubjects(null, NOTICE, V, OPTS).ok).toBe(false);
  });

  it("keeps the other kinds with no subject", () => {
    for (const kind of ["any", "outside", "unsettled"]) expect(stored({ ...OPEN, kind })).toMatchObject({ insight_subjects: [], insight_subjects_kind: kind });
  });

  it("does not settle an unsure reading, or a notice with hardly any text, and keeps what was proposed", () => {
    for (const s of [stored({ confidence: "low" }), stored({}, { chars: 40 })]) expect(s).toMatchObject({ insight_subjects: [], insight_subjects_kind: "unsettled", insight_subjects_evidence: { proposed: "subjects", subjects: [{ name: "Asthma" }], review: expect.any(String) } });
  });
});

describe("a heading", () => {
  it("is found as Atlas writes it, and in the singular or plural", () => {
    for (const name of ["Diabetes Mellitus, Type 2", "Type 2 Diabetes Mellitus", "type 2 diabetes mellitus"]) expect(subjectOf(name, V), name).toMatchObject({ ok: true, entry: { ui: "D003924" } });
    expect(subjectOf("Neoplasm", V)).toMatchObject({ ok: true, entry: { ui: "D009369" } });
  });
});

describe("needsSubjectReading", () => {
  it("asks again when the text or the rules have changed, and never over a person's decision", () => {
    expect(needsSubjectReading({}, "h1")).toBe(true);
    expect(needsSubjectReading(stored(), "h1")).toBe(false);
    expect(needsSubjectReading(stored(), "h2")).toBe(true);
    expect(needsSubjectReading({ ...stored(), insight_subjects_evidence: { ...stored().insight_subjects_evidence!, rules: "2020-01-01" } }, "h1")).toBe(true);
    expect(needsSubjectReading(decideNoticeSubjects(stored(), { kind: "outside", subjects: [], reason: "Not ours." }, OPTS.now), "h2")).toBe(false);
  });
});

describe("decideNoticeSubjects", () => {
  it("records a person's decision, keeps the words that still apply, and refuses one that contradicts itself", () => {
    const d = decideNoticeSubjects(stored(), { kind: "subjects", subjects: [ROWS[1]!, ROWS[0]!], reason: "It is about food first." }, OPTS.now);
    expect(d).toMatchObject({ insight_subjects: ["D005512", "D001249"], insight_subjects_basis: "reviewer", insight_subjects_evidence: { research: true, subjects: [{ lead: true, quote: null }, { lead: false, quote: ASTHMA.quote }] } });
    expect(() => decideNoticeSubjects({}, { kind: "any", subjects: [ROWS[0]!], reason: "x" }, OPTS.now)).toThrow();
    expect(() => decideNoticeSubjects({}, { kind: "subjects", subjects: [], reason: "x" }, OPTS.now)).toThrow();
  });
});

describe("the shelves a notice is shown on", () => {
  it("come from its leading subjects, in a field or on a shelf the tree names", () => {
    const on = (ui: string, lead = true) => shelvesOfNotice([{ ui, lead }], V);
    expect(on("D001249")).toEqual(["allergy"]);
    expect(on("D005901")).toEqual(["mesh:C11"]);
    expect(shelvesOfNotice([{ ui: "D001249", lead: true }, { ui: "D005901", lead: false }], V)).toEqual(["allergy"]);
    expect(on("D012371")).toEqual([]);
    // No leading subject has a shelf, so the others say where it goes.
    expect(shelvesOfNotice([{ ui: "D012371", lead: true }, { ui: "D005901", lead: false }], V)).toEqual(["mesh:C11"]);
  });
});

describe("the topics on file", () => {
  const nameOf = shelfNames(ROWS);
  it("counts only where two different topics agree", () => {
    expect(fieldsOfTopics(["Asthma", "asthma"], V.byName)).toEqual([]);
    expect(fieldsOfTopics(["Asthma", "Food Hypersensitivity", "unknown words"], V.byName)).toEqual(["allergy"]);
  });
  it("marks a disagreement for a person and changes nothing else", () => {
    expect(compareWithTopics(stored(), ["allergy"], V, nameOf).insight_subjects_evidence!.review).toBeUndefined();
    const other = compareWithTopics(stored(), ["cancer"], V, nameOf);
    expect(other.insight_subjects).toEqual(["D001249"]);
    expect(other.insight_subjects_evidence!.review).toBe("The topics on file point to Cancer and tumor immunity.");
    expect(compareWithTopics(stored(OPEN), ["cancer"], V, nameOf).insight_subjects_evidence!.review).toBeUndefined();
  });
});
