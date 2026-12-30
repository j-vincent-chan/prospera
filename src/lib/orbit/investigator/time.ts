/**
 * "Your time and your money", the chart on an investigator's Today
 * (investigator plan, step 5): when to start writing each opportunity, over
 * the person's own grants and the next day to renew one. Pure.
 *
 * Nothing here has a rule of its own.
 *   - Which opportunities, and which lane, is Today's list (`today.ts`).
 *   - The date worked to, the working days left and what one usually takes
 *     are `timingOf`'s, as on the strategists' pages. The day to start is the
 *     day on which those leave exactly nothing to spare (`startByOf`).
 *   - Which grants are the person's own, which are still running, which
 *     renew on NIH's R01 cycle and when that is due are `ownFunding`'s and
 *     `nextRenewal`'s, as on the office's profile of the person.
 *
 * Weeks the person marked as away are in the calendar this is given, so
 * every count leaves them out, and the words beside it say how many days.
 *
 * Every bar comes with its facts in words, so the picture is never the only
 * way to them.
 */
import { awayDaysBetween, calendarDaysBetween, countOf, shortDate, workingDaysBetween, type HolidayCalendar } from "@/lib/orbit/dates";
import { weeksAhead, type MePlan } from "@/lib/orbit/investigator/plan";
import type { InvestigatorFacts } from "@/lib/orbit/investigator/model";
import { placeOf } from "@/lib/orbit/investigator/me-pursuits";
import type { TimeFunding, TimeItem, TimeLane, TimeOpen } from "@/lib/orbit/investigator/time-layout";
import type { MeToday } from "@/lib/orbit/investigator/today";
import { opportunityPath, OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import { timingOf } from "@/lib/orbit/opportunity/model";
import type { GrantsAnswer } from "@/lib/orbit/people/atlas-source";
import { awardTypesOf } from "@/lib/orbit/people/award-kind";
import { nextRenewal } from "@/lib/orbit/people/nih-dates";
import { ownFunding, wholeMonths } from "@/lib/orbit/people/profile";
import { RENEWAL_WINDOW_MONTHS, SOON_DAYS } from "@/lib/orbit/people/profile-rules";
import { RUNUP_DAYS, startByOf, type RunupSize } from "@/lib/orbit/runup";

const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const longDate = (iso: string): string => `${LONG[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
const fullDate = (iso: string): string => `${longDate(iso)}, ${iso.slice(0, 4)}`;
/** "January 4", with its year where a bare day would mislead. */
const startDate = (iso: string, today: string): string => (/\d{4}$/.test(shortDate(iso, today)) ? fullDate(iso) : longDate(iso));

type Words = Pick<TimeItem, "due" | "start" | "sub" | "head" | "said" | "short">;

/** "5 days you are away are left out." Null where none are. */
export function awayWords(from: string, to: string, calendar: HolidayCalendar): string | null {
  const n = awayDaysBetween(from, to, calendar);
  return n ? `${countOf(n, "working day")} you are away ${n === 1 ? "is" : "are"} left out.` : null;
}

/** The day to start and the words for it, from a due date and the working days left. */
function wordsFor(label: string, due: string, size: RunupSize, left: number, what: string, today: string, calendar: HolidayCalendar): Words {
  const usual = RUNUP_DAYS[size];
  const slack = left - usual;
  const by = `${label} ${shortDate(due, today)}`;
  const have = `You have ${countOf(left, "working day")}`;
  const away = awayWords(today, due, calendar);
  const tail = away ? ` ${away}` : "";
  if (slack < 0) return { due, start: null, short: true, sub: `${by} · less time than usual`, head: "Less time than usual", said: `${have}. ${what} usually takes ${usual}.${tail}` };
  const start = startByOf(due, size, calendar);
  const first = start <= today;
  return {
    due,
    start,
    short: false,
    sub: `${by} · ${first ? "start today" : `start by ${shortDate(start, today)}`}`,
    head: first ? "Start today" : `Start by ${startDate(start, today)}`,
    said: `${have}, ${slack ? `${slack} more than it usually takes` : "exactly what it usually takes"}.${tail}`,
  };
}

/** Sent in, set aside or closed for this round: there is nothing left to start. */
const DONE = new Set(["submitted", "outcome", "parked", "closed"]);

/** Pure. The opportunities, and those with no date to draw. `page` is the Today built from the same facts. */
export function buildMeTime(facts: InvestigatorFacts, page: Pick<MeToday, "rows">, calendar: HolidayCalendar, plan?: Pick<MePlan, "state" | "away">, /** Whose pages its links lead to. */ token: string = OWN_ACCOUNT): TimeOpen {
  const { today } = facts;
  const byId = new Map(facts.cards.map((c) => [c.opportunityId, c]));
  const items: TimeItem[] = [];
  const undated: TimeOpen["undated"] = [];
  const add = (lane: TimeLane, ids: readonly string[]) => {
    for (const id of ids) {
      const c = byId.get(id);
      if (!c || (c.stage && DONE.has(c.stage)) || (lane === "pursuing" && placeOf(c) !== "yes")) continue;
      const n = c.notice;
      const t = timingOf(n, c.limited?.internalDue?.slice(0, 10) ?? null, today, calendar);
      const due = t.control?.slice(0, 10) ?? null;
      if (!due || due < today || t.working == null) {
        undated.push({ id, lane, title: n.title, href: opportunityPath(token, id), said: n.dueNote ?? "No date on file." });
        continue;
      }
      const letter = t.size === "letter";
      const label = t.internal ? "Campus deadline" : letter ? "Letter of intent" : n.bucket === "forecasted" ? "Expected" : "Due";
      items.push({ id, lane, kind: "opportunity", title: n.title, href: opportunityPath(token, id), ...wordsFor(label, due, t.size, t.working, letter ? "A letter" : "One like this", today, calendar) });
    }
  };
  add("waiting", page.rows.waiting.map((r) => r.id));
  // What is back stands where it came from.
  for (const r of page.rows.back) add(r.card.invited ? "waiting" : "found", [r.id]);
  add("found", page.rows.found.map((r) => r.id));
  add("pursuing", page.rows.answered.map((r) => r.id));
  return { today, items, undated, ...(plan?.state === "ready" ? { weeks: weeksAhead(today).map((on) => ({ on, away: plan.away.includes(on) })) } : {}) };
}

const listOf = (a: readonly string[]): string => (a.length > 2 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a.join(" and "));

/** Pure. The person's own grants, the next day to renew one, and what is said where there is nothing to draw. */
export function buildMeFunding(answer: GrantsAnswer, today: string, calendar: HolidayCalendar): TimeFunding {
  if (answer.state === "not_in_atlas") return { items: [], note: "Prospera does not hold your grants yet, so none are drawn. The other dates here are complete." };
  if (answer.state === "unavailable") return { items: [], note: "Your grants could not be read just now. The other dates here are complete." };
  const own = ownFunding(answer.grants, today);
  if (!own.loaded) return { items: [], note: "Your NIH grants are not loaded yet. That is not the same as having none." };

  const items: TimeItem[] = [];
  if (own.renewable.length) {
    const { due } = nextRenewal(today);
    const types = Array.from(new Set(own.renewable.flatMap((g) => g.types)));
    const words = wordsFor("Due", due, "large", workingDaysBetween(today, due, calendar), "A renewal", today, calendar);
    items.push({ id: "renewal", lane: "funding", kind: "renewal", title: `Next renewal date for your ${listOf(types)}${types.length === 1 && own.renewable.length > 1 ? "s" : ""}`, href: null, ...words, said: `${words.said} A renewal already in review is not on record here.` });
  }
  // A date the person changed is said to be theirs.
  const changed = new Map((answer.grants ?? []).flatMap((g) => (g.corrected ? [[g.key, ` ${g.corrected}.`] as const] : [])));
  const renews = new Set(own.renewable.map((g) => g.key));
  for (const g of own.running) {
    const kind = g.types.join(" and ");
    const other = !renews.has(g.key) && wholeMonths(today, g.end) <= RENEWAL_WINDOW_MONTHS;
    items.push({
      id: `grant:${g.key}`,
      lane: "funding",
      kind: "grant",
      title: [kind, g.title].filter(Boolean).join(" "),
      href: null,
      due: g.end,
      start: null,
      short: calendarDaysBetween(today, g.end) < SOON_DAYS,
      sub: `ends ${shortDate(g.end)}, ${g.end.slice(0, 4)}`,
      head: `Ends ${fullDate(g.end)}`,
      said: `${other ? `No renewal date is given: ${kind ? `${kind} awards follow` : "this kind of award may follow"} another NIH cycle.` : "Your own grant."}${changed.get(g.key) ?? ""}`,
    });
  }
  const typesOf = new Map((answer.grants ?? []).map((g) => [g.key, awardTypesOf(g.number).join(" and ")]));
  for (const g of own.shared) {
    items.push({
      id: `grant:${g.key}`,
      lane: "funding",
      kind: "shared",
      title: [typesOf.get(g.key), g.title].filter(Boolean).join(" "),
      href: null,
      due: g.end,
      start: null,
      short: false,
      sub: g.end ? `ends ${shortDate(g.end)}, ${g.end.slice(0, 4)}` : "no end date on record",
      head: g.end ? `Ends ${fullDate(g.end)}` : "No end date on record",
      said: `A center, training or campus program, shown apart from your own grants.${changed.get(g.key) ?? ""}`,
    });
  }
  return { items, note: own.running.length ? null : "No grant of your own is running with an end date on record." };
}
