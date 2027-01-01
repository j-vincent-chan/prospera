/**
 * NIH's general announcements on the chart of a person's time (owner's
 * request, 2026-12-31). Pure.
 *
 * They are matched to nobody (`general.ts`), so the chart's other lanes
 * never hold one. Their dates are the ones most investigators work to, so
 * the chart marks them in a lane of their own: one mark for each day, named
 * by the award types due that day. A mark is a day and not a stretch to
 * write in. Nothing says the person should apply, so no day to start is
 * worked out, and nothing about the person is read.
 *
 * Which announcements these are is `generalNotices`' rule. One with no date
 * ahead, or with no award type in NIH's designation, is in the list the
 * marks lead to and not on the chart.
 */
import { sponsorParentDesignation } from "@/lib/funding-opportunities/announcement-scope";
import { shortDate } from "@/lib/orbit/dates";
import { generalNotices } from "@/lib/orbit/investigator/general";
import type { TimeItem } from "@/lib/orbit/investigator/time-layout";
import { generalPath, OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";

const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const longDate = (iso: string, today: string): string => `${LONG[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}${/\d{4}$/.test(shortDate(iso, today)) ? `, ${iso.slice(0, 4)}` : ""}`;
const listOf = (a: readonly string[]): string => (a.length > 2 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a.join(" and "));

/** The award type NIH's designation names: "R01" from "(Parent R01 Clinical Trial Not Allowed)". */
const awardOf = (n: CatalogNotice): string | null => /\bParent\s+([A-Z]{1,3}\d{1,2})\b/.exec(sponsorParentDesignation(n.title) ?? "")?.[1] ?? (n.code && /^[A-Z]{1,3}\d{1,2}$/.test(n.code) ? n.code : null);

/** The award types a mark names before it says how many more there are. */
export const MARK_NAMES = 3;

/** Said of every mark, where a bar says how much time there is. */
export const GENERAL_TIME_SAID = "Open to any field, so Prospera matches it to nobody’s record. It is here for its date.";

/** One mark for each day and kind of date, the nearest first. `token`: whose pages its link leads to. */
export function buildGeneralTime(notices: Iterable<CatalogNotice>, today: string, token: string = OWN_ACCOUNT): TimeItem[] {
  /** By day, and by whether it is due then or expected to open then. */
  const days = new Map<string, { date: string; opens: boolean; awards: string[] }>();
  for (const n of generalNotices(notices, today)) {
    const due = n.due && n.due >= today ? n.due : null;
    const date = due ?? (n.bucket === "forecasted" && n.opens && n.opens >= today ? n.opens : null);
    const award = awardOf(n);
    if (!date || !award) continue;
    const key = `${date}:${due ? "due" : "opens"}`;
    const day = days.get(key) ?? { date, opens: !due, awards: [] };
    if (!day.awards.includes(award)) day.awards.push(award);
    days.set(key, day);
  }
  return Array.from(days.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, d]): TimeItem => {
      const word = d.opens ? "Expected to open" : "Due";
      const many = d.awards.length > 1;
      return {
        id: `general:${key}`,
        lane: "general",
        kind: "general",
        title: `NIH’s general ${many ? "announcements" : "announcement"} for the ${listOf(d.awards)}`,
        mark: d.awards.length > MARK_NAMES ? `${d.awards.slice(0, MARK_NAMES).join(" · ")} +${d.awards.length - MARK_NAMES}` : d.awards.join(" · "),
        href: generalPath(token),
        due: d.date,
        start: null,
        short: false,
        sub: `${word} ${shortDate(d.date, today)}`,
        head: `${word} ${longDate(d.date, today)}`,
        said: GENERAL_TIME_SAID,
      };
    });
}
