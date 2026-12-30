/**
 * What an investigator plans for themselves (investigator plan, step 8):
 * weeks away, their answers to the checks, and the day something they put
 * off comes back. What they bookmarked is laid over it for their pages
 * (`withBookmarks`); a bookmark is not private, and is kept apart. Pure, and small enough for the browser.
 *
 * It is laid over what the loaders read and changes none of it. Without a
 * plan (a personal link, someone else looking, a database without the
 * tables) every page is built exactly as before.
 *
 *   - **A week away** is left out of every count of working days, through
 *     the calendar the counts already take (`dates.ts`), so each day to
 *     start moves with it.
 *   - **A bring-back day** counts only while "Not now" is still their
 *     answer. On that day the opportunity is on Today again.
 *   - **An answer to a check** is kept under the question as it was asked. If the
 *     notice changes and asks something else, the old answer does not stand for it.
 */
import { addDays, type HolidayCalendar, type PersonCalendar, type TeamCalendar } from "@/lib/orbit/dates";
import type { CardFacts, InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { answerOf } from "@/lib/orbit/investigator/pursuits";

export const CHECK_CODES = ["record", "lead:early", "lead:career", "lead:text", "trial:not_allowed", "trial:required", "room"] as const;
export type CheckCode = (typeof CHECK_CODES)[number];
export const CHECK_ANSWERS = ["yes", "no"] as const;
export type CheckAnswer = (typeof CHECK_ANSWERS)[number];
export type CheckAnswers = Partial<Record<CheckCode, CheckAnswer>>;

/** `savedAt`: when they bookmarked it, from their bookmarks and not from the private note. */
export type NoticeNote = { savedAt: string | null; checks: CheckAnswers; back: string | null };
/** `none`: the tables are not there, so nothing is offered. `unread`: they are, and could not be read just now. */
export type MePlan = { state: "ready" | "none" | "unread"; away: string[]; notes: ReadonlyMap<string, NoticeNote>; /** Their bookmarks could not be read (a database without the table): no bookmark is offered. */ noBookmarks?: true };
export const NO_PLAN: MePlan = { state: "none", away: [], notes: new Map() };

/** How many weeks can be marked: this one and those after it. */
export const AWAY_WEEKS = 26;

/** Pure. The Monday of a day's week. */
export const mondayOf = (iso: string): string => addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));

/** Pure. The Mondays that can be marked. */
export const weeksAhead = (today: string): string[] => Array.from({ length: AWAY_WEEKS }, (_, i) => addDays(mondayOf(today), i * 7));

/** Pure. The team's calendar with the person's weeks away in it. The same calendar where there are none. */
export function calendarOf(holidays: TeamCalendar, plan: Pick<MePlan, "away">): HolidayCalendar {
  return plan.away.length ? ({ holidays, away: plan.away } satisfies PersonCalendar) : holidays;
}

/** Pure. The notices whose day has come, whether or not they were put off since: the loader keeps only those that were. */
export const dueBack = (plan: MePlan, today: string): string[] => Array.from(plan.notes).filter(([, n]) => n.back != null && n.back <= today).map(([id]) => id);

/**
 * Pure. The same plan with the person's bookmarks on it, by notice and when.
 * A plan that is not kept or could not be read is returned as it is: the
 * pages then offer no bookmark. Nor do they where the bookmarks themselves
 * could not be read.
 */
export function withBookmarks(plan: MePlan, marks: ReadonlyMap<string, string> | null): MePlan {
  if (plan.state !== "ready") return plan;
  if (!marks) return { ...plan, noBookmarks: true };
  const notes = new Map(Array.from(plan.notes, ([id, n]): [string, NoticeNote] => [id, { ...n, savedAt: marks.get(id) ?? null }]));
  for (const [id, at] of marks) if (!notes.has(id)) notes.set(id, { savedAt: at, checks: {}, back: null });
  return { ...plan, notes };
}

/** Pure. The notices bookmarked, the latest first. */
export const savedIds = (plan: MePlan): string[] => (plan.noBookmarks ? [] : Array.from(plan.notes)).filter(([, n]) => n.savedAt).sort((a, b) => b[1].savedAt!.localeCompare(a[1].savedAt!)).map(([id]) => id);

/** Pure. The same facts with the person's own plan on each card. */
export function withPlan(facts: InvestigatorFacts, plan: MePlan): InvestigatorFacts {
  if (plan.state !== "ready") return facts;
  const add = (c: CardFacts): CardFacts => {
    const note = plan.notes.get(c.opportunityId);
    const back = answerOf(c)?.value === "not_now" ? (note?.back ?? null) : null;
    return { ...c, plan: { saved: plan.noBookmarks ? null : Boolean(note?.savedAt), checks: note?.checks ?? {}, back, due: back != null && back <= facts.today && c.notice.bucket !== "closed" } };
  };
  return { ...facts, cards: facts.cards.map(add), ...(facts.kept ? { kept: facts.kept.map(add) } : {}) };
}
