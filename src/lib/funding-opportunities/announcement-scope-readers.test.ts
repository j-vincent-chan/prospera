import { describe, expect, it } from "vitest";
import { buildPiDecisionBrief } from "./funding-opportunity-pi-brief";
import { applyRdFiltersToFundingQuery, parseRdListFilters } from "./rd-list-filters";

/** A query that records the filters put on it. */
function recorder() {
  const calls: string[] = [];
  const q = {
    calls,
    in: (col: string, values: string[]) => (calls.push(`in ${col} ${values.join("|")}`), q),
    eq: (col: string, value: string) => (calls.push(`eq ${col} ${value}`), q),
    or: (expr: string) => (calls.push(`or ${expr}`), q),
    overlaps: (col: string, values: string[]) => (calls.push(`overlaps ${col} ${values.join("|")}`), q),
  };
  return q;
}

describe("the classic label", () => {
  const brief = (over: Record<string, unknown>) => buildPiDecisionBrief({ title: "Bioengineering Research Grants (BRG) (R01 Clinical Trial Optional)", opportunity_number: "PAR-27-072", ...over } as never, "open", new Date("2026-12-25")).announcementLabel;

  it("no longer calls a PA or PAR number a parent announcement", () => {
    expect(brief({ rd_announcement_class: "program_announcement", announcement_scope: "broad_targeted" })).toBe("Broad but targeted · Program announcement (PA/PAR)");
    // A row still carrying the old stored value reads the same way.
    expect(brief({ rd_announcement_class: "parent_notice", announcement_scope: null })).toBe("Program announcement (PA/PAR)");
    expect(brief({ rd_announcement_class: "parent_notice", announcement_scope: "scientific" })).toBe("Scientifically targeted · Program announcement (PA/PAR)");
  });

  it("calls a notice a parent announcement when its stored scope says so", () => {
    expect(brief({ title: "NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)", opportunity_number: "PA-25-301", rd_announcement_class: "program_announcement", announcement_scope: "parent" })).toBe("Parent announcement");
  });

  it("reads a row from before the scope column by the sponsor's designation", () => {
    expect(brief({ title: "NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)", opportunity_number: "PA-25-301", rd_announcement_class: "parent_notice" })).toBe("Parent announcement");
    expect(brief({ rd_announcement_class: "parent_notice" })).toBe("Program announcement (PA/PAR)");
  });

  it("does not call a career development award a parent on a row from before the scope column", () => {
    expect(brief({ title: "Mentored Clinical Scientist Research Career Development Award (Parent K08 Independent Clinical Trial Required)", opportunity_number: "PA-24-181", rd_announcement_class: "program_announcement" })).toBe("Program announcement (PA/PAR)");
    expect(brief({ title: "Mentored Clinical Scientist Research Career Development Award (Parent K08 Independent Clinical Trial Required)", opportunity_number: "PA-24-181", rd_announcement_class: "program_announcement", announcement_scope: "eligibility" })).toBe("Eligibility-driven · Program announcement (PA/PAR)");
  });

  it("names the other series as before", () => {
    expect(brief({ opportunity_number: "RFA-DK-27-001", rd_announcement_class: "targeted_rfa", announcement_scope: "scientific" })).toBe("Scientifically targeted · Request for applications (RFA)");
    expect(brief({ opportunity_number: "NOT-OD-27-001", rd_announcement_class: "nos", announcement_scope: null })).toBe("Notice of special interest");
  });
});

describe("the classic announcement filter", () => {
  const filtered = (ann: string[]) => applyRdFiltersToFundingQuery(recorder(), parseRdListFilters({ ann })).calls;

  it("selects parent announcements by stored scope, not by number", () => {
    expect(filtered(["parent_notice"])).toEqual(["eq announcement_scope parent"]);
  });

  it("selects a number series by the series", () => {
    expect(filtered(["program_announcement"])).toEqual(["in rd_announcement_class program_announcement"]);
    expect(filtered(["targeted_rfa", "nos"])).toEqual(["in rd_announcement_class targeted_rfa|nos"]);
  });

  it("takes either when both are asked for", () => {
    expect(filtered(["parent_notice", "targeted_rfa"])).toEqual(["or announcement_scope.eq.parent,rd_announcement_class.in.(targeted_rfa)"]);
  });
});
