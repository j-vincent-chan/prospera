"use client";

import { bringBackMatchAction, setAsideMatchAction, shortlistMatchAction, snoozeMatchAction } from "@/app/actions/orbit-match-actions";
import { recordAnswerAction } from "@/app/actions/orbit-write-actions";
import { ANSWER_WORD, type AnswerKind } from "@/components/orbit/opportunity/answers";
import { dayWord } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import type { PersonRow, SetAsideReason } from "@/lib/orbit/opportunity/model";

/**
 * What the evidence panel can record about one person and one notice, with
 * the words said afterwards and the way back. The notice's page and a
 * person's page open the same panel, so both take its decisions from here.
 *
 * `onDone` runs after each write that went through, an Undo included. The
 * notice's page needs none: it is asked for again as a whole. A person's page
 * reads the panel by itself, so it has to read it again.
 */
export function useMatchDecisions(opportunityId: string, onDone?: (opportunityId: string) => void) {
  const { pending, write } = useOrbitWrite();
  const pair = (row: PersonRow) => ({ opportunityId, investigatorId: row.id });
  const done = () => onDone?.(opportunityId);

  const back = (row: PersonRow) => write(() => bringBackMatchAction(pair(row)), () => (done(), { message: `${row.name} is back under New.` }));
  const undo = (row: PersonRow) => () => back(row);
  const shortlist = (row: PersonRow) => write(() => shortlistMatchAction({ ...pair(row), label: row.label }), () => (done(), { message: `Shortlisted ${row.name}. Nothing has been sent.`, undo: undo(row) }));
  const snooze = (row: PersonRow) =>
    write(
      () => snoozeMatchAction({ ...pair(row), label: row.label }),
      (r) => (done(), { message: r.resurfaceOn ? `Snoozed ${row.name}. It comes back ${dayWord(r.resurfaceOn)}.` : `Snoozed ${row.name}, until someone brings it back.`, undo: undo(row) }),
    );
  const setAside = (row: PersonRow, reason: SetAsideReason) => write(() => setAsideMatchAction({ ...pair(row), reason: reason.id, label: row.label }), () => (done(), { message: `Set aside ${row.name}: ${reason.label.toLowerCase()}.`, undo: undo(row) }));
  const recordAnswer = (row: PersonRow, answer: AnswerKind, note: string) => write(() => recordAnswerAction({ ...pair(row), answer, note: note.trim() || null }), () => (done(), { message: `Recorded for ${row.name}: ${ANSWER_WORD[answer].toLowerCase()}.` }));

  return { pending, write, back, shortlist, snooze, setAside, recordAnswer };
}
