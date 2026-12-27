import { describe, expect, it } from "vitest";
import { normalizeEmail, parseEmail, parseEmailList } from "@/lib/beta/email";

describe("reading an email address", () => {
  it("keeps what was typed for display and lower-cases the key", () => {
    expect(parseEmail("  Ada.Lovelace@UCSF.edu ")).toEqual({ ok: true, email: "Ada.Lovelace@UCSF.edu", normalized: "ada.lovelace@ucsf.edu" });
    expect(normalizeEmail(" A@B.org ")).toBe("a@b.org");
  });
  it("takes any institution, not only UCSF", () => {
    for (const email of ["a@ucsf.edu", "b@stanford.edu", "c@example.co.uk", "d+tag@lab.org"]) expect(parseEmail(email).ok, email).toBe(true);
  });
  it("refuses nothing, a non-address, an over-long one, and anything that is not text", () => {
    for (const bad of ["", "   ", "ada", "ada@", "@ucsf.edu", "ada@ucsf", `${"a".repeat(250)}@ucsf.edu`, null, undefined, 42, { email: "a@b.org" }]) expect(parseEmail(bad), JSON.stringify(bad)).toEqual({ ok: false });
  });
  it("refuses two addresses in one, and a line break, which could add a recipient to a mail header", () => {
    for (const bad of ["a@b.org, c@d.org", "a@b.org\nBcc: c@d.org", "a@b.org;c@d.org", "Ada <a@b.org>", 'a"b@c.org']) expect(parseEmail(bad), bad).toEqual({ ok: false });
  });
});

describe("reading a pasted list", () => {
  it("splits on commas, semicolons, spaces and lines; drops repeats; sets the bad ones aside", () => {
    expect(parseEmailList("Ada@ucsf.edu, grace@example.org;\n ada@UCSF.edu  nonsense  linus@lab.org")).toEqual({
      emails: [
        { email: "Ada@ucsf.edu", normalized: "ada@ucsf.edu" },
        { email: "grace@example.org", normalized: "grace@example.org" },
        { email: "linus@lab.org", normalized: "linus@lab.org" },
      ],
      invalid: ["nonsense"],
    });
    expect(parseEmailList("  \n ")).toEqual({ emails: [], invalid: [] });
  });
});
