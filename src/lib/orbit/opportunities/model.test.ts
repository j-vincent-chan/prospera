import { describe, expect, it } from "vitest";
import { fixtureCatalog, FIXTURE_FORECAST } from "@/lib/orbit/fixtures/catalog";
import { FIXTURE_NOTICES, FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { fixtureAssessed, fixtureOpportunityFacts } from "@/lib/orbit/fixtures/opportunities";
import { buildCatalogIndex, type CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { buildOpportunities, countOpenNow, DEFAULT_REQUEST, factsLine, PAGE_STEP, RANGE_NOTE, standsLine, unmatchedShown, withAssessed, type OpportunityFacts, type OppRequest } from "@/lib/orbit/opportunities/model";

const facts = fixtureOpportunityFacts({ community: null, includeLeads: false });
const id = (key: string) => FIXTURE_NOTICES.find((n) => n.key === key)!.id;
const person = (key: string) => FIXTURE_PEOPLE.find((p) => p.key === key)!.id;
const ask = (over: Partial<OppRequest> = {}, f: OpportunityFacts = facts) => buildOpportunities({ ...DEFAULT_REQUEST, ...over }, f);
const titles = (over: Partial<OppRequest> = {}, f: OpportunityFacts = facts) => ask(over, f).rows.map((r) => r.title);

describe("the views", () => {
  it("opens on Matched: the notices with someone in range", () => {
    const r = ask();
    expect(r.request.view).toBe("matched");
    expect(r.counts).toEqual({ matched: 7, unmatched: 1297, all: 1304, forecast: 1, watching: 4 });
    expect(r.rows).toHaveLength(7);
    expect(r.rows.every((row) => row.matched && row.people > 0)).toBe(true);
    // Every notice the search covers: the 1,304 the sponsor lists as open and the one forecast.
    expect(r.catalogSize).toBe(1305);
    expect(r.understood).toBe(null);
    expect(r.status).toBe("");
  });
  it("lists the rest under Unmatched, 25 at a time", () => {
    const r = ask({ view: "unmatched" });
    expect(r.total).toBe(1297);
    expect(r.rows).toHaveLength(PAGE_STEP);
    expect(r.rows.every((row) => !row.matched && row.inRange.length === 0 && row.stands === "")).toBe(true);
    expect(ask({ view: "unmatched", shown: 50 }).rows).toHaveLength(50);
    expect(ask({ view: "unmatched", shown: 5 }).rows).toHaveLength(PAGE_STEP);
    expect(ask({ view: "unmatched", shown: 100_000 }).rows).toHaveLength(500);
  });
  it("puts matched first in All, each group under its own heading", () => {
    const r = ask({ view: "all" });
    expect(r.total).toBe(1304);
    expect(r.rows.slice(0, 7).every((row) => row.matched)).toBe(true);
    expect(r.rows.slice(7).some((row) => row.matched)).toBe(false);
    expect(r.groups).toEqual([{ before: 0, heading: "Matched to people here · 7" }, { before: 7, heading: "Not matched · 1,297" }]);
  });
  it("gives All one heading when a search leaves one group", () => {
    expect(ask({ view: "all", q: "heart failure" }).groups).toEqual([{ before: 0, heading: "Not matched · 13" }]);
    expect(ask({ view: "all", q: "for Theo" }).groups).toEqual([{ before: 0, heading: "Matched to people here · 5" }]);
    expect(ask({ view: "all", q: "zzzzqq" }).groups).toEqual([]);
  });
  it("shows forecasts apart, and says nobody suits one", () => {
    const r = ask({ view: "forecast" });
    expect(r.rows).toEqual([]);
    expect(r.total).toBe(1);
    expect(r.forecasts).toEqual([{ id: FIXTURE_FORECAST.id, title: "Imaging methods for islet immunity", facts: "NIH · NIDDK", when: "Expected to open about Mar 15", watched: true }]);
  });
  it("lists what is watched, forecasts included", () => {
    const r = ask({ view: "watching" });
    expect(r.rows.map((row) => row.title)).toEqual(["Reaching rural families with diabetes care", "Spatial maps of inflamed tissue", "Beta cell stress and resilience"]);
    expect(r.rows.every((row) => row.watched)).toBe(true);
    expect(r.forecasts.map((c) => c.id)).toEqual([FIXTURE_FORECAST.id]);
    expect(r.total).toBe(4);
  });
});

describe("closed and dismissed notices stay out unless asked for", () => {
  const closed: CatalogNotice = { id: "closed-1", title: "Islet biology archive", funder: "NIH", ics: [], number: null, code: "R01", mechanism: null, bucket: "closed", due: null, dueNote: "Closed Sep 3", ceiling: null, loi: null, early: false, trial: "unknown" };
  const withClosed: OpportunityFacts = { ...facts, index: buildCatalogIndex([...fixtureCatalog().notices, closed]), dismissed: new Set([id("rural"), id("early")]) };

  it("leaves them out of every view and count", () => {
    const r = ask({ view: "all" }, withClosed);
    expect(r.counts.all).toBe(1302);
    expect(r.counts.matched).toBe(6);
    expect(r.catalogSize).toBe(1303);
    expect(titles({ q: "islet", view: "all" }, withClosed)).toEqual(["Islet repair after autoimmune injury"]);
    expect(titles({ q: "rural families", view: "all", shown: 100 }, withClosed)).not.toContain("Reaching rural families with diabetes care");
  });
  it("brings them back, labeled, when asked", () => {
    const r = ask({ q: "islet", view: "all", closed: true }, withClosed);
    expect(r.rows.map((row) => [row.title, row.tag])).toEqual([["Islet repair after autoimmune injury", null], ["Islet biology archive", "Closed"]]);
    expect(r.rows[1]).toMatchObject({ date: "Closed Sep 3", why: "Closed", dateWarn: false });
    expect(ask({ q: "rural families", view: "all", closed: true }, withClosed).rows).toMatchObject([{ title: "Reaching rural families with diabetes care", tag: "Dismissed" }]);
    expect(ask({ closed: true }, withClosed).counts.matched).toBe(7);
  });
});

describe("the order", () => {
  it("puts what needs attention first: the fewest working days against the usual run-up", () => {
    expect(titles()).toEqual([
      "Predicting diabetes onset in children",
      "Islet repair after autoimmune injury",
      "Immune tolerance in type 1 diabetes",
      "New investigators in autoimmunity",
      "Tissue-resident T cell memory",
      "Cell therapy for refractory autoimmunity",
      "Spatial maps of inflamed tissue",
    ]);
    expect(ask().rows[0]).toMatchObject({ why: "8 working days short of the usual 30", dateWarn: true });
  });
  it("orders by the date the office works to", () => {
    // The internal deadline of the limited one (Dec 29) comes before the sponsor dates.
    expect(titles({ sort: "date" }).slice(0, 3)).toEqual(["Islet repair after autoimmune injury", "Predicting diabetes onset in children", "New investigators in autoimmunity"]);
  });
  it("orders by best fit, then date", () => {
    const r = ask({ sort: "fit" });
    const best = r.rows.map((row) => row.inRange[0]!.tier);
    expect(best).toEqual(["strong", "strong", "strong", "strong", "moderate", "moderate", "moderate"]);
    expect(r.rows[0]!.title).toBe("New investigators in autoimmunity");
  });
  it("orders by the largest amount, with none on file last", () => {
    expect(titles({ sort: "amount" }).slice(0, 2)).toEqual(["Cell therapy for refractory autoimmunity", "Immune tolerance in type 1 diabetes"]);
    const amounts = ask({ sort: "amount", view: "unmatched", shown: 500 }).rows.map((row) => Number((row.amount ?? "0").replace(/\D/g, "")));
    expect(amounts).toEqual([...amounts].sort((a, b) => b - a));
  });
  it("puts a title that holds every word first, whatever the order", () => {
    const notice = (id: string, title: string, funder: string, ceiling: number): CatalogNotice => ({ id, title, funder, ics: [], number: null, code: null, mechanism: null, bucket: "open", due: "2027-03-01", dueNote: null, ceiling, loi: null, early: false, trial: "unknown" });
    const two = { ...facts, index: buildCatalogIndex([notice("a", "Alpha award", "Islet Fund", 900_000), notice("b", "Islet repair", "Beta Trust", 100_000)]) };
    // The larger one names the word only in its sponsor, so the smaller one, which has it in the title, comes first.
    expect(titles({ q: "islet", view: "all", sort: "amount" }, two)).toEqual(["Islet repair", "Alpha award"]);
    expect(titles({ view: "all", sort: "amount" }, two)).toEqual(["Alpha award", "Islet repair"]);
  });
  it("is the same every time", () => {
    expect(titles({ view: "unmatched", shown: 100 })).toEqual(titles({ view: "unmatched", shown: 100 }));
  });
});

describe("a row", () => {
  const rows = new Map(ask().rows.map((r) => [r.id, r]));
  it("says whose date it is, with days and working days", () => {
    expect(rows.get(id("cohort"))!.date).toBe("Sponsor date Jan 27 · 37 days · 22 working");
    expect(rows.get(id("repair"))!.date).toBe("Internal deadline Dec 29 · 8 days · 4 working");
  });
  it("says the internal deadline is not on file, and never proposes one", () => {
    const limited = ask({ q: "one per institution research centers", view: "all" }).rows[0]!;
    expect(limited.date).toMatch(/^Internal deadline not on file · Sponsor date [A-Z][a-z]{2} \d+$/);
    expect(limited.dateWarn).toBe(true);
    expect(limited.facts).toContain("One per institution");
  });
  it("says a past internal deadline has passed", () => {
    const passed = ask({}, { ...facts, limited: new Map([[id("repair"), "2026-12-01"]]) }).rows.find((r) => r.id === id("repair"))!;
    expect(passed.date).toBe("Internal deadline has passed · Sponsor date Jan 19");
    expect(passed.dateWarn).toBe(true);
  });
  it("shows the fit as counts by tier, never a score", () => {
    expect(rows.get(id("tolerance"))!.inRange).toEqual([{ tier: "strong", count: 2 }, { tier: "moderate", count: 2 }]);
    expect(JSON.stringify(ask({ view: "all", shown: 100 }))).not.toMatch(/"score"|\d+%/);
  });
  it("says where the people in range stand", () => {
    expect(rows.get(id("tolerance"))!.stands).toBe("1 asked");
    expect(rows.get(id("early"))!.stands).toBe("1 interested");
    expect(rows.get(id("spatial"))!.stands).toBe("1 question");
    expect(rows.get(id("memory"))!.stands).toBe("1 shortlisted · 1 snoozed · 1 set aside");
    expect(rows.get(id("repair"))!.stands).toBe("Nobody asked");
    expect(standsLine([])).toBe("");
    expect(standsLine([{ personId: "a", tier: "strong", state: "interested" }, { personId: "b", tier: "moderate", state: "asked" }, { personId: "c", tier: "moderate", state: "asked" }])).toBe("2 asked · 1 interested");
  });
  it("shows the amount as the notice's ceiling, and claims no period", () => {
    expect(rows.get(id("tolerance"))!.amount).toBe("Up to $500,000");
    expect(JSON.stringify(ask({ view: "all", shown: 100 }))).not.toMatch(/a year|per year|yearly/);
  });
  it("leaves out what is not on file", () => {
    const bare: CatalogNotice = { id: "bare", title: "Bare notice", funder: "DOE", ics: [], number: null, code: null, mechanism: null, bucket: "open", due: null, dueNote: "No sponsor date listed", ceiling: null, loi: null, early: false, trial: "unknown" };
    const r = ask({ q: "bare notice", view: "all" }, { ...facts, index: buildCatalogIndex([bare]) });
    expect(r.rows[0]).toMatchObject({ facts: "DOE", amount: null, date: "No sponsor date listed", why: "No date to count from", dateWarn: false });
  });
  it("names the kind of notice in the facts line", () => {
    expect(rows.get(id("repair"))!.facts).toBe("Alder Research Foundation · Discovery award · One per institution · Letter first");
    expect(rows.get(id("early"))!.facts).toBe("NIH · NIAID · R21 · Early-career");
    const n: CatalogNotice = { id: "x", title: "X", funder: "NIH", ics: ["NCI", "NIA", "NEI"], number: null, code: "R01", mechanism: "Research Project Grant", bucket: "open", due: "2027-03-01", dueNote: null, ceiling: null, loi: "2027-02-01", early: false, trial: "unknown" };
    // Three institutes or more are not listed; a letter date that is not the first thing due is named as a date.
    expect(factsLine(n, { limited: false, today: "2026-12-21" })).toBe("NIH · R01 · Letter of intent Feb 1");
    expect(factsLine({ ...n, loi: "2026-11-01" }, { limited: false, today: "2026-12-21" })).toBe("NIH · R01");
  });
  it("names a parent announcement as one, so a row with nobody matched does not read as a poor match", () => {
    const n: CatalogNotice = { id: "p", title: "NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)", funder: "NIH", ics: [], number: "PA-25-301", code: "R01", mechanism: "Research Project Grant", bucket: "open", due: "2027-02-05", dueNote: null, ceiling: null, loi: null, early: false, trial: "not_allowed", scope: "parent" };
    expect(factsLine(n, { limited: false, today: "2026-12-21" })).toBe("NIH · R01 · Parent announcement");
    // The same number series with a subject of its own carries no such word.
    expect(factsLine({ ...n, title: "Bioengineering Research Grants (BRG) (R01 Clinical Trial Optional)", number: "PAR-27-072", scope: "broad_targeted" }, { limited: false, today: "2026-12-21" })).toBe("NIH · R01");
  });
  it("marks the words of the search in the title", () => {
    const r = ask({ q: "T cell memory", view: "all" }).rows[0]!;
    expect(r.marks.map(([a, b]) => r.title.slice(a, b))).toEqual(["cell", "memory"]);
  });
});

describe("nobody in range has two reasons, which are not confused", () => {
  it("says nobody for an assessed notice, and not assessed yet for the rest", () => {
    const r = ask({ view: "unmatched", shown: 60 });
    const ids = unmatchedShown(r);
    expect(ids).toHaveLength(60);
    const assessed = fixtureAssessed(ids);
    const out = withAssessed(r, assessed);
    for (const row of out.rows) expect(row.rangeNote).toBe(assessed.has(row.id) ? RANGE_NOTE.nobody : RANGE_NOTE.unassessed);
    expect(new Set(out.rows.map((row) => row.rangeNote))).toEqual(new Set(["Nobody", "Not assessed yet"]));
  });
  it("leaves matched rows alone and asks only about unmatched ones", () => {
    const r = ask({ view: "all" });
    expect(unmatchedShown(r)).toHaveLength(PAGE_STEP - 7);
    expect(withAssessed(r, new Set()).rows.slice(0, 7).every((row) => row.rangeNote === null)).toBe(true);
  });
  it("says it is not known when the read failed, and that matching is not set up under the legacy engine", () => {
    const r = ask({ view: "unmatched" });
    expect(withAssessed(r, null).rows[0]!.rangeNote).toBe("Not known");
    expect(withAssessed({ ...r, matching: "unavailable" }, new Set(unmatchedShown(r))).rows[0]!.rangeNote).toBe("Not known");
    const legacy = ask({ view: "unmatched" }, { ...facts, matching: "not_set_up", pairs: new Map(), rangeOf: new Map() });
    expect(legacy.counts.matched).toBe(0);
    expect(withAssessed(legacy, new Set()).rows[0]!.rangeNote).toBe("Matching not set up");
  });
});

describe("possible leads follow the person's own switch", () => {
  it("keeps them out of the counts and the rows when the switch is off", () => {
    const row = ask().rows.find((r) => r.id === id("memory"))!;
    expect(row.inRange).toEqual([{ tier: "moderate", count: 3 }]);
  });
  it("shows them when it is on, and still does not queue a notice on a lead alone", () => {
    const on = fixtureOpportunityFacts({ community: null, includeLeads: true });
    const r = ask({}, on);
    expect(r.rows.find((row) => row.id === id("memory"))!.inRange).toEqual([{ tier: "moderate", count: 3 }, { tier: "exploratory", count: 1 }]);
    expect(r.counts.matched).toBe(7);
  });
});

describe("a community narrows who is in range", () => {
  const immunox = fixtureOpportunityFacts({ community: "immunox", includeLeads: false });
  it("counts only its members", () => {
    const r = ask({}, immunox);
    // The cohort notice has one person in range, who is not in this community.
    expect(r.counts.matched).toBe(6);
    expect(r.rows.find((row) => row.id === id("tolerance"))!.inRange).toEqual([{ tier: "strong", count: 1 }, { tier: "moderate", count: 1 }]);
    expect(r.counts.all).toBe(1304);
  });
  it("still finds a person outside it by name, and says so", () => {
    const r = ask({ q: "for Theo", view: "all" }, immunox);
    expect(r.counts.all).toBe(5);
    expect(r.understood!.notes).toContain("Theo Shah is not in ImmunoX, so their matches show under Unmatched here.");
    expect(ask({ q: "for Sana", view: "all" }, immunox).understood!.notes.join(" ")).not.toMatch(/is not in/);
  });
});

describe("what the page says it understood", () => {
  it("lists each filter with the words it came from, and the topic", () => {
    const u = ask({ q: "R01 or R21 heart due in april" }).understood!;
    expect(u.filters).toEqual([{ label: "Due in April", raw: "due in april" }, { label: "R01", raw: "r01" }, { label: "R21", raw: "r21" }]);
    expect(u.words).toEqual(["heart"]);
  });
  it("says that a person filter lists assessed matches only", () => {
    const r = ask({ q: "for Maya" });
    expect(r.understood!.notes).toEqual(["“For Maya Chen” lists assessed matches only. A notice Maya has not been read against is not here."]);
    expect(new Set(r.rows.map((row) => row.id))).toEqual(facts.rangeOf.get(person("maya")));
  });
  it("says what each filter can and cannot know", () => {
    expect(ask({ q: "one per institution" }).understood!.notes[0]).toMatch(/campus program lists/);
    expect(ask({ q: "letter first" }).understood!.notes[0]).toMatch(/does not say whether the letter is required/);
    expect(ask({ q: "over $150k" }).understood!.notes[0]).toMatch(/does not say whether that is for a year/);
    const federalOnly = { ...facts, index: buildCatalogIndex(fixtureCatalog().notices.filter((n) => !n.foundation)) };
    expect(ask({ q: "foundations" }, federalOnly).understood!.notes).toEqual(["No foundation or society notices are in the catalog yet. It holds federal notices."]);
    expect(ask({ q: "foundations" }, federalOnly).counts.all).toBe(0);
    expect(ask({ q: "foundations" }).understood!.notes).toEqual([]);
  });
  it("reports a corrected word and a partial answer", () => {
    expect(ask({ q: "diabetis" }).understood).toMatchObject({ corrected: [{ from: "diabetis", to: "diabetes" }], partial: false });
    expect(ask({ q: "quantum zebra" }).understood).toMatchObject({ corrected: [], partial: true });
  });
  it("offers the names when several people share one", () => {
    const twin = { id: "p-twin", fullName: "Maya Okafor", firstName: "Maya", lastName: "Okafor" };
    const r = ask({ q: "for Maya", view: "all" }, { ...facts, people: [...facts.people, twin] });
    expect(r.understood!.unsure).toEqual([{ words: "for maya", names: ["Maya Chen", "Maya Okafor"] }]);
    expect(r.understood!.filters).toEqual([]);
    expect(r.counts.all).toBe(1304);
  });
});

describe("the count a screen reader hears", () => {
  it("says how many, and how many are matched", () => {
    expect(ask({ q: "R01 due before March" }).status).toBe("30 opportunities, 2 matched to people here.");
    expect(ask({ q: "T cell memory" }).status).toBe("1 opportunity, 1 matched to people here.");
    expect(ask({ q: "heart failure" }).status).toBe("13 opportunities, none matched to people here.");
    expect(ask({ q: "zzzzqq" }).status).toBe("Nothing found.");
  });
  it("says when only a forecast fits", () => {
    const r = ask({ q: "imaging methods" });
    expect(r.status).toBe("Nothing open yet.");
    expect(r.forecastAlso).toBe(1);
    expect(ask({ q: "imaging methods", view: "forecast" }).forecasts).toHaveLength(1);
  });
  it("counts a forecast that fits too, and none when a filter cannot apply to one", () => {
    expect(ask({ q: "islet" }).forecastAlso).toBe(1);
    expect(ask({ q: "islet due before march" }).forecastAlso).toBe(0);
    expect(ask({ q: "islet over $100k" }).forecastAlso).toBe(0);
    expect(ask({ q: "for Theo" }).forecastAlso).toBe(0);
    expect(ask({ q: "NIDDK islet" }).forecastAlso).toBe(1);
  });
});

describe("the invented catalog answers the handoff's searches as its own did", () => {
  // Three counts differ from the handoff, each for a stated reason: the slim
  // catalog holds no announcement text ("islet", "immune tolerance"), and an
  // amount is the notice's ceiling, not a yearly figure ("early-career").
  const counts: Array<[string, number]> = [
    ["islet", 1], ["R01 due before March", 30], ["early-career over $150k", 103], ["for Theo", 5], ["heart failure", 13], ["one per institution", 44],
    ["diabetis", 3], ["maya chen R01", 1], ["kids diabetes", 1], ["R01 or R21 heart due in april", 1], ["NIH foundations", 672], ["quantum zebra", 7],
    ["immune tolerance under $400k", 1], ["cancer next 60 days", 11], ["without a clinical trial", 3], ["alzheimer's", 13], ["may", 107], ["$", 1304],
    ["c++ (", 1304], ["letter of intent due by january", 1], ["T cell memory", 1], ["zzzzqq", 0],
  ];
  for (const [q, n] of counts) it(`"${q}" finds ${n}`, () => expect(ask({ q, view: "all" }).counts.all).toBe(n));
  it("counts what a watched search finds now", () => {
    expect(countOpenNow("T cell memory", facts)).toBe(1);
    expect(countOpenNow("heart failure", facts)).toBe(13);
  });
});

describe("speed: a search over 5,000 notices", () => {
  const base = fixtureCatalog().notices.filter((n) => n.bucket === "open");
  const places = ["in adults", "in rural clinics", "in veterans", "across the lifespan"];
  const big: CatalogNotice[] = Array.from({ length: 5000 }, (_, i) => {
    const n = base[i % base.length]!;
    const round = Math.floor(i / base.length);
    return round === 0 ? n : { ...n, id: `big-${i}`, title: `${n.title} ${places[round % places.length]}` };
  });
  const index = buildCatalogIndex(big);
  const bigFacts: OpportunityFacts = { ...facts, index };
  const median = (run: () => unknown): number => {
    run();
    const times = Array.from({ length: 9 }, () => {
      const t = performance.now();
      run();
      return performance.now() - t;
    });
    return times.sort((a, b) => a - b)[4]!;
  };
  const searches: Array<[string, Partial<OppRequest>]> = [
    ["nothing typed, everything ordered", { view: "all" }],
    ["two topic words", { q: "heart failure", view: "all" }],
    ["filters and a topic", { q: "R01 or R21 cancer due before june over $100k", view: "all" }],
    ["a misspelled word, matched to the closest", { q: "diabetis mechansims", view: "all" }],
    ["words found nowhere", { q: "quantum zebra xylophone", view: "all" }],
    ["a person", { q: "for Theo no clinical trial", view: "all" }],
    ["the largest amount first", { q: "", view: "unmatched", sort: "amount", shown: 500 }],
  ];
  it("holds 5,000 notices", () => expect(index.entries).toHaveLength(5000));
  for (const [name, request] of searches) {
    it(`takes under 50 ms: ${name}`, () => {
      const ms = median(() => buildOpportunities({ ...DEFAULT_REQUEST, ...request }, bigFacts));
      expect(ms).toBeLessThan(50);
    });
  }
  it("takes under 50 ms the first time too, when the catalog's words are not yet listed", () => {
    const cold: OpportunityFacts = { ...facts, index: buildCatalogIndex(big) };
    const t = performance.now();
    const r = buildOpportunities({ ...DEFAULT_REQUEST, q: "diabetis", view: "all" }, cold);
    const ms = performance.now() - t;
    expect(r.understood!.corrected).toEqual([{ from: "diabetis", to: "diabetes" }]);
    expect(ms).toBeLessThan(50);
  });
});

describe("every notice the sponsor lists as open is listed, whatever Prospera makes of its dates", () => {
  const base = { funder: "NSF", ics: [] as string[], number: null, code: null, mechanism: "Grant", due: null, dueNote: null, ceiling: null, loi: null, early: false, trial: "unknown" } as const;
  const verify: CatalogNotice = { ...base, id: "verify-1", title: "Quantum sensing of membrane lipids", bucket: "closed", source: "open", standing: "verify", reason: "Every application date listed has passed" };
  const noDate: CatalogNotice = { ...base, id: "nodate-1", title: "Quantum sensing instrument program", bucket: "closed", source: "open", standing: "not_actionable", reason: "Sponsor reports no upcoming dates and is awaiting a new publication" };
  const archived: CatalogNotice = { ...base, id: "archived-1", title: "Quantum sensing pilot awards", bucket: "closed", source: "archived", standing: "not_actionable", reason: "Archived on Simpler.Grants.gov", dueNote: "Closed Sep 3" };
  const removed: CatalogNotice = { ...base, id: "removed-1", title: "Quantum sensing consortium", bucket: "closed", source: "removed", standing: "not_actionable", reason: "No longer listed on Simpler.Grants.gov" };
  const wide: OpportunityFacts = { ...facts, index: buildCatalogIndex([...fixtureCatalog().notices, verify, noDate, archived, removed]) };
  const found = (over: Partial<OppRequest> = {}) => ask({ q: "quantum sensing", view: "all", ...over }, wide).rows.map((r) => [r.title, r.tag, r.date, r.why]);

  it("counts them in the catalog and in All, and leaves out what the source no longer lists", () => {
    const r = ask({ view: "all" }, wide);
    expect(r.counts.all).toBe(1306);
    expect(r.catalogSize).toBe(1307);
    expect(r.notActionable).toEqual({ verify: 1, noDate: 1 });
  });
  it("finds them by search, each with a tag, and the reason where the usual run-up would be", () => {
    expect(found()).toEqual([
      ["Quantum sensing instrument program", "Not actionable", "No application date ahead", "Sponsor reports no upcoming dates and is awaiting a new publication"],
      ["Quantum sensing of membrane lipids", "Check dates", "Dates need checking", "Every application date listed has passed"],
    ]);
    expect(ask({ q: "quantum sensing", view: "all" }, wide).rows.find((r) => r.id === "verify-1")!.dateWarn).toBe(true);
  });
  it("lists what can be applied to first, in every order", () => {
    // By title alone this one would come last; it has no date either, so only its standing puts it first.
    const plain: CatalogNotice = { ...base, id: "plain-1", title: "Zebrafish quantum sensing", bucket: "open" };
    const small: OpportunityFacts = { ...facts, index: buildCatalogIndex([verify, noDate, plain]) };
    for (const sort of ["attention", "date", "fit", "amount"] as const) expect(ask({ view: "all", sort }, small).rows.map((r) => r.id)[0]).toBe("plain-1");
  });
  it("brings back what the source closed, archived or removed only when asked, and says which", () => {
    expect(found({ closed: true }).map(([title, tag, , why]) => [title, tag, why])).toEqual(expect.arrayContaining([
      ["Quantum sensing pilot awards", "Archived", "Archived on Simpler.Grants.gov"],
      ["Quantum sensing consortium", "Removed", "No longer listed on Simpler.Grants.gov"],
    ]));
    expect(found({ closed: true })).toHaveLength(4);
  });
  it("answers “dates need checking” and “not actionable” as filters", () => {
    expect(ask({ q: "dates need checking", view: "all" }, wide).rows.map((r) => r.id)).toEqual(["verify-1"]);
    expect(ask({ q: "not actionable", view: "all" }, wide).rows.map((r) => r.id)).toEqual(["nodate-1"]);
    expect(ask({ q: "dates need checking", view: "all" }, wide).understood?.filters.map((f) => f.label)).toEqual(["Dates need checking"]);
  });
  it("keeps matched and unmatched about people, not about status", () => {
    const pairs = new Map(wide.pairs);
    pairs.set("verify-1", [{ personId: person("maya"), tier: "strong", state: "new" }]);
    const r = ask({ q: "quantum sensing", view: "matched" }, { ...wide, pairs });
    expect(r.rows.map((row) => [row.id, row.matched, row.tag])).toEqual([["verify-1", true, "Check dates"]]);
    expect(r.counts).toMatchObject({ matched: 1, unmatched: 1, all: 2 });
  });
  it("says why an unmatched one has nobody in range: only an actionable notice is waiting to be assessed", () => {
    const r = withAssessed(ask({ q: "quantum sensing", view: "all" }, { ...wide, matching: "ready" }), new Set());
    expect(r.rows.map((row) => [row.id, row.rangeNote])).toEqual([["nodate-1", RANGE_NOTE.closed], ["verify-1", RANGE_NOTE.verify]]);
    const assessed = withAssessed(ask({ q: "quantum sensing", view: "all" }, { ...wide, matching: "ready" }), new Set(["verify-1"]));
    expect(assessed.rows.find((row) => row.id === "verify-1")!.rangeNote).toBe(RANGE_NOTE.nobody);
  });
});
