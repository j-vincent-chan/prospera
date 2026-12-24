/**
 * A person's papers with the theme each sits in. Pure.
 *
 * Atlas keeps two clocks: its results (which papers are accepted) are stored
 * more often than its People page data (which theme a paper sits in). So a
 * paper can be accepted and have no theme yet. The contract's rule, which
 * this is the one place for: such a paper is shown without a theme. It is
 * never dropped, and never given a theme Atlas did not give it.
 *
 * A paper also has no theme when it has no publication year or is a
 * correction notice: Atlas does not group those.
 */
import type { AtlasPaper, AtlasPaperTheme, AtlasTheme } from "@/lib/atlas-share/contract";

export type ThemedPaper = { paper: AtlasPaper; theme: AtlasTheme | null; themeSubjects: string[] };

/**
 * Every paper of one person, each with its theme in one community's set of
 * themes, or null. `community` null means the set Atlas shows first for the
 * person (`is_primary`). Rows of other people are ignored.
 */
export function papersWithThemes(personId: string, papers: readonly AtlasPaper[], paperThemes: readonly AtlasPaperTheme[], themes: readonly AtlasTheme[], community: string | null = null): ThemedPaper[] {
  const inSet = (row: { person_id: string; community: string; is_primary: boolean }) => row.person_id === personId && (community == null ? row.is_primary : row.community === community);
  const themeByIndex = new Map(themes.filter(inSet).map((t) => [t.theme_index, t]));
  const placed = new Map(paperThemes.filter(inSet).map((p) => [p.pmid, p]));
  return papers
    .filter((p) => p.person_id === personId)
    .map((paper) => {
      const place = placed.get(paper.pmid);
      const theme = place ? (themeByIndex.get(place.theme_index) ?? null) : null;
      return { paper, theme, themeSubjects: theme && place ? place.theme_subjects : [] };
    });
}

/**
 * How many works a list of papers is. Atlas leaves correction notices out of
 * every count, and the contract asks Prospera to do the same.
 */
export function countWorks(papers: readonly Pick<AtlasPaper, "is_correction_notice">[]): number {
  return papers.filter((p) => !p.is_correction_notice).length;
}
