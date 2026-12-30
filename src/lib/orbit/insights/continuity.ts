/**
 * When a person's own NIH awards end, and the last day a renewal could be
 * sent without a gap (Insights spec, 3.5). Pure. No Supabase, no clock.
 *
 * Nothing here is a rule of its own about awards. Which awards are a
 * person's own, which still run and which renew is `ownFunding`'s; NIH's
 * dates are `nih-dates.ts`; the gap and its sentence are `renewalGap`'s.
 * Those are what the person's own page uses, so the two say the same. What
 * is added is the walk from one renewal date to the next.
 *
 * It says when a date falls, never whether a renewal is being prepared:
 * nothing on record says that.
 */
import { addDays } from "@/lib/orbit/dates";
import { renewalGap } from "@/lib/orbit/people/funding";
import { nextRenewal, type RenewalCycle } from "@/lib/orbit/people/nih-dates";
import { ownFunding, type AwardFacts, type OwnAward } from "@/lib/orbit/people/profile";

/** Everyone's running awards by person. A person with null has none loaded, and one who is missing is not in Atlas. `off` is a site that does not read Atlas. Null is a read that failed. */
export type Awards = ReadonlyMap<string, readonly AwardFacts[] | null> | "off" | null;

export type Continuity = {
  /** Their own awards still running, the first to end first. All of them end inside the renewal window. */
  running: OwnAward[];
  /** The one that ends last: a gap in their NIH funding would begin the day after. */
  last: OwnAward;
  /** The gap after it if a renewal sent on the next date is funded, as their own page words it. Null for a type with no renewal date here. */
  gap: string | null;
  /** The last renewal date for which a gap can still be avoided. */
  by: RenewalCycle | null;
};

/** Pure. The last standard renewal date whose earliest start falls on or before the day after an award ends. Null when even the next date leaves a gap. */
export function lastWithoutGap(end: string, today: string): RenewalCycle | null {
  let last: RenewalCycle | null = null;
  // Each date starts later than the one before, so the first that leaves a gap ends the walk.
  for (let cycle = nextRenewal(today); !renewalGap(end, cycle).lowAny; cycle = nextRenewal(addDays(cycle.due, 1))) last = cycle;
  return last;
}

/** Pure. One person's place, or null where nothing is said of them: no awards loaded, none of their own running, or one that runs past the window. */
export function continuityOf(awards: readonly AwardFacts[] | null | undefined, today: string): Continuity | null {
  if (!awards) return null;
  const funding = ownFunding(awards, today);
  if (!funding.ending) return null;
  const end = funding.running[funding.running.length - 1]!.end;
  // Two that end the same day: the one that renews decides, because it has a date to work to.
  const renews = funding.renewable.find((a) => a.end === end);
  const last = renews ?? funding.running[funding.running.length - 1]!;
  return { running: funding.running, last, gap: renews ? renewalGap(end, nextRenewal(today)).sentence : null, by: renews ? lastWithoutGap(end, today) : null };
}

/** Pure. NIH's renewal dates from today to `until`. */
export function renewalDates(today: string, until: string): string[] {
  const out: string[] = [];
  for (let { due } = nextRenewal(today); due <= until; { due } = nextRenewal(addDays(due, 1))) out.push(due);
  return out;
}
