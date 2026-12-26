import { describe, expect, it } from "vitest";
import { aboutOf, aboutStatus, applicantWords } from "@/lib/orbit/opportunity/about";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";

const TODAY = "2026-12-21";
const notice = (over: Partial<CatalogNotice> = {}): CatalogNotice => ({ id: "n", title: "Immune tolerance in type 1 diabetes", funder: "NIH", ics: ["NIDDK"], number: "RFA-DK-27-001", code: "R01", mechanism: "Research Project Grant", bucket: "open", due: "2027-02-16", dueNote: null, ceiling: 500_000, loi: null, early: false, trial: "not_allowed", ...over });
const group = (a: ReturnType<typeof aboutOf>, heading: string) => Object.fromEntries(a.groups.find((g) => g.heading === heading)!.items.map((i) => [i.label, i.value]));

describe("whether the notice can be applied to", () => {
  it("says nothing more about an open notice", () => {
    expect(aboutStatus(notice(), {}, TODAY)).toEqual({ word: "Open", tone: "open", note: null });
  });
  it("says a closed notice is closed, when, and that nothing can be sent in", () => {
    expect(aboutStatus(notice({ bucket: "closed", due: null, dueNote: "Closed Sep 3" }), {}, TODAY)).toEqual({ word: "Closed", tone: "closed", note: "Closed Sep 3. Applications are no longer accepted, and closed notices are not read against anyone." });
    expect(aboutStatus(notice({ bucket: "closed", due: null, dueNote: null }), { closeDate: "2026-09-03" }, TODAY).note).toBe("Closed Sep 3. Applications are no longer accepted, and closed notices are not read against anyone.");
    expect(aboutStatus(notice({ bucket: "closed", due: null, dueNote: null }), {}, TODAY).note).toBe("This notice is closed. Applications are no longer accepted, and closed notices are not read against anyone.");
  });
  it("keeps the sponsor's word apart from Prospera's reading when the sponsor still lists it as open", () => {
    const s = aboutStatus(notice({ bucket: "closed", due: null, source: "open", standing: "not_actionable", reason: "every listed date has passed" }), {}, TODAY);
    expect(s.word).toBe("Closed");
    expect(s.note).toBe("The sponsor lists this notice as open, but nothing can be sent in now: every listed date has passed.");
  });
  it("says a forecast is not open yet, and when it is expected", () => {
    expect(aboutStatus(notice({ bucket: "forecasted", due: null, opens: "2027-03-01" }), {}, TODAY)).toEqual({ word: "Forecast", tone: "forecast", note: "Not open yet. The sponsor expects to post it around Mar 1. There is no deadline until it opens." });
    expect(aboutStatus(notice({ bucket: "forecasted", due: null }), {}, TODAY).note).toContain("given no opening date");
  });
});

describe("the notice's facts, in groups", () => {
  const a = aboutOf(notice(), "A short summary.", "A short summary.", { postedDate: "2026-10-06", openDate: "2027-01-16", earliestStart: "2027-12-01", expirationDate: "2029-01-08", applicantTypes: "Institutions of higher education, nonprofits", awardFloor: 100_000, expectedAwards: 6, clinicalTrialNote: "Mechanistic studies only" }, TODAY);

  it("names the funder, the institute, the award type and the notice number", () => {
    expect(group(a, "Funder")).toEqual({ Sponsor: "NIH", Institute: "NIDDK", "Award type": "R01 · Research Project Grant", "Notice number": "RFA-DK-27-001" });
  });
  it("gives the amount as a range, says what the figure does not tell, and how many awards are expected", () => {
    expect(group(a, "Award")).toEqual({ Amount: "$100,000 to $500,000", "": "The notice does not say whether this is for a year or for the whole award.", "Expected awards": "6" });
  });
  it("says who can apply, and the trial rule with the notice's own note", () => {
    expect(group(a, "Who can apply")).toEqual({ "Eligible applicants": "Institutions of higher education, nonprofits", "Clinical trials": "Not allowed. Mechanistic studies only" });
  });
  it("lists the dates on file, with the days to the next one", () => {
    expect(group(a, "Key dates")).toEqual({ Posted: "Oct 6", Opens: "Jan 16", "Next due": "Feb 16 · in 57 days", "Earliest start": "Dec 1, 2027", Expires: "Jan 8, 2029" });
    expect(group(aboutOf(notice(), null, null, { openDate: "2026-11-16" }, TODAY), "Key dates")).toEqual({ Opened: "Nov 16", "Next due": "Feb 16 · in 57 days" });
  });
  it("says so where a fact that matters is not on file, and leaves out the rest", () => {
    const bare = aboutOf(notice({ ceiling: null, ics: [], mechanism: null, number: null, due: null, dueNote: "Due dates not yet published", trial: "unknown" }), null, null, null, TODAY);
    expect(group(bare, "Award")).toEqual({ Amount: "Not listed" });
    expect(group(bare, "Who can apply")).toEqual({ "Eligible applicants": "Not listed" });
    expect(group(bare, "Key dates")).toEqual({ "Next due": "Due dates not yet published" });
    expect(group(bare, "Funder")).toEqual({ Sponsor: "NIH", "Award type": "R01" });
  });
  it("gives a forecast no deadline, and a closed notice the day it closed", () => {
    expect(group(aboutOf(notice({ bucket: "forecasted", due: null, opens: "2027-03-01" }), null, null, {}, TODAY), "Key dates")).toEqual({ "Expected to open": "Mar 1", "Next due": "None until it opens" });
    expect(group(aboutOf(notice({ bucket: "closed", due: null, dueNote: "Closed Sep 3" }), null, null, { closeDate: "2026-09-03", expirationDate: "2026-10-03" }, TODAY), "Key dates")).toEqual({ Closed: "Sep 3", Expired: "Oct 3" });
  });
  it("offers the full summary only when there is more of it than the page already shows", () => {
    expect(a.summary).toBeNull();
    const long = `${"A sentence about the science. ".repeat(20)}`.trim();
    expect(aboutOf(notice(), long, "A sentence about the science.", {}, TODAY).summary).toBe(long);
  });
});

describe("who may apply, in words", () => {
  it("turns the feed's codes into words, universities first", () => {
    expect(applicantWords("county_governments, public_and_state_institutions_of_higher_education, other, small_businesses")).toBe("Public and state universities, county governments, small businesses, others the notice names");
  });
  it("says a code it does not know plainly, and leaves the sponsor's own words alone", () => {
    expect(applicantWords("tribal_colleges, state_governments")).toBe("State governments, tribal colleges");
    expect(applicantWords("Institutions of higher education, nonprofits")).toBe("Institutions of higher education, nonprofits");
    expect(applicantWords("  ")).toBeNull();
  });
});
