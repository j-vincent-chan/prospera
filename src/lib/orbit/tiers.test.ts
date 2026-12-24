import { describe, expect, it } from "vitest";
import { orbitTier, TIER_LOOK, tierWord, TIER_MEANS } from "@/lib/orbit/tiers";

describe("the tier words (spec §1)", () => {
  it.each([
    ["strong", "Close fit"],
    ["moderate", "Worth checking"],
    ["exploratory", "Possible lead"],
    ["poor", "Ruled out"],
    [null, "Not assessed yet"],
  ] as const)("%s reads %s", (stored, word) => {
    expect(tierWord(stored)).toBe(word);
  });

  it("reads Ruled out when a person ruled it out, whatever the assessment said", () => {
    for (const stored of ["strong", "moderate", "exploratory", "poor", null] as const) expect(tierWord(stored, { ruledOutByPerson: true })).toBe("Ruled out");
  });

  it("does not call an unassessed pair a poor fit", () => {
    expect(orbitTier(null)).toBe("not_assessed");
    expect(orbitTier(null)).not.toBe(orbitTier("poor"));
  });
});

describe("the tier shapes", () => {
  it("gives each fit a shape of its own, so color is never the only signal", () => {
    expect(TIER_LOOK.close_fit.shape).toBe("circle");
    expect(TIER_LOOK.worth_checking.shape).toBe("diamond");
    expect(TIER_LOOK.possible_lead.shape).toBe("ring");
    const shapes = [TIER_LOOK.close_fit.shape, TIER_LOOK.worth_checking.shape, TIER_LOOK.possible_lead.shape];
    expect(new Set(shapes).size).toBe(3);
  });

  it("says what each word means, in a sentence or two with no number in it", () => {
    for (const tier of Object.keys(TIER_LOOK) as Array<keyof typeof TIER_LOOK>) {
      expect(TIER_MEANS[tier].length).toBeGreaterThan(40);
      expect(TIER_MEANS[tier]).not.toMatch(/\d|%|score/i);
    }
    // Not assessed is not a verdict, and its meaning says so.
    expect(TIER_MEANS.not_assessed).toContain("says nothing about whether they fit");
  });

  it("gives every tier a word, and no word is a number", () => {
    for (const look of Object.values(TIER_LOOK)) {
      expect(look.word.length).toBeGreaterThan(0);
      expect(look.word).not.toMatch(/\d|%/);
    }
  });
});
