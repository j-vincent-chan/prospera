import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseGuideSections } from "@/lib/ingestion/nih-guide/parse";
import { readNotice } from "@/lib/orbit/opportunity/notice-reading";

const real = (file: string) => readNotice(parseGuideSections(readFileSync(join(process.cwd(), "src/lib/ingestion/nih-guide/__fixtures__", file), "utf8")))!;
const s = (section: string, heading: string, text: string) => ({ part: 2, section, heading, text });

describe("what real NIH notices say", () => {
  it("reads no limit on the budget, and the longest project period", () => {
    const r = real("PA-25-303.html");
    expect(r.budget).toMatchObject({ unlimited: true, cap: null });
    expect(r.period?.years).toBe(5);
    expect(r).toMatchObject({ anyLead: true, several: true, turnedAway: [] });
  });
  it("takes the longest period where a sentence names two", () => {
    expect(real("PAR-27-064-Full-Announcement.html").period?.years).toBe(7);
  });
  it("reads a cap, and years written as a word", () => {
    const r = real("RFA-CA-27-020-Full-Announcement.html");
    expect(r.budget).toMatchObject({ unlimited: false, cap: "$600,000" });
    expect(r.period?.years).toBe(5);
  });
  it("gives the higher of two caps with the whole rule beside it, and does not say any stage may lead", () => {
    const r = real("PAR-27-026.html");
    expect(r.budget?.cap).toBe("$700,000");
    expect(r.budget?.sentence).toContain("$375,000");
    expect(r.anyLead).toBe(false);
  });
  it("lists what is turned away in the notice's words, and stops at the next list", () => {
    const { turnedAway } = real("RFA-CA-27-020-Full-Announcement.html");
    expect(turnedAway).toHaveLength(4);
    expect(turnedAway[2]).toBe("Projects that are exploratory or that represent early-stage technology development");
  });
  it("shows no items from a list inside a list, whose lines cannot be told apart, and says there are some", () => {
    expect(real("PAR-27-064-Full-Announcement.html")).toMatchObject({ turnedAway: [], turnedAwayMore: true });
  });
});

describe("the notice's own sentence on who may lead", () => {
  const at = (text: string, heading = "Eligible Individuals (Program Director/Principal Investigator)") => readNotice([{ part: 2, section: "III.1", heading, text }])?.leadWords ?? null;
  it("is given whole, and only where a sentence speaks of the lead", () => {
    const words = "The Program Director must hold a full-time faculty appointment at the applicant organization.";
    expect(at(`Read this section first.\n${words}`)).toBe(words);
    expect(at("Higher education institutions may apply for this award from this office.")).toBeNull();
    expect(readNotice(null)).toBeNull();
  });
});

describe("what it will not guess", () => {
  it("is null with no sectioned text", () => {
    for (const v of [null, undefined, "text", [], [{ heading: "x" }]]) expect(readNotice(v)).toBeNull();
  });
  it("leaves a fact out where the row does not state it", () => {
    const r = readNotice([s("II", "Award Budget", "Budgets should reflect the work."), s("II", "Award Project Period", "See Section IV.")])!;
    expect(r).toMatchObject({ budget: null, period: null, anyLead: false, several: false, domesticOnly: false, turnedAway: [], topics: [] });
  });
  it("does not read a total set aside for the program as a cap on one budget", () => {
    expect(readNotice([s("II", "Funds Available and Anticipated Number of Awards", "NCI intends to commit $2,600,000 in FY 2027.")])!.budget).toBeNull();
  });
  it("finds a turned-away list inside the research section, and leaves background out of the topics", () => {
    const r = readNotice([s("I", "Background", "Many older adults receive care that was not designed for them."), s("I", "Care coordination", "Studies should find where care breaks down between settings.\nThe following will not be reviewed:\n- Studies that use only one level of influence\n- Exclusively qualitative research")])!;
    expect(r.topics.map((t) => t.heading)).toEqual(["Care coordination"]);
    expect(r.turnedAway).toEqual(["Studies that use only one level of influence", "Exclusively qualitative research"]);
  });
});
