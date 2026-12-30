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
import { calendarDaysBetween, countOf, shortDate } from "@/lib/orbit/dates";
import { MAX_CARDS, orderCards } from "@/lib/orbit/investigator/model";
import type { MeTab } from "@/lib/orbit/investigator/me-tabs";
import { buildResearch as buildOwn, type ResearchFacts, type ResearchPage } from "@/lib/orbit/investigator/research";
import { opportunityPath, OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import { buildCareer, type CareerView } from "@/lib/orbit/people/career";
import { buildDirection, type DirectionView } from "@/lib/orbit/people/direction";
import { buildFunding, type FundingView } from "@/lib/orbit/people/funding";
import { ownFunding } from "@/lib/orbit/people/profile";
import { buildPapers, type ListedNotice, type PapersView } from "@/lib/orbit/people/papers";
import { withProfileColors } from "@/lib/orbit/people/profile-colors";
import { buildResearch, type ResearchRecord, type ResearchView } from "@/lib/orbit/people/research";
import { numberWord } from "@/lib/orbit/today-words";

export type RecordAnswer = { state: "ready"; record: ResearchRecord } | { state: "not_in_atlas" } | { state: "unavailable" };

/** One key fact on Overview. It opens the section it was counted from. */
export type MeFact = { id: string; label: string; value: string; sub: string | null; big: boolean; gold: boolean; tab: MeTab };

/** One opportunity the record can be read against. `said` is what is told when it is chosen. */
export type MeAgainst = { id: string; title: string; href: string; said: string };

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
    facts: MeFact[];
    career: CareerView;
    against: MeAgainst[];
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

const SOON_DAYS = 365;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthYear = (iso: string): string => `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""} ${iso.slice(0, 4)}`;
const list = (a: readonly string[]): string => (a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : (a[0] ?? ""));

/** "2009 to 2026" for the years the counted papers span, or null with no dated paper. */
function dated(papers: ReadonlyArray<{ year: number | null }>): string | null {
  const years = papers.flatMap((p) => (p.year ? [p.year] : []));
  if (!years.length) return null;
  const [from, to] = [Math.min(...years), Math.max(...years)];
  return from === to ? String(from) : `${from} to ${to}`;
}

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

  const last = money.running[money.running.length - 1] ?? null;
  const awards = view.grants.rows;
  const studies = view.trials.rows;
  const running = money.running.length + money.shared.length;
  const led = counted.filter((p) => p.led).length;
  const meFacts: MeFact[] = [
    { id: "papers", label: "Papers", value: counted.length.toLocaleString("en-US"), sub: dated(counted), big: true, gold: false, tab: "research" },
    { id: "led", label: "Papers you led", value: led.toLocaleString("en-US"), sub: counted.length ? "As first, senior or only author" : null, big: true, gold: false, tab: "research" },
    { id: "awards", label: "NIH awards", value: awards == null ? "Not loaded yet" : awards.length ? String(awards.length) : "None on record", sub: awards?.length ? `${running ? running : "None"} still running` : null, big: !!awards?.length, gold: false, tab: "funding" },
    { id: "runs", label: "Your own grants run to", value: !money.loaded ? "Not loaded yet" : last ? monthYear(last.end) : "None running", sub: last && money.running.length > 1 ? `The first ends ${monthYear(money.running[0]!.end)}` : null, big: !!last, gold: !!last && calendarDaysBetween(facts.today, last.end) < SOON_DAYS, tab: "funding" },
    { id: "studies", label: "Clinical studies", value: studies == null ? "Not loaded yet" : studies.length ? String(studies.length) : "None on record", sub: null, big: !!studies?.length, gold: false, tab: "funding" },
  ];

  const grants = view.grants.rows?.length ?? 0;
  const trials = view.trials.rows?.length ?? 0;
  const held = [counted.length ? countOf(counted.length, "paper") : null, grants ? countOf(grants, "grant") : null, trials ? countOf(trials, "study", "studies") : null].filter((s): s is string => s != null);
  const against = career.mode === "drawing" ? cards.map((c): MeAgainst => ({ id: c.opportunityId, title: c.notice.title, href: opportunityPath(input.token ?? OWN_ACCOUNT, c.opportunityId), said: litWords(c.cited.length, career.lit[c.opportunityId]?.length ?? 0) })) : [];
  return {
    name: facts.person.name,
    office,
    lead: held.length ? `${list(held)}.${against.length ? " Read them against an opportunity to see what connected you with it." : ""}` : "No paper, grant or study of yours is on file.",
    asOf: input.answer.record.asOf ? shortDate(input.answer.record.asOf, facts.today) : null,
    none: null,
    record: {
      who: { degrees: view.degrees, roleLine: view.roleLine, profileUrl: view.profileUrl, brief: brief ? { text: brief.text, from: brief.from.replace("their", "your") } : null },
      facts: meFacts,
      career,
      against,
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
