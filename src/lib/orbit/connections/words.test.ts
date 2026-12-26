/**
 * The small words the two Connections maps share: counts, lists of names,
 * how a typed name is matched, and what the record says about one pair.
 * The pairs are those of the invented network; a few are made up here for
 * cases that network does not hold.
 */
import { describe, expect, it } from "vitest";
import type { Tie, TieAward } from "@/lib/orbit/connections/model";
import { key, RECENT } from "@/lib/orbit/connections/netcalc";
import { buildPack, hydrate } from "@/lib/orbit/connections/pack";
import {
  accN,
  awardBy,
  awardRole,
  cap,
  fmt,
  foldText,
  includesAll,
  listOf,
  matches,
  nn,
  pairWords,
  papersN,
  PLAIN,
  sharedCount,
  sharedNames,
  spanOf,
  tieFacts,
  tieKind,
  tieLine,
  tieShort,
  tokens,
  toneIx,
  toneOf,
  TONES,
} from "@/lib/orbit/connections/words";
import { fixtureNetInput } from "@/lib/orbit/fixtures/connections";

const net = hydrate(buildPack(fixtureNetInput(), { generation: null, resultsDate: "2026-12-18" }));
const now = net.E.now;
const since = now - RECENT + 1;

const at = (name: string): number => {
  const i = net.people.findIndex((p) => p.name === name);
  if (i < 0) throw new Error(`${name} is not on the invented network`);
  return i;
};

/** What joins two people of the invented network: their connection, else their shared subjects. */
const tie = (a: string, b: string): Tie => {
  const k = key(at(a), at(b));
  const t = net.E.ties.get(k) ?? net.P.ties.get(k);
  if (!t) throw new Error(`nothing joins ${a} and ${b}`);
  return t;
};

/** A pair made up here, for a case the invented network does not hold. */
const made = (over: Partial<Tie>): Tie => ({ a: 0, b: 1, kind: "papers", co: 0, w: 0, level: 1, first: 0, last: 0, recent: 0, led2: 0, led1: 0, small: 0, isNew: false, years: [], awards: [], trials: [], context: [], ...over });
const award = (over: Partial<TieAward> = {}): TieAward => ({ core: "R01DK990009", title: "Invented award", first: 2020, last: 2024, kind: "pi", open: false, ...over });

// Atlas's own check of its wording: nothing ranks people or advises anyone.
const RANKING = /\b(top|best|strongest|rank|score|should (meet|collaborate|work)|introduc)/i;

describe("counts and lists", () => {
  it("writes a count with its thousands, and the right word for one or many", () => {
    expect([0, 7, 999, 1000, 12345, 1234567].map(fmt)).toEqual(["0", "7", "999", "1,000", "12,345", "1,234,567"]);
    expect(nn(1, "pair", "pairs")).toBe("1 pair");
    expect(nn(0, "pair", "pairs")).toBe("0 pairs");
    expect(nn(1200, "pair", "pairs")).toBe("1,200 pairs");
    expect([papersN(1), papersN(2), papersN(0)]).toEqual(["1 paper", "2 papers", "0 papers"]);
    expect([accN(1), accN(14)]).toEqual(["1 accepted paper", "14 accepted papers"]);
    expect(cap("most connected")).toBe("Most connected");
    expect(cap("")).toBe("");
  });

  it("joins names the way a sentence does", () => {
    expect(listOf([])).toBe("");
    expect(listOf(["Chen"])).toBe("Chen");
    expect(listOf(["Chen", "Ellis"])).toBe("Chen and Ellis");
    expect(listOf(["Chen", "Ellis", "Duarte"])).toBe("Chen, Ellis and Duarte");
    expect(listOf(["Chen", "Ellis", "Duarte", "Bell"])).toBe("Chen, Ellis, Duarte and Bell");
  });
});

describe("matching a typed name", () => {
  it("compares names without accents, capitals, apostrophes or punctuation", () => {
    expect(foldText("Inés O’Neil-Duarte")).toBe("ines oneil duarte");
    expect(foldText("  Wei   ZHAO ")).toBe("wei zhao");
    expect(foldText("D'Arcy")).toBe("darcy");
    expect(foldText(null)).toBe("");
    expect(foldText(undefined)).toBe("");
    expect(tokens("  Duarte,  INÉS ")).toEqual(["duarte", "ines"]);
    expect(tokens("   ")).toEqual([]);
  });

  it("finds every word typed, in any order and as part of a word", () => {
    expect(includesAll(["zhao", "wei"], "wei zhao")).toBe(true);
    expect(includesAll(["zhao", "li"], "wei zhao")).toBe(false);
    expect(matches("zhao wei", "Wei Zhao")).toBe(true);
    expect(matches("zha we", "Wei Zhao")).toBe(true);
    expect(matches("ines", "Inés Duarte")).toBe(true);
    expect(matches("INÉS duarte", "Inés Duarte")).toBe(true);
    expect(matches("zhou", "Wei Zhao")).toBe(false);
    // two last names find a pair when the two names are put together
    expect(matches("chen ellis", "Maya Chen Sana Ellis")).toBe(true);
    expect(matches("chen bell", "Maya Chen Sana Ellis")).toBe(false);
  });
});

describe("colours", () => {
  it("has eight group colours that differ, and one plain tone for every group after the eighth", () => {
    expect(TONES).toHaveLength(8);
    expect(new Set(TONES.map((t) => t.join(","))).size).toBe(8);
    for (const tone of [...TONES, PLAIN]) for (const part of tone) expect(Number.isInteger(part) && part >= 0 && part <= 255).toBe(true);
    expect([0, 7, 8, 30, -1].map(toneIx)).toEqual([0, 7, 8, 8, 8]);
    expect(toneOf(3)).toBe(TONES[3]);
    expect(toneOf(8)).toBe(PLAIN);
    expect(toneOf(-1)).toBe(PLAIN);
  });
});

describe("what the record says about one pair", () => {
  it("papers together: the count, the years, what is recent and what both led", () => {
    const t = tie("Maya Chen", "Sana Ellis");
    const facts = tieFacts(now, t);
    expect(facts[0]).toBe(`14 papers together, ${t.first}–${t.last}`);
    expect(t.isNew).toBe(false);
    expect(facts.includes(`${t.recent} since ${since}`)).toBe(t.recent > 0);
    expect(facts.includes(`both lead authors on ${t.led2}`)).toBe(t.led2 > 0);
    expect(tieShort(t)).toBe("14 papers");
    expect(tieKind(t)).toBe("papers");
    expect(spanOf(t)).toBe(`${t.first}–${t.last}`);
  });

  it("a collaboration that began recently is called new, and only when there is more than one paper to show for it", () => {
    const fresh = tie("Mira Chen", "Henrik Marchetti");
    expect(fresh.isNew).toBe(true);
    expect(fresh.co).toBe(3);
    expect(tieFacts(now, fresh).slice(0, 2)).toEqual([`3 papers together, ${spanOf(fresh)}`, "a new collaboration"]);
    // a first paper together says when, and no more: one paper is not yet a collaboration, and "since" would say it twice
    const one = tie("Hana Petrov", "Zara Ashdown");
    expect(one.isNew).toBe(true);
    expect(one.co).toBe(1);
    expect(tieFacts(now, one)[0]).toBe(`1 paper together, ${one.first}`);
    expect(tieFacts(now, one).some((f) => f === "a new collaboration" || f.includes(" since "))).toBe(false);
    // made up: new, and the recent papers are not counted a second time
    expect(tieFacts(2026, made({ co: 2, first: 2025, last: 2026, recent: 2, isNew: true }))).toEqual(["2 papers together, 2025–2026", "a new collaboration"]);
    expect(tieFacts(2026, made({ co: 5, first: 2015, last: 2026, recent: 2 }))).toEqual(["5 papers together, 2015–2026", "2 since 2024"]);
  });

  it("an NIH project or a trial with no joint paper is a connection of its own kind", () => {
    const project = tie("Omar Bell", "Tomas Okoro");
    expect(project.co).toBe(0);
    expect(tieFacts(now, project)).toEqual(["1 NIH project together"]);
    expect(tieShort(project)).toBe("NIH project together");
    expect(tieKind(project)).toBe("award");
    const trial = tie("Sana Ellis", "Inés Duarte");
    expect(trial.co).toBe(0);
    expect(tieFacts(now, trial)).toEqual(["1 clinical trial together"]);
    expect(tieShort(trial)).toBe("trial together");
    // drawn with the same dashed line as a project
    expect(tieKind(trial)).toBe("award");
    // beside papers they are one more fact, after the papers
    expect(tieFacts(now, tie("Maya Chen", "Inés Duarte")).slice(-1)).toEqual(["1 NIH project together"]);
    expect(tieFacts(now, tie("Inés Duarte", "Wei Zhao")).slice(-1)).toEqual(["1 clinical trial together"]);
    expect(tieFacts(2026, made({ co: 4, first: 2010, last: 2019, awards: [award(), award({ core: "R01DK990010" })], trials: [{ nct: "NCT09900009", title: "Invented trial", year: 2021 }] }))).toEqual([
      "4 papers together, 2010–2019",
      "2 NIH projects together",
      "1 clinical trial together",
    ]);
  });

  it("shared subjects are never worded as a connection", () => {
    const t = tie("Inés Duarte", "Noor Vance");
    expect(t.kind).toBe("subjects");
    expect(sharedCount(t)).toBe(4);
    expect(sharedNames(t)).toEqual(["Regulatory T cells", "Clinical trials", "Autoimmunity", "Immune checkpoints"]);
    expect(tieFacts(now, t)).toEqual(["4 shared subjects", "no joint paper"]);
    expect(tieShort(t)).toBe("4 shared subjects");
    expect(tieKind(t)).toBe("subjects");
    expect(tieFacts(now, made({ kind: "subjects", shared: [["Islet biology", 3, 8]] }))).toEqual(["1 shared subject", "no joint paper"]);
    expect(sharedCount(made({}))).toBe(0);
    expect(sharedNames(made({}))).toEqual([]);
  });

  it("leaves out what is not known", () => {
    expect(tieFacts(2026, made({ co: 3 }))).toEqual(["3 papers together"]);
    expect(tieFacts(2026, made({ co: 1, first: 2020, last: 2020, led2: 1 }))).toEqual(["1 paper together, 2020", "both lead authors"]);
    expect(spanOf({ first: 0, last: 0 })).toBe("");
    expect(spanOf({ first: 2019, last: 2019 })).toBe("2019");
    expect(spanOf({ first: 2003, last: 2026 })).toBe("2003–2026");
  });

  it("puts the first few facts on one line", () => {
    const t = made({ co: 5, first: 2015, last: 2026, recent: 2, led2: 3, awards: [award()] });
    expect(tieLine(2026, t)).toBe("5 papers together, 2015–2026 · 2 since 2024 · both lead authors on 3 · 1 NIH project together");
    expect(tieLine(2026, t, 2)).toBe("5 papers together, 2015–2026 · 2 since 2024");
    expect(tieLine(2026, t, 1)).toBe("5 papers together, 2015–2026");
  });

  it("says a count or a year and nothing else: never how much a connection weighs", () => {
    // the weights are fractions, so one put into words would show as a fraction
    expect(net.E.list.some((t) => !Number.isInteger(t.w))).toBe(true);
    for (const t of [...net.E.list, ...net.P.list]) {
      for (const fact of [...tieFacts(now, t), tieShort(t)]) {
        expect(fact).not.toMatch(/\d\.\d/);
        // and nothing that ranks or advises
        expect(fact).not.toMatch(RANKING);
      }
    }
  });
});

describe("awards", () => {
  it("names an award by its number and the years both are on it", () => {
    expect(awardBy({ core: "R01AI990001", first: 2022, last: 2025 })).toBe("R01AI990001 · 2022–2025");
    expect(awardBy({ core: "R01AI990001", first: 2022, last: 2022 })).toBe("R01AI990001 · 2022");
  });

  it("says what part each has in it, and when an NIH profile is not yet confirmed", () => {
    expect(awardRole({ kind: "pi", open: false })).toBe("Both principal investigators");
    expect(awardRole({ kind: "programme", open: false })).toBe("Both lead parts of this programme");
    expect(awardRole({ kind: "centre", open: false })).toBe("A centre, training or resource grant");
    expect(awardRole({ kind: "pi", open: true })).toBe("Both principal investigators · an NIH profile here is not yet confirmed");
  });
});

describe("the words for a pair's papers, once the screen has read them", () => {
  it("heads each list in Atlas's words", () => {
    expect(pairWords.together).toBe("Papers together, newest first");
    expect(pairWords.group).toBe("In common through a study group");
    expect(pairWords.onShared).toBe("Papers on the shared subjects");
    expect(pairWords.onlyOne).toBe("Subjects only one of them publishes on");
    expect(pairWords.untitled).toBe("Title not given");
    expect(pairWords.noYear).toBe("n/a");
    expect(pairWords.allIn(14, "Chen")).toBe("All 14 in Chen's papers");
  });

  it("keeps papers through a study group apart from papers together", () => {
    expect(pairWords.groupTag(3, 0)).toBe("3 through a group");
    expect(pairWords.groupTag(3, 5)).toBe("3 more through a group");
    expect(pairWords.groupTag(1200, 1)).toBe("1,200 more through a group");
    expect(pairWords.groupWhy(1, 0)).toBe("They have 1 accepted paper in common through a study group. There, one or both are listed as members of the group, not as authors, so it is not counted as papers together.");
    expect(pairWords.groupWhy(2, 4)).toBe("They have 2 more accepted papers in common through a study group. There, one or both are listed as members of the group, not as authors, so they are not counted as papers together.");
    expect(pairWords.groupShow(1)).toBe("Show the paper");
    expect(pairWords.groupShow(12)).toBe("Show all 12 papers");
    expect(pairWords.inGroup("both", "Chen", "Ellis")).toBe("Both in the group");
    expect(pairWords.inGroup("first", "Chen", "Ellis")).toBe("Chen in the group");
    expect(pairWords.inGroup("second", "Chen", "Ellis")).toBe("Ellis in the group");
  });

  it("says why a pair is listed under shared subjects: each subject with the two people's papers on it", () => {
    expect(pairWords.listedTag(4)).toBe("4 shared subjects");
    const two: Array<[string, number, number]> = [
      ["Type 1 diabetes", 6, 9],
      ["Immune tolerance", 8, 3],
    ];
    expect(pairWords.listed(two, "Chen", "Bell")).toBe("No accepted paper together. Both publish on Type 1 diabetes (6 and 9) and Immune tolerance (8 and 3). The numbers are accepted papers on that subject: Chen's first, then Bell's.");
    const five: Array<[string, number, number]> = [...two, ["Prevention", 4, 3], ["Autoimmunity", 5, 5], ["Clinical trials", 7, 3]];
    expect(pairWords.listed(five, "Chen", "Bell")).toBe(
      "No accepted paper together. Both publish on Type 1 diabetes (6 and 9), Immune tolerance (8 and 3), Prevention (4 and 3) and Autoimmunity (5 and 5), and on 1 more shared subject. The numbers are accepted papers on that subject: Chen's first, then Bell's.",
    );
    const six: Array<[string, number, number]> = [...five, ["Islet biology", 3, 8]];
    expect(pairWords.listed(six, "Chen", "Bell")).toContain(", and on 2 more shared subjects. ");
    // the invented network's own pair, in the words the map gives it
    const t = tie("Inés Duarte", "Noor Vance");
    expect(pairWords.listed(t.shared ?? [], net.people[t.a].last, net.people[t.b].last)).toBe(
      "No accepted paper together. Both publish on Regulatory T cells (6 and 4), Clinical trials (3 and 7), Autoimmunity (5 and 5) and Immune checkpoints (4 and 3). The numbers are accepted papers on that subject: Vance's first, then Duarte's.",
    );
  });

  it("says what two people's papers have in common, or that it is little", () => {
    expect(pairWords.bothPublish([])).toBe("");
    expect(pairWords.bothPublish(["Autoimmunity"])).toBe("Both publish on Autoimmunity.");
    expect(pairWords.bothPublish(["Autoimmunity", "Prevention", "Islet biology", "Tissue maps"])).toBe("Both publish on Autoimmunity, Prevention and Islet biology.");
    expect(pairWords.touch([])).toBe("Their accepted papers share little subject matter.");
    expect(pairWords.touch(["Autoimmunity", "Prevention", "Islet biology", "Tissue maps"])).toBe(
      "Their papers touch some of the same subjects (Autoimmunity, Prevention, Islet biology), though not enough to be listed as shared subjects under the rule used here.",
    );
  });

  it("ranks nobody and advises nobody", () => {
    const said = [
      pairWords.together,
      pairWords.allIn(14, "Chen"),
      pairWords.groupTag(3, 5),
      pairWords.group,
      pairWords.groupWhy(2, 4),
      pairWords.groupShow(12),
      pairWords.inGroup("both", "Chen", "Ellis"),
      pairWords.onShared,
      pairWords.onlyOne,
      pairWords.listedTag(4),
      pairWords.listed([["Prevention", 4, 3]], "Chen", "Bell"),
      pairWords.bothPublish(["Prevention"]),
      pairWords.touch(["Prevention"]),
      pairWords.touch([]),
      pairWords.untitled,
      pairWords.noYear,
      awardRole({ kind: "centre", open: true }),
    ];
    for (const words of said) expect(words).not.toMatch(RANKING);
    // the check has teeth
    expect("The top collaborators").toMatch(RANKING);
    expect("They should meet").toMatch(RANKING);
    expect("Ranked by papers").toMatch(RANKING);
  });
});
