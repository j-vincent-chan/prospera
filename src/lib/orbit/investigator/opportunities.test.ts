/**
 * The Opportunities list: the same matches as Today, the same results as the
 * older Search, narrowed and ordered over everything that matched. Everyone
 * and everything here is invented.
 */
import { describe, expect, it } from "vitest";
import { fixtureCatalog } from "@/lib/orbit/fixtures/catalog";
import { fixtureGeneral, fixtureInvestigatorFacts, fixtureListSearch, fixtureNoticeDetail } from "@/lib/orbit/fixtures/investigator";
import { GENERAL_WHY } from "@/lib/orbit/investigator/general";
import { buildMeOpportunities, PEEK_SHOWN, searchMyOpportunities, type OppRow } from "@/lib/orbit/investigator/opportunities";
import { buildMeOpportunity } from "@/lib/orbit/investigator/opportunity";
import { narrowAndOrder, type OppFacts, type Order, type Quick } from "@/lib/orbit/investigator/opp-order";
import { runOpenSearch, SEARCH_SHOWN, searchOpen } from "@/lib/orbit/investigator/search";
import { listedOpen } from "@/lib/orbit/opportunities/catalog";
import { buildMeToday } from "@/lib/orbit/investigator/today";
import { buildCatalogIndex } from "@/lib/orbit/opportunities/catalog";

const facts = fixtureInvestigatorFacts();
const notices = fixtureCatalog().notices;
const index = buildCatalogIndex(notices);
const limited = new Set(Array.from(fixtureCatalog().limited.keys()));
const search = (query: string, how: { quick?: Quick[]; order?: Order } = {}) => searchMyOpportunities(query, { index, limited, facts, calendar: "ucsf", quick: how.quick ?? [], order: how.order ?? "first" });
const older = (query: string) => searchOpen(query, { index, limited, today: facts.today, cards: facts.cards, office: facts.office });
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

describe("NIH's general announcements", () => {
  const general = fixtureGeneral(facts.today);
  const page = buildMeOpportunities(facts, "ucsf", [], general);

  it("are a list of their own, the next date first, and none of them is called a match", () => {
    expect(buildMeOpportunities(facts, "ucsf").general).toBeNull();
    expect(page.general!.map((r) => r.id)).toEqual(general.map((g) => g.notice.id));
    expect(page.general!.length).toBeGreaterThan(3);
    for (const r of page.general!) expect(r).toMatchObject({ general: true, why: GENERAL_WHY, tone: "none", card: null, canAsk: true, cited: 0, saved: false });
    expect(page.general![0]).toMatchObject({ title: "NIH Research Project Grant (Parent R01 Clinical Trial Not Allowed)", date: "Due Feb 5" });
    // The person's own matches are as they were.
    expect(page.rows).toEqual(buildMeOpportunities(facts, "ucsf").rows);
  });

  it("show no tier, score or reason, as everywhere on the investigator's side", () => {
    for (const r of page.general!) expect(Object.keys(r).filter((k) => /tier|score|grade|gap|reason/i.test(k))).toEqual([]);
  });

  it("carry no bookmark where bookmarks are not kept, and the bookmark where one is", () => {
    expect(buildMeOpportunities(facts, "ucsf", null, general).general!.every((r) => !("saved" in r))).toBe(true);
    const kept = buildMeOpportunities(facts, "ucsf", [general[1]], general);
    expect(kept.general!.map((r) => r.saved)).toEqual(general.map((_, i) => i === 1));
    // Under Bookmarked it is called what it is, too.
    expect(kept.saved![0]).toMatchObject({ general: true, why: GENERAL_WHY, saved: true });
  });

  it("one the office sent them keeps its own card", () => {
    const sent = facts.cards.find((c) => c.invitation)!;
    const row = buildMeOpportunities(facts, "ucsf", [], [{ notice: sent.notice, noticeUrl: null, limited: false }]).general![0];
    expect(row.card).not.toBeNull();
    expect(row.general).toBeUndefined();
  });

  it("found by searching, one is called general and not “not matched”", () => {
    const withParent = buildCatalogIndex([...notices, general[0].notice]);
    const found = searchMyOpportunities("Parent R01", { index: withParent, limited, facts, calendar: "ucsf", quick: [], order: "first" }).rows.find((r) => r.id === general[0].notice.id)!;
    expect(found).toMatchObject({ general: true, why: GENERAL_WHY, canAsk: true });
    // Any other result nothing connects them with reads as before.
    const other = search("rural").rows.find((r) => !r.card && r.canAsk)!;
    expect(other.general).toBeUndefined();
    expect(other.why).toBe("Not matched to your record.");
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
    const was = searchOpen("quokka", { ...input, today: facts.today, cards: facts.cards, office: facts.office });
    const now = searchMyOpportunities("quokka", { ...input, facts, calendar: "ucsf", quick: [], order: "first" });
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

describe("a search as its words are typed", () => {
  const peek = (query: string, quick: Quick[] = []) => searchMyOpportunities(query, { index, limited, facts, calendar: "ucsf", quick, order: "first", peek: true });

  it("is the same search: the same count and words, with only the first few rows", () => {
    for (const q of QUERIES) {
      const [a, b] = [peek(q), search(q)];
      expect([a.query, a.headline, a.notes, a.filters, a.keep, a.rows.length + a.more], q).toEqual([b.query, b.headline, b.notes, b.filters, b.keep, b.rows.length + b.more]);
      expect(a.rows, q).toEqual(b.rows.slice(0, PEEK_SHOWN));
    }
    // Asked for in full, a search says nothing of changes.
    expect(search("R01 due before March").changes).toBeUndefined();
  });

  it("says what one press would change, and each number is what that search finds", () => {
    const r = peek("R01 due before March");
    const total = r.rows.length + r.more;
    expect(r.changes!.map((c) => [c.word, c.query, c.quick ?? null])).toEqual([
      ["Any date", "R01", null],
      ["Any kind of award", "due before March", null],
      ["Time enough to write", "R01 due before March", "time"],
      ["No trial needed", "R01 due before March", "no_trial"],
    ]);
    for (const c of r.changes!) {
      const then = search(c.query, { quick: c.quick ? [c.quick] : [] });
      expect(c.count, c.word).toBe(then.rows.length + then.more);
      expect(c.count, c.word).not.toBe(total);
      expect(c.count, c.word).toBeGreaterThan(0);
    }
    // Taking a part away finds more, and a filter of the list's finds fewer.
    expect(r.changes!.filter((c) => !c.quick).every((c) => c.count > total)).toBe(true);
    expect(r.changes!.filter((c) => c.quick).every((c) => c.count < total)).toBe(true);
  });

  it("counts with the list's filters that are already on, and does not offer those again", () => {
    const r = peek("R01 due before March", ["time"]);
    expect(r.rows.length + r.more).toBe(peek("R01 due before March").changes!.find((c) => c.quick === "time")!.count);
    expect(r.changes!.some((c) => c.quick === "time")).toBe(false);
    for (const c of r.changes!) {
      const then = search(c.query, { quick: c.quick ? ["time", c.quick] : ["time"] });
      expect(c.count, c.word).toBe(then.rows.length + then.more);
    }
  });

  it("a search that finds nothing says which part to take away, where that finds something", () => {
    const r = peek("foundations early career");
    expect([r.rows.length + r.more, r.headline]).toEqual([0, "Nothing open or forecast matches that."]);
    expect(r.changes!.map((c) => [c.word, c.query])).toEqual([["Without “Early-career”", "foundations"], ["Any sponsor", "early career"]]);
    expect(r.changes!.every((c) => c.count > 0)).toBe(true);
    // Two of one kind: taking one away is named for what it is, and is left out where nothing would be found.
    expect(peek("R01 R21 diabetes").changes!.filter((c) => !c.quick)).toEqual([]);
    // Nothing is offered that would leave no words at all: that is looking through everything.
    expect(peek("NIH").changes!.every((c) => c.quick)).toBe(true);
  });
});

describe("what narrows a search that was run", () => {
  const run = (query: string, how: { quick?: Quick[]; browse?: boolean; narrow?: boolean; peek?: boolean } = {}) => fixtureListSearch(query, { quick: how.quick ?? [], order: "first", calendar: "ucsf", browse: how.browse, peek: how.peek, narrow: how.narrow ?? true });
  const totalOf = (r: { rows: unknown[]; more: number }) => r.rows.length + r.more;
  const group = (r: ReturnType<typeof run>, name: string) => r.narrow!.find((g) => g.name === name)!;
  const option = (r: ReturnType<typeof run>, name: string, word: string) => group(r, name).options.find((o) => o.word === word)!;

  it("is asked for, and is not worked out for a count or as the words are typed", () => {
    expect(run("cancer").narrow!.map((g) => g.name)).toEqual(["Due", "Sponsor", "Kind of award", "Your time and terms"]);
    expect(run("cancer", { narrow: false }).narrow).toBeUndefined();
    expect(run("cancer", { peek: true }).narrow).toBeUndefined();
  });

  it("a box that is not ticked finds the number beside it", () => {
    for (const [query, browse] of [["cancer", false], ["R01 due before March", false], ["", true]] as const) {
      const r = run(query, { browse });
      for (const g of r.narrow!)
        for (const o of g.options.filter((x) => !x.on)) {
          // Where its group already has a box ticked and the boxes add up, the number is of this one alone, not of the two together.
          if (!g.single && g.options.some((x) => x.on)) continue;
          const after = o.quick ? run(r.query, { quick: [o.quick], browse }) : run(o.next!, { browse: true });
          expect([query, g.name, o.word, totalOf(after)]).toEqual([query, g.name, o.word, o.count]);
        }
    }
  });

  it("ticks what the words already say, and unticking takes those words out", () => {
    const r = run("NIH R01 R21 due in February");
    expect(option(r, "Due", "In February")).toMatchObject({ on: true, next: "NIH R01 R21" });
    expect(option(r, "Sponsor", "NIH")).toMatchObject({ on: true, next: "R01 R21 due in February" });
    expect(option(r, "Kind of award", "R01")).toMatchObject({ on: true, next: "NIH R21 due in February" });
    expect(option(r, "Kind of award", "R21")).toMatchObject({ on: true, next: "NIH R01 due in February" });
    // The numbers in a group say how the results divide: they hold still as its boxes are ticked.
    expect(option(r, "Kind of award", "R01").count + option(r, "Kind of award", "R21").count).toBe(totalOf(r));
    expect(option(r, "Due", "In February").count).toBe(totalOf(r));
  });

  it("when it is due is one choice at a time, and takes the place of a date typed by hand", () => {
    const r = run("R01 due before March");
    expect(group(r, "Due").single).toBe(true);
    // "Due before March" is not one of the months, so no box is ticked.
    expect(group(r, "Due").options.every((o) => !o.on)).toBe(true);
    expect(option(r, "Due", "In January").next).toBe("R01 due in January");
    const then = run("R01 due in January");
    expect(option(then, "Due", "In February").next).toBe("R01 due in February");
    expect(option(then, "Due", "In January")).toMatchObject({ on: true, next: "R01" });
  });

  it("the list's own filters are boxes of their own, and the last word unticked leaves everything open", () => {
    const r = run("R01", { quick: ["time"] });
    expect(option(r, "Your time and terms", "Time enough to write")).toMatchObject({ on: true, quick: "time", count: totalOf(r) });
    expect(option(r, "Kind of award", "R01").next).toBe("");
    // Every count in the column is made with the list's filter on.
    const open = run("R01");
    expect(option(r, "Due", "Later").count).toBeLessThanOrEqual(option(open, "Due", "Later").count);
  });

  it("offers no choice the search would not read as that choice, and none that would find nothing", () => {
    for (const query of ["cancer", "islet", "R01 due before March"]) {
      const r = run(query);
      for (const g of r.narrow!) for (const o of g.options) if (!o.on && !o.quick) expect([query, o.word, o.count > 0]).toEqual([query, o.word, true]);
      for (const g of r.narrow!.filter((x) => x.name !== "Your time and terms")) expect(g.options.length).toBeGreaterThan(1);
    }
  });
});

describe("a search that finds nothing", () => {
  const run = (query: string, how: { quick?: Quick[]; browse?: boolean; narrow?: boolean; peek?: boolean } = {}) => fixtureListSearch(query, { quick: how.quick ?? [], order: "first", calendar: "ucsf", browse: how.browse, peek: how.peek, narrow: how.narrow ?? true });
  const totalOf = (r: { rows: unknown[]; more: number }) => r.rows.length + r.more;

  it("is read as parts, and says how many it has", () => {
    const r = run("R01 islet due in January");
    expect(totalOf(r)).toBe(0);
    expect(r.headline).toBe("No open or forecast notice has all three parts.");
    expect(r.none!.parts).toBe(3);
    // Nothing to narrow.
    expect(r.narrow).toBeUndefined();
    expect(run("NSF R01").headline).toBe("No open or forecast notice has both parts.");
    // The list's filters that are on are parts too.
    expect(run("cancer R01 due in February", { quick: ["no_trial", "amount"] }).none!.parts).toBe(5);
  });

  it("is worked out only for a search that is run and shown, and only where nothing was found", () => {
    expect(run("R01 islet due in January", { narrow: false }).none).toBeUndefined();
    expect(run("R01 islet due in January", { peek: true }).none).toBeUndefined();
    expect(run("islet").none).toBeUndefined();
  });

  it("every part taken away finds the number beside it", () => {
    for (const [query, quick] of [["R01 islet due in January", []], ["islet foundations R01", []], ["islet", ["no_trial"]], ["cancer R01 due in February", ["no_trial", "amount"]], ["NSF R01", []], ["islet, imaging NSF", []]] as Array<[string, Quick[]]>) {
      const r = run(query, { quick });
      expect([query, r.none!.drops.length]).toEqual([query, r.none!.parts]);
      for (const d of r.none!.drops) {
        const after = run(d.next, { quick: d.quick ?? quick, browse: true });
        expect([query, d.word, totalOf(after)]).toEqual([query, d.word, d.count]);
        // One of the list's filters taken away leaves the words as they were.
        if (d.quick) expect(d.next).toBe(r.query);
      }
    }
  });

  it("names what is taken away as the field's own panel does", () => {
    const r = run("R01 islet due in January");
    expect(r.none!.drops.map((d) => [d.word, d.next])).toEqual([
      ["Any date", "R01 islet"],
      ["Any kind of award", "islet due in January"],
      ["Without “islet”", "R01 due in January"],
    ]);
    expect(run("islet", { quick: ["no_trial"] }).none!.drops.map((d) => [d.word, d.next, d.quick])).toEqual([
      ["Without “islet”", "", undefined],
      ["Without “No trial needed”", "islet", []],
    ]);
  });

  it("shows the closest few, each with every part but the one it names", () => {
    const r = run("R01 islet due in January");
    expect(r.none!.near.map((n) => n.miss)).toEqual(["Misses “R01”", "Does not say “islet”", "Does not say “islet”"]);
    expect(new Set(r.none!.near.map((n) => n.id)).size).toBe(3);
    // The first comes from the part whose leaving finds fewest: it is the nearest thing to what was asked.
    expect(r.none!.near[0]!.title.toLowerCase()).toContain("islet");
    const without = run("islet due in January");
    expect(without.rows.map((x) => x.id)).toContain(r.none!.near[0]!.id);
    // Nothing is listed as close where no single part taken away finds anything.
    const stuck = run("R01 zzzq due in March", { quick: ["no_trial"] });
    expect(stuck.none!.drops.every((d) => d.count === 0)).toBe(true);
    expect(stuck.none!.near).toEqual([]);
  });

  it("says which part nothing open has at all", () => {
    expect(run("R01 zzzq due in January").none!.gone).toEqual(["“zzzq”"]);
    expect(run("R01 islet due in January").none!.gone).toEqual([]);
  });

  it("one part alone has nothing to take away", () => {
    const r = run("zzzq");
    expect(r.headline).toBe("Nothing open or forecast matches that.");
    expect(r.none).toEqual({ parts: 1, drops: [], gone: ["“zzzq”"], near: [] });
  });

  it("does not say a word was corrected to itself", () => {
    // “imaging” is used by a forecast alone, so the open list had to look for its closest word: the same one.
    expect(run("islet imaging").notes.some((n) => n.includes("Searched for"))).toBe(false);
  });
});

describe("looking through everything", () => {
  const all = (how: { quick?: Quick[]; order?: Order } = {}) => searchMyOpportunities("", { index, limited, facts, calendar: "ucsf", quick: how.quick ?? [], order: how.order ?? "first", browse: true });

  it("with no words and nothing asked for is still nothing, as before", () => {
    expect(search("").rows).toEqual([]);
    expect(search("   ").headline).toBe("");
  });

  it("lists everything open or forecast, whether or not anything was matched to the person, and says how much there is", () => {
    const open = notices.filter((n) => listedOpen(n) || n.bucket === "forecasted");
    const r = all();
    expect(r.browse).toBe(true);
    expect(r.rows).toHaveLength(Math.min(SEARCH_SHOWN, open.length));
    expect(r.rows.length + r.more).toBe(open.length);
    expect(r.headline).toMatch(new RegExp(`^${open.length.toLocaleString("en-US")} opportunities open or forecast, `));
    expect(r.keep).toBeNull();
    expect(r.filters).toEqual([]);
    // Someone with nothing on their page gets the same list.
    const nobody = searchMyOpportunities("", { index, limited, facts: { ...facts, cards: [] }, calendar: "ucsf", quick: [], order: "first", browse: true });
    expect(nobody.rows.map((x) => x.id)).toEqual(r.rows.map((x) => x.id));
    expect(nobody.headline).toContain("none matched to your record");
    expect(nobody.rows.every((x) => x.card == null)).toBe(true);
  });

  it("is narrowed and ordered over all of it", () => {
    const big = all({ order: "amount" }).rows.map((r) => r.facts.ceiling);
    expect(big[0]).toBe(Math.max(...notices.filter((n) => listedOpen(n) || n.bucket === "forecasted").map((n) => n.ceiling ?? 0)));
    for (const r of all({ quick: ["amount"] }).rows) expect(r.facts.ceiling).toBeGreaterThanOrEqual(250_000);
  });
});

describe("a search over what arrived, for an alert", () => {
  const input = { index, limited: new Set<string>(), today: facts.today, cards: [], office: "" };
  const found = (q: string) => runOpenSearch(q, input).result;

  it("gives only the notices asked about, of those the search finds", () => {
    const every = found("cell").rows.map((r) => r.id);
    expect(every.length).toBeGreaterThan(1);
    const only = new Set([every[1]!, "00000000-0000-4000-8000-00000000dead"]);
    expect(runOpenSearch("cell", input, undefined, { only, strict: true }).result.rows.map((r) => r.id)).toEqual([every[1]]);
    expect(runOpenSearch("cell", input, undefined, { only: new Set(), strict: true }).result.rows).toEqual([]);
  });

  it("gives nothing where a word had to be corrected or not every word was found", () => {
    // One word that is misspelt, and two that no single notice holds.
    const loose = ["diabtes", "kidney rural zzzz"].filter((q) => { const r = found(q); return r.rows.length > 0 && r.notes.some((n) => /instead|come closest/.test(n)); });
    expect(loose.length).toBeGreaterThan(0);
    for (const q of loose) expect(runOpenSearch(q, input, undefined, { strict: true }).result.rows, q).toEqual([]);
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
