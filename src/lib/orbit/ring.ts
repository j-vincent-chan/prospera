/**
 * The research ring (Orbit spec, section 8). Pure: papers in, a layout out.
 * No Supabase, no clock, no random numbers.
 *
 * The ring is a portrait of a research record. It never measures fit, and
 * nothing here reads an assessment.
 *
 *   - Angle is theme. Distance is year, oldest at the center. A dash is a
 *     paper, brighter when the person is first, last or corresponding author.
 *   - Only verified publications are read. A row that is not verified is
 *     dropped here as well as in the loader, so no caller can draw one.
 *   - Themes come from the PubMed subject headings already stored with each
 *     paper. The major headings are taken, up to four are chosen that
 *     together hold the most papers, each paper is given to one of them, and
 *     the rest are "Other topics". Headings that describe people, animals or
 *     methods in general are left out.
 *   - With fewer than eight indexed papers there is no ring. The page says
 *     the counts and the years in words instead.
 *
 * The same papers always give the same ring. Every position comes from the
 * paper's own id and year, so the order rows arrive in changes nothing.
 */
import { countOf } from "@/lib/orbit/dates";

/** A ring is drawn from this many indexed papers or more. */
export const RING_MIN_PAPERS = 8;
/** Named themes on a ring. */
export const RING_MAX_THEMES = 4;
/** A heading becomes a theme only when it holds at least this many papers that no earlier theme holds. */
export const THEME_MIN_PAPERS = 2;
/** The name of the part of the ring that holds every paper outside the named themes. */
export const OTHER_TOPICS = "Other topics";
/** Where the themes come from, said beside them. */
export const THEME_SOURCE = "from PubMed subject headings";
/** The caption. The ring is a record, not a judgment. */
export const RING_CAPTION = "The angle is the theme, the distance is the year, a dash is a paper. It does not measure fit.";

export type RingHeading = { name: string; major: boolean };

/** One publication row, as stored. */
export type RingSource = {
  pmid: string;
  /** The year of publication. Null when no date is on file. */
  year: number | null;
  /** The person's place on the author list, as stored: first, last, corresponding, middle or unknown. */
  position: string | null;
  /** The paper's PubMed subject headings. Empty until PubMed has indexed it. */
  headings: readonly RingHeading[];
  /** The paper is this person's by a checked identity. Anything else never reaches the ring. */
  verified: boolean;
};

export type RingSector = {
  name: string;
  /** The part that holds what the named themes do not. */
  other: boolean;
  /** 0 to 3 for a named theme, in the order chosen. 4 for "Other topics". */
  tone: number;
  papers: number;
  /** Papers where the person is first, last or corresponding author. */
  led: number;
  firstYear: number;
  lastYear: number;
};

export type RingDash = {
  pmid: string;
  sector: number;
  year: number;
  /** The middle of the dash, in radians. 0 points right, and the angle grows clockwise on a screen. */
  angle: number;
  /** Half the dash's length, in radians. */
  half: number;
  /** Distance from the center, as a share of the ring's radius. */
  radius: number;
  led: boolean;
};

export type RingCounts = {
  /** Verified papers on file. */
  verified: number;
  /** Verified papers with a year and subject headings: the ones a ring can place. */
  indexed: number;
  /** Verified papers PubMed has not indexed yet. */
  unindexed: number;
  /** Verified, indexed papers with no date on file. */
  undated: number;
  /** The years the verified papers span. */
  firstYear: number | null;
  lastYear: number | null;
};

export type Ring = {
  /** False when there are too few indexed papers: the page shows words and no circle. */
  drawable: boolean;
  counts: RingCounts;
  /** Empty unless drawable. Named themes first, most papers first, then "Other topics". */
  sectors: RingSector[];
  dashes: RingDash[];
  /** The years the drawn papers span. */
  firstYear: number | null;
  lastYear: number | null;
  /** For the faint texture behind the dashes. It comes from the person, so it does not change as papers are added. */
  seed: number;
};

// ---------------------------------------------------------------------------
// Small deterministic tools
// ---------------------------------------------------------------------------

/**
 * Pure. A 32-bit number from a string. The same string always gives the same
 * number, and two strings that differ in one character give numbers that are
 * far apart: paper ids and years often differ only in their last digit, and
 * their dashes must not line up because of it. (FNV-1a, then a final mix.)
 */
export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Pure. A number from 0 up to 1 from a string. */
export const hash01 = (s: string): number => hash32(s) / 4294967296;

/** Pure. A repeatable stream of numbers from 0 up to 1, for the canvas's texture. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// ---------------------------------------------------------------------------
// Themes
// ---------------------------------------------------------------------------

/**
 * Headings that describe people, animals or methods in general. They say who
 * or what was studied, or how, and not what the work is about, so they are
 * never a theme. The list is short on purpose and holds only headings whose
 * meaning is plain. A heading that is not here is kept.
 */
const GENERAL_HEADINGS: ReadonlySet<string> = new Set(
  [
    // People.
    "Humans", "Male", "Female", "Pregnancy", "Infant, Newborn", "Infant", "Child, Preschool", "Child", "Adolescent", "Young Adult", "Adult", "Middle Aged", "Aged", "Aged, 80 and over",
    "Patients", "Persons", "Research Personnel", "Physicians", "Students", "Faculty",
    // Animals.
    "Animals", "Mice", "Rats", "Rabbits", "Dogs", "Cats", "Cattle", "Swine", "Sheep", "Guinea Pigs", "Cricetinae", "Chick Embryo", "Disease Models, Animal",
    // Methods in general.
    "Research", "Biomedical Research", "Research Design", "Methods", "Algorithms", "Software", "Reproducibility of Results", "Sensitivity and Specificity", "Time Factors", "Risk Factors", "Treatment Outcome",
    "Retrospective Studies", "Prospective Studies", "Cohort Studies", "Follow-Up Studies", "Case-Control Studies", "Cross-Sectional Studies", "Longitudinal Studies", "Surveys and Questionnaires",
    "Cells, Cultured", "Cell Line", "Cell Line, Tumor", "In Vitro Techniques",
  ].map((n) => n.toLowerCase()),
);

/** Families of general headings: strains and kinds of laboratory animal, and models. */
const GENERAL_PATTERNS: readonly RegExp[] = [/^(mice|rats|animals|models), /];

/** Pure. Whether a heading describes people, animals or methods in general, and so is never a theme. */
export function isGeneralHeading(name: string): boolean {
  const n = name.trim().toLowerCase();
  return !n || GENERAL_HEADINGS.has(n) || GENERAL_PATTERNS.some((p) => p.test(n));
}

const LED: ReadonlySet<string> = new Set(["first", "last", "corresponding"]);

type Placed = { pmid: string; year: number; led: boolean; majors: string[] };

/** Pure. The major headings a paper can be grouped by: trimmed, general ones left out, each once, in a fixed order. */
export function themeHeadings(headings: readonly RingHeading[]): string[] {
  const out = new Set<string>();
  for (const h of headings) {
    const name = typeof h?.name === "string" ? h.name.trim() : "";
    if (h?.major === true && name && !isGeneralHeading(name)) out.add(name);
  }
  return Array.from(out).sort(byText);
}

/**
 * Pure. Up to four headings that together hold the most papers, chosen one at
 * a time: each choice is the heading that holds the most papers not yet held.
 * Ties go to the heading on more papers overall, then to the earlier name, so
 * the choice never depends on the order the papers arrive in. Each paper
 * belongs to the first chosen heading it carries.
 */
export function chooseThemes(papers: ReadonlyArray<{ majors: readonly string[] }>, max: number = RING_MAX_THEMES): { themes: string[]; themeOf: Array<number | null> } {
  const total = new Map<string, number>();
  for (const p of papers) for (const m of p.majors) total.set(m, (total.get(m) ?? 0) + 1);
  const themeOf: Array<number | null> = papers.map(() => null);
  const themes: string[] = [];
  while (themes.length < max) {
    const gain = new Map<string, number>();
    papers.forEach((p, i) => {
      if (themeOf[i] != null) return;
      for (const m of p.majors) gain.set(m, (gain.get(m) ?? 0) + 1);
    });
    let best: string | null = null;
    for (const [name, n] of Array.from(gain)) {
      if (themes.includes(name)) continue;
      if (best == null) {
        best = name;
        continue;
      }
      const b = gain.get(best)!;
      if (n > b || (n === b && ((total.get(name) ?? 0) > (total.get(best) ?? 0) || ((total.get(name) ?? 0) === (total.get(best) ?? 0) && name < best)))) best = name;
    }
    if (best == null || (gain.get(best) ?? 0) < THEME_MIN_PAPERS) break;
    const index = themes.length;
    themes.push(best);
    papers.forEach((p, i) => {
      if (themeOf[i] == null && p.majors.includes(best!)) themeOf[i] = index;
    });
  }
  return { themes, themeOf };
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

const TURN = Math.PI * 2;
/** The gap left at each edge of a sector, in radians. */
const EDGE = 0.06;
/** How far the sectors turn between the oldest year and the newest. It gives the ring its slight spiral. */
const TWIST = 0.32;
/** The oldest year sits this far from the center, as a share of the radius. */
const INNER = 0.15;

/** Pure. The distance of a year from the center, as a share of the radius. `f` runs from 0, the oldest year, to 1, the newest. */
export const ringRadius = (f: number): number => INNER + (1 - INNER) * f;

/** Pure. The angle of a place in a sector: `u` runs from 0 at the sector's start to 1 at its end, and `f` is the year as in `ringRadius`. */
export function ringAngle(sector: number, sectors: number, f: number, u: number): number {
  const span = TURN / Math.max(1, sectors);
  return -Math.PI / 2 + sector * span + EDGE + (span - 2 * EDGE) * u + TWIST * (f - 0.5);
}

/** Pure. A year as a share of the span from the first year to the last. A record of a single year sits on the outer edge. */
export const yearShare = (year: number, first: number, last: number): number => (last > first ? (year - first) / (last - first) : 1);

// ---------------------------------------------------------------------------
// The ring
// ---------------------------------------------------------------------------

/**
 * Pure. The ring for one person's publications. `seedKey` is something that
 * names the person and does not change, such as their id.
 */
export function buildRing(sources: readonly RingSource[], seedKey: string = ""): Ring {
  // Verified only, each paper once.
  const seen = new Set<string>();
  const verified: RingSource[] = [];
  for (const s of [...sources].sort((a, b) => byText(String(a.pmid), String(b.pmid)))) {
    const pmid = String(s.pmid ?? "").trim();
    if (s.verified !== true || !pmid || seen.has(pmid)) continue;
    seen.add(pmid);
    verified.push({ ...s, pmid });
  }
  const years = verified.map((s) => s.year).filter((y): y is number => typeof y === "number" && Number.isFinite(y));
  const indexedRows = verified.filter((s) => s.headings.length > 0);
  const placed: Placed[] = indexedRows
    .filter((s): s is RingSource & { year: number } => typeof s.year === "number" && Number.isFinite(s.year))
    .map((s) => ({ pmid: s.pmid, year: Math.trunc(s.year), led: LED.has(String(s.position ?? "").toLowerCase()), majors: themeHeadings(s.headings) }));

  const counts: RingCounts = {
    verified: verified.length,
    indexed: placed.length,
    unindexed: verified.length - indexedRows.length,
    undated: indexedRows.length - placed.length,
    firstYear: years.length ? Math.min(...years) : null,
    lastYear: years.length ? Math.max(...years) : null,
  };
  const seed = hash32(`ring:${seedKey}`);
  if (placed.length < RING_MIN_PAPERS) return { drawable: false, counts, sectors: [], dashes: [], firstYear: null, lastYear: null, seed };

  const { themes, themeOf } = chooseThemes(placed);
  const hasOther = themeOf.some((t) => t == null);
  const names = hasOther ? [...themes, OTHER_TOPICS] : themes;
  const sectorOf = (i: number): number => themeOf[i] ?? themes.length;
  const first = Math.min(...placed.map((p) => p.year));
  const last = Math.max(...placed.map((p) => p.year));

  const sectors: RingSector[] = names.map((name, k) => {
    const mine = placed.filter((_, i) => sectorOf(i) === k);
    const other = hasOther && k === themes.length;
    return { name, other, tone: other ? RING_MAX_THEMES : k, papers: mine.length, led: mine.filter((p) => p.led).length, firstYear: Math.min(...mine.map((p) => p.year)), lastYear: Math.max(...mine.map((p) => p.year)) };
  });

  // The papers of one theme in one year share that year's arc, evenly spaced, so no dash hides another.
  const cells = new Map<string, Placed[]>();
  placed.forEach((p, i) => {
    const key = `${sectorOf(i)}:${p.year}`;
    cells.set(key, [...(cells.get(key) ?? []), p]);
  });
  const span = TURN / names.length - 2 * EDGE;
  const dashes: RingDash[] = [];
  for (const key of Array.from(cells.keys()).sort(byText)) {
    const [k, year] = key.split(":").map(Number) as [number, number];
    const cell = cells.get(key)!;
    const f = yearShare(year, first, last);
    const radius = ringRadius(f);
    // Where the first paper of the cell sits. It comes from the theme and the year, so a new paper elsewhere moves nothing here.
    const phase = hash01(`${names[k]}|${year}`);
    cell.forEach((p, i) => {
      const u = (phase + (i + 0.5) / cell.length) % 1;
      // A dash's length varies a little from paper to paper, and never crowds its neighbors.
      const length = 0.014 + 0.02 * hash01(`dash:${p.pmid}`);
      const half = Math.min(length / radius, (0.42 * span) / cell.length);
      dashes.push({ pmid: p.pmid, sector: k, year, angle: ringAngle(k, names.length, f, 0.03 + 0.94 * u), half, radius, led: p.led });
    });
  }
  dashes.sort((a, b) => a.sector - b.sector || a.year - b.year || byText(a.pmid, b.pmid));
  return { drawable: true, counts, sectors, dashes, firstYear: first, lastYear: last, seed };
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const span = (first: number | null, last: number | null): string => (first == null || last == null ? "" : first === last ? `in ${first}` : `from ${first} to ${last}`);

/**
 * Pure. What stands in for the ring when there are too few indexed papers:
 * the counts and the years, in plain sentences.
 */
export function ringWords(ring: Ring, firstName: string): string[] {
  const c = ring.counts;
  const who = firstName.trim() || "this person";
  if (c.verified === 0) return [`No verified papers are on file for ${who}.`, "The ring is drawn from verified papers only, so there is nothing to draw."];
  const years = span(c.firstYear, c.lastYear);
  const out = [`${countOf(c.verified, "verified paper")} ${c.verified === 1 ? "is" : "are"} on file for ${who}${years ? `, ${years}` : ""}.`];
  if (c.indexed < c.verified) out.push(c.indexed === 0 ? "None of them has PubMed subject headings yet." : `${c.indexed} of them ${c.indexed === 1 ? "has" : "have"} PubMed subject headings so far.`);
  out.push(`The ring is drawn once ${RING_MIN_PAPERS} papers are indexed.`);
  return out;
}

/** Pure. What the drawn ring leaves out, in plain sentences. Empty when every verified paper is on it. */
export function ringOmissions(ring: Ring): string[] {
  const c = ring.counts;
  const out: string[] = [];
  if (c.unindexed > 0) out.push(`${countOf(c.unindexed, "more verified paper")} ${c.unindexed === 1 ? "is" : "are"} not indexed by PubMed yet, and ${c.unindexed === 1 ? "is" : "are"} not drawn.`);
  if (c.undated > 0) out.push(`${countOf(c.undated, "paper")} with no date on file ${c.undated === 1 ? "is" : "are"} not drawn.`);
  return out;
}

/** Pure. One line for each part of the ring: the same facts the picture holds, for a reader who cannot see it. */
export function sectorLine(s: RingSector): string {
  const years = s.firstYear === s.lastYear ? String(s.firstYear) : `${s.firstYear} to ${s.lastYear}`;
  const led = s.led === 0 ? "none as first, last or corresponding author" : `${s.led} as first, last or corresponding author`;
  return `${countOf(s.papers, "paper")}, ${years}, ${led}`;
}

/** Pure. The picture in one sentence, for the canvas's label. */
export function ringLabel(name: string, ring: Ring): string {
  if (!ring.drawable) return "";
  return `${name}’s research from ${ring.firstYear} to ${ring.lastYear}: ${ring.sectors.map((s) => `${s.name}, ${countOf(s.papers, "paper")}`).join("; ")}.`;
}

// ---------------------------------------------------------------------------
// The small version
// ---------------------------------------------------------------------------

export type MiniArc = { tone: number; d: string };
export type MiniRing = { size: number; center: number; radius: number; stroke: number; arcs: MiniArc[] };

/**
 * Pure. The small version beside a name: one arc for each named theme, as
 * long as that theme's share of the largest. It is drawn from the same
 * numbers as the ring. Null when there are no named themes.
 */
export function miniRing(ring: Pick<Ring, "sectors">, size = 28): MiniRing | null {
  const themes = ring.sectors.filter((s) => !s.other && s.papers > 0);
  if (!themes.length) return null;
  const center = size / 2;
  const radius = center - 2.4;
  const most = Math.max(...themes.map((s) => s.papers));
  const slot = 360 / themes.length;
  const at = (deg: number): string => `${(center + radius * Math.cos((deg * Math.PI) / 180)).toFixed(1)} ${(center + radius * Math.sin((deg * Math.PI) / 180)).toFixed(1)}`;
  const arcs = themes.map((s, k) => {
    const from = -90 + k * slot + 5;
    const sweep = Math.max(4, (slot - 10) * (s.papers / most));
    return { tone: s.tone, d: `M${at(from)}A${radius.toFixed(1)} ${radius.toFixed(1)} 0 ${sweep > 180 ? 1 : 0} 1 ${at(from + sweep)}` };
  });
  return { size, center, radius, stroke: size > 40 ? 3.4 : 2.4, arcs };
}

// ---------------------------------------------------------------------------
// The carried version
// ---------------------------------------------------------------------------

/**
 * A ring as it is kept in a cache and sent to a page that draws many of
 * them: the same layout, with each dash as six numbers in a row (part, year,
 * angle, half its length, distance from the center, led) and no paper ids.
 */
export type SmallRing = Omit<Ring, "dashes"> & { dashes: number[] };

const DASH_NUMBERS = 6;
const rounded = (n: number): number => Math.round(n * 10_000) / 10_000;

/** The most dashes a small ring among many carries. At that size no more can be told apart, and a page of rings stays light. */
export const SMALL_RING_DASHES = 140;

/**
 * Pure. A ring made small enough to carry. The picture drawn from it is the
 * same to within a hair. With `maxDashes`, a ring with more papers than that
 * carries an even sample of its dashes: every part keeps its share, and the
 * counts still say how many papers there are.
 */
export function compactRing(ring: Ring, opts: { maxDashes?: number } = {}): SmallRing {
  const dashes: number[] = [];
  const max = opts.maxDashes && opts.maxDashes > 0 ? opts.maxDashes : Infinity;
  const all = ring.dashes;
  const kept = all.length > max ? Array.from({ length: max }, (_, i) => all[Math.floor((i * all.length) / max)]!) : all;
  for (const d of kept) dashes.push(d.sector, d.year, rounded(d.angle), rounded(d.half), rounded(d.radius), d.led ? 1 : 0);
  return { drawable: ring.drawable, counts: ring.counts, sectors: ring.sectors, firstYear: ring.firstYear, lastYear: ring.lastYear, seed: ring.seed, dashes };
}

/** Pure. The ring a carried one stands for, in the shape the canvas draws. The paper ids are gone, so each dash is numbered. */
export function expandRing(small: SmallRing): Ring {
  const dashes: RingDash[] = [];
  for (let i = 0; i + DASH_NUMBERS <= small.dashes.length; i += DASH_NUMBERS) {
    dashes.push({ pmid: String(i / DASH_NUMBERS), sector: small.dashes[i]!, year: small.dashes[i + 1]!, angle: small.dashes[i + 2]!, half: small.dashes[i + 3]!, radius: small.dashes[i + 4]!, led: small.dashes[i + 5] === 1 });
  }
  return { drawable: small.drawable, counts: small.counts, sectors: small.sectors, firstYear: small.firstYear, lastYear: small.lastYear, seed: small.seed, dashes };
}

/** Pure. The named themes of a ring, largest first: the parts that are not "Other topics". */
export function namedThemes(ring: Pick<Ring, "sectors">): RingSector[] {
  return ring.sectors.filter((s) => !s.other && s.papers > 0);
}
