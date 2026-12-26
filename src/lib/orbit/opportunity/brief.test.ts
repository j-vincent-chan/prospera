import { describe, expect, it } from "vitest";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { fixturePageFacts } from "@/lib/orbit/fixtures/opportunity";
import { institutionListed, largeRequestApplies } from "@/lib/orbit/opportunity/brief";
import { buildOpportunityPage, type PageFacts } from "@/lib/orbit/opportunity/model";
import { readNotice } from "@/lib/orbit/opportunity/notice-reading";

const id = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const who = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!.id;
const facts = (key: string): PageFacts => fixturePageFacts(id(key), { community: null, includeLeads: false })!;
const page = (key: string, over: Partial<PageFacts> = {}) => buildOpportunityPage({ ...facts(key), ...over });
const brief = (key: string, over: Partial<PageFacts> = {}) => page(key, over).brief;
const unlimited = readNotice([{ part: 2, section: "II", heading: "Award Budget", text: "Application budgets are not limited but need to reflect the actual needs of the proposed project." }]);
const strip = (b: ReturnType<typeof brief>, label: string) => b.strip.find((f) => f.label === label)!;

describe("the call", () => {
  it("aims for the next date when there is time", () => {
    const { call } = brief("tolerance");
    expect(call!.headline).toBe("Worth pursuing. Aim for Feb 16.");
    expect(call!.points[0]!.text).toBe("Four people here are in range, two a close fit. More than one team can apply.");
  });
  it("aims for the first later date that leaves the usual run-up when the next one does not", () => {
    const { call } = brief("cohort");
    expect(call!.headline).toBe("Worth a closer look. Aim for May 27.");
    expect(call!.points[1]).toEqual({ head: "January is tight", text: "22 working days are left. An application like this usually takes 30.", tone: "check" });
  });
  it("says time is short when no later date is on file", () => {
    expect(brief("cohort", { cycles: [] }).call!.headline).toBe("Worth a closer look. Time is short.");
  });
  it("offers no later sponsor date against a campus deadline, and says campus chooses first", () => {
    const { call } = brief("repair");
    expect(call!.headline).toBe("Worth a closer look. Time is short.");
    expect(call!.points.map((p) => p.head)).toContain("One application from campus");
  });
  it("recommends nothing without someone in range", () => {
    expect(brief("tolerance", { people: [] }).call!.headline).toBe("Nobody here is in range.");
    expect(brief("tolerance", { people: [], matching: "unassessed" }).call!.headline).toBe("Nobody has been read against this yet.");
  });
  it("is absent for a closed notice", () => {
    const f = facts("tolerance");
    const b = brief("tolerance", { notice: { ...f.notice, bucket: "closed", due: null, dueNote: "Closed Sep 3" }, matching: "closed", people: [] });
    expect(b.call).toBeNull();
    expect(b.dates).toEqual([]);
    expect(strip(b, "Next due date").value).toBe("Closed");
  });
});

describe("NIH's rule for a large request", () => {
  it("counts six weeks back from the date, and marks the last day", () => {
    const b = brief("tolerance", { reading: unlimited, today: "2027-01-05" });
    expect(b.dates[0]).toMatchObject({ iso: "2027-01-05", day: "Today, Jan 5", urgent: true });
    expect(b.call!.points.at(-1)!.text).toBe("At $500,000 or more a year in direct costs, contact NIH by today.");
    expect(b.cycles[0]!.call).toBe("Today");
  });
  it("says so once that day has passed, and drops it from the dates", () => {
    const b = brief("tolerance", { reading: unlimited, today: "2027-01-06" });
    expect(b.call!.points.at(-1)!.text).toBe("It is too late to ask NIH about $500,000 or more a year for Feb 16.");
    expect(b.dates.some((d) => d.text.includes("contact NIH"))).toBe(false);
  });
  it("is not raised on an RFA, a capped budget, another sponsor, or a notice whose budget row was not read", () => {
    const n = facts("tolerance").notice;
    expect(largeRequestApplies(n, unlimited)).toBe(true);
    expect(largeRequestApplies({ ...n, number: "RFA-DK-27-001" }, unlimited)).toBe(false);
    expect(largeRequestApplies({ ...n, funder: "NSF" }, unlimited)).toBe(false);
    expect(largeRequestApplies(n, facts("tolerance").reading!)).toBe(false);
    expect(largeRequestApplies(n, null)).toBe(false);
  });
});

describe("the strip", () => {
  it("says what is not on file instead of guessing", () => {
    const b = brief("pilot");
    expect(strip(b, "Length").value).toBe("Not listed");
    expect(strip(b, "Who can lead").value).toBe("See the notice");
    expect(strip(b, "Can UCSF apply?").value).toBe("Not settled");
  });
  it("does not say any stage may lead a career award", () => {
    const f = facts("tolerance");
    expect(strip(brief("tolerance"), "Who can lead").value).toBe("Any career stage");
    expect(strip(brief("tolerance", { notice: { ...f.notice, code: "K08" } }), "Who can lead").value).toBe("See the notice");
  });
  it("reads whether a public university is among the applicants", () => {
    expect(institutionListed("public_and_state_institutions_of_higher_education, other")).toBe(true);
    expect(institutionListed("unrestricted")).toBe(true);
    expect(institutionListed("private_institutions_of_higher_education")).toBe(false);
    expect(institutionListed("nonprofits_non_higher_education_with_501c3, small_businesses")).toBe(false);
    expect(institutionListed("small_businesses, other")).toBeNull();
    expect(institutionListed(null)).toBeNull();
  });
});

describe("the six checks", () => {
  const status = (checks: ReturnType<typeof brief>["checks"]) => Object.fromEntries(checks.map((c) => [c.key, c.status]));
  it("with nobody chosen, answers only what is the same for everyone", () => {
    expect(status(brief("tolerance").checks)).toEqual({ research: "open", eligibility: "open", trial: "open", institution: "met", time: "met", contact: "open" });
  });
  it("for a person, uses the assessment's own sentence and never a grade of its own", () => {
    const b = brief("tolerance");
    const theo = b.byPerson[who("theo")]!;
    expect(status(theo)).toMatchObject({ research: "met", eligibility: "met", trial: "confirm" });
    expect(theo[0]!.text).toBe("His single-cell experiments track beta cell survival during autoimmune attack.");
    expect(b.byPerson[who("eli")]!.find((c) => c.key === "eligibility")).toMatchObject({ status: "confirm", text: "An independent appointment is required, and none is on file." });
  });
  it("puts the assessment's gap beside a match that is not close", () => {
    expect(brief("tolerance").byPerson[who("sana")]![0]).toMatchObject({ status: "confirm", text: expect.stringContaining("Her work is on tissues outside the pancreas.") });
  });
  it("asks for a trial record only where a trial is required", () => {
    expect(brief("therapy").byPerson[who("ines")]!.find((c) => c.key === "trial")!.status).toBe("met");
  });
  it("does not call someone unread a poor fit", () => {
    const f = facts("rural");
    const b = page("rural", { matching: "ready", people: f.people }).brief;
    expect(b.byPerson[who("omar")]![0]).toMatchObject({ status: "open", word: "Not read yet" });
  });
  it("says do not contact where the profile does", () => {
    const f = facts("tolerance");
    const b = brief("tolerance", { people: f.people.map((p) => (p.id === who("theo") ? { ...p, doNotContact: true } : p)) });
    expect(b.byPerson[who("theo")]!.find((c) => c.key === "contact")).toMatchObject({ status: "no", word: "Do not contact" });
  });
});
