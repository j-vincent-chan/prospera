import { describe, expect, it } from "vitest";
import { isParentAnnouncement } from "@/lib/orbit/opportunities/parent";

describe("which notices are parent announcements", () => {
  it("goes by the title, as the stored results do", () => {
    expect(isParentAnnouncement("NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)")).toBe(true);
    expect(isParentAnnouncement("Research Project Grant (Type 2 Parent R01)")).toBe(true);
    expect(isParentAnnouncement("Mentored award (parent K08 Independent Clinical Trial Required)")).toBe(true);
  });

  it("is not fooled by the word elsewhere", () => {
    expect(isParentAnnouncement("Supporting parents of children with type 1 diabetes")).toBe(false);
    expect(isParentAnnouncement("Islet biology (Parental cell lines)")).toBe(false);
    expect(isParentAnnouncement("Immune tolerance in type 1 diabetes (R01)")).toBe(false);
    expect(isParentAnnouncement(null)).toBe(false);
  });
});
