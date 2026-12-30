import { changeMorningAction, addMorningAction, saveMorningRecordAction, undoMorningAction, undoMorningRecordAction } from "@/app/actions/orbit-morning-actions";
import { clearCampusAction, recordCampusAction, undoCampusAction } from "@/app/actions/orbit-campus-actions";
import { closeSettledAction, recordSettledAction } from "@/app/actions/orbit-settled-actions";
import type { ActionStep, MorningPlan } from "@/lib/orbit/morning/draft";
import type { MorningNotice } from "@/lib/orbit/morning/model";

/**
 * Saving one notice's editor. The campus reply is the team's record, the note
 * and reminder are one row and each action another, so a save is several
 * writes: the reply first, because the deadline in it limits the reminder.
 *
 * If one is refused the rest stop. What was saved stays saved and can be
 * undone, and the answer says which part was not.
 */
type Refused = { ok: false; error: string; fixtures?: true };
export type Answer = { ok: true } | Refused;
export type UndoStep = () => Promise<Answer>;

export type SaveResult = {
  /** One for each part that was saved, in the order they were saved. */
  undo: UndoStep[];
  /** The added lines that are on file now, and whether the typed one is. */
  added: string[];
  typed: boolean;
  failed: { part: "reply" | "record" | "actions"; error: string; fixtures: boolean } | null;
};

const LOST: Refused = { ok: false, error: "That did not go through. Try again." };
/** An answer, whatever happened to the connection. */
async function ask<R extends { ok: boolean }>(call: () => Promise<R | Refused>): Promise<R | Refused> {
  try {
    return await call();
  } catch {
    return LOST;
  }
}

/** The line kept for All's Settled tab. The reply is saved whether or not this is. */
async function keepLine(n: MorningNotice, text: string, undo: { stamp: string | null; previous: Extract<Awaited<ReturnType<typeof recordCampusAction>>, { ok: true }>["previous"] }): Promise<string | null> {
  const r = await ask(() => recordSettledAction({ rowId: `campus:${n.id}`, opportunityId: n.id, title: n.title, text, undo: { do: "campus", opportunityId: n.id, ...undo } }));
  return r.ok ? r.id : null;
}

const actionCall = (n: MorningNotice, s: ActionStep) => (s.do === "add" ? addMorningAction({ opportunityId: n.id, label: s.label }) : s.do === "edit" ? changeMorningAction({ do: "edit", id: s.id, label: s.label }) : changeMorningAction({ do: s.do, id: s.id }));

export async function saveNotice(n: MorningNotice, plan: MorningPlan): Promise<SaveResult> {
  const out: SaveResult = { undo: [], added: [], typed: false, failed: null };
  const stop = (part: NonNullable<SaveResult["failed"]>["part"], r: { error: string }): SaveResult => ({ ...out, failed: { part, error: r.error, fixtures: "fixtures" in r && r.fixtures === true } });

  if (plan.reply) {
    const { reply } = plan;
    // The team's own note on the reply goes back with it, since saving replaces the whole record.
    const r = await ask(() => (reply.do === "clear" ? clearCampusAction({ opportunityId: n.id }) : recordCampusAction({ opportunityId: n.id, state: reply.state, reportedDue: reply.reportedDue, note: n.campus?.teamNote ?? null })));
    if (!r.ok) return stop("reply", r);
    const change = { stamp: r.stamp, previous: r.previous };
    const line = reply.do === "record" ? await keepLine(n, `${plan.said.filter((s) => /^(Reply|Internal deadline|Recorded)/.test(s)).join(". ")}.`, change) : null;
    out.undo.push(async () => {
      const back = await ask(() => undoCampusAction({ opportunityId: n.id, ...change }));
      if (line) void closeSettledAction({ id: line, outcome: !back.ok ? "refused" : "undone" }).catch(() => undefined);
      return back;
    });
  }

  if (plan.record) {
    const { record } = plan;
    const r = await ask(() => saveMorningRecordAction({ opportunityId: n.id, ...record }));
    if (!r.ok) return stop("record", r);
    out.undo.push(() => ask(() => undoMorningRecordAction({ changes: [r.change] })));
  }

  for (const step of plan.actions) {
    const r = await ask(() => actionCall(n, step));
    if (!r.ok) return stop("actions", r);
    if (step.do === "add") {
      if (step.key) out.added.push(step.key);
      else out.typed = true;
    }
    out.undo.push(() => ask(() => undoMorningAction(r.change)));
  }
  return out;
}

/** Takes back every part of one save, the last first. It stops at one that has changed since, and says so. */
export async function takeBack(steps: readonly UndoStep[]): Promise<Answer> {
  for (let i = steps.length - 1; i >= 0; i--) {
    const r = await steps[i]!();
    if (!r.ok) return i === steps.length - 1 ? r : { ok: false, error: `Part of this was undone. ${r.error}` };
  }
  return { ok: true };
}
