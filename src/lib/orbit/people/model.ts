/**
 * People, and one person (Orbit spec, sections 7 and 8). Pure: records in,
 * a page out. No Supabase, no clock.
 *
 * Orbit keeps no facts about a person. Everything here is read from records
 * the classic screens already hold: the directory, the award and publication
 * records, the assessments as the review queue lists them, and the Outreach
 * rows. The one new record is a note about a person, which the live app had
 * nowhere to keep.
 *
 * Three rules shape the wording:
 *
 *   - no row does not mean a poor fit. Prospera reads each notice against the
 *     people most likely to suit it, so "none in range" is not "nothing
 *     fits", and the page says so;
 *   - a fact that is not on file is said to be not on file. Nothing is
 *     written about a person that the records do not hold;
 *   - the list and the person's own page count "open" with the same
 *     function, so the two always agree.
 */
import type { PersonPhoto } from "@/lib/orbit/photos";
import { countOf, shortDate, type HolidayCalendar } from "@/lib/orbit/dates";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { dateFact, timingOf } from "@/lib/orbit/opportunity/model";
import { EVIDENCE_PARAM, ORBIT_LABELS, opportunityHref, personHref } from "@/lib/orbit/paths";
import { buildRing, miniRing, ringLabel, ringOmissions, ringWords, sectorLine, type MiniRing, type Ring, type RingSource } from "@/lib/orbit/ring";
import { OPEN_STATES, STATE_WORD, type OrbitState, type StoredTier } from "@/lib/orbit/state";
import { orbitTier, type OrbitTier } from "@/lib/orbit/tiers";
import { WRITE_VERB, writeStanding, type WriteMode } from "@/lib/orbit/write/mode";
import type { PursuitStage } from "@/lib/outreach/matches";
import type { RecipientStatus } from "@/lib/outreach/types";

export type PeopleMatching =
  | "ready"
  /** The team is on the legacy engine: there are no assessments to read. */
  | "not_set_up"
  /** The assessments could not be read. */
  | "unavailable";

const firstNameOf = (full: string): string => full.trim().split(/\s+/)[0] || full;
const sentence = (s: string): string => {
  const t = s.trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
};

// ---------------------------------------------------------------------------
// What is open
// ---------------------------------------------------------------------------

/** Where one person stands on one notice. A null tier is someone the office put on a notice Prospera never read against their record. */
export type PersonPair = { opportunityId: string; tier: StoredTier | null; state: OrbitState };

/** The office and the person have been in touch about the notice, and it is not finished. */
const WITH_OFFICE: readonly OrbitState[] = ["question", "interested", "address_failed", "asked", "developing", "submitted", "not_now"];

/**
 * Pure. Whether a notice is open for a person: the match is in an open
 * state, and the notice is still in the catalog and has not closed. The list
 * and the person's page both count with this.
 */
export function isOpenPair(pair: Pick<PersonPair, "state">, notice: Pick<CatalogNotice, "bucket"> | null | undefined): boolean {
  return OPEN_STATES.has(pair.state) && notice != null && notice.bucket !== "closed";
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

export type ListPerson = {
  id: string;
  name: string;
  /** Department and division, as the directory holds them. */
  role: string | null;
  /** The directory's stored subject tags. */
  works: readonly string[];
  /** The latest year in the award record; null when the record holds none. */
  lastFundedYear: number | null;
};

export type PeopleFacts = {
  community: { label: string; slug: string } | null;
  /** The directory, already narrowed to the chosen community. */
  people: readonly ListPerson[];
  matching: PeopleMatching;
  pairs: ReadonlyMap<string, readonly PersonPair[]>;
  noticeOf: (opportunityId: string) => Pick<CatalogNotice, "bucket" | "title"> | undefined;
  /** A notice's title as Outreach has it, for one the catalog no longer lists. */
  titleOf: (opportunityId: string) => string | null;
  /** False when the award records could not be read, which is not the same as holding nothing. */
  awardsRead: boolean;
  /** False when the Outreach records could not be read. */
  officeRead: boolean;
  /** False when the directory itself could not be read. */
  directoryRead?: boolean;
};

export type PeopleRow = {
  id: string;
  name: string;
  href: string;
  role: string;
  works: string;
  /** Notices open for them. Null when assessments cannot be read. */
  open: number | null;
  openWord: string;
  lastFunded: string;
  /** The one conversation that most needs the office, and how many more there are. */
  office: { title: string; href: string; state: OrbitState; stateWord: string; more: number } | null;
  officeWord: string;
  /** What the filter box searches. */
  hay: string;
};

export type PeoplePage = {
  overline: string;
  headline: string;
  /** Said once above the list when something could not be counted. */
  notes: string[];
  rows: PeopleRow[];
  /** Why the list is empty, when it is. */
  empty: string | null;
};

const officeRank = (s: OrbitState): number => {
  const i = WITH_OFFICE.indexOf(s);
  return i < 0 ? WITH_OFFICE.length : i;
};

/** Pure. The People list. */
export function buildPeople(facts: PeopleFacts): PeoplePage {
  const slug = facts.community?.slug ?? null;
  const rows: PeopleRow[] = facts.people.map((p) => {
    const pairs = facts.pairs.get(p.id) ?? [];
    const open = facts.matching === "ready" ? pairs.filter((x) => isOpenPair(x, facts.noticeOf(x.opportunityId))).length : null;
    const talks = pairs
      .filter((x) => WITH_OFFICE.includes(x.state))
      .map((x) => ({ ...x, title: facts.noticeOf(x.opportunityId)?.title ?? facts.titleOf(x.opportunityId) }))
      .filter((x): x is PersonPair & { title: string } => Boolean(x.title))
      .sort((a, b) => officeRank(a.state) - officeRank(b.state) || a.title.localeCompare(b.title));
    const first = talks[0] ?? null;
    const works = p.works.slice(0, 4).join(" · ");
    return {
      id: p.id,
      name: p.name,
      href: personHref(p.id, slug),
      role: p.role?.trim() || "Department not on file",
      works: works || "Not on file",
      open,
      openWord: open == null ? "Not counted" : open === 0 ? "None in range" : countOf(open, "opportunity", "opportunities"),
      lastFunded: p.lastFundedYear != null ? String(p.lastFundedYear) : facts.awardsRead ? "None on record" : "Could not be read",
      office: first ? { title: first.title, href: opportunityHref(first.opportunityId, slug), state: first.state, stateWord: STATE_WORD[first.state], more: talks.length - 1 } : null,
      officeWord: first ? "" : facts.officeRead ? "No contact on record" : "Could not be read",
      hay: [p.name, p.role ?? "", ...p.works].join(" ").toLowerCase(),
    };
  });

  // Who needs the office first, then who has the most open, then by name.
  rows.sort((a, b) => (a.office ? officeRank(a.office.state) : 99) - (b.office ? officeRank(b.office.state) : 99) || (b.open ?? 0) - (a.open ?? 0) || a.name.localeCompare(b.name));

  const notes: string[] = [];
  if (facts.matching === "not_set_up") notes.push("Matching is not set up for this team, so nothing is counted as open.");
  if (facts.matching === "unavailable") notes.push("The assessments could not be read just now, so nothing is counted as open.");
  if (facts.matching === "ready" && rows.length) notes.push("Open counts only the notices Prospera has read against a person’s record. None in range does not mean nothing fits.");

  return {
    overline: `${ORBIT_LABELS.people} · ${facts.community?.label ?? "All communities"}`,
    headline: "Who needs what.",
    notes,
    rows,
    empty: rows.length ? null : facts.directoryRead === false ? "The directory could not be read just now." : facts.community ? `Nobody in the directory belongs to ${facts.community.label}.` : "Nobody is in the directory yet.",
  };
}

/** Pure. The rows a search box leaves: every word typed must appear in the name, the department or the subjects. */
export function filterPeople<R extends Pick<PeopleRow, "hay">>(rows: readonly R[], query: string): R[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? rows.filter((r) => words.every((w) => r.hay.includes(w))) : [...rows];
}

// ---------------------------------------------------------------------------
// One person
// ---------------------------------------------------------------------------

export type PersonPairFacts = PersonPair & {
  /** The assessment's reason, in its own words. */
  why: string | null;
  /** The assessment exists but is not one to act on, because the notice text on file is incomplete. */
  cannotAssess: boolean;
  /** The person's place on the notice in Outreach, when they have one that was not removed. */
  recipient: { status: RecipientStatus; pursuitStage: PursuitStage | null } | null;
  /** That place's id on the Outreach board, where it could be read. A call is logged against it. */
  recipientId?: string | null;
  /** The notice's title as Outreach has it, for one the catalog no longer lists. */
  title: string | null;
  /** The day the person answered about the notice, YYYY-MM-DD, where Outreach recorded one. */
  repliedOn?: string | null;
  /** The verdict label the assessment carries, which a decision keeps beside it. */
  label?: string | null;
};

export type AwardFacts = { project: string; title: string | null; funder: string | null; lastYear: number | null };
export type HistoryFacts = { when: string; head: string; body: string | null; title: string };
export type NoteFacts = { id: string; body: string; authorId: string | null; authorName: string | null; createdAt: string };

export type PersonFacts = {
  /** Their photo: uploaded, or from UCSF Profiles. Absent or null: the ring is drawn round in its place. */
  photo?: PersonPhoto | null;
  today: string;
  calendar: HolidayCalendar;
  community: { label: string; slug: string } | null;
  person: {
    id: string;
    name: string;
    degrees: readonly string[];
    /** Rank and department, as the directory holds them. */
    role: string | null;
    works: readonly string[];
    /** The communities the person belongs to, by label. */
    communities: readonly string[];
    doNotContact: boolean;
  };
  /** Every publication row on file, with whether each is verified. Null when they could not be read. */
  publications: readonly RingSource[] | null;
  /** Null when the award record could not be read. */
  awards: readonly AwardFacts[] | null;
  /** Clinical trials on record. Null when they could not be read. */
  trials: number | null;
  matching: PeopleMatching;
  pairs: readonly PersonPairFacts[];
  /** Stored Poor grades for the person, with the assessment's reason. */
  ruledOut: ReadonlyArray<{ opportunityId: string; title: string; reason: string | null }>;
  noticeOf: (opportunityId: string) => CatalogNotice | undefined;
  /** The internal deadline the campus program gave for a notice, where one is on file. */
  internalDue: ReadonlyMap<string, string | null>;
  /** Every line of the office's conversations with the person. Null when Outreach could not be read. */
  history: readonly HistoryFacts[] | null;
  /** The office's notes about the person. Null when the notes table is not on the database. */
  notes: readonly NoteFacts[] | null;
  viewerId: string;
  /** Decisions can be recorded, so someone new can be shortlisted. */
  canDecide: boolean;
  /** The classic profile, where the viewer can open it. */
  classicHref: string | null;
};

export type OpenRow = {
  opportunityId: string;
  title: string;
  href: string;
  why: string | null;
  tier: OrbitTier;
  /** "Sponsor date Feb 16 · 57 days · 32 working". */
  date: string;
  /** True when the working days left are fewer than the usual run-up. */
  short: boolean;
  state: OrbitState;
  stateWord: string;
  /** The notice's page with this person's evidence open. Deciding happens there. */
  evidenceHref: string;
  /** The row's one button, when the next move is a message. */
  write: { mode: WriteMode; label: string; primary: boolean } | null;
  /** The person's place on the notice in Outreach, when they have one: a call about this notice is logged there. */
  recipientId: string | null;
  /** The date the office works to, YYYY-MM-DD. Null where the notice lists none. */
  due: string | null;
  /** Working days left to that date. Null where there is no date. */
  working: number | null;
  /** The day the person answered about this notice, where Outreach recorded one. */
  repliedOn: string | null;
  /** A message to the person about this notice can be started: the composer would open, and not say why it cannot. */
  canWrite: boolean;
  /** The notice's activity code and award ceiling, which say what kind of application it asks for. */
  code: string | null;
  ceiling: number | null;
  /** The verdict label a decision keeps beside it. */
  label: string | null;
  /** Nobody has decided on this pair yet, it was assessed, and decisions can be recorded: it can be shortlisted or set aside from here. */
  undecided: boolean;
};

export type PersonPage = {
  id: string;
  /** The round picture beside the name. `source` says whether there is an uploaded photo to take away. */
  photo: PersonPhoto | null;
  name: string;
  firstName: string;
  /** "Maya Chen, PhD". */
  heading: string;
  overline: string;
  /** What the directory says they work on. */
  works: string | null;
  /** "ImmunoX · 86 verified papers · 1 award · 1 trial". */
  meta: string[];
  doNotContact: boolean;
  ring: {
    ring: Ring;
    /** The picture in one sentence. Empty when there is no ring. */
    label: string;
    /** What stands in for the ring when there are too few papers. */
    words: string[];
    /** One line for each part of the ring. */
    lines: Array<{ name: string; tone: number; line: string }>;
    /** What the ring leaves out. */
    omissions: string[];
    mini: MiniRing | null;
    /** False when the publications could not be read. */
    read: boolean;
  };
  open: { heading: string; rows: OpenRow[]; note: string | null };
  /** Whether the assessments could be read. "Nothing open" means something only when they could. */
  matching: PeopleMatching;
  /** Snoozed, set aside, finished, or on a notice that has closed. */
  put: Array<{ title: string; href: string; stateWord: string }>;
  /** The notices this office set the person aside for, by id. */
  aside: string[];
  ruledOut: Array<{ title: string; href: string; reason: string }>;
  /** Newest first. Null when Outreach could not be read. */
  history: Array<{ key: string; head: string; title: string; body: string | null }> | null;
  awards: { rows: Array<{ title: string; meta: string }>; more: string | null } | null;
  /** Null when the notes table is not on the database. */
  notes: Array<{ id: string; body: string; by: string; on: string; mine: boolean }> | null;
  classicHref: string | null;
};

/** How many awards the page lists. */
export const AWARDS_SHOWN = 8;

const TIER_ORDER: Record<OrbitTier, number> = { close_fit: 0, worth_checking: 1, possible_lead: 2, not_assessed: 3, ruled_out: 4 };

/** Pure. One person's page. */
export function buildPerson(facts: PersonFacts): PersonPage {
  const { today, person } = facts;
  const slug = facts.community?.slug ?? null;
  const firstName = firstNameOf(person.name);

  // The ring, from verified publications only. `buildRing` drops anything else.
  const ring = buildRing(facts.publications ?? [], person.id);
  const read = facts.publications != null;

  const open: OpenRow[] = [];
  /** The date each open row works to, for the order. */
  const control = new Map<string, string>();
  const put: PersonPage["put"] = [];
  for (const pair of facts.pairs) {
    const notice = facts.noticeOf(pair.opportunityId);
    const title = notice?.title ?? pair.title;
    if (!title) continue;
    const href = opportunityHref(pair.opportunityId, slug);
    if (!notice || !isOpenPair(pair, notice)) {
      put.push({ title, href, stateWord: notice && notice.bucket !== "closed" ? STATE_WORD[pair.state] : `${STATE_WORD[pair.state]} · notice closed` });
      continue;
    }
    const timing = timingOf(notice, facts.internalDue.get(pair.opportunityId) ?? null, today, facts.calendar);
    const standing = writeStanding({ firstName, tier: pair.tier, cannotAssess: pair.cannotAssess, doNotContact: person.doNotContact, state: pair.state, recipient: pair.recipient, canDecide: facts.canDecide });
    // Someone new is decided on the notice's own page. A message is the next move only for someone who already has a place there.
    const mode = pair.recipient ? standing.mode : null;
    open.push({
      opportunityId: pair.opportunityId,
      title,
      href,
      why: pair.tier == null ? "Not assessed against this notice." : pair.cannotAssess ? "The notice text on file is incomplete." : pair.why?.trim() ? sentence(pair.why) : null,
      tier: pair.cannotAssess ? "not_assessed" : orbitTier(pair.tier),
      date: dateFact(notice, timing, today),
      short: timing.slack != null && timing.slack < 0,
      state: pair.state,
      stateWord: STATE_WORD[pair.state],
      evidenceHref: `${href}${href.includes("?") ? "&" : "?"}${EVIDENCE_PARAM}=${person.id}`,
      write: mode ? { mode, label: WRITE_VERB[mode], primary: mode === "first" || pair.state === "question" || pair.state === "interested" } : null,
      recipientId: pair.recipient ? (pair.recipientId ?? null) : null,
      due: timing.control,
      working: timing.working,
      repliedOn: pair.repliedOn?.slice(0, 10) || null,
      canWrite: standing.mode != null,
      code: notice.code,
      ceiling: notice.ceiling,
      label: pair.label ?? pair.tier,
      undecided: pair.state === "new" && pair.tier != null && !pair.cannotAssess && facts.canDecide,
    });
    control.set(pair.opportunityId, timing.control ?? "9999-12-31");
  }
  // The nearest date first, then the closer fit.
  open.sort((a, b) => control.get(a.opportunityId)!.localeCompare(control.get(b.opportunityId)!) || TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.title.localeCompare(b.title));
  put.sort((a, b) => a.title.localeCompare(b.title));

  const note =
    facts.matching === "not_set_up"
      ? `Matching is not set up for this team, so Prospera has not read any notice against ${firstName}’s record.`
      : facts.matching === "unavailable"
        ? "The assessments could not be read just now."
        : open.length
          ? null
          : `Nothing is open for ${firstName} right now. Prospera reads each notice against the people most likely to suit it, so this does not mean nothing fits.`;

  // Counts that were read. A record that could not be read is left out, and so is a count of no trials.
  const meta = [...person.communities];
  if (read) meta.push(ring.counts.verified ? countOf(ring.counts.verified, "verified paper") : "No verified papers");
  if (facts.awards) meta.push(facts.awards.length ? countOf(facts.awards.length, "award") : "No awards on record");
  if (facts.trials) meta.push(countOf(facts.trials, "trial"));

  const awards = facts.awards
    ? [...facts.awards].sort((a, b) => (b.lastYear ?? 0) - (a.lastYear ?? 0) || (a.title ?? a.project).localeCompare(b.title ?? b.project))
    : null;

  return {
    id: person.id,
    photo: facts.photo ?? null,
    name: person.name,
    firstName,
    heading: [person.name, ...person.degrees.map((d) => d.trim()).filter(Boolean)].join(", "),
    overline: person.role?.trim() || "Appointment not on file",
    works: person.works.length ? person.works.slice(0, 8).join(" · ") : null,
    meta,
    doNotContact: person.doNotContact,
    ring: {
      ring,
      label: ringLabel(person.name, ring),
      words: !read ? ["The publication record could not be read just now."] : ring.drawable ? [] : ringWords(ring, firstName),
      lines: ring.sectors.map((s) => ({ name: s.name, tone: s.tone, line: sectorLine(s) })),
      omissions: ring.drawable ? ringOmissions(ring) : [],
      mini: miniRing(ring, 44),
      read,
    },
    open: { heading: `Open for ${firstName}`, rows: open, note },
    matching: facts.matching,
    put,
    aside: facts.pairs.filter((p) => p.state === "set_aside").map((p) => p.opportunityId),
    ruledOut: facts.ruledOut.map((r) => ({ title: r.title, href: opportunityHref(r.opportunityId, slug), reason: r.reason?.trim() ? sentence(r.reason) : "No reason on file." })),
    history: facts.history
      ? [...facts.history].sort((a, b) => b.when.localeCompare(a.when)).map((h, i) => ({ key: `${h.when}:${i}`, head: h.head, title: h.title, body: h.body?.trim() || null }))
      : null,
    awards: awards
      ? {
          rows: awards.slice(0, AWARDS_SHOWN).map((a) => ({ title: a.title?.trim() || a.project, meta: awardLine(a) })),
          more: awards.length > AWARDS_SHOWN ? `The ${AWARDS_SHOWN} most recent of ${awards.length}.` : null,
        }
      : null,
    notes: facts.notes
      ? [...facts.notes]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((n) => ({ id: n.id, body: n.body, by: n.authorId === facts.viewerId ? "You" : n.authorName?.trim() || "A teammate", on: shortDate(n.createdAt.slice(0, 10), today), mine: n.authorId === facts.viewerId }))
      : null,
    classicHref: facts.classicHref,
  };
}

// ---------------------------------------------------------------------------
// Awards
// ---------------------------------------------------------------------------

/**
 * Pure. A project number without the parts that change from year to year:
 * "5R01DK123456-03" and "2R01DK123456-06A1" are the same award. A number in
 * another form is kept as it is.
 */
/** "NIDDK · last funded year on record 2027". A sentence of its own when the funder is not on record. */
function awardLine(a: AwardFacts): string {
  const year = a.lastYear != null ? `last funded year on record ${a.lastYear}` : "no funded year on record";
  const funder = a.funder?.trim();
  return funder ? `${funder} · ${year}` : `${year[0]!.toUpperCase()}${year.slice(1)}`;
}

export function coreProject(projectNum: string): string {
  const p = projectNum.trim().toUpperCase();
  const m = /^\d?([A-Z]\w{2}[A-Z]{2}\d{6})/.exec(p);
  return m ? m[1]! : p;
}

/** Pure. The award record as a list of awards: one for each project, with its latest funded year and the title that year carried. */
export function awardsFrom(rows: ReadonlyArray<{ project_num: string | null; project_title: string | null; ic_name: string | null; fiscal_year: number | string | null }>): AwardFacts[] {
  const by = new Map<string, AwardFacts>();
  for (const r of rows) {
    const num = r.project_num?.trim();
    if (!num) continue;
    const key = coreProject(num);
    const year = r.fiscal_year == null ? null : Number(r.fiscal_year);
    const y = year != null && Number.isFinite(year) ? year : null;
    const have = by.get(key);
    if (!have) {
      by.set(key, { project: key, title: r.project_title?.trim() || null, funder: r.ic_name?.trim() || null, lastYear: y });
      continue;
    }
    if (y != null && (have.lastYear == null || y > have.lastYear)) by.set(key, { project: key, title: r.project_title?.trim() || have.title, funder: r.ic_name?.trim() || have.funder, lastYear: y });
    else if (!have.title && r.project_title?.trim()) by.set(key, { ...have, title: r.project_title.trim() });
  }
  return Array.from(by.values());
}
