import { existsSync, readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { appIconSvg, BRAND_PNG_FILES, brandSvgFiles, faviconSvg } from "@/lib/brand/assets";

const root = path.resolve(__dirname, "../../..");

describe("the logo's files", () => {
  it.each(Object.entries(brandSvgFiles()))("%s is what the drawing gives (run `npm run brand:assets` after changing it)", (file, svg) => {
    expect(readFileSync(path.join(root, file), "utf8")).toBe(svg + "\n");
  });

  it.each(BRAND_PNG_FILES)("$png exists at $width x $height, and its source is one of the SVG files", ({ png, from, width, height }) => {
    expect(Object.keys(brandSvgFiles())).toContain(from);
    expect(existsSync(path.join(root, png))).toBe(true);
    // A PNG's size is the two 4-byte numbers after its 16-byte header.
    const head = readFileSync(path.join(root, png)).subarray(16, 24);
    expect([head.readUInt32BE(0), head.readUInt32BE(4)]).toEqual([width, height]);
  });

  it("gives the tab icon dark strokes by default and light ones in a dark browser", () => {
    const svg = faviconSvg();
    expect(svg).toMatch(/<style>\.i\{stroke:#101826\}.*@media \(prefers-color-scheme: dark\)\{\.i\{stroke:#f1f4fa\}/);
    const [, , w, h] = svg.match(/viewBox="([^"]+)"/)![1].split(" ").map(Number);
    expect(w).toBe(h);
  });

  it("puts the app icon on a tile, rounded or square", () => {
    expect(appIconSvg("full", true)).toContain('rx="27" fill="#070b16"');
    expect(appIconSvg("full", false)).toContain('<rect width="120" height="120" fill="#070b16"/>');
  });
});
