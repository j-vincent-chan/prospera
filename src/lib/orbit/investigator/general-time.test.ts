/**
 * NIH's general announcements as marks on the chart of a person's time.
 * The titles are NIH's own for its parent announcements.
 */
import { describe, expect, it } from "vitest";
import { FIXTURE_EXTRAS } from "@/lib/orbit/fixtures/catalog";
import { buildGeneralTime, GENERAL_TIME_SAID } from "@/lib/orbit/investigator/general-time";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";

const TODAY = "2026-12-31";
const [R01] = FIXTURE_EXTRAS.parents;
const notice = (n: number, title: string, more: Partial<CatalogNotice> = {}): CatalogNotice => ({ ...R01, id: `00000000-0000-4000-8000-0000000008${String(n).padStart(2, "0")}`, title, ...more });

describe("NIH's general dates on the chart", () => {
  it("is one mark for each day, named by the award types due then, and leads to the list of them", () => {
    const marks = buildGeneralTime(FIXTURE_EXTRAS.parents, TODAY);
    expect(marks.map((m) => [m.due, m.mark])).toEqual([
      ["2027-02-05", "R01"],
      ["2027-02-12", "P01"],
      ["2027-02-16", "R21 · R03"],
    ]);
    expect(marks.every((m) => m.lane === "general" && m.kind === "general" && m.start === null && !m.short)).toBe(true);
    expect(marks.every((m) => m.href === "/orbit/me/opportunities?view=all&list=general")).toBe(true);
    expect(marks[0]).toMatchObject({ title: "NIH’s general announcement for the R01", sub: "Due Feb 5", head: "Due February 5", said: GENERAL_TIME_SAID });
    expect(marks[2]!.title).toBe("NIH’s general announcements for the R21 and R03");
    // Nothing on a mark is about the person: no days left, no day to start.
    expect(marks.map((m) => `${m.sub} ${m.head} ${m.said}`).join(" ")).not.toMatch(/working day|start by|you have/i);
  });

  it("leads to the pages of whoever is being looked at", () => {
    expect(buildGeneralTime(FIXTURE_EXTRAS.parents, TODAY, "abc")[0]!.href).toContain("abc");
  });

  it("says a forecast is expected to open, apart from what is due the same day, and gives a far date its year", () => {
    const opens = notice(1, "NIH Specialized Center Grant (Parent P50)", { code: null, bucket: "forecasted", due: null, opens: "2027-02-05" });
    const far = notice(2, "Investigator-Focused Award (Parent R35)", { code: null, bucket: "forecasted", due: null, opens: "2027-12-06" });
    const marks = buildGeneralTime([far, opens, R01], TODAY);
    expect(marks.map((m) => [m.id, m.mark, m.sub, m.head])).toEqual([
      ["general:2027-02-05:due", "R01", "Due Feb 5", "Due February 5"],
      ["general:2027-02-05:opens", "P50", "Expected to open Feb 5", "Expected to open February 5"],
      ["general:2027-12-06:opens", "R35", "Expected to open Dec 6, 2027", "Expected to open December 6, 2027"],
    ]);
  });

  it("leaves off what has no date ahead or no award type, what is not a general announcement, and the kinds the list leaves out", () => {
    const stale = notice(3, "NIH Research Project Grant (Parent R01 Clinical Trial Required)", { due: "2026-10-05" });
    const supplement = notice(4, "Administrative Supplements to Existing NIH Grants and Cooperative Agreements (Parent Admin Supp Clinical Trial Optional)", { code: "Administrative", due: "2027-01-25" });
    const subject = notice(5, "Islet biology in type 1 diabetes (R01 Clinical Trial Optional)", { due: "2027-02-05" });
    const fellowship = notice(6, "Ruth L. Kirschstein National Research Service Award (NRSA) Individual Predoctoral Fellowship (Parent F31)", { code: "F31", due: "2027-04-08" });
    const career = notice(7, "Mentored Clinical Scientist Research Career Development Award (Parent K08 Clinical Trial Not Allowed)", { code: "K08", scope: "eligibility", due: "2027-02-12" });
    expect(buildGeneralTime([stale, supplement, subject, fellowship, career], TODAY)).toEqual([]);
  });

  it("names three award types on a mark and counts the rest, each type once", () => {
    const same = ["R01", "R01", "R03", "R13", "R21", "R25"].map((a, i) => notice(10 + i, `An award ${i} (Parent ${a})`, { code: a, due: "2027-02-05" }));
    const [m] = buildGeneralTime(same, TODAY);
    expect(m!.mark).toBe("R01 · R03 · R13 +2");
    expect(m!.title).toBe("NIH’s general announcements for the R01, R03, R13, R21 and R25");
  });
});
