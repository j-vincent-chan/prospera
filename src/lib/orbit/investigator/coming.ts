/**
 * "Coming soon" on the front of an investigator's Opportunities: forecasts
 * an early look flags for them (`forecast_early_looks`). Pure.
 *
 * A forecast has no assessment: the sponsor has published a short summary
 * and nothing else. An early look reads that summary against a person's
 * record and gives one of the four grade words. The ones that came back
 * Strong for this person are listed here, so they hear of a notice before
 * it opens.
 *
 * As everywhere on the investigator's side: no tier, no score, no gap. The
 * look's own sentence names a gap, so it is not shown here. Every row says
 * the same thing, once, over the list: what an early look is, and that it
 * is not an assessment.
 *
 * A forecast leaves this list when it opens. From then on it is a notice
 * like any other, and reaches the person as a match once it is assessed.
 */
import { shortDate } from "@/lib/orbit/dates";
import type { CatalogNotice } from "@/lib/orbit/opportunities/catalog";
import { isParentAnnouncement } from "@/lib/orbit/opportunities/parent";

/** A forecast an early look flags for the person, as the catalog has it now. */
export type ComingNotice = { notice: CatalogNotice; noticeUrl: string | null };

export type ComingRow = {
  id: string;
  title: string;
  /** "NIH · NIDDK · U24". */
  source: string;
  /** "Expected to open about Mar 15", or that no date is given. */
  when: string;
  /** The date has passed and the notice is still a forecast. */
  overdue: boolean;
  /** The sponsor's own page for the forecast. */
  noticeUrl: string | null;
};

export type MeComing = { rows: ComingRow[]; /** How many more there are than are shown. */ more: number };

export const COMING_OVER = "Coming soon";
export const COMING_LINE = "Forecasts that may fit your work";
/** Said once over the list: what puts a forecast here, and what that is not. */
export const COMING_NOTE = "These are not open yet. Prospera read each sponsor’s short summary against your record and thinks each may fit. That is an early look, not a full assessment, and it says nothing about eligibility.";

/** How many are shown before "and N more". */
export const COMING_SHOWN = 5;

/**
 * Pure. The list, the soonest expected opening first and those with no date
 * last. Left out: a notice that is no longer a forecast, one of NIH's
 * general announcements, and one the person already has a card for, which
 * is on their own list. Null where nothing is left to show.
 */
export function buildComing(flagged: readonly ComingNotice[], mine: ReadonlySet<string>, today: string): MeComing | null {
  const kept = flagged.filter((f) => f.notice.bucket === "forecasted" && !mine.has(f.notice.id) && !isParentAnnouncement(f.notice.title, f.notice.scope));
  const seen = new Set<string>();
  const once = kept.filter((f) => (seen.has(f.notice.id) ? false : (seen.add(f.notice.id), true)));
  const opens = (f: ComingNotice) => f.notice.opens ?? null;
  once.sort((a, b) => {
    const x = opens(a), y = opens(b);
    return x && y ? x.localeCompare(y) || a.notice.title.localeCompare(b.notice.title) : x ? -1 : y ? 1 : a.notice.title.localeCompare(b.notice.title);
  });
  if (!once.length) return null;
  const rows = once.slice(0, COMING_SHOWN).map(({ notice: n, noticeUrl }): ComingRow => {
    const overdue = Boolean(n.opens && n.opens < today);
    return {
      id: n.id,
      title: n.title,
      source: [n.funder, ...n.ics, n.code ?? n.mechanism].filter(Boolean).join(" · "),
      when: n.opens ? `${overdue ? "Was expected to open about" : "Expected to open about"} ${shortDate(n.opens, today)}` : "Opening date not announced",
      overdue,
      noticeUrl,
    };
  });
  return { rows, more: once.length - rows.length };
}
