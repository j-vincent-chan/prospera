/**
 * My research in the Investigator view (investigator plan, step
 * 6): the person's own record, read against their own opportunities. Pure.
 *
 *   - It is laid out as the office's profile of the person is, in four
 *     sections: Overview, Research, Funding and trials, and Connections.
 *     The profile's fifth, Opportunities, is the person's own Opportunities
 *     page here.
 *   - The career line, the themes, the papers, the funding chart and the
 *     tables are built by the same rules as that profile (`people/career.ts`,
 *     `people/papers.ts`, `people/funding.ts`, `people/direction.ts`), from
 *     the same record, so both show the same counts. Only the words differ:
 *     here they speak to the person. What the profile says to the office
 *     alone (its reading, what to ask, who else is in range) is not built.
 *   - Reading the record against an opportunity lights up the records a
 *     match cites, found by PubMed, NIH or registry number and never by
 *     title. Which records those are was decided when the match was made,
 *     and is stored. Overview does this (`me-overview.ts`).
 *   - Directions, what their answers changed and the brief are the older
 *     page's own (`research.ts`).
 *
 * As everywhere on the investigator's side: no tier, no score, no gap, no
 * reason, and nobody else's name.
 */
import type { FingerprintPerson } from "@/lib/orbit/atlas/geometry";
import { countOf, shortDate } from "@/lib/orbit/dates";
import { buildMeOverview, type MeOverview } from "@/lib/orbit/investigator/me-overview";
import { MAX_CARDS, orderCards } from "@/lib/orbit/investigator/model";
import { buildResearch as buildOwn, type ResearchFacts, type ResearchPage } from "@/lib/orbit/investigator/research";
import { opportunityPath, OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import { buildCareer, type CareerView } from "@/lib/orbit/people/career";
import { buildDirection, type DirectionView } from "@/lib/orbit/people/direction";
import { buildFunding, type FundingView } from "@/lib/orbit/people/funding";
import { ownFunding } from "@/lib/orbit/people/profile";
import { buildPapers, type ListedNotice, type PapersView } from "@/lib/orbit/people/papers";
import { withProfileColors } from "@/lib/orbit/people/profile-colors";
import { buildResearch, type ResearchRecord, type ResearchView } from "@/lib/orbit/people/research";

export type RecordAnswer = { state: "ready"; record: ResearchRecord } | { state: "not_in_atlas" } | { state: "unavailable" };

export type MeResearch = {
  /** Their name, as the heading of their own page. */
  name: string;
  office: string;
  /** "86 papers, 2 grants and 1 study." */
  lead: string;
  /** When Atlas last built the record: "Dec 18". */
  asOf: string | null;
  /** Said in place of the record where there is none to show. */
  none: string | null;
  record: {
    /** Under the heading: "PhD", "Professor · Medicine", their UCSF profile, and the paragraph about their work with where it is from. */
    who: { degrees: string | null; roleLine: string | null; profileUrl: string | null; brief: { text: string; from: string } | null };
    /** What Overview leads with, and the records behind each opportunity (`me-overview.ts`). */
    overview: MeOverview;
    career: CareerView;
    /** Null where there is too little to compare. */
    direction: DirectionView | null;
    background: Pick<ResearchView["summary"], "education" | "worksOn">;
    themes: ResearchView["research"];
    fingerprint: FingerprintPerson;
    papers: PapersView;
    funding: FundingView;
  } | null;
  own: Pick<ResearchPage, "directions" | "learned" | "waiting" | "cadence" | "office">;
};

const list = (a: readonly string[]): string => (a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : (a[0] ?? ""));

/** Pure. */
export function buildMeResearch(input: { facts: ResearchFacts; answer: RecordAnswer; /** Whose pages its links lead to. */ token?: string; /** Their record can be corrected in its sections (`record/on.ts`). */ fix?: boolean; /** The grant numbers each of their papers acknowledges, by PubMed number, where Overview has read them (`grant-themes-load.ts`). */ acknowledged?: ReadonlyMap<string, readonly string[]> | null }): MeResearch {
  const { facts } = input.facts;
  const { directions, learned, waiting, cadence, office } = buildOwn(input.facts);
  const own = { directions, learned, waiting, cadence, office };
  if (input.answer.state !== "ready") {
    const missing = input.answer.state === "not_in_atlas";
    return {
      name: facts.person.name,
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
  const money = ownFunding(view.grants.rows, facts.today);
  const funding = buildFunding({ research: view, listed, firstName: facts.person.name, today: facts.today, funding: money, you: true });
  const direction = buildDirection({ research: view, firstName: facts.person.name, today: facts.today, you: true });
  const accepted = view.research.who.all > 0;
  const themes: ResearchView["research"] = { ...view.research, ...(accepted ? {} : { sentence: "No paper of yours is on file, so there is nothing to group into themes." }), alt: "Your fingerprint. Each theme is a slice of the circle and each ring a year, oldest at the centre. The themes list gives the same information in text." };
  const brief = view.summary.overview;

  const grants = view.grants.rows?.length ?? 0;
  const trials = view.trials.rows?.length ?? 0;
  const held = [counted.length ? countOf(counted.length, "paper") : null, grants ? countOf(grants, "grant") : null, trials ? countOf(trials, "study", "studies") : null].filter((s): s is string => s != null);
  return {
    name: facts.person.name,
    office,
    lead: held.length ? `${list(held)}.` : "No paper, grant or study of yours is on file.",
    asOf: input.answer.record.asOf ? shortDate(input.answer.record.asOf, facts.today) : null,
    none: null,
    record: {
      who: { degrees: view.degrees, roleLine: view.roleLine, profileUrl: view.profileUrl, brief: brief ? { text: brief.text, from: brief.from.replace("their", "your") } : null },
      overview: buildMeOverview({ token: input.token ?? OWN_ACCOUNT, today: facts.today, office, cards, career, papers: papers.rows, grants: view.grants.rows, trials: view.trials.rows, funding: money, waiting: waiting.rows.length + waiting.more, fix: input.fix ?? false, acknowledged: input.acknowledged ?? null }),
      career,
      direction,
      background: { education: view.summary.education, worksOn: view.summary.worksOn },
      themes,
      fingerprint: view.fingerprint,
      papers,
      funding,
    },
    own,
  };
}
