import { describe, expect, it } from "vitest";
import { groupTest, runSearch, titleHoldsAll } from "@/lib/orbit/search/run";
import type { ParsedSearch, SearchFilter } from "@/lib/orbit/search/parse";
import { closestWord, editDistance, markSpans, searchText, stem, vocabularyOf, wordMatcher } from "@/lib/orbit/search/topic";

const texts = ["mechanisms of heart failure", "type 1 diabetes in children", "tissue-resident t cell memory", "alzheimer's disease", "pediatric asthma", "studies of regulatory t cells", "quantum materials"];
const source = { items: texts, text: (t: string) => t, passes: () => true };
const words = (...w: string[]): ParsedSearch => ({ filters: [], words: w, unsure: [] });

describe("matching a word", () => {
  it("matches from the start of a word, by its stem", () => {
    expect(stem("studies")).toBe("stud");
    expect(stem("cells")).toBe("cell");
    expect(stem("als")).toBe("als");
    expect(wordMatcher("diabetes").test("type 1 diabetes")).toBe(true);
    expect(wordMatcher("diabetic").test("diabetes")).toBe(false);
    expect(wordMatcher("cell").test("t cells")).toBe(true);
    expect(wordMatcher("ell").test("t cells")).toBe(false);
  });
  it("knows the short synonym list", () => {
    expect(wordMatcher("kids").test("diabetes in children")).toBe(true);
    expect(wordMatcher("t1d").test("type 1 diabetes in children")).toBe(true);
    expect(wordMatcher("tregs").test("studies of regulatory t cells")).toBe(true);
    expect(wordMatcher("cardiac").test("heart failure")).toBe(true);
    expect(wordMatcher("oncology").test("childhood leukemia")).toBe(true);
  });
  it("treats what was typed as text, never as a pattern", () => {
    expect(() => wordMatcher("c++(")).not.toThrow();
    expect(wordMatcher("a.c").test("abc")).toBe(false);
  });
  it("reads apostrophes of either kind the same way", () => {
    expect(wordMatcher("alzheimer's").test(searchText(["Alzheimer’s disease"]))).toBe(true);
  });
});

describe("the closest word", () => {
  it("counts a swap of neighbors as one edit", () => {
    expect(editDistance("diabetis", "diabetes")).toBe(1);
    expect(editDistance("daibetes", "diabetes")).toBe(1);
    expect(editDistance("heart", "heart")).toBe(0);
    expect(editDistance("heart", "hearing loss")).toBe(9);
  });
  it("corrects within one edit, or two for a long word, and not a short word", () => {
    const vocabulary = vocabularyOf(texts);
    expect(closestWord("diabetis", vocabulary)).toBe("diabetes");
    expect(closestWord("mechansims", vocabulary)).toBe("mechanisms");
    expect(closestWord("hart", vocabulary)).toBe("heart");
    expect(closestWord("hxxt", vocabulary)).toBe(null);
    expect(closestWord("zzzzqq", vocabulary)).toBe(null);
    expect(closestWord("cel", vocabulary)).toBe(null);
  });
});

describe("running a search", () => {
  it("needs every word", () => {
    expect(runSearch(words("heart", "failure"), source).list).toEqual(["mechanisms of heart failure"]);
    expect(runSearch(words("cell", "memory"), source)).toMatchObject({ list: ["tissue-resident t cell memory"], partial: false });
  });
  it("shows what comes closest when nothing has every word, and says so", () => {
    expect(runSearch(words("quantum", "zebra"), source)).toMatchObject({ list: ["quantum materials"], partial: true, corrected: [] });
  });
  it("finds nothing, without calling it partial, when no word is found", () => {
    expect(runSearch(words("zzzzqq"), source)).toMatchObject({ list: [], partial: false });
    expect(runSearch(words("zzzzqq", "yyyyqq"), source)).toMatchObject({ list: [], partial: false });
  });
  it("matches a word found nowhere to the closest word, and reports it", () => {
    const run = runSearch(words("diabetis"), source);
    expect(run.corrected).toEqual([{ from: "diabetis", to: "diabetes" }]);
    expect(run.list).toEqual(["type 1 diabetes in children"]);
  });
  it("does not correct a word that text outside the list holds", () => {
    const run = runSearch(words("imagin"), { ...source, alsoKnown: ["imaging methods for islet immunity"] });
    expect(run.corrected).toEqual([]);
    expect(run.list).toEqual([]);
  });
  it("widens inside a group and narrows across groups", () => {
    const f = (label: string, group: string): SearchFilter => ({ kind: "mechanism", code: label, label, group, raw: label });
    const passes = (item: string, filter: SearchFilter) => item.includes(filter.label);
    const test = groupTest<string>([f("heart", "a"), f("asthma", "a"), f("pediatric", "b")], passes);
    expect(texts.filter(test)).toEqual(["pediatric asthma"]);
    const run = runSearch({ filters: [f("heart", "a"), f("asthma", "a")], words: [], unsure: [] }, { ...source, passes });
    expect(run.list).toEqual(["mechanisms of heart failure", "pediatric asthma"]);
  });
});

describe("marking a title", () => {
  it("marks each word once, in order, to the end of the word", () => {
    const matchers = [wordMatcher("memory"), wordMatcher("cell")];
    expect(markSpans("Tissue-resident T cell memory", matchers)).toEqual([[18, 22], [23, 29]]);
    expect(titleHoldsAll("Tissue-resident T cell memory", matchers)).toBe(true);
    expect(titleHoldsAll("T cell exhaustion", matchers)).toBe(false);
  });
  it("marks nothing without words", () => {
    expect(markSpans("Anything", [])).toEqual([]);
    expect(titleHoldsAll("Anything", [])).toBe(false);
  });
});
