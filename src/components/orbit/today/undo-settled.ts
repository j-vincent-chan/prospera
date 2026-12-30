import { undoCampusAction } from "@/app/actions/orbit-campus-actions";
import { undoSetAsideNoticeAction, undoShortlistNoticeAction, undoTodayStageAction } from "@/app/actions/orbit-today-actions";
import { countOf } from "@/lib/orbit/dates";
import type { SettledUndo } from "@/lib/orbit/today-settled";

const BACK = "Undone. It is back on your list.";
const partly = (r: { undone: number; changed: number }) =>
  r.changed ? `Undone for ${countOf(r.undone, "person", "people")}. ${r.changed === 1 ? "One had" : `${r.changed} had`} been changed since and stayed as it was.` : BACK;

/** The Undo action a settled line has, with what it says once it is done. */
export async function undoSettled(u: SettledUndo): Promise<{ ok: true; message: string } | { ok: false; error: string; fixtures?: true }> {
  switch (u.do) {
    case "shortlist": {
      const r = await undoShortlistNoticeAction({ opportunityId: u.opportunityId, people: u.people });
      return r.ok ? { ok: true, message: partly(r) } : r;
    }
    case "set_aside": {
      const r = await undoSetAsideNoticeAction({ opportunityId: u.opportunityId, people: u.people });
      return r.ok ? { ok: true, message: partly(r) } : r;
    }
    case "stage": {
      const r = await undoTodayStageAction({ recipientId: u.recipientId, opportunityId: u.opportunityId, stage: u.stage, stamp: u.stamp, previous: u.previous });
      return r.ok ? { ok: true, message: BACK } : r;
    }
    case "campus": {
      const r = await undoCampusAction({ opportunityId: u.opportunityId, stamp: u.stamp, previous: u.previous });
      return r.ok ? { ok: true, message: BACK } : r;
    }
  }
}
