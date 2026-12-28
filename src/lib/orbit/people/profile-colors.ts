/**
 * Theme colours inside one person's profile (profile spec, section 10). Pure.
 *
 * Atlas gives each field one colour everywhere, so that two people can be
 * compared: a person with four themes in neighbouring fields gets four
 * shades that are hard to tell apart. Inside one person's own profile
 * nobody is being compared, so the first four themes take Orbit's four
 * theme colours, in Atlas's order. A fifth theme and beyond takes whichever
 * Atlas hue is furthest from the colours already used. "Other" stays grey.
 *
 * Only the colours change. The names, the order and the papers are Atlas's,
 * and wherever people are compared (the People list, the maps, Landscape)
 * Atlas's own colour for each field is kept.
 */
import { ATLAS_PALETTE, DUST, type Rgb } from "@/lib/orbit/atlas/geometry";
import type { ResearchRecord } from "@/lib/orbit/people/research";

/** Orbit's four theme colours as numbers, for a drawing that cannot read a stylesheet. A test holds them to `--orbit-theme-1` to `-4` in `orbit.css`. */
export const PROFILE_THEME_RGB: readonly Rgb[] = [
  [97, 237, 197],
  [118, 171, 255],
  [183, 153, 255],
  [255, 172, 120],
];

/** The Atlas colours a further theme may take: the seven hues in their four shades. */
const SPARE: readonly Rgb[] = ATLAS_PALETTE.slice(0, DUST);

const apart = (a: Rgb, b: Rgb): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** Pure. The colour of each theme inside one person's profile, in the order the themes are given. */
export function profileThemeColors(themes: ReadonlyArray<{ other?: boolean }>): Rgb[] {
  const used: Rgb[] = [];
  return themes.map((t) => {
    if (t.other) return ATLAS_PALETTE[DUST]!;
    let next = PROFILE_THEME_RGB[used.length];
    if (!next) {
      // The spare colour whose nearest neighbour among those in use is furthest away. The first of equals, so the answer never changes between visits.
      let best = -1;
      for (const candidate of SPARE) {
        const nearest = Math.min(...used.map((u) => apart(u, candidate)));
        if (nearest > best) {
          best = nearest;
          next = candidate;
        }
      }
    }
    used.push(next!);
    return next!;
  });
}

/** Pure. The same record with its themes in the profile's colours. */
export function withProfileColors(record: ResearchRecord): ResearchRecord {
  const colors = profileThemeColors(record.themes);
  return { ...record, themes: record.themes.map((t, i) => ({ ...t, rgb: colors[i]! })) };
}
