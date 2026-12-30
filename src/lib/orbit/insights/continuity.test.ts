/**
 * Continuity: the last renewal date without a gap, who is counted, and that
 * it says what the person's own page says. Everyone is invented.
 */
import { describe, expect, it } from "vitest";
import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureBriefingFacts, type InsightsCase } from "@/lib/orbit/fixtures/insights";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildAhead, DEFAULT_AHEAD, lapseSentence } from "@/lib/orbit/insights/ahead";
import { buildAsking, buildContinuity, renewRow, splitRenewals, type BriefingFacts } from "@/lib/orbit/insights/briefing";
import { continuityOf, lastWithoutGap, renewalDates } from "@/lib/orbit/insights/continuity";
import { signatureOf, type SetAside } from "@/lib/orbit/insights/settle";
import { buildFunding } from "@/lib/orbit/people/funding";
import { RENEWAL_DATES } from "@/lib/orbit/people/nih-dates";
import { ownFunding, type AwardFacts } from "@/lib/orbit/people/profile";
import { buildResearch } from "@/lib/orbit/people/research";

const TODAY = FIXTURE_TODAY;
const PERIOD = { funder: null, months: 6 as const };
const award = (type: string, end: string | null, over: Partial<AwardFacts> = {}): AwardFacts => ({ key: `${type}-${end}`, title: "An invented award", number: `${type}XX990001`, status: "active", end, ...over });
const facts = (show: InsightsCase | null = null, community: string | null = null) => fixtureBriefingFacts({ community, show, watched: null });
const withAwards = (awards: Record<string, AwardFacts[] | null>, over: Partial<BriefingFacts> = {}): BriefingFacts => ({ ...facts(), people: Object.keys(awards).map((name) => ({ id: name, name, role: null, open: 0 })), awards: new Map(Object.entries(awards)), ...over });
const ids = (f: BriefingFacts) => { const s = splitRenewals(f); return { by: s.groups.map((g) => [g.by.due, g.people.map((r) => r.person.id)]), past: s.past.map((r) => r.person.id), undated: s.undated.map((r) => r.person.id) }; };

describe("the last renewal date without a gap", () => {
  it.each([
    // March can start on September 1.
    ["2027-08-30", null],
    ["2027-08-31", "2027-03-05"],
    ["2028-03-30", "2027-03-05"],
    // July can start on April 1. July 5, 2027 is the day a federal holiday is kept, so the date moves to the 6th.
    ["2028-03-31", "2027-07-06"],
    ["2028-06-29", "2027-07-06"],
    // November can start on July 1.
    ["2028-06-30", "2027-11-05"],
  ])("an award that ends %s: %s", (end, due) => expect(lastWithoutGap(end, TODAY)?.due ?? null).toBe(due));

  it("counts the date itself as still ahead, and moves on the day after", () => {
    expect(lastWithoutGap("2027-08-31", "2027-03-05")?.due).toBe("2027-03-05");
    expect(lastWithoutGap("2027-08-31", "2027-03-06")).toBeNull();
  });

  it("moves a date that falls on a weekend to the Monday", () => {
    // March 5, 2028 is a Sunday.
    expect(lastWithoutGap("2028-08-31", "2027-12-01")?.due).toBe("2028-03-06");
    expect(lastWithoutGap("2028-08-31", "2028-03-06")?.due).toBe("2028-03-06");
  });

  it("lists NIH's dates in a window, and each once", () => {
    expect(renewalDates(TODAY, "2027-12-21")).toEqual(["2027-03-05", "2027-07-06", "2027-11-05"]);
    expect(renewalDates(TODAY, "2027-03-04")).toEqual([]);
    expect(RENEWAL_DATES).toHaveLength(3);
  });
});

describe("who is counted", () => {
  it("nobody whose awards are not loaded, who has none of their own, or who has one that runs on", () => {
    for (const a of [null, undefined, [], [award("P30", "2027-09-30")], [award("R01", "2027-09-30"), award("R01", "2031-06-30")], [award("R01", null)], [award("R01", "2027-09-30", { status: "ended" })]]) expect(continuityOf(a, TODAY)).toBeNull();
  });
  it("by the award that ends last, and never by a shared program", () => {
    const at = continuityOf([award("R01", "2027-04-30"), award("R01", "2028-01-31"), award("P30", "2028-02-28")], TODAY)!;
    expect([at.last.end, at.running.map((a) => a.end), at.by!.due]).toEqual(["2028-01-31", ["2027-04-30", "2028-01-31"], "2027-03-05"]);
  });
  it("with no renewal date where the last award is not an R01 or a U01", () => {
    expect(continuityOf([award("R01", "2027-06-30"), award("R21", "2027-09-30")], TODAY)).toMatchObject({ by: null, gap: null });
    // Two that end the same day: the one that renews has a date to work to.
    expect(continuityOf([award("R01", "2027-09-30"), award("R21", "2027-09-30")], TODAY)!.by!.due).toBe("2027-03-05");
  });
  it("follows a person's word that an award is or is not their own", () => {
    expect(continuityOf([award("U01", "2027-09-30", { counted: "shared" })], TODAY)).toBeNull();
  });
});

describe("the same as each person's own page", () => {
  it.each(FIXTURE_PEOPLE.map((p) => [p.name, p.id] as const))("%s", (name, id) => {
    const record = fixtureResearch(id);
    const f = facts();
    const said = splitRenewals({ ...f, people: [{ id, name, role: null, open: 0 }] });
    if (!record) return expect(said.all).toEqual([]);
    const research = buildResearch({ id, name, today: TODAY, record });
    const own = ownFunding(research.grants.rows, TODAY);
    const page = buildFunding({ research, listed: [], firstName: "They", today: TODAY });
    if (!own.ending) return expect(said.all).toEqual([]);
    const [renewer] = said.all;
    const row = renewRow(renewer!, f, new Map());
    expect(renewer!.at.running).toEqual(own.running);
    expect(row.end).toBe(own.running[own.running.length - 1]!.end);
    expect(row.awards.split(". ").length).toBe(own.running.length);
    // The page's sentence for that award ends with the gap, word for word.
    const bar = page.chart!.own.find((b) => b.key === renewer!.at.last.key)!;
    if (row.gap) expect(bar.note).toContain(row.gap);
    // Where the next date still avoids a gap, it is the page's own renewal date or a later one.
    if (renewer!.at.by) expect(renewer!.at.by.due >= renewalDates(TODAY, "2027-12-31")[0]!).toBe(true);
  });
});

describe("the finding", () => {
  it("takes the nearest date, and keeps the others apart", () => {
    const f = withAwards({ a: [award("R01", "2027-12-31")], b: [award("R01", "2028-05-31")], c: [award("U01", "2027-03-31")], d: [award("K23", "2027-10-31")], e: null });
    expect(ids(f)).toEqual({ by: [["2027-03-05", ["a"]], ["2027-07-06", ["b"]]], past: ["c"], undated: ["d"] });
    const c = buildContinuity(f, PERIOD)!;
    expect([c.headline, c.figure.value, c.why]).toEqual(["One investigator would need to renew by Mar 5 to avoid a gap in NIH funding.", "1", ["The last NIH award of their own ends in Dec 2027. A renewal sent on Mar 5 can start in September or December 2027.", "One more is already past that point: their awards end before a renewal sent on the next date could start."]]);
    expect(c.notes).toContain("One more has until Jul 6.");
  });
  it("waits until its date is inside the period, and is silent when awards were not read", () => {
    const f = withAwards({ b: [award("R01", "2028-05-31")] });
    expect([buildContinuity(f, PERIOD), buildContinuity(f, { ...PERIOD, months: 12 })?.figure.label]).toEqual([null, "Renew by Jul 6, 2027"]);
    for (const awards of ["off", null] as const) expect(buildContinuity({ ...facts(), awards }, PERIOD)).toBeNull();
  });
  it("shows an application being worked on as a fact, and still counts the person", () => {
    const f = facts();
    const e = buildContinuity(f, PERIOD)!.evidence;
    if (e.kind !== "continuity") throw new Error(e.kind);
    const fact = e.rows.find((r) => r.fact)!;
    expect(fact.fact).toMatch(/^Developing in Outreach: /);
  });
  it("never says that a renewal is or is not in motion", () => {
    for (const slug of [null, "immunox", "diabetes-center"]) {
      const c = buildContinuity(facts(null, slug), PERIOD)!;
      expect(JSON.stringify([c.headline, c.why, c.notes, c.because, c.evidence])).not.toMatch(/in motion|has a renewal|no renewal is|not started/i);
    }
  });
});

describe("setting one person aside", () => {
  const f = withAwards({ a: [award("R01", "2027-12-31")], b: [award("R01", "2028-01-31")] });
  const target = renewRow(splitRenewals(f).all[0]!, f, new Map()).target!;
  const aside: SetAside = { id: "1", ...target, reason: "in_hand", note: null, by: null, mine: true, day: "2026-12-12", at: "2026-12-12T10:00:00Z", undone: false };
  const settled = { ...f, settle: { state: "ready" as const, asides: [aside], seen: null } };
  it("takes them out of the finding, the calendar and the sentence", () => {
    expect(ids(settled).by).toEqual([["2027-03-05", ["b"]]]);
    expect(buildContinuity(settled, PERIOD)!.asides.map((l) => l.what)).toEqual(["a"]);
    expect(lapseSentence(settled, 6)).toContain("one investigator passes the last renewal date without a gap. What was set aside is left out.");
    expect(buildAhead(settled, DEFAULT_AHEAD).groups.flatMap((g) => g.rows).find((r) => r.renewal)!.renewal!.people.map((p) => p.id)).toEqual(["b"]);
  });
  it("brings them back when the end date on record moves", () => {
    const moved = { ...settled, awards: new Map([["a", [award("R01", "2028-02-29")]], ["b", [award("R01", "2028-01-31")]]]) };
    expect([ids(moved).by[0]![1], splitRenewals(moved).back.get("a")]).toEqual([["b", "a"], "Back because the record changed since Dec 12."]);
    expect(target.signature).toBe(signatureOf([{ id: "renew:a", day: "2027-12-31" }]));
  });
});

describe("Ahead", () => {
  const renewals = (months: 3 | 6 | 12, f = facts()) => buildAhead(f, { ...DEFAULT_AHEAD, months }).groups.flatMap((g) => g.rows).filter((r) => r.renewal);
  it("has one row for each date in the window, with the finding's own title", () => {
    expect([3, 6, 12].map((m) => renewals(m as 3).map((r) => r.date))).toEqual([["2027-03-05"], ["2027-03-05"], ["2027-03-05", "2027-07-06", "2027-11-05"]]);
    expect(`${renewals(6)[0]!.title}.`).toBe(buildContinuity(facts(), PERIOD)!.headline);
  });
  it("draws from the start to the date, and on to the last award's end", () => {
    const [r] = renewals(12);
    expect(r!.bar!.from < r!.at && r!.at < r!.renewal!.tail && r!.renewal!.tail <= 1).toBe(true);
    // Maya's, Lena's: the two that end inside the year.
    expect(r!.renewal!.ends).toHaveLength(2);
  });
  it("has no row and no line where awards were not read, and does not say that nothing lapses", () => {
    for (const show of ["no-awards", "awards-off"] as const) {
      expect(renewals(12, facts(show))).toEqual([]);
      expect(buildAhead(facts(show), DEFAULT_AHEAD).axis.renewals).toEqual([]);
    }
    expect(lapseSentence({ ...facts("quiet"), awards: null }, 6)).toBeNull();
  });
});

describe("where the asking goes", () => {
  it("says when a much-asked person's awards end, and leaves out someone set aside", () => {
    const f = facts();
    const why = (g: BriefingFacts) => buildAsking(g, PERIOD)!.why.join(" ");
    expect(why(f)).toMatch(/NIH awards of their own that all end within 18 months/);
    expect(why({ ...f, awards: null })).not.toMatch(/NIH award/);
    const e = buildAsking(f, PERIOD)!.evidence;
    if (e.kind !== "asking") throw new Error(e.kind);
    const who = e.people[0]!;
    const only: BriefingFacts = { ...f, awards: new Map([[who.id, [award("R01", "2027-08-31")]]]) };
    expect(why(only)).toMatch(new RegExp(`${who.name}, asked \\w+ times, has an NIH award ending in Aug 2027\\.`));
    const { key, subject, signature } = renewRow(splitRenewals(only).all[0]!, only, new Map()).target!;
    expect(why({ ...only, settle: { state: "ready", seen: null, asides: [{ id: "1", key, subject, signature, reason: "in_hand", note: null, by: null, mine: true, day: "2026-12-12", at: "2026-12-12T10:00:00Z", undone: false }] } })).not.toMatch(/NIH award/);
  });
});
