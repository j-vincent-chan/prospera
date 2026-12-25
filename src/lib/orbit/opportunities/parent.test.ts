import { describe, expect, it } from "vitest";
import { isParentAnnouncement } from "@/lib/orbit/opportunities/parent";

describe("which notices are parent announcements", () => {
  it("goes by the sponsor's designation in the title where a record carries no stored scope", () => {
    expect(isParentAnnouncement("NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)")).toBe(true);
    expect(isParentAnnouncement("Research Project Grant (Type 2 Parent R01)")).toBe(true);
    expect(isParentAnnouncement("NIH Research Program Projects (parent P01 Clinical Trial Optional)")).toBe(true);
  });

  it("does not count a career development award, which is matched on eligibility", () => {
    expect(isParentAnnouncement("Mentored award (Parent K08 Independent Clinical Trial Required)")).toBe(false);
    expect(isParentAnnouncement("NIH Pathway to Independence Award (Parent K99/R00 Independent Clinical Trial Not Allowed)")).toBe(false);
  });

  it("counts a fellowship or a training grant, which are for trainees", () => {
    expect(isParentAnnouncement("Individual Postdoctoral Fellowship (Parent F32)")).toBe(true);
    expect(isParentAnnouncement("Predoctoral to Postdoctoral Transition Award (Parent F99/K00 - Clinical Trial Not Allowed)")).toBe(true);
    expect(isParentAnnouncement("Institutional Research Training Grant (Parent T32)")).toBe(true);
    expect(isParentAnnouncement("Short-Term Institutional Research Training Grant (Parent T35)")).toBe(true);
  });

  it("is not fooled by the word elsewhere", () => {
    expect(isParentAnnouncement("Supporting parents of children with type 1 diabetes")).toBe(false);
    expect(isParentAnnouncement("Islet biology (Parental cell lines)")).toBe(false);
    expect(isParentAnnouncement("Immune tolerance in type 1 diabetes (R01)")).toBe(false);
    expect(isParentAnnouncement(null)).toBe(false);
  });

  it("goes by the stored scope wherever there is one, as the stored results do", () => {
    // A program announcement with a subject of its own is not a parent, whatever its number.
    expect(isParentAnnouncement("Bioengineering Research Grants (BRG) (R01 Clinical Trial Optional)", "broad_targeted")).toBe(false);
    expect(isParentAnnouncement("NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)", "parent")).toBe(true);
    // A person's decision either way is what shows.
    expect(isParentAnnouncement("A general award a person confirmed as a parent", "parent")).toBe(true);
    expect(isParentAnnouncement("Mentored award (Parent K08 Independent Clinical Trial Required)", "eligibility")).toBe(false);
    // Stored and not yet classified is not a parent: the screens and the stored results never disagree.
    expect(isParentAnnouncement("NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)", null)).toBe(false);
  });
});
