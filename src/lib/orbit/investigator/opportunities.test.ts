/**
 * The Opportunities list: the same matches as Today, the same results as the
 * older Search, narrowed and ordered over everything that matched. Everyone
 * and everything here is invented.
 */
import { describe, expect, it } from "vitest";
import { fixtureCatalog } from "@/lib/orbit/fixtures/catalog";
import { fixtureInvestigatorFacts, fixtureNoticeDetail } from "@/lib/orbit/fixtures/investigator";
import { buildMeOpportunities, searchMyOpportunities, type OppRow } from "@/lib/orbit/investigator/opportunities";
import { buildMeOpportunity } from "@/lib/orbit/investigator/opportunity";
import { narrowAndOrder, type OppFacts, type Order, type Quick } from "@/lib/orbit/investigator/opp-order";
import { SEARCH_SHOWN, searchOpen } from "@/lib/orbit/investigator/search";
import { buildMeToday } from "@/lib/orbit/investigator/today";
import { buildCatalogIndex } from "@/lib/orbit/opportunities/catalog";

const facts = fixtureInvestigatorFacts();
const notices = fixtureCatalog().notices;
const index = buildCatalogIndex(notices);
const limited = new Set(Array.from(fixtureCatalog().limited.keys()));
const search = (query: string, how: { quick?: Quick[]; order?: Order } = {}) => searchMyOpportunities(query, { index, limited, facts, calendar: "ucsf", home: "Today", quick: how.quick ?? [], order: how.order ?? "first" });
const older = (query: string) => searchOpen(query, { index, limited, today: facts.today, cards: facts.cards, office: facts.office, home: "Today" });
const QUERIES = ["rural", "diabetes", "R01 due before March", "over $300k", "NIH", "cell", "early career", "foundations", "forecast", "kidney", "zzzz", "dates need checking", "not actionable"];

describe("a person's own matches", () => {
  it("are Today's, no more and no fewer, in Today's order", () => {
    const t = buildMeToday(facts, "ucsf").rows;
    expect(buildMeOpportunities(facts, "ucsf").rows.map((r) => r.id)).toEqual([...t.waiting, ...t.found, ...t.answered].map((r) => r.id));
  });

  it("count the same days as the opportunity's own page", () => {
    for (const r of buildMeOpportunities(facts, "ucsf").rows) {
      const time = buildMeOpportunity({ facts, id: r.id, detail: fixtureNoticeDetail(r.id), calendar: "ucsf", routing: null })!.checks.find((c) => c.key === "time")!;
      expect(time.text).toContain(`${r.days} working day`);
      expect(time.text).toContain(`usually takes ${r.usual}`);
      expect(time.status === "settled").toBe(r.facts.spare! >= 0);
    }
  });
});

describe("a letter's date", () => {
  it("is called a letter in the row and in what it would take", () => {
    const r = buildMeOpportunities(facts, "ucsf").rows.find((x) => x.date.startsWith("Letter of intent"))!;
    expect(r.card!.takes.join(" ")).toContain("A letter of intent is due");
    expect(r.card!.takes.join(" ")).not.toContain("Applications are due");
  });
});

describe("a search", () => {
  it("finds the same notices in the same order as the older Search, with the same words above them", () => {
    let found = 0;
    for (const q of QUERIES) {
      const [a, b] = [search(q), older(q)];
      expect(a.rows.map((r) => r.id), q).toEqual(b.rows.map((r) => r.id));
      expect([a.headline, a.more, a.keep, a.rows.map((r) => [r.marks, r.canAsk])], q).toEqual([b.headline, b.more, b.keep, b.rows.map((r) => [r.marks, r.canAsk])]);
      found += a.rows.length;
    }
    expect(found).toBeGreaterThan(20);
  });

  it("still says why a notice cannot be applied to now, in the same sentence", () => {
    const base = notices.find((n) => n.bucket === "open" && n.due && !facts.cards.some((c) => c.opportunityId === n.id))!;
    const some = [
      { ...base, id: "now", title: "Quokka study now" },
      { ...base, id: "check", title: "Quokka study to check", bucket: "closed" as const, source: "open" as const, standing: "verify" as const, reason: "No future application cycle", due: null },
      { ...base, id: "later", title: "Quokka study later", bucket: "forecasted" as const, source: "forecasted" as const, standing: "forecast" as const, due: null, opens: "2027-03-01" },
    ];
    const input = { index: buildCatalogIndex(some), limited: new Set<string>() };
    const was = searchOpen("quokka", { ...input, today: facts.today, cards: facts.cards, office: facts.office, home: "Today" });
    const now = searchMyOpportunities("quokka", { ...input, facts, calendar: "ucsf", home: "Today", quick: [], order: "first" });
    expect(now.rows.map((r) => [r.id, r.canAsk, r.notNow])).toEqual(was.rows.map((r) => [r.id, r.canAsk, r.canAsk ? null : r.relationLine]));
    expect(now.rows.map((r) => r.canAsk)).toEqual([true, false, false]);
    expect(now.rows[1]!.notNow).toContain("No future application cycle");
    expect(now.rows[2]!.notNow).toContain("not open yet");
  });

  it("gives what it understood as filters that can be taken away, and does not say it twice", () => {
    const r = search("R01 due before March");
    expect(r.filters.map((f) => f.label)).toEqual(expect.arrayContaining(["R01", "Due before March"]));
    expect(r.notes.join(" ")).not.toContain("Understood");
  });

  it("is narrowed and ordered over everything that matched, not over the rows shown", () => {
    // More notices than are shown; the largest award is the last of them.
    const base = notices.find((n) => n.bucket === "open" && n.due && !facts.cards.some((c) => c.opportunityId === n.id))!;
    const many = Array.from({ length: SEARCH_SHOWN + 10 }, (_, i) => ({ ...base, id: `n-${i}`, title: `Quokka study ${String(i).padStart(2, "0")}`, ceiling: 100_000 + i * 10_000 }));
    const run = (quick: Quick[], order: Order) => searchMyOpportunities("quokka", { index: buildCatalogIndex(many), limited: new Set(), facts, calendar: "ucsf", quick, order });
    expect(run([], "first").rows.some((r) => r.id === `n-${SEARCH_SHOWN + 9}`)).toBe(false);
    expect(run([], "amount").rows[0]!.id).toBe(`n-${SEARCH_SHOWN + 9}`);
    const big = run(["amount"], "first");
    expect(big.rows.length + big.more).toBe(many.filter((n) => n.ceiling >= 250_000).length);
  });

  it("offers a card only for something on the person's own page", () => {
    const own = new Set(buildMeOpportunities(facts, "ucsf").rows.map((r) => r.id));
    for (const q of QUERIES) for (const r of search(q).rows) expect(Boolean(r.card), r.title).toBe(own.has(r.id));
  });
});

describe("what never reaches the browser", () => {
  it("no fit level, gap or reason it is not a match", () => {
    const text = JSON.stringify([buildMeOpportunities(facts, "ucsf"), ...QUERIES.map((q) => search(q))]);
    expect(text).not.toMatch(/"tier"|"gap"|"score"|[Cc]lose fit|[Ww]orth checking|[Pp]ossible lead|people in range|messageRecipientId|fixture-message/);
  });
});

describe("narrowing and ordering", () => {
  const f = (over: Partial<OppFacts>): OppFacts => ({ on: null, spare: null, ceiling: null, trial: "unknown", limited: false, ...over });
  const ids = (items: Record<string, OppFacts>, quick: Quick[], order: Order = "first") => narrowAndOrder(Object.keys(items), (k) => items[k]!, quick, order);

  it("a fact that is not on file never passes a filter", () => {
    expect(ids({ none: f({}), short: f({ spare: -1 }), exact: f({ spare: 0 }) }, ["time"])).toEqual(["exact"]);
    // With no deadline there is always time, and more of it than any date leaves.
    const open = { none: f({}), some: f({ spare: 9 }), rolling: f({ rolling: true }) };
    expect(ids(open, ["time"])).toEqual(["some", "rolling"]);
    expect(ids(open, [], "spare")).toEqual(["rolling", "some", "none"]);
    expect(ids({ none: f({}), needed: f({ trial: "required" }), may: f({ trial: "allowed" }), not: f({ trial: "not_allowed" }) }, ["no_trial"])).toEqual(["may", "not"]);
    expect(ids({ none: f({}), less: f({ ceiling: 249_999 }), enough: f({ ceiling: 250_000 }) }, ["amount"])).toEqual(["enough"]);
    expect(ids({ yes: f({ limited: true }), no: f({}) }, ["no_limit"])).toEqual(["no"]);
  });

  it("what is not on file sorts last, and ties keep their place", () => {
    const items = { none: f({}), b: f({ on: "2027-02-01", spare: 5, ceiling: 1 }), a: f({ on: "2027-01-01", spare: 5, ceiling: 2 }) };
    expect([ids(items, [], "soon"), ids(items, [], "spare"), ids(items, [], "amount"), ids(items, [])]).toEqual([["a", "b", "none"], ["b", "a", "none"], ["a", "b", "none"], ["none", "b", "a"]]);
  });

  it("the time filter and the row agree", () => {
    const kept = (r: OppRow) => r.days != null && r.usual != null && r.days >= r.usual;
    for (const r of search("diabetes").rows) expect(r.facts.spare != null && r.facts.spare >= 0, r.title).toBe(kept(r));
  });
});
