import { describe, expect, it } from "vitest";
import regression from "./__fixtures__/announcement-scope-regression.json";
import {
  announcementSeries,
  decideAnnouncementScope,
  foldText,
  isParentScope,
  isRoutinelyMatched,
  isTargetedScope,
  needsAssessment,
  sponsorDesignatedScope,
  sponsorParentDesignation,
  UNASSESSED,
  verifyScopeAssessment,
  type AnnouncementScope,
  type ScopeAssessment,
  type ScopeTarget,
  type StoredScope,
} from "./announcement-scope";
import { scopeDocument } from "./announcement-scope-text";
import { buildRdSignalColumns } from "./rd-signals";

const NOW = "2026-12-25T12:00:00.000Z";

type Case = { number: string; title: string; expected: AnnouncementScope; expected_note: string; read: "full_text" | "synopsis"; scopeChars: number; document: string };
const CASES = regression as Case[];
const TARGETED = CASES.filter((c) => c.expected !== "parent");
const PARENTS = CASES.filter((c) => c.expected === "parent");

/**
 * A reading of each regression notice: the requirements its text sets, and a
 * sentence from that text. The class of each is the one the 2026-12-25
 * reading of the whole announcement returned; the checks below are what the
 * application does with such a reading.
 */
const READINGS: Record<string, { scope: AnnouncementScope; targets: ScopeTarget[]; quote: string }> = {
  "PAR-25-338": { scope: "broad_targeted", targets: ["technology", "collaboration"], quote: "Each partnership should include at least one academic and one industrial organization." },
  "PAR-25-337": { scope: "broad_targeted", targets: ["technology", "collaboration"], quote: "Each partnership should include at least one academic and one industrial organization." },
  "PAR-26-040": { scope: "broad_targeted", targets: ["methodology", "discipline"], quote: "drive groundbreaking innovation and advanced development in the fields of bioinformatics, translational bioinformatics, and computational biology" },
  "PAR-24-273": { scope: "scientific", targets: ["scientific_question", "population"], quote: "innovative multi-level health care research for older adults from populations that experience health disparities" },
  "PAR-25-297": { scope: "scientific", targets: ["disease", "research_stage"], quote: "novel small-molecule and biologic drug candidates that aim to prevent Alzheimer's disease (AD), slow its progression, or treat its cognitive and behavioral symptoms" },
  "PAR-25-243": { scope: "scientific", targets: ["disease", "scientific_question"], quote: "basic, mechanistic research into the biological/genetic causes of cancer health disparities" },
  "PAR-27-072": { scope: "broad_targeted", targets: ["discipline", "technology"], quote: "apply a multidisciplinary bioengineering approach to the solution of a biomedical problem" },
};

const noticeOf = (c: Case) => ({ id: c.number, title: c.title, document: c.document, textHash: "hash-of-" + c.number, read: c.read });
const reading = (c: Case, over: Partial<ScopeAssessment> = {}): ScopeAssessment => ({
  id: c.number,
  scope: READINGS[c.number]!.scope,
  targets: READINGS[c.number]!.targets,
  reason: `${c.title.split("(")[0]!.trim()} sets requirements of its own that separate one applicant from another.`,
  quote: READINGS[c.number]!.quote,
  confidence: "high",
  ...over,
});

describe("the sponsor's parent designation", () => {
  it("is the parenthesis NIH opens with Parent, or with Type N Parent", () => {
    expect(sponsorParentDesignation("NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)")).toBe("(Parent R01 Clinical Trial Not Allowed)");
    expect(sponsorParentDesignation("Change of Recipient Organization (Type 7 Parent Clinical Trial Optional)")).toBe("(Type 7 Parent Clinical Trial Optional)");
    expect(sponsorParentDesignation("Institutional Mentored Career Development Award (Parent K12) (Clinical Trials Not Allowed)")).toBe("(Parent K12)");
    expect(sponsorParentDesignation("Mentored Clinical Scientist Research Career Development Award (parent K08  Independent Clinical Trial Required)")).toBe("(parent K08 Independent Clinical Trial Required)");
    expect(sponsorParentDesignation("NIH Small Business Innovation Research (SBIR) Phase IIB Strategic Breakthrough Award (Parent [R44] Clinical Trial Optional)")).toBe("(Parent [R44] Clinical Trial Optional)");
  });

  it("is not any other use of the word", () => {
    expect(sponsorParentDesignation("Supporting parents of children with type 1 diabetes")).toBeNull();
    expect(sponsorParentDesignation("Islet biology (Parental cell lines)")).toBeNull();
    expect(sponsorParentDesignation("Rehabilitation Research and Training Center (RRTC): National Research Center for Parents with Disabilities")).toBeNull();
    expect(sponsorParentDesignation("Child Care Access Means Parents in School (CCAMPIS) 2026")).toBeNull();
    expect(sponsorParentDesignation(null)).toBeNull();
  });
});

describe("regression: targeted notices the old number rule called parent announcements", () => {
  it("covers the seven notices reported on 2026-12-25", () => {
    expect(TARGETED.map((c) => c.number)).toEqual(["PAR-25-338", "PAR-25-337", "PAR-26-040", "PAR-24-273", "PAR-25-297", "PAR-25-243", "PAR-27-072"]);
  });

  for (const c of TARGETED) {
    describe(`${c.number} · ${c.expected_note}`, () => {
      it("is not a parent announcement from its title and number, and is matched", () => {
        const stored = decideAnnouncementScope({ title: c.title }, null, NOW);
        expect(stored.announcement_scope).toBeNull();
        expect(isRoutinelyMatched(stored.announcement_scope)).toBe(true);
        expect(isParentScope({ title: c.title, scope: stored.announcement_scope })).toBe(false);
      });

      it("has a PA or PAR number, which is its series and says nothing of its scope", () => {
        expect(announcementSeries(c.number)).toBe("program_announcement");
        const cols = buildRdSignalColumns({ title: c.title, description: c.document, opportunity_number: c.number, agency: "National Institutes of Health" });
        expect(cols.rd_announcement_class).toBe("program_announcement");
      });

      it(`is stored as ${c.expected} once its text is read, with the sentence that shows it`, () => {
        const v = verifyScopeAssessment(reading(c), noticeOf(c), { now: NOW, reader: "test" });
        expect(v.ok).toBe(true);
        if (!v.ok) return;
        expect(v.stored.announcement_scope).toBe(c.expected);
        expect(v.stored.announcement_scope_basis).toBe("assessment");
        expect(v.stored.announcement_scope_evidence?.quote).toBe(READINGS[c.number]!.quote);
        expect(isRoutinelyMatched(v.stored.announcement_scope)).toBe(true);
        expect(isTargetedScope(v.stored.announcement_scope)).toBe(true);
        // The nightly step leaves a reading alone.
        expect(decideAnnouncementScope({ title: c.title }, v.stored, "2027-01-01T00:00:00.000Z")).toBe(v.stored);
      });

      it("stays matched even if a reading wrongly calls it a parent", () => {
        const v = verifyScopeAssessment(reading(c, { scope: "parent", targets: ["none"] }), noticeOf(c), { now: NOW, reader: "test" });
        expect(v.ok).toBe(true);
        if (!v.ok) return;
        expect(v.stored.announcement_scope).toBe("uncertain");
        expect(v.stored.announcement_scope_evidence?.proposed).toBe("parent");
        expect(v.stored.announcement_scope_evidence?.review).toMatch(/stays in matching/);
        expect(isRoutinelyMatched(v.stored.announcement_scope)).toBe(true);
      });
    });
  }
});

describe("regression: genuine parent announcements stay parents", () => {
  it("covers the four controls", () => {
    expect(PARENTS.map((c) => c.number)).toEqual(["PA-25-301", "PA-25-305", "PA-25-304", "PA-25-306"]);
  });

  for (const c of PARENTS) {
    it(`${c.number} · ${c.expected_note}: a parent by the sponsor's designation, and kept out of routine matching`, () => {
      const stored = decideAnnouncementScope({ title: c.title }, null, NOW);
      expect(stored.announcement_scope).toBe("parent");
      expect(stored.announcement_scope_basis).toBe("sponsor_designation");
      expect(stored.announcement_scope_reason).toContain(sponsorParentDesignation(c.title)!);
      expect(isRoutinelyMatched(stored.announcement_scope)).toBe(false);
      expect(isParentScope({ title: c.title, scope: stored.announcement_scope })).toBe(true);
      // Deciding again changes nothing, so the nightly step writes nothing.
      expect(decideAnnouncementScope({ title: c.title }, stored, "2027-01-01T00:00:00.000Z")).toBe(stored);
    });
  }

  it("a reading that agrees keeps its sentence and quotation, and the notice stays a parent", () => {
    const c = PARENTS[0]!;
    const v = verifyScopeAssessment({ id: c.number, scope: "parent", targets: ["none"], reason: "It supports a project in any area the investigator chooses within the institutes' missions, and names no topic of its own.", quote: "supports a discrete, specified, circumscribed project in areas representing the specific interests and competencies of the investigator(s)", confidence: "high" }, noticeOf(c), { now: NOW, reader: "test" });
    expect(v.ok && v.stored.announcement_scope).toBe("parent");
    // The designation is what makes it a parent; the reading is kept as evidence beside it.
    expect(v.ok && v.stored.announcement_scope_basis).toBe("sponsor_designation");
    expect(v.ok && v.stored.announcement_scope_evidence?.designation).toBe("(Parent R01 Clinical Trial Not Allowed)");
    expect(v.ok && v.stored.announcement_scope_evidence?.quote).toContain("discrete, specified, circumscribed project");
    expect(v.ok && v.stored.announcement_scope_evidence?.review).toBeUndefined();
    // The nightly rule leaves it exactly as stored.
    if (v.ok) expect(decideAnnouncementScope({ title: c.title }, v.stored, "2027-01-01T00:00:00.000Z")).toBe(v.stored);
  });

  it("a parent recorded from a reading alone is put back into matching, and its basis corrected where the sponsor designates it", () => {
    const c = PARENTS[0]!;
    const fromReading: StoredScope = { announcement_scope: "parent", announcement_scope_basis: "assessment", announcement_scope_reason: "The generic research project grant.", announcement_scope_evidence: { quote: "a discrete, specified, circumscribed project", targets: ["none"] }, announcement_scope_text_hash: "h", announcement_scope_at: NOW };
    const designated = decideAnnouncementScope({ title: c.title }, fromReading, NOW);
    expect(designated.announcement_scope).toBe("parent");
    expect(designated.announcement_scope_basis).toBe("sponsor_designation");
    expect(designated.announcement_scope_evidence?.quote).toBe("a discrete, specified, circumscribed project");
    const undesignated = decideAnnouncementScope({ title: "Research Project Grant (R01 Clinical Trial Not Allowed)" }, fromReading, NOW);
    expect(undesignated.announcement_scope).toBe("uncertain");
    expect(isRoutinelyMatched(undesignated.announcement_scope)).toBe(true);
    expect(undesignated.announcement_scope_evidence?.proposed).toBe("parent");
  });

  it("a reading that disagrees with the sponsor does not move it: it is kept a parent and put to a person", () => {
    const c = PARENTS[0]!;
    const v = verifyScopeAssessment({ id: c.number, scope: "broad_targeted", targets: ["research_stage"], reason: "The text was read as asking for a circumscribed project at a particular stage of research.", quote: "supports a discrete, specified, circumscribed project in areas representing the specific interests and competencies of the investigator(s)", confidence: "medium" }, noticeOf(c), { now: NOW, reader: "test" });
    expect(v.ok && v.stored.announcement_scope).toBe("parent");
    expect(v.ok && v.stored.announcement_scope_basis).toBe("sponsor_designation");
    expect(v.ok && v.stored.announcement_scope_evidence?.proposed).toBe("broad_targeted");
    expect(v.ok && v.stored.announcement_scope_evidence?.review).toMatch(/until a person decides/);
  });
});

describe("career development awards (owner's decision, 2026-12-25)", () => {
  // Titles as NIH writes them.
  const CAREER = [
    ["Mentored Research Scientist Development Award (Parent K01 - Independent Clinical Trial Required)", "K"],
    ["Mentored Clinical Scientist Research Career Development Award (Parent K08  Independent Clinical Trial Not Allowed)", "K"],
    ["NIH Pathway to Independence Award (Parent K99/R00 Independent Clinical Trial Not Allowed)", "K"],
    ["Institutional Mentored Career Development Award (Parent K12) (Clinical Trials Not Allowed)", "K"],
    ["Mentored Patient-Oriented Research Career Development Award (Parent K23 Independent Clinical Trial Required)", "K"],
    ["Midcareer Investigator Award in Patient-Oriented Research (Parent K24 Independent Clinical Trial Not Allowed)", "K"],
  ] as const;
  const GENERAL = [
    "NIH Research Project Grant (Parent R01 Clinical Trial Required)",
    "NIH Research Program Projects (Parent P01 Clinical Trial Optional)",
    "NIH Research Education Program - Research Experiences (Parent R25 - Clinical Trial Not Allowed)",
    "NIH, CDC and FDA Small Business Innovation Research Grant (Parent SBIR [R43/R44] Clinical Trial Optional)",
    "NIH Small Business Technology Transfer Grant (Parent STTR [R41/R42] Clinical Trial Optional)",
    "Change of Recipient Organization (Type 7 Parent Clinical Trial Optional)",
    "Administrative Supplements to Existing NIH Grants and Cooperative Agreements (Parent Admin Supp Clinical Trial Optional)",
    "Investigator-Focused Award (Parent R35)",
    // Fellowships and training grants are for trainees: they stay parents.
    "Ruth L. Kirschstein National Research Service Award (NRSA) Individual Predoctoral Fellowship (Parent F31)",
    "Ruth L. Kirschstein National Research Service Award (NRSA) Individual Postdoctoral Fellowship (Parent F32)",
    "Ruth L. Kirschstein National Research Service Award (NRSA) Individual Senior Fellowship (Parent F33)",
    "Predoctoral to Postdoctoral Transition Award (Parent F99/K00 - Clinical Trial Not Allowed)",
    "Ruth L. Kirschstein National Research Service Award (NRSA) Institutional Research Training Grant (Parent T32)",
    "Ruth L. Kirschstein National Research Service Award (NRSA) Short-Term Institutional Research Training Grant (Parent T35)",
  ];

  for (const [title, career] of CAREER) {
    it(`matches on eligibility: ${title.slice(title.indexOf("(Parent"))}`, () => {
      expect(sponsorDesignatedScope(title)).toMatchObject({ scope: "eligibility", career });
      const stored = decideAnnouncementScope({ title }, null, NOW);
      expect(stored.announcement_scope).toBe("eligibility");
      expect(stored.announcement_scope_basis).toBe("sponsor_designation");
      expect(stored.announcement_scope_reason).toMatch(/matched on eligibility/);
      expect(isRoutinelyMatched(stored.announcement_scope)).toBe(true);
      expect(isParentScope({ title, scope: stored.announcement_scope })).toBe(false);
      // A record with no stored scope reads the same way.
      expect(isParentScope({ title })).toBe(false);
      // Stable: a second night changes nothing.
      expect(decideAnnouncementScope({ title }, stored, "2027-01-01T00:00:00.000Z")).toBe(stored);
    });
  }

  it("leaves every other designated parent a parent", () => {
    for (const title of GENERAL) {
      expect(sponsorDesignatedScope(title)).toMatchObject({ scope: "parent", career: null });
      expect(decideAnnouncementScope({ title }, null, NOW).announcement_scope).toBe("parent");
    }
  });

  it("goes by the designation, not the number: a reissue under a new number is treated the same", () => {
    const title = "Mentored Patient-Oriented Research Career Development Award (Parent K23 Independent Clinical Trial Required)";
    // The number plays no part in the decision; only the title is passed.
    expect(decideAnnouncementScope({ title }, null, NOW).announcement_scope).toBe("eligibility");
    // An award code elsewhere in a title, without the sponsor's designation, decides nothing.
    expect(sponsorDesignatedScope("Clinician scientists in immunology (K08 Clinical Trial Not Allowed)")).toBeNull();
    expect(sponsorDesignatedScope("Training in parent K08 mentorship")).toBeNull();
  });

  it("moves a stored parent of this kind into matching on the next sync, keeping what a reading found", () => {
    const title = "Independent Scientist Award (Parent K02 - Independent Clinical Trial Not Allowed)";
    const asParent: StoredScope = { announcement_scope: "parent", announcement_scope_basis: "sponsor_designation", announcement_scope_reason: "Named a parent in its title.", announcement_scope_evidence: { designation: "(Parent K02 - Independent Clinical Trial Not Allowed)" }, announcement_scope_text_hash: "h", announcement_scope_at: NOW };
    const next = decideAnnouncementScope({ title }, asParent, "2027-01-01T00:00:00.000Z");
    expect(next.announcement_scope).toBe("eligibility");
    expect(next.announcement_scope_evidence?.designation).toBe("(Parent K02 - Independent Clinical Trial Not Allowed)");
    expect(next.announcement_scope_text_hash).toBe("h");
  });

  it("leaves a person's decision alone, in either direction", () => {
    const title = "Independent Scientist Award (Parent K02 - Independent Clinical Trial Required)";
    const keptOut: StoredScope = { announcement_scope: "parent", announcement_scope_basis: "reviewer", announcement_scope_reason: "A person decided this one stays a parent.", announcement_scope_evidence: null, announcement_scope_text_hash: null, announcement_scope_at: NOW };
    expect(decideAnnouncementScope({ title }, keptOut, "2027-01-01T00:00:00.000Z")).toBe(keptOut);
  });

  it("stores a reading of one as eligibility-driven by designation, and records a reading that proposed otherwise", () => {
    const notice = { id: "k", title: "Mentored Quantitative Research Development Award (Parent K25 Independent Clinical Trial Not Allowed)", document: "The purpose of this award is to attract to NIH-relevant research those investigators whose quantitative science and engineering research has thus far not been focused primarily on questions of health and disease.", textHash: "k1", read: "full_text" as const };
    const quote = "investigators whose quantitative science and engineering research has thus far not been focused primarily on questions of health and disease";
    const agrees = verifyScopeAssessment({ id: "k", scope: "eligibility", targets: ["career_stage", "investigator_characteristics"], reason: "A mentored award for quantitative scientists moving into health research; background decides who fits.", quote, confidence: "high" }, notice, { now: NOW, reader: "test" });
    expect(agrees.ok && agrees.stored.announcement_scope).toBe("eligibility");
    expect(agrees.ok && agrees.stored.announcement_scope_basis).toBe("sponsor_designation");
    expect(agrees.ok && agrees.stored.announcement_scope_evidence?.review).toBeUndefined();
    const differs = verifyScopeAssessment({ id: "k", scope: "parent", targets: ["none"], reason: "The text leaves the science to the applicant and names no research area of its own.", quote, confidence: "high" }, notice, { now: NOW, reader: "test" });
    expect(differs.ok && differs.stored.announcement_scope).toBe("eligibility");
    expect(differs.ok && differs.stored.announcement_scope_evidence?.proposed).toBe("parent");
    expect(differs.ok && differs.stored.announcement_scope_evidence?.review).toMatch(/matched on who may apply/);
  });
});

describe("nothing weaker than the sponsor's designation makes a parent", () => {
  it("not the number: a targeted notice under a parent's number is still not a parent, and a parent under an RFA number still is", () => {
    const targeted = TARGETED[0]!;
    const parent = PARENTS[0]!;
    expect(decideAnnouncementScope({ title: targeted.title }, null, NOW).announcement_scope).toBeNull();
    expect(buildRdSignalColumns({ title: targeted.title, description: "", opportunity_number: parent.number }).rd_announcement_class).toBe("program_announcement");
    expect(decideAnnouncementScope({ title: parent.title }, null, NOW).announcement_scope).toBe("parent");
    expect(buildRdSignalColumns({ title: parent.title, description: "", opportunity_number: "RFA-XX-27-001" }).rd_announcement_class).toBe("targeted_rfa");
  });

  it("not an activity code, standard dates, many institutes or the lack of a disease", () => {
    for (const title of [
      "Bioengineering Research Grants (BRG) (R01 Clinical Trial Optional)",
      "Exploratory/Developmental Bioengineering Research Grants (EBRG) (R21 Clinical Trial Optional)",
      "Collaborative Program Grant for Interdisciplinary Teams (RM1 Clinical Trial Optional)",
      "Academic Research Enhancement Award (AREA) for Undergraduate-Focused Institutions (R15 Clinical Trial Not Allowed)",
      "Feasibility Studies to Inform the Design of Future Clinical Trials (R34 Clinical Trial Required)",
      "NIH Research Project Grant (R01)",
      "Investigator-Initiated Research in Computational Genomics and Data Science (R01 Clinical Trial Not Allowed)",
    ]) {
      expect(decideAnnouncementScope({ title }, null, NOW).announcement_scope, title).toBeNull();
    }
  });

  it("the series is read from the number and never says parent", () => {
    expect(announcementSeries("PA-25-301")).toBe("program_announcement");
    expect(announcementSeries("PAR-25-338")).toBe("program_announcement");
    expect(announcementSeries("PAS-25-100")).toBe("program_announcement");
    expect(announcementSeries("RFA-DK-26-014")).toBe("targeted_rfa");
    expect(announcementSeries("NOT-OD-26-001")).toBe("nos");
    expect(announcementSeries("NSF 26-500")).toBe("other");
    expect(announcementSeries("")).toBe("unknown");
  });
});

describe("deciding what to store", () => {
  const assessed: StoredScope = { announcement_scope: "broad_targeted", announcement_scope_basis: "assessment", announcement_scope_reason: "Requires an academic and an industrial partner.", announcement_scope_evidence: { targets: ["collaboration"], quote: "at least one academic and one industrial organization", confidence: "high" }, announcement_scope_text_hash: "abc", announcement_scope_at: NOW };

  it("leaves a notice with no designation and no reading unclassified, which is matched", () => {
    expect(decideAnnouncementScope({ title: "Immune tolerance in type 1 diabetes (R01)" }, null, NOW)).toBe(UNASSESSED);
    expect(isRoutinelyMatched(null)).toBe(true);
  });

  it("keeps a person's decision whatever the title says", () => {
    const decided: StoredScope = { ...assessed, announcement_scope: "eligibility", announcement_scope_basis: "reviewer" };
    expect(decideAnnouncementScope({ title: "Mentored award (Parent K08 Independent Clinical Trial Required)" }, decided, NOW)).toBe(decided);
  });

  it("returns a notice to matching when its title loses the designation", () => {
    const parent = decideAnnouncementScope({ title: "NIH Research Project Grant (Parent R01 Clinical Trial Required)" }, null, NOW);
    const after = decideAnnouncementScope({ title: "NIH Research Project Grant (R01 Clinical Trial Required)" }, parent, "2027-02-01T00:00:00.000Z");
    expect(after.announcement_scope).toBeNull();
    expect(after.announcement_scope_basis).toBeNull();
  });

  it("makes a read notice a parent when the sponsor later designates it, and keeps what the reading found", () => {
    const after = decideAnnouncementScope({ title: "Something (Parent R03 Clinical Trial Not Allowed)" }, assessed, "2027-02-01T00:00:00.000Z");
    expect(after.announcement_scope).toBe("parent");
    expect(after.announcement_scope_basis).toBe("sponsor_designation");
    expect(after.announcement_scope_evidence?.quote).toBe(assessed.announcement_scope_evidence!.quote);
  });

  it("asks for a reading when there is none, or the text has changed, and never over a person's decision", () => {
    expect(needsAssessment(UNASSESSED, "abc")).toBe(true);
    expect(needsAssessment(assessed, "abc")).toBe(false);
    expect(needsAssessment(assessed, "changed")).toBe(true);
    expect(needsAssessment({ ...assessed, announcement_scope_basis: "reviewer" }, "changed")).toBe(false);
    // A parent by designation alone has not had its text read yet.
    expect(needsAssessment(decideAnnouncementScope({ title: "X (Parent R01)" }, null, NOW), "abc")).toBe(true);
  });

  it("reads a record with no stored scope by its title, and a stored scope as stored", () => {
    expect(isParentScope({ title: "NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)" })).toBe(true);
    expect(isParentScope({ title: "NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)", scope: null })).toBe(false);
    expect(isParentScope({ title: "A general vehicle a person confirmed", scope: "parent" })).toBe(true);
    expect(isParentScope({ title: "Immune tolerance in type 1 diabetes (R01)" })).toBe(false);
  });
});

describe("checking a reading", () => {
  const c = TARGETED[0]!;
  const notice = noticeOf(c);
  const opts = { now: NOW, reader: "test" };

  it("refuses a quotation that is not in the announcement", () => {
    const v = verifyScopeAssessment(reading(c, { quote: "Each partnership must include two academic organizations and no industrial partner at all." }), notice, opts);
    expect(v).toEqual({ ok: false, error: "Quotation is not in the announcement" });
  });

  it("refuses an elided or too-short quotation", () => {
    expect(verifyScopeAssessment(reading(c, { quote: "Each partnership should include ... one industrial organization." }), notice, opts)).toEqual({ ok: false, error: "Quotation is elided" });
    expect(verifyScopeAssessment(reading(c, { quote: "one industrial organization" }), notice, opts)).toEqual({ ok: false, error: "Quotation must be 6 to 60 words" });
  });

  it("forgives spacing, case and typographic quotes in a quotation", () => {
    expect(foldText("  “Older  adult”\u00A0—  aged 65 ")).toBe('"older adult" - aged 65');
    const v = verifyScopeAssessment(reading(c, { quote: "EACH partnership should   include at least one academic and one industrial organization." }), notice, opts);
    expect(v.ok).toBe(true);
  });

  it("refuses a class its own requirements contradict", () => {
    expect(verifyScopeAssessment(reading(c, { scope: "scientific" }), notice, opts)).toEqual({ ok: false, error: "Scientific without a disease, mechanism or question" });
    expect(verifyScopeAssessment(reading(c, { scope: "eligibility" }), notice, opts)).toEqual({ ok: false, error: "Eligibility-driven without a career stage, institution or investigator requirement" });
    expect(verifyScopeAssessment(reading(c, { scope: "parent" }), notice, opts)).toEqual({ ok: false, error: "A parent announcement names no requirement" });
    expect(verifyScopeAssessment(reading(c, { targets: ["none"] }), notice, opts)).toEqual({ ok: false, error: "No requirement named" });
    expect(verifyScopeAssessment(reading(c, { targets: ["budget" as ScopeTarget] }), notice, opts)).toEqual({ ok: false, error: "Unknown or missing targets" });
  });

  it("refuses an answer for another notice, or an unknown class", () => {
    expect(verifyScopeAssessment(reading(c, { id: "someone-else" }), notice, opts)).toEqual({ ok: false, error: "Wrong notice" });
    expect(verifyScopeAssessment(reading(c, { scope: "general" as AnnouncementScope }), notice, opts)).toEqual({ ok: false, error: 'Unknown class "general"' });
  });

  it("stores a low-confidence answer as uncertain, with what was proposed, and the notice stays matched", () => {
    const v = verifyScopeAssessment(reading(c, { confidence: "low" }), notice, opts);
    expect(v.ok && v.stored.announcement_scope).toBe("uncertain");
    expect(v.ok && v.stored.announcement_scope_evidence?.proposed).toBe("broad_targeted");
    expect(isRoutinelyMatched("uncertain")).toBe(true);
  });

  it("never stores a parent for an undesignated notice from a reading: that takes a person's decision", () => {
    const generic = { id: "g", title: "Research Project Grant", document: "This announcement supports investigator-initiated research in any area within the mission of the agency and names no topic of its own.", textHash: "g1", read: "full_text" as const };
    const answer = { id: "g", scope: "parent", targets: ["none"], reason: "The text leaves the science entirely to the applicant and names no area.", quote: "supports investigator-initiated research in any area within the mission of the agency", confidence: "high" };
    const held = verifyScopeAssessment(answer, generic, opts);
    expect(held.ok && held.stored.announcement_scope).toBe("uncertain");
    expect(held.ok && held.stored.announcement_scope_evidence?.proposed).toBe("parent");
    expect(held.ok && held.stored.announcement_scope_evidence?.review).toMatch(/until a person decides/);
  });
});

describe("the text a reading is made from", () => {
  const sections = [
    { part: 1, section: "overview", heading: "Components of Participating Organizations", text: "National Cancer Institute" },
    { part: 1, section: "overview", heading: "Funding Opportunity Purpose", text: "To translate technologies for diagnosis and treatment." },
    { part: 2, section: "I", heading: "Background and Research Objectives", text: "Each partnership should include at least one academic and one industrial organization." },
    { part: 2, section: "I", heading: "Non-Responsive Projects", text: "Basic discovery research is not responsive." },
    { part: 2, section: "II", heading: "Award Budget", text: "Budgets are not limited." },
    { part: 2, section: "III.1", heading: "Eligible Individuals (Program Director/Principal Investigator)", text: "Any individual with the skills, knowledge, and resources." },
    { part: 2, section: "V", heading: "Review criteria", text: "Significance and innovation." },
  ];
  const row = { id: "x", title: "Academic-Industrial Partnerships (R01)", opportunity_number: "PAR-25-338", agency: "National Institutes of Health", activity_code: "R01", description: "A short synopsis.", guide_sections: sections };

  it("is the purpose, the whole description and who may apply; never the budget, the review criteria or the list of institutes", () => {
    const d = scopeDocument(row);
    expect(d.read).toBe("full_text");
    expect(d.document).toContain("## Funding Opportunity Purpose");
    expect(d.document).toContain("## Background and Research Objectives");
    expect(d.document).toContain("## Non-Responsive Projects");
    expect(d.document).toContain("# Who may apply");
    expect(d.document).not.toContain("Award Budget");
    expect(d.document).not.toContain("Review criteria");
    expect(d.document).not.toContain("National Cancer Institute");
    expect(d.truncated).toBe(false);
  });

  it("falls back to the synopsis and says so", () => {
    const d = scopeDocument({ ...row, guide_sections: null, description: "<p>Supports&nbsp;research on islet biology.</p>" });
    expect(d.read).toBe("synopsis");
    expect(d.document).toContain("[Only the sponsor's synopsis is on file for this notice.]");
    expect(d.document).toContain("Supports research on islet biology.");
  });

  it("fingerprints the title and description, so a change to either asks for a new reading and a change elsewhere does not", () => {
    const base = scopeDocument(row).textHash;
    expect(scopeDocument({ ...row, guide_sections: sections.map((s) => (s.heading === "Award Budget" ? { ...s, text: "Budgets are limited to $500,000." } : s)) }).textHash).toBe(base);
    expect(scopeDocument({ ...row, guide_sections: sections.map((s) => (s.heading === "Non-Responsive Projects" ? { ...s, text: "Clinical trials are not responsive." } : s)) }).textHash).not.toBe(base);
    expect(scopeDocument({ ...row, title: "Academic-Industrial Partnerships (Parent R01)" }).textHash).not.toBe(base);
  });

  it("cuts a very long description at a stated point and still fingerprints all of it", () => {
    const long = [...sections.slice(0, 2), { part: 2, section: "I", heading: "Research Objectives", text: "Areas of interest. ".repeat(900) }, { part: 2, section: "I", heading: "IC-Specific Interests", text: "NCI is interested in imaging. ".repeat(100) }];
    const d = scopeDocument({ ...row, guide_sections: long });
    expect(d.truncated).toBe(true);
    expect(d.document).toContain("[The announcement's description continues beyond this point.]");
    const changedTail = scopeDocument({ ...row, guide_sections: [...long.slice(0, 3), { ...long[3]!, text: "NCI is interested in spectroscopy. ".repeat(100) }] });
    expect(changedTail.textHash).not.toBe(d.textHash);
  });
});
