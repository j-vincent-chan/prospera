/**
 * My research in the redesigned Investigator view (investigator plan, step
 * 6): the person's own record, read against their own opportunities. Pure.
 *
 *   - The career line, the themes and the papers are built by the same
 *     rules as the office's profile of the person (`people/career.ts`,
 *     `people/papers.ts`), from the same record, so both show the same
 *     counts. Only the words differ: here they speak to the person.
 *   - "Read it against" lights up the records a match cites, found by
 *     PubMed, NIH or registry number and never by title. Which records
 *     those are was decided when the match was made, and is stored.
 *   - Directions, what their answers changed and the brief are the older
 *     page's own (`research.ts`).
 *
 * As everywhere on the investigator's side: no tier, no score, no gap, no
 * reason, and nobody else's name.
 */
import type { FingerprintPerson } from "@/lib/orbit/atlas/geometry";
import { countOf, shortDate } from "@/lib/orbit/dates";
import { MAX_CARDS, orderCards } from "@/lib/orbit/investigator/model";
import { buildResearch as buildOwn, type ResearchFacts, type ResearchPage } from "@/lib/orbit/investigator/research";
import { opportunityPath, OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import { buildCareer, type CareerView } from "@/lib/orbit/people/career";
import { buildPapers, supportsByPaper, type ListedNotice, type PapersView, type Support } from "@/lib/orbit/people/papers";
import { withProfileColors } from "@/lib/orbit/people/profile-colors";
import { HEADING_RECENT_YEARS } from "@/lib/orbit/people/profile-rules";
import { buildResearch, type ResearchRecord } from "@/lib/orbit/people/research";
import { numberWord } from "@/lib/orbit/today-words";

export type RecordAnswer = { state: "ready"; record: ResearchRecord } | { state: "not_in_atlas" } | { state: "unavailable" };

export type MeTheme = {
  k: number;
  name: string;
  rgb: readonly [number, number, number];
  papers: number;
  /** "16 since 2021 · you led 19". */
  line: string;
  /** Papers each year, from the first year on record to the last. */
  bars: number[];
  /** The opportunities on their page that cite a paper of this theme, at most `THEME_NAMED`, and how many more there are. */
  open: Support[];
  more: number;
};

/** One opportunity the record can be read against. `said` is what is told when it is chosen. */
export type MeAgainst = { id: string; title: string; href: string; said: string };

export type MeResearch = {
  office: string;
  /** "86 papers, 2 grants and 1 study." */
  lead: string;
  /** When Atlas last built the record: "Dec 18". */
  asOf: string | null;
  /** Said in place of the record where there is none to show. */
  none: string | null;
  record: { career: CareerView; papers: PapersView; themes: MeTheme[]; years: [number, number] | null; against: MeAgainst[]; ring: Pick<FingerprintPerson, "seed" | "themes"> } | null;
  own: Pick<ResearchPage, "directions" | "learned" | "waiting" | "cadence" | "office">;
};

export const THEME_NAMED = 2;
const list = (a: readonly string[]): string => (a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : (a[0] ?? ""));

/** Pure. What is said when an opportunity is chosen: how many records connected them with it, and how many of those the drawing holds. */
export function litWords(cited: number, drawn: number): string {
  if (!drawn) return `${cited === 1 ? "The record that connected" : `The ${countOf(cited, "record")} that connected`} you with this ${cited === 1 ? "is" : "are"} not in the drawing.`;
  if (drawn >= cited) return `${numberWord(drawn)} ${drawn === 1 ? "record lights up. It is" : "records light up. They are"} what connected you with this.`;
  return `${countOf(cited, "record")} connected you with this. ${numberWord(drawn)} ${drawn === 1 ? "is" : "are"} in the drawing.`;
}

/** Pure. */
export function buildMeResearch(input: { facts: ResearchFacts; answer: RecordAnswer; /** Whose pages its links lead to. */ token?: string }): MeResearch {
  const { facts } = input.facts;
  const { directions, learned, waiting, cadence, office } = buildOwn(input.facts);
  const own = { directions, learned, waiting, cadence, office };
  if (input.answer.state !== "ready") {
    const missing = input.answer.state === "not_in_atlas";
    return {
      office,
      lead: missing ? "Your papers, grants and studies are not here yet." : "Your record could not be read just now.",
      asOf: null,
      none: missing ? `Prospera has no research record for you yet. ${office} can ask for you to be added. What you say below about where you are headed is kept all the same.` : "Please try again in a little while. Nothing about your record has changed.",
      record: null,
      own,
    };
  }

  const view = buildResearch({ id: "me", name: facts.person.name, today: facts.today, record: withProfileColors(input.answer.record) });
  // The cards of their own page, in its order, that a record of theirs is cited for.
  const cards = orderCards(facts.cards).slice(0, MAX_CARDS).filter((c) => c.cited.length > 0);
  const listed: ListedNotice[] = cards.map((c) => ({ opportunityId: c.opportunityId, title: c.notice.title, href: opportunityPath(input.token ?? OWN_ACCOUNT, c.opportunityId), pmids: c.numbers?.pmids ?? [], awards: c.numbers?.awards ?? [], trials: c.numbers?.trials ?? [] }));
  const career = buildCareer({ research: view, listed, offered: cards.map((c) => c.opportunityId), firstName: facts.person.name, today: facts.today, you: true });

  const all = buildPapers({ research: view, listed, firstName: "You" });
  // The office's list also offers the newest paper in each theme to read. A person does not need telling which of their papers is new.
  const first = all.first.filter((p) => !p.recent);
  const papers: PapersView = { ...all, first, counts: { ...all.counts, first: first.length }, firstLine: "The papers that connected you with something on your page.", line: all.rows.length ? all.line : "No paper of yours is on file." };

  const counted = papers.rows.filter((p) => !p.note);
  const dated = counted.flatMap((p) => (p.year ? [p.year] : []));
  const years: [number, number] | null = dated.length ? [Math.min(...dated), Math.max(...dated)] : null;
  const since = Number(facts.today.slice(0, 4)) - HEADING_RECENT_YEARS;
  const supports = supportsByPaper(listed);
  const themes = view.research.rows.map((t): MeTheme => {
    const mine = counted.filter((p) => p.themeK === t.k);
    const bars = years ? Array.from({ length: years[1] - years[0] + 1 }, (_, i) => mine.filter((p) => p.year === years[0] + i).length) : [];
    const open = new Map<string, Support>();
    for (const p of mine) for (const s of supports.get(p.pmid) ?? []) open.set(s.opportunityId, s);
    // In the page's own order.
    const named = listed.flatMap((l) => open.get(l.opportunityId) ?? []);
    return { k: t.k, name: t.name, rgb: t.rgb, papers: t.papers, line: `${mine.filter((p) => (p.year ?? 0) >= since).length} since ${since} · you led ${t.led}`, bars, open: named.slice(0, THEME_NAMED), more: Math.max(0, named.length - THEME_NAMED) };
  });

  const grants = view.grants.rows?.length ?? 0;
  const trials = view.trials.rows?.length ?? 0;
  const held = [counted.length ? countOf(counted.length, "paper") : null, grants ? countOf(grants, "grant") : null, trials ? countOf(trials, "study", "studies") : null].filter((s): s is string => s != null);
  const against = career.mode === "drawing" ? cards.map((c): MeAgainst => ({ id: c.opportunityId, title: c.notice.title, href: opportunityPath(input.token ?? OWN_ACCOUNT, c.opportunityId), said: litWords(c.cited.length, career.lit[c.opportunityId]?.length ?? 0) })) : [];
  return {
    office,
    lead: held.length ? `${list(held)}.${against.length ? " Read them against an opportunity to see what connected you with it." : ""}` : "No paper, grant or study of yours is on file.",
    asOf: input.answer.record.asOf ? shortDate(input.answer.record.asOf, facts.today) : null,
    none: null,
    record: { career, papers, themes, years, against, ring: { seed: view.fingerprint.seed, themes: view.fingerprint.themes.map((t) => ({ name: t.name, rgb: t.rgb, ...(t.other ? { other: true } : {}) })) } },
    own,
  };
}
