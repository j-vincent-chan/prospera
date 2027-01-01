/**
 * The ways into everything open (search redesign, step 3). The rule that
 * matters: a way's number is the number its search finds. Everyone here is
 * invented.
 */
import { describe, expect, it } from "vitest";
import { fixtureListSearch, fixtureMeRecord, fixtureWaysIn } from "@/lib/orbit/fixtures/investigator";
import { themeWords } from "@/lib/orbit/investigator/ways-in";

const found = (query: string) => {
  const r = fixtureListSearch(query, { quick: [], order: "first", calendar: "ucsf" });
  return r.rows.length + r.more;
};

describe("a theme's name, as words to search for", () => {
  it("is put in the words a notice uses", () => {
    expect(themeWords("Type 1 Diabetes Mellitus")).toBe("type 1 diabetes");
    expect(themeWords("Diabetes Mellitus, Type 2")).toBe("diabetes type 2");
    expect(themeWords("Breast Neoplasms")).toBe("breast cancer");
    expect(themeWords("T-Lymphocytes, Regulatory")).toBe("t lymphocytes regulatory");
    expect(themeWords("  ")).toBe("");
  });
});

describe("the ways in", () => {
  const ways = fixtureWaysIn({ calendar: "ucsf" });

  it("every number is the number its search finds", () => {
    const each = [...ways.themes, ...ways.months, ...ways.sponsors, ...ways.kinds, ...ways.asks];
    expect(each.length).toBeGreaterThan(12);
    for (const w of each) expect([w.query, w.count]).toEqual([w.query, found(w.query)]);
    // And everything open is what a search with no words finds.
    const all = fixtureListSearch("", { quick: [], order: "first", calendar: "ucsf", browse: true });
    expect(ways.open + ways.forecast).toBe(all.rows.length + all.more);
  });

  it("lists only the themes an open notice names, by their own names, the most papers first", () => {
    const record = fixtureMeRecord();
    if (record.state !== "ready") throw new Error("the invented person has a record");
    const names = record.record.themes.filter((t) => !t.other).map((t) => t.name);
    expect(ways.themes.length).toBeGreaterThan(0);
    // Fewer than they have: a theme no open notice names is not a way in.
    expect(ways.themes.length).toBeLessThan(names.length);
    for (const t of ways.themes) {
      expect(names).toContain(t.word);
      expect(t.query).toBe(themeWords(t.word));
      expect(t.count).toBeGreaterThan(0);
      expect(t.papers).toBeGreaterThan(0);
      expect(t.soonest).toMatch(/\d/);
    }
    expect(ways.themes.map((t) => t.papers)).toEqual([...ways.themes.map((t) => t.papers)].sort((a, b) => b - a));
    expect(ways.themes.some((t) => /other/i.test(t.word))).toBe(false);
  });

  it("runs the months from the first with something due, and ends on what comes after them", () => {
    expect(ways.months[0]!.count).toBeGreaterThan(0);
    expect(ways.months.at(-1)!.short).toBe("Later");
    expect(ways.months.at(-1)!.query).toMatch(/^due after /);
    for (const m of ways.months.slice(0, -1)) expect(m.query).toBe(`due in ${m.word.replace("Due in ", "")}`);
  });

  it("offers only what the search reads as one filter, so a press shows what was counted", () => {
    for (const w of [...ways.months, ...ways.sponsors, ...ways.kinds, ...ways.asks].filter((w) => w.count)) {
      const r = fixtureListSearch(w.query, { quick: [], order: "first", calendar: "ucsf" });
      expect([w.query, r.filters.length, r.keep]).toEqual([w.query, 1, null]);
    }
  });

  it("counts the person's saved searches, and gives someone looking none of them", () => {
    expect(Object.values(ways.saved!).length).toBeGreaterThan(0);
    for (const n of Object.values(ways.saved!)) expect(n).toBeGreaterThanOrEqual(0);
    expect(fixtureWaysIn({ calendar: "ucsf", looking: true }).saved).toBeNull();
  });
});
