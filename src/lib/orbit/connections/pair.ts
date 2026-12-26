/**
 * The papers behind one pair, for the evidence shown when a pair is opened.
 *
 * The map itself travels light: it knows how many papers two people share,
 * the years, their NIH projects and trials, and nothing of the papers'
 * titles. When someone opens a pair, the server reads the two people's rows
 * for exactly those papers (`readAtlasPair`) and this file sorts them the
 * way Atlas's page does. Pure: rows in, lists out. The words that go round
 * the lists are in `pair-blocks.ts`.
 *
 * Only accepted records reach Prospera's copy, so everything here is
 * accepted. A paper that lists one or both people only as members of a
 * study group is kept apart and is never counted as a paper together.
 *
 * Server side only: it reads Atlas's own rules from the copy's reader. The
 * browser imports its types and nothing else.
 */
import type { AtlasConnection, AtlasPaper, AtlasSharedPaper } from "@/lib/atlas-share/contract";
import { shownPapers, sortPapers } from "@/lib/atlas-share/people";

/** What the evidence is built from. `readAtlasPair` returns whole rows; the invented world makes these narrow ones. */
export type PairRows = {
  connection: Pick<
    AtlasConnection,
    "person_id_a" | "person_id_b" | "shared_subjects" | "a_brings" | "b_brings" | "a_methods" | "b_methods" | "a_example_pmids" | "b_example_pmids" | "suggested" | "suggested_subjects" | "suggested_a_pmids" | "suggested_b_pmids"
  > | null;
  shared: Array<Pick<AtlasSharedPaper, "pmid" | "through_group">>;
  papers: Array<Pick<AtlasPaper, "person_id" | "pmid" | "title" | "year" | "author_role" | "is_correction_notice" | "retracted">>;
};

/** One paper in a list. `who`: whose paper it is, or who is listed only as a member of the group; null where the list is about both. */
export type PairPaper = { pmid: string; year: number | null; title: string | null; who: "first" | "second" | "both" | null };

/** The lists for one pair, as seen from its first person (the one the page, or the row, is about). */
export type PairEvidence = {
  /** Accepted papers that name both as authors, newest first. */
  together: PairPaper[];
  /** In common through a study group, newest first, each saying who is the group member. */
  group: PairPaper[];
  /** Atlas's examples of each one's papers on the subjects the two share: the first person's, then the second's. */
  onShared: PairPaper[];
  /** Subjects and methods only one of them publishes on, five at most each. */
  onlyFirst: string[];
  onlySecond: string[];
  /** The subjects Atlas found in both people's papers, the strongest first. */
  subjects: string[];
  /**
   * The subjects Atlas lists the two under (shared subjects, no joint paper), each with the two people's accepted
   * papers on it: the first person's, then the second's. Empty when Atlas does not list them. The map knows this
   * for every pair but one kind: two people with no paper together whom an NIH project or a trial joins.
   */
  listed: Array<[subject: string, first: number, second: number]>;
};

export const EMPTY_PAIR: PairEvidence = { together: [], group: [], onShared: [], onlyFirst: [], onlySecond: [], subjects: [], listed: [] };

type Paper = PairRows["papers"][number];

/** Pure. The lists for one pair: `first` and `second` are the two people's Atlas ids. */
export function pairEvidence(rows: PairRows, first: string, second: string): PairEvidence {
  const mine = new Map(shownPapers(rows.papers.filter((p) => p.person_id === first)).map((p) => [p.pmid, p]));
  const theirs = new Map(shownPapers(rows.papers.filter((p) => p.person_id === second)).map((p) => [p.pmid, p]));
  const row = (who: PairPaper["who"]) => (p: Paper): PairPaper => ({ pmid: p.pmid, year: p.year, title: p.title?.trim() || null, who });
  const of = (through: boolean): Paper[] => sortPapers(rows.shared.filter((s) => s.through_group === through).map((s) => mine.get(s.pmid)).filter((p): p is Paper => Boolean(p)));

  const together = of(false).map(row(null));
  const group = of(true).map((p) => {
    const mineIsGroup = p.author_role === "consortium";
    const theirsIsGroup = theirs.get(p.pmid)?.author_role === "consortium";
    return row(mineIsGroup && theirsIsGroup ? "both" : mineIsGroup ? "first" : "second")(p);
  });

  const c = rows.connection;
  if (!c) return { ...EMPTY_PAIR, together, group };
  // Atlas stores a pair once, its two people in a fixed order: seen from the second, every a/b field swaps.
  const flip = c.person_id_a !== first;
  const side = <T,>(a: T, b: T): [T, T] => (flip ? [b, a] : [a, b]);
  const listed = c.suggested && c.suggested_subjects.length > 0;
  const subjects = c.shared_subjects;
  // Atlas's page shows example papers for a pair it lists under shared subjects, and for a pair with no paper together whose subjects still meet.
  const [examplesFirst, examplesSecond] = listed ? side(c.suggested_a_pmids, c.suggested_b_pmids) : together.length || !subjects.length ? [[], []] : side(c.a_example_pmids, c.b_example_pmids);
  const pick = (held: Map<string, Paper>, pmids: readonly string[], who: "first" | "second") => pmids.map((pmid) => held.get(pmid)).filter((p): p is Paper => Boolean(p)).map(row(who));
  const [bringsFirst, bringsSecond] = side(c.a_brings, c.b_brings);
  const [methodsFirst, methodsSecond] = side(c.a_methods, c.b_methods);
  return {
    together,
    group,
    onShared: [...pick(mine, examplesFirst, "first"), ...pick(theirs, examplesSecond, "second")],
    onlyFirst: [...bringsFirst, ...methodsFirst].slice(0, 5),
    onlySecond: [...bringsSecond, ...methodsSecond].slice(0, 5),
    subjects: [...subjects],
    listed: listed ? c.suggested_subjects.map((s) => [s.subject, ...side(s.a_papers ?? 0, s.b_papers ?? 0)] as [string, number, number]) : [],
  };
}
