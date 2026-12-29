import { describe, expect, it } from "vitest";
import { askDraft, campusBlock, isIsoDay, LSP, mailtoHref, reportedDueError, type CampusCheck, type CampusInput } from "./campus";

const TODAY = "2026-12-21";
const base: CampusInput = { overlay: null, check: null, finding: null, sponsor: { date: "2027-01-19", letter: true }, peopleAsked: false, viewerId: "me", today: TODAY, calendar: "ucsf" };
const check = (over: Partial<CampusCheck>): CampusCheck => ({ state: "asked", reportedDue: null, note: null, updatedBy: "me", updatedByName: "Alex Rivera", updatedAt: "2026-12-18T17:00:00Z", ...over });
const finding = { sentence: "Only one application per institution is allowed.", source: "notice" as const, heading: "Eligibility Information" };

describe("campusBlock", () => {
  it("has nothing to say about a notice nobody calls limited", () => {
    expect(campusBlock(base)).toEqual({ block: null, dismissed: null, stamp: null });
  });

  it("quotes the notice's own sentence when that is all there is, and offers Not limited", () => {
    const { block } = campusBlock({ ...base, finding });
    expect(block?.basis).toBe("notice");
    expect(block?.step).toBe("not_asked");
    expect(block?.eyebrow).toBe("May be a limited submission");
    expect(block?.headline).toBe("Campus has not been asked yet.");
    expect(block?.quote).toEqual(finding);
    expect(block?.canDismiss).toBe(true);
    expect(block?.canAsk).toBe(true);
    expect(block?.record).toBe("Record what they said");
    expect(block?.canClear).toBe(false);
    expect(block?.progress.map((p) => p.done)).toEqual([false, false, false]);
  });

  it("says who marked it not limited, and shows no block", () => {
    const r = campusBlock({ ...base, finding, check: check({ state: "not_limited", updatedBy: "someone", updatedByName: "Sam Ortiz" }) });
    expect(r.block).toBeNull();
    expect(r.dismissed).toBe("Marked as not a limited submission by Sam Ortiz, Dec 18.");
    expect(r.stamp).toBe("2026-12-18T17:00:00Z");
  });

  it("waits, once the program has been asked", () => {
    const { block } = campusBlock({ ...base, check: check({}) });
    expect(block?.basis).toBe("recorded");
    expect(block?.step).toBe("asked");
    expect(block?.headline).toBe("Waiting to hear from the Limited Submission Program.");
    expect(block?.body).toContain("Asked by you, Dec 18.");
    expect(block?.canAsk).toBe(false);
    expect(block?.record).toBe("Record what they said");
    expect(block?.canDismiss).toBe(false);
    expect(block?.canClear).toBe(true);
    expect(block?.progress.map((p) => p.done)).toEqual([true, false, false]);
  });

  it("counts days and working days to a deadline the program gave, and says whose date it is", () => {
    const { block } = campusBlock({ ...base, check: check({ state: "known", reportedDue: "2027-01-05", note: "  Two-page internal form.  " }), peopleAsked: true });
    expect(block?.step).toBe("known");
    expect(block?.internalDue).toBe("2027-01-05");
    expect(block?.headline).toBe("Internal applications are due Jan 5.");
    expect(block?.body).toMatch(/^15 days away, \d+ of them working\. UCSF’s Limited Submission Program sets this date and chooses who goes forward\. The letter of intent is due to the sponsor on Jan 19\.$/);
    expect(block?.recorded).toBe("Recorded by you, Dec 18.");
    expect(block?.note).toBe("Two-page internal form.");
    expect(block?.record).toBe("Update what they said");
    expect(block?.canAsk).toBe(false);
    expect(block?.progress.map((p) => p.done)).toEqual([true, true, true]);
  });

  it("treats a recorded date that is behind us as passed, and says an extended deadline can be asked for", () => {
    const { block } = campusBlock({ ...base, check: check({ state: "known", reportedDue: "2026-12-10" }) });
    expect(block?.step).toBe("passed");
    expect(block?.headline).toBe("The internal deadline was Dec 10, and it has passed.");
    expect(block?.body).toContain("If nobody applied, the program can set an extended deadline.");
    expect(block?.canAsk).toBe(true);
  });

  it("records passed and no selection planned without a date", () => {
    const passed = campusBlock({ ...base, check: check({ state: "passed" }) }).block;
    expect(passed?.headline).toBe("The internal deadline has passed.");
    expect(passed?.internalDue).toBeNull();
    const none = campusBlock({ ...base, check: check({ state: "none" }) }).block;
    expect(none?.step).toBe("none");
    expect(none?.headline).toBe("Campus is not planning a selection.");
    expect(none?.record).toBe("Update what they said");
  });

  it("records that UCSF teams can apply before any date is given", () => {
    const { block } = campusBlock({ ...base, check: check({ state: "open" }) });
    expect(block?.step).toBe("open");
    expect(block?.internalDue).toBeNull();
    expect(block?.headline).toBe("UCSF teams can still apply.");
    expect(block?.body).toContain("The program has not given an internal deadline yet.");
    expect(block?.record).toBe("Update what they said");
  });

  it("records that a team is already selected, and asks nothing more", () => {
    const { block } = campusBlock({ ...base, check: check({ state: "selected" }) });
    expect(block?.step).toBe("selected");
    expect(block?.headline).toBe("A campus team has already been selected.");
    expect(block?.canAsk).toBe(false);
    expect(block?.record).toBe("Update what they said");
    expect(block?.progress.map((p) => p.label)).toEqual(["Program asked", "People asked"]);
  });

  it("lets a published overlay win over the team's own record", () => {
    const { block } = campusBlock({ ...base, overlay: { internalDue: "2027-01-08", cap: 1, listUrl: "https://ucsf.infoready4.com/#competitionDetail/1" }, check: check({ state: "known", reportedDue: "2027-01-05" }) });
    expect(block?.basis).toBe("published");
    expect(block?.internalDue).toBe("2027-01-08");
    expect(block?.headline).toBe("Internal applications are due Jan 8.");
    expect(block?.eyebrow).toBe("Limited submission · one goes forward");
    expect(block?.recorded).toBe("This date is from the published campus record.");
    expect(block?.record).toBeNull();
    expect(block?.canClear).toBe(false);
    expect(block?.listUrl).toBe("https://ucsf.infoready4.com/#competitionDetail/1");
  });

  it("keeps a published notice limited even when someone marked it not limited", () => {
    const r = campusBlock({ ...base, overlay: { internalDue: null, cap: 2, listUrl: "javascript:alert(1)" }, check: check({ state: "not_limited" }) });
    expect(r.dismissed).toBeNull();
    expect(r.block?.step).toBe("not_asked");
    expect(r.block?.eyebrow).toBe("Limited submission · two go forward");
    expect(r.block?.body).toContain("Nothing from them is on file here.");
    expect(r.block?.listUrl).toBe(LSP.list);
  });

  it("uses the team's record where a published overlay gives no date", () => {
    const { block } = campusBlock({ ...base, overlay: { internalDue: null, cap: null, listUrl: null }, check: check({ state: "known", reportedDue: "2027-01-05" }) });
    expect(block?.basis).toBe("published");
    expect(block?.step).toBe("known");
    expect(block?.internalDue).toBe("2027-01-05");
    expect(block?.eyebrow).toBe("Limited submission");
    expect(block?.record).toBe("Update what they said");
  });

  it("never proposes a date of its own", () => {
    for (const c of [null, check({}), check({ state: "passed" }), check({ state: "none" }), check({ state: "open" }), check({ state: "selected" })]) {
      expect(campusBlock({ ...base, finding, check: c }).block?.internalDue ?? null).toBeNull();
    }
  });
});

describe("askDraft", () => {
  const input = { title: "Islet repair after autoimmune injury", number: null, cap: 1, sponsor: { date: "2027-01-19", letter: true }, sender: { name: "Alex Rivera", office: "Research Development" }, today: TODAY };

  it("writes to the program's own mailbox, about this notice", () => {
    const d = askDraft(input);
    expect(d.to).toBe("limitedsubmissions@ucsf.edu");
    expect(d.subject).toBe("Internal selection for Islet repair after autoimmune injury?");
    expect(d.body).toContain("Is UCSF running an internal selection for “Islet repair after autoimmune injury”? The sponsor accepts one from each institution, and the letter of intent is due Jan 19.");
    expect(d.body.endsWith("Thank you,\nAlex Rivera\nResearch Development")).toBe(true);
  });

  it("does not claim a number that is not on file, and uses the notice number when there is one", () => {
    const d = askDraft({ ...input, number: "RFA-XX-27-001", cap: null, sponsor: { date: null, letter: false }, sender: { name: null, office: null } });
    expect(d.subject).toBe("Internal selection for RFA-XX-27-001?");
    expect(d.body).toContain("(RFA-XX-27-001)? The notice appears to limit how many each institution may send.");
    expect(d.body.endsWith("Thank you.")).toBe(true);
  });

  it("opens in the person's own mail program", () => {
    const href = mailtoHref(askDraft(input));
    expect(href.startsWith("mailto:limitedsubmissions@ucsf.edu?subject=Internal%20selection")).toBe(true);
    expect(decodeURIComponent(href.split("&body=")[1]!)).toBe(askDraft(input).body);
  });
});

describe("reportedDueError", () => {
  const opts = { today: TODAY, sponsorDate: "2027-01-19" };

  it("accepts a day between today and the sponsor's date", () => {
    expect(reportedDueError("2026-12-21", opts)).toBeNull();
    expect(reportedDueError("2027-01-19", opts)).toBeNull();
    expect(reportedDueError("2028-01-01", { today: TODAY, sponsorDate: null })).toBeNull();
  });

  it("refuses a day that has passed, a day after the sponsor's, and something that is not a day", () => {
    expect(reportedDueError("2026-12-20", opts)).toContain("has passed");
    expect(reportedDueError("2027-01-20", opts)).toContain("Jan 19");
    expect(reportedDueError("2027-02-30", opts)).toBe("Enter the date the program gave.");
    expect(reportedDueError("", opts)).toBe("Enter the date the program gave.");
  });

  it("knows a real day from a shaped string", () => {
    expect(isIsoDay("2027-02-28")).toBe(true);
    expect(isIsoDay("2027-02-29")).toBe(false);
    expect(isIsoDay("1/5/2027")).toBe(false);
    expect(isIsoDay(null)).toBe(false);
  });
});
