/**
 * Today (spec section 2): one ordered list of what needs this person. Pure:
 * records in, ordered rows out. Nothing here reads a database, and nothing
 * here is stored.
 *
 * The records are the ones Discover and Outreach already keep:
 *
 *   - the Outreach board's rows, one for each person on a notice. The rows
 *     the board files under "Needs you today" become "Waiting on you" and
 *     "No answer yet" here, one for one, so the two screens count the same;
 *   - the review queue's pairs: who is in range for what, and what the team
 *     decided;
 *   - the campus record for a limited submission (`campus.ts`).
 *
 * The order is fixed by the spec: who is waiting on you, then dates, then
 * messages with no answer, then new notices, then missing facts. Inside a
 * group the longest wait comes first, then the nearest date. Fit never
 * decides the order.
 *
 * Every row says why it is here, and that line is written by the same rule
 * that placed the row.
 */
import { calendarDaysBetween, countOf, shortDate, workingDayCounter, type HolidayCalendar } from "@/lib/orbit/dates";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { isParentAnnouncement } from "@/lib/orbit/opportunities/parent";
import { campusBlock, LSP, type CampusCheck, type CampusResult, type PublishedOverlay } from "@/lib/orbit/opportunity/campus";
import type { LimitFinding } from "@/lib/orbit/opportunity/limited-detect";
import { campusPayload, noticeFacts, timingOf, type CampusPayload, type Timing } from "@/lib/orbit/opportunity/model";
import { EVIDENCE_PARAM, opportunityHref } from "@/lib/orbit/paths";
import { RUNUP_DAYS, slackLine } from "@/lib/orbit/runup";
import { OPEN_STATES, type OrbitState, type StoredTier } from "@/lib/orbit/state";
import { orbitTier, type OrbitTier } from "@/lib/orbit/tiers";
import { settledLines, type SettledLine, type SettledRecord } from "@/lib/orbit/today-settled";
import { NO_COUNTS, numberWord, TODAY_GROUPS, type TodayCounts, type TodayGroup } from "@/lib/orbit/today-words";
import type { MatchGroup, MatchState as BoardState } from "@/lib/outreach/matches";

// ---------------------------------------------------------------------------
// What goes in
// ---------------------------------------------------------------------------

/** One person on one notice, as the Outreach board lists them. */
export type TodayMatch = {
  recipientId: string;
  opportunityId: string;
  investigatorId: string;
  name: string;
  /** The notice's title as the board has it, for a notice the catalog no longer lists. */
  title: string;
  /** The board's own state and group. Group "now" is Outreach's "Needs you today". */
  state: BoardState;
  group: MatchGroup;
  /** When they were put on the notice. */
  addedAt: string | null;
  contactedAt: string | null;
  repliedAt: string | null;
  /** What was recorded with their answer. It can be the office's own note of a call, so it is never shown as a quotation. */
  replyNote: string | null;
  /** The office's latest message to them about this notice. */
  lastSentAt: string | null;
  tier: StoredTier | null;
  /** They found the notice by searching from their own page and said they are interested. Nobody had written to them. */
  bySearch?: boolean;
};

/** One person in range for one notice, from the review queue, with where the match stands. */
export type TodayPair = {
  opportunityId: string;
  investigatorId: string;
  name: string;
  tier: "strong" | "moderate" | "exploratory";
  state: OrbitState;
  /** What the assessment says about eligibility, where it was read. `settled` is false when it is unknown or against. */
  eligibility?: { text: string; settled: boolean } | null;
};

export type TodayNotice = {
  notice: CatalogNotice;
  overlay: PublishedOverlay | null;
  check: CampusCheck | null;
  /** A sentence in the notice's own words that reads as a limit for each institution. Passed in only where that row is switched on. */
  finding: LimitFinding | null;
  /** Prospera first saw the notice inside the window the New row reports on. */
  fresh: boolean;
};

export type TodayFacts = {
  today: string;
  calendar: HolidayCalendar;
  replyWindowDays: number;
  /** The window the New row reports on: "Overnight", "Since Dec 18". Null when it could not be read. */
  since: string | null;
  notices: ReadonlyMap<string, TodayNotice>;
  matches: readonly TodayMatch[];
  pairs: readonly TodayPair[];
  matching: "ready" | "not_set_up" | "unavailable";
  /** The Outreach board could be read. */
  board: boolean;
  viewer: { id: string; name: string | null };
  office: string | null;
  /** The chosen community's label and address slug; null for all communities. */
  community: { label: string; slug: string } | null;
  /** Links into the classic screens can work. */
  classic: boolean;
  /** NIH parent announcements in the catalog, whoever is or is not in range. They raise no row. */
  parents?: readonly CatalogNotice[];
  /** The lines this person settled, as stored. The page keeps the last thirty days of them. */
  settled?: readonly SettledRecord[];
};

// ---------------------------------------------------------------------------
// What comes out
// ---------------------------------------------------------------------------

export type TodayAction =
  /** Opens the composer for these people on this notice. Nothing is sent until Send is pressed there. */
  | { do: "compose"; label: string; opportunityId: string; people: string[] }
  /** Moves one match on: "pursuing" is Developing, "closed" ends it for this round. */
  | { do: "stage"; label: string; recipientId: string; opportunityId: string; stage: "pursuing" | "closed"; said: string }
  /** Shows the people in range side by side, in the row. */
  | { do: "compare"; label: string; opportunityId: string }
  | { do: "shortlist"; label: string; opportunityId: string; people: string[]; said: string }
  /** Sets aside the undecided matches on a notice, as "Dismiss all" does in Discover. */
  | { do: "dismiss"; label: string; opportunityId: string; people: string[]; said: string }
  | { do: "link"; label: string; href: string };

export type TodayRowKind = "reply" | "write" | "address" | "campus" | "whom" | "quiet" | "new" | "fact";

export type TodaySub = {
  id: string;
  title: string;
  href: string;
  facts: string[];
  tier: OrbitTier | null;
  /** "Maya Chen, Sana Ellis." */
  names: string;
  main: TodayAction;
  second: TodayAction;
};

export type TodayRow = {
  id: string;
  group: TodayGroup;
  kind: TodayRowKind;
  /** Days waiting, or working days left. */
  figure: { value: string; label: string; warn: boolean };
  over: string;
  /** The line above the headline is about a date, and takes the date color. */
  overWarn: boolean;
  /** Under Dates: whether the sponsor lists the notice as open, or only forecasts it. Null on every other row. */
  status: "open" | "forecast" | null;
  headline: string;
  body: string | null;
  /** A note that was recorded with an answer. Shown as a note, never as a quotation. */
  note: { text: string; by: string } | null;
  facts: string[];
  tier: OrbitTier | null;
  /** Decision S5: every row links to its notice. Null only for the New row, whose notices each carry their own link. */
  notice: { title: string; href: string } | null;
  /** Why the row is here, from the rule that placed it. */
  why: string;
  main: TodayAction | null;
  second: TodayAction | null;
  quiet: TodayAction[];
  /** "Ask about campus": the campus block's own controls, which ask and record in place. */
  campus: { opportunityId: string; payload: CampusPayload } | null;
  /** "New": the notices, each with its own two controls. */
  subs: TodaySub[];
};

export type MotionRow = { id: string; who: string; /** The notice it is about. `href` below is where the wait itself is kept. */ notice: { title: string; href: string }; text: string; wait: string; href: string; action: string | null };

export type StripDate = {
  id: string;
  /** Days from today. */
  day: number;
  date: string;
  kind: "internal" | "sponsor";
  title: string;
  /** "Jan 5 · Internal deadline". */
  sub: string;
  href: string;
  /** A sponsor date inside `ASK_FLOOR_DAYS` with nobody asked. It raises no row: it is drawn apart on the strip, and its notice is one click away. */
  tight?: boolean;
  /** How far anyone on the notice has got. The strip draws a date by this, so a date nobody has been asked about never looks like one in hand. */
  stage: StripStage;
  /** Where that stands, in a few words: "3 in range · nobody asked", "Sana Ellis is interested". */
  standing: string;
  /** The standing waits on the office: an answer nobody has replied to, a message with no answer past the reply window, or an address that failed. */
  waiting?: boolean;
  /**
   * The last day a new ask can start, in days from today: `ASK_FLOOR_DAYS`
   * before a sponsor's date, so it is negative once that day has passed. Null
   * for an internal deadline, which the rule exempts, and for the sponsor's
   * date of a notice whose internal deadline is still ahead, since the office
   * works to that one.
   */
  askBy: number | null;
  /** Working days left before the date. */
  working: number;
  /** "4 working days short of the usual 30", for a sponsor's date the usual run-up no longer fits. Left out where it fits. */
  short?: string;
  /** The start of the notice's facts line: sponsor and mechanism, then the amount where one is on file. */
  facts: string[];
  /** The closest fit among the people in range or on the notice; null where none of them has an assessment on file. */
  tier: OrbitTier | null;
};

/**
 * How far anyone on a notice has got, the furthest first: an application in
 * development, an answer, a message sent, or nobody written to yet. These are
 * the Pipeline's own stages, read from the same records.
 */
export type StripStage = "none" | "asked" | "answered" | "developing";

/** One NIH parent announcement: listed for its date, never for a person. */
export type ParentDate = {
  id: string;
  title: string;
  /** "R01". */
  code: string | null;
  /** The next date the sponsor receives applications; null where none is published. */
  date: string | null;
  /** Days from today; null with no date. */
  day: number | null;
  /** "Feb 5", or what stands in for a date: "Standard NIH due dates". */
  when: string;
  forecast: boolean;
  href: string;
};

export type TodayPage = {
  /** "Monday, December 21 · All communities". */
  dateLine: string;
  /** What could not be read, said once under the headline. */
  notes: string[];
  counts: TodayCounts;
  rows: TodayRow[];
  motion: MotionRow[];
  /** Every date for a notice with someone in range, nearest first. The strip draws the next ten weeks of them. */
  dates: StripDate[];
  /** NIH parent announcements, the dated ones nearest first and the rest after. Not counted in what needs anyone. */
  parents: ParentDate[];
  /** What this person settled in the last thirty days, newest first. Not counted in what needs anyone. */
  settled: SettledLine[];
  /** The Outreach board's "Needs you today", for the same records. */
  needsYou: number;
};

/** The classic screen where a strategist records an eligibility decision with its source. */
export const ELIGIBILITY_REVIEW = "/team/fit-review/eligibility";

/** The strip shows this many days. */
export const STRIP_DAYS = 70;

/**
 * A new ask is not started inside this many calendar days of a sponsor's
 * date (the owner's rule, 2026-12-24). Such a date raises no row under Dates.
 * It stays on the strip, drawn apart, and its notice is a click away for the
 * case where someone is asked anyway.
 *
 * An internal deadline is exempt: the office works to it whatever the day,
 * and the campus program, not the sponsor, sets it.
 */
export const ASK_FLOOR_DAYS = 30;

/** Pure. Where a date stands for a new ask: "ask" while there is room, "tight" inside the floor, "far" beyond the strip. */
export function askWindow(daysLeft: number, internal: boolean): "ask" | "tight" | "far" {
  if (daysLeft > STRIP_DAYS) return "far";
  return internal || daysLeft >= ASK_FLOOR_DAYS ? "ask" : "tight";
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const firstNameOf = (full: string): string => full.trim().split(/\s+/)[0] || full;

/** Nobody has written to them yet. */
const UNASKED: ReadonlySet<OrbitState> = new Set<OrbitState>(["new", "shortlisted"]);

const REPLY_WORD: Record<"replied_interested" | "replied_maybe" | "replied_not_now", { over: string; verb: string }> = {
  replied_interested: { over: "Interested", verb: "is interested in" },
  replied_maybe: { over: "A question", verb: "has a question about" },
  replied_not_now: { over: "Not now", verb: "said not now about" },
};

/** Pure. Today in words, and the scope: "Monday, December 21 · All communities". */
export function dateLineOf(today: string, community: string | null): string {
  const day = new Date(`${today}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  return `${day} · ${community ?? "All communities"}`;
}

/** The address of one match on its notice's page, with the evidence panel open. */
/** "both", "all three". */
const allOf = (n: number): string => (n === 2 ? "both" : `all ${numberWord(n).toLowerCase()}`);

function matchHref(opportunityId: string, investigatorId: string, slug: string | null): string {
  const href = opportunityHref(opportunityId, slug);
  return `${href}${href.includes("?") ? "&" : "?"}${EVIDENCE_PARAM}=${investigatorId}`;
}

// ---------------------------------------------------------------------------
// The rows
// ---------------------------------------------------------------------------

type NoticeView = { id: string; title: string; href: string; facts: string[]; timing: Timing | null; campus: CampusResult | null; entry: TodayNotice | null };

type Ranked = TodayRow & { wait: number; date: string; name: string };

const NO_DATE = "9999-12-31";

/** A row without the keys it was only sorted by. */
function without<T extends object, K extends keyof T>(row: T, keys: readonly K[]): Omit<T, K> {
  const out = { ...row };
  for (const k of keys) delete out[k];
  return out;
}

export type NoticeStanding = Pick<StripDate, "stage" | "standing" | "waiting" | "tier">;

/** Pure. The same rows, by notice. */
export function byNotice<T extends { opportunityId: string }>(rows: readonly T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const held = out.get(r.opportunityId);
    if (held) held.push(r);
    else out.set(r.opportunityId, [r]);
  }
  return out;
}

/**
 * Pure. Where outreach on a notice stands, read from the Outreach board and
 * the people in range. Today's strip and Insights' Ahead both ask this, so
 * the two never give one notice two stages.
 */
export function standingReader(facts: Pick<TodayFacts, "today" | "matches" | "pairs">, matchesOf: ReadonlyMap<string, TodayMatch[]> = byNotice(facts.matches), pairsOf: ReadonlyMap<string, TodayPair[]> = byNotice(facts.pairs)): { asked: (id: string) => boolean; standingOf: (id: string) => NoticeStanding } {
  const daysSince = (iso: string | null): number | null => (iso ? Math.max(0, calendarDaysBetween(iso.slice(0, 10), facts.today)) : null);
  /** Somebody on the notice has been written to. A board row that is not "ready" has had a message. */
  const asked = (id: string): boolean => (matchesOf.get(id) ?? []).some((m) => m.state !== "ready") || (pairsOf.get(id) ?? []).some((p) => OPEN_STATES.has(p.state) && !UNASKED.has(p.state));
  const firstOf = (ids: readonly string[], names: ReadonlyMap<string, string>, one: string, many: string): string => (ids.length === 1 ? `${names.get(ids[0]!) ?? "One person"} ${one}` : `${numberWord(ids.length)} people ${many}`);
  const standingOf = (id: string): NoticeStanding => {
    const board = matchesOf.get(id) ?? [];
    const range = (pairsOf.get(id) ?? []).filter((p) => OPEN_STATES.has(p.state));
    const names = new Map<string, string>([...range.map((p) => [p.investigatorId, p.name] as const), ...board.map((m) => [m.investigatorId, m.name] as const)]);
    const who = (onBoard: readonly BoardState[], inRange: readonly OrbitState[]): string[] => Array.from(new Set([...board.filter((m) => onBoard.includes(m.state)).map((m) => m.investigatorId), ...range.filter((p) => inRange.includes(p.state)).map((p) => p.investigatorId)]));
    const tiers = [...range.map((p) => p.tier as StoredTier), ...board.flatMap((m) => (m.tier ? [m.tier] : []))];
    const best = (["strong", "moderate", "exploratory", "poor"] as const).find((t) => tiers.includes(t));
    const tier = best ? orbitTier(best) : null;

    const developing = who(["pursuing", "submitted"], ["developing", "submitted"]);
    if (developing.length) return { stage: "developing", standing: firstOf(developing, names, "is developing it", "are developing it"), tier };

    // An answer of any kind: the keenest is the one said.
    const interested = who(["replied_interested"], ["interested"]);
    const question = who(["replied_maybe"], ["question"]);
    const notNow = who(["replied_not_now"], ["not_now"]);
    if (interested.length || question.length || notNow.length) {
      const standing = interested.length ? firstOf(interested, names, "is interested", "are interested") : question.length ? firstOf(question, names, "has a question", "have questions") : firstOf(notNow, names, "said not now", "said not now");
      // The board files an answer under "Needs you today" until it is replied to or settled.
      const waiting = board.some((m) => m.group === "now" && (m.state === "replied_interested" || m.state === "replied_maybe" || m.state === "replied_not_now"));
      return { stage: "answered", standing, tier, ...(waiting ? { waiting: true } : {}) };
    }

    if (asked(id)) {
      const quiet = board.filter((m) => m.state === "sent_no_reply");
      const sent = board.filter((m) => m.state === "sent_waiting");
      const bounced = board.filter((m) => m.state === "bounced");
      const since = (m: TodayMatch): string => {
        const days = daysSince(m.contactedAt);
        return days == null ? "" : days === 0 ? " · asked today" : ` · asked ${countOf(days, "day")} ago`;
      };
      if (quiet.length) return { stage: "asked", standing: quiet.length === 1 ? `No answer yet from ${quiet[0]!.name}${since(quiet[0]!)}` : `No answer yet from ${numberWord(quiet.length).toLowerCase()} people`, waiting: true, tier };
      if (sent.length) return { stage: "asked", standing: sent.length === 1 ? `Waiting on ${sent[0]!.name}${since(sent[0]!)}` : `Waiting on ${numberWord(sent.length).toLowerCase()} people`, tier };
      if (bounced.length) return { stage: "asked", standing: bounced.length === 1 ? `The message to ${bounced[0]!.name} did not arrive` : `${numberWord(bounced.length)} messages did not arrive`, waiting: true, tier };
      // Asked, by a record the board does not list: the people in range say who.
      const written = who([], ["asked", "address_failed"]);
      return { stage: "asked", standing: written.length ? firstOf(written, names, "has been asked", "have been asked") : "Someone has been asked", tier };
    }

    return { stage: "none", standing: `${names.size} in range · nobody asked`, tier };
  };

  return { asked, standingOf };
}

/** Pure. Today's page from the records on file. */
export function buildToday(facts: TodayFacts): TodayPage {
  const { today } = facts;
  const slug = facts.community?.slug ?? null;
  const daysSince = (iso: string | null): number | null => (iso ? Math.max(0, calendarDaysBetween(iso.slice(0, 10), today)) : null);

  // Who is on each notice.
  const matchesOf = byNotice(facts.matches);
  const pairsOf = byNotice(facts.pairs);

  const { asked, standingOf } = standingReader(facts, matchesOf, pairsOf);

  const views = new Map<string, NoticeView>();
  const viewOf = (id: string, fallbackTitle = "this notice"): NoticeView => {
    const known = views.get(id);
    if (known) return known;
    const entry = facts.notices.get(id) ?? null;
    let view: NoticeView = { id, title: fallbackTitle, href: opportunityHref(id, slug), facts: [], timing: null, campus: null, entry };
    if (entry) {
      const n = entry.notice;
      const campus = campusBlock({ overlay: entry.overlay, check: entry.check, finding: entry.finding, sponsor: { date: n.due, letter: n.loi != null && n.loi === n.due }, peopleAsked: asked(id), viewerId: facts.viewer.id, today, calendar: facts.calendar });
      const timing = timingOf(n, campus.block?.step === "known" ? campus.block.internalDue : null, today, facts.calendar);
      view = { ...view, title: n.title, facts: noticeFacts(n, timing, today), timing, campus };
    }
    views.set(id, view);
    return view;
  };
  const dateOf = (v: NoticeView): string => v.timing?.control ?? NO_DATE;
  const noticeLink = (v: NoticeView) => ({ title: v.title, href: v.href });
  const blank: Pick<TodayRow, "note" | "main" | "second" | "quiet" | "campus" | "subs" | "status"> = { note: null, main: null, second: null, quiet: [], campus: null, subs: [], status: null };
  /** A forecast is a notice the sponsor has announced and not yet opened. Any date on it is the sponsor's estimate. */
  const statusOf = (n: CatalogNotice): "open" | "forecast" => (n.bucket === "forecasted" ? "forecast" : "open");

  /** Eligibility the assessment left open, by match. */
  const unsettled = new Map<string, string>();
  for (const p of facts.pairs) if (p.eligibility && !p.eligibility.settled) unsettled.set(`${p.opportunityId}:${p.investigatorId}`, p.eligibility.text.replace(/[.\s]+$/, ""));

  const rows: Ranked[] = [];

  // 1 and 3 · The board's "Needs you today": answers to reply to, people to write to, a failed address, and messages with no answer.
  for (const m of facts.matches) {
    if (m.group !== "now") continue;
    const v = viewOf(m.opportunityId, m.title);
    const first = firstNameOf(m.name);
    const open: TodayAction = { do: "link", label: "Open the match", href: matchHref(m.opportunityId, m.investigatorId, slug) };
    const compose = (label: string): TodayAction => ({ do: "compose", label, opportunityId: m.opportunityId, people: [m.investigatorId] });
    const stage = (to: "pursuing" | "closed", label: string, said: string): TodayAction => ({ do: "stage", label, recipientId: m.recipientId, opportunityId: m.opportunityId, stage: to, said });
    const base = { tier: m.tier ? orbitTier(m.tier) : null, facts: v.facts, notice: noticeLink(v), date: dateOf(v), name: m.name, overWarn: false };

    if (m.state === "replied_interested" || m.state === "replied_maybe" || m.state === "replied_not_now") {
      const word = REPLY_WORD[m.state];
      const waited = daysSince(m.repliedAt);
      const answered = Boolean(m.lastSentAt && m.repliedAt && Date.parse(m.lastSentAt) > Date.parse(m.repliedAt));
      const develop = stage("pursuing", "Mark developing", `Marked ${m.name} as developing.`);
      const close = stage("closed", "Close for this round", `Closed for this round with ${m.name}.`);
      const settled = m.state === "replied_interested" ? develop : m.state === "replied_not_now" ? close : null;
      // Someone who found it by searching has had no message yet: the first one is written, not a reply.
      const searched = m.bySearch === true && !m.lastSentAt;
      const reply = compose(answered ? "Reply again" : searched ? `Write to ${first}` : "Reply");
      rows.push({
        ...blank,
        ...base,
        id: `reply:${m.recipientId}`,
        group: "you",
        kind: "reply",
        wait: waited ?? 0,
        figure: waited == null ? { value: "–", label: "Day not recorded", warn: false } : waited === 0 ? { value: "Today", label: "Just in", warn: false } : { value: String(waited), label: waited === 1 ? "Day waiting" : "Days waiting", warn: false },
        over: `${answered ? "Replied" : "Reply"} · ${word.over}${m.bySearch ? " · Found by searching" : ""}`,
        headline: `${m.name} ${word.verb} ${v.title}.`,
        body: answered
          ? `You replied ${shortDate(m.lastSentAt!.slice(0, 10), today)}. ${settled ? `It stays here until it is ${m.state === "replied_interested" ? "marked developing" : "closed"}, as it does in Outreach.` : "An answer that comes by email has to be recorded by hand."}`
          : null,
        note: m.replyNote?.trim() ? { text: m.replyNote.trim(), by: `Recorded with ${first}’s answer${m.repliedAt ? ` · ${shortDate(m.repliedAt.slice(0, 10), today)}` : ""}` } : null,
        why: answered
          ? `Here because ${first} answered, and nothing has been recorded since your reply.`
          : searched
            ? `Here because ${first} found this by searching from their own page and said they are interested. Nobody had written to them about it.`
            : `Here because ${first} answered and is waiting on you.`,
        main: answered && settled ? settled : reply,
        second: answered && settled ? reply : settled,
        quiet: [open],
      });
      continue;
    }

    if (m.state === "ready") {
      const waited = daysSince(m.addedAt);
      rows.push({
        ...blank,
        ...base,
        id: `write:${m.recipientId}`,
        group: "you",
        kind: "write",
        wait: waited ?? 0,
        figure: waited == null ? { value: "–", label: "Shortlisted", warn: false } : waited === 0 ? { value: "Today", label: "Shortlisted", warn: false } : { value: String(waited), label: waited === 1 ? "Day shortlisted" : "Days shortlisted", warn: false },
        over: "Ready to write",
        headline: `${m.name} is shortlisted for ${v.title}, and nothing has gone out.`,
        body: unsettled.has(`${m.opportunityId}:${m.investigatorId}`) ? `Check first. The assessment could not settle eligibility: ${unsettled.get(`${m.opportunityId}:${m.investigatorId}`)}.` : null,
        why: `Here because ${first} is shortlisted and no message has been sent.`,
        main: compose(`Write to ${first}`),
        quiet: [open],
      });
      continue;
    }

    if (m.state === "bounced") {
      const waited = daysSince(m.contactedAt);
      rows.push({
        ...blank,
        ...base,
        id: `address:${m.recipientId}`,
        group: "you",
        kind: "address",
        wait: waited ?? 0,
        figure: waited == null ? { value: "–", label: "Day not recorded", warn: false } : { value: waited === 0 ? "Today" : String(waited), label: waited === 0 ? "Sent" : waited === 1 ? "Day since it was sent" : "Days since it was sent", warn: false },
        over: "Address failed",
        headline: `The message to ${m.name} about ${v.title} did not arrive.`,
        body: `The address on ${first}’s profile did not accept it. Nothing else has been sent.`,
        why: "Here because the message bounced, so nobody has been asked.",
        main: facts.classic ? { do: "link", label: "Find an address", href: `/investigators/${m.investigatorId}` } : null,
        quiet: [open],
      });
      continue;
    }

    // "sent_no_reply": older than the team's reply window, with no answer.
    const waited = daysSince(m.contactedAt);
    const n = v.entry?.notice ?? null;
    const due = n?.due ?? null;
    rows.push({
      ...blank,
      ...base,
      id: `quiet:${m.recipientId}`,
      group: "quiet",
      kind: "quiet",
      wait: waited ?? 0,
      figure: waited == null ? { value: "–", label: "Day not recorded", warn: false } : { value: String(waited), label: waited === 1 ? "Day without an answer" : "Days without an answer", warn: false },
      over: "No answer yet",
      headline: `${m.name} has not answered about ${v.title}.`,
      body: [m.contactedAt ? `Asked on ${shortDate(m.contactedAt.slice(0, 10), today)}.` : null, due ? `The ${n!.loi != null && n!.loi === due ? "letter of intent" : "application"} is due ${shortDate(due, today)}, ${countOf(calendarDaysBetween(today, due), "day")} from now.` : null].filter(Boolean).join(" ") || null,
      why: `Here because the team waits ${countOf(facts.replyWindowDays, "day")} for an answer, and ${waited == null ? "longer has" : `${waited} have`} passed.`,
      main: compose(`Nudge ${first}`),
      second: stage("closed", "Let it go", `Let it go with ${m.name}.`),
      quiet: [open],
    });
  }

  // 2 · Dates: ask the campus program, or decide whom to ask.
  const dated = new Set<string>();
  for (const [id, pairs] of Array.from(pairsOf)) {
    const v = viewOf(id);
    const n = v.entry?.notice;
    if (!n || !v.timing || n.bucket === "closed") continue;
    const inRange = pairs.filter((p) => OPEN_STATES.has(p.state));
    if (!inRange.length) continue;
    const people = countOf(inRange.length, "person", "people");
    const block = v.campus?.block ?? null;

    if (block?.step === "not_asked") {
      const sponsorWorking = n.due ? timingOf(n, null, today, facts.calendar).working : null;
      dated.add(id);
      rows.push({
        ...blank,
        id: `campus:${id}`,
        group: "dates",
        kind: "campus",
        status: statusOf(n),
        wait: 0,
        date: n.due ?? NO_DATE,
        name: v.title,
        // The figure takes the date color only once the sponsor's date is inside the longest usual run-up.
        // Calendar days lead, since that is how a deadline is read; working days follow, since that is what the run-up is counted in.
        figure: sponsorWorking == null ? { value: "–", label: n.rolling ? "Rolling submissions" : "No sponsor date listed", warn: false } : { value: String(calendarDaysBetween(today, n.due!)), label: `Calendar ${calendarDaysBetween(today, n.due!) === 1 ? "day" : "days"} to the sponsor date · ${sponsorWorking} working`, warn: sponsorWorking <= RUNUP_DAYS.large },
        over: block.eyebrow,
        overWarn: true,
        headline: `Is campus running a selection for ${v.title}?`,
        body: block.body,
        facts: v.facts,
        tier: null,
        notice: noticeLink(v),
        why: block.basis === "notice" ? "Here because the notice’s own words read as a limit for each institution, and nothing about the campus process is on file." : "Here because the internal deadline comes before the sponsor’s, and nothing about it is on file.",
        quiet: [{ do: "link", label: `See the ${people}`, href: v.href }],
        campus: { opportunityId: id, payload: campusPayload(n, v.campus!, { cap: v.entry?.overlay?.cap ?? null, viewerName: facts.viewer.name, office: facts.office, today }) },
      });
      continue;
    }

    // Waiting to hear from the program is not the office's move: it is listed under "In motion".
    if (block?.step === "asked") continue;
    // A campus team is already chosen, so there is nobody to decide on, here or under New.
    if (block?.step === "selected") {
      dated.add(id);
      continue;
    }
    const unasked = inRange.filter((p) => UNASKED.has(p.state));
    if (asked(id) || !unasked.length || v.timing.working == null || v.timing.slack == null) continue;

    // Whether to raise it is a matter of calendar days: from ten weeks out, and for a sponsor's date not inside the last thirty days.
    const internal = v.timing.internal;
    const daysLeft = calendarDaysBetween(today, v.timing.control!);
    // A sponsor's date inside the floor raises no row. The strip draws it apart (`tight`, below).
    if (askWindow(daysLeft, internal) !== "ask") continue;
    const short = v.timing.slack < 0;
    // A notice that has just joined the queue is read under New first. It moves here once its date presses.
    if (!short && facts.since && v.entry?.fresh && pairs.some((p) => p.state === "new")) continue;

    const count = unasked.length;
    const cap = v.entry?.overlay?.cap ?? null;
    const sponsorKind = n.loi != null && n.loi === n.due ? "letter of intent" : "application";
    const undecided = unasked.filter((p) => p.state === "new").map((p) => p.investigatorId);
    const onlyFirst = count === 1 ? firstNameOf(unasked[0]!.name) : null;
    dated.add(id);
    rows.push({
      ...blank,
      id: `whom:${id}`,
      group: "dates",
      kind: "whom",
      status: statusOf(n),
      wait: 0,
      date: dateOf(v),
      name: v.title,
      // The figure takes the date color once the working days left are short of the usual run-up.
      figure: { value: String(daysLeft), label: `Calendar ${daysLeft === 1 ? "day" : "days"} · ${v.timing.working} working`, warn: short },
      over: internal ? `Internal deadline · ${cap === 1 ? "One per institution" : "Limited submission"}` : `${n.bucket === "forecasted" ? "Estimated sponsor date" : "Sponsor date"} · Nobody asked yet`,
      overWarn: true,
      headline: `Decide whom to ask about ${v.title}.`,
      body: `${numberWord(count)} ${count === 1 ? "person is" : "people are"} in range and none has been asked.${internal && n.due ? ` ${LSP.name} chooses who goes forward. Internal applications are due ${shortDate(v.timing.control!, today)}, and the ${sponsorKind} is due to the sponsor ${shortDate(n.due, today)}.` : ""}`,
      facts: v.facts,
      tier: null,
      notice: noticeLink(v),
      why: short
        ? `Here because this kind of application usually takes ${RUNUP_DAYS[v.timing.size]} working days, and ${v.timing.working} ${v.timing.working === 1 ? "remains" : "remain"}.`
        : `Here because the ${internal ? "internal deadline" : n.bucket === "forecasted" ? "sponsor’s estimated date" : "sponsor’s date"} is ${countOf(daysLeft, "day")} away and nobody has been asked.${internal ? "" : ` A new ask is not started inside the last ${ASK_FLOOR_DAYS} days.`}`,
      main: { do: "compare", label: onlyFirst ? `See why ${onlyFirst}` : `Compare the ${numberWord(count).toLowerCase()}`, opportunityId: id },
      second: { do: "compose", label: onlyFirst ? `Ask ${onlyFirst}` : `Ask ${allOf(count)}`, opportunityId: id, people: unasked.map((p) => p.investigatorId) },
      quiet: undecided.length ? [{ do: "dismiss", label: "Not pursuing", opportunityId: id, people: undecided, said: `Set aside ${v.title} for the team.` }] : [],
    });
  }

  // 4 · New: notices that joined the queue since the last visit. One with a date that already presses is listed under Dates instead.
  if (facts.since) {
    const subs: Array<TodaySub & { date: string }> = [];
    for (const [id, pairs] of Array.from(pairsOf)) {
      const v = viewOf(id);
      if (!v.entry?.fresh || dated.has(id) || v.entry.notice.bucket === "closed") continue;
      const fresh = pairs.filter((p) => p.state === "new");
      if (!fresh.length) continue;
      const ids = fresh.map((p) => p.investigatorId);
      const best = fresh.some((p) => p.tier === "strong") ? "strong" : fresh.some((p) => p.tier === "moderate") ? "moderate" : "exploratory";
      const whom = fresh.length === 1 ? firstNameOf(fresh[0]!.name) : allOf(fresh.length);
      subs.push({
        id,
        title: v.title,
        href: v.href,
        facts: v.facts,
        tier: orbitTier(best),
        names: `${fresh.map((p) => p.name).join(", ")}.`,
        date: dateOf(v),
        main: { do: "shortlist", label: `Shortlist ${whom}`, opportunityId: id, people: ids, said: fresh.length === 1 ? `Shortlisted ${fresh[0]!.name} for ${v.title}.` : `Shortlisted ${numberWord(fresh.length).toLowerCase()} people for ${v.title}.` },
        second: { do: "dismiss", label: "Not for us", opportunityId: id, people: ids, said: `Set aside ${v.title} for the team.` },
      });
    }
    subs.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
    if (subs.length) {
      const since = facts.since === "Overnight" ? "overnight" : facts.since.replace(/^Since/, "since");
      rows.push({
        ...blank,
        id: "new",
        group: "new",
        kind: "new",
        wait: 0,
        date: subs[0]!.date,
        name: "",
        figure: { value: String(subs.length), label: `New ${since}`, warn: false },
        over: "New · Matched to people here",
        overWarn: false,
        headline: `${numberWord(subs.length)} new ${subs.length === 1 ? "opportunity reaches" : "opportunities reach"} people ${facts.community ? `in ${facts.community.label}` : "in your communities"}.`,
        body: null,
        facts: [],
        tier: null,
        notice: null,
        why: `Here because ${subs.length === 1 ? "it" : "they"} joined the queue ${since}, and no date on ${subs.length === 1 ? "it" : "them"} presses yet.`,
        subs: subs.map((sub) => without(sub, ["date"])),
      });
    }
  }

  // 5 · Missing facts: eligibility the assessment could not settle, for someone who is about to be asked.
  for (const p of facts.pairs) {
    if (p.tier === "exploratory" || p.state !== "shortlisted" || !p.eligibility || p.eligibility.settled) continue;
    const v = viewOf(p.opportunityId);
    if (v.entry?.notice.bucket === "closed") continue;
    const first = firstNameOf(p.name);
    const open: TodayAction = { do: "link", label: "Open the match", href: matchHref(p.opportunityId, p.investigatorId, slug) };
    rows.push({
      ...blank,
      id: `fact:${p.opportunityId}:${p.investigatorId}`,
      group: "facts",
      kind: "fact",
      wait: 0,
      date: dateOf(v),
      name: p.name,
      figure: { value: "1", label: "Match held up", warn: false },
      over: "Missing fact",
      overWarn: false,
      headline: `Is ${p.name} eligible for ${v.title}?`,
      body: `The assessment could not settle it: ${p.eligibility.text.replace(/[.\s]+$/, "")}. Nothing on file answers it.`,
      facts: v.facts,
      tier: orbitTier(p.tier),
      notice: noticeLink(v),
      why: `Here because it holds up one match. ${first} is shortlisted and has not been asked.`,
      main: open,
      quiet: facts.classic ? [{ do: "link", label: "Eligibility review", href: ELIGIBILITY_REVIEW }] : [],
    });
  }

  // Under Dates the forecasts come after the open notices, since nothing can be submitted to them yet.
  const later = (r: Ranked) => (r.status === "forecast" ? 1 : 0);
  rows.sort((a, b) => TODAY_GROUPS.indexOf(a.group) - TODAY_GROUPS.indexOf(b.group) || later(a) - later(b) || b.wait - a.wait || a.date.localeCompare(b.date) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const counts: TodayCounts = { ...NO_COUNTS };
  for (const r of rows) counts[r.group] += 1;
  if (rows[0]?.group === "you" && counts.you > 1 && rows[0].wait > (rows[1]?.wait ?? 0)) rows[0] = { ...rows[0], why: "First because this has waited longest." };

  // In motion: what waits on someone else.
  const motion: Array<MotionRow & { waited: number }> = [];
  for (const m of facts.matches) {
    if (m.group !== "waiting") continue;
    const v = viewOf(m.opportunityId, m.title);
    const waited = daysSince(m.contactedAt) ?? 0;
    motion.push({ id: `wait:${m.recipientId}`, who: m.name, notice: noticeLink(v), text: `${v.title}. Asked.`, wait: `Waiting on ${firstNameOf(m.name)}, ${waited === 0 ? "since today" : countOf(waited, "day")}`, href: matchHref(m.opportunityId, m.investigatorId, slug), action: null, waited });
  }
  for (const [id, pairs] of Array.from(pairsOf)) {
    const v = viewOf(id);
    if (v.campus?.block?.step !== "asked" || !pairs.some((p) => OPEN_STATES.has(p.state))) continue;
    const waited = daysSince(v.entry?.check?.updatedAt ?? null) ?? 0;
    motion.push({ id: `campus:${id}`, who: LSP.short.replace(/^the /, ""), notice: noticeLink(v), text: `${v.title}. Asked about the internal deadline.`, wait: `Waiting on the program, ${waited === 0 ? "since today" : countOf(waited, "day")}`, href: v.href, action: "Record what they said", waited });
  }
  motion.sort((a, b) => b.waited - a.waited || a.who.localeCompare(b.who) || a.id.localeCompare(b.id));

  // The approach: every date for a notice with someone on it or in range, with where outreach on that notice stands.
  const dates: StripDate[] = [];
  const workingTo = workingDayCounter(today, facts.calendar);
  const noticed = new Set<string>([...Array.from(pairsOf).filter(([, ps]) => ps.some((p) => OPEN_STATES.has(p.state))).map(([id]) => id), ...facts.matches.map((m) => m.opportunityId)]);
  for (const id of Array.from(noticed)) {
    const v = viewOf(id);
    const n = v.entry?.notice;
    if (!n || n.bucket === "closed") continue;
    const internal = v.campus?.block?.step === "known" ? v.campus.block.internalDue : null;
    const standing = standingOf(id);
    // Sponsor and mechanism, and the amount: the facts line without its date, which the strip says itself.
    const shared = { title: n.title, href: v.href, facts: v.facts.slice(0, -1), ...standing };
    /** The office works to an internal deadline that is still ahead, so the sponsor's date sets no day of its own to ask by. */
    const led = Boolean(internal && internal >= today);
    if (internal && led) dates.push({ ...shared, id: `internal:${id}`, day: calendarDaysBetween(today, internal), date: internal, kind: "internal", sub: `${shortDate(internal, today)} · Internal deadline`, askBy: null, working: workingTo(internal) });
    if (n.due && n.due >= today) {
      const day = calendarDaysBetween(today, n.due);
      const working = workingTo(n.due);
      const askBy = led ? null : day - ASK_FLOOR_DAYS;
      const tight = standing.stage === "none" && askBy != null && askBy < 0;
      const size = v.timing?.size ?? "small";
      dates.push({ ...shared, id: `sponsor:${id}`, day, date: n.due, kind: "sponsor", sub: `${shortDate(n.due, today)} · ${tight ? "Nobody asked" : n.loi != null && n.loi === n.due ? "Letter" : "Application"}`, ...(tight ? { tight: true } : {}), askBy, working, ...(working < RUNUP_DAYS[size] ? { short: slackLine(working, size) } : {}) });
    }
  }
  dates.sort((a, b) => a.day - b.day || (a.kind === b.kind ? 0 : a.kind === "internal" ? -1 : 1) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));

  // Parent announcements: every one that is not closed, by its next date. The title is tested again here, so a caller cannot list anything else.
  const parents: ParentDate[] = [];
  const seenParents = new Set<string>();
  for (const n of facts.parents ?? []) {
    if (seenParents.has(n.id) || n.bucket === "closed" || !isParentAnnouncement(n.title, n.scope)) continue;
    seenParents.add(n.id);
    const date = n.due && n.due >= today ? n.due : null;
    parents.push({ id: n.id, title: n.title, code: n.code, date, day: date ? calendarDaysBetween(today, date) : null, when: date ? shortDate(date, today) : (n.dueNote ?? "No date listed"), forecast: n.bucket === "forecasted", href: opportunityHref(n.id, slug) });
  }
  parents.sort((a, b) => (a.date ?? NO_DATE).localeCompare(b.date ?? NO_DATE) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));

  const notes: string[] = [];
  if (facts.matching === "not_set_up") notes.push("Matching is not set up for this team, so no dates, new notices or missing facts are listed.");
  if (facts.matching === "unavailable") notes.push("The assessments could not be read just now, so dates, new notices and missing facts may be missing.");
  if (!facts.board) notes.push("The Outreach records could not be read just now, so nobody who is waiting is listed.");

  return {
    dateLine: dateLineOf(today, facts.community?.label ?? null),
    notes,
    counts,
    rows: rows.map((row) => without(row, ["wait", "date", "name"])),
    motion: motion.map((row) => without(row, ["waited"])),
    dates,
    parents,
    settled: settledLines(facts.settled ?? [], today, slug),
    needsYou: facts.matches.filter((m) => m.group === "now").length,
  };
}
