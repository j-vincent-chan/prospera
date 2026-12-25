import { describe, expect, it } from "vitest";
import pages from "./__fixtures__/nsf-program-pages.json";
import { findingFor, nsfProgramPageUrl, readNsfProgramPage } from "./nsf-page-status";

// Excerpts saved from www.nsf.gov on 2026-12-24.
const read = (n: keyof typeof pages) => readNsfProgramPage(pages[n]);

describe("readNsfProgramPage", () => {
  it("reads each status NSF prints", () => {
    expect(read("25-502").status).toBe("waiting");
    expect(read("24-527").status).toBe("not_accepting");
    expect(read("24-540").status).toBe("archived");
    expect(read("24-573")).toEqual({ status: "open", guidelines: "24-573" });
  });
  it("reads a program description, which has no status heading", () => {
    expect(read("PD-98-1331").status).toBe("waiting");
  });
  it("does not guess when the page has no status", () => {
    expect(read("PD-18-7222").status).toBe("unknown");
    expect(readNsfProgramPage("").status).toBe("unknown");
    expect(readNsfProgramPage('<h2 class="program-due-dates__title">No upcoming due dates</h2><div class="program-due-dates__items">').status).toBe("unknown");
  });
  it("ignores the same words elsewhere on an open page", () => {
    const html = `<p>The sister program is not currently accepting proposals and is waiting for a new publication.</p>${pages["24-573"]}`;
    expect(readNsfProgramPage(html).status).toBe("open");
  });
  it("falls back to the status heading when there is no due-dates block", () => {
    expect(readNsfProgramPage('<div class="hero__program-application-details"><h2>Status: Archived</h2></div>').status).toBe("archived");
  });
});

describe("findingFor", () => {
  it("closes a notice NSF is not taking proposals for", () => {
    expect(findingFor(read("25-502"), "25-502")).toEqual({ finding: "closed", reason: "NSF's page says it is waiting for a new publication" });
    expect(findingFor(read("24-527"), "24-527")).toMatchObject({ finding: "closed" });
  });
  it("asks for a check when the page has moved on to a later solicitation", () => {
    expect(findingFor(read("23-612"), "23-612")).toEqual({ finding: "review", reason: "NSF's page now links newer guidelines, NSF 26-521" });
    expect(findingFor({ status: "open", guidelines: "00-123" }, "99-100")).toMatchObject({ finding: "review" });
  });
  it("leaves the current solicitation, an older link and a program description open", () => {
    expect(findingFor(read("23-612"), "26-521")).toBe("open");
    expect(findingFor(read("23-612"), "27-500")).toBe("open");
    expect(findingFor(read("PD-26-366Y"), "PD-26-366Y")).toBe("open");
  });
});

describe("nsfProgramPageUrl", () => {
  it("takes the solicitation tail off and keeps a numeric segment", () => {
    expect(nsfProgramPageUrl("https://www.nsf.gov/funding/opportunities/ca-sr/nsf25-502/solicitation")).toBe("https://www.nsf.gov/funding/opportunities/ca-sr");
    expect(nsfProgramPageUrl("https://www.nsf.gov/funding/opportunities/eps-wo/503341/nsf24-540/solicitation")).toBe("https://www.nsf.gov/funding/opportunities/eps-wo/503341");
    expect(nsfProgramPageUrl("http://www.nsf.gov/funding/pgm_summ.jsp?pims_id=506307")).toBe("https://www.nsf.gov/funding/pgm_summ.jsp?pims_id=506307");
  });
  it("refuses anything that is not NSF's", () => {
    for (const u of [null, "", "nonsense", "https://nsf.gov.example.com/x", "file://nsf.gov/etc/passwd"]) expect(nsfProgramPageUrl(u)).toBeNull();
  });
});
