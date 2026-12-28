/**
 * What to raise with one person (profile spec sections 5 and 6). Pure: no
 * database, no network, no model.
 *
 * Two things are worked out here.
 *
 *   1. The open notices, sorted into groups by what the person needs
 *      (`groupToRaise`). A notice is in exactly one group: the first whose
 *      rule it meets. The rules read the notice's award type and ceiling and
 *      the person's own awards. Nothing here reads or changes a grade.
 *
 *   2. How the list was made (`listMade`): every stored result for the
 *      person, counted once, by why it is or is not in the list. The parts
 *      add up to the number read, because each result lands in the first
 *      part whose rule it meets and the last part takes whatever is left.
 *
 * Every sentence is fixed words around a stored title, date or count. None
 * says anything about the person that the records do not hold.
 */
import { isSharedProgram, isSharedType } from "@/lib/orbit/people/award-kind";
import type { OpenRow } from "@/lib/orbit/people/model";
import { nextRenewalDate } from "@/lib/orbit/people/nih-dates";
import { RAISE_GROUP_SHOWN, RENEWABLE_TYPES, RENEWAL_WINDOW_MONTHS } from "@/lib/orbit/people/profile-rules";
import type { OwnFunding } from "@/lib/orbit/people/profile";
import { nextR01Date, type GrantRow } from "@/lib/orbit/people/research";
import { runupSizeOf } from "@/lib/orbit/runup";
import type { StoredTier } from "@/lib/orbit/state";
import type { OrbitTier } from "@/lib/orbit/tiers";

// ---------------------------------------------------------------------------
// The kind of application a notice asks for
// ---------------------------------------------------------------------------

/** Award types NIH uses for smaller and exploratory research, named in the spec. They are "something new" whatever their ceiling. */
export const EXPLORATORY_TYPES: ReadonlySet<string> = new Set(["R03", "R21", "R34", "R61"]);

/** Fellowships, career awards and training grants: F31, K23, T32. */
const TRAINING_CODE = /^(F|K|T)\d{2}$/;

export type NoticeKind = "exploratory" | "training" | "large" | "small";

/**
 * Pure. What kind of application a notice asks for, from its activity code
 * and ceiling. Asked in this order, so each notice has one kind:
 *
 *   - exploratory: one of the award types named above;
 *   - training: a training or career award, or a center or other shared
 *     program (the same list a person's own awards are read with);
 *   - large: what the run-up rule calls a large application;
 *   - small: everything else.
 */
export function noticeKind(notice: { code: string | null; ceiling: number | null }): NoticeKind {
  const code = (notice.code ?? "").trim().toUpperCase();
  if (EXPLORATORY_TYPES.has(code)) return "exploratory";
  if (isSharedType(code) || TRAINING_CODE.test(code)) return "training";
  return runupSizeOf({ code: code || null, ceiling: notice.ceiling }) === "large" ? "large" : "small";
}

// ---------------------------------------------------------------------------
// The groups
// ---------------------------------------------------------------------------

export const RAISE_GROUPS = ["keep", "new", "training", "other", "general"] as const;
export type RaiseGroupKey = (typeof RAISE_GROUPS)[number];

/** One record the stored answer cites. */
export type RaiseRecord = { title: string; meta: string | null; kindWord: string; href: string | null };

/** One open notice in the list. `general` marks an NIH notice that sets no topic: it can be read, and nothing is decided on it from here. */
export type RaiseRow = OpenRow & {
  general: boolean;
  /** The assessment's main gap, where the row carries it. An ordinary row's is read when the row is opened. */
  gap: string | null;
  /** The records the stored answer cites, where the row carries them. */
  records: RaiseRecord[] | null;
};

/** Pure. A row of the person's page as a row of this list. */
export const raiseRow = (row: OpenRow): RaiseRow => ({ ...row, general: false, gap: null, records: null });

/**
 * Pure. Whether the record says the person's own funding needs keeping up:
 * every grant of their own ends inside the renewal window, or none is
 * running. False where the awards could not be read, because nothing is
 * then known either way.
 */
export function needsFunding(funding: Pick<OwnFunding, "loaded" | "ending" | "none">): boolean {
  return funding.loaded && (funding.ending || funding.none);
}

/**
 * Pure. The one group a notice belongs to (spec section 5). The first rule
 * met decides:
 *
 *   1. general: an NIH notice that sets no topic. It is checked first, so
 *      such a notice is never in another group.
 *   2. new: smaller or exploratory research.
 *   3. training: training and career programs, and centers.
 *   4. keep: a large research application, when the person's own funding
 *      needs keeping up.
 *   5. other: everything left. With funding that is secure, or not known,
 *      large research applications land here.
 */
export function groupOf(row: Pick<RaiseRow, "general" | "code" | "ceiling">, need: boolean): RaiseGroupKey {
  if (row.general) return "general";
  const kind = noticeKind(row);
  if (kind === "exploratory" || kind === "small") return "new";
  if (kind === "training") return "training";
  return need ? "keep" : "other";
}

/** The order the groups stand in. With funding that needs keeping up, that group leads. Otherwise "Other notices that fit" does. General NIH notices are always last. */
export function groupOrder(need: boolean): RaiseGroupKey[] {
  return need ? ["keep", "new", "training", "other", "general"] : ["other", "new", "training", "general"];
}

const TIER_RANK: Record<OrbitTier, number> = { close_fit: 0, worth_checking: 1, possible_lead: 2, not_assessed: 3, ruled_out: 4 };
const FAR = "9999-12-31";

/** Pure. The order inside a group: enough time left first, then the closer fit, then the nearest date. */
export function byReadiness(a: RaiseRow, b: RaiseRow): number {
  return Number(a.short) - Number(b.short) || TIER_RANK[a.tier] - TIER_RANK[b.tier] || (a.due ?? FAR).localeCompare(b.due ?? FAR) || a.title.localeCompare(b.title);
}

/** Pure. The order of the one list with no groups: the nearest date first, a notice with no date last. */
export function bySoonest(a: RaiseRow, b: RaiseRow): number {
  return (a.due ?? FAR).localeCompare(b.due ?? FAR) || TIER_RANK[a.tier] - TIER_RANK[b.tier] || a.title.localeCompare(b.title);
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthYear = (iso: string): string => `${LONG[Number(iso.slice(5, 7)) - 1] ?? ""} ${iso.slice(0, 4)}`;
const fullDate = (iso: string): string => `${LONG[Number(iso.slice(5, 7)) - 1] ?? ""} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}`;
const typesOf = (types: readonly string[]): string => (types.length ? types.join(" / ") : "award");
const addYears = (iso: string, years: number): string => `${Number(iso.slice(0, 4)) + years}${iso.slice(4)}`;

/** The line under "General NIH notices" (spec section 5). */
export const GENERAL_LINE = "NIH sets no topic for these. Each is open to any investigator whose work suits the award type, so Prospera reads the fit and recommends nobody. Nothing is shortlisted or set aside from here.";

/** Pure. When the person's own grants end, said under "Keep their research funded". */
export function keepLine(funding: OwnFunding, first: string): string | null {
  if (funding.none) return funding.last ? `No grant of ${first}’s own is running on record. The last, ${typesOf(funding.last.types)}, ended in ${monthYear(funding.last.end)}.` : `No grant of ${first}’s own is running on record.`;
  if (!funding.running.length) return null;
  const ends = funding.running.map((g) => `${typesOf(g.types)} in ${monthYear(g.end)}`);
  const list = ends.length > 2 ? `${ends.slice(0, 2).join(", ")} and ${ends.length - 2} more later` : ends.join(" and ");
  return `${first}’s own grants end within ${RENEWAL_WINDOW_MONTHS} months: ${list}.`;
}

/** Pure. A shared program of theirs that ended in the last year, said under "Training and programs". The one that ended last, where there are several. */
export function endedProgramLine(grants: readonly GrantRow[] | null, today: string): string | null {
  const since = addYears(today, -1);
  const ended = (grants ?? []).filter((g) => isSharedProgram(g.number) && g.end != null && g.end < today && g.end >= since).sort((a, b) => b.end!.localeCompare(a.end!));
  const last = ended[0];
  return last ? `A program on record ended in ${monthYear(last.end!)}: ${last.title}.` : null;
}

/**
 * The first row under "Keep their research funded". It is not a match: it
 * comes from the award record and NIH's standard dates. It carries a fit word
 * only where a general R01 notice was read for the person, and it is never
 * shortlisted.
 */
export type RenewalRow = {
  title: string;
  /** "Ends May 2027." */
  ends: string;
  /** The next renewal date and the next date for a new R01, where the award renews on that cycle. */
  dates: string | null;
  /** The general R01 notice read for the person, where there is one. */
  general: { tier: OrbitTier; href: string; title: string } | null;
};

/** Pure. The renewal row: the first of the person's own grants to end inside the renewal window. Null when none does. */
export function renewalRow(funding: OwnFunding, general: readonly RaiseRow[], today: string): RenewalRow | null {
  if (!funding.loaded || !funding.ending) return null;
  const award = funding.renewable[0] ?? funding.running[0];
  if (!award) return null;
  const renews = award.types.some((t) => RENEWABLE_TYPES.has(t));
  const r01 = general.filter((r) => (r.code ?? "").toUpperCase() === "R01").sort(byReadiness)[0] ?? null;
  return {
    title: `Renew or replace the ${typesOf(award.types)} on ${award.title}`,
    ends: `Ends ${monthYear(award.end)}.`,
    dates: renews ? `NIH next takes renewals on ${fullDate(nextRenewalDate(today))}, and new R01 applications on ${fullDate(nextR01Date(today))}.` : null,
    general: r01 ? { tier: r01.tier, href: r01.href, title: r01.title } : null,
  };
}

export type RaiseGroup = {
  key: RaiseGroupKey;
  heading: string;
  /** Said under the heading, from the award record. Null where the record gives nothing to say. */
  line: string | null;
  renewal: RenewalRow | null;
  rows: RaiseRow[];
};

export type RaiseView = {
  /** Every open notice in the list, each counted once. */
  total: number;
  /** In the order they stand in. A group with nothing in it is left out. */
  groups: RaiseGroup[];
  /** The same notices as one list, the nearest date first. */
  soonest: RaiseRow[];
  /** How many rows a group shows before "Show the other". */
  shown: number;
};

/**
 * Pure. The open notices sorted into groups by need. `rows` are the
 * person's open notices as their page lists them, `general` the NIH notices
 * that set no topic. Every row given is in exactly one group, and in the one
 * list by date.
 */
export function groupToRaise(input: { firstName: string; today: string; rows: readonly OpenRow[]; general: readonly RaiseRow[]; funding: OwnFunding; grants: readonly GrantRow[] | null }): RaiseView {
  const { firstName, today, funding } = input;
  // A general notice the page already lists (the person has a place on it in Outreach) is listed once: the page's row, with
  // its conversation, in the general group, carrying the stored evidence. It is never in another group as well.
  const stored = new Map(input.general.map((r) => [r.opportunityId, r]));
  const listed = new Set(input.rows.map((r) => r.opportunityId));
  const mine: RaiseRow[] = input.rows.map((r) => {
    const g = stored.get(r.opportunityId);
    return g ? { ...r, general: true, gap: g.gap, records: g.records } : raiseRow(r);
  });
  const general = input.general.filter((r) => !listed.has(r.opportunityId)).map((r) => ({ ...r, general: true }));
  const all: RaiseRow[] = [...mine, ...general];
  const need = needsFunding(funding);

  const sorted = new Map<RaiseGroupKey, RaiseRow[]>(RAISE_GROUPS.map((k) => [k, []]));
  for (const row of all) sorted.get(groupOf(row, need))!.push(row);

  const heading: Record<RaiseGroupKey, string> = {
    keep: `Keep ${firstName}’s research funded`,
    new: "Start something new",
    training: "Training and programs",
    other: "Other notices that fit",
    general: "General NIH notices",
  };
  const renewal = need ? renewalRow(funding, all.filter((r) => r.general), today) : null;
  const line: Record<RaiseGroupKey, string | null> = {
    keep: keepLine(funding, firstName),
    new: null,
    training: endedProgramLine(input.grants, today),
    other: null,
    general: GENERAL_LINE,
  };

  const groups: RaiseGroup[] = [];
  for (const key of groupOrder(need)) {
    const rows = [...sorted.get(key)!].sort(byReadiness);
    const row = key === "keep" ? renewal : null;
    if (!rows.length && !row) continue;
    groups.push({ key, heading: heading[key], line: line[key], renewal: row, rows });
  }
  return { total: all.length, groups, soonest: [...all].sort(bySoonest), shown: RAISE_GROUP_SHOWN };
}

/** Pure. A row's date line. With fewer working days left than an application of its size usually takes, the line says the date is tight. */
export function dateLine(row: Pick<OpenRow, "date" | "short">): string {
  if (!row.short) return row.date;
  const [day, ...rest] = row.date.split(" · ");
  return [`${day} is tight`, ...rest].join(" · ");
}

// ---------------------------------------------------------------------------
// How the list was made
// ---------------------------------------------------------------------------

/** One stored result for the person, as much of it as the count needs. */
export type ReadResult = {
  opportunityId: string;
  tier: StoredTier | null;
  /** The stored route: Pass, Parent only, Review, Hold or Suppress. */
  route: string | null;
  /** The stored eligibility status. */
  eligibility: string | null;
  /** Where the second reading of the science stands. */
  reviewState: string | null;
  /** The notice is in the catalog and open. */
  open: boolean;
  /** This office set the pair aside. */
  setAside: boolean;
};

export const MADE_PARTS = ["look", "aside", "cannot_lead", "rule", "reading", "not_open", "far"] as const;
export type MadePart = (typeof MADE_PARTS)[number];

export const MADE_WORDS: Record<MadePart, { label: string; means: string }> = {
  look: { label: "Worth a look", means: "In range, with nothing in the way. These are the list above, and anything snoozed below it." },
  aside: { label: "Set aside by a strategist", means: "In range, and this office decided against it." },
  cannot_lead: { label: "Fits, but they cannot lead it", means: "The science is in range, and the notice’s own rules on who may apply look to rule them out." },
  rule: { label: "Fits, with a rule to check first", means: "The science is in range, and a rule on who may apply is not settled yet." },
  reading: { label: "Still being read", means: "A first reading put it in range. The second reading is not finished." },
  not_open: { label: "No longer open", means: "In range when it was read. The notice is not open now." },
  far: { label: "Not close to their science", means: "Read, and graded a possible lead or not a fit." },
};

const IN_RANGE: ReadonlySet<string> = new Set(["strong", "moderate"]);
const ELIGIBLE: ReadonlySet<string> = new Set(["Confirmed", "Likely eligible"]);

/**
 * Pure. The one part a stored result is counted in. The first rule met
 * decides, and the last takes whatever is left, so every result is counted
 * exactly once:
 *
 *   1. far: graded a possible lead or not a fit, or carrying no grade.
 *   2. not_open: in range, and the notice is not open now.
 *   3. aside: in range, and this office set it aside.
 *   4. cannot_lead: the route is Hold or Suppress, which the stored
 *      eligibility of "Likely ineligible" or "Ineligible" sets.
 *   5. look: the route is Pass or Parent only.
 *   6. reading: the route is Review and eligibility is settled in their
 *      favour, so what is unfinished is the second reading of the science.
 *   7. rule: everything left. That is a route of Review with eligibility
 *      not settled, and any route this code does not know.
 */
export function madePartOf(r: Omit<ReadResult, "opportunityId">): MadePart {
  if (!r.tier || !IN_RANGE.has(r.tier)) return "far";
  if (!r.open) return "not_open";
  if (r.setAside) return "aside";
  if (r.route === "Hold" || r.route === "Suppress") return "cannot_lead";
  if (r.route === "Pass" || r.route === "Parent only") return "look";
  if (r.route === "Review" && r.eligibility != null && ELIGIBLE.has(r.eligibility)) return "reading";
  return "rule";
}

/** One notice left out of the list, with the one line that says why. */
export type LeftOut = { opportunityId: string; part: MadePart; title: string; href: string; line: string };

/** The parts whose notices are listed under the bar: in range and held back for a reason a person can act on. The others are counted and not listed. */
export const LISTED_PARTS: ReadonlySet<MadePart> = new Set<MadePart>(["cannot_lead", "rule", "reading"]);

/** The plain reason for a part, said where the stored screening names no gap. */
export const PART_REASON: Record<MadePart, string> = {
  look: "In range.",
  aside: "Set aside by this office.",
  cannot_lead: "The stored eligibility screening found the notice’s rules on who may apply against them.",
  rule: "A rule on who may apply has not been settled.",
  reading: "The second reading of the science is not finished.",
  not_open: "The notice is not open now.",
  far: "Not close to their science.",
};

export type MadeView = {
  /** Every stored result for the person. */
  read: number;
  /** Each part with its count, in the order shown. A part with nothing in it is kept, so the line reads the same for everyone. */
  parts: Array<{ key: MadePart; label: string; means: string; count: number }>;
  /** The notices in range that were held back, to be listed. */
  listed: Array<{ opportunityId: string; part: MadePart }>;
};

/** Pure. How the list was made: every stored result counted once. The counts add up to `read`. */
export function listMade(results: readonly ReadResult[]): MadeView {
  const counts = new Map<MadePart, number>(MADE_PARTS.map((p) => [p, 0]));
  const listed: MadeView["listed"] = [];
  for (const r of results) {
    const part = madePartOf(r);
    counts.set(part, counts.get(part)! + 1);
    if (LISTED_PARTS.has(part)) listed.push({ opportunityId: r.opportunityId, part });
  }
  return { read: results.length, parts: MADE_PARTS.map((key) => ({ key, ...MADE_WORDS[key], count: counts.get(key)! })), listed };
}

/** Pure. The line for a notice left out: the stored screening's first named gap, else the plain reason for its part. */
export function leftOutLine(part: MadePart, gaps: readonly (string | null | undefined)[]): string {
  const said = gaps.map((g) => g?.trim() ?? "").find((g) => g && !/^(none|n\/a|unknown|-)\.?$/i.test(g));
  if (!said) return PART_REASON[part];
  return /[.!?…”"]$/.test(said) ? said : `${said}.`;
}
