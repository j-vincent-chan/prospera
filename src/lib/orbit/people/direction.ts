/**
 * "Where the work is heading" on a person's Overview (profile spec, section
 * 9). Pure: papers in, counts out. No database, no network, no model.
 *
 * It is counted from the themes Atlas groups the papers into, never from
 * guessed keywords. For each theme, its share of the recent papers is set
 * against its share of the earlier ones:
 *
 *   - Growing: at least `HEADING_THEME_PAPERS` recent papers, and its share
 *     is up by `HEADING_SHARE_POINTS` points or more;
 *   - Quieter: at least that many earlier papers, and its share is down by
 *     that many points or more;
 *   - Steady: anything else.
 *
 * "Recent" is the last `HEADING_RECENT_YEARS` full calendar years and this
 * year so far. Only the counts are said. Nothing here says why a theme
 * moved.
 */
import type { Rgb } from "@/lib/orbit/atlas/geometry";
import { HEADING_MIN_PAPERS, HEADING_PERIOD_PAPERS, HEADING_RECENT_YEARS, HEADING_SHARE_POINTS, HEADING_THEME_PAPERS, HEADING_THEMES } from "@/lib/orbit/people/profile-rules";
import type { ResearchView } from "@/lib/orbit/people/research";

export type DirectionWord = "Growing" | "Quieter" | "Steady";

/** Pure. The word for a theme, from its papers in each period and each period's total. */
export function directionWord(theme: { recent: number; earlier: number }, total: { recent: number; earlier: number }): DirectionWord {
  if (!total.recent || !total.earlier) return "Steady";
  // The two shares are compared in whole numbers, so a move of exactly the threshold is not lost to rounding.
  const moved = (theme.recent * total.earlier - theme.earlier * total.recent) * 100;
  const needed = HEADING_SHARE_POINTS * total.recent * total.earlier;
  if (theme.recent >= HEADING_THEME_PAPERS && moved >= needed) return "Growing";
  if (theme.earlier >= HEADING_THEME_PAPERS && moved <= -needed) return "Quieter";
  return "Steady";
}

export type DirectionCard = {
  key: string;
  /** Null on the chart of papers led, which is not a theme. */
  word: DirectionWord | null;
  head: string;
  text: string;
  /** The theme's colour. Null on the chart of papers led. */
  rgb: Rgb | null;
  /** One bar for each year from `from` to `to`: how many papers. */
  bars: number[];
};

export type DirectionView = {
  heading: string;
  line: string;
  from: number;
  to: number;
  /** The first year counted as recent. */
  since: number;
  /** Up to `HEADING_THEMES` themes, the one that moved most first. */
  themes: DirectionCard[];
  /** Papers the person led, each year. */
  led: DirectionCard;
};

const n = (v: number): string => v.toLocaleString("en-US");

/**
 * Pure. Where the work is heading, or null where there is too little to
 * compare: fewer than `HEADING_MIN_PAPERS` dated papers, or fewer than
 * `HEADING_PERIOD_PAPERS` in either period.
 */
export function buildDirection(input: { research: Pick<ResearchView, "papers" | "research">; firstName: string; today: string; /** The page is the person's own: the words speak to them, and `firstName` is not used. */ you?: boolean }): DirectionView | null {
  const first = input.you ? "you" : input.firstName;
  const whose = input.you ? "your" : `${input.firstName}’s`;
  const since = Number(input.today.slice(0, 4)) - HEADING_RECENT_YEARS;
  const papers = input.research.papers.rows.filter((p): p is typeof p & { year: number } => !p.note && p.year != null && p.year > 1900);
  if (papers.length < HEADING_MIN_PAPERS) return null;
  const recent = papers.filter((p) => p.year >= since);
  const earlier = papers.filter((p) => p.year < since);
  if (recent.length < HEADING_PERIOD_PAPERS || earlier.length < HEADING_PERIOD_PAPERS) return null;

  const from = Math.min(...papers.map((p) => p.year));
  const to = Math.max(...papers.map((p) => p.year));
  const perYear = (rows: ReadonlyArray<{ year: number }>): number[] => {
    const bars = Array.from({ length: to - from + 1 }, () => 0);
    for (const p of rows) bars[p.year - from]!++;
    return bars;
  };
  const total = { recent: recent.length, earlier: earlier.length };

  const moved = input.research.research.rows
    .filter((t) => !t.other)
    .map((t, order) => {
      const mine = papers.filter((p) => p.themeK === t.k);
      const counts = { recent: mine.filter((p) => p.year >= since).length, earlier: mine.filter((p) => p.year < since).length };
      return { t, order, mine, counts, by: Math.abs(counts.recent / total.recent - counts.earlier / total.earlier) };
    })
    .filter((m) => m.mine.length > 0)
    .sort((a, b) => b.by - a.by || b.mine.length - a.mine.length || a.order - b.order)
    .slice(0, HEADING_THEMES);

  const themes: DirectionCard[] = moved.map(({ t, mine, counts }) => {
    const word = directionWord(counts, total);
    return {
      key: `theme-${t.k}`,
      word,
      head: `${word}: ${t.name}`,
      text: `${n(counts.recent)} of ${n(total.recent)} papers since ${since} are in this theme, and ${n(counts.earlier)} of ${n(total.earlier)} before that.`,
      rgb: t.rgb,
      bars: perYear(mine),
    };
  });

  const led = papers.filter((p) => p.led);
  const ledRecent = led.filter((p) => p.year >= since).length;
  return {
    heading: `Where ${whose} work is heading`,
    line: `Counted from the themes Atlas groups ${whose} papers into. Papers since ${since} are set against the papers before that. The counts say what moved, and nothing about why.`,
    from,
    to,
    since,
    themes,
    led: {
      key: "led",
      word: null,
      head: `Papers ${first} led`,
      text: `${input.you ? "You" : first} led ${n(ledRecent)} of ${n(total.recent)} papers since ${since}, and ${n(led.length - ledRecent)} of ${n(total.earlier)} before that. The bars are papers led each year.`,
      rgb: null,
      bars: perYear(led),
    },
  };
}
