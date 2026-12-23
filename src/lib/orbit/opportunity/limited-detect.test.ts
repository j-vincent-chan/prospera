import { describe, expect, it } from "vitest";
import { detectInstitutionLimit, findLimitSentence, sentencesOf } from "./limited-detect";

/** Every sentence here is invented. None is copied from a real notice. */
const LIMITS = [
  "Only one application per institution is allowed.",
  "Only one application per institution (normally identified by a unique entity identifier) is allowed.",
  "No more than two applications from each institution will be accepted.",
  "Each institution may submit only one application.",
  "Each institution may submit one concept note.",
  "An institution may submit only one letter of inquiry.",
  "An institution may nominate up to two candidates for this award.",
  "Institutions are limited to one nomination in each cycle.",
  "Each applicant organization may submit one letter of intent.",
  "An eligible university may not submit more than one proposal.",
  "The foundation accepts one nominee per institution.",
  "A maximum of three pre-proposals from any one organization will be reviewed.",
  "Only one application per school or college within a university will be accepted.",
  "This is a limited submission, and applicants should contact their research office.",
  "The sponsor will not accept more than one application per institution.",
];

const NOT_LIMITS = [
  // NIH's standard wording: the opposite of a limit.
  "Applicant organizations may submit more than one application, provided that each application is scientifically distinct.",
  "An institution may submit more than one application under this announcement.",
  // A limit for each person.
  "Only one application per PD/PI will be accepted.",
  "An investigator may submit only one application as principal investigator.",
  "Each institution may submit one application per investigator.",
  "No more than one application per applicant is allowed.",
  // A floor, not a limit.
  "Each institution must nominate at least two candidates.",
  // No number, no institution, or nothing submitted.
  "Each institution may submit an unlimited number of applications.",
  "Only one PD/PI may be designated on the application.",
  "The agency will not accept duplicate or highly overlapping applications under review at the same time.",
  "An individual may be supported by only one institutional training grant at a time.",
  "The institution must have one active award in the same area.",
  "Applications are limited to five years of support.",
  "This announcement is not a limited submission.",
  "Two reviewers from each institution will read the proposals.",
  "",
];

describe("findLimitSentence", () => {
  it.each(LIMITS)("finds a limit for each institution: %s", (sentence) => {
    expect(findLimitSentence(sentence)).toBe(sentence);
  });

  it.each(NOT_LIMITS)("finds no limit in: %s", (sentence) => {
    expect(findLimitSentence(sentence)).toBeNull();
  });

  it("returns that sentence alone, out of a paragraph", () => {
    const text = "Applications are due in March. Each institution may submit only one application. Awards run for two years.";
    expect(findLimitSentence(text)).toBe("Each institution may submit only one application.");
  });

  it("does not let a permission earlier in the text hide a limit later on", () => {
    const text = "Organizations may submit more than one application to the parent program.\nFor this special call, only one application per institution is allowed.";
    expect(findLimitSentence(text)).toBe("For this special call, only one application per institution is allowed.");
  });

  it("reads past a permission inside the same sentence only when a real limit follows", () => {
    expect(findLimitSentence("A university may join more than one proposal as a partner, but each university may submit only one proposal as the lead.")).toContain("may submit only one proposal");
    expect(findLimitSentence("A university may join more than one proposal as a partner.")).toBeNull();
  });

  it("matches whatever the case", () => {
    expect(findLimitSentence("ONLY ONE APPLICATION PER INSTITUTION IS ALLOWED.")).not.toBeNull();
  });

  it("cuts a very long sentence around the limit, on word boundaries", () => {
    const filler = "the program supports work on many topics across many fields of science and medicine ".repeat(6);
    const found = findLimitSentence(`Because ${filler}only one application per institution is allowed and ${filler}nothing else changes.`);
    expect(found).not.toBeNull();
    expect(found!.length).toBeLessThanOrEqual(330);
    expect(found).toContain("only one application per institution");
    expect(found!.startsWith("… ")).toBe(true);
    expect(found!.endsWith(" …")).toBe(true);
  });
});

describe("sentencesOf", () => {
  it("splits on sentence ends and line breaks, and not on an abbreviation", () => {
    expect(sentencesOf("Send one letter, e.g. by mail. Then wait.\nA new line.")).toEqual(["Send one letter, e.g. by mail.", "Then wait.", "A new line."]);
  });
});

describe("detectInstitutionLimit", () => {
  const sections = [
    { part: 1, section: "overview", heading: "Purpose", text: "This program supports studies of tissue repair." },
    { part: 2, section: "IV", heading: "Application and Submission", text: "Applications must follow the standard format.\nInstitutions are limited to one nomination in each cycle." },
    { part: 2, section: "III", heading: "Eligibility Information", text: "Higher education institutions may apply.\nOnly one application per institution is allowed." },
  ];

  it("reads eligibility before the other sections, and says where the sentence came from", () => {
    expect(detectInstitutionLimit({ sections, summary: null })).toEqual({ sentence: "Only one application per institution is allowed.", source: "notice", heading: "Eligibility Information" });
  });

  it("reads the other sections when eligibility says nothing", () => {
    expect(detectInstitutionLimit({ sections: sections.slice(0, 2), summary: null })).toEqual({ sentence: "Institutions are limited to one nomination in each cycle.", source: "notice", heading: "Application and Submission" });
  });

  it("falls back to the summary, and only then", () => {
    expect(detectInstitutionLimit({ sections: sections.slice(0, 1), summary: "Each university may nominate one candidate." })).toEqual({ sentence: "Each university may nominate one candidate.", source: "summary", heading: null });
    expect(detectInstitutionLimit({ sections, summary: "Each university may nominate one candidate." })?.source).toBe("notice");
  });

  it("is null when nothing states a limit", () => {
    expect(detectInstitutionLimit({ sections: sections.slice(0, 1), summary: "Organizations may submit more than one application." })).toBeNull();
    expect(detectInstitutionLimit({ sections: null, summary: null })).toBeNull();
  });

  it("survives a column that holds something else", () => {
    expect(detectInstitutionLimit({ sections: "not sections", summary: null })).toBeNull();
    expect(detectInstitutionLimit({ sections: [null, 4, { text: 7 }, { section: "III", text: "Only one application per institution is allowed." }], summary: null })?.heading).toBeNull();
  });
});
