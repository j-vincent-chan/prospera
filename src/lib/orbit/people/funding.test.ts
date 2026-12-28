/**
 * The Funding and trials section (profile spec, section 8): the chart's two
 * groups, the gap after a grant ends, the notes, and the two tables. Every
 * person here is invented.
 */
import { describe, expect, it } from "vitest";
import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixturePersonFacts } from "@/lib/orbit/fixtures/people";
import { fixtureRaiseNotice, fixtureReadResults, fixtureStoredDetails } from "@/lib/orbit/fixtures/raise";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { awardPartWord, buildFunding, renewalGap, trialKind, trialStatusWord, trialYears } from "@/lib/orbit/people/funding";
import { buildPerson } from "@/lib/orbit/people/model";
import { nextRenewal } from "@/lib/orbit/people/nih-dates";
import { listedNotices, type ListedNotice } from "@/lib/orbit/people/papers";
import { buildProfile, ownFunding } from "@/lib/orbit/people/profile";
import { groupToRaise } from "@/lib/orbit/people/raise";
import { raiseFactsOf } from "@/lib/orbit/people/raise-facts";
import { buildResearch, fundingRunway, listResearch, nextR01Date, runwayChart, RUNWAY_CAVEAT, type GrantRow, type TrialRow } from "@/lib/orbit/people/research";

const TODAY = FIXTURE_TODAY; // 2026-12-21
const MARCH = nextRenewal(TODAY); // due 2027-03-05, starts September 1 and December 1, 2027

const award = (number: string | null, end: string | null, over: Partial<GrantRow> = {}): GrantRow => ({ key: `${number}:${end}`, title: `Award ${number ?? "with no number"}`, number, years: "2021–2025", status: end != null && end < TODAY ? "ended" : "active", end, lastYear: 2025, roles: ["Contact PI"], organization: null, href: null, ...over });
const trial = (n: number, over: Partial<TrialRow> = {}): TrialRow => ({ nct: `NCT0000000${n}`, title: `Study ${n}`, status: "COMPLETED", phases: [], start: null, end: null, role: null, sponsor: null, conditions: [], ...over });
const notice = (id: string, over: Partial<ListedNotice> = {}): ListedNotice => ({ opportunityId: id, title: `Notice ${id}`, href: `/orbit/opportunities/${id}?evidence=x`, pmids: [], ...over });

const view = (grants: GrantRow[] | null, opts: { trials?: TrialRow[] | null; listed?: ListedNotice[]; today?: string } = {}) =>
  buildFunding({ research: { grants: { rows: grants, line: "", runway: null }, trials: { rows: opts.trials === undefined ? [] : opts.trials, line: "" } }, listed: opts.listed ?? [], firstName: "Maya", today: opts.today ?? TODAY });

describe("the gap between a grant's end and a renewal's earliest start", () => {
  it("is counted in whole months from the day after the grant ends to each start NIH gives", () => {
    expect(renewalGap("2027-03-31", MARCH)).toMatchObject({ low: 5, high: 8, latestStart: "2027-12-01", sentence: "A gap of 5 to 8 months, even if a March renewal is funded." });
    expect(renewalGap("2027-05-31", MARCH)).toMatchObject({ low: 3, high: 6, sentence: "A gap of 3 to 6 months, even if a March renewal is funded." });
  });

  it("is one number where the cycle has one start", () => {
    const july = nextRenewal("2027-03-06"); // starts April 1, 2028
    expect(renewalGap("2027-06-30", july).sentence).toBe("A gap of 9 months, even if a July renewal is funded.");
    expect(renewalGap("2028-02-29", july).sentence).toBe("A gap of 1 month, even if a July renewal is funded.");
    expect(renewalGap("2028-03-15", july).sentence).toBe("A gap of less than a month, even if a July renewal is funded.");
  });

  it("says there may be no gap where the earliest start comes before the grant ends", () => {
    // Ends August 31: a September 1 start leaves no day without the grant, and a December 1 start leaves three months.
    expect(renewalGap("2027-08-31", MARCH)).toMatchObject({ low: 0, lowAny: false, high: 3, highAny: true, sentence: "A gap of up to 3 months, or none, if a March renewal is funded." });
    expect(renewalGap("2027-11-15", MARCH).sentence).toBe("A gap of less than a month, or none, if a March renewal is funded.");
    // Ends after both starts.
    expect(renewalGap("2028-05-31", MARCH)).toMatchObject({ high: 0, highAny: false, sentence: "There may be no gap if a March renewal is funded." });
    expect(renewalGap("2027-11-30", MARCH).sentence).toBe("There may be no gap if a March renewal is funded.");
  });

  it("says “up to” where the earliest start leaves less than a month", () => {
    expect(renewalGap("2027-08-15", MARCH).sentence).toBe("A gap of up to 3 months, even if a March renewal is funded.");
  });
});

describe("the chart", () => {
  const grants = [award("R01XX900001", "2027-03-31"), award("R01XX900002", "2027-05-31"), award("P30XX900003", "2031-05-31"), award("UM1XX900004", "2033-06-30"), award("R21XX900005", "2020-02-28")];

  it("draws a person's own grants apart from the programs they help run, and leaves out what has ended", () => {
    const chart = view(grants).chart!;
    expect(chart.own.map((b) => b.key)).toEqual(["R01XX900001:2027-03-31", "R01XX900002:2027-05-31"]);
    expect(chart.shared.map((b) => b.key)).toEqual(["P30XX900003:2031-05-31", "UM1XX900004:2033-06-30"]);
    expect(chart.ownNone).toBeNull();
  });

  it("sets an own grant ending within a year in gold, and never a shared program", () => {
    const chart = view([...grants, award("T32XX900006", "2027-01-31")]).chart!;
    expect(chart.own.every((b) => b.gold)).toBe(true);
    expect(chart.shared.some((b) => b.gold)).toBe(false);
    expect(view([award("R01XX900001", "2028-03-31")]).chart!.own[0]!.gold).toBe(false);
  });

  it("draws the gap of an R01 or U01 ending within 18 months to the latest start, and says the range", () => {
    const chart = view(grants).chart!;
    const [a, b] = chart.own;
    expect(a!.note).toBe("Ends Mar 31, 2027. A gap of 5 to 8 months, even if a March renewal is funded.");
    expect(b!.note).toBe("Ends May 31, 2027. A gap of 3 to 6 months, even if a March renewal is funded.");
    expect(a!.gapX).toBeGreaterThan(a!.x!);
    expect(a!.gapX).toBe(b!.gapX);
    expect(view([award("U01XX900001", "2027-03-31")]).chart!.own[0]!.note).toContain("A gap of 5 to 8 months");
  });

  it("draws no gap where there may be none", () => {
    const bar = view([award("R01XX900001", "2028-05-31")]).chart!.own[0]!;
    expect(bar.note).toBe("Ends May 31, 2028. There may be no gap if a March renewal is funded.");
    expect(bar.gapX).toBeNull();
  });

  it("gives no renewal date and no gap to an award that does not renew on the R01 cycle", () => {
    for (const number of ["R21XX900001", "K08XX900001", "P01XX900001", "R35XX900001"]) {
      const v = view([award(number, "2027-03-31")]);
      const bar = v.chart!.own[0]!;
      expect(bar.gapX).toBeNull();
      expect(bar.note).toBe(`Ends Mar 31, 2027. No renewal date is given: ${number.slice(0, 3)} awards follow another NIH cycle.`);
      expect(bar.note).not.toMatch(/gap|renewal is funded/);
      expect(v.chart!.mark).toMatchObject({ renewal: false, label: "Next date for a new R01, Feb 5, 2027" });
      expect(v.notes.find((n) => n.id === "gap")).toMatchObject({ head: "No renewal date is given" });
    }
    // An award with no number, or a family of two types, names no type.
    expect(view([award(null, "2027-03-31")]).chart!.own[0]!.note).toBe("Ends Mar 31, 2027. No renewal date is given for this kind of award.");
  });

  it("gives no gap to an R01 that ends after the renewal window", () => {
    const v = view([award("R01XX900001", "2029-03-31")]);
    expect(v.chart!.own[0]!).toMatchObject({ note: "Ends Mar 31, 2029.", gapX: null, gold: false });
    expect(v.notes.map((n) => n.id)).toEqual(["unseen"]);
  });

  it("marks today and the next renewal date, or the next date for a new R01 where there is nothing to renew", () => {
    const renewing = view(grants).chart!;
    expect(renewing.today.label).toBe("Today, Dec 21, 2026");
    expect(renewing.mark).toMatchObject({ renewal: true, label: "Next renewal date, Mar 5, 2027" });
    expect(renewing.mark.x).toBeGreaterThan(renewing.today.x);
    const nothing = view([award("P30XX900003", "2031-05-31")]).chart!;
    expect(nothing.mark).toMatchObject({ renewal: false, label: "Next date for a new R01, Feb 5, 2027" });
    expect(nextR01Date(TODAY)).toBe("2027-02-05");
  });

  it("says so where no grant of their own is running, and still draws the programs", () => {
    const chart = view([award("P30XX900003", "2031-05-31"), award("R01XX900001", "2025-03-31")]).chart!;
    expect(chart.own).toEqual([]);
    expect(chart.ownNone).toBe("No grant of Maya’s own is running with an end date on record.");
    expect(chart.shared).toHaveLength(1);
    expect(chart.shared[0]!.note).toBe("Runs to May 2031.");
  });

  it("lists a program running with no end date, with no bar", () => {
    const chart = view([award("P30XX900003", null)]).chart!;
    expect(chart.shared[0]).toMatchObject({ x: null, note: "Running. No end date is on record." });
  });

  it("is left out where the awards are not loaded, or nothing is running", () => {
    expect(view(null).chart).toBeNull();
    expect(view(null).notes).toEqual([]);
    expect(view(null).awards).toEqual({ line: "NIH awards are not loaded yet for Maya. That is not the same as having none.", rows: null });
    expect(view([]).chart).toBeNull();
    expect(view([award("R01XX900001", "2020-03-31")]).chart).toBeNull();
  });

  it("is drawn to the same scale as the older chart when no gap reaches past it", () => {
    const old = runwayChart(grants, TODAY)!;
    const chart = view(grants).chart!;
    expect(chart.years).toEqual(old.years);
    expect(chart.today.x).toBe(old.today.x);
    expect(chart.own.map((b) => b.x)).toEqual(old.bars.filter((b) => !b.shared).map((b) => b.x));
  });
});

describe("the notes under the chart", () => {
  it("are the gap, bridge money, and what the chart cannot see", () => {
    const notes = view([award("R01XX900001", "2027-03-31")]).notes;
    expect(notes.map((n) => n.id)).toEqual(["gap", "bridge", "unseen"]);
    expect(notes[0]).toEqual({ id: "gap", head: "A March renewal still leaves a gap", text: "If a renewal sent in by March 5, 2027 is funded, the earliest start NIH gives is September or December 2027. Each gap is counted from the day the grant ends, and is written with its bar." });
    expect(notes[1]).toEqual({ id: "bridge", head: "Ask about bridge money", text: "Carryover, an extension, or a renewal already in review." });
    expect(notes[2]!.text).toBe(`${RUNWAY_CAVEAT} No dollar amounts are held or shown.`);
  });

  it("say a renewal may leave no gap where no grant has one, and may still leave one where only the later start does", () => {
    expect(view([award("R01XX900001", "2028-05-31")]).notes[0]!.head).toBe("A March renewal may leave no gap");
    expect(view([award("R01XX900001", "2027-08-31")]).notes[0]!.head).toBe("A March renewal may still leave a gap");
    expect(view([award("R01XX900001", "2027-08-31"), award("U01XX900002", "2027-03-31")]).notes[0]!.head).toBe("A March renewal still leaves a gap");
  });

  it("name the cycle that is next, with its one start", () => {
    const notes = view([award("R01XX900001", "2027-09-30")], { today: "2027-03-06" }).notes;
    expect(notes[0]).toMatchObject({ head: "A July renewal still leaves a gap", text: expect.stringContaining("sent in by July 6, 2027 is funded, the earliest start NIH gives is April 2028.") });
  });

  it("do not ask about bridge money where nothing of their own ends within 18 months", () => {
    expect(view([award("R01XX900001", "2029-03-31"), award("P30XX900003", "2027-01-31")]).notes.map((n) => n.id)).toEqual(["unseen"]);
  });
});

describe("the awards table", () => {
  const grants = [award("R21XX900005", "2020-02-28"), award("UM1XX900004", "2033-06-30"), award("R01XX900002", "2027-05-31"), award("K23XX900006", "2009-02-28"), award("P30XX900003", "2031-05-31"), award("R01XX900001", "2027-03-31"), award("R01XX900007", null, { status: "unknown" })];

  it("lists their own running grants first, then the programs still running, then the rest with the latest to end first", () => {
    expect(view(grants).awards.rows!.map((r) => r.number)).toEqual(["R01XX900001", "R01XX900002", "P30XX900003", "UM1XX900004", "R21XX900005", "K23XX900006", "R01XX900007"]);
  });

  it("says when each ends in words, and marks a shared program", () => {
    const rows = view(grants).awards.rows!;
    expect(rows.map((r) => [r.ends, r.tone, r.shared])).toEqual([
      ["Ends March 31, 2027", "gold", false],
      ["Ends May 31, 2027", "gold", false],
      ["Ends May 31, 2031", "running", true],
      ["Ends June 30, 2033", "running", true],
      ["Ended February 2020", "ended", false],
      ["Ended February 2009", "ended", false],
      ["Not on record", "ended", false],
    ]);
    expect(rows[0]!.years).toBe("2021 to 2025");
    expect(view(grants).awards.line).toBe("7 NIH awards on record, 4 still running by end date.");
  });

  it("treats an award the record calls active as ended once its end date has passed, and the other way round", () => {
    const rows = view([award("R01XX900001", "2026-06-30", { status: "active" }), award("R01XX900002", "2027-06-30", { status: "ended" })]).awards.rows!;
    expect(rows.map((r) => r.ends)).toEqual(["Ended June 2027", "Ended June 2026"]);
    expect(rows.every((r) => r.tone === "ended")).toBe(true);
  });

  it("says a person's part in plain words, and shows a word it does not know as it is", () => {
    expect(awardPartWord("Contact PI")).toBe("Lead investigator");
    expect(awardPartWord("PI (not contact)")).toBe("One of several lead investigators");
    expect(awardPartWord("Component Contact PI")).toBe("Leads one part");
    expect(awardPartWord("Mentor")).toBe("Mentor");
    expect(view([award("R01XX900001", "2027-03-31", { roles: [] })]).awards.rows![0]!.part).toBe("Not on record");
  });

  it("says Supports only where a listed notice's stored answer cites the award's number", () => {
    const listed = [notice("a", { awards: ["R01XX900001"] }), notice("b", { awards: ["R01XX900002", "R01XX900001"] }), notice("c", { awards: [] })];
    const rows = view(grants, { listed }).awards.rows!;
    expect(rows.find((r) => r.number === "R01XX900001")!.supports.map((s) => s.opportunityId)).toEqual(["a", "b"]);
    expect(rows.find((r) => r.number === "R01XX900002")!.supports.map((s) => s.opportunityId)).toEqual(["b"]);
    expect(rows.filter((r) => r.supports.length)).toHaveLength(2);
  });

  it("matches a family that holds two numbers by either, and names a notice once", () => {
    const family = award("UG3XX900001 / UH3XX900001", "2028-03-31");
    const rows = view([family], { listed: [notice("a", { awards: ["UH3XX900001", "UG3XX900001"] }), notice("b", { awards: ["UG3XX900001"] })] }).awards.rows!;
    expect(rows[0]!.supports.map((s) => s.opportunityId)).toEqual(["a", "b"]);
  });

  it("matches an award with no number by its key, and never by its title", () => {
    const rows = view([award(null, "2028-03-31", { key: "contract-key-1", title: "An invented contract" })], { listed: [notice("a", { awards: ["CONTRACT-KEY-1"] }), notice("b", { awards: ["AN INVENTED CONTRACT"] })] }).awards.rows!;
    expect(rows[0]!.supports.map((s) => s.opportunityId)).toEqual(["a"]);
  });

  it("names three notices, then counts the rest", () => {
    const listed = ["a", "b", "c", "d", "e"].map((id) => notice(id, { awards: ["R01XX900001"] }));
    const first = view(grants, { listed }).awards.rows![0]!;
    expect(first.supports).toHaveLength(3);
    expect(first.supportsMore).toBe(2);
  });

  it("keeps a link only when it is a full https address", () => {
    const rows = view([award("R01XX900001", "2027-03-31", { href: "https://reporter.nih.gov/project-details/1" }), award("R01XX900002", "2027-05-31", { href: "javascript:alert(1)" })]).awards.rows!;
    expect(rows.map((r) => r.href)).toEqual(["https://reporter.nih.gov/project-details/1", null]);
  });
});

describe("the trials table", () => {
  it("says a trial's kind from its phases, and Study where there is none", () => {
    expect(trialKind(["PHASE1"])).toBe("Phase 1 trial");
    expect(trialKind(["Phase 1"])).toBe("Phase 1 trial");
    expect(trialKind(["PHASE1", "PHASE2"])).toBe("Phase 1 and 2 trial");
    expect(trialKind(["EARLY_PHASE1"])).toBe("Early phase 1 trial");
    expect(trialKind(["NA"])).toBe("Study");
    expect(trialKind([])).toBe("Study");
  });

  it("says the registry's status in plain words, and shows one it does not know as it is", () => {
    expect(trialStatusWord("ACTIVE_NOT_RECRUITING")).toBe("Running, not recruiting");
    expect(trialStatusWord("COMPLETED")).toBe("Finished");
    expect(trialStatusWord("Recruiting")).toBe("Recruiting");
    expect(trialStatusWord("AVAILABLE_SOON")).toBe("Available soon");
    expect(trialStatusWord(null)).toBe("Not on record");
  });

  it("says when a study ran from the dates on record", () => {
    expect(trialYears("2010-05-01", "2027-06-30")).toBe("2010 to 2027");
    expect(trialYears("2010-05", "2010-12")).toBe("2010");
    expect(trialYears("2025-03-01", null)).toBe("Since 2025");
    expect(trialYears(null, "2013-01-01")).toBe("To 2013");
    expect(trialYears(null, null)).toBeNull();
  });

  it("lists running studies first, then the latest to start, and says Supports by trial number", () => {
    const trials = [trial(1, { start: "2006-01-01", end: "2007-01-01", phases: ["PHASE1"] }), trial(2, { start: "2010-01-01", end: "2027-01-01", status: "ACTIVE_NOT_RECRUITING", role: "Principal Investigator" }), trial(3, { start: "2009-01-01", end: "2013-01-01" })];
    const v = view([], { trials, listed: [notice("a", { trials: ["NCT00000003"] }), notice("b", { trials: ["NCT99999999"] })] });
    expect(v.trials.rows!.map((r) => r.nct)).toEqual(["NCT00000002", "NCT00000003", "NCT00000001"]);
    expect(v.trials.rows![0]).toMatchObject({ kind: "Study", years: "2010 to 2027", status: "Running, not recruiting", running: true, part: "Principal Investigator", href: "https://clinicaltrials.gov/study/NCT00000002", supports: [] });
    expect(v.trials.rows![1]!.supports.map((s) => s.opportunityId)).toEqual(["a"]);
    expect(v.trials.line).toBe("3 studies on record, 1 still running by registry status.");
  });

  it("says not loaded, which is not none", () => {
    expect(view([], { trials: null }).trials).toEqual({ line: "Clinical trials are not loaded yet for Maya. That is not the same as having none.", rows: null });
    expect(view([], { trials: [] }).trials).toEqual({ line: "No clinical trial on record.", rows: [] });
  });
});

describe("the invented people", () => {
  const who = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
  const build = (key: string) => {
    const id = who(key).id;
    const record = fixtureResearch(id)!;
    const research = buildResearch({ id, name: who(key).name, today: TODAY, record });
    const page = buildPerson({ ...fixturePersonFacts(id, { community: null, calendar: "ucsf", papers: null })!, photo: null });
    const stored = raiseFactsOf({ results: fixtureReadResults(id), noticeOf: fixtureRaiseNotice, details: fixtureStoredDetails(id), today: TODAY, calendar: "ucsf", slug: null });
    const raise = groupToRaise({ firstName: page.firstName, today: TODAY, rows: page.open.rows, general: stored.general, funding: ownFunding(research.grants.rows, TODAY), grants: research.grants.rows });
    const listed = listedNotices(raise, stored.cites, stored.citedRecords);
    const profile = buildProfile({ page, research, today: TODAY, calendar: "ucsf", readings: new Map(), read: null });
    return { record, research, page, listed, profile, funding: buildFunding({ research, listed, firstName: page.firstName, today: TODAY }) };
  };

  it.each(["maya", "eli", "sana", "omar", "ines"])("%s: the header, the key facts, this section and the People list agree on when their own grants end", (key) => {
    const { record, research, profile, funding } = build(key);
    const own = ownFunding(research.grants.rows, TODAY);
    const runway = fundingRunway(record.grants, TODAY);
    // The People list's runway and the profile's own-funding rule are one function.
    expect(listResearch(who(key).id, record, [], TODAY).runway).toEqual(runway);
    expect(own.runway).toEqual(runway);
    // The bars are the grants that rule calls running, to the day.
    expect(funding.chart?.own.map((b) => b.key) ?? []).toEqual(own.running.map((g) => g.key));
    for (const g of own.running) expect(funding.awards.rows!.find((r) => r.key === g.key)!.ends).toMatch(/^Ends /);
    // The last own end date on this page is the month the runway names.
    const last = own.running[own.running.length - 1];
    if (last) expect(runway.ends).toBe(`Ends ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(last.end.slice(5, 7)) - 1]} ${last.end.slice(0, 4)}`);
    // The marked date is the key fact's date, and has the same name.
    const fact = profile.facts.find((f) => f.id === "renewal")!;
    if (funding.chart) {
      expect(funding.chart.mark.renewal).toBe(fact.label === "Next renewal date");
      expect(funding.chart.mark.label).toContain(fact.value);
    }
    // Where the reading is about their funding, this section says the same sentence.
    if ([2, 3, 4, 6].includes(profile.reading.rule)) expect(funding.sentence).toBe(profile.reading.why);
  });

  it.each(["maya", "eli", "sana", "omar", "ines"])("%s: an award or a trial says Supports only for a listed notice whose answer cites its number", (key) => {
    const { listed, funding } = build(key);
    const awards = new Map(listed.map((n) => [n.opportunityId, new Set(n.awards)]));
    const trials = new Map(listed.map((n) => [n.opportunityId, new Set(n.trials)]));
    for (const r of funding.awards.rows ?? []) for (const s of r.supports) expect((r.number ?? "").split(" / ").some((n) => awards.get(s.opportunityId)?.has(n))).toBe(true);
    for (const r of funding.trials.rows ?? []) for (const s of r.supports) expect(trials.get(s.opportunityId)?.has(r.nct)).toBe(true);
  });

  it("has someone whose award supports a notice, and someone with nothing of their own running", () => {
    expect(build("maya").funding.awards.rows!.some((r) => r.supports.length > 0)).toBe(true);
    const omar = build("omar").funding;
    expect(omar.chart!.own).toEqual([]);
    expect(omar.chart!.shared.length).toBeGreaterThan(0);
  });

  it("writes no score, no percentage and no pronoun", () => {
    for (const key of ["maya", "eli", "sana", "omar", "ines"]) {
      const text = JSON.stringify(build(key).funding);
      expect(text).not.toMatch(/\d\s?%|\bscore\b|probab/i);
      expect(text).not.toMatch(/\b(she|her|hers|he|him|his)\b/i);
    }
  });
});
