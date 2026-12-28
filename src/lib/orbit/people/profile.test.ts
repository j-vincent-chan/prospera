/**
 * The redesigned profile's rules (profile spec, sections 1 to 4): one test
 * for each rule a sentence on the page can come from. Everyone here is
 * invented.
 */
import { describe, expect, it } from "vitest";
import type { Reading } from "@/lib/fit/v3/reader";
import { calendarDaysBetween, workingDaysBetween } from "@/lib/orbit/dates";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixturePersonFacts } from "@/lib/orbit/fixtures/people";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { awardTypesOf } from "@/lib/orbit/people/award-kind";
import { buildPerson, type OpenRow, type PersonFacts, type PersonPage } from "@/lib/orbit/people/model";
import { nextRenewalDate } from "@/lib/orbit/people/nih-dates";
import { buildProfile, firstSentences, leadsTrial, NO_RECORD, ownFunding, PROFILE_TABS, profileTabOf, profileTabParam, recordSentence, RENEWAL_QUESTION, tabAfterKey, wholeMonths, type ProfileFacts } from "@/lib/orbit/people/profile";
import { RENEWAL_WINDOW_MONTHS } from "@/lib/orbit/people/profile-rules";
import { buildResearch, fundingRunway, nextR01Date, type GrantRow, type ResearchRecord, type TrialRow } from "@/lib/orbit/people/research";

const TODAY = FIXTURE_TODAY; // 2026-12-21
const who = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!;
const notice = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!;

const pageOf = (key: string, over: Partial<PersonFacts> = {}): PersonPage => buildPerson({ ...fixturePersonFacts(who(key).id, { community: null, calendar: "ucsf", papers: null })!, ...over });
const researchOf = (key: string, over: Partial<ResearchRecord> = {}) => buildResearch({ id: who(key).id, name: who(key).name, today: TODAY, record: { ...fixtureResearch(who(key).id)!, ...over } });

const award = (number: string | null, end: string | null, over: Partial<GrantRow> = {}): GrantRow => ({ key: `${number}:${end}`, title: `Award ${number ?? "with no number"}`, number, years: null, status: end != null && end < TODAY ? "ended" : "active", end, lastYear: null, roles: ["Contact PI"], organization: null, href: null, ...over });
const trial = (role: string | null, status: string | null, n = 1): TrialRow => ({ nct: `NCT0000000${n}`, title: `Study ${n}`, status, phases: [], start: null, end: null, role, sponsor: null, conditions: [] });
const row = (over: Partial<OpenRow> = {}): OpenRow => ({ opportunityId: "notice-1", title: "An invented notice", href: "/orbit/opportunities/notice-1", why: null, tier: "worth_checking", date: "", short: false, state: "new", stateWord: "New", evidenceHref: "/orbit/opportunities/notice-1?evidence=x", write: null, recipientId: null, due: "2027-06-01", working: 110, repliedOn: null, canWrite: true, code: null, ceiling: null, label: null, undecided: false, ...over });

/** Maya's page with the rows and awards a test names. Rows default to none, so no rule about a notice applies unless asked for. */
function profile(opts: { key?: string; rows?: OpenRow[]; grants?: GrantRow[] | null; trials?: TrialRow[] | null; record?: Partial<ResearchRecord>; page?: Partial<PersonPage>; facts?: Partial<ProfileFacts>; noRecord?: "not_in_atlas" | "unavailable" } = {}) {
  const key = opts.key ?? "maya";
  const base = pageOf(key);
  const page: PersonPage = { ...base, open: { ...base.open, rows: opts.rows ?? [] }, ...opts.page };
  const record: Partial<ResearchRecord> = { ...opts.record };
  if (opts.grants !== undefined) record.grants = opts.grants;
  if (opts.trials !== undefined) record.trials = opts.trials;
  const research = opts.noRecord ? null : researchOf(key, record);
  return buildProfile({ page, research, missing: opts.noRecord, today: TODAY, calendar: "ucsf", readings: new Map(), read: null, ...opts.facts });
}

const READING: Reading = {
  answer: "{first} is worth contacting.",
  summary: "The notice asks for one thing and {first} does it.",
  reasons: [
    { head: "Uses the method the notice names", text: "The notice asks for single-cell assays. {first}’s lab already runs them. That is a direct match.", record_ids: [], notice_quote: "" },
    { head: "A second reason", text: "It is not the first.", record_ids: [], notice_quote: "" },
  ],
  caveats: [{ head: "The work is in mice", text: "The record shows no human tissue.", record_ids: [], notice_quote: "" }],
  stronger_if: "",
  stronger_grade: null,
  weaker_if: "",
  weaker_grade: null,
  ask_first: "Does {first} have access to human tissue? Who would {first} name as a clinical partner?",
  next_steps: "",
};

describe("sections and addresses", () => {
  it("has five sections, in order", () => {
    expect(PROFILE_TABS.map(([, word]) => word)).toEqual(["Overview", "Opportunities", "Research", "Funding and trials", "Connections"]);
  });

  it("opens the right section for every new and every old address", () => {
    const leads = (v: string) => profileTabOf(v);
    expect(["overview", "opportunities", "research", "funding", "connections"].map(leads)).toEqual(["overview", "opportunities", "research", "funding", "connections"]);
    // The seven tabs of the page before this one.
    expect(["summary", "research", "connections", "papers", "grants", "trials", "recommendations"].map(leads)).toEqual(["overview", "research", "connections", "research", "funding", "funding", "opportunities"]);
    expect([undefined, null, "", "nonsense", ["grants", "papers"]].map((v) => profileTabOf(v as never))).toEqual(["overview", "overview", "overview", "overview", "funding"]);
  });

  it("keeps Overview out of the address", () => {
    expect(PROFILE_TABS.map(([id]) => profileTabParam(id))).toEqual([null, "opportunities", "research", "funding", "connections"]);
  });

  it("moves along the tabs with the arrows, and jumps with Home and End", () => {
    expect(tabAfterKey("overview", "ArrowRight")).toBe("opportunities");
    expect(tabAfterKey("connections", "ArrowRight")).toBe("overview");
    expect(tabAfterKey("overview", "ArrowLeft")).toBe("connections");
    expect(tabAfterKey("research", "Home")).toBe("overview");
    expect(tabAfterKey("research", "End")).toBe("connections");
    expect(tabAfterKey("research", "Enter")).toBeNull();
  });
});

describe("the reading: the first rule that applies", () => {
  it("rule 1: someone who answered and is waiting comes before everything else", () => {
    const p = profile({ rows: [row({ state: "interested", title: "A notice they answered", repliedOn: "2026-12-19" })], grants: [award("R01XX900001", "2027-03-31")] });
    expect(p.reading).toMatchObject({ rule: 1, headline: "Maya is waiting to hear from you", why: "Maya answered about “A notice they answered” on December 19." });
    expect(p.header.compact).toBe("Maya is waiting to hear from you about “A notice they answered”.");
    // A question counts too. The year is said when it is not this one, and a day that was not recorded is not invented.
    expect(profile({ rows: [row({ state: "question", repliedOn: "2025-11-02" })] }).reading.why).toBe("Maya answered about “An invented notice” on November 2, 2025.");
    expect(profile({ rows: [row({ state: "question", repliedOn: null })] }).reading.why).toBe("Maya answered about “An invented notice”. The day was not recorded.");
    // The most recent answer is the one named.
    const two = profile({ rows: [row({ opportunityId: "a", title: "Older", state: "interested", repliedOn: "2026-12-01" }), row({ opportunityId: "b", title: "Newer", state: "question", repliedOn: "2026-12-18" })] });
    expect(two.reading.why).toContain("“Newer”");
    // Someone who was only asked is not waiting.
    expect(profile({ rows: [row({ state: "asked" })], grants: [] }).reading.rule).not.toBe(1);
  });

  it("rule 2: their own grants end within 18 months and one is an R01 or U01, with the dates named", () => {
    const one = profile({ grants: [award("R01XX900001", "2027-08-31")] });
    expect(one.reading).toMatchObject({ rule: 2, headline: "A good time to talk about renewals", why: "The grant that pays for Maya’s own research ends within 9 months, on August 31, 2027." });
    expect(one.reading.why).not.toMatch(/both/i);
    const two = profile({ grants: [award("R01XX900001", "2027-03-31"), award("U01XX900002", "2027-05-31")] });
    expect(two.reading.why).toBe("Both grants that pay for Maya’s own research end within 6 months, on March 31 and May 31, 2027.");
    expect(two.header.compact).toBe("Maya’s own grants end in March and May.");
    const years = profile({ grants: [award("R01XX900001", "2027-11-30"), award("R01XX900002", "2028-02-29")] });
    expect(years.reading.why).toBe("Both grants that pay for Maya’s own research end within 15 months, on November 30, 2027 and February 29, 2028.");
    const three = profile({ grants: [award("R01XX900001", "2027-03-31"), award("R01XX900002", "2027-05-31"), award("R21XX900003", "2028-01-15")] });
    expect(three.reading.why).toBe("All three grants that pay for Maya’s own research end within 13 months. The first ends on March 31, 2027 and the last on January 15, 2028.");
    // A shared program that runs on does not push the question away, and an award the record calls ended is not counted.
    expect(profile({ grants: [award("R01XX900001", "2027-03-31"), award("P30XX900002", "2031-05-31"), award("R01XX900003", "2029-01-31", { status: "ended" })] }).reading.rule).toBe(2);
  });

  it("rule 3: their own grants end within 18 months and none is an R01 or U01", () => {
    const p = profile({ grants: [award("R21XX900001", "2027-04-30"), award("K24XX900002", "2027-09-30")] });
    expect(p.reading).toMatchObject({ rule: 3, headline: "A good time to ask what comes next", why: "Both grants that pay for Maya’s own research end within 10 months, on April 30 and September 30, 2027." });
    expect(p.reading.ask).toBeNull();
    // One grant running past the window: nothing is ending yet.
    expect(profile({ grants: [award("R01XX900001", "2027-03-31"), award("R01XX900002", "2029-03-31")] }).reading.rule).toBe(6);
  });

  it("rule 4: no grant of their own is running, with the last one named and any shared program still running", () => {
    const ended = profile({ grants: [award("R01XX900001", "2026-06-30", { title: "An invented study" }), award("R21XX900002", "2019-01-31")] });
    expect(ended.reading).toMatchObject({ rule: 4, headline: "No grant of their own is running", why: "The last grant of Maya’s own, the R01 “An invented study”, ended in June 2026." });
    expect(ended.header.compact).toBe("No grant of Maya’s own is running.");
    const shared = profile({ grants: [award("R01XX900001", "2026-06-30", { title: "An invented study" }), award("P30XX900002", "2031-03-31")] });
    expect(shared.reading.why).toBe("The last grant of Maya’s own, the R01 “An invented study”, ended in June 2026. One shared program Maya helps run is still running, to March 2031.");
    expect(profile({ grants: [] }).reading.why).toBe("No NIH grant of Maya’s own is on record.");
    // Only shared programs: the invented person who holds nothing else.
    const omar = profile({ key: "omar" });
    expect(omar.reading).toMatchObject({ rule: 4, why: "No NIH grant of Omar’s own is on record. Two shared programs Omar helps run are still running, the last to March 2031." });
  });

  it("never reads awards that are not loaded as none: rules 2 to 4 do not apply", () => {
    const p = profile({ grants: null });
    expect(p.reading).toMatchObject({ rule: 6, headline: "Nothing is urgent right now", why: "NIH awards are not loaded yet for Maya, so the record does not say when their own grants end." });
    expect(profile({ noRecord: "not_in_atlas" }).reading).toMatchObject({ rule: 6, why: "Maya is not in Atlas yet, so there is no record of when their own grants end." });
    expect(profile({ noRecord: "unavailable" }).reading.why).toBe("Prospera’s copy of Atlas could not be read just now, so it cannot say when their own grants end.");
  });

  it("rule 5: a close fit due within 60 working days, with enough time left", () => {
    const secure = [award("R01XX900001", "2030-03-31")];
    const p = profile({ grants: secure, rows: [row({ tier: "worth_checking", due: "2027-01-20", working: 20 }), row({ opportunityId: "b", title: "A close one", tier: "close_fit", due: "2027-02-16", working: 37 })] });
    expect(p.reading).toMatchObject({ rule: 5, headline: "A close fit is coming up", why: "“A close one” is due on February 16, 2027, with 37 working days left." });
    expect(p.header.compact).toBe("A close fit is due on February 16, 2027.");
    // Too far off, too little time left, no date, or not a close fit: nothing is coming up.
    for (const r of [row({ tier: "close_fit", working: 61 }), row({ tier: "close_fit", working: 12, short: true }), row({ tier: "close_fit", due: null, working: null }), row({ tier: "worth_checking", working: 30 })]) expect(profile({ grants: secure, rows: [r] }).reading.rule).toBe(6);
    expect(profile({ grants: secure, rows: [row({ tier: "close_fit", working: 60 })] }).reading.rule).toBe(5);
    // Funding comes first: with grants ending, the same notice does not change the headline.
    expect(profile({ grants: [award("R01XX900001", "2027-03-31")], rows: [row({ tier: "close_fit", working: 30 })] }).reading.rule).toBe(2);
  });

  it("rule 6: otherwise nothing is urgent, and it says when their own grants end or that the record does not say", () => {
    expect(profile({ grants: [award("R01XX900001", "2029-06-30"), award("R01XX900002", "2030-03-31")] }).reading).toMatchObject({ rule: 6, why: "Maya’s own grants run to March 2030." });
    expect(profile({ grants: [award("R01XX900001", null, { status: "active" })] }).reading).toMatchObject({ rule: 6, why: "An NIH grant of Maya’s own is active, and the record does not say when it ends." });
  });
});

describe("what they bring, and what to ask first", () => {
  it("takes the first reason of the first suggestion that has a reading: its head and its first sentence, with the name filled in", () => {
    const rows = [row({ opportunityId: "no-reading" }), row({ opportunityId: "has-reading" })];
    const p = profile({ rows, grants: [award("R01XX900001", "2030-01-31")], facts: { readings: new Map([["has-reading", READING]]) } });
    expect(p.reading.bringsLabel).toBe("What Maya brings");
    expect(p.reading.brings).toBe("Uses the method the notice names. The notice asks for single-cell assays.");
    expect(p.reading.ask).toBe("Does Maya have access to human tissue?");
    // A reading for a notice that is not listed is not used.
    expect(profile({ rows: [row()], facts: { readings: new Map([["elsewhere", READING]]) } }).reading.brings).not.toContain("method");
  });

  it("with no reading, says how much of the record they led and names the largest theme", () => {
    const papers = (k: number, led: boolean, n: number) => Array.from({ length: n }, (_, i) => ({ pmid: `${k}${led ? 1 : 0}${i}`, title: "A paper", journal: null, year: 2020 + (i % 5), k, led, decision: "accept" as const, role: led ? "First author" : "Co-author", tags: [] }));
    const themes = fixtureResearch(who("maya").id)!.themes.slice(0, 2);
    const most = recordSentence(researchOf("maya", { themes, papers: [...papers(0, true, 6), ...papers(0, false, 2), ...papers(1, false, 2)] }));
    expect(most).toBe(`Led 6 of 10 papers, most of them in the theme “${themes[0]!.name}”.`);
    // "Most" is said only of more than half.
    const even = recordSentence(researchOf("maya", { themes, papers: [...papers(0, true, 5), ...papers(1, false, 5)] }));
    expect(even).toBe(`Led 5 of 10 papers. The largest theme is “${themes[0]!.name}”.`);
    expect(recordSentence(researchOf("maya", { themes, papers: papers(0, false, 3) }))).toBe(`Led none of 3 papers, most of them in the theme “${themes[0]!.name}”.`);
    // A theme's name is Atlas's, shown as it is.
    expect(recordSentence(researchOf("maya", { themes: [{ ...themes[0]!, name: "South Asian and Asian American health" }], papers: papers(0, true, 3) }))).toContain("“South Asian and Asian American health”");
    // A paper that is not counted is not counted here either, and no paper at all leaves the line out.
    expect(recordSentence(researchOf("maya", { themes, papers: [...papers(0, true, 2), { ...papers(0, true, 1)[0]!, pmid: "x", uncounted: true }] }))).toMatch(/^Led 2 of 2 papers/);
    expect(recordSentence(researchOf("maya", { papers: [] }))).toBeNull();
    expect(recordSentence(null)).toBeNull();
    expect(profile({ record: { papers: [] } }).reading.brings).toBeNull();
  });

  it("asks about a renewal under rule 2, and otherwise the reading's first question, or nothing", () => {
    const readings = new Map([["notice-1", READING]]);
    expect(profile({ rows: [row()], grants: [award("R01XX900001", "2027-03-31")], facts: { readings } }).reading.ask).toBe(RENEWAL_QUESTION);
    expect(profile({ rows: [row()], grants: [award("R01XX900001", "2030-03-31")], facts: { readings } }).reading.ask).toBe("Does Maya have access to human tissue?");
    expect(profile({ rows: [row()], grants: [award("R01XX900001", "2030-03-31")], facts: { readings: new Map([["notice-1", { ...READING, ask_first: "" }]]) } }).reading.ask).toBeNull();
    expect(profile({ rows: [row()], grants: [award("R01XX900001", "2030-03-31")] }).reading.ask).toBeNull();
  });
});

describe("key facts", () => {
  const fact = (p: ReturnType<typeof profile>, id: string) => p.facts.find((f) => f.id === id)!;

  it("has five, each opening its section", () => {
    expect(profile().facts.map((f) => [f.id, f.tab])).toEqual([["ends", "funding"], ["renewal", "funding"], ["papers", "research"], ["studies", "funding"], ["notices", "opportunities"]]);
  });

  it("names the months their own grants end: at most two, then “and later”, with how many and when shared programs end", () => {
    const two = fact(profile({ grants: [award("R01XX900001", "2027-03-31"), award("R01XX900002", "2027-05-31"), award("P30XX900003", "2031-05-31"), award("UM1XX900004", "2033-06-30")] }), "ends");
    expect(two).toMatchObject({ label: "Maya’s own grants end", value: "Mar and May", big: true, gold: true, sub: "Two R01s. Programs Maya helps run last to 2031 and 2033." });
    const later = fact(profile({ grants: [award("R01XX900001", "2027-03-31"), award("R21XX900002", "2027-05-31"), award("R01XX900003", "2029-08-31")] }), "ends");
    expect(later).toMatchObject({ value: "Mar, May and later", sub: "Three grants." });
    // A month more than a year off carries its year, and is not gold.
    expect(fact(profile({ grants: [award("R01XX900001", "2029-03-31")] }), "ends")).toMatchObject({ value: "Mar 2029", gold: false, sub: "One R01." });
    // Two grants ending in one month are one month.
    expect(fact(profile({ grants: [award("R01XX900001", "2027-03-01"), award("R01XX900002", "2027-03-31")] }), "ends").value).toBe("Mar");
    expect(fact(profile({ grants: [award("R01XX900001", "2027-03-31"), award("P30XX900002", "2031-05-31")] }), "ends").sub).toBe("One R01. A program Maya helps run lasts to 2031.");
  });

  it("says “none” and “not loaded” differently", () => {
    expect(fact(profile({ grants: null }), "ends")).toMatchObject({ value: "Not loaded yet", big: false, sub: "NIH awards are not loaded yet. That is not the same as having none." });
    expect(fact(profile({ grants: [] }), "ends")).toMatchObject({ value: "None running", big: false, sub: "None on record." });
    expect(fact(profile({ grants: [award("R01XX900001", "2026-06-30")] }), "ends")).toMatchObject({ value: "None running", sub: "The last one ended in June 2026." });
    expect(fact(profile({ key: "omar" }), "ends")).toMatchObject({ value: "None running", sub: "None on record. Programs Omar helps run last to 2029 and 2031." });
    expect(fact(profile({ noRecord: "not_in_atlas" }), "ends")).toMatchObject({ value: "Not in Atlas yet", big: false });
    expect(fact(profile({ noRecord: "unavailable" }), "ends").value).toBe("Could not be read");
    expect(fact(profile({ trials: null }), "studies")).toMatchObject({ value: "Not loaded yet", big: false });
    expect(fact(profile({ trials: [] }), "studies")).toMatchObject({ value: "None on record", big: false });
  });

  it("gives the next renewal date only when an R01 or U01 of their own ends within 18 months, and the next new R01 date otherwise", () => {
    const days = (date: string) => `${calendarDaysBetween(TODAY, date)} days away, ${workingDaysBetween(TODAY, date, "ucsf")} of them working.`;
    const renewal = fact(profile({ grants: [award("U01XX900001", "2027-08-31")] }), "renewal");
    expect(renewal).toMatchObject({ label: "Next renewal date", value: "Mar 5", big: true, sub: days(nextRenewalDate(TODAY)) });
    for (const grants of [[award("R01XX900001", "2029-08-31")], [award("K23XX900001", "2027-08-31")], [award("P30XX900001", "2027-08-31")], [], null]) {
      expect(fact(profile({ grants }), "renewal")).toMatchObject({ label: "Next new R01 date", value: "Feb 5", sub: days(nextR01Date(TODAY)) });
    }
    // An R01 ending soon is something to renew even when another grant runs on.
    expect(fact(profile({ grants: [award("R01XX900001", "2027-08-31"), award("R01XX900002", "2030-08-31")] }), "renewal").label).toBe("Next renewal date");
    expect(fact(profile({ noRecord: "not_in_atlas" }), "renewal").label).toBe("Next new R01 date");
  });

  it("counts papers and how many they led", () => {
    const maya = fact(profile(), "papers");
    expect(maya).toMatchObject({ value: "86", big: true, sub: "Maya led 40, as first, senior or only author." });
    expect(fact(profile({ record: { papers: [] } }), "papers")).toMatchObject({ value: "None on record", big: false, sub: null });
    expect(fact(profile({ noRecord: "not_in_atlas" }), "papers").value).toBe("Not in Atlas yet");
  });

  it("counts the studies the registry lists them as leading, then how many are still running", () => {
    expect([trial("PRINCIPAL_INVESTIGATOR", null), trial("Principal investigator", null), trial("STUDY_CHAIR", null), trial("Study Director", null), trial("Sub-investigator", null), trial("SUB_INVESTIGATOR", null), trial(null, null)].map(leadsTrial)).toEqual([true, true, true, true, false, false, false]);
    const led = fact(profile({ trials: [trial("PRINCIPAL_INVESTIGATOR", "ACTIVE_NOT_RECRUITING", 1), trial("STUDY_CHAIR", "COMPLETED", 2), trial("Sub-investigator", "RECRUITING", 3)] }), "studies");
    expect(led).toMatchObject({ value: "2 led", big: true, sub: "Listed as the lead investigator. One still running." });
    const none = fact(profile({ trials: [trial("Sub-investigator", "COMPLETED", 1), trial(null, "COMPLETED", 2)] }), "studies");
    expect(none).toMatchObject({ value: "2", sub: "Not listed as the lead investigator. None still running." });
  });

  it("counts the notices worth a look, and how many were read", () => {
    const rows = [row({ opportunityId: "a" }), row({ opportunityId: "b" })];
    expect(fact(profile({ rows, facts: { read: 1511 } }), "notices")).toMatchObject({ label: "Notices worth a look", value: "2", big: true, sub: "Of 1,511 read against Maya’s record." });
    expect(fact(profile({ rows }), "notices").sub).toBeNull();
    expect(fact(profile({ rows: [], facts: { read: 7 } }), "notices")).toMatchObject({ value: "None right now", big: false, sub: "Of 7 read against Maya’s record." });
    expect(fact(profile({ page: { matching: "not_set_up" } }), "notices")).toMatchObject({ value: "Not counted", sub: "Matching is not set up for this team." });
    expect(fact(profile({ page: { matching: "unavailable" } }), "notices")).toMatchObject({ value: "Not counted", sub: "The assessments could not be read just now." });
  });
});

describe("the header", () => {
  it("shows the first two sentences of the stored brief, and says whose words they are", () => {
    const p = profile({ record: { profile: { degrees: "PhD", title: "Professor", department: "Immunology", brief: "Studies one thing. Leads another. Wrote a third thing down. And a fourth.", briefSource: "profile", profileUrl: "https://example.org/profile" } } });
    expect(p.header.brief).toEqual({ text: "Studies one thing. Leads another.", from: "From their UCSF profile" });
    expect(p.header).toMatchObject({ degrees: "PhD", roleLine: "Professor · Immunology", profileUrl: "https://example.org/profile", communities: ["ImmunoX", "Diabetes Center"] });
    expect(firstSentences("Works in the U.S. and abroad. Second sentence. Third.", 2)).toBe("Works in the U.S. and abroad. Second sentence.");
    expect(firstSentences("One sentence only", 2)).toBe("One sentence only");
  });

  it("leaves the space out when no brief is stored, and writes nothing in its place", () => {
    const record = { profile: { degrees: null, title: null, department: null, brief: null, briefSource: null, profileUrl: null } };
    const p = profile({ record });
    expect(p.header.brief).toBeNull();
    expect(p.header.roleLine).toBe("Associate Professor of Immunology");
  });

  it("opens the composer for the notice they answered about, else the first suggestion that can be written about", () => {
    const rows = [row({ opportunityId: "first", canWrite: false }), row({ opportunityId: "second", title: "The second" }), row({ opportunityId: "third" })];
    expect(profile({ rows }).header.write).toEqual({ opportunityId: "second", label: "Write to Maya", about: "The second" });
    expect(profile({ rows: [...rows, row({ opportunityId: "answered", title: "Answered", state: "interested" })] }).header.write).toMatchObject({ opportunityId: "answered" });
    expect(profile({ rows: [] }).header.write).toBeNull();
    expect(profile({ rows: [row({ canWrite: false })] }).header.write).toBeNull();
    expect(profile({ rows, page: { doNotContact: true } }).header).toMatchObject({ write: null, doNotContact: true });
    expect(profile().header.raise).toBe("See what to raise with Maya");
  });

  it("gives someone who is not in Atlas their name, their opportunities and the reason there is no research record", () => {
    const theo = profile({ key: "theo", noRecord: "not_in_atlas", rows: pageOf("theo").open.rows });
    expect(theo.noRecord).toBe(NO_RECORD.not_in_atlas("Theo Shah"));
    expect(theo.header).toMatchObject({ degrees: "PhD", roleLine: "Assistant Professor of Cell Biology", brief: null, profileUrl: null });
    // Theo answered with a question, so the reading is about that, and says nothing of funding.
    expect(theo.reading).toMatchObject({ rule: 1, why: `Theo answered about “${notice("spatial").title}” on December 20.` });
    expect(theo.reading.brings).toBeNull();
    expect(theo.facts.find((f) => f.id === "notices")!.big).toBe(true);
  });
});

describe("one set of facts about funding", () => {
  it("calls grants “ending” exactly where the funding runway recommends outreach for a running grant", () => {
    for (const end of ["2027-01-05", "2028-06-20", "2028-06-21", "2028-07-20", "2028-07-21", "2029-01-01"]) {
      const grants = [award("R01XX900001", end)];
      const runway = fundingRunway(grants, TODAY);
      const mine = ownFunding(grants, TODAY);
      expect([end, mine.ending]).toEqual([end, runway.outreach]);
      expect(wholeMonths(TODAY, end)).toBe(runway.months);
    }
    expect(wholeMonths(TODAY, "2028-06-21")).toBe(RENEWAL_WINDOW_MONTHS);
  });

  it("agrees with the runway about which awards are a person's own and which are still running", () => {
    const grants = [award("R01XX900001", "2027-03-31"), award("P30XX900002", "2031-05-31"), award("UG3XX900003 / UH3XX900003", "2028-01-31"), award("R01XX900004", "2029-01-31", { status: "ended" }), award("T32XX900005", "2026-06-30"), award(null, "2027-09-30")];
    const mine = ownFunding(grants, TODAY);
    expect(mine.running.map((g) => g.end)).toEqual(["2027-03-31", "2027-09-30", "2028-01-31"]);
    expect(mine.running.map((g) => g.types)).toEqual([["R01"], [], ["UG3", "UH3"]]);
    expect(mine.shared.map((g) => g.end)).toEqual(["2031-05-31"]);
    expect(fundingRunway(grants, TODAY).ends).toBe("Ends Jan 2028");
    expect(mine.renewable.map((g) => g.end)).toEqual(["2027-03-31"]);
  });

  it("reads the award types an award's numbers name", () => {
    expect([awardTypesOf("R01XX900001"), awardTypesOf("UG3XX900003 / UH3XX900003"), awardTypesOf("75N95023C00012"), awardTypesOf(null)]).toEqual([["R01"], ["UG3", "UH3"], [], []]);
  });
});

describe("for everyone, from stored records", () => {
  it("never uses a gendered pronoun, and never shows a score", () => {
    for (const p of FIXTURE_PEOPLE) {
      const record = fixtureResearch(p.id);
      const page = pageOf(p.key);
      const view = buildProfile({ page, research: record ? researchOf(p.key) : null, missing: record ? undefined : "not_in_atlas", today: TODAY, calendar: "ucsf", readings: new Map(page.open.rows.map((r) => [r.opportunityId, READING])), read: 40 });
      // The stored brief and stored notice titles are shown as they are. Everything else is this file's own wording.
      const words = JSON.stringify({ ...view, header: { ...view.header, brief: null } });
      expect(words).not.toMatch(/\b(she|her|hers|herself|he|him|his|himself)\b/i);
      expect(words).not.toMatch(/\d\s?%|\bscore\b|probabilit/i);
    }
  });

  it("reads well for someone with no papers, no awards, no brief and no matches", () => {
    const empty = profile({ rows: [], grants: [], trials: [], record: { papers: [], profile: { degrees: null, title: null, department: null, brief: null, briefSource: null, profileUrl: null } }, facts: { read: 0 } });
    expect(empty.reading).toEqual({ rule: 4, headline: "No grant of their own is running", why: "No NIH grant of Maya’s own is on record.", bringsLabel: "What Maya brings", brings: null, ask: null });
    expect(empty.header).toMatchObject({ brief: null, write: null });
    expect(empty.facts.map((f) => f.value)).toEqual(["None running", "Feb 5", "None on record", "None on record", "None right now"]);
  });

  it("tells the story of each invented person", () => {
    const told = (key: string) => {
      const page = pageOf(key);
      return buildProfile({ page, research: fixtureResearch(who(key).id) ? researchOf(key) : null, today: TODAY, calendar: "ucsf", readings: new Map(), read: null }).reading;
    };
    // An R01 of their own that ends within a year, beside a center they lead a part of.
    expect(told("maya")).toMatchObject({ rule: 2, why: "The grant that pays for Maya’s own research ends within 9 months, on August 31, 2027." });
    expect(told("sana")).toMatchObject({ rule: 1, why: `Sana answered about “${notice("early").title}” on December 19.` });
    expect(told("omar").rule).toBe(4);
    expect(told("theo").rule).toBe(1);
  });
});
