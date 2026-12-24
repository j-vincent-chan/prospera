import { describe, expect, it } from "vitest";
import { fitAccount } from "./account";
import type { DirectEvidence } from "@/lib/fit/v3/display";

const citations = { "pub:1": "Regulatory T cells in islets. PMID 12345678", "grant:1": "R01 DK000001 Islet tolerance", "trial:1": "NCT01234567 A tolerance trial" };
const basic = { grade: "Strong", eligibility: "supported", capability: "Single-cell work on islets", record_ids: ["pub:1", "grant:1", "gone:9"], requirement: "Mechanistic studies", notice_quote: "explain how immune tolerance protects islets", bridge: "The methods match", gap: "No human tissue", reason: "The record matches the question." };
const direct = (answer: object): DirectEvidence => ({ answer, citations, model: "m", source: "batch" }) as unknown as DirectEvidence;

describe("a stored answer as an account", () => {
  it("is nothing when there is no answer", () => {
    expect(fitAccount(null)).toBeNull();
    expect(fitAccount(undefined)).toBeNull();
  });
  it("reads a first pass as a short account, citing only records that can be named", () => {
    const a = fitAccount(direct(basic))!;
    expect(a.full).toBe(false);
    expect(a.reason).toBe("The record matches the question.");
    expect(a.records.map((r) => [r.id, r.source, r.href])).toEqual([
      ["pub:1", "PubMed", "https://pubmed.ncbi.nlm.nih.gov/12345678/"],
      ["grant:1", "NIH RePORTER", null],
    ]);
    expect(a.findings).toEqual([]);
    expect([a.uncertainty, a.boundary, a.wouldChange, a.nextStep, a.counterargument]).toEqual([null, null, null, null, null]);
  });
  it("reads a fuller answer with its findings, each with the notice's words and its own records", () => {
    const a = fitAccount(direct({ ...basic, design: "x", confidence: "High", uncertainty: "Mouse models only", eligibility_reason: "None", eligibility_quote: "", boundary: "None.", would_change: "Human samples", next_step: "Ask about a clinical partner", evidence: [{ finding: "Profiles islets cell by cell", record_ids: ["pub:1"], notice_quote: "single-cell assays are encouraged here" }, { finding: "Ran a trial", record_ids: ["trial:1"], notice_quote: "clinical experience is a plus here" }] }))!;
    expect(a.full).toBe(true);
    expect(a.findings).toEqual([
      { finding: "Profiles islets cell by cell", noticeQuote: "single-cell assays are encouraged here", records: [{ id: "pub:1", title: citations["pub:1"], source: "PubMed", href: "https://pubmed.ncbi.nlm.nih.gov/12345678/" }] },
      { finding: "Ran a trial", noticeQuote: "clinical experience is a plus here", records: [{ id: "trial:1", title: citations["trial:1"], source: "ClinicalTrials.gov", href: "https://clinicaltrials.gov/study/NCT01234567" }] },
    ]);
    expect(a.uncertainty).toBe("Mouse models only");
    expect(a.wouldChange).toBe("Human samples");
    // "None" is the assessment saying it has nothing there, not a sentence to show.
    expect(a.eligibilityReason).toBeNull();
    expect(a.boundary).toBeNull();
  });
});
