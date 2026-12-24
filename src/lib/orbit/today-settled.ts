/**
 * Today's Settled tab: the lines a person settled in the last thirty days.
 * Pure, and types only, so the browser takes it whole.
 *
 * A settled line is the sentence the person was shown when they dealt with
 * a row, and what Undo needs to step that one change back. It is kept in
 * `orbit_today_settled`. The decision itself is not kept there: it is in the
 * record the action wrote, and Undo goes through the same Undo action the
 * line in the list uses, which refuses when the record has moved on.
 */
import type { CampusSnapshot } from "@/app/actions/orbit-campus-actions";
import type { StagePrevious } from "@/app/actions/orbit-today-actions";
import { shortDate } from "@/lib/orbit/dates";
import { opportunityHref } from "@/lib/orbit/paths";

/** How far back the Settled tab goes (the owner's choice, 2026-12-24). */
export const SETTLED_DAYS = 30;

/** The most lines read for one person. */
export const SETTLED_LIMIT = 200;

/** What Undo needs for each kind of change. Each is the input of the Undo action that already exists for it. */
export type SettledUndo =
  | { do: "shortlist"; opportunityId: string; people: Array<{ investigatorId: string; decidedAt: string }> }
  | { do: "set_aside"; opportunityId: string; people: string[] }
  | { do: "stage"; recipientId: string; opportunityId: string; stage: "pursuing" | "closed"; stamp: string; previous: StagePrevious }
  | { do: "campus"; opportunityId: string; stamp: string | null; previous: CampusSnapshot };

/** One stored line, as the table has it. */
export type SettledRecord = { id: string; rowId: string; opportunityId: string | null; noticeTitle: string | null; line: string; undo: SettledUndo | null; settledAt: string };

/** One line as the tab shows it. */
export type SettledLine = {
  id: string;
  rowId: string;
  text: string;
  /** "Dec 18", or "Today". */
  when: string;
  notice: { title: string; href: string } | null;
  undo: SettledUndo | null;
};

const UNDO_KINDS = new Set(["shortlist", "set_aside", "stage", "campus"]);

/** Pure. A stored value read as an Undo, or null when it is not one. The Undo action checks the rest when it runs. */
export function settledUndoOf(value: unknown): SettledUndo | null {
  if (!value || typeof value !== "object") return null;
  const v = value as { do?: unknown; opportunityId?: unknown };
  return typeof v.do === "string" && UNDO_KINDS.has(v.do) && typeof v.opportunityId === "string" ? (value as SettledUndo) : null;
}

/** Pure. The first day the tab reaches back to, counted from `today`. */
export function settledSince(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - SETTLED_DAYS);
  return d.toISOString().slice(0, 10);
}

/** Pure. The lines for the tab: the last thirty days, newest first. */
export function settledLines(records: readonly SettledRecord[], today: string, slug: string | null): SettledLine[] {
  const since = settledSince(today);
  return records
    .filter((r) => r.settledAt.slice(0, 10) >= since)
    .sort((a, b) => b.settledAt.localeCompare(a.settledAt) || a.id.localeCompare(b.id))
    .map((r) => {
      const day = r.settledAt.slice(0, 10);
      return {
        id: r.id,
        rowId: r.rowId,
        text: r.line,
        when: day >= today ? "Today" : shortDate(day, today),
        notice: r.opportunityId ? { title: r.noticeTitle ?? "the notice", href: opportunityHref(r.opportunityId, slug) } : null,
        undo: r.undo,
      };
    });
}
