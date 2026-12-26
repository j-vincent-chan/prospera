/**
 * The approach (spec section 2): the next ten weeks of dates, read once for
 * the two pictures the page draws of them. Pure: dates in, a reading out. The
 * components only draw what this and the two layouts return
 * (`today-strip-line.ts`, `today-strip-rings.ts`).
 *
 * The owner chose both pictures (2026-12-25): the line is what the page opens
 * on, and the rings are one click away. Both read the same days, counts and
 * words from here, so they can never tell two stories.
 *
 * What the reading settles:
 *
 *   - A mark for every date, by how far anyone on its notice has got and by
 *     how long a new ask can still start (`markOf`). A date nobody has been
 *     asked about never looks like one that is in hand.
 *   - Three stretches of the ten weeks, by the owner's rule that no new ask
 *     starts inside thirty days of a sponsor's date: inside thirty days, the
 *     two weeks after that ("Ask now": the last day to ask falls within two
 *     weeks), and the rest.
 *   - NIH parent announcements by day, named by award type. Wherever a day's
 *     dates are listed, its parent announcements come first (owner's request,
 *     2026-12-25).
 *   - The dates past the ten weeks, by month. A closing date more than three
 *     years away is set apart: it usually stands for "no closing date", and
 *     one of them should not set the range of all the rest.
 *
 * This file is read in the browser, so it imports only the date helpers and
 * types. The two numbers it shares with `today.ts` (`STRIP_DAYS`,
 * `ASK_FLOOR_DAYS`) are repeated here, and a test holds them equal.
 */
import { addDays, countOf, shortDate } from "@/lib/orbit/dates";
import type { ParentDate, StripDate } from "@/lib/orbit/today";

export const STRIP = {
  /** Days the pictures cover. */
  days: 70,
  /** No new ask starts inside this many days of a sponsor's date (`ASK_FLOOR_DAYS`). */
  floor: 30,
  /** "Ask now": the last day to ask falls within this many days. */
  closing: 14,
  /** A closing date further off than this is set apart from the dates by month. Three years. */
  far: 1096,
  /** The narrowest picture, in pixels. The page shows a list below this. */
  width: 780,
} as const;

/**
 * The widths a layout is worked out for, and the screen widths each is shown
 * at. Each `width` is a little under what the page gives the strip at `from`
 * (the screen less the page's side padding, less a scrollbar), so the strip
 * is never narrower than its layout assumed.
 */
export const STRIP_LAYOUTS = [
  { from: 901, to: 1099, width: 780 },
  { from: 1100, to: 1299, width: 960 },
  { from: 1300, to: null, width: 1140 },
] as const;

// ---------------------------------------------------------------------------
// The two pictures
// ---------------------------------------------------------------------------

export const STRIP_VIEWS = ["line", "rings"] as const;

export type StripView = (typeof STRIP_VIEWS)[number];

/** What the page opens on until a person chooses otherwise. */
export const DEFAULT_STRIP_VIEW: StripView = "line";

/** Holds which picture this browser last chose. It carries no identity and nothing private. */
export const STRIP_VIEW_COOKIE = "prospera_approach";
/** A year. Choosing again renews it. */
export const STRIP_VIEW_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Pure. The picture a stored value names; the line for anything else. */
export const stripViewOf = (v: unknown): StripView => (v === "rings" ? "rings" : DEFAULT_STRIP_VIEW);

export const VIEW_WORD: Record<StripView, { label: string; says: string }> = {
  line: { label: "Line", says: "Every date stacked on its day, along a line" },
  rings: { label: "Rings", says: "Every date by its distance from today, nobody asked on the left and asked on the right" },
};

// ---------------------------------------------------------------------------
// One date
// ---------------------------------------------------------------------------

/**
 * How one date is drawn. The first three are how far someone has got. The
 * rest are a date nobody has been asked about:
 *
 *   - `decide`: an internal deadline, which the office works to whatever the day;
 *   - `tight`: inside thirty days of the sponsor's date, so no new ask starts;
 *   - `lost`: the last day to ask falls before the day being looked ahead to;
 *   - `closing`: the last day to ask falls within two weeks;
 *   - `open`: there is longer than that.
 */
export type StripMark = "developing" | "answered" | "asked" | "decide" | "tight" | "lost" | "closing" | "open";

/** Pure. The mark for a date. `ahead` looks at the dates as they will stand that many days from now, if nothing changes. */
export function markOf(d: Pick<StripDate, "stage" | "kind" | "askBy">, ahead: number = 0): StripMark {
  if (d.stage !== "none") return d.stage;
  if (d.kind === "internal") return "decide";
  if (d.askBy == null) return "open";
  if (d.askBy < 0) return "tight";
  if (d.askBy < ahead) return "lost";
  return d.askBy <= ahead + STRIP.closing ? "closing" : "open";
}

/** Nobody has been asked, and there is still a day to ask by. */
export const isUnasked = (m: StripMark): boolean => m === "decide" || m === "closing" || m === "open" || m === "lost";
/** Somebody has been written to, whatever came of it. */
export const isInHand = (m: StripMark): boolean => m === "asked" || m === "answered" || m === "developing";

/** The order a day's dates are listed in: what still needs someone first, and what is too near to start last. */
const MARK_ORDER: Record<StripMark, number> = { decide: 0, closing: 1, lost: 2, open: 3, asked: 4, answered: 5, developing: 6, tight: 7 };

/** What the legend can single out. */
export const STRIP_KEYS = ["all", "unasked", "asked", "developing", "internal", "tight", "parents"] as const;

export type StripKey = (typeof STRIP_KEYS)[number];

export const KEY_WORD: Record<StripKey, string> = {
  all: "All dates",
  unasked: "Nobody asked",
  asked: "Asked",
  developing: "Developing",
  internal: "Internal deadline",
  tight: "Inside 30 days, nobody asked",
  parents: "NIH parent announcement",
};

/** Pure. Whether a date belongs to what the legend singles out. Parent announcements are not dates, so that key holds none. */
export function keyHolds(key: StripKey, d: { kind: StripDate["kind"]; mark: StripMark }): boolean {
  switch (key) {
    case "all":
      return true;
    case "unasked":
      return isUnasked(d.mark);
    case "asked":
      return d.mark === "asked" || d.mark === "answered";
    case "developing":
      return d.mark === "developing";
    case "internal":
      return d.kind === "internal";
    case "tight":
      return d.mark === "tight";
    case "parents":
      return false;
  }
}

// ---------------------------------------------------------------------------
// The ten weeks
// ---------------------------------------------------------------------------

export type StripItem = StripDate & { mark: StripMark };

export type StripDay = {
  /** Days from today. */
  day: number;
  date: string;
  /** This day's dates: the ones that still need someone first. */
  dates: StripItem[];
  /** This day's NIH parent announcements. Listed before the dates wherever both are. */
  parents: ParentDate[];
  /** "P01 · T32 · T35 +4": the award types of this day's parent announcements. Empty with none. */
  family: string;
  unasked: number;
  closing: number;
  lost: number;
  tight: number;
  /** Asked or answered. */
  asked: number;
  developing: number;
  internal: number;
};

export type StripTotals = {
  /** Dates on the line. */
  dates: number;
  /** Nobody asked, and still a day to ask by. */
  unasked: number;
  closing: number;
  lost: number;
  /** Internal deadlines with nobody asked. */
  decide: number;
  tight: number;
  /** Asked or answered. */
  asked: number;
  developing: number;
  internal: number;
  /** Dates whose standing waits on the office. */
  waiting: number;
  /** Parent announcements on the line, and the days they fall on. */
  parents: number;
  parentDays: number;
};

/** The dates past the ten weeks that fall in one stretch. */
export type LaterBucket = {
  key: string;
  /** "Mar 2–31", "April", "Jul onward", "3+ years out". */
  label: string;
  count: number;
  /** The latest date in it. */
  last: string;
  /** Closing dates more than three years away. */
  far: boolean;
  dates: StripDate[];
};

/** Parent announcements past the ten weeks that share a day; `date` is null for the ones with no date listed. */
export type LaterParents = { date: string | null; when: string; family: string; count: number };

export type StripReading = {
  today: string;
  /** How many days ahead the reading looks. */
  ahead: number;
  /** Every day on the line with a date or a parent announcement, nearest first. */
  days: StripDay[];
  byDay: ReadonlyMap<number, StripDay>;
  totals: StripTotals;
  later: LaterBucket[];
  laterCount: number;
  laterParents: LaterParents[];
  /** The last day on the line: "Mar 1". */
  end: string;
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

/** Pure. "P01 · T32 · T35 +4": the award types among some parent announcements, each once, three at most. With no type on file, how many there are. */
export function familyOf(parents: ReadonlyArray<Pick<ParentDate, "code">>): string {
  const codes = Array.from(new Set(parents.flatMap((p) => (p.code ? [p.code] : []))));
  if (!codes.length) return parents.length ? countOf(parents.length, "parent") : "";
  return codes.length > 3 ? `${codes.slice(0, 3).join(" · ")} +${codes.length - 3}` : codes.join(" · ");
}

/** Pure. "today", "tomorrow", "in 12 days". */
export const whenWords = (day: number): string => (day === 0 ? "today" : day === 1 ? "tomorrow" : `in ${countOf(day, "day")}`);

/** Pure. "Fri", for an ISO day. */
export const weekdayOf = (iso: string): string => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${iso.slice(0, 10)}T12:00:00Z`).getUTCDay()]!;

/** Pure. "Jan 6": the last day a new ask can start for a sponsor's date. */
export const askByDate = (date: string): string => shortDate(addDays(date, -STRIP.floor));

/**
 * Pure. The dates past the ten weeks, by stretch: what is left of the month
 * the line ends in, the three months after it, everything after those, and
 * apart from all of them the closing dates more than three years away. A
 * stretch with nothing in it is left out.
 */
export function laterBuckets(dates: readonly StripDate[], today: string, days: number = STRIP.days): LaterBucket[] {
  const end = addDays(today, days);
  const monthOf = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;
  const first = monthOf(end);
  const defs: Array<{ key: string; label: string; far: boolean; holds: (d: StripDate) => boolean }> = [];
  const near = (d: StripDate) => d.day <= STRIP.far;
  // What is left of the month the line ends in. Nothing, when the line ends on its last day.
  const monthEnd = addDays(`${String(Math.floor((first + 1) / 12)).padStart(4, "0")}-${String(((first + 1) % 12) + 1).padStart(2, "0")}-01`, -1);
  if (monthEnd > end) defs.push({ key: "rest", label: addDays(end, 1) === monthEnd ? shortDate(monthEnd) : `${shortDate(addDays(end, 1))}–${Number(monthEnd.slice(8, 10))}`, far: false, holds: (d) => near(d) && monthOf(d.date) === first });
  for (let i = 1; i <= 3; i++) defs.push({ key: `month:${first + i}`, label: MONTHS[(first + i) % 12]!, far: false, holds: (d) => near(d) && monthOf(d.date) === first + i });
  defs.push({ key: "onward", label: `${MONTHS[(first + 4) % 12]!.slice(0, 3)} onward`, far: false, holds: (d) => near(d) && monthOf(d.date) > first + 3 });
  defs.push({ key: "far", label: "3+ years out", far: true, holds: (d) => !near(d) });

  const past = dates.filter((d) => d.day > days);
  return defs.flatMap((def) => {
    const held = past.filter(def.holds).sort((a, b) => a.day - b.day || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
    return held.length ? [{ key: def.key, label: def.label, count: held.length, last: held[held.length - 1]!.date, far: def.far, dates: held }] : [];
  });
}

/** Pure. The ten weeks, read for both pictures. */
export function readStrip(dates: readonly StripDate[], parents: readonly ParentDate[], today: string, ahead: number = 0): StripReading {
  const byDay = new Map<number, StripDay>();
  const dayOf = (day: number, date: string): StripDay => {
    let entry = byDay.get(day);
    if (!entry) byDay.set(day, (entry = { day, date, dates: [], parents: [], family: "", unasked: 0, closing: 0, lost: 0, tight: 0, asked: 0, developing: 0, internal: 0 }));
    return entry;
  };
  const totals: StripTotals = { dates: 0, unasked: 0, closing: 0, lost: 0, decide: 0, tight: 0, asked: 0, developing: 0, internal: 0, waiting: 0, parents: 0, parentDays: 0 };

  /** One more of a kind, on its day and in all. */
  const count = (entry: StripDay, kind: "unasked" | "closing" | "lost" | "tight" | "asked" | "developing" | "internal") => {
    entry[kind] += 1;
    totals[kind] += 1;
  };
  for (const d of dates) {
    if (d.day < 0 || d.day > STRIP.days) continue;
    const mark = markOf(d, ahead);
    const entry = dayOf(d.day, d.date);
    entry.dates.push({ ...d, mark });
    totals.dates += 1;
    if (isUnasked(mark)) count(entry, "unasked");
    if (mark === "closing" || mark === "lost" || mark === "tight" || mark === "developing") count(entry, mark);
    if (mark === "asked" || mark === "answered") count(entry, "asked");
    if (mark === "decide") totals.decide += 1;
    if (d.kind === "internal") count(entry, "internal");
    if (d.waiting) totals.waiting += 1;
  }

  const beyond: ParentDate[] = [];
  for (const p of parents) {
    if (p.date != null && p.day != null && p.day >= 0 && p.day <= STRIP.days) dayOf(p.day, p.date).parents.push(p);
    else if (p.day == null || p.day > STRIP.days) beyond.push(p);
  }

  const days = Array.from(byDay.values()).sort((a, b) => a.day - b.day);
  for (const entry of days) {
    entry.dates.sort((a, b) => MARK_ORDER[a.mark] - MARK_ORDER[b.mark] || (a.kind === b.kind ? 0 : a.kind === "internal" ? -1 : 1) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
    entry.family = familyOf(entry.parents);
    totals.parents += entry.parents.length;
    if (entry.parents.length) totals.parentDays += 1;
  }

  // Past the line: the dated ones by day, nearest first, then the ones with no date listed, by what stands in for it.
  const laterParents: LaterParents[] = [];
  const dated = Array.from(new Set(beyond.flatMap((p) => (p.date ? [p.date] : [])))).sort();
  for (const date of dated) {
    const on = beyond.filter((p) => p.date === date);
    laterParents.push({ date, when: shortDate(date, today), family: familyOf(on), count: on.length });
  }
  const undated = beyond.filter((p) => !p.date);
  for (const when of Array.from(new Set(undated.map((p) => p.when)))) {
    const on = undated.filter((p) => p.when === when);
    laterParents.push({ date: null, when, family: familyOf(on), count: on.length });
  }

  const later = laterBuckets(dates, today);
  return { today, ahead, days, byDay, totals, later, laterCount: later.reduce((sum, b) => sum + b.count, 0), laterParents, end: shortDate(addDays(today, STRIP.days), today) };
}

export type StripTick = { day: number; x: number; label: string };

/** Pure. A tick for each week on the line: "Today", then the day each week starts. */
export function stripTicks(today: string, days: number = STRIP.days): StripTick[] {
  const out: StripTick[] = [];
  for (let day = 0; day <= days; day += 7) out.push({ day, x: day / days, label: day === 0 ? "Today" : shortDate(addDays(today, day), today) });
  return out;
}

// ---------------------------------------------------------------------------
// The lists: what a click on the picture opens
// ---------------------------------------------------------------------------

/** What is picked: one day, one stretch of the ten weeks, or one stretch of the dates past them. */
export type StripPick = { on: "day"; day: number } | { on: "stretch"; stretch: StripStretch } | { on: "later"; key: string };

/**
 * A stretch of the ten weeks, or a kind of date across all of them, that the
 * picture can list. "week" and "next" are the two halves of "closing": the
 * asks that close within seven days, and the ones that close the week after.
 */
export type StripStretch = "tight" | "closing" | "week" | "next" | "lost" | "open" | "decide" | "unasked" | "inHand" | "waiting";

/** Pure. Whether two picks name the same thing. */
export function samePick(a: StripPick | null, b: StripPick | null): boolean {
  if (a == null || b == null) return a === b;
  if (a.on === "day") return b.on === "day" && a.day === b.day;
  if (a.on === "stretch") return b.on === "stretch" && a.stretch === b.stretch;
  return b.on === "later" && a.key === b.key;
}

/** Pure. Whether a date belongs to a stretch, as the reading stands. */
export function inStretch(stretch: StripStretch, d: StripItem, ahead: number = 0): boolean {
  switch (stretch) {
    case "tight":
    case "closing":
    case "lost":
    case "open":
    case "decide":
      return d.mark === stretch;
    case "week":
      return d.mark === "closing" && d.askBy != null && d.askBy <= ahead + 7;
    case "next":
      return d.mark === "closing" && d.askBy != null && d.askBy > ahead + 7;
    case "unasked":
      return isUnasked(d.mark);
    case "inHand":
      return isInHand(d.mark);
    case "waiting":
      return d.waiting === true;
  }
}

export type StripList = {
  /** The day, for a day's list; null for a stretch. */
  day: string | null;
  /** The line over the title. */
  over: string;
  /** The tone of that line: plain, the date color, the parent announcements' gold, or the failure color. */
  tone: "plain" | "amber" | "gold" | "red";
  title: string;
  /** Said beside the title, smaller: "in 42 days · 26 working". */
  lead: string | null;
  note: string | null;
  noteTone: "plain" | "amber";
  /** A day's parent announcements, which come before its dates. */
  parents: ParentDate[];
  dates: StripItem[];
  /** Said where a day has parent announcements and no date. */
  empty: string | null;
};

const STRETCH_WORD: Record<StripStretch, { over: string; tone: StripList["tone"]; what: [string, string]; note: string | null }> = {
  closing: { over: "Ask now", tone: "amber", what: ["ask closes within two weeks", "asks close within two weeks"], note: "Nearest first. After its last day to ask, a date is inside 30 days and it is too late to start." },
  week: { over: "Ask now · Within seven days", tone: "amber", what: ["ask closes within seven days", "asks close within seven days"], note: "Nearest first. After its last day to ask, a date is inside 30 days and it is too late to start." },
  next: { over: "Ask now · The week after", tone: "amber", what: ["ask closes the week after", "asks close the week after"], note: "Nearest first." },
  lost: { over: "Would close unasked", tone: "red", what: ["ask closes before then", "asks close before then"], note: "Nobody has been asked, and each of these will be inside 30 days by that day." },
  tight: { over: "Inside 30 days", tone: "plain", what: ["date with nobody asked", "dates with nobody asked"], note: "Too near to start an ask. Each notice is a click away for the case where someone is asked anyway." },
  open: { over: "Time to plan", tone: "plain", what: ["date with nobody asked, and longer than two weeks to ask", "dates with nobody asked, and longer than two weeks to ask"], note: null },
  decide: { over: "Internal deadlines", tone: "amber", what: ["internal deadline with nobody asked", "internal deadlines with nobody asked"], note: "The campus program sets these, and the office works to them whatever the day." },
  unasked: { over: "Nobody asked", tone: "plain", what: ["date still to ask about", "dates still to ask about"], note: "Internal deadlines first, then by the last day to ask." },
  inHand: { over: "Asked", tone: "plain", what: ["date with someone asked, answering or developing", "dates with someone asked, answering or developing"], note: null },
  waiting: { over: "Waiting on you", tone: "amber", what: ["date with an answer or a silence to deal with", "dates with an answer or a silence to deal with"], note: "An answer nobody has replied to, a message with no answer past the team’s reply window, or an address that failed." },
};

/** Pure. What a pick lists, with the words over it. Null when the pick holds nothing any more. */
export function listOf(reading: StripReading, pick: StripPick): StripList | null {
  const { ahead } = reading;
  const plain = { day: null, tone: "plain" as const, lead: null, note: null, noteTone: "plain" as const, parents: [], empty: null };
  if (pick.on === "day") {
    const entry = reading.byDay.get(pick.day);
    if (!entry) return null;
    const first = entry.dates[0];
    const zone = pick.day < STRIP.floor ? "Inside 30 days" : pick.day < STRIP.floor + ahead ? "Would close unasked" : pick.day <= STRIP.floor + ahead + STRIP.closing ? "Ask now" : "Time to plan";
    // The sponsor's dates here that nobody has been asked about and that still have a day to ask by.
    const asks = entry.dates.filter((d) => d.stage === "none" && d.kind === "sponsor" && d.askBy != null && d.askBy >= 0);
    const note = asks.length
      ? `The last day to ask is ${askByDate(entry.date)}. No new ask starts inside 30 days of a sponsor’s date.`
      : entry.tight
        ? "Too near to start an ask. Each notice is a click away for the case where someone is asked anyway."
        : null;
    return {
      ...plain,
      day: entry.date,
      over: entry.parents.length ? `NIH parent announcement date${entry.family ? ` · ${entry.family}` : ""}` : zone,
      tone: entry.parents.length ? "gold" : zone === "Ask now" ? "amber" : zone === "Would close unasked" ? "red" : "plain",
      title: `${weekdayOf(entry.date)}, ${shortDate(entry.date)}`,
      lead: `${whenWords(entry.day)}${first ? ` · ${first.working} working` : ""}`,
      note,
      noteTone: entry.closing || entry.lost ? "amber" : "plain",
      parents: entry.parents,
      dates: entry.dates,
      empty: entry.dates.length ? null : "No date for a notice with someone in range falls on this day.",
    };
  }
  if (pick.on === "stretch") {
    const word = STRETCH_WORD[pick.stretch];
    const held = reading.days.flatMap((d) => d.dates).filter((d) => inStretch(pick.stretch, d, ahead));
    // Internal deadlines lead the dates still to ask about. Everything else is nearest first.
    if (pick.stretch === "unasked") held.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "internal" ? -1 : 1) || a.day - b.day);
    return { ...plain, over: word.over, tone: word.tone, title: `${held.length} ${held.length === 1 ? word.what[0] : word.what[1]}`, note: word.note, dates: held };
  }
  const bucket = reading.later.find((b) => b.key === pick.key);
  if (!bucket) return null;
  return {
    ...plain,
    over: `After ${reading.end}`,
    title: bucket.label,
    lead: countOf(bucket.count, "date"),
    note: bucket.far ? `${bucket.count === 1 ? "It lists" : "Each lists"} a closing date more than three years away${bucket.count === 1 ? "" : `; the latest is ${shortDate(bucket.last, reading.today)}`}. A date that far off usually stands for no closing date, so ${bucket.count === 1 ? "it is" : "these are"} kept apart from the months.` : null,
    dates: bucket.dates.map((d) => ({ ...d, mark: markOf(d, ahead) })),
  };
}
