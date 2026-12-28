/**
 * @vitest-environment jsdom
 *
 * The Funding and trials section of the redesigned profile: the chart's two
 * groups, the gap, the notes, and the awards and trials tables with their
 * "Supports" lines. Every person, award, trial and notice here is invented.
 */
import { act, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { PersonFunding } from "@/components/orbit/people/person-funding";
import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixturePersonFacts } from "@/lib/orbit/fixtures/people";
import { fixtureRaiseNotice, fixtureReadResults, fixtureStoredDetails } from "@/lib/orbit/fixtures/raise";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildFunding } from "@/lib/orbit/people/funding";
import { buildPerson } from "@/lib/orbit/people/model";
import { listedNotices, type ListedNotice } from "@/lib/orbit/people/papers";
import { ownFunding } from "@/lib/orbit/people/profile";
import { groupToRaise } from "@/lib/orbit/people/raise";
import { raiseFactsOf } from "@/lib/orbit/people/raise-facts";
import { buildResearch, type GrantRow, type TrialRow } from "@/lib/orbit/people/research";

const TODAY = FIXTURE_TODAY; // 2026-12-21

function invented(key: string) {
  const who = FIXTURE_PEOPLE.find((p) => p.key === key)!;
  const page = buildPerson({ ...fixturePersonFacts(who.id, { community: null, calendar: "ucsf", papers: null })!, photo: null });
  const research = buildResearch({ id: who.id, name: who.name, today: TODAY, record: fixtureResearch(who.id)! });
  const stored = raiseFactsOf({ results: fixtureReadResults(who.id), noticeOf: fixtureRaiseNotice, details: fixtureStoredDetails(who.id), today: TODAY, calendar: "ucsf", slug: null });
  const raise = groupToRaise({ firstName: page.firstName, today: TODAY, rows: page.open.rows, general: stored.general, funding: ownFunding(research.grants.rows, TODAY), grants: research.grants.rows });
  const listed = listedNotices(raise, stored.cites, stored.citedRecords);
  return { firstName: page.firstName, listed, funding: buildFunding({ research, listed, firstName: page.firstName, today: TODAY }) };
}

const award = (number: string | null, end: string | null, over: Partial<GrantRow> = {}): GrantRow => ({ key: `${number}:${end}`, title: `Award ${number ?? "with no number"}`, number, years: "2021–2025", status: end != null && end < TODAY ? "ended" : "active", end, lastYear: 2025, roles: ["Contact PI"], organization: null, href: null, ...over });
const trial = (n: number, over: Partial<TrialRow> = {}): TrialRow => ({ nct: `NCT0000000${n}`, title: `Study ${n}`, status: "COMPLETED", phases: [], start: "2009-01-01", end: "2013-01-01", role: null, sponsor: null, conditions: [], ...over });
const notice = (id: string, over: Partial<ListedNotice> = {}): ListedNotice => ({ opportunityId: id, title: `An invented notice called ${id}`, href: `/orbit/opportunities/${id}?evidence=person`, pmids: [], ...over });
const made = (grants: GrantRow[] | null, trials: TrialRow[] | null = [], listed: ListedNotice[] = []) => buildFunding({ research: { grants: { rows: grants, line: "", runway: null }, trials: { rows: trials, line: "" } }, listed, firstName: "Maya", today: TODAY });

async function mount(child: ReactElement) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  await act(async () => root.render(child));
  return host;
}
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const all = (host: ParentNode, selector: string) => Array.from(host.querySelectorAll(selector));
const headings = (host: ParentNode) => all(host, "h2").map(text);

const TWO_AND_TWO = [award("R01XX900001", "2027-03-31"), award("R01XX900002", "2027-05-31"), award("P30XX900003", "2031-05-31"), award("UM1XX900004", "2033-06-30"), award("R21XX900005", "2020-02-28")];

describe("the Funding and trials section", () => {
  it("has the chart, then the awards, then the trials", async () => {
    const host = await mount(<PersonFunding funding={made(TWO_AND_TWO, [trial(1)])} firstName="Maya" />);
    expect(headings(host)).toEqual(["When the grants end", "NIH awards", "Clinical trials"]);
    expect(host.querySelector("#profile-trials")).not.toBeNull();
  });

  it("says when the person's own grants end in the reading's sentence, and names the programs after it", async () => {
    const host = await mount(<PersonFunding funding={made(TWO_AND_TWO)} firstName="Maya" />);
    expect(text(host.querySelector("[data-funding-sentence]"))).toBe("Both grants that pay for Maya’s own research end within 6 months, on March 31 and May 31, 2027. Programs Maya helps run last to 2031 and 2033.");
  });

  it("draws their own grants and the programs they help run as two labelled groups", async () => {
    const host = await mount(<PersonFunding funding={made(TWO_AND_TWO)} firstName="Maya" />);
    expect(all(host, "[data-group]").map((g) => [g.getAttribute("data-group"), text(g.querySelector("h3")), g.querySelectorAll("[data-bar]").length])).toEqual([
      ["own", "Maya’s own grants", 2],
      ["shared", "Programs Maya helps run", 2],
    ]);
    expect(all(host, '[data-bar="own"]').every((b) => b.hasAttribute("data-gold"))).toBe(true);
    expect(all(host, '[data-bar="shared"]').some((b) => b.hasAttribute("data-gold"))).toBe(false);
  });

  it("writes each bar's end and gap in words beside it, and draws the gap for a grant that has one", async () => {
    const host = await mount(<PersonFunding funding={made(TWO_AND_TWO)} firstName="Maya" />);
    expect(all(host, "[data-bar-note]").map(text)).toEqual([
      "Ends Mar 31, 2027. A gap of 5 to 8 months, even if a March renewal is funded.",
      "Ends May 31, 2027. A gap of 3 to 6 months, even if a March renewal is funded.",
      "Runs to May 2031.",
      "Runs to June 2033.",
    ]);
    expect(host.querySelectorAll('[data-bar="own"] [data-gap]')).toHaveLength(2);
    expect(host.querySelectorAll('[data-bar="shared"] [data-gap]')).toHaveLength(0);
  });

  it("names the two marked days under the chart, and explains each kind of bar that is drawn", async () => {
    const host = await mount(<PersonFunding funding={made(TWO_AND_TWO)} firstName="Maya" />);
    expect(text(host.querySelector("[data-legend]"))).toBe("Today, Dec 21, 2026Next renewal date, Mar 5, 2027Ends within a yearTime without the grant, if a renewal is fundedA shared program, kept apart from their own grants");
    expect(host.querySelector('[data-mark="renewal"]')).not.toBeNull();
    const none = await mount(<PersonFunding funding={made([award("R01XX900001", "2030-03-31")])} firstName="Maya" />);
    expect(text(none.querySelector("[data-legend]"))).toBe("Today, Dec 21, 2026Next date for a new R01, Feb 5, 2027");
  });

  it("draws no gap and gives no renewal date for an award that does not renew on the R01 cycle", async () => {
    const host = await mount(<PersonFunding funding={made([award("K08XX900001", "2027-03-31")])} firstName="Maya" />);
    expect(host.querySelector("[data-gap]")).toBeNull();
    expect(text(host.querySelector("[data-bar-note]"))).toBe("Ends Mar 31, 2027. No renewal date is given: K08 awards follow another NIH cycle.");
    expect(host.querySelector('[data-mark="new"]')).not.toBeNull();
    expect(text(host)).not.toMatch(/Next renewal date|renewal is funded/);
  });

  it("has three short notes under the chart", async () => {
    const host = await mount(<PersonFunding funding={made(TWO_AND_TWO)} firstName="Maya" />);
    expect(all(host, "[data-note]").map((n) => [n.getAttribute("data-note"), text(n.querySelector("h3"))])).toEqual([
      ["gap", "A March renewal still leaves a gap"],
      ["bridge", "Ask about bridge money"],
      ["unseen", "What this chart cannot see"],
    ]);
    expect(text(host.querySelector('[data-note="bridge"] p'))).toBe("Carryover, an extension, or a renewal already in review.");
  });

  it("says so where no grant of their own is running", async () => {
    const host = await mount(<PersonFunding funding={made([award("P30XX900003", "2031-05-31")])} firstName="Maya" />);
    expect(text(host.querySelector("[data-own-none]"))).toBe("No grant of Maya’s own is running with an end date on record.");
    expect(host.querySelectorAll('[data-bar="own"]')).toHaveLength(0);
    expect(host.querySelectorAll('[data-bar="shared"]')).toHaveLength(1);
  });

  it("draws nothing where the awards are not loaded, and says that is not none", async () => {
    const host = await mount(<PersonFunding funding={made(null, null)} firstName="Maya" />);
    expect(host.querySelector("[data-funding-chart]")).toBeNull();
    expect(host.querySelector("[data-funding-notes]")).toBeNull();
    expect(host.querySelector("table")).toBeNull();
    expect(text(host)).toContain("NIH awards are not loaded yet for Maya. That is not the same as having none.");
    expect(text(host)).toContain("Clinical trials are not loaded yet for Maya. That is not the same as having none.");
  });

  it("lists the awards with their number, the person's part, the funded years and the end date", async () => {
    const host = await mount(<PersonFunding funding={made(TWO_AND_TWO)} firstName="Maya" />);
    const rows = all(host, "[data-award]").map((r) => all(r, "td").map(text));
    expect(rows[0]).toEqual(["Award R01XX900001R01XX900001", "Lead investigator", "2021 to 2025", "Ends March 31, 2027"]);
    expect(rows[2]).toEqual(["Award P30XX900003P30XX900003 · Shared program", "Lead investigator", "2021 to 2025", "Ends May 31, 2031"]);
    expect(rows[4]![3]).toBe("Ended February 2020");
    expect(all(host, "[data-award] [data-tone]").map((c) => c.getAttribute("data-tone"))).toEqual(["gold", "gold", "running", "running", "ended"]);
  });

  it("says Supports only on an award or trial a listed notice's answer cites, and links each notice", async () => {
    const listed = [notice("one", { awards: ["R01XX900001"], trials: ["NCT00000002"] }), notice("two", { awards: ["R01XX900001"] })];
    const host = await mount(<PersonFunding funding={made(TWO_AND_TWO, [trial(1), trial(2)], listed)} firstName="Maya" />);
    const supports = all(host, "[data-supports]");
    expect(supports).toHaveLength(2);
    const first = host.querySelector('[data-award="R01XX900001:2027-03-31"] [data-supports]')!;
    expect(text(first)).toBe("Supports: An invented notice called one, An invented notice called two");
    expect(all(first, "a").map((a) => a.getAttribute("href"))).toEqual(["/orbit/opportunities/one?evidence=person", "/orbit/opportunities/two?evidence=person"]);
    expect(text(host.querySelector('[data-trial="NCT00000002"] [data-supports]'))).toBe("Supports: An invented notice called one");
    expect(host.querySelector('[data-trial="NCT00000001"] [data-supports]')).toBeNull();
  });

  it("names three notices on a Supports line, then counts the rest", async () => {
    const listed = ["a", "b", "c", "d", "e"].map((id) => notice(id, { awards: ["R01XX900001"] }));
    const host = await mount(<PersonFunding funding={made(TWO_AND_TWO, [], listed)} firstName="Maya" />);
    expect(text(host.querySelector("[data-supports]"))).toMatch(/ and 2 more$/);
    expect(host.querySelectorAll("[data-supports] a")).toHaveLength(3);
  });

  it("lists the trials with their number, kind, dates and status", async () => {
    const trials = [trial(1, { phases: ["PHASE1"], role: "Principal Investigator" }), trial(2, { status: "ACTIVE_NOT_RECRUITING", start: "2010-01-01", end: "2027-01-01" })];
    const host = await mount(<PersonFunding funding={made([], trials)} firstName="Maya" />);
    expect(all(host, "[data-trial]").map((r) => all(r, "td").map(text))).toEqual([
      ["Study 2NCT00000002", "Study", "2010 to 2027", "Running, not recruiting"],
      ["Study 1NCT00000001 · Principal Investigator", "Phase 1 trial", "2009 to 2013", "Finished"],
    ]);
    expect(host.querySelector('[data-trial="NCT00000002"] a')!.getAttribute("href")).toBe("https://clinicaltrials.gov/study/NCT00000002");
    expect(host.querySelectorAll("[data-running]")).toHaveLength(1);
  });

  it.each(["maya", "eli", "sana", "omar", "ines"])("%s: shows no score, no percentage and no pronoun", async (key) => {
    const f = invented(key);
    const host = await mount(<PersonFunding funding={f.funding} firstName={f.firstName} />);
    const words = text(host);
    expect(words).not.toMatch(/\d\s?%|\bscore\b|probab/i);
    expect(words).not.toMatch(/\b(she|her|hers|he|him|his)\b/i);
    expect(headings(host)).toEqual(["When the grants end", "NIH awards", "Clinical trials"]);
  });
});
