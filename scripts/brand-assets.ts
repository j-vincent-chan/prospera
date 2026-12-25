/**
 * Writes the logo's SVG files from the drawing in `src/lib/brand/complement.ts`.
 *
 *   npm run brand:assets
 *
 * Run it after changing the drawing. `src/lib/brand/assets.test.ts` fails
 * until the files on disk match. The PNG files are not drawn here (that needs
 * a browser or another SVG rasterizer); the script lists which SVG each one
 * comes from and at what size, so they can be re-rendered the same way.
 */
import { mkdirSync, writeFileSync } from "fs";
import path from "path";
import { BRAND_PNG_FILES, brandSvgFiles } from "../src/lib/brand/assets";

const root = path.resolve(__dirname, "..");
for (const [file, svg] of Object.entries(brandSvgFiles())) {
  const to = path.join(root, file);
  mkdirSync(path.dirname(to), { recursive: true });
  writeFileSync(to, svg + "\n");
  console.log("wrote", file);
}
console.log("\nPNG files to re-render if the drawing changed:");
for (const f of BRAND_PNG_FILES) console.log(`  ${f.png}  <-  ${f.from} at ${f.width} x ${f.height}  (${f.use})`);
