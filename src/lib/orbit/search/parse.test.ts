import { describe, expect, it } from "vitest";
import { fixtureCatalogIndex, fixtureOpportunityFacts, FIXTURE_SEARCH_PEOPLE } from "@/lib/orbit/fixtures/opportunities";
import { buildOpportunities, DEFAULT_REQUEST } from "@/lib/orbit/opportunities/model";
import { SEARCH_CASES, SEARCH_CASES_TODAY } from "@/lib/orbit/search/__fixtures__/search-cases";
import { EMPTY_FACETS, parseSearch, sponsorIsNameable, withoutFilter, type ParseContext, type SearchPerson } from "@/lib/orbit/search/parse";

const index = fixtureCatalogIndex();
const ctx: ParseContext = { today: SEARCH_CASES_TODAY, facets: index.facets, people: FIXTURE_SEARCH_PEOPLE, isCatalogWord: index.hasWord };
const labels = (q: string, c: ParseContext = ctx) => parseSearch(q, c).filters.map((f) => f.label);

describe("the handoff's search cases, with today fixed", () => {
  const facts = fixtureOpportunityFacts({ community: null, includeLeads: false });
  it("holds every case", () => expect(SEARCH_CASES).toHaveLength(22));
  for (const c of SEARCH_CASES) {
    it(`understands "${c.query}"`, () => {
      const parsed = parseSearch(c.query, ctx);
      expect(parsed.filters.map((f) => f.label)).toEqual(c.filters);
      expect(parsed.words).toEqual(c.topicWords);
      const result = buildOpportunities({ ...DEFAULT_REQUEST, q: c.query, view: "all" }, facts);
      expect(result.understood?.corrected ?? []).toEqual(c.corrected);
      expect(result.understood?.partial ?? false).toBe(c.partial);
    });
  }
});

describe("dates", () => {
  it("reads a month as the one that is current or comes next", () => {
    const due = (q: string, today = SEARCH_CASES_TODAY) => parseSearch(q, { ...ctx, today }).filters.find((f) => f.kind === "due");
    expect(due("due in december")).toMatchObject({ label: "Due in December", from: "2026-12-01", before: "2027-01-01" });
    expect(due("due in march")).toMatchObject({ from: "2027-03-01", before: "2027-04-01" });
    expect(due("before march")).toMatchObject({ from: null, before: "2027-03-01" });
    expect(due("by january")).toMatchObject({ label: "Due by the end of January", before: "2027-02-01" });
    expect(due("after february")).toMatchObject({ label: "Due after February", from: "2027-03-01", before: null });
    // Said in March, "before March" is about next March: this one has begun.
    expect(due("before march", "2027-03-10")).toMatchObject({ before: "2028-03-01" });
    expect(due("in march", "2027-03-10")).toMatchObject({ from: "2027-03-01" });
  });
  it("counts days, weeks and months ahead, to the end of the last day", () => {
    const next = parseSearch("next 60 days", ctx).filters[0];
    expect(next).toMatchObject({ kind: "due", label: "Due by Feb 19", from: null, before: "2027-02-20" });
    expect(labels("next 2 weeks")).toEqual(["Due by Jan 4"]);
    expect(labels("due in the next month")).toEqual(["Due by Jan 20"]);
  });
  it("keeps a month's name inside other words as a topic", () => {
    expect(parseSearch("mayo clinic marching", ctx)).toMatchObject({ filters: [], words: ["mayo", "clinic", "marching"] });
  });
});

describe("standing", () => {
  it("reads the ways of asking for notices whose dates need a look", () => {
    for (const q of ["dates need checking", "needs checking", "check dates", "needs verification", "date needs verifying"]) expect(labels(q)).toEqual(["Dates need checking"]);
    expect(parseSearch("NIH dates need checking", ctx).filters.find((f) => f.kind === "standing")).toMatchObject({ standing: "verify", raw: "dates need checking" });
  });
  it("reads the ways of asking for notices nothing can be sent in to now", () => {
    for (const q of ["not actionable", "no date ahead", "not accepting applications"]) expect(labels(q)).toEqual(["Not actionable now"]);
  });
  it("leaves ordinary words as the topic", () => {
    expect(parseSearch("checking account verification", ctx).filters).toEqual([]);
  });
});

describe("amounts", () => {
  it("needs a dollar sign, a unit or four digits", () => {
    expect(labels("over $150k")).toEqual(["At least $150,000"]);
    expect(labels("at least 2 million")).toEqual(["At least $2,000,000"]);
    expect(labels("under 400000")).toEqual(["Up to $400,000"]);
    expect(labels("up to $1.5m a year")).toEqual(["Up to $1,500,000"]);
    expect(parseSearch("adults over 65", ctx)).toMatchObject({ filters: [], words: ["adults", "over", "65"] });
  });
  it("keeps a floor and a ceiling as two filters that both apply", () => {
    const f = parseSearch("over $100k under $300k", ctx).filters;
    expect(f.map((x) => [x.label, x.group])).toEqual([["At least $100,000", "amount-min"], ["Up to $300,000", "amount-max"]]);
  });
});

describe("mechanisms and sponsors", () => {
  it("reads a code only when the catalog has it", () => {
    expect(labels("R01 R21 K99")).toEqual(["R01", "R21", "K99"]);
    expect(parseSearch("IL17 signaling", ctx)).toMatchObject({ filters: [], words: ["il17", "signaling"] });
    expect(labels("R01s")).toEqual(["R01"]);
    expect(parseSearch("R01", { ...ctx, facets: EMPTY_FACETS }).filters).toEqual([]);
  });
  it("puts mechanisms in one group and sponsors in another", () => {
    const f = parseSearch("R01 or R21 from NIH or NSF", ctx).filters;
    expect(f.map((x) => [x.label, x.group])).toEqual([["R01", "mechanism"], ["R21", "mechanism"], ["NIH", "sponsor"], ["NSF", "sponsor"]]);
  });
  it("reads an institute, and the long names of the big sponsors", () => {
    expect(labels("NIAID tuberculosis")).toEqual(["NIAID"]);
    expect(labels("national science foundation robotics")).toEqual(["NSF"]);
    expect(labels("defense burn care")).toEqual(["DoD"]);
  });
  it("does not read a sponsor out of an ordinary word", () => {
    expect(sponsorIsNameable("NIH")).toBe(true);
    expect(sponsorIsNameable("DoD")).toBe(true);
    expect(sponsorIsNameable("Alder Research Foundation")).toBe(true);
    expect(sponsorIsNameable("Education")).toBe(false);
    expect(sponsorIsNameable("State")).toBe(false);
    const facets = { ...index.facets, sponsors: new Set(["Education", "State", "NIH"]) };
    expect(parseSearch("state of education research", { ...ctx, facets })).toMatchObject({ filters: [], words: ["state", "education"] });
  });
  it("reads a foundation by its own name", () => {
    expect(labels("alder research foundation islet")).toEqual(["Alder Research Foundation"]);
  });
});

describe("people", () => {
  const person = (id: string, firstName: string, lastName: string): SearchPerson => ({ id, firstName, lastName, fullName: `${firstName} ${lastName}` });
  const people = [...FIXTURE_SEARCH_PEOPLE, person("p-long", "Rosa", "Long"), person("p-chen2", "Noor", "Chen"), person("p-cruz", "Ana", "de la Cruz")];
  const c: ParseContext = { ...ctx, people };

  it("takes a full name anywhere, and a first name after for", () => {
    expect(labels("maya chen", c)).toEqual(["In range for Maya Chen"]);
    expect(labels("for theo", c)).toEqual(["In range for Theo Shah"]);
    expect(labels("R01 for Theo due before March", c)).toEqual(["Due before March", "R01", "In range for Theo Shah"]);
    expect(labels("suits Sana", c)).toEqual(["In range for Sana Ellis"]);
    expect(labels("for ana de la cruz", c)).toEqual(["In range for Ana de la Cruz"]);
  });
  it("matches a name without its accent", () => {
    expect(labels("for ines duarte", c)).toEqual(["In range for Inés Duarte"]);
    expect(labels("for Inés", c)).toEqual(["In range for Inés Duarte"]);
  });
  it("does not take a bare first name, which is far more often a topic", () => {
    expect(parseSearch("theo", c)).toMatchObject({ filters: [], words: ["theo"] });
  });
  it("takes a name before more words only when no notice uses that word", () => {
    expect(parseSearch("for maya islet repair", c)).toMatchObject({ filters: [{ label: "In range for Maya Chen", raw: "for maya" }], words: ["islet", "repair"] });
    // "long" is a person here, and a word in no invented title; "bell" is a person, and nothing follows.
    expect(labels("for bell", c)).toEqual(["In range for Omar Bell"]);
    const withWord: ParseContext = { ...c, isCatalogWord: (w) => w === "long" };
    expect(parseSearch("for long covid", withWord)).toMatchObject({ filters: [], words: ["long", "covid"] });
    // Without a catalog to ask, a single name counts only as the last thing said.
    expect(parseSearch("for maya islet", { ...c, isCatalogWord: undefined }).filters).toEqual([]);
  });
  it("says it is unsure when several people share a name, and guesses nobody", () => {
    const parsed = parseSearch("R01 for chen", c);
    expect(parsed.filters.map((f) => f.label)).toEqual(["R01"]);
    expect(parsed.unsure).toEqual([{ words: "for chen", people: [people[0], people[7]] }]);
    expect(parsed.words).toEqual([]);
  });
  it("reads no person when there is no directory", () => {
    expect(parseSearch("for theo", { ...ctx, people: [] })).toMatchObject({ filters: [], words: ["theo"] });
  });
});

describe("what is left is the topic", () => {
  it("drops filler words and single letters, and keeps numbers", () => {
    expect(parseSearch("grants for the study of type 1 diabetes in children", ctx).words).toEqual(["type", "1", "diabetes", "children"]);
    expect(parseSearch("T-cell", ctx).words).toEqual(["cell"]);
  });
  it("keeps letters outside English", () => {
    expect(parseSearch("Sjögren’s syndrome", ctx).words).toEqual(["sjögren's", "syndrome"]);
  });
  it("is empty for an empty search", () => {
    expect(parseSearch("   ", ctx)).toEqual({ filters: [], words: [], unsure: [] });
  });
  it("is the same however the words are spaced or cased", () => {
    expect(parseSearch("  r01   DUE before  MARCH ", ctx).filters.map((f) => f.label)).toEqual(["Due before March", "R01"]);
  });
});

describe("removing a filter removes its words", () => {
  it("takes the words out and leaves the rest", () => {
    const q = "R01 or R21 heart due in april";
    const parsed = parseSearch(q, ctx);
    const r21 = parsed.filters.find((f) => f.label === "R21")!;
    const without = withoutFilter(q, r21.raw);
    expect(without).toBe("R01 or heart due in april");
    expect(labels(without)).toEqual(["Due in April", "R01"]);
    const april = parsed.filters.find((f) => f.label === "Due in April")!;
    expect(withoutFilter(q, april.raw)).toBe("R01 or R21 heart");
  });
  it("removes whole words only", () => {
    expect(withoutFilter("r01s r01", "r01")).toBe("r01s");
  });
  it("round-trips every filter in every case", () => {
    for (const c of SEARCH_CASES) {
      for (const f of parseSearch(c.query, ctx).filters) {
        const rest = labels(withoutFilter(c.query, f.raw));
        expect(rest).toEqual(c.filters.filter((l) => l !== f.label));
      }
    }
  });
});
