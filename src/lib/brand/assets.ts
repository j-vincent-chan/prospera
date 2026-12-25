import { INK, markSvg, NIGHT, RING_COLORS, symbolGeometry, wordmarkGeometry, type SymbolCut } from "@/lib/brand/complement";

/**
 * The logo's image files, as text. Pure: `scripts/brand-assets.ts` writes
 * them to disk and `assets.test.ts` checks that what is on disk is what this
 * returns, so a file cannot drift from the drawing in `complement.ts`.
 *
 * Paths are from the repository root.
 */

/** The symbol on its dark tile: what an app icon or an email client shows. `rounded` leaves the corners clear; without it the tile is a full square for systems that cut their own corners. */
export function appIconSvg(cut: SymbolCut, rounded: boolean): string {
  const g = symbolGeometry(cut);
  const [minX, minY] = g.viewBox.split(" ").map(Number);
  const scale = (120 * 0.72) / g.height;
  const dx = (120 - g.width * scale) / 2 - minX * scale;
  const dy = (120 - g.height * scale) / 2 - minY * scale;
  const arcs = g.arcs.map((d, k) => (d ? `<path d="${d}" stroke="${RING_COLORS.night[k]}"/>` : "")).join("");
  const tile = rounded
    ? `<rect width="120" height="120" rx="27" fill="${NIGHT}"/><rect x="0.75" y="0.75" width="118.5" height="118.5" rx="26.25" stroke="#a0b8ff" stroke-opacity="0.22" stroke-width="1.5"/>`
    : `<rect width="120" height="120" fill="${NIGHT}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" fill="none">${tile}<g transform="translate(${+dx.toFixed(2)} ${+dy.toFixed(2)}) scale(${+scale.toFixed(4)})" stroke-width="${g.strokeWidth}" stroke-linecap="round">${arcs}<path d="${g.ink}" stroke="${INK.night}"/></g></svg>`;
}

/**
 * The browser-tab icon: the simplified symbol on a clear ground, dark strokes
 * in a light browser and light strokes in a dark one. Browsers that do not
 * take an SVG icon fall back to `icon.png`, the tile.
 */
export function faviconSvg(): string {
  const g = symbolGeometry("small");
  const [minX, minY] = g.viewBox.split(" ").map(Number);
  const side = g.height + 4;
  const box = `${+(minX - (side - g.width) / 2).toFixed(2)} ${+(minY - 2).toFixed(2)} ${+side.toFixed(2)} ${+side.toFixed(2)}`;
  const rule = (tone: "paper" | "night") => `.i{stroke:${INK[tone]}}${RING_COLORS[tone].map((c, k) => `.t${k}{stroke:${c}}`).join("")}`;
  const arcs = g.arcs.map((d, k) => (d ? `<path class="t${k}" d="${d}"/>` : "")).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" fill="none" stroke-width="${g.strokeWidth}" stroke-linecap="round"><style>${rule("paper")}@media (prefers-color-scheme: dark){${rule("night")}}</style>${arcs}<path class="i" d="${g.ink}"/></svg>`;
}

/** Every SVG file the logo ships as, by path. */
export function brandSvgFiles(): Record<string, string> {
  return {
    "src/app/icon1.svg": faviconSvg(),
    "public/brand/prospera-wordmark.svg": markSvg(wordmarkGeometry("full"), "paper"),
    "public/brand/prospera-wordmark-night.svg": markSvg(wordmarkGeometry("full"), "night"),
    "public/brand/prospera-wordmark-small.svg": markSvg(wordmarkGeometry("mid"), "paper"),
    "public/brand/prospera-symbol.svg": markSvg(symbolGeometry("full"), "paper"),
    "public/brand/prospera-symbol-night.svg": markSvg(symbolGeometry("full"), "night"),
    "public/brand/prospera-app-icon.svg": appIconSvg("full", true),
    "public/brand/prospera-app-icon-small.svg": appIconSvg("mid", true),
    "public/brand/prospera-app-icon-square.svg": appIconSvg("full", false),
  };
}

/**
 * The PNG files, each drawn from one of the SVGs above at a fixed size. They
 * exist for what cannot show an SVG: email clients, and browsers and phones
 * that want a bitmap icon. Rendering needs a browser or another SVG
 * rasterizer, which this repository does not carry, so `scripts/brand-assets.ts`
 * prints this list instead of drawing them.
 */
export const BRAND_PNG_FILES: ReadonlyArray<{ png: string; from: string; width: number; height: number; use: string }> = [
  { png: "public/brand/prospera-wordmark.png", from: "public/brand/prospera-wordmark-small.svg", width: 636, height: 108, use: "outreach and brief emails, shown at 106 x 18" },
  { png: "public/brand/prospera-app-icon.png", from: "public/brand/prospera-app-icon-small.svg", width: 208, height: 208, use: "digest and library emails, shown at 26 x 26" },
  { png: "src/app/icon.png", from: "public/brand/prospera-app-icon-small.svg", width: 192, height: 192, use: "tab icon where an SVG icon is not taken" },
  { png: "src/app/apple-icon.png", from: "public/brand/prospera-app-icon-square.svg", width: 180, height: 180, use: "home-screen icon on a phone" },
];
