/**
 * An investigator's Today (investigator plan, step 1): the cards of their
 * own page as one ordered list, worked without leaving it. Pure.
 *
 * It holds the same cards as `buildInvestigatorPage`, no more and no fewer,
 * in the same words. What it adds is an order, a figure for each row and a
 * line saying why the row is where it is.
 *
 *   - **Waiting on you** is what a person sent and nobody has answered. A
 *     date within `NEAR_DAYS` working days comes first, then whoever has
 *     waited longest.
 *   - **Back again** is what they put off until a day that has come (`plan.ts`).
 *   - **Found for you** is what nobody sent, in the page's own order: the
 *     soonest date first, and what "outside my work" moved after the rest.
 *   - **Answered** is everything with an answer, which can be changed.
 *   - **In motion** is what they said yes to and the office still has open.
 *
 * Working days, the holiday list and the usual run-up are the ones the
 * strategists' screens use, so both say the same about a date. Nothing here
 * comes from an assessment: no tier, no score, no gap.
 */
import { calendarDaysBetween, shortDate, workingDaysBetween, type HolidayCalendar } from "@/lib/orbit/dates";
import type { MeGroup } from "@/lib/orbit/investigator/me-words";
import { buildInvestigatorPage, MAX_CARDS, orderCards, type Card, type CardFacts, type InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { buildPursuits } from "@/lib/orbit/investigator/pursuits";
import { money } from "@/lib/orbit/opportunities/model";
import { timingOf } from "@/lib/orbit/opportunity/model";
import { slackLine, slackOf, type RunupSize } from "@/lib/orbit/runup";

/** A date this many working days ahead, or fewer, puts a row that waits on the person first. */
export const NEAR_DAYS = 10;

export type MeRow = {
  id: string;
  /** A count, or "Rolling" where applications are taken at any time. Null where the notice has no date to count to. */
  figure: { value: string; label: string; warn: boolean } | null;
  /** Who sent it, or that nobody did. */
  over: string;
  facts: string[];
  /** Why the row is here, in a sentence. */
  why: string | null;
  card: Card;
};

export type MeMotion = { id: string; title: string; text: string };

export type MeToday = {
  dateLine: string;
  office: string;
  rows: Record<MeGroup, MeRow[]>;
  motion: MeMotion[];
  empty: string | null;
  /** Weeks the person is away are left out of the counts. */
  away: boolean;
  /** Their own plans could not be read just now. Set by the page. */
  unread?: boolean;
};

const day = (iso: string): string => iso.slice(0, 10);
const longDay = (iso: string): string => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

type Near = { on: string; left: number; campus: boolean };

/** What the notice's own date asks for, as the strategists' pages have it: a letter where the next date is a letter's. */
const sizeOf = (c: CardFacts, today: string, calendar: HolidayCalendar): RunupSize => timingOf(c.notice, null, today, calendar).size;

/** The next date the person has to meet: the campus's own where one is ahead, otherwise the sponsor's. */
function nextDate(c: CardFacts, today: string, calendar: HolidayCalendar): Near | null {
  const campus = c.limited?.internalDue ? day(c.limited.internalDue) : null;
  if (campus && campus >= today) return { on: campus, left: workingDaysBetween(today, campus, calendar), campus: true };
  const due = c.notice.due ? day(c.notice.due) : null;
  return due && due >= today ? { on: due, left: workingDaysBetween(today, due, calendar), campus: false } : null;
}

function factsOf(c: CardFacts, card: Card, near: Near | null, today: string, size: RunupSize): string[] {
  const n = c.notice;
  return [
    card.overline || null,
    n.ceiling != null ? `Up to ${money(n.ceiling)}` : null,
    near?.campus ? `Campus deadline ${shortDate(near.on, today)}` : null,
    n.due ? `${size === "letter" ? "Letter of intent" : "Due"} ${shortDate(n.due, today)}` : n.dueNote,
    // The usual run-up is for a whole application, so it is not said beside a campus deadline.
    near && !near.campus ? slackLine(near.left, size) : null,
  ].filter((f): f is string => Boolean(f));
}

function rowOf(c: CardFacts, card: Card, group: MeGroup, today: string, calendar: HolidayCalendar): MeRow {
  const near = nextDate(c, today, calendar);
  const inv = c.invitation;
  const first = inv?.senderName?.trim().split(/\s+/)[0] || null;
  const size = sizeOf(c, today, calendar);
  const short = near ? !near.campus && slackOf(near.left, size) < 0 : false;
  const dated = near ? { value: String(near.left), label: `working ${near.left === 1 ? "day" : "days"} ${near.campus ? "to the campus deadline" : "left"}`, warn: short || near.left <= NEAR_DAYS } : null;
  // Where applications are taken at any time, the place of the count says so.
  const found = dated ?? (c.notice.rolling ? { value: "Rolling", label: "no deadline", warn: false } : null);
  const base = { id: c.opportunityId, over: card.from.replace(/\.$/, ""), facts: factsOf(c, card, near, today, size), card };

  if (group === "waiting" && inv) {
    if (near && near.left <= NEAR_DAYS) return { ...base, figure: dated, why: `Near the top because ${near.campus ? "the campus deadline" : "the due date"} is close.` };
    const waited = Math.max(0, calendarDaysBetween(day(inv.sentAt), today));
    return { ...base, figure: { value: String(waited), label: waited === 1 ? "day waiting" : "days waiting", warn: false }, why: `Here because ${first ?? card.from.split(" sent you")[0]} is waiting for your answer.` };
  }
  if (group === "back") return { ...base, figure: found, why: card.plan?.backSaid ?? null };
  if (group === "found") return { ...base, figure: found, why: card.later };
  return { ...base, figure: null, why: null };
}

/** Pure. */
export function buildMeToday(facts: InvestigatorFacts, calendar: HolidayCalendar): MeToday {
  const { today } = facts;
  const page = buildInvestigatorPage(facts);
  // The same cards in the same order, so each built card sits beside the facts it was built from.
  const ordered = orderCards(facts.cards).slice(0, MAX_CARDS);
  const rows: Record<MeGroup, MeRow[]> = { waiting: [], back: [], found: [], answered: [] };
  const urgency = new Map<string, { near: number; sent: string }>();

  ordered.forEach((c, i) => {
    const card = page.cards[i]!;
    const group: MeGroup = card.plan?.due ? "back" : card.answer ? "answered" : card.invited ? "waiting" : "found";
    rows[group].push(rowOf(c, card, group, today, calendar));
    if (group === "waiting") {
      const left = nextDate(c, today, calendar)?.left ?? Infinity;
      urgency.set(c.opportunityId, { near: left <= NEAR_DAYS ? left : Infinity, sent: c.invitation!.sentAt });
    }
  });
  rows.waiting.sort((a, b) => {
    const [x, y] = [urgency.get(a.id)!, urgency.get(b.id)!];
    if (x.near !== y.near) return x.near < y.near ? -1 : 1;
    return x.sent.localeCompare(y.sent);
  });

  const stage = new Map(facts.cards.map((c) => [c.opportunityId, c.stage ?? null]));
  const motion = buildPursuits(facts)
    .yes.filter((p) => !["outcome", "parked", "closed"].includes(stage.get(p.id) ?? ""))
    .map((p) => ({ id: p.id, title: p.title, text: p.next }));

  return { dateLine: `${longDay(today)} · ${facts.person.name}`, office: facts.office, rows, motion, empty: page.empty, away: typeof calendar !== "string" };
}
