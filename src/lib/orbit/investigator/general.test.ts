/**
 * NIH's general announcements, as an investigator's Opportunities lists
 * them. The titles are NIH's own for its parent announcements.
 */
import { describe, expect, it } from "vitest";
import { FIXTURE_EXTRAS } from "@/lib/orbit/fixtures/catalog";
import { awardName, generalDates, generalNotices, leftOutOfGeneral } from "@/lib/orbit/investigator/general";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";

const TODAY = "2026-12-31";
const [R01] = FIXTURE_EXTRAS.parents;
const notice = (n: number, title: string, more: Partial<CatalogNotice> = {}): CatalogNotice => ({ ...R01, id: `00000000-0000-4000-8000-0000000009${String(n).padStart(2, "0")}`, title, ...more });

describe("which parent announcements an investigator is shown", () => {
  it("keeps the awards for research of their own", () => {
    for (const title of [
      "NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)",
      "NIH Exploratory/Developmental Research Project Grant (Parent R21 Clinical Trial Required)",
      "NIH Small Research Grant Program (Parent R03 Clinical Trial Not Allowed)",
      "NIH Research Program Projects (Parent P01 Clinical Trial Optional)",
      "Investigator-Focused Award (Parent R35)",
      "NIH Support for Conferences and Scientific Meetings (Parent R13 Clinical Trial Not Allowed)",
      "NIH Research Education Program - Research Experiences (Parent R25 - Clinical Trial Not Allowed)",
      "Administrative Supplements to Existing NIH Grants and Cooperative Agreements (Parent Admin Supp Clinical Trial Optional)",
    ])
      expect(leftOutOfGeneral(title), title).toBeNull();
  });

  it("leaves out fellowships and training grants, changes to an existing award, and small business awards", () => {
    expect(leftOutOfGeneral("Ruth L. Kirschstein National Research Service Award (NRSA) Individual Predoctoral Fellowship (Parent F31)")).toBe("trainee");
    expect(leftOutOfGeneral("Predoctoral to Postdoctoral Transition Award (Parent F99/K00 - Clinical Trial Not Allowed)")).toBe("trainee");
    expect(leftOutOfGeneral("Ruth L. Kirschstein National Research Service Award (NRSA) Institutional Research Training Grant (Parent T32)")).toBe("trainee");
    expect(leftOutOfGeneral("Change of Recipient Organization (Type 7 Parent Clinical Trial Optional)")).toBe("existing_award");
    expect(leftOutOfGeneral("Successor-in-Interest (Type 6 Parent Clinical Trial Optional)")).toBe("existing_award");
    expect(leftOutOfGeneral("NIH Small Business Technology Transfer Grant (Parent STTR [R41/R42] Clinical Trial Optional)")).toBe("small_business");
    expect(leftOutOfGeneral("NIH, CDC and FDA Small Business Innovation Research Grant (Parent SBIR [R43/R44] Clinical Trial Optional)")).toBe("small_business");
    expect(leftOutOfGeneral("SBIR/STTR Commercialization Readiness Pilot (CRP) Program (Parent SB1 Clinical Trial Optional)")).toBe("small_business");
    expect(leftOutOfGeneral("Small Business Transition Grant for New Entrepreneurs (Parent R43/R44 Clinical Trial Optional)")).toBe("small_business");
  });

  it("reads the kind from the designation, and not from words elsewhere in the title", () => {
    expect(leftOutOfGeneral("Small business partnerships in type 1 diabetes training (Parent R01 Clinical Trial Not Allowed)")).toBeNull();
  });
});

describe("the list", () => {
  it("is the invented day's parent announcements without the small business one, the next date first and the undated last", () => {
    const list = generalNotices(FIXTURE_EXTRAS.parents, TODAY);
    expect(list.map((n) => n.code)).toEqual(["R01", "R01", "P01", "R21", "R03", "R13"]);
    expect(list.map((n) => n.due)).toEqual(["2027-02-05", "2027-02-05", "2027-02-12", "2027-02-16", "2027-02-16", null]);
  });

  it("holds only parent announcements that are not closed, each once", () => {
    const subject = notice(1, "Islet biology in type 1 diabetes (R01 Clinical Trial Optional)");
    const closed = notice(2, "NIH Research Project Grant (Parent R01 Basic Experimental Studies with Humans Required)", { bucket: "closed" });
    expect(generalNotices([subject, closed, R01, R01], TODAY).map((n) => n.id)).toEqual([R01.id]);
  });

  it("goes by the stored answer where there is one: a parent award matched on eligibility is not general", () => {
    const career = notice(3, "Mentored Clinical Scientist Research Career Development Award (Parent K08 Clinical Trial Not Allowed)", { scope: "eligibility" });
    const decided = notice(4, "A general call a person decided is a parent", { scope: "parent" });
    expect(generalNotices([career, decided], TODAY).map((n) => n.id)).toEqual([decided.id]);
  });

  it("lists a forecast by the day it is expected to open, and a date behind us as no date", () => {
    const forecast = notice(5, "NIH Specialized Center Grant (Parent P50)", { bucket: "forecasted", due: null, opens: "2027-01-11" });
    const stale = notice(6, "NIH Research Project Grant (Parent R01 Clinical Trial Required)", { due: "2026-10-05" });
    expect(generalNotices([stale, R01, forecast], TODAY).map((n) => n.id)).toEqual([forecast.id, R01.id, stale.id]);
  });
});

describe("the block of next dates", () => {
  it("groups the award types by day, the nearest first, each said once with its name and the days left", () => {
    const block = generalDates(FIXTURE_EXTRAS.parents, TODAY)!;
    expect(block.days.map((d) => `${d.said}: ${d.awards.map((a) => a.award).join(" ")}`)).toEqual(["Feb 5: R01", "Feb 12: P01", "Feb 16: R21 R03"]);
    expect(block.days.map((d) => d.when)).toEqual(["Fri · 36 days", "Fri · 43 days", "Tue · 47 days · two due"]);
    expect(block.days[0].awards).toEqual([{ award: "R01", name: "Research Project Grant", opens: false }]);
    expect(block.days.every((d) => d.more === 0)).toBe(true);
    // The undated one is in the list and not in the block.
    expect(block.total).toBe(6);
  });

  it("reads the award type from NIH's designation, says a forecast opens, and gives a far date its year", () => {
    const soon = notice(7, "NIH Specialized Center Grant (Parent P50)", { code: null, bucket: "forecasted", due: null, opens: "2027-01-11" });
    const far = notice(8, "Investigator-Focused Award (Parent R35)", { code: null, bucket: "forecasted", due: null, opens: "2027-12-06" });
    const supplement = notice(9, "Administrative Supplements to Existing NIH Grants and Cooperative Agreements (Parent Admin Supp Clinical Trial Optional)", { code: "Administrative", due: "2027-01-25" });
    const block = generalDates([far, supplement, soon], TODAY)!;
    expect(block.days).toEqual([
      { date: "2027-01-11", said: "Jan 11", left: 11, when: "Mon · 11 days", awards: [{ award: "P50", name: "Specialized Center Grant", opens: true }], more: 0 },
      { date: "2027-12-06", said: "Dec 6, 2027", left: 340, when: "Mon · 340 days", awards: [{ award: "R35", name: "Investigator-Focused Award", opens: true }], more: 0 },
    ]);
    expect(block.total).toBe(3);
  });

  it("says the three that share a day together, as the live list had them on 2026-12-31", () => {
    const live = [
      notice(30, "NIH Specialized Center Grant (Parent P50)", { code: "P50", due: "2027-01-11" }),
      notice(31, "NIH Collaborative International Research Project (Parent PF5 Clinical Trial Optional)", { code: "PF5", due: "2027-01-25" }),
      notice(32, "NIH Research Education Program - Research Experiences (Parent R25 - Clinical Trial Not Allowed)", { code: "R25", due: "2027-01-25" }),
      notice(33, "NIH Research Education Program - Courses, Curriculum & Methods (Parent R25 - Clinical Trial Not Allowed)", { code: "R25", due: "2027-01-25" }),
      notice(34, "NIH Research Program Projects (Parent P01 Clinical Trial Optional)", { code: "P01", due: "2027-01-25" }),
      notice(35, "NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)", { code: "R01", due: "2027-02-05" }),
      notice(36, "NIH Small Research Grant Program (Parent R03 Clinical Trial Not Allowed)", { code: "R03", due: "2027-02-16" }),
    ];
    const block = generalDates(live, TODAY)!;
    // Three days, so the fourth date is left to the list.
    expect(block.days.map((d) => d.when)).toEqual(["Mon · 11 days", "Mon · 25 days · three due", "Fri · 36 days"]);
    expect(block.days[1].awards.map((a) => `${a.award} ${a.name}`)).toEqual(["PF5 Collaborative International Research Project", "R25 Research Education Program", "P01 Research Program Projects"]);
    expect(block.total).toBe(7);
  });

  it("names at most four award types on a day and counts the rest, and is nothing where there is no general announcement", () => {
    const many = ["R01", "R03", "R13", "R21", "R25", "P01", "P50"].map((a, i) => notice(10 + i, `An award ${i} (Parent ${a})`, { code: a, due: "2027-02-10" }));
    const [day] = generalDates(many, TODAY)!.days;
    expect(day.awards.map((a) => a.award)).toEqual(["R01", "R03", "R13", "R21"]);
    expect(day.more).toBe(3);
    expect(day.when).toBe("Wed · 41 days · seven due");
    expect(generalDates(many, TODAY)!.total).toBe(7);
    expect(generalDates([notice(20, "Islet biology in type 1 diabetes (R01 Clinical Trial Optional)")], TODAY)).toBeNull();
  });

  it("reads an award's name from the title, and gives none where the title has no designation", () => {
    expect(awardName("NIH Exploratory/Developmental Research Project Grant (Parent R21 Clinical Trial Required)")).toBe("Exploratory/Developmental Research Project Grant");
    expect(awardName("NIH, CDC and FDA Small Business Innovation Research Grant (Parent SBIR [R43/R44] Clinical Trial Optional)")).toBe("Small Business Innovation Research Grant");
    expect(awardName("Islet biology in type 1 diabetes (R01 Clinical Trial Optional)")).toBeNull();
  });
});
