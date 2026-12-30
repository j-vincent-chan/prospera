/**
 * The redesigned investigator profile: its sections, its header, "Prospera's
 * reading" and the key facts (profile spec, sections 1 to 4). Pure: the
 * person's page and research record in, words out. No Supabase, no clock.
 *
 * Every sentence here is worked out from stored records by a rule in this
 * file, or is stored text shown as it is. No model writes anything for this
 * page. Three things follow from that:
 *
 *   - a sentence is only as strong as the record. "Most of them" is said
 *     only of more than half; "both" only of two; a date only where one is
 *     on record;
 *   - "not loaded" is never read as "none". Where the awards are not loaded,
 *     or the person is not in Atlas, nothing is said about their funding;
 *   - nobody's gender is known, so the person is their first name, or
 *     "their".
 *
 * Whether a person's own grants are ending is asked of the funding runway
 * (`fundingRunway`), so this page, the People list and the Funding section
 * can never disagree about it.
 */
import { fill, type Reading } from "@/lib/fit/v3/reader";
import { calendarDaysBetween, workingDaysBetween, type HolidayCalendar } from "@/lib/orbit/dates";
import { awardTypesOf, sharedAward } from "@/lib/orbit/people/award-kind";
import type { PersonPage } from "@/lib/orbit/people/model";
import { nextRenewalDate } from "@/lib/orbit/people/nih-dates";
import { BRIEF_SENTENCES, CLOSE_FIT_WORKING_DAYS, FACT_MONTHS, RENEWABLE_TYPES, RENEWAL_WINDOW_MONTHS, SOON_DAYS } from "@/lib/orbit/people/profile-rules";
import { ACTIVE_TRIAL, fundingRunway, nextR01Date, type GrantRow, type ResearchView, type Runway, type TrialRow } from "@/lib/orbit/people/research";

// ---------------------------------------------------------------------------
// Sections and addresses (spec section 1)
// ---------------------------------------------------------------------------

export const PROFILE_TABS = [
  ["overview", "Overview"],
  ["opportunities", "Opportunities"],
  ["research", "Research"],
  ["funding", "Funding and trials"],
  ["connections", "Connections"],
] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number][0];

/** The addresses of the seven-tab page, and where each leads now. */
const OLD_TABS: Readonly<Record<string, ProfileTab>> = { summary: "overview", recommendations: "opportunities", papers: "research", grants: "funding", trials: "funding" };

/** Pure. The section an address names, old addresses included; Overview for anything else. */
export function profileTabOf(value: string | string[] | null | undefined): ProfileTab {
  const v = Array.isArray(value) ? value[0] : value;
  if (!v) return "overview";
  return PROFILE_TABS.find(([id]) => id === v)?.[0] ?? OLD_TABS[v] ?? "overview";
}

/** Pure. What `?tab=` holds for a section: nothing for Overview. */
export const profileTabParam = (tab: ProfileTab): string | null => (tab === "overview" ? null : tab);

/** Pure. Where a key moves the tab list: the arrows go round, Home and End jump. Null for any other key. */
export function tabAfterKey(current: ProfileTab, key: string): ProfileTab | null {
  const ids = PROFILE_TABS.map(([id]) => id);
  const at = ids.indexOf(current);
  if (key === "ArrowRight") return ids[(at + 1) % ids.length]!;
  if (key === "ArrowLeft") return ids[(at - 1 + ids.length) % ids.length]!;
  if (key === "Home") return ids[0]!;
  if (key === "End") return ids[ids.length - 1]!;
  return null;
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const NUMBER = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"] as const;

const yearOf = (iso: string): number => Number(iso.slice(0, 4));
const monthOf = (iso: string): number => Number(iso.slice(5, 7)) - 1;
const dayOf = (iso: string): number => Number(iso.slice(8, 10));
const isDay = (s: string | null | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}/.test(s);

/** "March 31". */
const monthDay = (iso: string): string => `${LONG[monthOf(iso)] ?? ""} ${dayOf(iso)}`;
/** "March 31, 2027". */
const fullDay = (iso: string): string => `${monthDay(iso)}, ${yearOf(iso)}`;
/** "June 2026". */
const monthYear = (iso: string): string => `${LONG[monthOf(iso)] ?? ""} ${yearOf(iso)}`;
/** "Mar 5". */
const shortDay = (iso: string): string => `${SHORT[monthOf(iso)] ?? ""} ${dayOf(iso)}`;
/** A day in a sentence: the year is said only when it is not this year. */
const dayIn = (iso: string, today: string): string => (yearOf(iso) === yearOf(today) ? monthDay(iso) : fullDay(iso));

const listOf = (a: readonly string[]): string => (a.length > 2 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a.join(" and "));
const numberWord = (n: number): string => NUMBER[n] ?? String(n);
const plural = (n: number, one: string, many = `${one}s`): string => (n === 1 ? one : many);

/** "March 31 and May 31, 2027" when the year is shared; each day with its own year when it is not. */
function daysWords(days: readonly string[]): string {
  const shared = days.every((d) => yearOf(d) === yearOf(days[0]!));
  return listOf(days.map((d, i) => (shared && i < days.length - 1 ? monthDay(d) : fullDay(d))));
}

/** Whole months from one day to a later one, as the funding runway counts them. */
export function wholeMonths(today: string, end: string): number {
  return Math.max(0, (yearOf(end) - yearOf(today)) * 12 + (monthOf(end) - monthOf(today)) - (dayOf(end) < dayOf(today) ? 1 : 0));
}

/**
 * The months some awards end in, at most `FACT_MONTHS` of them, then "and
 * later". A month within a year of today stands alone ("Mar"); one further
 * off carries its year ("Mar 2029"), so it is never taken for this spring.
 */
function endMonths(ends: readonly string[], today: string, names: readonly string[]): string {
  const seen: string[] = [];
  for (const e of ends) {
    const word = calendarDaysBetween(today, e) < SOON_DAYS ? names[monthOf(e)]! : `${names[monthOf(e)]} ${yearOf(e)}`;
    if (!seen.includes(word)) seen.push(word);
  }
  if (seen.length > FACT_MONTHS) return `${seen.slice(0, FACT_MONTHS).join(", ")} and later`;
  return listOf(seen);
}

/** The first sentences of a stored paragraph. A full stop inside an abbreviation is not an end unless a capital follows it. */
export function firstSentences(text: string, most: number): string {
  const t = text.trim().replace(/\s+/g, " ");
  const ends = Array.from(t.matchAll(/[.!?](?=\s+["“‘(]?[A-Z0-9]|$)/g)).map((m) => m.index! + 1);
  if (ends.length <= most) return t;
  return t.slice(0, ends[most - 1]).trim();
}

/** The first question in a stored line of one or two. */
const firstQuestion = (text: string): string | null => /^.*?\?/.exec(text.trim())?.[0]?.trim() || text.trim() || null;

// ---------------------------------------------------------------------------
// A person's own funding
// ---------------------------------------------------------------------------

export type OwnAward = { key: string; title: string; types: string[]; end: string };

/** What is read of an award to say whose it is and when it ends. */
export type AwardFacts = Pick<GrantRow, "key" | "title" | "number" | "status" | "end" | "counted">;

export type OwnFunding = {
  /** False: the awards are not loaded, or there is no research record at all. Nothing is then said about funding. */
  loaded: boolean;
  /** The person's own awards still running, the first to end first. */
  running: OwnAward[];
  /** Those of them that renew on NIH's R01 cycle and end inside the renewal window. */
  renewable: OwnAward[];
  /** The own award that ended last, when none is running. Null where the record holds none with a date. */
  last: { title: string; types: string[]; end: string } | null;
  /** The record holds an award of their own, running or not. */
  anyOwn: boolean;
  /** Shared programs still running, the first to end first. */
  shared: Array<{ key: string; title: string; end: string | null }>;
  runway: Runway;
  /** Every own grant ends inside the renewal window. */
  ending: boolean;
  /** No grant of their own is running. */
  none: boolean;
};

/**
 * Pure. What the awards on record say about a person's own funding. "Still
 * running" is the funding runway's rule: an award the record calls ended is
 * not running whatever its last date says, and one whose end date has passed
 * is not running whatever its status says.
 */
export function ownFunding(grants: readonly AwardFacts[] | null, today: string): OwnFunding {
  const runway = fundingRunway(grants, today);
  if (grants == null) return { loaded: false, running: [], renewable: [], last: null, anyOwn: false, shared: [], runway, ending: false, none: false };
  const own = grants.filter((g) => !sharedAward(g));
  const award = (g: AwardFacts): OwnAward => ({ key: g.key, title: g.title, types: awardTypesOf(g.number), end: g.end!.slice(0, 10) });
  const dated = own.filter((g) => isDay(g.end));
  const running = dated.filter((g) => g.status !== "ended" && g.end!.slice(0, 10) >= today).map(award).sort((a, b) => a.end.localeCompare(b.end) || a.title.localeCompare(b.title));
  const ended = dated.map(award).sort((a, b) => b.end.localeCompare(a.end))[0];
  const shared = grants
    .filter((g) => sharedAward(g) && g.status !== "ended" && (g.end == null ? g.status === "active" : g.end.slice(0, 10) >= today))
    .map((g) => ({ key: g.key, title: g.title, end: isDay(g.end) ? g.end.slice(0, 10) : null }))
    .sort((a, b) => (a.end ?? "9999").localeCompare(b.end ?? "9999") || a.title.localeCompare(b.title));
  const ending = runway.months != null && runway.months <= RENEWAL_WINDOW_MONTHS && running.length > 0;
  return {
    loaded: true,
    running,
    renewable: running.filter((g) => g.types.some((t) => RENEWABLE_TYPES.has(t)) && wholeMonths(today, g.end) <= RENEWAL_WINDOW_MONTHS),
    last: running.length || !ended ? null : { title: ended.title, types: ended.types, end: ended.end },
    anyOwn: own.length > 0,
    shared,
    runway,
    ending,
    none: runway.months == null && runway.tone === "critical",
  };
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

export type ProfileFacts = {
  page: PersonPage;
  /** Null: there is no research record to read, and `missing` says why. */
  research: ResearchView | null;
  missing?: "not_in_atlas" | "unavailable";
  today: string;
  /** The team's holiday list, for working days. */
  calendar: HolidayCalendar;
  /** Stored plain-English readings that may be shown, by notice. Each was checked against the answer it was written from. */
  readings: ReadonlyMap<string, Reading>;
  /** How many notices were read against this person's record. Null where that could not be counted. */
  read: number | null;
};

export type ReadingRule = 1 | 2 | 3 | 4 | 5 | 6;

export type KeyFact = {
  id: "ends" | "renewal" | "papers" | "studies" | "notices";
  label: string;
  value: string;
  /** A date or a number, set large. Words such as "Not loaded yet" are set smaller. */
  big: boolean;
  /** Gold: a grant of their own ends within a year. */
  gold: boolean;
  sub: string | null;
  /** The section it opens. */
  tab: ProfileTab;
};

export type ProfileView = {
  firstName: string;
  header: {
    degrees: string | null;
    roleLine: string;
    communities: string[];
    /** The first sentences of the stored brief, and whose words they are. Null: none is stored, and the space is left out. */
    brief: { text: string; from: string } | null;
    profileUrl: string | null;
    /** The notice "Write to …" opens the composer for. Null: there is none to write about, or the person is marked do not contact. */
    write: { opportunityId: string; label: string; about: string } | null;
    raise: string;
    doNotContact: boolean;
    /** One line for the smaller header on every section but Overview. */
    compact: string | null;
    compactGold: boolean;
  };
  reading: {
    rule: ReadingRule;
    headline: string;
    why: string;
    bringsLabel: string;
    brings: string | null;
    ask: string | null;
  };
  facts: KeyFact[];
  /** Why there is no research record, where there is none. */
  noRecord: string | null;
};

/** What stands where a person has no research record on the page. */
export const NO_RECORD = {
  not_in_atlas: (name: string) => `${name} is not in Atlas yet, so there is no research record to show. Prospera shows the papers, themes, awards and trials that Atlas holds, and keeps none of its own.`,
  unavailable: () => "Prospera’s copy of Atlas could not be read just now, so the research record is not shown. Try again shortly.",
} as const;

/** The question that stands under "Ask first" when a renewal is the subject. */
export const RENEWAL_QUESTION = "Is a renewal already with NIH? The public record would not show one under review.";

const WAITING = new Set(["question", "interested"]);

/** A registry role that names the person as the one in charge of the study. */
const LEADS = /principal[\s_-]*investigator|study[\s_-]*chair|study[\s_-]*director/i;
/** Pure. Whether the registry lists the person as leading a study: its principal investigator, chair or director, and not a sub-investigator. */
export const leadsTrial = (t: Pick<TrialRow, "role">): boolean => !!t.role && LEADS.test(t.role) && !/\bsub\b|sub[\s_-]*investigator/i.test(t.role);

/** "Two R01s" · "One R01" · "Two grants" where the types differ or are not on record. */
function ownCount(running: readonly OwnAward[]): string {
  const types = new Set(running.flatMap((g) => (g.types.length === 1 ? g.types : ["?"])));
  const type = types.size === 1 ? Array.from(types)[0]! : "?";
  const n = numberWord(running.length);
  return type === "?" ? `${n} ${plural(running.length, "grant")}` : `${n} ${type}${running.length === 1 ? "" : "s"}`;
}

/** Who a sentence about funding is about: the person by first name, or "you" on their own page. */
type Who = { /** "Maya" · "you". */ name: string; /** "Maya’s" · "your". */ whose: string; /** "helps" · "help". */ helps: string; /** "their" · "your". */ their: string };
const whoOf = (first: string, you = false): Who => (you ? { name: "you", whose: "your", helps: "help", their: "your" } : { name: first, whose: `${first}’s`, helps: "helps", their: "their" });
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** "Programs Maya helps run last to 2031 and 2033." Null when no shared program is running. */
function sharedLine(w: Who, shared: OwnFunding["shared"]): string | null {
  if (!shared.length) return null;
  const years = Array.from(new Set(shared.map((s) => s.end).filter(isDay).map((e) => String(yearOf(e)))));
  const one = shared.length === 1;
  if (!years.length) return `${one ? "A program" : "Programs"} ${w.name} ${w.helps} run ${one ? "is" : "are"} still running.`;
  return `${one ? "A program" : "Programs"} ${w.name} ${w.helps} run ${one ? "lasts" : "last"} to ${years.length > FACT_MONTHS ? `${years.slice(0, FACT_MONTHS).join(", ")} and later` : listOf(years)}.`;
}

/** "within 9 months" for an end eight whole months and some days away. */
const withinMonths = (today: string, end: string): string => {
  const months = wholeMonths(today, end) + 1;
  return months <= 1 ? "within a month" : `within ${months} months`;
};

/** Rules 2 and 3: when the person's own grants end, with the dates named. "Both" is said only of two. */
function endingSentence(w: Who, running: readonly OwnAward[], today: string): string {
  const ends = running.map((g) => g.end);
  const last = ends[ends.length - 1]!;
  const span = withinMonths(today, last);
  if (running.length === 1) return `The grant that pays for ${w.whose} own research ends ${span}, on ${fullDay(last)}.`;
  if (running.length === 2) return `Both grants that pay for ${w.whose} own research end ${span}, on ${daysWords(ends)}.`;
  return `All ${numberWord(running.length).toLowerCase()} grants that pay for ${w.whose} own research end ${span}. The first ends on ${fullDay(ends[0]!)} and the last on ${fullDay(last)}.`;
}

/** Rule 4: the last own grant and when it ended, and any shared program still running. */
function noneSentence(w: Who, funding: OwnFunding): string {
  const last = funding.last;
  const type = last?.types.length === 1 ? `the ${last.types[0]} ` : "";
  const own = last ? `The last grant of ${w.whose} own, ${type}“${last.title}”, ended in ${monthYear(last.end)}.` : funding.anyOwn ? `Every NIH grant of ${w.whose} own on record has ended.` : `No NIH grant of ${w.whose} own is on record.`;
  if (!funding.shared.length) return own;
  const n = funding.shared.length;
  const to = funding.shared.map((s) => s.end).filter(isDay).sort().pop();
  return `${own} ${numberWord(n)} shared ${plural(n, "program")} ${w.name} ${w.helps} run ${n === 1 ? "is" : "are"} still running${to ? `, ${n === 1 ? "" : "the last "}to ${monthYear(to)}` : ""}.`;
}

/** Rule 6: when their own grants end, or that the record does not say. */
function quietSentence(w: Who, funding: OwnFunding, missing: ProfileFacts["missing"] | "none"): string {
  const first = w.name;
  if (missing === "not_in_atlas") return `${first} is not in Atlas yet, so there is no record of when their own grants end.`;
  if (missing === "unavailable") return "Prospera’s copy of Atlas could not be read just now, so it cannot say when their own grants end.";
  if (!funding.loaded) return `NIH awards are not loaded yet for ${first}, so the record does not say when ${w.their} own grants end.`;
  const last = funding.running[funding.running.length - 1];
  if (last) return `${capital(w.whose)} own grants run to ${monthYear(last.end)}.`;
  return `An NIH grant of ${w.whose} own is active, and the record does not say when it ends.`;
}

/**
 * Pure. When a person's own grants end, in the reading's own sentences, and
 * what is said of the programs they help run. The Funding section says
 * these, so it and "Prospera's reading" are one rule and cannot disagree.
 * `shared` is null where the first sentence already names the programs, or
 * none is running.
 */
export function ownFundingWords(first: string, funding: OwnFunding, today: string, /** The page is the person's own: the words speak to them. */ you = false): { own: string; shared: string | null } {
  const w = whoOf(first, you);
  if (funding.ending) return { own: endingSentence(w, funding.running, today), shared: sharedLine(w, funding.shared) };
  if (funding.loaded && funding.none) return { own: noneSentence(w, funding), shared: null };
  return { own: quietSentence(w, funding, "none"), shared: sharedLine(w, funding.shared) };
}

/** "What they bring" with no reading to draw on: how much of the record the person led, and its largest theme. Null with no counted paper. */
export function recordSentence(research: ResearchView | null): string | null {
  if (!research) return null;
  const counted = research.papers.rows.filter((p) => !p.note);
  const m = counted.length;
  if (!m) return null;
  const led = counted.filter((p) => p.led).length;
  const head = `Led ${led ? led.toLocaleString("en-US") : "none"} of ${m.toLocaleString("en-US")} ${plural(m, "paper")}`;
  const largest = research.research.rows.filter((r) => !r.other).sort((a, b) => b.papers - a.papers)[0];
  if (!largest || m === 1) return `${head}.`;
  // "Most" is said only of more than half.
  return largest.papers * 2 > m ? `${head}, most of them in the theme “${largest.name}”.` : `${head}. The largest theme is “${largest.name}”.`;
}

/** Pure. The redesigned profile's header, reading and key facts. */
export function buildProfile(facts: ProfileFacts): ProfileView {
  const { page, research, today } = facts;
  const first = page.firstName;
  const missing = research ? "none" : (facts.missing ?? "not_in_atlas");
  const funding = ownFunding(research ? research.grants.rows : null, today);
  const open = page.open.rows;

  // ---- The reading: the first rule that applies.
  const waiting = [...open.filter((r) => WAITING.has(r.state))].sort((a, b) => (b.repliedOn ?? "").localeCompare(a.repliedOn ?? ""))[0] ?? null;
  const renewals = funding.ending && funding.renewable.length > 0;
  const closeFit = [...open.filter((r) => r.tier === "close_fit" && r.due != null && r.working != null && r.working <= CLOSE_FIT_WORKING_DAYS && !r.short)].sort((a, b) => a.due!.localeCompare(b.due!))[0] ?? null;

  let rule: ReadingRule;
  let headline: string;
  let why: string;
  let compact: string | null;
  if (waiting) {
    rule = 1;
    headline = `${first} is waiting to hear from you`;
    why = waiting.repliedOn ? `${first} answered about “${waiting.title}” on ${dayIn(waiting.repliedOn, today)}.` : `${first} answered about “${waiting.title}”. The day was not recorded.`;
    compact = `${first} is waiting to hear from you about “${waiting.title}”.`;
  } else if (funding.ending) {
    rule = renewals ? 2 : 3;
    headline = renewals ? "A good time to talk about renewals" : "A good time to ask what comes next";
    why = endingSentence(whoOf(first), funding.running, today);
    compact = `${first}’s own grants end in ${endMonths(funding.running.map((g) => g.end), today, LONG)}.`;
  } else if (funding.loaded && funding.none) {
    rule = 4;
    headline = "No grant of their own is running";
    why = noneSentence(whoOf(first), funding);
    compact = `No grant of ${first}’s own is running.`;
  } else if (closeFit) {
    rule = 5;
    headline = "A close fit is coming up";
    why = `“${closeFit.title}” is due on ${dayIn(closeFit.due!, today)}, with ${closeFit.working} working ${plural(closeFit.working!, "day")} left.`;
    compact = `A close fit is due on ${dayIn(closeFit.due!, today)}.`;
  } else {
    rule = 6;
    headline = "Nothing is urgent right now";
    why = quietSentence(whoOf(first), funding, missing);
    compact = funding.running.length ? why : null;
  }

  // "What they bring" and "Ask first" come from the first suggestion, in the list's order, that has a reading that may be shown.
  const read = open.map((r) => facts.readings.get(r.opportunityId)).find((r): r is Reading => r != null);
  const told = read ? fill(read, { name: page.name, first }) : null;
  const reason = told?.reasons[0];
  const brings = reason ? `${reason.head.replace(/[.!?]+$/, "")}. ${firstSentences(reason.text, 1)}` : recordSentence(research);
  const ask = rule === 2 ? RENEWAL_QUESTION : told?.ask_first.trim() ? firstQuestion(told.ask_first) : null;

  // ---- The header.
  const overview = research?.summary.overview ?? null;
  const target = page.doNotContact ? null : ((waiting?.canWrite ? waiting : null) ?? open.find((r) => r.canWrite) ?? null);
  const degrees = research ? research.degrees : page.heading.startsWith(`${page.name}, `) ? page.heading.slice(page.name.length + 2) : null;

  return {
    firstName: first,
    header: {
      degrees,
      roleLine: research?.roleLine ?? page.overline,
      // The header names the communities. The counts that follow them on the older page are the key facts here.
      communities: page.meta.filter((m) => !/^\d|^No /.test(m)),
      brief: overview ? { text: firstSentences(overview.text, BRIEF_SENTENCES), from: overview.from } : null,
      profileUrl: research?.profileUrl ?? null,
      write: target ? { opportunityId: target.opportunityId, label: `Write to ${first}`, about: target.title } : null,
      raise: `See what to raise with ${first}`,
      doNotContact: page.doNotContact,
      compact,
      compactGold: rule === 2 || rule === 3 || rule === 4,
    },
    reading: { rule, headline, why, bringsLabel: `What ${first} brings`, brings, ask },
    facts: keyFacts(facts, funding, missing),
    noRecord: missing === "none" ? null : NO_RECORD[missing](page.name),
  };
}

// ---------------------------------------------------------------------------
// Key facts (spec section 4)
// ---------------------------------------------------------------------------

/** What stands for a fact Atlas would hold, where there is no research record. */
const UNREAD = { not_in_atlas: "Not in Atlas yet", unavailable: "Could not be read" } as const;

function keyFacts(facts: ProfileFacts, funding: OwnFunding, missing: "none" | "not_in_atlas" | "unavailable"): KeyFact[] {
  const { page, research, today } = facts;
  const first = page.firstName;
  const word = (value: string, sub: string | null = null) => ({ value, big: false, gold: false, sub });

  // 1. When their own grants end.
  const shared = sharedLine(whoOf(first), funding.shared);
  const ends = ((): Pick<KeyFact, "value" | "big" | "gold" | "sub"> => {
    if (missing !== "none") return word(UNREAD[missing]);
    if (!funding.loaded) return word("Not loaded yet", "NIH awards are not loaded yet. That is not the same as having none.");
    if (funding.running.length) {
      return { value: endMonths(funding.running.map((g) => g.end), today, SHORT), big: true, gold: calendarDaysBetween(today, funding.running[0]!.end) < SOON_DAYS, sub: [`${ownCount(funding.running)}.`, shared].filter(Boolean).join(" ") };
    }
    if (funding.none) return word("None running", [funding.last ? `The last one ended in ${monthYear(funding.last.end)}.` : funding.anyOwn ? "Every one on record has ended." : "None on record.", shared].filter(Boolean).join(" "));
    return word("No end date on record", shared);
  })();

  // 2. The next renewal date, only where there is something to renew on the R01 cycle. Otherwise the next date for a new R01.
  const renewing = funding.renewable.length > 0;
  const date = renewing ? nextRenewalDate(today) : nextR01Date(today);
  const days = calendarDaysBetween(today, date);
  const working = workingDaysBetween(today, date, facts.calendar);

  // 3. Papers.
  const counted = research?.papers.rows.filter((p) => !p.note) ?? [];
  const led = counted.filter((p) => p.led).length;

  // 4. Studies.
  const trials = research?.trials.rows ?? null;
  const studies = ((): Pick<KeyFact, "value" | "big" | "gold" | "sub"> => {
    if (missing !== "none") return word(UNREAD[missing]);
    if (trials == null) return word("Not loaded yet", "Clinical trials are not loaded yet. That is not the same as having none.");
    if (!trials.length) return word("None on record");
    const mine = trials.filter(leadsTrial);
    const pool = mine.length ? mine : trials;
    const running = pool.filter((t) => t.status != null && ACTIVE_TRIAL.has(t.status)).length;
    const still = `${running ? numberWord(running) : "None"} still running.`;
    return mine.length ? { value: `${mine.length} led`, big: true, gold: false, sub: `Listed as the lead investigator. ${still}` } : { value: String(trials.length), big: true, gold: false, sub: `Not listed as the lead investigator. ${still}` };
  })();

  // 5. Notices worth a look.
  const readLine = facts.read != null ? `Of ${facts.read.toLocaleString("en-US")} read against ${first}’s record.` : null;
  const notices = page.matching === "not_set_up" ? word("Not counted", "Matching is not set up for this team.") : page.matching === "unavailable" ? word("Not counted", "The assessments could not be read just now.") : page.open.rows.length ? { value: String(page.open.rows.length), big: true, gold: false, sub: readLine } : word("None right now", readLine);

  return [
    { id: "ends", label: `${first}’s own grants end`, tab: "funding", ...ends },
    { id: "renewal", label: renewing ? "Next renewal date" : "Next new R01 date", tab: "funding", value: shortDay(date), big: true, gold: false, sub: days === 0 ? "Today." : `${days} ${plural(days, "day")} away, ${working} of them working.` },
    { id: "papers", label: "Papers", tab: "research", ...(missing !== "none" ? word(UNREAD[missing]) : counted.length ? { value: counted.length.toLocaleString("en-US"), big: true, gold: false, sub: `${first} led ${led ? led.toLocaleString("en-US") : "none"}, as first, senior or only author.` } : word("None on record")) },
    { id: "studies", label: "Studies", tab: "funding", ...studies },
    { id: "notices", label: "Notices worth a look", tab: "opportunities", ...notices },
  ];
}
