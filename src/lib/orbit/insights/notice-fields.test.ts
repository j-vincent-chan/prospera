import { describe, expect, it } from "vitest";
import { buildMeshNameIndex } from "@/lib/fit/topic/notice-mesh";
import { FIELDS, FIELD_LIST_EDITION } from "@/lib/orbit/insights/field-list";
import { NOTICE_FIELD_INSTRUCTIONS, compareWithTopics, decideNoticeFields, fieldsOfTopics, needsFieldReading, verifyNoticeFields, type StoredNoticeFields } from "@/lib/orbit/insights/notice-fields";

const DOC = "Title: Asthma in cities (R01)\n\n## Purpose\nThis notice supports studies of how asthma begins in early childhood. It also asks how the immune system’s first responses shape later disease.";
const NOTICE = { id: "n1", document: DOC, textHash: "h1", read: "full_text" as const, chars: 400 };
const OPTS = { now: "2027-01-05T00:00:00Z", reader: "Test" };
const GOOD = { id: "n1", kind: "fields", fields: [{ field: "allergy", quote: "supports studies of how asthma begins in early childhood" }], research: true, reason: "It pays for studies of how asthma begins.", confidence: "high" };
const check = (over: object, notice: object = {}) => verifyNoticeFields({ ...GOOD, ...over }, { ...NOTICE, ...notice }, OPTS);
const stored = (over: object = {}, notice: object = {}): StoredNoticeFields => {
  const v = check(over, notice);
  if (!v.ok) throw new Error(v.error);
  return v.stored;
};
const OPEN = [{ field: null, quote: "how the immune system's first responses shape later disease" }];

describe("verifyNoticeFields", () => {
  it("stores a good reading with its quotation, the text's fingerprint and the edition of the list", () => {
    expect(stored()).toMatchObject({ insight_fields: ["allergy"], insight_fields_kind: "fields", insight_fields_basis: "reading", insight_fields_text_hash: "h1", insight_fields_evidence: { research: true, edition: FIELD_LIST_EDITION, quotes: [{ field: "allergy" }] } });
  });

  it("forgives curly quotes and spacing, and nothing else", () => {
    expect(stored({ fields: [{ field: "innate", quote: "how the  immune system's first responses shape later disease" }] }).insight_fields).toEqual(["innate"]);
    expect(check({ fields: [{ field: "allergy", quote: "supports studies of how asthma starts in early childhood" }] })).toEqual({ ok: false, error: "Quotation is not in the notice" });
    expect(check({ fields: [{ field: "allergy", quote: "how asthma begins ... shape later disease now" }] }).ok).toBe(false);
    expect(check({ fields: [{ field: "allergy", quote: "asthma begins" }] }).ok).toBe(false);
  });

  it("refuses an answer the list or the kind does not allow", () => {
    const one = GOOD.fields[0]!;
    for (const over of [{ id: "n2" }, { kind: "maybe" }, { fields: [] }, { fields: [one, one] }, { fields: [{ ...one, field: "lungs" }] }, { fields: [{ ...one, field: null }] }, { kind: "any" }, { kind: "outside", fields: [] }, { research: "yes" }, { confidence: "sure" }, { reason: "Short." }]) expect(check(over).ok, JSON.stringify(over)).toBe(false);
    expect(verifyNoticeFields(null, NOTICE, OPTS).ok).toBe(false);
  });

  it("keeps the other kinds with no field", () => {
    for (const kind of ["any", "outside", "unsettled"]) expect(stored({ kind, fields: OPEN })).toMatchObject({ insight_fields: [], insight_fields_kind: kind });
  });

  it("does not settle an unsure reading, or a notice with hardly any text", () => {
    for (const s of [stored({ confidence: "low" }), stored({}, { chars: 40 })]) expect(s).toMatchObject({ insight_fields: [], insight_fields_kind: "unsettled", insight_fields_evidence: { proposed: { kind: "fields", fields: ["allergy"] }, review: expect.any(String) } });
  });
});

describe("needsFieldReading", () => {
  it("asks again when the text or the list has changed, and never over a person's decision", () => {
    expect(needsFieldReading({}, "h1")).toBe(true);
    expect(needsFieldReading(stored(), "h1")).toBe(false);
    expect(needsFieldReading(stored(), "h2")).toBe(true);
    expect(needsFieldReading({ ...stored(), insight_fields_evidence: { ...stored().insight_fields_evidence!, edition: "2020-01-01" } }, "h1")).toBe(true);
    expect(needsFieldReading(decideNoticeFields(stored(), { kind: "outside", fields: [], reason: "Not ours." }, OPTS.now), "h2")).toBe(false);
  });
});

describe("decideNoticeFields", () => {
  it("records a person's decision and refuses one that contradicts itself", () => {
    expect(decideNoticeFields(stored(), { kind: "fields", fields: ["innate"], reason: "It is about first responses." }, OPTS.now)).toMatchObject({ insight_fields: ["innate"], insight_fields_basis: "reviewer", insight_fields_evidence: { research: true, review: null } });
    expect(() => decideNoticeFields({}, { kind: "any", fields: ["innate"], reason: "x" }, OPTS.now)).toThrow();
    expect(() => decideNoticeFields({}, { kind: "fields", fields: [], reason: "x" }, OPTS.now)).toThrow();
  });
});

describe("the topics on file", () => {
  const names = buildMeshNameIndex({ rows: [
    { ui: "D1", name: "Asthma", tree_numbers: ["C08.127.108", "C20.543.480.680.095"] },
    { ui: "D2", name: "Food Hypersensitivity", tree_numbers: ["C20.543.480.370"] },
  ] });
  it("counts only where two different topics agree", () => {
    expect(fieldsOfTopics(["Asthma", "asthma"], names)).toEqual([]);
    expect(fieldsOfTopics(["Asthma", "Food Hypersensitivity", "unknown words"], names)).toEqual(["allergy"]);
  });
  it("marks a disagreement for a person and changes nothing else", () => {
    expect(compareWithTopics(stored(), ["allergy"]).insight_fields_evidence!.review).toBeUndefined();
    const other = compareWithTopics(stored(), ["cancer"]);
    expect(other.insight_fields).toEqual(["allergy"]);
    expect(other.insight_fields_evidence!.review).toBe("The topics on file point to Cancer and tumor immunity.");
    expect(compareWithTopics(stored({ kind: "any", fields: OPEN }), ["cancer"]).insight_fields_evidence!.review).toBeUndefined();
  });
});

it("tells the reader about every field", () => {
  for (const f of FIELDS) expect(NOTICE_FIELD_INSTRUCTIONS).toContain(`- ${f.key}: ${f.name}. Takes in `);
});
