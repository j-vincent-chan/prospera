import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ATLAS_PALETTE, DUST } from "@/lib/orbit/atlas/geometry";
import { FIXTURE_PEOPLE } from "@/lib/orbit/fixtures/data";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { PROFILE_THEME_RGB, profileThemeColors, withProfileColors } from "@/lib/orbit/people/profile-colors";

const named = (n: number) => Array.from({ length: n }, () => ({}));

describe("theme colours inside one person's profile", () => {
  it("are Orbit's own four theme colours, as the stylesheet has them", () => {
    const css = readFileSync(join(__dirname, "../../../app/(orbit)/orbit/orbit.css"), "utf8");
    const token = (n: number) => /(\d+) (\d+) (\d+)/.exec(new RegExp(`--orbit-theme-${n}:\\s*([^;]+);`).exec(css)![1]!)!.slice(1).map(Number);
    expect(PROFILE_THEME_RGB).toEqual([1, 2, 3, 4].map(token));
  });

  it("gives the first four themes those four, in the order Atlas lists them", () => {
    expect(profileThemeColors(named(3))).toEqual(PROFILE_THEME_RGB.slice(0, 3));
    expect(profileThemeColors(named(4))).toEqual(PROFILE_THEME_RGB);
  });

  it("keeps “Other” grey wherever it falls, without using up a colour", () => {
    const colors = profileThemeColors([{}, { other: true }, {}, {}, {}]);
    expect(colors[1]).toEqual(ATLAS_PALETTE[DUST]);
    expect([colors[0], colors[2], colors[3], colors[4]]).toEqual(PROFILE_THEME_RGB);
  });

  it("gives a fifth theme and beyond the Atlas colour furthest from those in use, the same one every time", () => {
    const seven = profileThemeColors(named(7));
    expect(new Set(seven.map((c) => c.join(","))).size).toBe(7);
    for (const c of seven.slice(4)) expect(ATLAS_PALETTE.slice(0, DUST)).toContainEqual(c);
    expect(profileThemeColors(named(7))).toEqual(seven);
    // The fifth is further from the four than any other Atlas colour is.
    const apart = (a: readonly number[], b: readonly number[]) => (a[0]! - b[0]!) ** 2 + (a[1]! - b[1]!) ** 2 + (a[2]! - b[2]!) ** 2;
    const nearest = (c: readonly number[]) => Math.min(...PROFILE_THEME_RGB.map((u) => apart(u, c)));
    expect(nearest(seven[4]!)).toBe(Math.max(...ATLAS_PALETTE.slice(0, DUST).map(nearest)));
  });

  it("changes the colours and nothing else: the names, the order and the papers are Atlas's", () => {
    for (const p of FIXTURE_PEOPLE) {
      const record = fixtureResearch(p.id);
      if (!record) continue;
      const mine = withProfileColors(record);
      expect(mine.themes.map((t) => t.name)).toEqual(record.themes.map((t) => t.name));
      expect(mine.themes.map((t) => ({ ...t, rgb: null }))).toEqual(record.themes.map((t) => ({ ...t, rgb: null })));
      expect({ ...mine, themes: null }).toEqual({ ...record, themes: null });
      expect(record.themes.map((t) => t.rgb)).not.toEqual(mine.themes.map((t) => t.rgb));
    }
  });
});
