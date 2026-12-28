import { describe, expect, it } from "vitest";
import type { OpenRow } from "@/lib/orbit/people/model";
import { ownFunding } from "@/lib/orbit/people/profile";
import { RAISE_GROUP_SHOWN } from "@/lib/orbit/people/profile-rules";
import {
  GENERAL_LINE,
  LISTED_PARTS,
  MADE_PARTS,
  PART_REASON,
  byReadiness,
  bySoonest,
  dateLine,
  endedProgramLine,
  groupOf,
  groupOrder,
  groupToRaise,
  keepLine,
  leftOutLine,
  listMade,
  madePartOf,
  needsFunding,
  noticeKind,
  raiseRow,
  renewalRow,
  type RaiseRow,
  type ReadResult,
} from "@/lib/orbit/people/raise";
import type { GrantRow } from "@/lib/orbit/people/research";

const TODAY = "2026-12-21";

const award = (number: string | null, end: string | null, over: Partial<GrantRow> = {}): GrantRow => ({ key: `${number}:${end}`, title: `Award ${number ?? "with no number"}`, number, years: null, status: end != null && end < TODAY ? "ended" : "active", end, lastYear: null, roles: ["Contact PI"], organization: null, href: null, ...over });

let n = 0;
const open = (over: Partial<OpenRow> = {}): OpenRow => {
  n += 1;
  return { opportunityId: `notice-${n}`, title: `Invented notice ${n}`, href: `/orbit/opportunities/notice-${n}`, why: null, tier: "worth_checking", date: "Sponsor date Feb 16 · 57 days · 38 working", short: false, state: "new", stateWord: "New", evidenceHref: `/orbit/opportunities/notice-${n}?evidence=x`, write: null, recipientId: null, due: "2027-02-16", working: 38, repliedOn: null, canWrite: true, code: null, ceiling: null, label: "moderate", undecided: true, ...over };
};
const row = (over: Partial<OpenRow> = {}): RaiseRow => raiseRow(open(over));
const general = (over: Partial<OpenRow> = {}): RaiseRow => ({ ...row({ code: "R01", undecided: false, ...over }), general: true });

/** Own funding that needs keeping up: one R01 that ends inside the window. */
const ENDING = ownFunding([award("R01XX900001", "2027-08-31")], TODAY);
/** Own funding that is secure: an R01 that runs for years. */
const SECURE = ownFunding([award("R01XX900002", "2030-08-31")], TODAY);
const NONE = ownFunding([award("R01XX900003", "2024-08-31")], TODAY);
const UNREAD = ownFunding(null, TODAY);

describe("the kind of application a notice asks for", () => {
  it("calls the named exploratory award types exploratory, whatever the ceiling", () => {
    for (const code of ["R03", "R21", "R34", "R61"]) expect(noticeKind({ code, ceiling: 2_000_000 })).toBe("exploratory");
    expect(noticeKind({ code: "r21", ceiling: null })).toBe("exploratory");
  });

  it("calls training awards, career awards and centers training", () => {
    for (const code of ["T32", "K23", "F31", "K12", "P30", "R25", "U24"]) expect(noticeKind({ code, ceiling: null })).toBe("training");
  });

  it("calls an R01, a program project and a cooperative agreement large", () => {
    for (const code of ["R01", "P01", "U01", "R35"]) expect(noticeKind({ code, ceiling: null })).toBe("large");
  });

  it("goes by the ceiling where the code does not say", () => {
    expect(noticeKind({ code: null, ceiling: 750_000 })).toBe("large");
    expect(noticeKind({ code: null, ceiling: 150_000 })).toBe("small");
    expect(noticeKind({ code: null, ceiling: null })).toBe("small");
  });
});

describe("whether funding needs keeping up", () => {
  it("does when every own grant ends inside the window", () => expect(needsFunding(ENDING)).toBe(true));
  it("does when none is running", () => expect(needsFunding(NONE)).toBe(true));
  it("does not when a grant runs past the window", () => expect(needsFunding(SECURE)).toBe(false));
  it("does not when the awards could not be read", () => expect(needsFunding(UNREAD)).toBe(false));
});

describe("the one group a notice belongs to", () => {
  it("puts a large research notice under keeping funded when funding needs it", () => {
    expect(groupOf(row({ code: "R01" }), true)).toBe("keep");
    expect(groupOf(row({ code: null, ceiling: 600_000 }), true)).toBe("keep");
  });

  it("puts a large research notice under other notices when funding is secure", () => {
    expect(groupOf(row({ code: "R01" }), false)).toBe("other");
  });

  it("puts smaller and exploratory research under something new, with or without need", () => {
    for (const need of [true, false]) {
      expect(groupOf(row({ code: "R21" }), need)).toBe("new");
      expect(groupOf(row({ code: "R61" }), need)).toBe("new");
      expect(groupOf(row({ code: null, ceiling: 90_000 }), need)).toBe("new");
    }
  });

  it("puts training programs and centers under training, never under keeping funded", () => {
    for (const need of [true, false]) {
      expect(groupOf(row({ code: "T32" }), need)).toBe("training");
      expect(groupOf(row({ code: "P30", ceiling: 2_000_000 }), need)).toBe("training");
    }
  });

  it("puts a general NIH notice in its own group whatever its award type", () => {
    for (const code of ["R01", "R21", "T32", "P01"]) for (const need of [true, false]) expect(groupOf(general({ code }), need)).toBe("general");
  });

  it("leads with keeping funded when it is needed, and with other notices when it is not; general notices are last", () => {
    expect(groupOrder(true)).toEqual(["keep", "new", "training", "other", "general"]);
    expect(groupOrder(false)).toEqual(["other", "new", "training", "general"]);
  });
});

describe("the order of the rows", () => {
  it("puts a notice with enough time left before one that is short", () => {
    const short = row({ short: true, tier: "close_fit", due: "2027-01-05" });
    const roomy = row({ short: false, tier: "worth_checking", due: "2027-03-05" });
    expect([short, roomy].sort(byReadiness)).toEqual([roomy, short]);
  });

  it("then puts a close fit before one worth checking", () => {
    const check = row({ tier: "worth_checking", due: "2027-01-20" });
    const close = row({ tier: "close_fit", due: "2027-03-05" });
    expect([check, close].sort(byReadiness)).toEqual([close, check]);
  });

  it("then puts the nearest date first, and a notice with no date last", () => {
    const later = row({ due: "2027-03-05" });
    const sooner = row({ due: "2027-01-20" });
    const undated = row({ due: null });
    expect([undated, later, sooner].sort(byReadiness)).toEqual([sooner, later, undated]);
  });

  it("orders the one list by date alone", () => {
    const short = row({ short: true, tier: "worth_checking", due: "2027-01-05" });
    const close = row({ tier: "close_fit", due: "2027-03-05" });
    const undated = row({ tier: "close_fit", due: null });
    expect([undated, close, short].sort(bySoonest)).toEqual([short, close, undated]);
  });
});

describe("the open notices sorted into groups", () => {
  const rows = [open({ code: "R01" }), open({ code: "R21" }), open({ code: "T32" }), open({ code: null, ceiling: 100_000 }), open({ code: "U01" })];
  const generals = [general({ code: "R01" }), general({ code: "R21" })];

  it("puts every notice in exactly one group, and none is lost", () => {
    for (const funding of [ENDING, SECURE, NONE, UNREAD]) {
      const view = groupToRaise({ firstName: "Maya", today: TODAY, rows, general: generals, funding, grants: null });
      const ids = view.groups.flatMap((g) => g.rows.map((r) => r.opportunityId));
      expect(ids).toHaveLength(rows.length + generals.length);
      expect(new Set(ids).size).toBe(ids.length);
      expect(view.total).toBe(ids.length);
      expect([...ids].sort()).toEqual(view.soonest.map((r) => r.opportunityId).sort());
    }
  });

  it("lists a general NIH notice once, and only in its own group", () => {
    const view = groupToRaise({ firstName: "Maya", today: TODAY, rows, general: generals, funding: ENDING, grants: null });
    const group = view.groups.find((g) => g.key === "general")!;
    expect(group.rows.map((r) => r.opportunityId)).toEqual(expect.arrayContaining(generals.map((g) => g.opportunityId)));
    expect(group.rows).toHaveLength(2);
    expect(group.line).toBe(GENERAL_LINE);
    for (const g of view.groups.filter((x) => x.key !== "general")) expect(g.rows.some((r) => r.general)).toBe(false);
    expect(view.groups.at(-1)!.key).toBe("general");
  });

  it("lists a general notice the page already lists once, in the general group, with the page's own row", () => {
    const talking = open({ code: "R01", state: "asked", stateWord: "Asked", undecided: false, write: { mode: "nudge", label: "Nudge", primary: false } });
    const twice = { ...general({ code: "R01" }), opportunityId: talking.opportunityId, gap: "A stored gap." };
    const view = groupToRaise({ firstName: "Maya", today: TODAY, rows: [...rows, talking], general: [twice], funding: ENDING, grants: null });
    expect(view.total).toBe(rows.length + 1);
    const where = view.groups.filter((g) => g.rows.some((r) => r.opportunityId === talking.opportunityId));
    expect(where.map((g) => g.key)).toEqual(["general"]);
    expect(where[0]!.rows[0]).toMatchObject({ general: true, state: "asked", write: { mode: "nudge" }, gap: "A stored gap." });
  });

  it("names the groups, with the person's first name and no pronoun", () => {
    const view = groupToRaise({ firstName: "Maya", today: TODAY, rows, general: generals, funding: ENDING, grants: null });
    expect(view.groups.map((g) => g.heading)).toEqual(["Keep Maya’s research funded", "Start something new", "Training and programs", "General NIH notices"]);
    expect(JSON.stringify(view)).not.toMatch(/\b(she|her|he|his|him)\b/i);
  });

  it("puts large research under other notices, first, when funding is secure", () => {
    const view = groupToRaise({ firstName: "Maya", today: TODAY, rows, general: generals, funding: SECURE, grants: null });
    expect(view.groups.map((g) => g.key)).toEqual(["other", "new", "training", "general"]);
    expect(view.groups[0]!.rows.map((r) => r.code)).toEqual(["R01", "U01"]);
    expect(view.groups.every((g) => g.renewal == null)).toBe(true);
  });

  it("leaves out a group with nothing in it", () => {
    const view = groupToRaise({ firstName: "Maya", today: TODAY, rows: [open({ code: "R21" })], general: [], funding: SECURE, grants: null });
    expect(view.groups.map((g) => g.key)).toEqual(["new"]);
  });

  it("keeps the keeping-funded group for its renewal row even with no notice in it", () => {
    const view = groupToRaise({ firstName: "Maya", today: TODAY, rows: [open({ code: "R21" })], general: [], funding: ENDING, grants: null });
    expect(view.groups.map((g) => g.key)).toEqual(["keep", "new"]);
    expect(view.groups[0]!.rows).toEqual([]);
    expect(view.groups[0]!.renewal).not.toBeNull();
  });

  it("shows three in a group before the rest", () => {
    expect(RAISE_GROUP_SHOWN).toBe(3);
    expect(groupToRaise({ firstName: "Maya", today: TODAY, rows, general: [], funding: SECURE, grants: null }).shown).toBe(3);
  });

  it("says nothing when there is nothing open", () => {
    const view = groupToRaise({ firstName: "Maya", today: TODAY, rows: [], general: [], funding: SECURE, grants: null });
    expect(view).toMatchObject({ total: 0, groups: [], soonest: [] });
  });
});

describe("the lines under the headings", () => {
  it("says when the person's own grants end", () => {
    expect(keepLine(ENDING, "Maya")).toBe("Maya’s own grants end within 18 months: R01 in August 2027.");
  });

  it("says that none is running, and when the last ended", () => {
    expect(keepLine(NONE, "Omar")).toBe("No grant of Omar’s own is running on record. The last, R01, ended in August 2024.");
    expect(keepLine(ownFunding([], TODAY), "Omar")).toBe("No grant of Omar’s own is running on record.");
  });

  it("names a shared program that ended in the last year, the latest of them", () => {
    const grants = [award("T32XX900001", "2026-06-30", { title: "A training program in immunology" }), award("P30XX900001", "2026-03-31", { title: "A center" }), award("T32XX900002", "2024-06-30", { title: "An older program" })];
    expect(endedProgramLine(grants, TODAY)).toBe("A program on record ended in June 2026: A training program in immunology.");
  });

  it("says nothing of a program that ended longer ago, is still running, or is the person's own award", () => {
    expect(endedProgramLine([award("T32XX900002", "2024-06-30"), award("T32XX900003", "2029-06-30"), award("R01XX900009", "2026-06-30")], TODAY)).toBeNull();
    expect(endedProgramLine(null, TODAY)).toBeNull();
  });
});

describe("the renewal row", () => {
  it("names the award, when it ends, and NIH's next two dates", () => {
    expect(renewalRow(ENDING, [], TODAY)).toEqual({
      title: "Renew or replace the R01 on Award R01XX900001",
      ends: "Ends August 2027.",
      dates: "NIH next takes renewals on March 5, 2027, and new R01 applications on February 5, 2027.",
      general: null,
    });
  });

  it("gives no dates for an award that does not renew on the R01 cycle", () => {
    const row = renewalRow(ownFunding([award("R35XX900001", "2027-08-31")], TODAY), [], TODAY)!;
    expect(row.title).toBe("Renew or replace the R35 on Award R35XX900001");
    expect(row.dates).toBeNull();
  });

  it("carries a fit word only where a general R01 notice was read for the person", () => {
    const r01 = general({ code: "R01", tier: "close_fit" });
    expect(renewalRow(ENDING, [general({ code: "R21" })], TODAY)!.general).toBeNull();
    expect(renewalRow(ENDING, [general({ code: "R21" }), r01], TODAY)!.general).toEqual({ tier: "close_fit", href: r01.href, title: r01.title });
  });

  it("is absent when funding is secure, when none is running, and when the awards were not read", () => {
    expect(renewalRow(SECURE, [], TODAY)).toBeNull();
    expect(renewalRow(NONE, [], TODAY)).toBeNull();
    expect(renewalRow(UNREAD, [], TODAY)).toBeNull();
  });
});

describe("the date line", () => {
  it("is the stored date as it is when there is time", () => {
    expect(dateLine({ date: "Sponsor date Feb 16 · 57 days · 38 working", short: false })).toBe("Sponsor date Feb 16 · 57 days · 38 working");
  });

  it("says the date is tight when the working days left are fewer than the usual run-up", () => {
    expect(dateLine({ date: "Sponsor date Jan 19 · 29 days · 17 working", short: true })).toBe("Sponsor date Jan 19 is tight · 29 days · 17 working");
  });
});

describe("how the list was made", () => {
  const result = (over: Partial<ReadResult> = {}): ReadResult => ({ opportunityId: `n-${(n += 1)}`, tier: "strong", route: "Pass", eligibility: "Confirmed", reviewState: "Reviewed", open: true, setAside: false, ...over });

  it("counts a possible lead, a poor grade and a missing grade as not close to their science, whatever the route", () => {
    for (const tier of ["exploratory", "poor", null] as const) for (const route of ["Pass", "Review", "Hold", "Suppress", "Parent only"]) expect(madePartOf(result({ tier, route }))).toBe("far");
  });

  it("counts a notice in range that is not open now as no longer open", () => {
    expect(madePartOf(result({ open: false, route: "Hold" }))).toBe("not_open");
    expect(madePartOf(result({ open: false, route: "Hold", eligibility: "Likely ineligible" }))).toBe("not_open");
  });

  it("counts a pair this office set aside as set aside", () => {
    expect(madePartOf(result({ setAside: true }))).toBe("aside");
  });

  it("counts a route of Hold or Suppress on an open notice as fits but cannot lead", () => {
    expect(madePartOf(result({ route: "Hold", eligibility: "Likely ineligible" }))).toBe("cannot_lead");
    expect(madePartOf(result({ tier: "moderate", route: "Suppress", eligibility: "Ineligible" }))).toBe("cannot_lead");
  });

  it("counts Pass and Parent only as worth a look", () => {
    expect(madePartOf(result({ route: "Pass" }))).toBe("look");
    expect(madePartOf(result({ tier: "moderate", route: "Parent only" }))).toBe("look");
  });

  it("counts a review with eligibility in their favour as still being read", () => {
    expect(madePartOf(result({ route: "Review", eligibility: "Likely eligible", reviewState: "Pending" }))).toBe("reading");
    expect(madePartOf(result({ route: "Review", eligibility: "Confirmed", reviewState: "Needs review" }))).toBe("reading");
  });

  it("counts a review with eligibility not settled as a rule to check first", () => {
    expect(madePartOf(result({ route: "Review", eligibility: "Verification needed" }))).toBe("rule");
    expect(madePartOf(result({ route: "Review", eligibility: null }))).toBe("rule");
  });

  it("counts a route it does not know as a rule to check first, so nothing is dropped", () => {
    expect(madePartOf(result({ route: "Something new" }))).toBe("rule");
    expect(madePartOf(result({ route: null }))).toBe("rule");
  });

  it("adds up to the number read, for every mix of grade, route, eligibility and standing", () => {
    const results: ReadResult[] = [];
    for (const tier of ["strong", "moderate", "exploratory", "poor", null] as const)
      for (const route of ["Pass", "Parent only", "Review", "Hold", "Suppress", "Unknown", null])
        for (const eligibility of ["Confirmed", "Likely eligible", "Verification needed", "Likely ineligible", "Ineligible", null])
          for (const isOpen of [true, false]) for (const setAside of [true, false]) results.push(result({ tier, route, eligibility, open: isOpen, setAside }));
    const view = listMade(results);
    expect(view.read).toBe(results.length);
    expect(view.parts.reduce((sum, p) => sum + p.count, 0)).toBe(view.read);
    expect(view.parts.map((p) => p.key)).toEqual([...MADE_PARTS]);
    expect(view.parts.every((p) => p.count > 0)).toBe(true);
  });

  it("keeps a part with nothing in it, and reads nothing as nothing", () => {
    const view = listMade([]);
    expect(view.read).toBe(0);
    expect(view.parts).toHaveLength(MADE_PARTS.length);
    expect(view.listed).toEqual([]);
  });

  it("lists the notices in range that were held back, and only those", () => {
    const held = [result({ route: "Hold", eligibility: "Likely ineligible" }), result({ route: "Review", eligibility: null }), result({ route: "Review", eligibility: "Confirmed" })];
    const view = listMade([result(), result({ tier: "poor" }), result({ setAside: true }), result({ open: false }), ...held]);
    expect(view.listed.map((l) => l.opportunityId)).toEqual(held.map((h) => h.opportunityId));
    expect(view.listed.map((l) => l.part)).toEqual(["cannot_lead", "rule", "reading"]);
    expect([...LISTED_PARTS]).toEqual(["cannot_lead", "rule", "reading"]);
  });

  it("never shows a score, a percentage or a probability", () => {
    expect(JSON.stringify(listMade([result(), result({ tier: "poor" })]))).not.toMatch(/%|percent|probab|score/i);
  });
});

describe("the line for a notice left out", () => {
  it("is the screening's first named gap", () => {
    expect(leftOutLine("rule", ["None", "  ", "The record does not show a faculty appointment"])).toBe("The record does not show a faculty appointment.");
    expect(leftOutLine("cannot_lead", ["The notice asks for a new investigator."])).toBe("The notice asks for a new investigator.");
  });

  it("is the plain reason for its part where the screening names none", () => {
    expect(leftOutLine("reading", [])).toBe(PART_REASON.reading);
    expect(leftOutLine("rule", [null, "n/a", "unknown."])).toBe(PART_REASON.rule);
  });
});
