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
import { shortDate } from "@/lib/orbit/dates";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { isParentAnnouncement } from "@/lib/orbit/opportunities/parent";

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

/** The next dates among the general announcements, for the line of them on the front of Opportunities. */
export type GeneralDates = {
  /** One per award type, the nearest first. `opens`: the date is the day a forecast is expected to open, not a due date. */
  dates: Array<{ award: string; date: string; /** The date as it is said: "Feb 5", with its year where it is most of a year off. */ said: string; opens: boolean }>;
  /** How many announcements the full list holds. */
  total: number;
};

/**
 * The line's dates: each award type once, by the nearest date any of its
 * announcements has (the Parent R01 has two, with and without a clinical
 * trial, and one date). An announcement with no date on file, or with no
 * award type in its designation, is in the full list and not on the line.
 * Null where there is no announcement at all.
 */
export function generalDates(notices: Iterable<CatalogNotice>, today: string, most = 5): GeneralDates | null {
  const listed = generalNotices(notices, today);
  if (!listed.length) return null;
  const dates: GeneralDates["dates"] = [];
  const seen = new Set<string>();
  for (const n of listed) {
    const award = awardOf(n);
    const date = nextDate(n, today);
    if (!award || !date || seen.has(award)) continue;
    seen.add(award);
    dates.push({ award, date, said: shortDate(date, today), opens: !(n.due && n.due >= today) });
  }
  return { dates: dates.slice(0, most), total: listed.length };
}

/** Said over the line of next dates. */
export const GENERAL_LINE = "NIH general announcements";

/** Said on a general announcement's row, where a match would say why it is there. */
export const GENERAL_WHY = "Open to any field";

/** Said when the list is shown. */
export const GENERAL_NOTE = "NIH’s standing announcements for an award type, such as the Parent R01 and R21. Each is open to any field, so Prospera does not match them to anyone’s record. They are listed by their next date.";

/** Said in an opened row, where a match would give its reasons. */
export const GENERAL_OPENED = "This is NIH’s general announcement for an award type. It is open to any field, so Prospera matches it to nobody’s record. Read the notice, and say so if you are interested.";
