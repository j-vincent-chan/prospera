/**
 * The invented world fixtures mode shows (Orbit plan, PR 1). Every person,
 * notice, date and reply here comes from the Orbit prototype and is made up.
 * No real investigator, address or record belongs in this file: the
 * repository is public.
 *
 * The matches are kept in the shape of the live records (an assessment's
 * tier, a decision, a recipient row), so a fixtures screen runs the same pure
 * code a live one does. Only the loader differs.
 *
 * Later steps add the fields their screens need. This step holds what the
 * shell and the state mapping use.
 */
import type { MatchRecords, StoredTier } from "@/lib/orbit/state";

/** The day the invented world is seen from: a Monday, with replies waiting and a campus closure ahead. */
export const FIXTURE_TODAY = "2026-12-21";

/** Ids are UUID-shaped so a fixtures screen passes the same validation a live one does. */
const personId = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const noticeId = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
const communityId = (n: number) => `00000000-0000-4000-8000-00000000020${n}`;

export type FixtureCommunity = { id: string; slug: string; label: string };

export const FIXTURE_COMMUNITIES: readonly FixtureCommunity[] = [
  { id: communityId(1), slug: "immunox", label: "ImmunoX" },
  { id: communityId(2), slug: "diabetes-center", label: "Diabetes Center" },
];

export const FIXTURE_TEAM = { id: "00000000-0000-4000-8000-000000000300", name: "Fixtures team" } as const;

/** The person looking at the screen. The prototype names no strategist, so this is a role and not an invented colleague. */
export const FIXTURE_VIEWER = { id: "00000000-0000-4000-8000-000000000400", name: "Fixtures strategist", role: "member" } as const;

export type FixturePersonKey = "maya" | "eli" | "sana" | "omar" | "ines" | "theo";

export type FixturePerson = {
  id: string;
  key: FixturePersonKey;
  name: string;
  degree: "PhD" | "MD";
  role: string;
  /** Slugs of the communities the person belongs to. */
  communities: string[];
};

export const FIXTURE_PEOPLE: readonly FixturePerson[] = [
  { id: personId(1), key: "maya", name: "Maya Chen", degree: "PhD", role: "Associate Professor of Immunology", communities: ["immunox", "diabetes-center"] },
  { id: personId(2), key: "eli", name: "Eli Navarro", degree: "PhD", role: "Islet Biology · Appointment not on file", communities: ["diabetes-center"] },
  { id: personId(3), key: "sana", name: "Sana Ellis", degree: "PhD", role: "Assistant Professor of Pathology", communities: ["immunox"] },
  { id: personId(4), key: "omar", name: "Omar Bell", degree: "MD", role: "Professor of Epidemiology", communities: ["diabetes-center"] },
  { id: personId(5), key: "ines", name: "Inés Duarte", degree: "MD", role: "Professor of Medicine", communities: ["immunox", "diabetes-center"] },
  { id: personId(6), key: "theo", name: "Theo Shah", degree: "PhD", role: "Assistant Professor of Cell Biology", communities: ["diabetes-center"] },
];

export type FixtureNoticeKey = "tolerance" | "repair" | "memory" | "cohort" | "early" | "spatial" | "therapy" | "pilot" | "rural";

export type FixtureNotice = {
  id: string;
  key: FixtureNoticeKey;
  title: string;
  sponsor: string;
  mechanism: string;
  amount: string;
  /** The sponsor's date, and what is due on it. */
  sponsorDate: string;
  sponsorDateKind: "Application" | "Letter" | "Concept note";
};

export const FIXTURE_NOTICES: readonly FixtureNotice[] = [
  { id: noticeId(1), key: "tolerance", title: "Immune tolerance in type 1 diabetes", sponsor: "NIH · NIDDK", mechanism: "R01", amount: "$500,000 a year, up to 5 years", sponsorDate: "2027-02-16", sponsorDateKind: "Application" },
  { id: noticeId(2), key: "repair", title: "Islet repair after autoimmune injury", sponsor: "Alder Research Foundation", mechanism: "Discovery award", amount: "$250,000 over 2 years", sponsorDate: "2027-01-19", sponsorDateKind: "Letter" },
  { id: noticeId(3), key: "memory", title: "Tissue-resident T cell memory", sponsor: "Society for Immune Discovery", mechanism: "Investigator award", amount: "$180,000 over 18 months", sponsorDate: "2027-03-12", sponsorDateKind: "Application" },
  { id: noticeId(4), key: "cohort", title: "Predicting diabetes onset in children", sponsor: "NIH · NIDDK", mechanism: "R01", amount: "$400,000 a year, up to 4 years", sponsorDate: "2027-01-27", sponsorDateKind: "Application" },
  { id: noticeId(5), key: "early", title: "New investigators in autoimmunity", sponsor: "NIH · NIAID", mechanism: "R21", amount: "$275,000 over 2 years", sponsorDate: "2027-02-09", sponsorDateKind: "Application" },
  { id: noticeId(6), key: "spatial", title: "Spatial maps of inflamed tissue", sponsor: "Cypress Science Fund", mechanism: "Pilot project", amount: "$150,000 for 1 year", sponsorDate: "2027-03-30", sponsorDateKind: "Concept note" },
  { id: noticeId(7), key: "therapy", title: "Cell therapy for refractory autoimmunity", sponsor: "NIH · NIAID", mechanism: "U01", amount: "$750,000 a year, up to 5 years", sponsorDate: "2027-04-14", sponsorDateKind: "Application" },
  { id: noticeId(8), key: "pilot", title: "Beta cell stress and resilience", sponsor: "Alder Research Foundation", mechanism: "Seed award", amount: "$90,000 for 1 year", sponsorDate: "2027-04-26", sponsorDateKind: "Application" },
  { id: noticeId(9), key: "rural", title: "Reaching rural families with diabetes care", sponsor: "Larkin Health Fund", mechanism: "Program grant", amount: "$300,000 over 3 years", sponsorDate: "2027-03-19", sponsorDateKind: "Application" },
];

/**
 * The assessments, as [notice, person, tier]. The prototype's "ruled out" is
 * a stored Poor here. Its "can't assess" pairs (three people on the seed
 * award, whose notice is incomplete) are left out: in the live data a pair
 * that was not assessed has no row, and nobody is in range for the rural
 * program grant at all.
 */
const ASSESSED: ReadonlyArray<readonly [FixtureNoticeKey, FixturePersonKey, StoredTier]> = [
  ["tolerance", "maya", "strong"], ["tolerance", "theo", "strong"], ["tolerance", "eli", "moderate"], ["tolerance", "sana", "moderate"], ["tolerance", "ines", "poor"], ["tolerance", "omar", "poor"],
  ["repair", "maya", "moderate"], ["repair", "eli", "moderate"], ["repair", "theo", "moderate"], ["repair", "sana", "poor"], ["repair", "ines", "poor"], ["repair", "omar", "poor"],
  ["memory", "maya", "moderate"], ["memory", "sana", "moderate"], ["memory", "theo", "moderate"], ["memory", "eli", "exploratory"], ["memory", "ines", "poor"], ["memory", "omar", "poor"],
  ["cohort", "omar", "moderate"], ["cohort", "ines", "exploratory"], ["cohort", "maya", "poor"], ["cohort", "eli", "poor"], ["cohort", "sana", "poor"], ["cohort", "theo", "poor"],
  ["early", "sana", "strong"], ["early", "theo", "strong"], ["early", "maya", "poor"], ["early", "eli", "poor"], ["early", "omar", "poor"], ["early", "ines", "poor"],
  ["spatial", "theo", "strong"], ["spatial", "sana", "moderate"], ["spatial", "maya", "exploratory"], ["spatial", "eli", "exploratory"], ["spatial", "ines", "poor"], ["spatial", "omar", "poor"],
  ["therapy", "ines", "strong"], ["therapy", "omar", "exploratory"], ["therapy", "maya", "poor"], ["therapy", "eli", "poor"], ["therapy", "sana", "poor"], ["therapy", "theo", "poor"],
  ["pilot", "sana", "poor"], ["pilot", "ines", "poor"], ["pilot", "omar", "poor"],
];

type Conversation = { status: NonNullable<MatchRecords["recipient"]>["status"]; contactedAt: string | null; repliedAt: string | null; addedAt?: string };

/** Where the invented story opens: four people have been written to, two of them have answered, and one is shortlisted with nothing sent yet. */
const CONVERSATIONS: Readonly<Record<string, Conversation>> = {
  "early~sana": { status: "replied_interested", contactedAt: "2026-12-15", repliedAt: "2026-12-19" },
  "spatial~theo": { status: "replied_maybe", contactedAt: "2026-12-14", repliedAt: "2026-12-20" },
  "cohort~omar": { status: "contacted", contactedAt: "2026-12-10", repliedAt: null },
  "tolerance~maya": { status: "contacted", contactedAt: "2026-12-17", repliedAt: null },
  "memory~maya": { status: "selected", contactedAt: null, repliedAt: null, addedAt: "2026-12-18" },
};

/** The day each of those people was put on the notice: the day they were written to, or shortlisted. */
export const fixtureAddedAt = (noticeKey: FixtureNoticeKey, personKey: FixturePersonKey): string | null => {
  const talk = CONVERSATIONS[`${noticeKey}~${personKey}`];
  return talk ? (talk.addedAt ?? talk.contactedAt) : null;
};

/** The fixtures team waits this long for an answer before a message counts as having none. */
export const FIXTURE_REPLY_WINDOW_DAYS = 10;

/**
 * Two decisions that were made without writing to anyone: a match snoozed
 * until nearer the date, and a match set aside with a reason. They
 * are here so the folded lists on an opportunity's page have something in
 * them.
 */
const DECISIONS: Readonly<Record<string, NonNullable<MatchRecords["decision"]>>> = {
  "memory~theo": { status: "watch", reason: null, resurfaceOn: "2027-02-10" },
  "memory~sana": { status: "rejected", reason: "already_aware", resurfaceOn: null },
};

export type FixtureMatch = {
  noticeId: string;
  noticeKey: FixtureNoticeKey;
  personId: string;
  personKey: FixturePersonKey;
  /** The three live records the match's state is read from. */
  records: MatchRecords;
  contactedAt: string | null;
  repliedAt: string | null;
};

const PERSON_BY_KEY = new Map(FIXTURE_PEOPLE.map((p) => [p.key, p]));
const NOTICE_BY_KEY = new Map(FIXTURE_NOTICES.map((n) => [n.key, n]));

/** Every assessed pair with its records. Someone who was written to was shortlisted first, as in the live flow, so those pairs carry a confirmed decision too. */
export const FIXTURE_MATCHES: readonly FixtureMatch[] = ASSESSED.map(([noticeKey, personKey, tier]) => {
  const talk = CONVERSATIONS[`${noticeKey}~${personKey}`] ?? null;
  return {
    noticeId: NOTICE_BY_KEY.get(noticeKey)!.id,
    noticeKey,
    personId: PERSON_BY_KEY.get(personKey)!.id,
    personKey,
    records: {
      tier,
      decision: talk ? { status: "confirmed", reason: null, resurfaceOn: null } : (DECISIONS[`${noticeKey}~${personKey}`] ?? null),
      recipient: talk ? { status: talk.status, removedAt: null, pursuitStage: null, pursuitOutcome: null, pursuitNote: null } : null,
    },
    contactedAt: talk?.contactedAt ?? null,
    repliedAt: talk?.repliedAt ?? null,
  };
});
