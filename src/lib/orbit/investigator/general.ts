/**
 * NIH's general announcements, for an investigator (owner's request,
 * 2026-12-31). Pure.
 *
 * A parent announcement is NIH's standing notice for an award type: the
 * Parent R01, the Parent R21. It names no subject, so it is left out of
 * matching (`announcement-scope.ts`), and before this file an investigator
 * met one only by searching for it. They are the awards most investigators
 * apply to, so Opportunities lists them in a list of their own, by their
 * next date, the same for everyone. Nothing here says one fits a person:
 * no assessment is read, and none is shown.
 *
 * Not every parent announcement is an investigator's to apply to with
 * research of their own. Three kinds are left out of the list (they stay
 * searchable):
 *
 *   - fellowships and training grants ("Parent F31", "Parent T32"), which
 *     are for trainees (owner's decisions, 2026-12-25);
 *   - changes to an award that already exists ("Type 6 Parent", "Type 7
 *     Parent"): a successor or a new institution for it, not new funding;
 *   - small business awards (SBIR, STTR), which a company applies for.
 *
 * The kind is read from the sponsor's own designation in the title, never
 * from the number or the activity code.
 */
import { sponsorParentDesignation } from "@/lib/funding-opportunities/announcement-scope";
import { calendarDaysBetween, shortDate } from "@/lib/orbit/dates";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { isParentAnnouncement } from "@/lib/orbit/opportunities/parent";
import { numberWord } from "@/lib/orbit/today-words";

const TRAINEE = /\bParent\s+[FT]\d{2}\b/i;
const EXISTING_AWARD = /\bType\s+\d+\s+Parent\b/i;
const SMALL_BUSINESS = /\b(?:SBIR|STTR|SB1|R4[1-4])\b/i;

/** Why a parent announcement is not in an investigator's list, or null where it is. */
export function leftOutOfGeneral(title: string): "trainee" | "existing_award" | "small_business" | null {
  const designation = sponsorParentDesignation(title) ?? "";
  if (EXISTING_AWARD.test(designation)) return "existing_award";
  if (TRAINEE.test(designation)) return "trainee";
  if (SMALL_BUSINESS.test(designation)) return "small_business";
  return null;
}

/** The date a notice is listed by: its next due date, or the day a forecast is expected to open. */
const nextDate = (n: CatalogNotice, today: string): string | null => (n.due && n.due >= today ? n.due : n.bucket === "forecasted" && n.opens && n.opens >= today ? n.opens : null);

/** The general announcements an investigator can apply to, the next date first. Those with no date on file come last. */
export function generalNotices(notices: Iterable<CatalogNotice>, today: string): CatalogNotice[] {
  const out: CatalogNotice[] = [];
  const seen = new Set<string>();
  for (const n of Array.from(notices)) {
    if (seen.has(n.id) || n.bucket === "closed" || !isParentAnnouncement(n.title, n.scope) || leftOutOfGeneral(n.title)) continue;
    seen.add(n.id);
    out.push(n);
  }
  const LAST = "9999-12-31";
  return out.sort((a, b) => (nextDate(a, today) ?? LAST).localeCompare(nextDate(b, today) ?? LAST) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}

/** The award type the sponsor's designation names: "R01" from "(Parent R01 Clinical Trial Not Allowed)". Null where it names none. */
const awardOf = (n: CatalogNotice): string | null => /\bParent\s+([A-Z]{1,3}\d{1,2})\b/.exec(sponsorParentDesignation(n.title) ?? "")?.[1] ?? (n.code && /^[A-Z]{1,3}\d{1,2}$/.test(n.code) ? n.code : null);

/**
 * The award's name as NIH's title gives it, ahead of the designation:
 * "Research Project Grant" from "NIH Research Project Grant (Parent R01
 * Clinical Trial Not Allowed)". A sub-programme after a dash is left off
 * ("NIH Research Education Program - Research Experiences"), since one award
 * type is said once. Null where the title has no designation to read up to.
 */
export function awardName(title: string): string | null {
  const at = title.search(/\((?:Type\s+\d+\s+)?Parent\b/i);
  if (at <= 0) return null;
  const name = title.slice(0, at).replace(/\s+/g, " ").replace(/^NIH(?:, CDC and FDA)?\s+/i, "").split(/\s[-\u2013\u2014]\s/)[0].trim();
  return name || null;
}

/** One award type on a day. `opens`: the date is the day a forecast is expected to open, not a due date. */
export type GeneralAward = { award: string; name: string | null; opens: boolean };

/** One date, and the award types it is the next date of. */
export type GeneralDay = {
  date: string;
  /** The date as it is said: "Feb 5", with its year where it is most of a year off. */
  said: string;
  /** Calendar days from today. */
  left: number;
  /** Said beside the date: "Mon · 25 days · three due". */
  when: string;
  awards: GeneralAward[];
  /** How many more award types share the date than are named. */
  more: number;
};

/** The next dates among the general announcements, for the block of them on the front of Opportunities. */
export type GeneralDates = {
  /** The nearest dates, the soonest first. */
  days: GeneralDay[];
  /** How many announcements the full list holds. */
  total: number;
};

/** A date this near is said in the color of time. Calendar days. */
export const GENERAL_SOON = 14;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const whenOf = (date: string, left: number, awards: readonly GeneralAward[]): string => {
  const parts = [WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()], left <= 0 ? "today" : left === 1 ? "tomorrow" : `${left} days`];
  // Several due the same day is said; where one of them only opens that day, the count would say too much.
  if (awards.length > 1 && awards.every((a) => !a.opens)) parts.push(`${numberWord(awards.length).toLowerCase()} due`);
  return parts.join(" · ");
};

/**
 * The block's dates, grouped by day: each award type once, on the nearest
 * date any of its announcements has (the Parent R01 has three, by kind of
 * clinical trial, and one date). The nearest `most` days are given, each
 * naming up to `each` award types. An announcement with no date on file, or
 * with no award type in its designation, is in the full list and not here.
 * Null where there is no announcement at all.
 */
export function generalDates(notices: Iterable<CatalogNotice>, today: string, most = 3, each = 4): GeneralDates | null {
  const listed = generalNotices(notices, today);
  if (!listed.length) return null;
  const byDate = new Map<string, GeneralAward[]>();
  const seen = new Set<string>();
  for (const n of listed) {
    const award = awardOf(n);
    const date = nextDate(n, today);
    if (!award || !date || seen.has(award)) continue;
    seen.add(award);
    byDate.set(date, [...(byDate.get(date) ?? []), { award, name: awardName(n.title), opens: !(n.due && n.due >= today) }]);
  }
  // `listed` is by date, so the map's order is too.
  const days = Array.from(byDate.entries()).slice(0, most).map(([date, awards]): GeneralDay => {
    const left = calendarDaysBetween(today, date);
    return { date, said: shortDate(date, today), left, when: whenOf(date, left, awards), awards: awards.slice(0, each), more: Math.max(0, awards.length - each) };
  });
  return { days, total: listed.length };
}

/** Said over the block, in small capitals. */
export const GENERAL_OVER = "Open to any field · not matched to your record";

/** The block's heading. */
export const GENERAL_LINE = "NIH general announcements";

/** Said on a general announcement's row, where a match would say why it is there. */
export const GENERAL_WHY = "Open to any field";

/** Said when the list is shown. */
export const GENERAL_NOTE = "NIH’s standing announcements for an award type, such as the Parent R01 and R21. Each is open to any field, so Prospera does not match them to anyone’s record. They are listed by their next date.";

/** Said in an opened row, where a match would give its reasons. */
export const GENERAL_OPENED = "This is NIH’s general announcement for an award type. It is open to any field, so Prospera matches it to nobody’s record. Read the notice, and say so if you are interested.";
